# REQ-008: Healing Rerun Does Not Overwrite the Parent's Artifacts

## Metadata
- ID: REQ-008
- Area: self-healing
- Source: manual
- Author: Claude

## Goal
`HealingEngine` verifies a patch by rerunning the test in a child process (`TestRerunner.run()`, env `HEALING_RERUN=true`). The `HEALING_RERUN` guard sits at the start of `HealingEngine.handle()`, but both callers run their collector before calling `handle()`: `Component.withHealing()` calls `ComponentFailureCollector.collect()` and `tests/fixtures/base.ts` calls `AssertionFailureCollector.collect()`. When the rerun fails, the child therefore writes `metadata.json`, `dom.html`, `screenshot.png` and `component.ts` into the same folder as the parent (`artifacts/{project}/{test_title}/`, same project and title) before `handle()` returns `SKIPPED`. The parent then restores the source from `.bak`, but the artifact folder keeps the child's files: the child's error and failed locator, and a `component.ts` copied from the **patched** source, which no longer matches the restored file. A later healing attempt (`FailureAnalyzer.analyze(context.artifactFolder)`) and a human or `/debug-failure` reading the folder see that wrong state: `ai-response.json` (written by the parent) and `metadata.json` (written by the child) describe different locators. A rerun process must report pass/fail only and must not collect failure artifacts.

## Scope
### In Scope
- In a process with `HEALING_RERUN=true`, a failed CSS/XPath action in `Component.withHealing()` re-throws the original error without calling `ComponentFailureCollector.collect()` or `HealingEngine.handle()`.
- In a process with `HEALING_RERUN=true`, a failed `expect()` assertion in `tests/fixtures/base.ts` re-throws the original error without calling `AssertionFailureCollector.collect()` or `HealingEngine.handle()`.
- `.claude/rules/self-healing.md` describes that a rerun process skips artifact collection, and its rules are updated so this check in `Component.ts` / `base.ts` is allowed (see Notes).

### Out of Scope
- Behaviour when `HEALING_RERUN` is not set, including runs with `SELF_HEALING_DISABLED=true` (`yarn harness:run-tests`, evals): collectors still run so `/debug-failure` and `harness-results/summary.json` keep the component-scoped artifacts.
- `HealingLock`: the lock is per source file, while artifact folders are per project and test title, so a worker holding the lock never writes into another test's folder; the source file is only known after the collector runs.
- The `HEALING_RERUN` and `SELF_HEALING_DISABLED` guards in `HealingEngine.handle()` (kept unchanged).
- `TestRerunner`, `TestCommandBuilder` (the child keeps its own `--output` folder under `test-results/healing-rerun/`), `BackupManager`, `PatchApplier`, `PatchVerifier`, `AIResponseValidator`, `FailureAnalyzer`.
- Writing the child's failure evidence to another artifact folder.
- Retry feedback and `maxHealingRetries` (REQ-007).
- `FailedLocatorManager.collect()` (separate, unused folder layout).

## Preconditions
- Self-healing enabled (no `SELF_HEALING_DISABLED=true`) and `OPEN_API_KEY` with credits, for the end-to-end check.
- Day25 specs pass with healing off (`yarn harness:run-tests`).

## Actors
- `Component.withHealing()` / `tests/fixtures/base.ts` (test process and rerun child process).
- `HealingEngine` / `TestRerunner` (parent test process).
- A human, `/debug-failure` or `yarn agent:execute` reading `artifacts/`.

## User Flow
1. A CSS/XPath action fails in the parent; the collector writes the artifact folder and `HealingEngine.handle()` patches the source and starts the rerun child with `HEALING_RERUN=true`.
2. The child runs the whole test against the patched source.
3. If the child passes, the parent returns `HEALED` (unchanged).
4. If the child fails (action or assertion), it re-throws the original error without collecting artifacts, the test fails and the child exits non-zero.
5. The parent restores the source from backup; the artifact folder still holds only the parent's files.

## Acceptance Criteria
- [ ] AC1: With `HEALING_RERUN=true`, when the action inside `Component.withHealing()` throws, neither `ComponentFailureCollector.collect()` nor `HealingEngine.handle()` is called and the same error object is re-thrown.
- [ ] AC2: With `HEALING_RERUN=true`, when a Playwright assertion error reaches `withSelfHealingGuard()` in `tests/fixtures/base.ts`, neither `AssertionFailureCollector.collect()` nor `HealingEngine.handle()` is called and the same error object is re-thrown.
- [ ] AC3: Without `HEALING_RERUN`, `withHealing()` and `base.ts` behave as today, including with `SELF_HEALING_DISABLED=true`: the collector writes the artifact folder and `handle()` is called (returning `SKIPPED` when disabled).
- [ ] AC4: After a healing run whose rerun fails, `metadata.json`, `component.ts`, `dom.html` and `screenshot.png` in the test's artifact folder are the ones written by the parent: `metadata.json` `failedLocator` is the parent's failed locator, its `timestamp` is earlier than the rerun start, and `component.ts` equals the source before the patch (the restored file).
- [ ] AC5: `.claude/rules/self-healing.md` documents that a rerun process skips artifact collection in both entry points, and no rule in it contradicts the new check.

## Expected Results
- The artifact folder always matches the restored source after a failed healing attempt, so a later attempt and `/debug-failure` see consistent evidence.
- A failed rerun ends faster (no screenshot, DOM or source copy in the child).
- Runs without a rerun (healing on or off) produce exactly the same artifacts as today.

## Error Cases
- E1: When the child passes, the parent returns `HEALED` and the test is reported as healed (unchanged).
- E2: When the child fails, the parent's result is `FAILED` with `reason` `Patch/rerun failed: Rerun failed with exit code <n>` and the source is restored from backup (unchanged).
- E3: When the child's failure is caught, the original Playwright error is still shown in the child's output piped to the parent console (not replaced by a framework error).

## Test Data
- None (Day25 specs; broken locators are local, uncommitted changes restored after each run, e.g. two broken selectors in `BillingAddressComponent` so the rerun fails on the second one).

## Notes
- Without this fix, a failed rerun leaves the folder in a mixed state, e.g. `ai-response.json` proposing `#BillingNewAddress_LastNameX → #BillingNewAddress_LastName` while `metadata.json` / `component.ts` describe `#BillingNewAddress_FirstNameX` in the patched source. With `maxHealingRetries: 1` no second attempt reads this today, but REQ-007 retries would, so this requirement should be implemented before REQ-007 raises the retry count.
- Evidence of why the rerun failed remains available: the child's console output (piped to the parent, and summarised in the rejection message by REQ-007 AC5) and Playwright's own screenshot / trace / video in the child's `--output` folder (`screenshot: 'only-on-failure'`, `trace` / `video: 'retain-on-failure'`). Only the component-scoped `dom.html` / `screenshot.png` of the child are no longer written.
- `.claude/rules/self-healing.md` currently says "never add healing workflow logic to `Component.ts`, `base.ts`" and "Artifact collection happens before any healing attempt". The plan must state where the `HEALING_RERUN` check lives (inline in both callers or a shared helper, e.g. on `HealingEngine`) and how the rules are reworded (plan Open Question for the human).
- `ai/self-healing/`, `models/components/Component.ts`, `tests/fixtures/` and `.claude/rules/` are guarded by the PreToolUse hook; implement in an interactive session (as REQ-005 / REQ-006).
