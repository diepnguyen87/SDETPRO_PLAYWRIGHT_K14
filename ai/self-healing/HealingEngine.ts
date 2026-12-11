import path from "path";
import fs from "fs";
import { TestInfo } from "@playwright/test";
import { HealingPatch, HealingResult } from "../../models/ai/HealingResult.js";
import { FailureAnalysis, PatchType } from "../../models/ai/AIAnalysis.js";
import FailureAnalyzer from "./FailureAnalyzer.js";
import AIResponseValidator from "./AIResponseValidator.js";
import BackupManager from "./BackupManager.js";
import PatchApplier from "./PatchApplier.js";
import PatchVerifier from "./PatchVerifier.js";
import TestCommandBuilder from "./TestCommandBuilder.js";
import TestRerunner from "./TestRerunner.js";
import HealingLock from "./HealingLock.js";
import { frameworkConfig } from "../../config/framework.config.js";
import { Metadata } from "./Metadata.js";
import { PreviousAttempt } from "./promptBuilder.js";

// One failure = one artifact folder; its metadata.json is read once
interface FailureRecord {
    folder:   string;
    metadata: Metadata;
}

// State of one handle() call (one chain)
interface ChainState {
    locked:        Set<string>;           // normalized sourceFile of every lock held
    pristine:      Set<string>;           // normalized sourceFile of every file backed up
    patches:       HealingPatch[];        // kept patches, in order
    analysedBy:    Map<string, number>;   // folder → last attempt that analysed it
    failedAttempts: Map<string, PreviousAttempt[]>;   // folder → attempts that failed on it (prompt feedback)
    lastAnalysis?: FailureAnalysis;
    lastError:     string;
}

// A definitive result, or where the next attempt starts
type AttemptOutcome = HealingResult | { next: "same" } | { next: FailureRecord };

export default class HealingEngine {

    /**
     * True in the healing rerun child spawned by TestRerunner (HEALING_RERUN=true).
     * Callers never call handle() there; the parent heals from the child's evidence.
     */
    public static isRerunProcess(): boolean {
        return process.env.HEALING_RERUN === "true";
    }

    /**
     * Folder where a rerun child collects its failure evidence
     * (HEALING_RERUN_ARTIFACT_FOLDER, set by TestRerunner), or null.
     */
    public static rerunArtifactFolder(): string | null {
        return process.env.HEALING_RERUN_ARTIFACT_FOLDER || null;
    }

    /**
     * True in a rerun child without an evidence folder: callers re-throw at once,
     * without collecting artifacts, so the parent's folder is never overwritten.
     */
    public static skipsCollection(): boolean {
        return this.isRerunProcess() && !this.rerunArtifactFolder();
    }

    /**
     * Entry point. Receives the artifact folder written by a collector and
     * orchestrates the full healing lifecycle (a chain of attempts).
     *
     * Guarantees:
     * - Never throws. Always returns a HealingResult.
     * - Never hides the original test failure — callers must re-throw on non-HEALED status.
     * - Skips healing when SELF_HEALING_DISABLED=true.
     * - Prevents recursive healing when running inside a healing rerun.
     * - Acquires a file-system lock before modifying any source file.
     * - Keeps patches when a rerun passes; on MANUAL / FAILED restores every touched file, or keeps the
     *   verified patches when frameworkConfig.keepVerifiedPatchesOnFailure is on; an engine error always restores.
     */
    public static async handle(
        folder:   string,
        testInfo: TestInfo
    ): Promise<HealingResult> {

        // Guard: self-healing explicitly disabled for this run (e.g. agent test runs)
        if (process.env.SELF_HEALING_DISABLED === "true") {
            console.log("[HealingEngine] Skipping — self-healing disabled for this run.");
            return { status: "SKIPPED", reason: "Self-healing disabled for this run", retryCount: 0 };
        }

        // Guard: do not heal inside a healing rerun process
        if (process.env.HEALING_RERUN === "true") {
            console.log("[HealingEngine] Skipping — running inside a healing rerun.");
            return { status: "SKIPPED", reason: "Recursive healing prevented", retryCount: 0 };
        }

        const metadata = this.readMetadata(folder);
        if (!metadata) {
            console.error(`[HealingEngine] metadata.json missing or unreadable in ${folder}`);
            return { status: "FAILED", reason: `metadata.json missing or unreadable in ${folder}`, retryCount: 0 };
        }

        const state: ChainState = {
            locked:     new Set(),
            pristine:   new Set(),
            patches:    [],
            analysedBy: new Map(),
            failedAttempts: new Map(),
            lastError:  ""
        };

        // Acquire file-system lock for the first source file before the retry loop
        if (metadata.sourceFile) {
            const acquired = HealingLock.acquire(path.resolve(metadata.sourceFile));
            if (!acquired) {
                console.log(
                    `[HealingEngine] Source file locked by another worker: ${metadata.sourceFile}`
                );
                return {
                    status:    "SKIPPED",
                    reason:    "Source file is being healed by another worker",
                    retryCount: 0
                };
            }
            state.locked.add(metadata.sourceFile);
        }

        // Extend the test timeout so AI analysis + rerun can finish (0 = no timeout, leave as is)
        if (testInfo.timeout > 0) {
            testInfo.setTimeout(
                testInfo.timeout + frameworkConfig.healingTimeoutPerRetryMs * frameworkConfig.maxHealingRetries
            );
        }

        try {
            return await this.runHealingLoop({ folder, metadata }, testInfo, state);
        } catch (unexpectedError) {
            // Safety net for any unhandled engine bug
            console.error("[HealingEngine] Unexpected engine error:", unexpectedError);
            this.restoreAll(state);
            return {
                status:    "FAILED",
                reason:    `Unexpected engine error: ${(unexpectedError as Error).message}`,
                retryCount: 0
            };
        } finally {
            for (const sourceFile of state.locked) {
                HealingLock.release(path.resolve(sourceFile));
            }
        }
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Private — chain loop
    // ─────────────────────────────────────────────────────────────────────────

    private static async runHealingLoop(
        initial:  FailureRecord,
        testInfo: TestInfo,
        state:    ChainState
    ): Promise<HealingResult> {

        const maxRetries = frameworkConfig.maxHealingRetries;
        let current = initial;

        for (let attempt = 1; attempt <= maxRetries; attempt++) {
            console.log(
                `[HealingEngine] Attempt ${attempt}/${maxRetries}` +
                ` | ${current.metadata.failureSource}` +
                ` | ${current.metadata.testName}`
            );

            const outcome = await this.runSingleAttempt(current, testInfo, attempt, maxRetries, state);

            if ("status" in outcome) {
                return outcome.status === "HEALED" ? outcome : this.endWithoutHeal(outcome, state);
            }
            if (outcome.next !== "same") current = outcome.next;
        }

        // Budget exhausted — kept patches stay only with keepVerifiedPatchesOnFailure
        console.log(`[HealingEngine] Max retries (${maxRetries}) exhausted.`);

        const kept = state.patches.length
            ? state.patches.map(p => `${p.sourceFile}: ${p.oldValue} → ${p.newValue}`).join("; ")
            : "none";
        const lastFailure =
            `${current.metadata.failedLocator || "assertion"} — ${current.metadata.error.split("\n")[0]}`;

        return this.endWithoutHeal({
            status:               "FAILED",
            rootCause:            state.lastAnalysis?.rootCause,
            patchType:            state.lastAnalysis?.patchType,
            rootCauseConfidence:  state.lastAnalysis?.rootCauseConfidence,
            patchConfidence:      state.lastAnalysis?.patchConfidence,
            reason:
                `Max attempts (${maxRetries}) exhausted; kept patches: ${kept}; ` +
                `last failure: ${lastFailure}; last attempt: ${state.lastError}`,
            retryCount:           maxRetries
        }, state);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Private — single attempt
    // Returns a HealingResult for definitive outcomes, otherwise where the
    // next attempt starts: the same folder, or the rerun folder of a kept patch.
    // ─────────────────────────────────────────────────────────────────────────

    private static async runSingleAttempt(
        current:    FailureRecord,
        testInfo:   TestInfo,
        attempt:    number,
        maxRetries: number,
        state:      ChainState
    ): Promise<AttemptOutcome> {

        const { folder, metadata } = current;

        // ── Step A: AI analysis ──────────────────────────────────────────────

        // Same-folder retry: keep the previous attempt's analysis files under attempt-suffixed names
        const previousAttempt = state.analysedBy.get(folder);
        if (previousAttempt !== undefined) {
            this.archiveAnalysis(folder, previousAttempt);
        }
        state.analysedBy.set(folder, attempt);

        const previousAttempts = state.failedAttempts.get(folder) ?? [];
        if (previousAttempts.length > 0) {
            console.log(`[HealingEngine] Attempt ${attempt} sends ${previousAttempts.length} previous attempt(s) on this folder.`);
        }

        let analysis: FailureAnalysis;

        try {
            analysis = await new FailureAnalyzer().analyze(folder, previousAttempts);
        } catch (analyzerError) {
            const msg = (analyzerError as Error).message;
            console.error(`[HealingEngine] AI analysis failed on attempt ${attempt}: ${msg}`);
            state.lastError = `AI analysis failed: ${msg}`;
            this.recordFailure(state, folder, attempt, undefined, state.lastError);
            return { next: "same" };
        }
        state.lastAnalysis = analysis;

        // Attach AI response artifact to the test report (non-critical)
        try {
            await testInfo.attach(
                `AI Analysis — ${metadata.failureSource} (attempt ${attempt})`,
                {
                    path:        path.join(folder, frameworkConfig.aiResponseName_json),
                    contentType: "application/json"
                }
            );
        } catch {
            // Non-critical — continue regardless
        }

        console.log(
            `[HealingEngine] rootCause: ${analysis.rootCause} (rootCauseConfidence: ${analysis.rootCauseConfidence})` +
            ` | patchType: ${analysis.patchType} (patchConfidence: ${analysis.patchConfidence})`
        );

        // ── Step B: Eligibility check ────────────────────────────────────────

        if (analysis.patchType === PatchType.MANUAL) {
            console.log(`[HealingEngine] MANUAL — ${analysis.rootCause} — ${analysis.reason}`);
            return {
                status:               "MANUAL",
                rootCause:            analysis.rootCause,
                patchType:            analysis.patchType,
                rootCauseConfidence:  analysis.rootCauseConfidence,
                patchConfidence:      analysis.patchConfidence,
                reason:               analysis.reason,
                retryCount:           attempt
            };
        }

        // ── Step C: Patch + verify + rerun ───────────────────────────────────

        const sourceKey  = metadata.sourceFile;
        const sourceFile = sourceKey ? path.resolve(sourceKey) : "";
        let beforePatch: string | null = null;

        try {
            AIResponseValidator.validate(analysis, sourceFile);

            if (!state.locked.has(sourceKey)) {
                if (!HealingLock.acquire(sourceFile)) {
                    console.log(`[HealingEngine] Source file locked by another worker: ${sourceKey}`);
                    return {
                        status:               "FAILED",
                        rootCause:            analysis.rootCause,
                        patchType:            analysis.patchType,
                        rootCauseConfidence:  analysis.rootCauseConfidence,
                        patchConfidence:      analysis.patchConfidence,
                        reason:               `Source file locked by another worker: ${sourceKey}`,
                        retryCount:           attempt
                    };
                }
                state.locked.add(sourceKey);
            }

            // One backup per file: <file>.bak keeps the pre-healing content
            if (!state.pristine.has(sourceKey)) {
                BackupManager.create(sourceFile);
                state.pristine.add(sourceKey);
            }

            beforePatch = fs.readFileSync(sourceFile, "utf8");
            PatchApplier.applyToSource(sourceFile, analysis);
            PatchVerifier.verify(sourceFile, analysis.oldValue, analysis.newValue);

            const patch: HealingPatch = {
                sourceFile: sourceKey,
                field:      analysis.field,
                oldValue:   analysis.oldValue,
                newValue:   analysis.newValue
            };
            const rerunFolder = path.join(folder, frameworkConfig.healingRerunArtifactFolderPrefix + attempt);

            try {
                await TestRerunner.run(TestCommandBuilder.build(metadata), rerunFolder);
            } catch (rerunError) {
                const msg = (rerunError as Error).message;
                console.error(`[HealingEngine] Patch/rerun failed on attempt ${attempt}/${maxRetries}: ${msg}`);

                const next = this.classifyRerun(rerunFolder, analysis.newValue);
                if (next === "same") {
                    state.lastError = fs.existsSync(path.join(rerunFolder, frameworkConfig.metadataName))
                        ? `Rerun still failed on the patched locator: ${msg}`
                        : `Rerun left no failure record: ${msg}`;
                    this.recordFailure(state, folder, attempt, analysis, state.lastError);
                    fs.writeFileSync(sourceFile, beforePatch, "utf8");
                    console.log(`[HealingEngine] Patch undone on attempt ${attempt} (rerun failed on the patched locator).`);
                    return { next: "same" };
                }

                state.lastError = `Rerun failed at a different point: ${msg}`;
                state.patches.push(patch);
                console.log(
                    `[HealingEngine] Patch kept on attempt ${attempt}` +
                    ` | ${sourceKey}: ${analysis.oldValue} → ${analysis.newValue}` +
                    ` — next failure: ${next.metadata.failedLocator || "assertion"}`
                );
                return { next };
            }

            state.patches.push(patch);
            console.log(
                `[HealingEngine] HEALED on attempt ${attempt} | ` +
                state.patches.map(p => `${p.oldValue} → ${p.newValue} (${p.sourceFile})`).join("; ")
            );
            return {
                status:               "HEALED",
                rootCause:            analysis.rootCause,
                patchType:            analysis.patchType,
                rootCauseConfidence:  analysis.rootCauseConfidence,
                patchConfidence:      analysis.patchConfidence,
                patches:              [...state.patches],
                retryCount:           attempt
            };

        } catch (patchError) {
            const msg = (patchError as Error).message;
            console.error(
                `[HealingEngine] Patch/rerun failed on attempt ${attempt}/${maxRetries}: ${msg}`
            );
            state.lastError = `Patch/rerun failed: ${msg}`;
            this.recordFailure(state, folder, attempt, analysis, state.lastError);

            // Undo only this attempt's patch; earlier kept patches stay
            if (beforePatch !== null) {
                fs.writeFileSync(sourceFile, beforePatch, "utf8");
                console.log(`[HealingEngine] Patch undone on attempt ${attempt}.`);
            }
            return { next: "same" };
        }
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Private — helpers
    // ─────────────────────────────────────────────────────────────────────────

    // metadata.json of a failure folder, or null when it is missing or unreadable
    private static readMetadata(folder: string): Metadata | null {
        const file = path.join(folder, frameworkConfig.metadataName);
        if (!fs.existsSync(file)) return null;
        try {
            return JSON.parse(fs.readFileSync(file, "utf8"));
        } catch (parseError) {
            console.error(`[HealingEngine] Unreadable ${file}: ${(parseError as Error).message}`);
            return null;
        }
    }

    // "same" when the rerun still fails on the patched locator (or left no metadata),
    // otherwise the rerun folder holding the next failure
    private static classifyRerun(rerunFolder: string, newValue: string): "same" | FailureRecord {
        const metadata = this.readMetadata(rerunFolder);
        if (!metadata || metadata.failedLocator === newValue) return "same";
        return { folder: rerunFolder, metadata };
    }

    // Rename prompt.txt / ai-response.* to <name><suffix><attempt><ext> before re-analysing the folder
    private static archiveAnalysis(folder: string, attempt: number): void {
        for (const name of [frameworkConfig.promtName, frameworkConfig.aiResponseName_json, frameworkConfig.aiResponseName_md]) {
            const file = path.join(folder, name);
            if (!fs.existsSync(file)) continue;
            const { name: base, ext } = path.parse(name);
            fs.renameSync(file, path.join(folder, `${base}${frameworkConfig.healingAttemptFileSuffix}${attempt}${ext}`));
        }
    }

    // Remember a failed attempt on this folder; the next attempt on it sends the list to the AI
    private static recordFailure(
        state:    ChainState,
        folder:   string,
        attempt:  number,
        analysis: FailureAnalysis | undefined,
        failure:  string
    ): void {
        const entry: PreviousAttempt = { attempt, failure };
        if (analysis) {
            entry.proposal = {
                field:           analysis.field,
                oldValue:        analysis.oldValue,
                newValue:        analysis.newValue,
                patchConfidence: analysis.patchConfidence
            };
        }
        const list = state.failedAttempts.get(folder) ?? [];
        list.push(entry);
        state.failedAttempts.set(folder, list);
    }

    // Single exit of a chain that is not HEALED: restore every touched file, or keep the
    // verified patches (and their .bak files) when keepVerifiedPatchesOnFailure is on
    private static endWithoutHeal(result: HealingResult, state: ChainState): HealingResult {
        if (!frameworkConfig.keepVerifiedPatchesOnFailure || state.patches.length === 0) {
            this.restoreAll(state);
            return result;
        }

        const keptFiles = new Set(state.patches.map(p => p.sourceFile));
        for (const sourceFile of state.pristine) {
            if (!keptFiles.has(sourceFile)) this.restoreFile(sourceFile);
        }
        console.log(
            `[HealingEngine] Kept ${state.patches.length} verified patch(es) after ${result.status}: ` +
            state.patches.map(p => `${p.sourceFile}: ${p.oldValue} → ${p.newValue}`).join("; ")
        );
        return { ...result, patches: [...state.patches] };
    }

    // Restore every file backed up in this chain to its pre-healing content
    private static restoreAll(state: ChainState): void {
        for (const sourceFile of state.pristine) {
            this.restoreFile(sourceFile);
        }
    }

    private static restoreFile(sourceFile: string): void {
        try {
            BackupManager.restore(path.resolve(sourceFile));
            console.log(`[HealingEngine] Restored ${sourceFile} to its pre-healing content.`);
        } catch (restoreError) {
            console.error(`[HealingEngine] CRITICAL: Could not restore ${sourceFile}:`, restoreError);
        }
    }
}
