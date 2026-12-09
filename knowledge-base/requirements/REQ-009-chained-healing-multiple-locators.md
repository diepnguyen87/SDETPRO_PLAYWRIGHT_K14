# REQ-009: Chained Healing Fixes Several Broken Locators in One Test

## Metadata
- ID: REQ-009
- Area: self-healing
- Source: manual
- Author: Claude

## Goal
`HealingEngine` patches one locator per attempt and verifies it by rerunning the whole test in a child process (`TestRerunner.run()`, env `HEALING_RERUN=true`). When the rerun fails, the source is restored from `.bak` and the next attempt starts again from the parent's artifacts. A test with two broken locators (e.g. `#BillingNewAddress_FirstNameX` and `#BillingNewAddress_LastNameX`) can therefore never be healed: attempt 1 patches the first locator correctly, the rerun fails on the second one, the correct patch is thrown away, and since REQ-008 the child no longer collects artifacts, so nothing describes the second failure. The engine must keep a patch when the rerun fails on a different point, collect the child's failure evidence into a separate folder, and heal the next failure from that evidence, until the test passes, across source files, within a bounded number of attempts.

## Scope
### In Scope
- `TestRerunner.run()` gives the rerun child a dedicated artifact folder (a subfolder of the folder the attempt analysed, one per attempt) in addition to `HEALING_RERUN=true`.
- In a rerun child with that folder set, `Component.withHealing()` and `tests/fixtures/base.ts` collect the failure artifacts into that folder (never into the parent's folder), do not call `HealingEngine.handle()`, and re-throw the original error. Without that folder (only `HEALING_RERUN=true`) the REQ-008 behaviour stays: no collection.
- Classification of a failed rerun from the child's `metadata.json` `failedLocator`: "patched locator still fails" (equals the proposal's `newValue`) or "next failure" (any other value, including an assertion failure).
- On "patched locator still fails": undo only that attempt's patch; the next attempt analyses the same folder again.
- On "next failure": keep the patch; the next attempt analyses the child's folder.
- Patches in several source files: each newly touched file is locked (`HealingLock`) and backed up before it is patched; every lock is released when `handle()` ends.
- Restore of every touched file to its content before healing started when the chain does not end `HEALED`.
- One attempt budget per `handle()` call (`frameworkConfig.maxHealingRetries`, raised from `1` to `2`) covering both kinds of attempt; the timeout extension uses the same value.
- `HealingResult` reports every patch of the chain as a list (source file, `field`, `oldValue`, `newValue`, in order), replacing the single `originalLocator` / `healedLocator` / `sourceFile` fields.
- Console output that lists every kept patch, and the AI response of each attempt attached to the report as today.
- `.claude/rules/self-healing.md` describes the chain, the rerun artifact folder and the reworded REQ-008 rule.

### Out of Scope
- Retry feedback in the prompt (REQ-007, implemented after this requirement).
- `FailureAnalyzer` request, system prompt, output schema, `OPEN_ANALYSIS_MODEL`, `OPEN_ANALYSIS_REASONING_EFFORT`.
- `AIResponseValidator` rules, `PatchVerifier` checks (each patch still passes both), `PatchApplier` replacement logic.
- `TestCommandBuilder` (the child keeps its own `--output` folder).
- The other `HealingResult` fields (`status`, `rootCause`, `patchType`, confidences, `reason`, `retryCount`).
- Healing in parallel workers beyond the existing lock semantics; the stale lock timeout.
- `harness/reporters/summary-reporter.ts` and `harness/agent/execute.ts` (`sourceChanges` already lists every changed file).
- Retrying after a `MANUAL` outcome.

## Preconditions
- Self-healing enabled (no `SELF_HEALING_DISABLED=true`) and `OPEN_API_KEY` with credits, for the end-to-end check.
- Day25 specs pass with healing off (`yarn harness:run-tests`).
- REQ-008 implemented (rerun child does not write into the parent's folder).

## Actors
- `HealingEngine` / `TestRerunner` / collectors (parent test process and rerun child process).
- A human or `yarn agent:execute` running Playwright with healing on.

## User Flow
1. A locator fails in the parent; the collector writes `artifacts/{project}/{test_title}/` and `HealingEngine.handle()` starts attempt 1 on that folder.
2. The AI proposes a patch; the engine locks and backs up the source file, applies and verifies the patch, and reruns the test with `HEALING_RERUN=true` and the rerun artifact folder of this attempt.
3. The rerun passes → `HEALED`; every kept patch stays in the source.
4. The rerun fails on the patched locator → the patch is undone and the next attempt analyses the same folder.
5. The rerun fails elsewhere → the patch is kept, the child's folder holds the new failure (its `component.ts` is the currently patched source), and the next attempt analyses it; if the new failure is in another source file, that file is locked and backed up before its patch.
6. The chain ends `HEALED`, or `MANUAL` / `FAILED` (AI says manual, budget exhausted, lock unavailable, error) with every touched file restored.

## Acceptance Criteria
- [ ] AC1: `TestRerunner.run()` starts the child with `HEALING_RERUN=true` and an environment variable naming a per-attempt rerun artifact folder inside the folder the attempt analysed (name pattern from `config/framework.config.ts`); a stale folder of the same name is removed before the rerun.
- [ ] AC2: In a child with `HEALING_RERUN=true` and the rerun folder set, a failed CSS/XPath action and a failed assertion each write `metadata.json`, `dom.html`, `screenshot.png` and `component.ts` into the rerun folder, leave the parent's folder unchanged, do not call `HealingEngine.handle()`, and re-throw the original error. With `HEALING_RERUN=true` and no rerun folder, nothing is collected (REQ-008 unchanged).
- [ ] AC3: After a failed rerun whose `metadata.json` `failedLocator` equals the proposal's `newValue`, only that attempt's patch is undone (earlier kept patches remain) and the next attempt analyses the same folder as this attempt.
- [ ] AC4: After a failed rerun whose `failedLocator` differs from `newValue` (including `""` for an assertion failure), the patch is kept and the next attempt analyses the rerun folder, whose `component.ts` equals the patched source file.
- [ ] AC5: When an attempt patches a source file not yet touched in this `handle()` call, the engine acquires its `HealingLock` and backs up its pre-healing content before applying the patch; all locks acquired in the call are released when it returns.
- [ ] AC6: When the chain ends `HEALED`, all kept patches stay in their files; when it ends `MANUAL` or `FAILED` (including an unexpected engine error), every file touched in the call is restored to its content before healing started.
- [ ] AC7: `frameworkConfig.maxHealingRetries` is `2`; the total number of attempts in one `handle()` call (wrong-proposal retries plus next-failure steps) never exceeds it, and the timeout extension stays `healingTimeoutPerRetryMs × maxHealingRetries`.
- [ ] AC8: The console shows each kept patch (`file`, `oldValue → newValue`) and the final `HEALED` line lists all patches of the chain; each attempt's `prompt.txt` / `ai-response.*` are written into the folder that attempt analysed, so no attempt overwrites another's files.
- [ ] AC9: A `HEALED` result carries the list of all kept patches in the order they were applied, each with source file, `field`, `oldValue` and `newValue`; `originalLocator`, `healedLocator` and `sourceFile` are removed from `HealingResult`; a `MANUAL` / `FAILED` / `SKIPPED` result has no patch list. Outcome handling in `Component.ts` / `base.ts` is unchanged (it only reads `status`).
- [ ] AC10: `.claude/rules/self-healing.md` describes the chain (classification, keep / undo, restore-all), the rerun artifact folder, multi-file locks and backups, the attempt budget, and rewords the REQ-008 rule to "never write into the parent's artifact folder in a rerun process".

## Expected Results
- A Day25 test with two broken locators in `BillingAddressComponent` ends `HEALED` with both locators fixed in the source.
- Two broken locators in different component files are both fixed, each file locked and backed up.
- A chain that cannot finish leaves every source file exactly as before healing.
- A test with one broken locator behaves as today (attempt 1 heals it, the rerun passes).

## Error Cases
- E1: When the rerun fails without writing `metadata.json` in its rerun folder (e.g. a failure outside `withHealing()` and assertions, or a crash), the attempt counts as "patched locator still fails": the patch is undone and the next attempt analyses the same folder.
- E2: When the next failure is in a source file whose lock is held by another worker, the chain stops: every touched file is restored and the result is `FAILED` with a reason naming the locked file.
- E3: When the budget is exhausted with patches kept, every touched file is restored and the result is `FAILED` with a reason listing the kept patches and the last failure.
- E4: When a later attempt returns `MANUAL`, every touched file is restored and the result is `MANUAL`.
- E5: When the validator or `PatchVerifier` rejects a later proposal, the earlier kept patches remain and the next attempt (if the budget allows) analyses the same folder.

## Test Data
- None (Day25 specs; broken locators are local, uncommitted changes restored after each run).
- Same file: `BillingAddressComponent.firstNameInputSel` → `#BillingNewAddress_FirstNameX` and `lastNameInputSel` → `#BillingNewAddress_LastNameX`.
- Two files: one locator in `BillingAddressComponent` and one in a component used later in the same Day25 checkout flow (chosen in the plan).
- One file, one locator: `firstNameInputSel` only (regression of today's behaviour).

## Notes
- Attempt budget: one shared budget (simpler than separate per-locator and per-test limits), `maxHealingRetries: 2` (human decision). Two broken locators are healed only when both proposals are right first time; one wrong guess or a third broken locator ends `FAILED` with everything restored. Worst case 2 × `healingTimeoutPerRetryMs` (120 s) per failing test.
- Only a rerun that passes proves the patches; partial chains are never kept.
- `BackupManager.create()` overwrites `<file>.bak` today; with several patches on one file the pre-healing content must not be lost, and undoing one patch must not undo earlier kept ones. The plan decides how (e.g. keep the first backup per file and revert a single patch separately).
- `HealingResult` gains a patch list (human decision). `originalLocator` / `healedLocator` / `sourceFile` are written only by `HealingEngine` and read nowhere (checked with grep), so removing them affects no caller; `.claude/rules/self-healing.md` shows the new shape.
- The rerun child collects again (into its own folder), which partly reverses REQ-008's "no collection in a rerun"; the guarantee REQ-008 needs — the parent's folder is never overwritten — is kept.
- REQ-007 (retry feedback) builds on this classification and is implemented afterwards.
- `ai/self-healing/`, `models/components/Component.ts`, `tests/fixtures/`, `config/framework.config.ts` and `.claude/rules/` are guarded by the PreToolUse hook; implement in an interactive session (as REQ-005 / REQ-006 / REQ-008).
