# Implementation Plan: Self-Healing Retries Learn from the Previous Attempt

Status: Accepted
Requirement: knowledge-base/requirements/REQ-007-healing-retry-feedback.md

## Objective

`HealingEngine` keeps a list of failed attempts for each analysed folder. Each entry holds the attempt number, the proposal (`field` / `oldValue` / `newValue` / `patchConfidence`) when there was one, and the failure message. The engine passes this list to the next `FailureAnalyzer.analyze()` on the same folder. `buildPrompt()` adds a "previous attempts" section only when the list is not empty, so the first prompt on a folder is byte-identical to today's. `TestRerunner.run()` adds a bounded, ANSI-free tail of the child's output to its rejection message. A failed rerun therefore has a readable reason in the console, in the result `reason` and in the next prompt. The `FAILED` result `reason` uses the same wording as the prompt: a failed rerun is described as `Rerun still failed on the patched locator: <msg>` / `Rerun left no failure record: <msg>` (patch undone) or `Rerun failed at a different point: <msg>` (patch kept, REQ-009). Validator / apply / verify errors keep `Patch/rerun failed: <msg>` and analysis errors keep `AI analysis failed: <msg>`. The console log lines do not change. `.claude/rules/self-healing.md` documents these changes.

## Acceptance Criteria Traceability

This is a framework change, so no Playwright spec covers it. Criteria are checked by two one-off scripts in the session scratchpad (`<scratch>`, outside the repo, run with `yarn tsx` from the project root), by greps and by a review of the rules file. See *Scenarios*.

| ID | Covered by (spec › flow step) | Assertion |
|---|---|---|
| AC1 | Prompt script case `unchanged`: `buildPrompt(m, h, c)` and `buildPrompt(m, h, c, [])` from the working tree vs `buildPrompt(m, h, c)` from the HEAD copy (`git show HEAD:ai/self-healing/promptBuilder.ts`), same fixed metadata / DOM / component | All three strings are strictly equal (`===`); the result does not contain `Previous attempts` |
| AC2 | Engine script cases `validator` (`patchConfidence: 65`), `old-not-found`, `verify` (`newValue` contains `oldValue`, so `PatchVerifier` throws `old locator still exists`), `rerun-same` (rerun stub writes `failedLocator` = `newValue` and rejects with `Rerun failed with exit code 1\n<tail>`) and `no-metadata` (rerun rejects without writing); prompt script case `with-proposal` | Engine: attempt 2's `analyze()` gets the same folder and `previousAttempts` = `[{ attempt: 1, proposal: { field, oldValue, newValue, patchConfidence }, failure }]`, where `failure` is `Patch/rerun failed: <validator / verifier message>` (`validator`, `old-not-found`, `verify`), `Rerun still failed on the patched locator: Rerun failed with exit code 1\n<tail>` (`rerun-same`) or `Rerun left no failure record: Rerun failed with exit code 1\n<tail>` (`no-metadata`). Prompt: the section contains `Attempt 1`, the four proposal values and the failure message |
| AC3 | Engine script case `analysis-error` (attempt-1 stub throws `Unexpected token 'x', "xyz" is not valid JSON`); prompt script case `no-proposal` | Engine: attempt 2 gets `[{ attempt: 1, failure: "AI analysis failed: Unexpected token …" }]` with no `proposal` key. Prompt: the section has `Attempt 1`, `No proposal` and the message, and no `field:` / `oldValue:` / `newValue:` / `patchConfidence:` line for that attempt |
| AC4 | Prompt script case `with-proposal` | The section contains the three fixed instruction lines (do not repeat a listed proposal; do not raise `patchConfidence` without new evidence from the DOM / screenshot; return `MANUAL` when there is no other credible candidate) |
| AC5 | Engine script cases `next-failure` (budget 2: attempt 1 kept, attempt 2 analyses `<p>/rerun-attempt-1`) and `folder-isolation` (budget 3: attempt 1 rejected by the validator on `<p>`, attempt 2 kept, attempt 3 analyses `<p>/rerun-attempt-2`) | `next-failure`: attempt 2 gets `[]`. `folder-isolation`: attempt 2 (same folder `<p>`) gets attempt 1's entry, and attempt 3 (rerun folder) gets `[]`; no entry recorded on `<p>` appears for another folder |
| AC6 | Rerunner script: real `TestRerunner.run("node <scratch>/req007-child.mjs", <scratch>/r/rerun-attempt-1)`. The child prints `HEALING_RERUN` / `HEALING_RERUN_ARTIFACT_FOLDER`, 10 000 chars with ANSI colours to stdout, `ERR-END` to stderr, and exits 3. The script wraps `process.stdout.write` / `process.stderr.write` to count the piped bytes | Rejection `message` starts with `Rerun failed with exit code 3`, contains `ERR-END`, contains no `\u001b`, and the part after the first line is ≤ `frameworkConfig.healingRerunOutputTailChars` chars. The parent saw the child output on its stdout and stderr (the env line `true|<scratch>/r/rerun-attempt-1` and `ERR-END`). A second run with a child that exits 0 resolves. `grep -n 'HEALING_RERUN: "true", HEALING_RERUN_ARTIFACT_FOLDER: artifactFolder' ai/self-healing/TestRerunner.ts` matches |
| AC7 | Review of `.claude/rules/self-healing.md` | The Lifecycle step 4 describes the per-folder previous-attempts list, which failures are recorded (analysis error, validator / apply / verify error, rerun "patched locator still fails" incl. no rerun metadata), that a kept patch is not recorded, the first-attempt prompt is unchanged, the per-attempt bound, and the rerun output tail (`healingRerunOutputTailChars`, ANSI removed, still piped) |
| E1 | Engine script case `manual` (attempt 1 returns `patchType: MANUAL`) | Result `MANUAL`, `retryCount` 1, `analyze()` called once, no rerun |
| E2 | Engine script cases (budget 2 unless stated) `budget-analysis` (attempt 1 `rerun-same`, attempt 2 analysis error), `budget-rerun` (attempts 1 and 2 `rerun-same`), `budget-no-metadata` (attempts 1 and 2 `no-metadata`), `budget-validator` (budget 1, validator rejection) and `budget-next` (budget 1, the rerun stub writes a `metadata.json` with another `failedLocator` and rejects, so the patch is kept) | Result `FAILED`, and `reason` ends with, per case: `last attempt: AI analysis failed: …`; `last attempt: Rerun still failed on the patched locator: Rerun failed with exit code 1\n<tail>`; `last attempt: Rerun left no failure record: Rerun failed with exit code 1\n<tail>`; `last attempt: Patch/rerun failed: AI patch confidence is too low: 65`; `last attempt: Rerun failed at a different point: Rerun failed with exit code 1\n<tail>`. The captured console output still has `[HealingEngine] Patch/rerun failed on attempt 1/<budget>: Rerun failed with exit code 1` (rerun cases) and `[HealingEngine] AI analysis failed on attempt 2:` (`budget-analysis`). The source copy equals its pre-run content |
| E3 | Prompt script case `bounded` (one attempt with a 50 000-char failure message) + engine script case `bounded` (attempt-1 stub throws a 50 000-char error) | Prompt: the failure text in the section is at most `frameworkConfig.healingFeedbackMaxChars` chars plus the truncation marker, and `prompt.length − buildPrompt(m, h, c).length` < `healingFeedbackMaxChars + 1000`. Engine: attempt 2's prompt (built by the script from the received `previousAttempts`) has the same bound |

## Scenarios

Every Playwright run starts from a clean tree after `yarn harness:clean`. Breakages are local and never committed. After each run the file is restored with `git checkout -- <file>` and every `.bak` is deleted.

1. **Prompt script (`<scratch>/req007-prompt.mts`; AC1–AC4, E3).** Before it runs, `git show HEAD:ai/self-healing/promptBuilder.ts` is written to `<scratch>/promptBuilder.head.ts`, with its `./Metadata.js` import rewritten to the absolute path of `ai/self-healing/Metadata.ts`. The script builds one fixed `Metadata` (all fields set, multi-line `error` / `stackTrace`), a small DOM string and a component source. It runs the cases `unchanged`, `with-proposal`, `no-proposal` and `bounded`. It prints `OK <case>` or the failing assertion, and exits 0/1. No OpenAI call.
2. **Engine script (`<scratch>/req007-engine.mts`; AC2, AC3, AC5, E1–E3).** Same set-up as the REQ-009 chain script. It copies `models/components/checkout/BillingAddressComponent.ts` to `<scratch>/src/`, breaks `firstNameInputSel` → `#BillingNewAddress_FirstNameX` in the copy, and writes a fake parent folder `<scratch>/artifacts/p/` with a full `metadata.json` (`sourceFile` = the copy). It stubs `FailureAnalyzer.prototype.analyze(folder, previousAttempts)`: the stub records `(folder, structuredClone(previousAttempts))`, then returns the next queued `FailureAnalysis` or throws the next queued error. It also stubs `TestRerunner.run(command, folder)`: per case the stub writes a `metadata.json` into the folder and rejects, rejects without writing, or resolves. It sets `frameworkConfig.maxHealingRetries` per case on the imported object, wraps `console.log` / `console.error` to capture the engine's lines, and calls `HealingEngine.handle(<p>, fakeTestInfo)`. Cases: `validator`, `old-not-found`, `verify`, `rerun-same`, `no-metadata`, `analysis-error`, `next-failure`, `folder-isolation`, `manual`, `budget-analysis`, `budget-rerun`, `budget-no-metadata`, `budget-validator`, `budget-next`, `bounded`. Before each case the source copy and the artifact folder are reset. The script prints `OK <case>` per case, exits 0/1, and never calls OpenAI (`FailureAnalyzer` only loads `.env` through `dotenv`).
3. **Rerunner script (`<scratch>/req007-rerunner.mts` + `<scratch>/req007-child.mjs`; AC6).** As in the AC6 row, plus a passing child (`process.exit(0)`) that must resolve.
4. **Regression with healing off.** `yarn harness:run-tests tests/web/Day25/TestCheapComponent.spec.ts tests/web/Day25/TestStandardComponent.spec.ts`: all pass.
5. **Regression with healing on (OpenAI, Expected Result 3).** Break only `BillingAddressComponent.firstNameInputSel` → `#BillingNewAddress_FirstNameX` and run `TestCheapComponent.spec.ts` with healing on. Expected: `HEALED on attempt 1`. `<folder>/prompt.txt` does not contain `Previous attempts`. If the AI happens to need a retry, record it: the next `prompt.txt` (or `rerun-attempt-*/prompt.txt`) must contain the section, and any failed rerun's console line must show the output tail. A wrong first proposal cannot be forced with a live model, so the feedback path itself is proven by scenario 2.

## Reuse

- `HealingEngine` chain from REQ-009, unchanged apart from the recording below: `runHealingLoop()`, `classifyRerun()`, `archiveAnalysis()`, `restoreAll()`, `readMetadata()`, the `analysedBy` map, keep / undo, budget and the `FAILED` reason format (`…; last attempt: ${state.lastError}`). `state.lastError` keeps `AI analysis failed: <msg>` for an analysis error and `Patch/rerun failed: <msg>` for a validator / apply / verify error; only the failed-rerun text becomes detailed (see *Self-healing pipeline*, E2). The console log lines are unchanged, so `harness/reporters/summary-reporter.ts` (which matches `[HealingEngine] AI analysis failed`) needs no change.
- `AIResponseValidator.validate()`, `PatchApplier.applyToSource()`, `PatchVerifier.verify()`, `TestCommandBuilder.build()`, `HealingLock`, `BackupManager`, `MarkdownReport`: unchanged. Their error messages are recorded as they are.
- `FailureAnalyzer`: the OpenAI request (`model`, `reasoning: { effort: analysisReasoningEffort }`, system prompt `FAILURE_ANALYSIS_PROMPT`, image input) is unchanged. It still writes `prompt.txt`, so a retry's prompt with the section is kept in the folder (and archived by REQ-009's `archiveAnalysis()`).
- `FailureAnalysis` (`models/ai/AIAnalysis.ts`): the source of the recorded proposal fields; unchanged.
- The ANSI pattern `/\u001b\[[0-9;]*m/g`, as used in `harness/reporters/summary-reporter.ts` and `harness/agent/run-tests.ts`. It is repeated locally in `TestRerunner` (a one-line regex, so `ai/` does not import from `harness/`).
- `tests/web/Day25/TestCheapComponent.spec.ts`, `TestStandardComponent.spec.ts`, `BillingAddressComponent.firstNameInputSel`: used as they are for the regression runs.

## Changes by Layer

### Spec
- None.

### TestFlow
- None.

### Page Object
- None.

### Component
- None.

### Test Data
- None.

### Config
- `config/framework.config.ts`: two new keys:
  - `healingRerunOutputTailChars: 3000`: the maximum number of child-output characters (after ANSI removal) in the `TestRerunner` rejection message.
  - `healingFeedbackMaxChars: 4000`: the maximum length of one attempt's failure message in the prompt. It is larger than the rerun tail plus its prefixes, so a normal rerun message is never cut. Only an unusually long message (e.g. an analysis error quoting a huge response) is truncated.

### Self-healing pipeline
- `ai/self-healing/promptBuilder.ts`:
  - New exported `interface PreviousAttempt { attempt: number; proposal?: { field: string; oldValue: string; newValue: string; patchConfidence: number }; failure: string; }`. It lives next to its only formatter. No new file.
  - `buildPrompt(metadata, html, component, previousAttempts: PreviousAttempt[] = [])`. The existing template is not touched. When `previousAttempts` is empty it returns exactly the same string (AC1). Otherwise it returns that string followed by the section from a new private `formatPreviousAttempts()`:
    ```
            ====================================
            Previous attempts on this failure (all failed):
            Attempt <n>:
              field: <field>
              oldValue: <oldValue>
              newValue: <newValue>
              patchConfidence: <patchConfidence>
              Failure: <failure>
            Attempt <m>:
              No proposal (the analysis failed).
              Failure: <failure>
            ====================================
            Do not repeat any proposal listed above.
            Do not raise patchConfidence for a listed proposal without new evidence from the DOM or the screenshot.
            If there is no other credible candidate, return patchType MANUAL.
    ```
  - Each `failure` is bounded: if it is longer than `frameworkConfig.healingFeedbackMaxChars`, it becomes `failure.slice(0, max) + " … [truncated]"` (E3). Proposal values are locators / field names and are not bounded.
- `ai/self-healing/FailureAnalyzer.ts`: `analyze(folder: string, previousAttempts: PreviousAttempt[] = [])` passes the list to `buildPrompt(metadata, html, component, previousAttempts)`. Nothing else changes (the request and its `reasoning` option are untouched).
- `ai/self-healing/TestRerunner.ts`:
  - Keep a rolling `output` string. Add `child.stdout?.on("data", …)` / `child.stderr?.on("data", …)` listeners next to the existing `pipe()` calls (the pipes stay). Each chunk is appended, and `output` is trimmed to its last `2 × frameworkConfig.healingRerunOutputTailChars` characters so memory stays bounded. `exec` delivers utf-8 strings.
  - On a non-zero `close`: `const tail = output.replace(ANSI, "").slice(-frameworkConfig.healingRerunOutputTailChars).trim()`. Reject with `` `Rerun failed with exit code ${code}` `` + (tail ? `` `\n--- rerun output (last ${frameworkConfig.healingRerunOutputTailChars} chars) ---\n${tail}` `` : ""). The message still starts with `Rerun failed with exit code <n>` (AC6).
  - The stale-folder removal, the `env` (`HEALING_RERUN: "true"`, `HEALING_RERUN_ARTIFACT_FOLDER`) and the resolve path are unchanged. The comment gets one line on the tail.
- `ai/self-healing/HealingEngine.ts`:
  - `ChainState` gains `failedAttempts: Map<string, PreviousAttempt[]>` (folder → failed attempts on that folder), initialised in `handle()`.
  - New private `recordFailure(state, folder, attempt, analysis: FailureAnalysis | undefined, failure: string)`. It appends `{ attempt, proposal?, failure }` to `failedAttempts.get(folder)` (creating the list). The proposal is taken from `analysis` when given (`field`, `oldValue`, `newValue`, `patchConfidence`).
  - `runSingleAttempt()` step A: `new FailureAnalyzer().analyze(folder, state.failedAttempts.get(folder) ?? [])`.
  - Failed-rerun wording (H1, E2). In the inner `catch (rerunError)` the console line `[HealingEngine] Patch/rerun failed on attempt ${attempt}/${maxRetries}: ${msg}` stays first and unchanged; `state.lastError` is set after `classifyRerun()` instead of before it (`<msg>` is the `TestRerunner` message incl. the tail):
    - `"same"` with a rerun `metadata.json` (patched locator still fails) → `Rerun still failed on the patched locator: <msg>`.
    - `"same"` without a rerun `metadata.json` (REQ-009 E1) → `Rerun left no failure record: <msg>`.
    - a `FailureRecord` (patch kept, REQ-009 "next failure") → `Rerun failed at a different point: <msg>`.
    `classifyRerun()` stays as it is; the engine tells the two `"same"` cases apart with a `fs.existsSync(path.join(rerunFolder, frameworkConfig.metadataName))` check. The outer `catch (patchError)` keeps `Patch/rerun failed: <msg>` and the analysis `catch` keeps `AI analysis failed: <msg>`, with their console lines unchanged.
  - Recording points. Each is the existing branch that returns `{ next: "same" }`, right after `state.lastError` is set, and records `state.lastError` as the failure, so the prompt and the `FAILED` reason use the same text:
    1. Analysis error → `recordFailure(state, folder, attempt, undefined, state.lastError)` (AC3).
    2. Rerun rejected and `classifyRerun()` returns `"same"` (patched locator still fails, or no rerun metadata) → `recordFailure(state, folder, attempt, analysis, state.lastError)` (AC2).
    3. Validator / apply / verify error (outer `catch`) → `recordFailure(state, folder, attempt, analysis, state.lastError)` (AC2).
  - Not recorded: a kept patch (`{ next: <rerun folder> }`; it only sets `state.lastError` for the `FAILED` reason); the first attempt on the rerun folder starts with an empty list (AC5). Also not recorded: `MANUAL` (E1, the loop ends), `HEALED`, the lock `FAILED`, and an unexpected engine error.
  - The attempt log gets one line when the list is not empty: `[HealingEngine] Attempt <n> sends <k> previous attempt(s) on this folder.`

### Documentation
- `.claude/rules/self-healing.md`, *HealingEngine Lifecycle* step 4:
  - After the "Same-folder retry" bullet, add a bullet: "Previous-attempts feedback: the chain keeps, per folder, the attempts that failed on it (analysis error; validator / apply / verify error; a rerun that still fails on the patched locator or left no `metadata.json`), each with its number, the proposal (`field` / `oldValue` / `newValue` / `patchConfidence`) when there was one, and the failure message (the same text as the `FAILED` reason's `last attempt:` part). `FailureAnalyzer.analyze(folder, previousAttempts)` passes them to `buildPrompt()`, which appends a *Previous attempts* section (do not repeat, no higher confidence without new evidence, otherwise `MANUAL`) only when the list is not empty — the first prompt on a folder is unchanged. A kept patch is not a failure: the rerun folder starts with no previous attempts. Each failure message is bounded by `frameworkConfig.healingFeedbackMaxChars`."
  - The `TestRerunner.run(command, rerunFolder)` bullet: add "on a non-zero exit it rejects with `Rerun failed with exit code <n>` plus the last `frameworkConfig.healingRerunOutputTailChars` characters of the child's stdout/stderr (ANSI codes removed); the output is still piped to the parent console".
  - Change `FailureAnalyzer.analyze(folder)` to `FailureAnalyzer.analyze(folder, previousAttempts)` in the same step.
  - Step 5 (budget exhausted): add "the reason's `last attempt:` part uses the same wording as the prompt — `Rerun still failed on the patched locator: <msg>` / `Rerun left no failure record: <msg>` (patch undone), `Rerun failed at a different point: <msg>` (patch kept), `Patch/rerun failed: <msg>` (validator / apply / verify error), `AI analysis failed: <msg>`; the console lines (`[HealingEngine] Patch/rerun failed on attempt n/m: …`, `[HealingEngine] AI analysis failed on attempt n: …`) are unchanged".

## Out of Scope

- `temperature` or any other sampling setting, and the `reasoning` option of the analysis request (kept as today).
- The system prompt `ai/self-healing/prompts/FailureAnalysisPrompt.ts`, the output schema `FailtureAnalysisSchemas.ts` and `FailureAnalysis`.
- REQ-009 behaviour: chaining, keep / undo, rerun folder, budget, `maxHealingRetries`, `classifyRerun()` rules (only the failed-rerun text of `state.lastError` changes).
- The `[HealingEngine] …` console log lines and `harness/reporters/summary-reporter.ts`.
- Feedback after a "next failure" rerun (a new folder starts empty).
- `AIResponseValidator` rules, `PatchVerifier`, `HealingLock`, `BackupManager`, guards, outcome handling, the `HealingResult` shape.
- Re-collecting DOM / screenshot between attempts; retrying after `MANUAL`.
- `ai/review/` and `ai/rag/`; `.env` values.

## Risks

- **Rerun output sent to OpenAI.** The tail is Playwright test output (test titles, locators, errors), as `metadata.error` / `stackTrace` are today. Specs never print credentials (they come from `.env.*` through fixtures). The tail is bounded to 3000 chars.
- **Tail content.** The last 3000 chars of a list-reporter run normally hold the error block and the `1 failed` summary. If the reporter output changes, the tail may hold less useful lines. The message is still bounded and starts with the exit code.
- **Prompt size.** Each retry adds at most ~`healingFeedbackMaxChars` + the proposal per failed attempt. With `maxHealingRetries: 2`, at most one entry is ever sent. The full DOM already dominates the prompt.
- **`exec` buffering.** `exec` still buffers child output internally (default `maxBuffer` 1 MB, unchanged behaviour). The new listeners do not change this.
- **`FAILED` reason wording.** The failed-rerun part of the reason changes from `Patch/rerun failed: …` to one of the three detailed forms. No code parses the reason (a repo grep for `Patch/rerun failed` finds only the engine's own lines and the console-line match in `summary-reporter.ts`, which reads `[HealingEngine] AI analysis failed` from the unchanged console output). Old `summary.json` / reports keep the old text.
- **Non-determinism.** End-to-end feedback only shows up when a live run needs a retry. Scenario 2 covers every recording branch deterministically.
- **Hook guard.** `ai/self-healing/`, `config/framework.config.ts` and `.claude/rules/` are guarded by the PreToolUse hook. Implement in an interactive session (as REQ-005 / REQ-006 / REQ-008 / REQ-009).

## Open Questions

- Q1: Are the bounds approved? They are `healingRerunOutputTailChars: 3000` (rerun tail) and `healingFeedbackMaxChars: 4000` (per-attempt failure text in the prompt, truncated by keeping the start + ` … [truncated]`).
  → A: Approved — `healingRerunOutputTailChars: 3000`, `healingFeedbackMaxChars: 4000`.
- Q2: For a rerun classified "patched locator still fails", the recorded failure is prefixed `Rerun still failed on the patched locator:` or `Rerun left no failure record:`, so the AI knows which case it was. The `FAILED` result `reason` keeps today's `Patch/rerun failed: <msg>`. Is this wording difference between the prompt and the result reason acceptable?
  → A: No — use the detailed prefixes in both places (prompt and `FAILED` result `reason`); see H1 and requirement E2 (updated).
  Applied (H1): the recorded failure and `state.lastError` are the same string; a kept patch's rerun failure is `Rerun failed at a different point: <msg>`. See *Self-healing pipeline* and E2.

## Human Review Notes

- H1: Q2 answer — the `FAILED` result `reason` uses the same detailed wording as the prompt (requirement E2 was updated). For a failed rerun, `state.lastError` (and so the reason's `last attempt: …` part) is `Rerun still failed on the patched locator: <msg>` / `Rerun left no failure record: <msg>` for the two undo cases, and `Rerun failed at a different point: <msg>` when the patch is kept (REQ-009 "next failure"). Validator / apply / verify errors keep `Patch/rerun failed: <msg>`, analysis errors keep `AI analysis failed: <msg>`. The console log lines stay unchanged (`[HealingEngine] Patch/rerun failed on attempt n/m: …`, `[HealingEngine] AI analysis failed on attempt n: …` — the summary reporter reads the latter). Update Objective, Changes by Layer, traceability (E2), Verification, the rules wording and Q2 accordingly.

## Verification

1. `yarn tsc --noEmit`: 0 errors.
2. `yarn harness:check-arch ai/self-healing/HealingEngine.ts ai/self-healing/FailureAnalyzer.ts ai/self-healing/promptBuilder.ts ai/self-healing/TestRerunner.ts config/framework.config.ts`: PASSED. `yarn playwright test --list --config=playwright.config.web.js`: lists all specs.
3. Greps:
   - `grep -n "reasoning: { effort: analysisReasoningEffort }" ai/self-healing/FailureAnalyzer.ts`: 1 match. `grep -n "temperature" ai/self-healing/*.ts`: no match.
   - `grep -n "buildPrompt(metadata, html, component, previousAttempts)" ai/self-healing/FailureAnalyzer.ts`: 1 match.
   - `grep -n 'HEALING_RERUN: "true", HEALING_RERUN_ARTIFACT_FOLDER: artifactFolder' ai/self-healing/TestRerunner.ts`: 1 match. `grep -c "pipe(process.std" ai/self-healing/TestRerunner.ts`: 2.
   - `grep -n "healingRerunOutputTailChars\|healingFeedbackMaxChars" config/framework.config.ts`: 2 matches.
   - `grep -c "Rerun still failed on the patched locator: \|Rerun left no failure record: \|Rerun failed at a different point: " ai/self-healing/HealingEngine.ts`: 3. `grep -c "Patch/rerun failed on attempt" ai/self-healing/HealingEngine.ts`: 2. `grep -c "AI analysis failed on attempt" ai/self-healing/HealingEngine.ts`: 1.
   - `git diff --stat ai/self-healing/prompts ai/self-healing/AIResponseValidator.ts ai/self-healing/PatchVerifier.ts models/ai harness/reporters`: empty.
4. `yarn tsx <scratch>/req007-prompt.mts`: `OK` for `unchanged`, `with-proposal`, `no-proposal`, `bounded`; exit 0.
5. `yarn tsx <scratch>/req007-engine.mts`: `OK` for `validator`, `old-not-found`, `verify`, `rerun-same`, `no-metadata`, `analysis-error`, `next-failure`, `folder-isolation`, `manual`, `budget-analysis`, `budget-rerun`, `budget-no-metadata`, `budget-validator`, `budget-next`, `bounded`; exit 0. Afterwards `git status` shows no change under `models/` (copies only).
6. `yarn tsx <scratch>/req007-rerunner.mts`: `OK` for `failing-child` and `passing-child`; exit 0.
7. `yarn harness:run-tests tests/web/Day25/TestCheapComponent.spec.ts tests/web/Day25/TestStandardComponent.spec.ts`: passed (healing off).
8. Healing on (OpenAI): run `yarn harness:clean`, break `firstNameInputSel` → `#BillingNewAddress_FirstNameX`, then run `yarn playwright test tests/web/Day25/TestCheapComponent.spec.ts --config=playwright.config.web.js --project="Desktop Chromium" 2>&1 | tee <scratch>/req007-heal.log`. Expect it to pass with `HEALED on attempt 1`, and `grep -c "Previous attempts" "<folder>/prompt.txt"` = 0. Restore the file from git and delete the `.bak`. Record any retry as described in Scenario 5.
9. `yarn harness:check-scope implementation-plans/REQ-007-healing-retry-feedback.md`: PASSED. `git status` shows no breakage, `.bak` or lock file.

Project: Desktop Chromium for all runs.

## Review Resolution

OpenAI plan review: `implementation-review/REQ-007-healing-retry-feedback.plan.json`, verdict `APPROVE`, no findings. No plan change was needed. Q1 and Q2 under *Open Questions* are answered by the human (Q2 through H1).

- H1 Done: the failed-rerun part of `state.lastError` (and so the `FAILED` reason's `last attempt:`) is now `Rerun still failed on the patched locator: <msg>` / `Rerun left no failure record: <msg>` (patch undone) or `Rerun failed at a different point: <msg>` (patch kept); validator / apply / verify and analysis errors keep `Patch/rerun failed:` / `AI analysis failed:`; console lines unchanged. The recorded prompt failure is the same string. Updated Objective, Reuse, *Self-healing pipeline* (wording set after `classifyRerun()`), the rules text (step 4 bullet and step 5), Out of Scope, Risks, Q2, the AC2 / E2 rows (new engine cases `budget-no-metadata`, `budget-validator`, `budget-next`, console-line check), Scenario 2 and Verification (greps, `harness/reporters` unchanged).

## Implementation Notes

Implemented in an interactive session. Changed: `ai/self-healing/promptBuilder.ts` (`PreviousAttempt`, optional `previousAttempts`, private `formatPreviousAttempts()` with the per-attempt bound; the existing template is unchanged), `ai/self-healing/FailureAnalyzer.ts` (`analyze(folder, previousAttempts = [])`, request untouched), `ai/self-healing/TestRerunner.ts` (rolling output buffer next to the pipes, ANSI-free tail in the rejection), `ai/self-healing/HealingEngine.ts` (`ChainState.failedAttempts`, `recordFailure()`, the three recording points, detailed failed-rerun wording set after `classifyRerun()`, attempt log line), `config/framework.config.ts` (`healingRerunOutputTailChars: 3000`, `healingFeedbackMaxChars: 4000`), `.claude/rules/self-healing.md` (step 4 feedback bullet, rerun-tail text, `analyze(folder, previousAttempts)`, step 5 wording).

Deviations:
- D1: The rerunner child prints 200 coloured lines (~9 000 chars) instead of 10 000 chars; it still exceeds the 3 000-char tail, so the bound is exercised. Scripts and logs live in the session scratchpad (`<scratch>`).

Gates (after the final change):
- `yarn tsc --noEmit` — 0 errors.
- `yarn harness:check-arch` (step 2 list) — PASSED.
- `yarn harness:check-scope implementation-plans/REQ-007-healing-retry-feedback.md` — PASSED (6 changed files).
- `yarn playwright test --list --config=playwright.config.web.js` — 70 tests in 14 files.
- Step 3 greps: `reasoning: { effort: analysisReasoningEffort }` 1; `temperature` no match; `buildPrompt(metadata, html, component, previousAttempts)` 1; `HEALING_RERUN: "true", HEALING_RERUN_ARTIFACT_FOLDER: artifactFolder` 1; `pipe(process.std` 2; the two config keys 2; the three rerun prefixes 3; `Patch/rerun failed on attempt` 2; `AI analysis failed on attempt` 1; `git diff --stat` of `ai/self-healing/prompts`, `AIResponseValidator.ts`, `PatchVerifier.ts`, `models/ai`, `harness/reporters` empty.

Tests:
- Step 4 `yarn tsx <scratch>/req007-prompt.mts` — `OK` unchanged (working tree with and without `[]` === HEAD copy), with-proposal, no-proposal, bounded; `ALL OK`.
- Step 5 `yarn tsx <scratch>/req007-engine.mts` — `OK` validator, old-not-found, verify, rerun-same, no-metadata, analysis-error, next-failure, folder-isolation, manual, budget-analysis, budget-rerun, budget-no-metadata, budget-validator, budget-next, bounded; `ALL OK`; no change under `models/`.
- Step 6 `yarn tsx <scratch>/req007-rerunner.mts` — `OK` failing-child (message starts `Rerun failed with exit code 3`, contains `ERR-END`, no ANSI, tail ≤ 3000, output still piped incl. the `true|<folder>` env line), passing-child; `ALL OK`.
- Step 7 first run: `yarn harness:run-tests tests/web/Day25/TestCheapComponent.spec.ts tests/web/Day25/TestStandardComponent.spec.ts` — 3 passed, 1 failed (`@Smoke | Test Cash On Delivery Checkout`), `harness-results/tests/2026-12-11T02-52-00-778Z.json`. Cause: environment — the order-details link resolved and the click completed (`click action done`), then `waiting for scheduled navigations to finish` timed out on demowebshop; healing was off, so none of the changed code ran. Rerun without a code change (fix round 1).
- Step 8 (healing on, OpenAI, `firstNameInputSel` broken): start 2026-12-11T02:53:44Z — exit 0, `1 passed (57.7s)`, child `1 passed (24.7s)`, `HEALED on attempt 1 | #BillingNewAddress_FirstNameX → #BillingNewAddress_FirstName (…)`; `grep -c "Previous attempts" <folder>/prompt.txt` = 0; `summary.json` `run.startedAt` 2026-12-11T02:53:45.077Z, `passed` / `HEALED`. No retry was needed, so the live feedback path did not run (covered by step 5). File restored, `.bak` deleted.
- Step 7 final run: `yarn harness:run-tests tests/web/Day25/TestCheapComponent.spec.ts tests/web/Day25/TestStandardComponent.spec.ts` — 4 passed, `harness-results/tests/2026-12-11T02-55-00-752Z.json`.

## Human Code Review Notes

## Code Review Resolution

OpenAI code review: `implementation-review/REQ-007-healing-retry-feedback.code.json`, verdict `APPROVE` (VERIFICATION 1).
- C1 Accepted (verification passed, no code change): ran `yarn tsx <scratch>/req007-evidence.mts`, which drives the real `HealingEngine.handle()`, the real `buildPrompt()` (the `analyze` stub only replaces the OpenAI request and writes `prompt.txt` from the folder's `metadata.json` / `dom.html` / `component.ts`, as `FailureAnalyzer` does) and the real `TestRerunner.run()` with a real node child that writes a rerun `metadata.json` (`failedLocator` = the proposal) and prints ~100 ANSI-coloured lines plus the Playwright-style error, exit 1; the second rerun exits 0. All 7 checks `OK`: result `HEALED` on attempt 2; `prompt.attempt-1.txt` has no *Previous attempts*; attempt 2's `prompt.txt` has the section with attempt 1's proposal (`newValue: #wrong1`) and `Failure: Rerun still failed on the patched locator: Rerun failed with exit code 1` followed by `--- rerun output (last 3000 chars) ---` and the child's `waiting for locator('#opc-billing').locator('#wrong1')`; no ANSI escape in the prompt or in the `[HealingEngine] Patch/rerun failed on attempt 1/2: …` line (which carries `1 failed`); console shows `[HealingEngine] Attempt 2 sends 1 previous attempt(s) on this folder.`; the child output was still piped. The section was saved as `<scratch>/evidence/attempt-2-previous-attempts-section.txt`. A healing-enabled live run cannot force a wrong first proposal, so this script is the retry-path evidence (Implementation Notes step 8 records the live run, which healed on attempt 1).

## Commit Message

```text
Implement REQ-007: healing retries learn from the previous attempt

- HealingEngine records, per analysed folder, each failed attempt
  (analysis error, validator / apply / verify error, rerun still
  failing on the patched locator or leaving no metadata) and sends
  the list to the next FailureAnalyzer.analyze() on that folder.
- buildPrompt() appends a "Previous attempts" section (do not repeat,
  no higher confidence without new evidence, else MANUAL) only when
  the list is not empty; each failure is bounded (4000 chars).
- TestRerunner rejects with the last 3000 chars of the child output,
  ANSI removed, still piped to the console.
- FAILED reasons use the same wording as the prompt (Rerun still
  failed on the patched locator / left no failure record / failed at
  a different point); console lines are unchanged.
- .claude/rules/self-healing.md documents the feedback and the tail.

OpenAI code review: APPROVE, C1 verified. 4 Day25 passed.
```

## Relevant Files

- knowledge-base/requirements/REQ-007-healing-retry-feedback.md
- ai/self-healing/HealingEngine.ts
- ai/self-healing/FailureAnalyzer.ts
- ai/self-healing/promptBuilder.ts
- ai/self-healing/TestRerunner.ts
- config/framework.config.ts
- .claude/rules/self-healing.md
- ai/self-healing/AIResponseValidator.ts
- ai/self-healing/PatchVerifier.ts
- ai/self-healing/Metadata.ts
- models/ai/AIAnalysis.ts
- harness/reporters/summary-reporter.ts
- harness/agent/run-tests.ts
- implementation-plans/REQ-009-chained-healing-multiple-locators.md
- models/components/checkout/BillingAddressComponent.ts
- tests/web/Day25/TestCheapComponent.spec.ts
- tests/web/Day25/TestStandardComponent.spec.ts
