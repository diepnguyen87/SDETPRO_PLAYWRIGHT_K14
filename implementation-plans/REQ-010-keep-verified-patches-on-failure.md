# Implementation Plan: Keep Verified Patches When a Healing Chain Does Not End HEALED

Status: Accepted
Requirement: knowledge-base/requirements/REQ-010-keep-verified-patches-on-failure.md

## Objective

`config/framework.config.ts` gets a boolean switch `keepVerifiedPatchesOnFailure: false`. `HealingEngine` reads only this value. When a chain ends `MANUAL` or `FAILED` (budget exhausted, or the next source file is locked), the engine restores every touched file as today if the switch is off. If the switch is on, it keeps the verified patches (`state.patches`) in their files. It restores only the backed-up files that hold no kept patch, keeps every `.bak`, logs one line listing the kept patches, and returns them in `HealingResult.patches`. An unexpected engine error still restores every touched file, whatever the switch. Wrong patches are still undone at once, as today.

## Acceptance Criteria Traceability

This is a self-healing pipeline requirement, so no spec is added. Three kinds of check are used:
- **Keep script** (Verification step 4): a one-off script `<scratch>/req010-keep.mts` in the session scratchpad, outside the repo, run with `yarn tsx` from the project root. It has the same set-up as the REQ-009 chain script and the REQ-007 engine script. It drives `HealingEngine.handle(folder, testInfo)` with `FailureAnalyzer.prototype.analyze` and `TestRerunner.run` stubbed, so it needs no OpenAI and no browser. It works on temp copies of `BillingAddressComponent.ts` (A) and `PaymentMethodComponent.ts` (B). It sets `frameworkConfig.keepVerifiedPatchesOnFailure` and `maxHealingRetries` per case on the imported object, not in the config file. Each case runs with the switch `off` and `on` unless stated.
- **Greps and review** (Verification steps 3 and 7).
- **End-to-end runs** (Verification steps 5–6): Playwright with healing on and OpenAI. Who sets the switch to `true` for these runs, or whether they run at all, follows the human's answer to Q1 (see Verification, before step 5).

`pre(A)` means the copy's content before `handle()`, and `kept(A)` means `pre(A)` with the kept patches applied.

| ID | Covered by (spec › flow step) | Assertion |
|---|---|---|
| AC1 | `config/framework.config.ts` review + greps (Verification step 3) | `keepVerifiedPatchesOnFailure: false` in `frameworkConfig`; `grep -n "keepVerifiedPatchesOnFailure" ai/self-healing/HealingEngine.ts` only matches `frameworkConfig.keepVerifiedPatchesOnFailure`; `grep -rn "process.env" ai/self-healing/HealingEngine.ts` shows only the existing `SELF_HEALING_DISABLED`, `HEALING_RERUN` and `HEALING_RERUN_ARTIFACT_FOLDER` reads; `git diff harness/ playwright.config.web.js package.json` is empty |
| AC2 | Keep script cases `budget`, `manual`, `locked` with the switch `off` | A and B byte-equal to `pre(A)` / `pre(B)`; the result has no `patches` key; status and reason as after REQ-009 (`FAILED` `Max attempts (2) exhausted; kept patches: …` / `MANUAL` / `FAILED` `Source file locked by another worker: <B>`); no `Kept … verified patch` console line |
| AC3 | Keep script case `budget` with the switch `on`: budget 2, attempt 1 kept on A (`firstNameInputSel`), attempt 2 kept on A (`lastNameInputSel`), each rerun fails at a new locator | Status `FAILED`; A equals `kept(A)` (both patches present, nothing else changed); `patches` deep-equals `[{ sourceFile: A, field: "firstNameInputSel", … }, { sourceFile: A, field: "lastNameInputSel", … }]` in that order; no `Restored <A>` console line |
| AC4 | Keep script case `manual` with the switch `on`: attempt 1 kept on A, attempt 2 returns `patchType: MANUAL` | Status `MANUAL` with `reason` / `rootCause` from attempt 2; A equals `kept(A)`; `patches` holds attempt 1's patch |
| AC5 | Keep script case `locked` with the switch `on`: attempt 1 kept on A; the attempt-1 rerun writes `sourceFile` = B and the script creates `<B>.healing.lock` before returning | Status `FAILED`, reason `Source file locked by another worker: <B>`; A equals `kept(A)`; B equals `pre(B)` and `<B>.bak` does not exist; `<B>.healing.lock` still exists (the other worker's); `<A>.healing.lock` released; `patches` holds attempt 1's patch |
| AC6 | Keep script cases `wrong-then-budget` (budget 3: attempt 1 kept on A; attempt 2 rerun fails on its own `newValue`; attempt 3 rerun writes no `metadata.json`), `validator-then-manual` (attempt 1 kept; attempt 2 `patchConfidence: 50`; attempt 3 `MANUAL`) and `verify-then-budget` (attempt 1 kept; attempt 2's `PatchVerifier.verify` stubbed to throw), all with the switch `on` | In each case A equals `kept(A)` with only attempt 1's patch (attempts 2–3's `newValue` absent from A); `patches` has exactly 1 entry |
| AC7 | Keep script case `engine-error`, switch `off` and `on`: attempt 1 kept on A, the attempt-2 `analyze` stub resolves `null`, so `runSingleAttempt()` throws a `TypeError` at `analysis.rootCause` outside its `try` blocks (a throwing `TestRerunner.run` stub would be caught by the rerun `catch` instead) | Status `FAILED`, reason starts with `Unexpected engine error:`; A equals `pre(A)` for both switch values; no `patches` key; no lock file left |
| AC8 | Keep script cases `budget` / `manual` / `locked` (switch `on`) console capture + `.bak` check; end-to-end Verification step 5 (unless Q1 → skip) | Exactly one console line `[HealingEngine] Kept <n> verified patch(es) after <FAILED\|MANUAL>: <file>: <old> → <new>; …` naming every kept patch in order; `<A>.bak` exists and equals `pre(A)` after `handle()`. End to end: the test fails with its original `locator.fill` / `locator.click` error, the log has the `Kept 2 verified patch(es) after FAILED` line, `BillingAddressComponent.ts.bak` exists |
| AC9 | Review of `.claude/rules/self-healing.md` (Verification step 7) | Lifecycle steps 4 (MANUAL / lock bullets) and 5 describe both switch values, the default `false`, what is kept (kept patches, `.bak`) or restored (files without a kept patch; every file on an engine error); Healing Result says `patches` is set on `HEALED`, and on `MANUAL` / `FAILED` when the switch is on and patches were kept; the rule reads "**Never keep a partial chain** unless `keepVerifiedPatchesOnFailure` is on — …" |
| E1 | Keep script case `first-fails` with the switch `on` and `off`: budget 2, both attempts' reruns fail on their own `newValue` | Status `FAILED`; A equals `pre(A)`; no `patches` key; no `Kept …` console line |
| E2 | Keep script case `undone-file` with the switch `on`: attempt 1 kept on A; the attempt-1 rerun writes `sourceFile` = B; attempt 2 patches B, its rerun fails on its own `newValue` (undone); budget 2 | Status `FAILED`; A equals `kept(A)`; B equals `pre(B)` and `<B>.bak` exists (B was backed up); console has `Restored <B> to its pre-healing content.`; `patches` lists only A's patch |
| E3 | Keep script case `engine-error` with the switch `on` (AC7) | As AC7: every touched file equals its `pre` copy, status `FAILED`, reason `Unexpected engine error: …` |

## Scenarios

Every Playwright run starts from a clean tree and `yarn harness:clean`, with a fresh guest context (empty cart). Local breakages and the local switch value are never committed. After each run the files are restored with `git checkout -- <file>` and every `.bak` is deleted. Logs and pre-run copies go to `<scratch>`.

1. **Keep script (AC2–AC8, E1–E3).** The script copies A and B into `<scratch>/src/`. It breaks `firstNameInputSel` / `lastNameInputSel` in A and `creditCardSel` in B with string replaces, and saves `pre(A)` / `pre(B)`. It writes a fake parent folder `<scratch>/artifacts/p/` with a full `metadata.json` (`failureSource` `ACTION`, `sourceFile` A in the normalized form, all other fields set) and empty `dom.html`, `screenshot.png`, `component.ts`. Stubs:
   - `FailureAnalyzer.prototype.analyze` returns the next queued `FailureAnalysis` (or `MANUAL`).
   - `TestRerunner.run(command, folder)` writes per case a full `metadata.json` into `folder` and rejects, rejects without writing, resolves, or throws.
   - `console.log` / `console.error` are wrapped to capture the engine lines.

   It calls `HealingEngine.handle(<p>, fakeTestInfo)` (`{ timeout: 60000, setTimeout() {}, attach: async () => {} }`) for every case and switch value in the table. Before each case it resets the copies, removes `.bak` / lock files and the artifact folder. It prints `OK <case>/<switch>` or the failing assertion, and exits 0/1.
2. **Three broken locators, switch on (Expected Result 1, AC8 end to end).** Set `keepVerifiedPatchesOnFailure: true` locally. Break `BillingAddressComponent.firstNameInputSel` → `#BillingNewAddress_FirstNameX`, `lastNameInputSel` → `#BillingNewAddress_LastNameX`, `PaymentMethodComponent.creditCardSel` → `input[value='Payments.ManualX']`. Budget 2 (default). Run 1: attempts 1 and 2 keep the first- and last-name patches; the chain ends `FAILED`. The test fails with its original first-name error, both billing breakages are gone from the source, `creditCardSel` is still broken, and `BillingAddressComponent.ts.bak` holds the broken pre-run content. Run 2 (no reset): the first failure is `creditCardSel`; attempt 1 heals it and the result is `HEALED`.
3. **Switch off, same breakages (Expected Result 2).** The config is restored to `false` and the same three locators are broken. The chain ends `FAILED` and both component files are `cmp`-equal to their pre-run copies, as after REQ-009.

## Reuse

- `HealingEngine` chain from REQ-009 / REQ-007, unchanged: `runSingleAttempt()` (per-attempt undo, `state.patches`, lock / backup of a new file, the `FAILED` lock result), `classifyRerun()`, `recordFailure()`, `archiveAnalysis()`, `readMetadata()`, and the `catch (unexpectedError)` in `handle()` that calls `restoreAll(state)` (AC7 / E3 need no change).
- `restoreAll(state)`: unchanged. It is still called for the switch off and for an engine error.
- `BackupManager.restore(sourceFile)`: copies `<file>.bak` over the file and leaves the `.bak` in place, so the `.bak` stays for review in every case. `BackupManager.create()`, `HealingLock`, `PatchApplier`, `PatchVerifier`, `AIResponseValidator`, `FailureAnalyzer`, `TestRerunner`, `TestCommandBuilder`, `buildPrompt()`: unchanged.
- `models/ai/HealingResult.ts`: `patches?: HealingPatch[]` already exists and carries no "HEALED only" restriction in the type, so it is unchanged.
- `Component.withHealing()` / `tests/fixtures/base.ts`: unchanged. A `MANUAL` / `FAILED` result re-throws the original error, so the test still fails (AC8).
- `harness/agent/execute.ts` and `harness/reporters/summary-reporter.ts`: unchanged. Kept patches appear as changed files in `sourceChanges` / "Healing patches (uncommitted, review them)".
- `tests/web/Day25/TestCheapComponent.spec.ts`, `OrderTestFlow.inputBillingAddress()` / `selectPaymentMethod()`, `BillingAddressComponent.firstNameInputSel` / `lastNameInputSel`, `PaymentMethodComponent.creditCardSel`: used as they are; breakages are local only.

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
- `config/framework.config.ts`: new `keepVerifiedPatchesOnFailure: false` in `frameworkConfig` (after `healingFeedbackMaxChars`). It is a plain boolean literal (no `process.env` read), so `typeof` is `boolean` and a human turns it on only by editing the file.

### Self-healing pipeline
- `ai/self-healing/HealingEngine.ts`:
  - New private `endWithoutHeal(result: HealingResult, state: ChainState): HealingResult`, the single exit of a chain that is not `HEALED`:
    - Switch off (`!frameworkConfig.keepVerifiedPatchesOnFailure`) or `state.patches` empty (E1): `this.restoreAll(state)` and return `result` unchanged (no `patches`).
    - Switch on with kept patches: build `keptFiles = new Set(state.patches.map(p => p.sourceFile))`. For each file in `state.pristine` that is not in `keptFiles`, `BackupManager.restore(path.resolve(file))` with the same log / `CRITICAL` handling as `restoreAll()` (E2). Files in `keptFiles` are not touched: they hold the pre-healing content plus the kept patches, because each wrong patch was already undone in `runSingleAttempt()`. Log one line `[HealingEngine] Kept <n> verified patch(es) after <result.status>: <file>: <old> → <new>; …` (AC8). Return `{ ...result, patches: [...state.patches] }`.
    - To share the restore-one-file code, `restoreAll()` is split into a private `restoreFile(sourceFile: string)` (the existing `try` / log / `CRITICAL` body) called in its loop. `restoreAll()` keeps its name and behaviour.
  - `runHealingLoop()`:
    - `if (outcome.status !== "HEALED") this.restoreAll(state); return outcome;` becomes `return outcome.status === "HEALED" ? outcome : this.endWithoutHeal(outcome, state);`. This covers `MANUAL` (AC4) and the lock `FAILED` (AC5).
    - Budget exhausted: the `this.restoreAll(state)` call before building the result is removed, and the built `FAILED` result is returned through `this.endWithoutHeal(…, state)` (AC3). The comment `// Budget exhausted — never keep a partial chain` becomes `// Budget exhausted — kept patches stay only with keepVerifiedPatchesOnFailure`. The reason text is unchanged.
  - `handle()`: the `catch (unexpectedError)` still calls `restoreAll(state)` (AC7, no change). The doc comment line `Keeps patches only when a rerun passes; restores every touched file otherwise.` becomes `Keeps patches when a rerun passes; on MANUAL / FAILED restores every touched file, or keeps the verified patches when frameworkConfig.keepVerifiedPatchesOnFailure is on; an engine error always restores.`
  - `ChainState`, `runSingleAttempt()` and every other method: unchanged.

### Documentation
- `.claude/rules/self-healing.md`:
  - **HealingEngine Lifecycle, step 4:** the MANUAL bullet becomes "… return `MANUAL` (touched files restored, or kept patches kept — see step 5)". The lock bullet's "restore every touched file, return `FAILED`" gets the same pointer.
  - **Step 5:** "Budget exhausted → return `FAILED` (reason lists the kept patches and the last failure), release all locks." Then a new paragraph on the end of a chain that is not `HEALED`: with `frameworkConfig.keepVerifiedPatchesOnFailure` off (default `false`, only a human sets it to `true` in `config/framework.config.ts`; no environment or CLI override, also under `yarn agent:execute`), `MANUAL` / `FAILED` restore every file backed up in the call. With it on, the kept patches (rerun failed at a different point) stay in their files, files without a kept patch are restored, every `.bak` stays, the console logs `[HealingEngine] Kept <n> verified patch(es) after <status>: …`, the result carries `patches`, and the test still fails with its original error. An unexpected engine error restores every touched file whatever the switch. The rest of step 5 (reason wording) is unchanged.
  - **Healing Result:** `patches?: HealingPatch[]   HEALED, or MANUAL / FAILED with keepVerifiedPatchesOnFailure on and patches kept; in order: { sourceFile, field, oldValue, newValue }`.
  - **Rules:** "**Never keep a partial chain** — only a passing rerun proves the patches; every touched file is restored otherwise." becomes "**Never keep a partial chain** unless `keepVerifiedPatchesOnFailure` is on — only a passing rerun proves the patches; otherwise every touched file is restored. With the switch on only the kept patches stay (a wrong patch is still undone at once), and an engine error still restores every file. Never turn the switch on automatically (environment variable, CLI flag, runner, CI)."

## Out of Scope

- The classification of a failed rerun (strict `failedLocator === newValue`, REQ-009 / TD-005).
- The attempt budget, lock, backup, validator, verifier, prompt and retry feedback (REQ-007).
- `HEALED` behaviour.
- `harness/agent/execute.ts`, `harness/reporters/summary-reporter.ts`, `.claude/skills/debug-failure/SKILL.md`.
- Any automatic way to turn the switch on (environment variable, CLI flag, `yarn agent:execute`, CI).
- Removing `.bak` files after a run.
- The `FAILED` budget reason text (it already lists the kept patches; with the switch off they are restored, as today).
- Moving TD-007 to *Resolved* in `knowledge-base/technical-debt.md` (done with the human on acceptance, as for earlier TDs; see Q2).

## Risks

- **Kept patch can be wrong.** Getting past locator A proves it matches *an* element, not the right one. A wrong patch can make the test fail later at B and stay in the source. Mitigation: the switch defaults to `false`, the console line and `patches` name every kept patch, and the `.bak` / `git diff` let the human review it.
- **`.bak` overwritten by the next run.** `BackupManager.create()` runs once per file per `handle()` call. A second run on a file that still holds run 1's kept patches overwrites `<file>.bak` with that patched content. The pre-healing content of run 1 then lives only in git. This is acceptable because runs start from a clean tree under `yarn agent:execute`, and the requirement keeps `.bak` handling out of scope.
- **TD-005 template locators.** A wrong template patch is classified "failed at a different point" and, with the switch on, would now stay in the source after `FAILED`. Mitigation: the switch defaults to `false`, and the human reviews the kept patches.
- **Test fails while the source changed.** In a plain or CI run with the switch on, the source is modified although the test failed. CI uses the committed value `false`.
- **Engine error after kept patches.** `endWithoutHeal()` itself could throw (e.g. a `restoreFile` error is caught and logged, so only a bug would throw). It runs inside the `try` of `handle()`, so an unexpected throw falls into the `catch` and restores every file (AC7).
- **OpenAI non-determinism.** Verification steps 5–6 need right first-time proposals. If the AI returns `MANUAL` or a wrong value, record the run and retry once. The keep script covers every branch deterministically.
- **Timeout.** Run 1 of Scenario 2 makes two AI calls and two checkout reruns within 60 s + 2 × 60 s, as in REQ-009 step 10 (passed in 1.8 min). If Playwright kills the worker mid-chain, the kept patches stay whatever the switch (existing exposure).
- **Hook guard.** `ai/self-healing/`, `config/framework.config.ts` and `.claude/rules/` are guarded by the PreToolUse hook. Implement in an interactive session (as REQ-005 … REQ-009).

## Open Questions

- Q1: The end-to-end check (Verification steps 5–6) needs `keepVerifiedPatchesOnFailure: true` in `config/framework.config.ts`. AC1 says only a human turns it on. Is it acceptable that the implementer sets it to `true` locally for these runs only and restores the file from git right after (never committed, checked by `git diff config/framework.config.ts` in step 8)? The alternative is to skip the end-to-end runs and rely on the keep script, or to have the human flip the switch for these runs.
  → A: (a) — the implementer sets `keepVerifiedPatchesOnFailure: true` locally for the end-to-end runs only, restores `config/framework.config.ts` from git right after, never commits it (checked by `git diff config/framework.config.ts`).
- Q2: Should this change also move TD-007 to *Resolved* in `knowledge-base/technical-debt.md`? The plan leaves it out: the file is listed in Relevant Files only because it was read for the design (TD-007), and is not changed.
  → A: Yes — move TD-007 to *Resolved* in `knowledge-base/technical-debt.md` with "Resolved by REQ-010" as part of this change.

## Human Review Notes

## Verification

1. `yarn tsc --noEmit`: 0 errors.
2. `yarn harness:check-arch ai/self-healing/HealingEngine.ts config/framework.config.ts`: PASSED. `yarn playwright test --list --config=playwright.config.web.js`: lists all specs.
3. Greps:
   - `grep -n "keepVerifiedPatchesOnFailure: false" config/framework.config.ts`: 1 match.
   - `grep -n "keepVerifiedPatchesOnFailure" ai/self-healing/HealingEngine.ts`: only `frameworkConfig.keepVerifiedPatchesOnFailure` reads.
   - `grep -n "process.env" ai/self-healing/HealingEngine.ts`: only the existing `SELF_HEALING_DISABLED`, `HEALING_RERUN`, `HEALING_RERUN_ARTIFACT_FOLDER` reads.
   - `grep -c "restoreAll(state)" ai/self-healing/HealingEngine.ts`: 2 (the engine-error `catch` and `endWithoutHeal()`).
   - `git diff --stat models/ tests/ harness/ knowledge-base/ ai/self-healing/FailureAnalyzer.ts ai/self-healing/TestRerunner.ts ai/self-healing/BackupManager.ts`: empty (per Q2 the plan does not change `knowledge-base/technical-debt.md`; only a `→ A:` yes under Q2 would allow that one file in the diff).
4. Keep script: `yarn tsx <scratch>/req010-keep.mts` prints `OK` for `budget`, `manual`, `locked`, `wrong-then-budget`, `validator-then-manual`, `verify-then-budget`, `engine-error`, `first-fails`, `undone-file`, each with the switch `off` and `on` where the table says so; exit 0. Afterwards `git status` shows no change under `models/` (copies only).
   Steps 5–6 follow the human's answer to Q1; the implementer does not pick a path itself:
   - **Q1 → local flip:** the implementer sets the switch to `true` locally for steps 5–6 only and restores `config/framework.config.ts` from git at the end of step 6.
   - **Q1 → human flips:** the implementer stops before step 5 and records `Blocked: waiting for the human to set keepVerifiedPatchesOnFailure: true` in Implementation Notes; the implementer never edits the switch value.
   - **Q1 → skip:** steps 5–6 are not run; Implementation Notes record `Not automated: end-to-end steps 5–6 skipped per Q1`, and AC8 rests on the keep script only.
   - With no `→ A:` answer under Q1, the implementer treats it as "skip".
5. Three broken locators, switch on (Scenario 2, run 1; see Q1): set the switch to `true` locally, break the three locators, save `<scratch>/req010-billing.pre.ts` / `<scratch>/req010-payment.pre.ts`, `yarn harness:clean`, then `yarn playwright test tests/web/Day25/TestCheapComponent.spec.ts --config=playwright.config.web.js --project="Desktop Chromium" 2>&1 | tee <scratch>/req010-run1.log`. Expect:
   - the test fails with its original `#BillingNewAddress_FirstNameX` error
   - `Patch kept on attempt 1`, `Patch kept on attempt 2`, `Max retries (2) exhausted.`, and `Kept 2 verified patch(es) after FAILED: …FirstNameX → …; …LastNameX → …`
   - `BillingAddressComponent.ts` has no `X` breakage; `PaymentMethodComponent.ts` still has `input[value='Payments.ManualX']` and `cmp` equals its pre-run copy (never patched)
   - `BillingAddressComponent.ts.bak` exists and `cmp` equals `<scratch>/req010-billing.pre.ts`
   - `summary.json` shows the test `failed` with healing `FAILED`, and `sourceChanges` lists `BillingAddressComponent.ts`
6. Run 2 (no reset, Scenario 2): `yarn harness:clean`, same command with `tee <scratch>/req010-run2.log`. Expect `passed`, `HEALED on attempt 1 | input[value='Payments.ManualX'] → …`, and no `X` breakage left in either file. Then restore both files and the config from git and delete the `.bak` files. Switch off (Scenario 3): break the same three locators, run once and expect `FAILED`, no `Kept` line, both files `cmp`-equal to their pre-run copies. Restore from git and delete the `.bak` files.
7. Review `.claude/rules/self-healing.md` against AC9.
8. `yarn harness:run-tests tests/web/Day25/TestCheapComponent.spec.ts tests/web/Day25/TestStandardComponent.spec.ts`: passed (healing off, no breakage). `yarn harness:check-scope implementation-plans/REQ-010-keep-verified-patches-on-failure.md`: PASSED. `git status` shows no breakage, no `.bak`, no lock file, and `git diff config/framework.config.ts` shows only the new `keepVerifiedPatchesOnFailure: false` line.

Project: Desktop Chromium for all runs.

## Review Resolution

OpenAI plan review: `implementation-review/REQ-010-keep-verified-patches-on-failure.plan.json` — verdict `APPROVE`, 1 finding.

- F1 Accepted: `→ A:` answers to Q1/Q2 are the human's to write, so the plan does not answer them itself; instead Verification now spells out each Q1 path before step 5 (local flip by the implementer / human flips → `Blocked:` / skip → `Not automated:`, and no answer = skip), the Traceability intro and the AC8 row point to it, and step 3 states that `knowledge-base/` stays unchanged unless Q2 is answered yes.

## Implementation Notes

Implemented in an interactive session. Changed: `config/framework.config.ts` (`keepVerifiedPatchesOnFailure: false`), `ai/self-healing/HealingEngine.ts` (`endWithoutHeal()` as the single non-HEALED exit, `restoreFile()` split out of `restoreAll()`, budget-exhausted path routed through `endWithoutHeal()`, doc comment), `.claude/rules/self-healing.md` (step 4 MANUAL / lock bullets, step 5 switch paragraph, Healing Result `patches`, the "Never keep a partial chain" rule), `knowledge-base/technical-debt.md` (TD-007 moved to *Resolved* — "Resolved by REQ-010", per Q2).

Deviations:
- D1: Verification step 3 lists `knowledge-base/` in the "must be empty" `git diff --stat`; per the Q2 answer (yes) `knowledge-base/technical-debt.md` changes (TD-007 moved to *Resolved*), as the plan foresees.
- D2: Scripts, logs and pre-run copies live in the session scratchpad (`<scratch>`); the committed config was saved there before the local flip and copied back afterwards (Q1 a).

Gates (after the final change, everything restored):
- `yarn tsc --noEmit` — 0 errors.
- `yarn harness:check-arch` — PASSED.
- `yarn harness:check-scope implementation-plans/REQ-010-keep-verified-patches-on-failure.md` — PASSED (4 changed files).
- `yarn playwright test --list --config=playwright.config.web.js` — 70 tests in 14 files.
- Step 3 greps: `keepVerifiedPatchesOnFailure: false` 1 match in the config; in `HealingEngine.ts` only the `frameworkConfig.keepVerifiedPatchesOnFailure` read (plus comments); `process.env` only `HEALING_RERUN` (×2), `HEALING_RERUN_ARTIFACT_FOLDER`, `SELF_HEALING_DISABLED`; `restoreAll(state)` 2 (engine-error `catch`, `endWithoutHeal()`); `git diff --stat` of `models/ tests/ harness/ FailureAnalyzer.ts TestRerunner.ts BackupManager.ts playwright.config.web.js package.json` empty, `knowledge-base/` only `technical-debt.md` (D1). `git diff config/framework.config.ts` shows only `+    keepVerifiedPatchesOnFailure: false,`.

Tests:
- Step 4 `yarn tsx <scratch>/req010-keep.mts` — `OK` budget, manual, locked, engine-error, first-fails (each `off` and `on`), wrong-then-budget, validator-then-manual, verify-then-budget, undone-file (`on`); `ALL OK`; no change under `models/`.
- Step 5 (switch `true` locally, Q1 a; first name + last name + `creditCardSel` broken): start 2026-12-11T12:39:48Z — exit 1; `Patch kept on attempt 1` (first name, next failure last name), `Patch kept on attempt 2` (last name, next failure `input[value='Payments.ManualX']`), `Max retries (2) exhausted.`, `Kept 2 verified patch(es) after FAILED: …FirstNameX → …FirstName; …LastNameX → …LastName`; the parent test failed with its original `waiting for locator('#opc-billing').locator('#BillingNewAddress_FirstNameX')`; `BillingAddressComponent.ts` has both locators fixed, `PaymentMethodComponent.ts` `cmp`-equal to its pre-run copy (still `Payments.ManualX`); `BillingAddressComponent.ts.bak` `cmp`-equal to the pre-run copy; `summary.json` `failed` / `FAILED`, `sourceChanges` lists `BillingAddressComponent.ts` (and its `.bak`).
- Step 6 run 2 (no reset): start 2026-12-11T12:41:35Z — exit 0, `1 passed (1.0m)`, `HEALED on attempt 1 | input[value='Payments.ManualX'] → #paymentmethod_2 (models/components/checkout/PaymentMethodComponent.ts)`; no `X` breakage left; `summary.json` `passed` / `HEALED`. Both files restored from git, `.bak` deleted, config copied back to the committed version (`false`).
- Step 6 switch off (same three breakages): start 2026-12-11T12:42:46Z — exit 1; two `Patch kept` lines, `Max retries (2) exhausted.`, `Restored models/components/checkout/BillingAddressComponent.ts to its pre-healing content.`, no `Kept` line; both files `cmp`-equal to their pre-run copies. Restored from git, `.bak` deleted.
- Step 8 `yarn harness:run-tests tests/web/Day25/TestCheapComponent.spec.ts tests/web/Day25/TestStandardComponent.spec.ts` — 4 passed, `harness-results/tests/2026-12-11T12-44-24-172Z.json`.

## Human Code Review Notes

## Code Review Resolution

OpenAI code review: `implementation-review/REQ-010-keep-verified-patches-on-failure.code.json`, verdict `APPROVE`, 0 findings. No code change.

## Commit Message

```text
Implement REQ-010: keep verified patches when healing fails

- frameworkConfig.keepVerifiedPatchesOnFailure (default false, set
  only by a human; no env / CLI override).
- HealingEngine.endWithoutHeal() is the single exit of a chain that
  is not HEALED: off restores every touched file as before; on keeps
  the patches whose rerun failed at a different point, restores files
  without a kept patch, keeps the .bak files, logs "Kept <n> verified
  patch(es) after <status>" and returns them in patches. An engine
  error still restores everything.
- .claude/rules/self-healing.md documents the switch; TD-007 resolved.

OpenAI code review: APPROVE, 0 findings. 4 Day25 passed.
```

## Relevant Files

- knowledge-base/requirements/REQ-010-keep-verified-patches-on-failure.md
- knowledge-base/technical-debt.md
- ai/self-healing/HealingEngine.ts
- config/framework.config.ts
- .claude/rules/self-healing.md
- ai/self-healing/BackupManager.ts
- ai/self-healing/HealingLock.ts
- ai/self-healing/TestRerunner.ts
- ai/self-healing/TestCommandBuilder.ts
- ai/self-healing/PatchVerifier.ts
- ai/self-healing/FailureAnalyzer.ts
- models/ai/HealingResult.ts
- harness/agent/execute.ts
- harness/reporters/summary-reporter.ts
- models/components/checkout/BillingAddressComponent.ts
- models/components/checkout/PaymentMethodComponent.ts
- test-flows/computer/OrderTestFlow.ts
- tests/web/Day25/TestCheapComponent.spec.ts
- implementation-plans/REQ-009-chained-healing-multiple-locators.md
- implementation-plans/REQ-007-healing-retry-feedback.md
