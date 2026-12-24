// Agent evals: re-run fixed skill scenarios headless and check the results deterministically. Costs Claude credits,
// so it runs only on demand and only with explicit ids or --all.
//   yarn harness:eval [--list]                → list the scenarios, run nothing
//   yarn harness:eval <id...> | --all [--max-turns <n>]
import fs from "node:fs";
import path from "node:path";
import { PROJECT_ROOT, isMainModule } from "../checks/markdown.js";
import { Runner, StageFailure, changedOutsidePrefixes, dirtyFileHashes, runCommand, testResultFiles } from "../agent/runner.js";
import { EVAL_COMMIT_SUBJECT, SCENARIOS, type Scenario, type ScenarioContext } from "./scenarios.js";

const EVALS_DIR = path.join("harness-results", "evals");
const USAGE = "Usage: yarn harness:eval [--list] | <id...> | --all [--max-turns <n>]";

const ID_WIDTH = Math.max(...SCENARIOS.map(scenario => scenario.id.length));

type AssertionLog = { name: string; ok: boolean; reason?: string };

type ScenarioLog = {
    id: string;
    passed: boolean;
    durationMs: number;
    error?: string;
    claude?: { turns?: number; costUsd?: number; permissionDenials?: number };
    assertions: AssertionLog[];
    restore: { ok: boolean; detail: string };
};

type Selection = { list: true } | { list: false; scenarios: Scenario[]; maxTurns?: number };

export function parseArgs(args: string[]): Selection {
    if (args.length === 0 || (args.length === 1 && args[0] === "--list")) return { list: true };
    let maxTurns: number | undefined;
    const turnsIndex = args.indexOf("--max-turns");
    if (turnsIndex !== -1) {
        maxTurns = Number(args[turnsIndex + 1]);
        if (!Number.isInteger(maxTurns) || maxTurns < 1) throw new Error(`--max-turns needs a positive integer. ${USAGE}`);
    }
    const rest = turnsIndex === -1 ? args : args.filter((_, index) => index !== turnsIndex && index !== turnsIndex + 1);
    if (rest.includes("--all")) {
        if (rest.length !== 1) throw new Error(`--all takes no ids. ${USAGE}`);
        return { list: false, scenarios: SCENARIOS, maxTurns };
    }
    if (rest.length === 0) throw new Error(USAGE);
    const scenarios = rest.map(id => {
        const scenario = SCENARIOS.find(candidate => candidate.id === id);
        if (!scenario) throw new Error(`Unknown scenario "${id}". Known: ${SCENARIOS.map(candidate => candidate.id).join(", ")}`);
        return scenario;
    });
    return { list: false, scenarios, maxTurns };
}

function printList(): void {
    console.log(`${"id".padEnd(ID_WIDTH)} | skill          | est.  | title`);
    for (const scenario of SCENARIOS) {
        console.log(`${scenario.id.padEnd(ID_WIDTH)} | ${scenario.skill.padEnd(14)} | $${scenario.estimatedCostUsd.toFixed(1).padEnd(4)} | ${scenario.title}`);
    }
    const total = SCENARIOS.reduce((sum, scenario) => sum + scenario.estimatedCostUsd, 0);
    console.log(`--all ≈ $${total.toFixed(1)} in Claude credits. Run with ids or --all.`);
}

async function modifiedTrackedFiles(): Promise<string[]> {
    const { stdout } = await runCommand("git", ["status", "--porcelain", "--untracked-files=no"]);
    return stdout.split("\n").filter(Boolean).map(line => line.slice(3));
}

async function untrackedFiles(): Promise<Set<string>> {
    const { stdout } = await runCommand("git", ["status", "--porcelain", "--untracked-files=all"]);
    return new Set(stdout.split("\n").filter(line => line.startsWith("?? ")).map(line => line.slice(3)));
}

async function git(args: string[], root: string): Promise<string> {
    const fullArgs = ["-C", root, ...args];
    const result = await runCommand("git", fullArgs);
    if (result.code !== 0) throw new StageFailure(`git ${fullArgs.join(" ")} failed: ${(result.stderr || result.stdout).trim()}`);
    return result.stdout;
}

export function evalCommitsOnly(subjects: string[]): boolean {
    return subjects.length > 0 && subjects.every(subject => subject === EVAL_COMMIT_SUBJECT);
}

// Removes the temporary fixture commits of a scenario; any other commit since the start leaves HEAD as it is
export async function resetToStartHead(startHead: string, root: string = PROJECT_ROOT): Promise<{ ok: boolean; detail: string }> {
    try {
        if ((await git(["rev-parse", "HEAD"], root)).trim() === startHead) return { ok: true, detail: "HEAD unchanged" };
        const subjects = (await git(["log", "--format=%s", `${startHead}..HEAD`], root)).split("\n").filter(Boolean);
        const descendant = (await runCommand("git", ["-C", root, "merge-base", "--is-ancestor", startHead, "HEAD"])).code === 0;
        if (!descendant || !evalCommitsOnly(subjects)) {
            return { ok: false, detail: `HEAD moved from ${startHead} by commits other than "${EVAL_COMMIT_SUBJECT}": ${subjects.join(" | ") || "HEAD is not a descendant"}` };
        }
        await git(["reset", "-q", "--mixed", startHead], root);
        const head = (await git(["rev-parse", "HEAD"], root)).trim();
        if (head !== startHead) return { ok: false, detail: `HEAD is ${head} after git reset, expected ${startHead}` };
        return { ok: true, detail: `HEAD reset to ${startHead.slice(0, 7)} (${subjects.length} eval commit(s) removed)` };
    } catch (error) {
        return { ok: false, detail: error instanceof Error ? error.message : String(error) };
    }
}

// HEAD back to the start commit, tracked changes back to HEAD, untracked files created during the scenario deleted
async function restore(untrackedAtStart: Set<string>, startHead: string): Promise<{ ok: boolean; detail: string }> {
    const head = await resetToStartHead(startHead);
    if (!head.ok) return head;
    const tracked = await modifiedTrackedFiles();
    if (tracked.length > 0) {
        const result = await runCommand("git", ["restore", "--source=HEAD", "--staged", "--worktree", "--", ...tracked]);
        if (result.code !== 0) return { ok: false, detail: `git restore failed: ${result.stderr.trim()}` };
    }
    const created = [...(await untrackedFiles())].filter(file => !untrackedAtStart.has(file));
    for (const file of created) fs.rmSync(path.join(PROJECT_ROOT, file), { force: true });

    const leftTracked = await modifiedTrackedFiles();
    const leftUntracked = [...(await untrackedFiles())].filter(file => !untrackedAtStart.has(file));
    if (leftTracked.length > 0 || leftUntracked.length > 0) {
        return { ok: false, detail: `${head.detail}; left after restore: ${[...leftTracked, ...leftUntracked].join(", ")}` };
    }
    const restored = [...tracked, ...created];
    return { ok: true, detail: `${head.detail}; ${restored.length === 0 ? "nothing to restore" : `restored ${restored.join(", ")}`}` };
}

async function runScenario(scenario: Scenario, run: string, maxTurns: number | undefined): Promise<ScenarioLog> {
    const start = Date.now();
    const log: ScenarioLog = { id: scenario.id, passed: false, durationMs: 0, assertions: [], restore: { ok: false, detail: "not run" } };
    console.log(`\n=== ${scenario.id} — ${scenario.title}`);

    const modified = await modifiedTrackedFiles();
    if (modified.length > 0) {
        log.error = `modified tracked files at start: ${modified.join(", ")}`;
        log.restore = { ok: false, detail: "not attempted (tree was not clean)" };
        console.error(`  ✗ ${log.error}`);
        return log;
    }
    const untrackedAtStart = await untrackedFiles();
    const startHead = (await runCommand("git", ["rev-parse", "HEAD"])).stdout.trim();
    const runner = new Runner(path.join(EVALS_DIR, "stages"), "eval", scenario.id, `${run}-${scenario.id}`, changedOutsidePrefixes(scenario.allowedPrefixes), scenario.allowedPrefixes.join(", "));
    const context: ScenarioContext = { run, afterPrepare: new Map(), testResultsAfterPrepare: new Set() };

    try {
        await runner.stage("prepare", async () => {
            await scenario.prepare(context);
            context.afterPrepare = await dirtyFileHashes();
            context.testResultsAfterPrepare = testResultFiles();
        });
        try {
            await runner.stage(`/${scenario.skill} (claude -p)`, async () => {
                const extra = await runner.claude(scenario.prompt(context), scenario.tools(), maxTurns ?? scenario.maxTurns);
                log.claude = extra.claude;
                return extra;
            });
        } catch (error) {
            log.error = error instanceof Error ? error.message.split("\n")[0] : String(error);
        }
        for (const assertion of scenario.assertions(context)) {
            let result: true | string;
            try {
                result = await assertion.check();
            } catch (error) {
                result = error instanceof Error ? error.message : String(error);
            }
            log.assertions.push(result === true ? { name: assertion.name, ok: true } : { name: assertion.name, ok: false, reason: result });
            console.log(`  ${result === true ? "✓" : "✗"} ${assertion.name}${result === true ? "" : ` — ${result.split("\n")[0]}`}`);
        }
    } catch (error) {
        log.error = log.error ?? (error instanceof Error ? error.message.split("\n")[0] : String(error));
    } finally {
        log.restore = await restore(untrackedAtStart, startHead);
        console.log(`  ${log.restore.ok ? "↺" : "✗"} restore — ${log.restore.detail}`);
    }

    log.passed = !log.error && log.restore.ok && log.assertions.length > 0 && log.assertions.every(assertion => assertion.ok);
    log.durationMs = Date.now() - start;
    runner.finish(log.passed);
    return log;
}

async function main(selection: Extract<Selection, { list: false }>): Promise<void> {
    const modified = await modifiedTrackedFiles();
    if (modified.length > 0) {
        console.error(`Commit or stash first — scenarios plant and restore tracked files. Modified: ${modified.join(", ")}`);
        process.exitCode = 1;
        return;
    }
    const startedAt = new Date();
    const run = startedAt.toISOString().replace(/[:.]/g, "-");
    const logs: ScenarioLog[] = [];
    let stoppedBy: string | undefined;

    for (const scenario of selection.scenarios) {
        const log = await runScenario(scenario, run, selection.maxTurns);
        logs.push(log);
        if (!log.restore.ok) {
            stoppedBy = `restore of ${scenario.id} failed (${log.restore.detail}); remaining scenarios not run`;
            break;
        }
    }

    const resultFile = path.join(EVALS_DIR, `${run}.json`);
    fs.mkdirSync(path.join(PROJECT_ROOT, EVALS_DIR), { recursive: true });
    fs.writeFileSync(
        path.join(PROJECT_ROOT, resultFile),
        JSON.stringify({ startedAt: startedAt.toISOString(), finishedAt: new Date().toISOString(), maxTurns: selection.maxTurns, stoppedBy, scenarios: logs }, null, 2) + "\n",
    );

    console.log(`\n${"id".padEnd(ID_WIDTH)} | passed | assertions | turns | cost`);
    for (const log of logs) {
        const ok = log.assertions.filter(assertion => assertion.ok).length;
        console.log(`${log.id.padEnd(ID_WIDTH)} | ${(log.passed ? "yes" : "NO").padEnd(6)} | ${`${ok}/${log.assertions.length}`.padEnd(10)} | ${String(log.claude?.turns ?? "-").padEnd(5)} | ${log.claude?.costUsd !== undefined ? `$${log.claude.costUsd.toFixed(2)}` : "-"}${log.error ? ` — ${log.error}` : ""}`);
    }
    if (stoppedBy) console.error(`STOPPED: ${stoppedBy}`);
    console.log(`Result: ${resultFile}`);
    if (stoppedBy || logs.some(log => !log.passed)) process.exitCode = 1;
}

if (isMainModule(import.meta.url)) {
    try {
        const selection = parseArgs(process.argv.slice(2));
        if (selection.list) printList();
        else void main(selection).catch(error => {
            console.error(error instanceof StageFailure || error instanceof Error ? error.message : error);
            process.exitCode = 1;
        });
    } catch (error) {
        console.error(error instanceof Error ? error.message : error);
        process.exitCode = 2;
    }
}
