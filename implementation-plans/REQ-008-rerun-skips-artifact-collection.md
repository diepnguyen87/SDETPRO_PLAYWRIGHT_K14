# Implementation Plan: Healing Rerun Does Not Overwrite the Parent's Artifacts

Status: Accepted
Requirement: knowledge-base/requirements/REQ-008-rerun-skips-artifact-collection.md

## Objective

A healing rerun child process (`HEALING_RERUN=true`, spawned by `TestRerunner.run()`) reports pass/fail only. It no longer runs `ComponentFailureCollector.collect()` / `AssertionFailureCollector.collect()` or `HealingEngine.handle()`. Instead both entry points (`Component.withHealing()` and `withSelfHealingGuard()` in `tests/fixtures/base.ts`) re-throw the original error as soon as they see they are in a rerun process. A new static `HealingEngine.isRerunProcess()` does that check, so the env-var knowledge stays in `HealingEngine`. After a failed rerun, the parent's `metadata.json`, `component.ts`, `dom.html` and `screenshot.png` stay in the artifact folder and match the restored source. `.claude/rules/self-healing.md` is reworded to allow this one check in the callers.

## Acceptance Criteria Traceability

This is a self-healing pipeline requirement. No spec is added. AC1 and AC3 (action) are covered by Playwright runs of a Day25 spec with a local, uncommitted broken locator. AC2 and AC3 (assertion) use a temporary probe spec that the verification creates and deletes. AC4 and E1–E3 need Playwright runs with self-healing on (they cannot use `yarn harness:run-tests`, which disables healing). AC5 is covered by review. In the table, `<folder>` means `artifacts/Desktop Chromium/<test title with \W+ → _>/`.

| ID | Covered by (spec › flow step) | Assertion |
|---|---|---|
| AC1 | `tests/web/Day25/TestCheapComponent.spec.ts` › `@Regression \| Test Cheap Component` › `OrderTestFlow.inputBillingAddress()`, `BillingAddressComponent.firstNameInputSel` locally broken, run with `HEALING_RERUN=true` (Verification step 5) | Test fails with the original `locator.fill` timeout error naming `#BillingNewAddress_FirstNameX`; after `yarn harness:clean` the folder `artifacts/Desktop Chromium/_Regression_Test_Cheap_Component/` does not exist; console has neither `[HealingEngine] Skipping — running inside a healing rerun.` nor `[Component] Healing engine error` (so `collect()` and `handle()` were not called) |
| AC2 | Temporary probe spec `tests/web/Day25/Req008AssertionProbe.spec.ts` (created and deleted by Verification step 6): `page.goto("/")` then `expect(1).toBe(2)`, with `test`/`expect` from `tests/fixtures/base.ts`, run with `HEALING_RERUN=true` | Test fails with the original `expect(received).toBe(expected)` error; `artifacts/Desktop Chromium/Req008_assertion_probe/` does not exist; console has neither `[HealingEngine] Skipping` nor `[base.ts] Assertion healing engine failed unexpectedly` |
| AC3 | Same two runs without `HEALING_RERUN` and with `SELF_HEALING_DISABLED=true`: `yarn harness:run-tests tests/web/Day25/TestCheapComponent.spec.ts` (firstName broken) and the probe spec via `SELF_HEALING_DISABLED=true yarn playwright test …` (Verification step 7) | Each test fails with its original error; console has `[HealingEngine] Skipping — self-healing disabled for this run.` (so `handle()` was called and returned `SKIPPED`); each folder holds `metadata.json`, `component.ts`, `dom.html`, `screenshot.png`; the action folder's `metadata.json` `failedLocator` is `#BillingNewAddress_FirstNameX`, the probe folder's is `""` |
| AC4 | `TestCheapComponent.spec.ts`, self-healing on, `firstNameInputSel` → `#BillingNewAddress_FirstNameX` and `lastNameInputSel` → `#BillingNewAddress_LastNameX` locally broken (Verification step 9) | Console shows `Rerunning test:` and `[HealingEngine] Patch/rerun failed on attempt 1/1: Rerun failed with exit code`; in `<folder>`: `metadata.json` `failedLocator` is `#BillingNewAddress_FirstNameX` and its `timestamp` is earlier than the mtime of `ai-response.json` (the parent writes it before the patch, so before the rerun starts); the mtimes of `metadata.json`, `component.ts`, `dom.html`, `screenshot.png` are all ≤ the mtime of `ai-response.json`; `cmp <folder>/component.ts models/components/checkout/BillingAddressComponent.ts` exits 0 (the restored file still has both local breakages) |
| AC5 | Review of `.claude/rules/self-healing.md` (Entry Points, HealingEngine Lifecycle, Outcome Handling, Rules) | Both entry points say that a rerun process (`HealingEngine.isRerunProcess()`) re-throws the original error before collection and `handle()`. "single healing orchestrator" and "Artifact collection happens before any healing attempt" are reworded to name this check as the only allowed exception. A new rule forbids collecting artifacts in a rerun process. `grep -n "isRerunProcess" .claude/rules/self-healing.md` matches in each of these sections |
| E1 | `TestCheapComponent.spec.ts`, self-healing on, only `firstNameInputSel` locally broken (Verification step 8) | Playwright reports the test passed; console `[HealingEngine] HEALED on attempt 1 \| #BillingNewAddress_FirstNameX → …` and `Rerun passed.`; `harness-results/summary.json` (`run.startedAt` after the command start) test `status` `passed`, healing outcome `HEALED` |
| E2 | Same run as AC4 | Console `[HealingEngine] Patch/rerun failed on attempt 1/1: Rerun failed with exit code <n>` (n ≠ 0) and `[HealingEngine] Source restored from backup.`; `summary.json` test `failed`, healing outcome `FAILED`; `BillingAddressComponent.ts` equals the pre-run local copy (`cmp` with the copy saved in Verification step 9 exits 0) |
| E3 | Same run as AC4, the child's console output piped to the parent | The child's part of the output (after `Rerunning test:`) contains the original Playwright error for `#BillingNewAddress_LastNameX` (`locator.fill` / `waiting for locator(…LastNameX…)`) and none of `[Component] Healing engine error`, `[HealingEngine] Skipping` |

## Scenarios

Every run starts from a clean tree and a guest browser context (Playwright creates a fresh context per test, so the cart is empty). Run `yarn harness:clean` first so old `artifacts/` cannot be mistaken for new ones. Local breakages are never committed; after each scenario restore the file with `git checkout -- <file>` and delete any `.bak`.

1. **Rerun process skips action collection (AC1).** Local change: `firstNameInputSel = "#BillingNewAddress_FirstNameX"`. Run `HEALING_RERUN=true yarn playwright test tests/web/Day25/TestCheapComponent.spec.ts --config=playwright.config.web.js --project="Desktop Chromium"`. Expected: the cart and checkout steps pass and `fill` on the first name times out inside `withHealing()`. `HealingEngine.isRerunProcess()` is true, so the original error is re-thrown without calling `collect()`/`handle()`. `base.ts` re-throws it: it is not a `SelfHealingSuccess` and not an assertion error. No artifact folder is created.
2. **Rerun process skips assertion collection (AC2).** Create the probe spec (title `Req008 assertion probe`; plain title, it is deleted again). Run it with `HEALING_RERUN=true`. Expected: `expect(1).toBe(2)` fails. In `withSelfHealingGuard()` the assertion branch is skipped, the original error is re-thrown and no artifact folder is created. Delete the probe spec afterwards.
3. **Healing disabled still collects (AC3).** Same breakage as scenario 1, run through `yarn harness:run-tests` (sets `SELF_HEALING_DISABLED=true`, no `HEALING_RERUN`). Then the probe spec with `SELF_HEALING_DISABLED=true`. Expected: collectors write the folder and `handle()` returns `SKIPPED` (disabled), as before the change.
4. **Healed (E1).** Only `firstNameInputSel` broken, healing on. Expected: the parent collects, the AI returns a `LOCATOR` patch, the child (`HEALING_RERUN=true`) passes, the result is `HEALED`, and `SelfHealingSuccess` is swallowed by `base.ts`. The test passes.
5. **Rerun fails (AC4, E2, E3).** `firstNameInputSel` and `lastNameInputSel` broken, healing on. Expected: the parent collects (failed locator first name) and the AI patches the first name. The child passes the first name and fails on the last name. It re-throws the Playwright error without collecting and exits non-zero. The parent restores from `.bak` and returns `FAILED`, and the test fails with the original first-name error. The artifact folder holds only the parent's files plus the parent's `ai-response.*` / `prompt.txt`.

## Reuse

- `HealingEngine.handle(context, testInfo)` in `ai/self-healing/HealingEngine.ts`: the `SELF_HEALING_DISABLED` and `HEALING_RERUN` guards and the rest of the method stay unchanged. The rerun guard stays as a safety net for any other caller.
- `TestRerunner.run(command)` in `ai/self-healing/TestRerunner.ts`: unchanged. It sets `HEALING_RERUN: "true"`, pipes the child's stdout/stderr and rejects with `Rerun failed with exit code ${code}` (used for E2/E3).
- `ComponentFailureCollector.collect(params, selectorStr, error)` and `AssertionFailureCollector.collect(error, page, testInfo)` / `isAssertionError(error)` in `ai/self-healing/collectors/`: unchanged, still called first outside a rerun process.
- `BackupManager.create()/restore()`, `PatchApplier`, `PatchVerifier`, `AIResponseValidator`, `FailureAnalyzer`, `TestCommandBuilder`, `HealingLock`, `SelfHealingSuccess`: unchanged.
- `harness/reporters/summary-reporter.ts`: unchanged. It already writes nothing when `HEALING_RERUN=true` and derives `HEALED` / `FAILED` / `DISABLED` from annotations, the AI attachment and console output (used for AC3, E1, E2).
- `harness/agent/run-tests.ts` (`SELF_HEALING_DISABLED=true`, no `HEALING_RERUN`) and `harness/agent/clean.ts`: used as they are.
- `tests/web/Day25/TestCheapComponent.spec.ts`, `OrderTestFlow.inputBillingAddress()` (`test-flows/computer/OrderTestFlow.ts`), and `BillingAddressComponent.firstNameInputSel` / `lastNameInputSel` (filled in this order through `withHealing(…, l => l.fill(…))`) in `models/components/checkout/BillingAddressComponent.ts`: used as they are. The breakages are local only.
- `config/framework.config.ts`: `artifactFolder`, `metadataName`, `componentName`, `domName`, `screenshotName`, `aiResponseName_json` are unchanged and used to locate the files.

## Changes by Layer

### Spec
- None. The probe spec `tests/web/Day25/Req008AssertionProbe.spec.ts` exists only while Verification step 6/7 runs and is deleted afterwards. It is not part of the change and not listed in Relevant Files, so `check-scope` passes only once it is gone.

### TestFlow
- None.

### Page Object
- None.

### Component
- `models/components/Component.ts`, `withHealing()`: the first statement of the outer `catch (e)` becomes `if (HealingEngine.isRerunProcess()) throw e;`, with a one-line comment (`// Rerun child: report pass/fail only, keep the parent's artifacts`). Everything after it is unchanged: `collect()` → `handle()` → `SelfHealingSuccess` / re-throw. No new import, since `HealingEngine` is already imported.

### Test Data
- None.

### Config
- None.

### Self-healing pipeline
- `ai/self-healing/HealingEngine.ts`: new `public static isRerunProcess(): boolean` returning `process.env.HEALING_RERUN === "true"`, with a short doc comment (true in the child spawned by `TestRerunner`; callers skip artifact collection and `handle()`). `handle()` is left literally unchanged. Its own `HEALING_RERUN` guard is not rewritten to call the helper (requirement: guards kept unchanged).
- `tests/fixtures/base.ts`, `withSelfHealingGuard()`: the assertion branch condition becomes `if (AssertionFailureCollector.isAssertionError(error) && !HealingEngine.isRerunProcess())`, and its comment gains "and not in a healing rerun process". The `SelfHealingSuccess` branch and the final `throw error` are unchanged, so in a rerun process an assertion error reaches `throw error` as the same object.

### Documentation
- `.claude/rules/self-healing.md`:
  - Entry Points 1 and 2: add a first bullet: "In a healing rerun process (`HealingEngine.isRerunProcess()`, i.e. `HEALING_RERUN=true`) the original error is re-thrown at once, without collecting artifacts or calling `handle()`, so the child never overwrites the parent's artifact folder."
  - HealingEngine Lifecycle intro: "Neither `Component.ts` nor `base.ts` contains any healing logic beyond calling this method" → "… beyond the `HealingEngine.isRerunProcess()` check before collection and calling this method". Step 1 rerun guard: add "(safety net; the callers already skip `handle()` in a rerun process)".
  - Outcome Handling: add a row "Rerun process (`isRerunProcess()`, before collection)" → `withHealing()`: re-throws original action error; `base.ts`: re-throws original assertion error.
  - Rules: "`HealingEngine` is the single healing orchestrator …" gains "the only check allowed in `Component.ts` / `base.ts` is `HealingEngine.isRerunProcess()` before collection". "Artifact collection happens before any healing attempt — do not reorder this sequence" gains "; in a rerun process neither runs". New rule: "**Never collect artifacts in a healing rerun process** — the child shares the parent's artifact folder (same project and title) and would overwrite it with the patched source and its own error; `/debug-failure` and the next attempt rely on the parent's files." "Never remove `ComponentFailureCollector.collect()` from `withHealing()`'s catch block" stays as is.

## Out of Scope

- Behaviour without `HEALING_RERUN`, including `SELF_HEALING_DISABLED=true` (`harness:run-tests`, evals). The collectors still run.
- The guards in `HealingEngine.handle()`, `HealingLock`, `TestRerunner`, `TestCommandBuilder`, `BackupManager`, `PatchApplier`, `PatchVerifier`, `AIResponseValidator`, `FailureAnalyzer`, `FailedLocatorManager.collect()`.
- Writing the child's failure evidence to another folder; retry feedback / `maxHealingRetries` (REQ-007).
- `implementation-plans/skill-trial.md` (old plan that says artifacts are still collected with `HEALING_RERUN=true`; a historical record, not a rule).

## Risks

- AC4/E1/E2/E3 depend on OpenAI. If the AI returns `MANUAL`, a confidence below 80, or patches a different field, no rerun happens and the scenario proves nothing. In that case record the run and retry once. If it fails again, report it as a deviation rather than changing the breakage to suit the AI.
- In scenario 5 the parent's `inputBillingAddress()` fails first on the first name, so the AI only sees the first-name failure. The child fails on the last name, which is the intended case. If the AI ever patched `lastNameInputSel` instead, `AIResponseValidator` would still accept it (both exist in the source). The rerun would then fail on the first name, which still exercises AC4.
- REQ-007 (Draft) will change `TestRerunner.run()` and the retry count. This change is independent and should land first (requirement Notes). With `maxHealingRetries > 1`, the next attempt's `FailureAnalyzer.analyze(folder)` will read the parent's files, as intended.
- `Component.ts`, `tests/fixtures/base.ts`, `ai/self-healing/` and `.claude/rules/` are guarded by the PreToolUse hook. Implementation must run in an interactive session (as REQ-005 / REQ-006), not headless `yarn agent:implement`.
- mtime comparisons (AC4) have filesystem resolution limits. All parent files are written well before `ai-response.json` (screenshot/DOM, then an OpenAI call of several seconds), so `≤` holds with a wide margin.

## Open Questions

- Q1: Where should the rerun check live? This plan proposes a shared `HealingEngine.isRerunProcess()` called from both callers, which keeps the env-var name in `HealingEngine`. The alternative is an inline `process.env.HEALING_RERUN === "true"` in `Component.ts` and `base.ts`. Is the helper approved, and should it stay separate from the unchanged guard in `handle()`?
  → A: Use the helper `HealingEngine.isRerunProcess()`.
- Q2: Is the rewording of `.claude/rules/self-healing.md` under *Changes by Layer › Documentation* approved? It names `isRerunProcess()` as the only allowed caller-side check, adds "in a rerun process neither runs" to the ordering rule, and adds the new "Never collect artifacts in a healing rerun process" rule.
  → A: Approved — rewrite `.claude/rules/self-healing.md` as described.

## Human Review Notes

## Verification

1. `yarn tsc --noEmit`: 0 errors.
2. `yarn harness:check-arch models/components/Component.ts tests/fixtures/base.ts ai/self-healing/HealingEngine.ts`: PASSED. `yarn playwright test --list --config=playwright.config.web.js`: lists all specs (the probe spec must not exist at this point).
3. Greps: `grep -n "isRerunProcess" models/components/Component.ts tests/fixtures/base.ts ai/self-healing/HealingEngine.ts` gives one match per caller plus the definition. `git diff -- ai/self-healing/HealingEngine.ts` shows only the added method (the guards in `handle()` are untouched).
4. `yarn harness:run-tests tests/web/Day25/TestCheapComponent.spec.ts tests/web/Day25/TestStandardComponent.spec.ts`: passed with healing off and no local breakage (behaviour unchanged when nothing fails).
5. AC1: `yarn harness:clean`. Break `firstNameInputSel` locally. `HEALING_RERUN=true yarn playwright test tests/web/Day25/TestCheapComponent.spec.ts --config=playwright.config.web.js --project="Desktop Chromium" 2>&1 | tee /tmp/req008-ac1.log`. The test fails with the original error. `test ! -e "artifacts/Desktop Chromium/_Regression_Test_Cheap_Component"`. `grep -E "\[HealingEngine\] Skipping|\[Component\] Healing engine error" /tmp/req008-ac1.log` finds no match (exit 1).
6. AC2: create `tests/web/Day25/Req008AssertionProbe.spec.ts` (`import { test, expect } from "../../fixtures/base.js"`; `test("Req008 assertion probe", async ({ page }) => { await page.goto("/"); expect(1).toBe(2); })`). Run `yarn harness:clean`, then `HEALING_RERUN=true yarn playwright test tests/web/Day25/Req008AssertionProbe.spec.ts --config=playwright.config.web.js --project="Desktop Chromium" 2>&1 | tee /tmp/req008-ac2.log`. It fails with `expect(received).toBe(expected)`. `test ! -e "artifacts/Desktop Chromium/Req008_assertion_probe"`. `grep -E "\[HealingEngine\] Skipping|\[base.ts\] Assertion healing" /tmp/req008-ac2.log` finds no match.
7. AC3: `yarn harness:clean`. Run `yarn harness:run-tests tests/web/Day25/TestCheapComponent.spec.ts` (firstName still broken). It fails, and `artifacts/Desktop Chromium/_Regression_Test_Cheap_Component/` holds the 4 files with `failedLocator` `#BillingNewAddress_FirstNameX`. Then `SELF_HEALING_DISABLED=true yarn playwright test tests/web/Day25/Req008AssertionProbe.spec.ts --config=playwright.config.web.js --project="Desktop Chromium" 2>&1 | tee /tmp/req008-ac3.log`. Expect `[HealingEngine] Skipping — self-healing disabled for this run.` and `artifacts/Desktop Chromium/Req008_assertion_probe/` with the 4 files and `failedLocator` `""`. Delete the probe spec (`ls tests/web/Day25/Req008*` finds nothing).
8. E1 (healing on, OpenAI): only `firstNameInputSel` broken; `yarn harness:clean`; note the start time; `yarn playwright test tests/web/Day25/TestCheapComponent.spec.ts --config=playwright.config.web.js --project="Desktop Chromium"`. Expect: passed, `HEALED on attempt 1`, `Rerun passed.`, and `summary.json` with `passed` / `HEALED`. Restore with `git checkout -- models/components/checkout/BillingAddressComponent.ts` and delete the `.bak`.
9. AC4, E2, E3 (healing on, OpenAI): break `firstNameInputSel` → `#BillingNewAddress_FirstNameX` and `lastNameInputSel` → `#BillingNewAddress_LastNameX`. Save a copy with `cp models/components/checkout/BillingAddressComponent.ts /tmp/req008-billing.pre.ts`. Run `yarn harness:clean`, then the same command as step 8 piped to `tee /tmp/req008-ac4.log`. Then check each part:
   - E2: the test failed. The log has `Patch/rerun failed on attempt 1/1: Rerun failed with exit code` and `Source restored from backup.`. `summary.json` shows healing outcome `FAILED`. `cmp models/components/checkout/BillingAddressComponent.ts /tmp/req008-billing.pre.ts` exits 0.
   - AC4: in `artifacts/Desktop Chromium/_Regression_Test_Cheap_Component/`, `metadata.json` `failedLocator` is `#BillingNewAddress_FirstNameX`. Its `timestamp` is earlier than the mtime of `ai-response.json`. `stat -f %m` of `metadata.json`, `component.ts`, `dom.html` and `screenshot.png` is ≤ that of `ai-response.json`. `cmp component.ts models/components/checkout/BillingAddressComponent.ts` exits 0.
   - E3: the log after `Rerunning test:` contains a Playwright error naming `#BillingNewAddress_LastNameX`. `grep -E "\[Component\] Healing engine error|\[HealingEngine\] Skipping" /tmp/req008-ac4.log` finds no match.
   Finally restore with `git checkout -- models/components/checkout/BillingAddressComponent.ts` and delete the `.bak`.
10. `yarn harness:check-scope implementation-plans/REQ-008-rerun-skips-artifact-collection.md`: PASSED (only `Component.ts`, `base.ts`, `HealingEngine.ts`, `.claude/rules/self-healing.md` and the plan changed). `git status` shows no breakage, no probe spec and no `.bak`.

Project: Desktop Chromium for all runs.

## Review Resolution

OpenAI plan review: `implementation-review/REQ-008-rerun-skips-artifact-collection.plan.json`, verdict `APPROVE`, no findings. Its three assumptions already match the plan: `isRerunProcess()` is a pure env check (Self-healing pipeline), the probe spec is deleted before `check-scope` (Spec, Verification steps 7 and 10), and OpenAI-dependent runs are retried once if the AI returns `MANUAL` or low confidence (Risks). No plan body change.

## Implementation Notes

Implemented in an interactive session. Changed: `ai/self-healing/HealingEngine.ts` (new `isRerunProcess()`; `handle()` untouched), `models/components/Component.ts` (first statement of the outer `catch`, after commit `9f63579` restructured the block — the check sits before `let result;`), `tests/fixtures/base.ts` (assertion branch condition + comment), `.claude/rules/self-healing.md` (Entry Points 1 and 2, Lifecycle intro + rerun guard, Outcome Handling row, two reworded rules + new "Never collect artifacts in a healing rerun process" rule).

Deviations:
- D1: Logs and the pre-run copy of `BillingAddressComponent.ts` were written to the session scratchpad (`…/scratchpad/req008-*.log`, `req008-billing.pre.ts`) instead of `/tmp/` (session rule: temporary files go to the scratchpad). Still outside the repo.

Gates (after the final change, breakage restored):
- `yarn tsc --noEmit` — 0 errors.
- `yarn harness:check-arch` (changed files) — PASSED.
- `yarn harness:check-scope implementation-plans/REQ-008-rerun-skips-artifact-collection.md` — PASSED (4 changed files).
- `yarn playwright test --list --config=playwright.config.web.js` — 70 tests in 14 files (no probe spec).
- Step 3: `isRerunProcess` — definition in `HealingEngine.ts`, one call in `Component.ts`, one in `base.ts`; `git diff -- ai/self-healing/HealingEngine.ts` shows only the added method.

Tests:
- Step 4: `yarn harness:run-tests tests/web/Day25/TestCheapComponent.spec.ts tests/web/Day25/TestStandardComponent.spec.ts` — 4 passed (1.5m), `harness-results/tests/2026-12-08T03-23-59-918Z.json`.
- AC1 (step 5, `firstNameInputSel` broken, `HEALING_RERUN=true`): exit 1, `TimeoutError: locator.fill` waiting for `#BillingNewAddress_FirstNameX`; `artifacts/` absent after `harness:clean`; no `[HealingEngine] Skipping` / `[Component] Healing engine error` in the log.
- AC2 (step 6, probe spec, `HEALING_RERUN=true`): exit 1, `expect(received).toBe(expected)`; `artifacts/Desktop Chromium/Req008_assertion_probe` absent; no `[HealingEngine] Skipping` / `[base.ts] Assertion healing` in the log.
- AC3 (step 7): `yarn harness:run-tests tests/web/Day25/TestCheapComponent.spec.ts` — 1 failed as expected (firstName broken), `harness-results/tests/2026-12-08T03-26-30-011Z.json`; folder holds `component.ts`, `dom.html`, `metadata.json`, `screenshot.png`, `failedLocator` `#BillingNewAddress_FirstNameX`. Probe with `SELF_HEALING_DISABLED=true`: exit 1, `Skipping — self-healing disabled for this run.` once, folder with the 4 files, `failedLocator` `""`. Probe spec deleted.
- E1 (step 8, healing on, only firstName broken): command start 2026-12-08T03:27:12Z — exit 0, `1 passed (1.0m)`, child `1 passed (24.2s)`, `Rerun passed.`, `[HealingEngine] HEALED on attempt 1 | #BillingNewAddress_FirstNameX → #BillingNewAddress_FirstName`; `summary.json` `run.startedAt` 2026-12-08T03:27:13.679Z, test `passed` / `HEALED`. Restored from git, `.bak` deleted.
- AC4, E2, E3 (step 9, healing on, firstName + lastName broken): command start 2026-12-08T03:28:26Z — exit 1. E2: `Patch/rerun failed on attempt 1/1: Rerun failed with exit code 1`, `Source restored from backup.`, `summary.json` `failed` / `FAILED`, `cmp` with the pre-run copy exit 0. AC4: `metadata.json` `failedLocator` `#BillingNewAddress_FirstNameX`, `timestamp` 2026-12-08T03:28:46.656Z; mtimes `metadata.json` / `component.ts` / `dom.html` / `screenshot.png` 1796700526 ≤ `ai-response.json` 1796700535 (AI proposed `firstNameInputSel`); `cmp component.ts BillingAddressComponent.ts` exit 0. E3: child output after `Rerunning test:` contains `waiting for locator('#opc-billing').locator('#BillingNewAddress_LastNameX')`; no `[Component] Healing engine error` / `[HealingEngine] Skipping`. Restored from git, `.bak` deleted.
- Final run (C1, clean tree, no local breakage): `yarn harness:run-tests tests/web/Day25/TestCheapComponent.spec.ts tests/web/Day25/TestStandardComponent.spec.ts` — 4 passed, `harness-results/tests/2026-12-09T01-11-28-817Z.json`.

## Human Code Review Notes

## Code Review Resolution

OpenAI code review: `implementation-review/REQ-008-rerun-skips-artifact-collection.code.json`, verdict `APPROVE_WITH_CHANGES` (REQUIRED_FIX 1).
- C1 Accepted: no code change needed — the cited result was the intentional failing AC3 run (`firstNameInputSel` broken). Re-ran the Day25 specs on the clean tree (`git diff HEAD -- models/components/checkout/` empty) with self-healing off: 4 passed, `harness-results/tests/2026-12-09T01-11-28-817Z.json`, now the last cited run in Implementation Notes.

## Commit Message

```text
Implement REQ-008: healing rerun keeps the parent's artifacts

- HealingEngine.isRerunProcess(): true when HEALING_RERUN=true (the
  rerun child spawned by TestRerunner); handle() guards unchanged.
- Component.withHealing() and the base.ts assertion branch re-throw
  the original error in a rerun process before collecting artifacts,
  so a failed rerun no longer overwrites metadata.json, component.ts,
  dom.html and screenshot.png with the patched source's state.
- .claude/rules/self-healing.md: documents the check in both entry
  points and adds "never collect artifacts in a healing rerun".

OpenAI code review: APPROVE_WITH_CHANGES, C1 accepted. 4 Day25 passed.
```

## Relevant Files

- knowledge-base/requirements/REQ-008-rerun-skips-artifact-collection.md
- models/components/Component.ts
- tests/fixtures/base.ts
- ai/self-healing/HealingEngine.ts
- .claude/rules/self-healing.md
- ai/self-healing/TestRerunner.ts
- ai/self-healing/BackupManager.ts
- ai/self-healing/Metadata.ts
- ai/self-healing/collectors/ComponentFailureCollector.ts
- ai/self-healing/collectors/AssertionFailureCollector.ts
- config/framework.config.ts
- harness/reporters/summary-reporter.ts
- harness/agent/run-tests.ts
- models/components/checkout/BillingAddressComponent.ts
- test-flows/computer/OrderTestFlow.ts
- tests/web/Day25/TestCheapComponent.spec.ts
- implementation-plans/REQ-005-healing-rerun-output-dir.md
- implementation-plans/REQ-006-heal-inherited-locators.md
- implementation-plans/REQ-007-healing-retry-feedback.md
