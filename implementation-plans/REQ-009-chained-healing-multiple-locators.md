# Implementation Plan: Chained Healing Fixes Several Broken Locators in One Test

Status: Accepted
Requirement: knowledge-base/requirements/REQ-009-chained-healing-multiple-locators.md

## Objective

`metadata.json` becomes the single record of a failure. `Metadata` gains `failureSource` and a normalized project-relative `sourceFile`, and `error` becomes required. `FailureContext` is deleted. Both collectors write one `Metadata` and return only the artifact folder path. `HealingEngine.handle(folder, testInfo)` replaces `handle(context, testInfo)` and reads `metadata.json` once per folder.

`handle()` then becomes a chain. Each attempt patches one locator and reruns the test. The rerun child gets its own artifact folder (`<analysed folder>/<frameworkConfig.healingRerunArtifactFolderPrefix><attempt>`, env `HEALING_RERUN_ARTIFACT_FOLDER`) and collects its failure evidence there, without calling `handle()`. This applies to both entry points, `Component.withHealing()` and `tests/fixtures/base.ts`.

After a failed rerun the engine reads the child's `metadata.json`. If `failedLocator` equals the proposal's `newValue`, or the file is missing, the patch is undone and the same folder is analysed again. Before that re-analysis, the previous attempt's `prompt.txt` / `ai-response.*` in that folder are renamed with an attempt suffix, so no attempt overwrites another's files. Otherwise the patch is kept and the chain switches to the child's folder, which records the next failure. The chain tracks only the current folder and its metadata; no context object is built.

Every newly touched source file is locked and backed up once. The lock and backup sets are keyed by the normalized `sourceFile`, so one file is never locked or backed up twice. Every lock is released at the end. When the chain does not end `HEALED`, every touched file is restored. One budget (`maxHealingRetries`, raised to `2`) covers all attempts. A `HEALED` result carries the ordered patch list. The patch list replaces `originalLocator` / `healedLocator` / `sourceFile`.

## Acceptance Criteria Traceability

This is a self-healing pipeline requirement, so no spec is added. Three kinds of check are used:
- **Chain script** (Verification step 5): a one-off script `<scratch>/req009-chain.mts`, outside the repo. It drives `HealingEngine.handle(folder, testInfo)` with `FailureAnalyzer.prototype.analyze` and `TestRerunner.run` stubbed, so it is deterministic and needs no OpenAI and no browser. It works on temp copies of two component files.
- **Child collection runs** (Verification steps 6–7): Playwright runs with `HEALING_RERUN=true`, with and without the rerun folder.
- **End-to-end runs** (Verification steps 8–10): Playwright runs with healing on and OpenAI.

`<folder>` means `artifacts/Desktop Chromium/_Regression_Test_Cheap_Component/`. In the chain script, `A` / `B` are the copies' paths in the normalized `sourceFile` form (project-relative, `/` separators).

| ID | Covered by (spec › flow step) | Assertion |
|---|---|---|
| AC1 | Chain script case `rerunner`: real `TestRerunner.run('node -e "console.log(process.env.HEALING_RERUN + \'|\' + process.env.HEALING_RERUN_ARTIFACT_FOLDER)"', <tmp>/a/rerun-attempt-1)` after pre-creating `<tmp>/a/rerun-attempt-1/stale.txt`; plus case `same-file` (stub records the folder argument) | Child stdout contains `true|<tmp>/a/rerun-attempt-1`; `stale.txt` is gone when the child starts; in `same-file` the folder passed for attempt n is `path.join(<folder analysed by n>, frameworkConfig.healingRerunArtifactFolderPrefix + n)`; `grep -n 'HEALING_RERUN: "true"' ai/self-healing/TestRerunner.ts` still matches |
| AC2 | `TestCheapComponent.spec.ts` › `OrderTestFlow.inputBillingAddress()`, `firstNameInputSel` locally broken, run with `HEALING_RERUN=true HEALING_RERUN_ARTIFACT_FOLDER=artifacts/req009-rerun-action` (Verification step 6); the temporary assertion probe spec (assertion path through `tests/fixtures/base.ts` › `withSelfHealingGuard()`) run with `HEALING_RERUN_ARTIFACT_FOLDER=artifacts/req009-rerun-assert`; both again with only `HEALING_RERUN=true` (Verification step 7) | With the folder set: the test fails with its original error (`locator.fill` timeout for `#BillingNewAddress_FirstNameX` / `expect(received).toBe(expected)`); the rerun folder holds `metadata.json`, `dom.html`, `screenshot.png`, `component.ts` (`failureSource` `ACTION` / `ASSERTION`, `failedLocator` `#BillingNewAddress_FirstNameX` / `""`, `sourceFile` `models/components/checkout/BillingAddressComponent.ts` / `""`); `<folder>` and `artifacts/Desktop Chromium/Req009_assertion_probe/` do not exist; the log has no `[HealingEngine]` line. Without the folder: no artifact folder at all (REQ-008 unchanged) |
| AC3 | Chain script case `wrong-then-right`: in file A, attempt 1 proposes `firstNameInputSel` → `#wrong1` and the stub rerun writes `failedLocator` `#wrong1`; attempt 2 proposes `#BillingNewAddress_FirstName` and the rerun passes. Case `kept-then-wrong`: with a budget of 3 (script sets `frameworkConfig.maxHealingRetries = 3` on the imported object), attempt 1 is kept, attempt 2 is wrong (`failedLocator` = its `newValue`), attempt 3 passes | `wrong-then-right`: before attempt 2, file A contains `#BillingNewAddress_FirstNameX` again (undone); attempt 2's `analyze()` gets the same folder as attempt 1; result `HEALED` with 1 patch; the folder then holds `prompt.attempt-1.txt` / `ai-response.attempt-1.json` / `ai-response.attempt-1.md` (attempt 1's content, `newValue` `#wrong1`) and the plain `prompt.txt` / `ai-response.*` (attempt 2's). `kept-then-wrong`: after the attempt-2 undo, file A still contains attempt 1's `newValue`; attempt 3 analyses attempt 2's folder; result `HEALED` with 2 patches |
| AC4 | Chain script case `same-file`: file A with `firstNameInputSel` / `lastNameInputSel` broken; attempt-1 rerun stub writes `failedLocator` `#BillingNewAddress_LastNameX`, `sourceFile` A and copies the current file A as `component.ts` (as the real collector does); attempt 2 rerun passes. Case `assertion-next`: attempt-1 rerun writes `failureSource` `ASSERTION`, `failedLocator` `""` | Attempt 2's `analyze()` gets `<folder1>/rerun-attempt-1`; file A still has attempt 1's patch when attempt 2 starts; `component.ts` in that folder equals file A; in `assertion-next` attempt 2's attachment is named `AI Analysis — ASSERTION (attempt 2)`; end-to-end the same holds in Verification step 9 (`cmp <folder>/rerun-attempt-1/component.ts` with the file after attempt 1) |
| AC5 | Chain script case `two-files`: attempt 1 patches file A; the attempt-1 rerun writes `sourceFile` = B; attempt 2 patches file B; the rerun passes. The stub `TestRerunner.run` records `existsSync(<B>.healing.lock)` and the `.bak` content when it is called. Case `same-file-two-forms`: the parent `metadata.json` names A in the normalized form, and the attempt-1 rerun names A in the same form while the script spies on `HealingLock.acquire` / `BackupManager.create` | `two-files`: during the attempt-2 rerun `<B>.healing.lock` exists and `<B>.bak` equals B's original content (and `<A>.bak` is still A's original); after `handle()` returns, neither `<A>.healing.lock` nor `<B>.healing.lock` exists. `same-file-two-forms`: `HealingLock.acquire` and `BackupManager.create` are each called once for A |
| AC6 | Chain script cases `two-files` (HEALED), `budget` (FAILED), `manual-later` (MANUAL), `engine-error` (the stub `TestRerunner.run` throws a `TypeError` in attempt 2, after attempt 1 was kept) | `HEALED`: A and B hold their patched values. `FAILED` / `MANUAL` / engine error: A and B are byte-equal to their pre-run copies; no lock file left |
| AC7 | `config/framework.config.ts` review + chain script case `budget`: the stub keeps every patch (each rerun fails on a new locator) | `maxHealingRetries: 2`; `analyze()` is called exactly 2 times; `testInfo.setTimeout` is called once with `timeout + healingTimeoutPerRetryMs × 2` |
| AC8 | Chain script case `same-file` console capture + cases `wrong-then-right` / `rejected-later` (same-folder retries; the `analyze` stub writes `prompt.txt` / `ai-response.json` / `ai-response.md` with the attempt number in their content, as the real analyzer does) + Verification step 9 | No overwrite: after a same-folder retry, the folder holds attempt k's files renamed to `<name>.attempt-<k>.<ext>` (content of attempt k) and the next attempt's under the plain names; after a next-failure step, the parent folder's plain files are still attempt 1's. The console has `[HealingEngine] Patch kept on attempt 1 \| <A>: #BillingNewAddress_FirstNameX → <new>` and a final `[HealingEngine] HEALED on attempt 2 \| ` line naming both patches. In the e2e run, `<folder>/ai-response.json` holds attempt 1's proposal (`firstNameInputSel`), `<folder>/rerun-attempt-1/ai-response.json` holds attempt 2's (`lastNameInputSel`), and `prompt.txt` sits next to each. The report has two `AI Analysis — ACTION (attempt n)` attachments |
| AC9 | Chain script cases `two-files`, `budget`, `manual-later` + `grep -rn "originalLocator\|healedLocator" --include=*.ts ai models tests harness` | `HEALED` result `patches` equals `[{ sourceFile: A, field: "firstNameInputSel", oldValue, newValue }, { sourceFile: B, … }]` in order (`sourceFile` in the normalized form); `FAILED` / `MANUAL` results have no `patches` key; the grep finds nothing; `git diff models/components/Component.ts tests/fixtures/base.ts` shows only the collection-guard and `handle(folder, …)` changes (the `result.status` handling is unchanged) |
| AC10 | Review of `.claude/rules/self-healing.md` | The Lifecycle describes `handle(folder, testInfo)`, `metadata.json` as the failure record, the chain (classification, keep / undo, restore-all), the rerun artifact folder, multi-file locks and backups, and the shared budget `2`. Entry Points describe collection into the rerun folder. No `FailureContext` remains. The Healing Result shows `patches`. The REQ-008 rule reads "never write into the parent's artifact folder in a rerun process" |
| E1 | Chain script case `no-metadata`: the attempt-1 rerun stub rejects without writing anything; attempt 2 passes | Attempt-1 patch undone (file A back to its pre-attempt content before attempt 2); attempt 2 analyses the same folder; result `HEALED` with 1 patch |
| E2 | Chain script case `locked`: before the attempt-1 rerun returns, the script creates `<B>.healing.lock`; the rerun writes `sourceFile` = B | Result `FAILED`, `reason` contains `locked` and B; A byte-equal to its pre-run copy; `<B>.healing.lock` still exists (owned by "the other worker", not removed); `<A>.healing.lock` removed; `analyze()` called once |
| E3 | Chain script case `budget` | Result `FAILED`, `reason` lists both kept patches (`old → new`) and the last failure (`failedLocator` of the attempt-2 rerun); A and B restored |
| E4 | Chain script case `manual-later`: attempt 1 is kept, attempt 2 returns `patchType: MANUAL` | Result `MANUAL`, no `patches`; file A restored |
| E5 | Chain script case `rejected-later`: budget 3; attempt 1 is kept, attempt 2's proposal has `patchConfidence: 50` (validator rejects it), attempt 3 passes | Attempt-1 patch still in A after attempt 2; attempt 3 analyses the same folder as attempt 2; that folder holds `ai-response.attempt-2.json` (`patchConfidence` 50) next to the plain attempt-3 file; result `HEALED` with 2 patches |

## Scenarios

Every Playwright run starts from a clean tree, `yarn harness:clean`, and a fresh guest context (empty cart). Local breakages are never committed. After each run the files are restored with `git checkout -- <file>` and every `.bak` is deleted. Logs and pre-run copies go to the session scratchpad (`<scratch>`), outside the repo.

1. **Chain script (AC1, AC3–AC9, E1–E5).** It copies `models/components/checkout/BillingAddressComponent.ts` (A) and `models/components/checkout/PaymentMethodComponent.ts` (B) into `<scratch>/src/`. It breaks the copies with string replaces and writes a fake parent folder `<scratch>/artifacts/p/` (a full `metadata.json`: `failureSource` `ACTION`, `testName`, `testFile`, `browser`, `error`, `stackTrace`, `url`, `failedLocator`, `sourceFile` A, `timestamp`; empty `dom.html`, `screenshot.png`, `component.ts`). It stubs `FailureAnalyzer.prototype.analyze` (returns a queued `FailureAnalysis` per call, records the folder, writes `prompt.txt`, `ai-response.json` and `ai-response.md` there with the attempt number in the content) and `TestRerunner.run` (records `(command, folder)`, then per case writes a full `metadata.json` / `component.ts` into the folder and rejects, or resolves). It calls `HealingEngine.handle(<scratch>/artifacts/p, fakeTestInfo)` with `fakeTestInfo = { timeout: 60000, setTimeout(n) {…}, attach: async () => {} }` and runs every case in the table. It prints `OK <case>` or the failing assertion, and exits 0/1. Run with `yarn tsx <scratch>/req009-chain.mts` from the project root. FailureAnalyzer loads `OPEN_API_KEY` / `OPEN_ANALYSIS_MODEL` through `dotenv` but is never called.
2. **Child collects into the rerun folder (AC2).** Break `firstNameInputSel` locally and run `TestCheapComponent.spec.ts` with both env vars. The child fails inside `withHealing()`. `HealingEngine.skipsCollection()` is false, so `ComponentFailureCollector.collect()` writes into `artifacts/req009-rerun-action/`. `handle()` is not called (`isRerunProcess()`), and the original error is re-thrown. The assertion probe (`tests/web/Day25/Req009AssertionProbe.spec.ts`: `page.goto("/")` then `expect(1).toBe(2)`, title `Req009 assertion probe`) does the same through `base.ts` (`skipsCollection()` false → `AssertionFailureCollector.collect()` into the rerun folder, `handle()` not called, error re-thrown). The probe spec is deleted afterwards.
3. **REQ-008 unchanged (AC2).** The same two runs with only `HEALING_RERUN=true` create no artifact folder.
4. **One broken locator (regression).** Only `firstNameInputSel` broken, healing on. Attempt 1 heals it, the rerun (with its own folder) passes, and the result is `HEALED on attempt 1` with 1 patch.
5. **Two broken locators, same file (AC4, AC8, Expected Result 1).** `firstNameInputSel` → `#BillingNewAddress_FirstNameX`, `lastNameInputSel` → `#BillingNewAddress_LastNameX`. Attempt 1 analyses `<folder>` and patches first name. The child fails on last name and writes `<folder>/rerun-attempt-1/`. The patch is kept. Attempt 2 analyses that folder and patches last name. The child passes, and the result is `HEALED` with both locators fixed in the source.
6. **Two broken locators, two files (AC5, Expected Result 2).** `BillingAddressComponent.firstNameInputSel` → `#BillingNewAddress_FirstNameX` and `PaymentMethodComponent.creditCardSel` → `input[value='Payments.ManualX']`. `creditCardSel` is clicked in `OrderTestFlow.selectPaymentMethod(paymentMethods.creditCard)`, after billing. Its label locator `creditCardLabelSel` stays intact. Attempt 2 locks and backs up `PaymentMethodComponent.ts` (`.bak` and lock seen during the run). The result is `HEALED` with both files patched.

## Reuse

- `FailureAnalyzer.analyze(folder)` (unchanged; it keeps reading `metadata.json` itself and writing the plain `prompt.txt` / `ai-response.*` names, and the engine archives the previous attempt's files before a same-folder re-analysis), `AIResponseValidator.validate(analysis, sourceFile)`, `PatchApplier.applyToSource(sourceFile, analysis)`, `PatchVerifier.verify(sourceFile, oldValue, newValue)`, `TestCommandBuilder.build(metadata)`: used unchanged, once per attempt. `TestCommandBuilder.build()` now gets the metadata the engine already holds, instead of a second read of the file.
- `buildPrompt()` (`ai/self-healing/promptBuilder.ts`): unchanged. It reads named `Metadata` fields only, so the new `failureSource` / `sourceFile` fields do not change the prompt.
- `BackupManager.create(sourceFile)` / `BackupManager.restore(sourceFile)`: unchanged. `create` is now called only the first time a file is touched in a `handle()` call, so `<file>.bak` keeps the pre-healing content. `restore` is used for restore-all.
- `HealingLock.acquire()` / `release()`: unchanged, called once per touched file.
- `SelfHealingSuccess`, `StackTraceParser`, `SourceCodeCollector.findDeclaring()`: unchanged. `FailedLocatorManager.set()` / `get()` / `clear()`: unchanged.
- `harness/reporters/summary-reporter.ts`: unchanged. `HEALED` comes from the `self-healed` annotation. `MANUAL` / `FAILED` come from the last `AI Analysis — … (attempt n)` attachment, whose name is unchanged. The child skips writing the summary (`HEALING_RERUN=true`).
- `tests/web/Day25/TestCheapComponent.spec.ts`, `OrderTestFlow.inputBillingAddress()` / `selectPaymentMethod()` (`test-flows/computer/OrderTestFlow.ts`), `BillingAddressComponent.firstNameInputSel` / `lastNameInputSel`, `PaymentMethodComponent.creditCardSel`: used as they are. Breakages are local only.
- `config/framework.config.ts`: `artifactFolder`, `metadataName`, `componentName`, `domName`, `screenshotName`, `promtName`, `aiResponseName_json`, `healingTimeoutPerRetryMs` are unchanged.
- `models/ai/LocatorPatch.ts` (`field`, `oldValue`, `newValue`): extended by the new patch type.

## Changes by Layer

### Spec
- None. The probe spec `tests/web/Day25/Req009AssertionProbe.spec.ts` exists only during Verification steps 6–7. It is deleted before `check-scope`, as with REQ-008.

### TestFlow
- None.

### Page Object
- `models/pages/FailedLocatorManager.ts`, `collect()` (not called anywhere): its `Metadata` literal only gains the new required fields so `tsc` passes: `failureSource: FailedLocatorManager.get() ? "ACTION" : "ASSERTION"` and `sourceFile: ""`. `set()` / `get()` / `clear()` and the rest of `collect()` are unchanged.

### Component
- `models/components/Component.ts`, `withHealing()`, outer `catch (e)`:
  - The first statement `if (HealingEngine.isRerunProcess()) throw e;` becomes `if (HealingEngine.skipsCollection()) throw e;`. Comment: `// Rerun child without an evidence folder: report pass/fail only`.
  - Inside the inner `try`: `const context = await ComponentFailureCollector.collect(...)` becomes `const folder = await ComponentFailureCollector.collect(...)` (same arguments), and `result = HealingEngine.isRerunProcess() ? null : await HealingEngine.handle(folder, this.testInfo);`. Comment: `// Rerun child: evidence written to its own folder, the parent heals from it`.
  - `if (result.status === "HEALED")` becomes `if (result?.status === "HEALED")`.
  - Everything else is unchanged: `catch (healingError)` and `throw e`.

### Fixture
- `tests/fixtures/base.ts`, `withSelfHealingGuard()`, assertion branch — the same gating model as `withHealing()`:
  - `if (AssertionFailureCollector.isAssertionError(error) && !HealingEngine.isRerunProcess())` becomes `if (AssertionFailureCollector.isAssertionError(error) && !HealingEngine.skipsCollection())`. The comment above it ends with "and not in a healing rerun process without a rerun folder".
  - Inside the `try`: `const failureContext = await AssertionFailureCollector.collect(error, page, testInfo)` becomes `const folder = await AssertionFailureCollector.collect(error, page, testInfo)`, and `result = HealingEngine.isRerunProcess() ? null : await HealingEngine.handle(folder, testInfo);`. Comment: `// Rerun child: evidence written to its own folder, the parent heals from it`.
  - Everything else is unchanged: the `isAssertionError()` guard, `catch (engineError)`, the `result?.status === "HEALED"` handling, the `SelfHealingSuccess` branch and `throw error`. In a rerun child `result` stays `null`, so the original assertion error is re-thrown.

### Test Data
- None.

### Config
- `config/framework.config.ts`: `maxHealingRetries: 1` → `2`. New `healingRerunArtifactFolderPrefix: "rerun-attempt-"` (the rerun folder of attempt n is `<analysed folder>/rerun-attempt-<n>`). New `healingAttemptFileSuffix: ".attempt-"` (attempt k's archived analysis files are `prompt.attempt-<k>.txt`, `ai-response.attempt-<k>.json`, `ai-response.attempt-<k>.md`).

### Self-healing pipeline
- `ai/self-healing/Metadata.ts` — the single failure record:
  - `export type FailureSource = "ACTION" | "ASSERTION";` moves here from `models/ai/FailureContext.ts`.
  - `Metadata` gains `failureSource: FailureSource` and `sourceFile: string` (project-relative, `/` separators, `""` when unknown). `error?: string` becomes `error: string` (`""` when none).
  - New exported `toMetadataPath(file: string): string`: `""` for `""`, otherwise `path.relative(process.cwd(), file).split(path.sep).join("/")`. It is the one normalization used by both collectors, so the same file always has the same `sourceFile` string.
- `models/ai/FailureContext.ts`: deleted. No other importer remains (today: the two collectors and `HealingEngine`).
- `models/ai/HealingResult.ts`:
  - New exported `interface HealingPatch extends LocatorPatch { sourceFile: string; }` (`sourceFile` in the metadata form).
  - Remove `originalLocator`, `healedLocator`, `sourceFile`.
  - Add `patches?: HealingPatch[]`, set only on `HEALED`.
- `ai/self-healing/collectors/ComponentFailureCollector.ts` and `AssertionFailureCollector.ts`:
  - `collect()` returns `Promise<string>` (the artifact folder). The `FailureContext` import and the returned object are removed, and the doc comments say "return the artifact folder for `HealingEngine.handle()`".
  - The folder is `HealingEngine.rerunArtifactFolder() ?? path.join(frameworkConfig.artifactFolder, testInfo.project.name, testInfo.title.replace(/\W+/g, "_"))`.
  - The one `Metadata` written adds `failureSource` (`"ACTION"` / `"ASSERTION"`) and `sourceFile: toMetadataPath(sourceFile)` (`""` when the assertion collector found no file).
  - Nothing else changes (screenshot, DOM, `component.ts`, `FailedLocatorManager.set()`).
- `ai/self-healing/TestRerunner.ts`: `run(command: string, artifactFolder: string)`. Before `exec`, it calls `fs.rmSync(artifactFolder, { recursive: true, force: true })` to remove a stale folder. The env becomes `{ ...process.env, HEALING_RERUN: "true", HEALING_RERUN_ARTIFACT_FOLDER: artifactFolder }`. Its comment is extended. Piping and resolve/reject are unchanged.
- `ai/self-healing/HealingEngine.ts`:
  - New `public static rerunArtifactFolder(): string | null`, which returns `process.env.HEALING_RERUN_ARTIFACT_FOLDER || null`. New `public static skipsCollection(): boolean`, which returns `isRerunProcess() && !rerunArtifactFolder()`. Both have short doc comments. `isRerunProcess()` and the two guards in `handle()` stay unchanged.
  - New private `readMetadata(folder): Metadata | null`: parses `<folder>/<frameworkConfig.metadataName>`, `null` when the file is missing. It is called once per folder: for the initial folder in `handle()`, and for each rerun folder in `classifyRerun()`. The parsed object is carried with the folder; nothing re-reads it.
  - `handle(folder: string, testInfo: TestInfo)` replaces `handle(context, testInfo)`:
    - After the guards: `const metadata = this.readMetadata(folder)`. `null` → return `FAILED`, reason `metadata.json missing in <folder>`, `retryCount: 0`.
    - It creates a chain state: `locked: Set<string>`, `pristine: Set<string>` (files backed up in this call), both keyed by `metadata.sourceFile` (the normalized form), `patches: HealingPatch[]` and `analysedBy: Map<string, number>` (folder → last attempt that analysed it). File operations use `path.resolve(sourceFile)`.
    - The initial lock of `metadata.sourceFile` (when not `""`) stays where it is and returns the same `SKIPPED` on failure. On success the file is added to `locked`.
    - The timeout extension is unchanged (now 120 s).
    - `try { return await this.runHealingLoop({ folder, metadata }, testInfo, state) }`. On an unexpected error the `catch` first restores every file in `pristine` (AC6), then returns `FAILED` as today. `finally` releases every file in `locked` (replacing the single `release`).
  - `runHealingLoop(current, testInfo, state)`:
    - Loop `attempt = 1..maxHealingRetries` over the current `{ folder, metadata }` (starts as the initial one), calling `runSingleAttempt()`. The attempt log uses `metadata.failureSource` / `metadata.testName`.
    - `runSingleAttempt()` returns a definitive result, `{ next: "same" }` (undo / validator reject / analysis error: keep the current folder) or `{ next: { folder, metadata } }` (kept patch: the rerun folder and the metadata read from it).
    - On exit without `HEALED`, every `pristine` file is restored with `BackupManager.restore()` (log `[HealingEngine] Restored <file> to its pre-healing content.`).
    - Budget exhausted: `FAILED`, reason `Max attempts (<n>) exhausted; kept patches: <file>: <old> → <new>; …; last failure: <failedLocator or "assertion"> — <first line of error>` (E3).
  - New private `archiveAnalysis(folder, attempt)`: for each of `frameworkConfig.promtName`, `aiResponseName_json`, `aiResponseName_md` that exists in `folder`, `fs.renameSync` it to `<base><frameworkConfig.healingAttemptFileSuffix><attempt><ext>` (`path.parse()` of the name). Files that do not exist are skipped.
  - `runSingleAttempt()` step A: before `analyze(folder)`, if `analysedBy` has the folder (a same-folder retry after undo / validator reject / analysis error), call `archiveAnalysis(folder, analysedBy.get(folder))`. Then set `analysedBy.set(folder, attempt)`. This keeps the plain names for the latest analysis (what `/debug-failure` reads) and keeps every earlier attempt's files in the folder it analysed (AC8). The report attachment is unchanged except that its name takes `metadata.failureSource`: it is attached from the plain path right after analysis, before any rename. `FailureAnalyzer` is not changed.
  - `runSingleAttempt()` keeps the rest of step A (analysis + attach) and step B (MANUAL → `MANUAL`, no `patches`) as they are. Step C becomes (with `sourceFile = metadata.sourceFile`, resolved for file operations):
    1. Validate.
    2. If `sourceFile` is not in `locked`: `HealingLock.acquire()`. On failure return `FAILED`, reason `Source file locked by another worker: <sourceFile>` (E2). Otherwise add it to `locked`.
    3. If not in `pristine`: `BackupManager.create()` and add it.
    4. Keep `const beforePatch = fs.readFileSync(sourceFile, "utf8")` for a single-patch undo.
    5. Apply and verify.
    6. `TestRerunner.run(TestCommandBuilder.build(metadata), rerunFolder)` with `rerunFolder = path.join(folder, frameworkConfig.healingRerunArtifactFolderPrefix + attempt)`. The second `metadata.json` read in step C today is removed.
    - Rerun passes → push the patch and return `HEALED` with `patches`. Log `[HealingEngine] HEALED on attempt <n> | <old> → <new> (<file>); …` for every patch.
    - Rerun rejects → `classifyRerun(rerunFolder, analysis.newValue)`: `readMetadata(rerunFolder)`. If it is `null` or its `failedLocator === newValue`, the result is `"same"`. Otherwise it is `{ folder: rerunFolder, metadata: childMetadata }`.
      - `"same"`: write `beforePatch` back, log `[HealingEngine] Patch undone on attempt <n> (rerun failed on the patched locator).`, return `{ next: "same" }`.
      - Next: push the patch, log `[HealingEngine] Patch kept on attempt <n> | <file>: <old> → <new> — next failure: <failedLocator or "assertion">`, return `{ next }`.
    - An error before the rerun (validator, verifier, apply) → if the patch was already applied, write `beforePatch` back, then return `{ next: "same" }` (E5).
    - The old "last attempt returns FAILED" branches move to `runHealingLoop()`.
  - Only the `HEALED` result sets `patches`.

### Documentation
- `.claude/rules/self-healing.md`:
  - **Entry Points 1 and 2:** the rerun bullet becomes: "In a healing rerun process with no rerun folder (`HealingEngine.skipsCollection()`) the original error is re-thrown at once. With a rerun folder (`HEALING_RERUN_ARTIFACT_FOLDER`), the collector writes the evidence there, `handle()` is not called (`isRerunProcess()`), and the original error is re-thrown. The parent's folder is never written." The `handle()` bullet becomes "`HealingEngine.handle(folder, testInfo)` is called with the folder the collector returns".
  - **Failure Context Collection** is renamed **Failure Record Collection**: `metadata.json` is the single record of a failure (`failureSource`, `testName`, `testFile`, `browser`, `error`, `stackTrace`, `url`, `failedLocator`, `sourceFile` — project-relative via `toMetadataPath()`, `""` when unknown — `timestamp`). Add the folder override. Each collector "returns the artifact folder" instead of a `FailureContext`. The `findDeclaring()` bullet says its file becomes `metadata.json` `sourceFile`.
  - **HealingEngine Lifecycle:** `HealingEngine.handle(folder, testInfo)` reads `metadata.json` once per folder (missing → `FAILED`). Lock step 2 covers the first file only. Step 3 becomes `60_000 × 2`. Step 4 becomes the chain:
    - classification (`failedLocator === newValue` / missing metadata → undo, else keep)
    - next folder (the chain tracks only the current folder and its metadata)
    - per-file lock + one backup, keyed by the normalized `sourceFile`
    - single-patch undo
    - same-folder retry archives the previous attempt's `prompt.txt` / `ai-response.*` as `<name>.attempt-<k>.<ext>`
    - shared budget `2`
    - restore-all unless `HEALED`
    - E2/E3 reasons
    - `TestCommandBuilder.build(metadata)` with the metadata already read, and `TestRerunner.run(command, rerunFolder)`
  - **Healing Result:** replace the three fields with `patches?: HealingPatch[]` (`sourceFile`, `field`, `oldValue`, `newValue`; HEALED only).
  - **Outcome Handling:** the rerun row names both cases.
  - **Rules:**
    - The allowed caller checks become `HealingEngine.skipsCollection()` / `isRerunProcess()`.
    - "Never collect artifacts in a healing rerun process" becomes "**Never write into the parent's artifact folder in a rerun process** — the child collects only into `HEALING_RERUN_ARTIFACT_FOLDER`; `/debug-failure` and the chain rely on the parent's files".
    - New rule: "**Never keep a partial chain** — only a passing rerun proves the patches; every touched file is restored otherwise".
    - "Never remove `HEALING_RERUN=true` from `TestRerunner.run()`" stays.

## Out of Scope

- REQ-007 retry feedback in the prompt.
- The `FailureAnalyzer` request, system prompt, schema and model env vars; `buildPrompt()`.
- `AIResponseValidator` rules, `PatchVerifier` checks, and the `PatchApplier` replacement logic.
- `TestCommandBuilder` (its `build(metadata)` signature already takes `Metadata`; only the caller changes where the metadata comes from).
- Other `HealingResult` fields.
- The stale lock timeout.
- `harness/reporters/summary-reporter.ts`, `harness/agent/execute.ts`, `.claude/skills/debug-failure/SKILL.md`. Its `HEALED on attempt N | <old> → <new>` example still matches: the new line keeps that prefix and shape per patch.
- Deleting `.bak` files after healing (kept as today for review).
- Matching a `dynamic<Name>` template `newValue` against a filled `failedLocator` (human decision H2; see Risks).

## Risks

- **Template locators.** A child's `failedLocator` is the filled selector (e.g. `#shippingoption_2`), while `newValue` is the template (`#shippingoption_dynamicIndex`). A wrong template patch is classified as "next failure" and kept, and the next attempt analyses the same locator again. The budget bounds this, and without a passing rerun everything is restored (only cost: one wasted attempt). The requirement asks for strict equality, and the human confirmed keeping it simple (H2), so there is no token-aware matching.
- **Path forms.** The lock / backup sets and `HealingPatch.sourceFile` rely on every writer of `metadata.json` using `toMetadataPath()`. Both collectors use it; `FailedLocatorManager.collect()` writes `""` (never healed). A hand-written `metadata.json` with another form could lock one file twice; the chain script case `same-file-two-forms` covers the normal path.
- **Timeout.** The parent test timeout is 60 s + 2 × 60 s. Scenario 6 reruns the whole checkout twice (each child ~25–40 s) plus two AI calls (~10–20 s each), which may exceed 180 s. If the parent times out mid-chain, the kept patches stay in the source. Playwright kills the worker, so `finally` / restore may not run. This is the same exposure as today with one attempt. Mitigation: record it as a deviation if it happens; `healingTimeoutPerRetryMs` is not changed (not in scope).
- **OpenAI non-determinism.** Steps 8–10 need right first-time proposals (budget 2). If the AI returns `MANUAL` or a wrong value, record the run and retry once. The deterministic chain script covers every branch regardless.
- **CI retries.** `retries: process.env.CI ? 1 : 0` in `playwright.config.web.js`. In CI a failed child may run twice and overwrite its own rerun folder. The last failure wins, and it is still the child's evidence. The parent's folder is unaffected.
- **Nested rerun folders.** Each next-failure step nests one level (`rerun-attempt-1/rerun-attempt-2`). With budget 2 the depth is at most 2, well within path limits.
- **Hook guard.** `ai/self-healing/`, `models/ai/`, `Component.ts`, `FailedLocatorManager.ts`, `tests/fixtures/`, `config/framework.config.ts` and `.claude/rules/` are guarded by the PreToolUse hook. Implement in an interactive session (as REQ-005/006/008).
- **Restored file vs editor.** The engine writes source files several times per chain. This is safe because the parent's already-loaded modules are not re-read (it stops via `SelfHealingSuccess` or the original error).

## Open Questions

- Q1: AC8 forbids one attempt overwriting another's `prompt.txt` / `ai-response.*`, but an undo / validator-reject retry (AC3, E5) analyses the same folder. After review finding F2 the plan meets AC8 by having `HealingEngine` rename the previous attempt's files to `<name>.attempt-<k>.<ext>` (suffix from `frameworkConfig.healingAttemptFileSuffix`) before re-analysing. `FailureAnalyzer` stays unchanged, and the plain names always hold the latest analysis. Is this approach approved? The alternative is per-attempt names written by `FailureAnalyzer` itself, which touches a class the requirement keeps out of scope.
  → A: Approved — (a): `HealingEngine` renames the previous attempt's `prompt.txt` / `ai-response.*` to `<name>.attempt-<k>.<ext>` before re-analysing the same folder.
- Q2: The parent needs the source file of the child's failure (AC4/AC5), and `metadata.json` does not record it today. This plan adds an optional `sourceFile` (project-relative) to `Metadata`, written by both collectors. It does not change the prompt. Is extending `metadata.json` approved? The alternative is a separate file in the rerun folder, which needs a new `frameworkConfig` name.
  → A: Superseded by H1 — `metadata.json` becomes the single record of a failure (incl. `sourceFile`) and `FailureContext` is removed.
- Q3: Is the rewording of `.claude/rules/self-healing.md` under *Changes by Layer › Documentation* approved? It covers the two caller checks, the reworded REQ-008 rule and the new "never keep a partial chain" rule.
  → A: Approved, updated for H1 (describe `metadata.json` as the failure record and `HealingEngine.handle(folder, testInfo)`; no `FailureContext`).

## Human Review Notes

- H1: Make `metadata.json` the single source of truth for a failure and remove `FailureContext`. `Metadata` gains `failureSource` (`"ACTION" | "ASSERTION"`, type moved from `models/ai/FailureContext.ts` into `ai/self-healing/Metadata.ts`) and `sourceFile` (project-relative, normalized to one path form, `""` when unknown); `error` becomes required (`""` when none). Delete `models/ai/FailureContext.ts`. Both collectors build one `Metadata`, write it and return only the artifact folder path. `HealingEngine.handle(folder, testInfo)` replaces `handle(context, testInfo)` and reads `metadata.json` once per folder; `TestCommandBuilder.build()` uses that metadata (no second read of the file). The chain tracks only the current folder (a kept patch switches it to the rerun folder) — no context object is built from the child's metadata. Lock / backup sets compare the normalized path, so one file is never locked or backed up twice. `FailedLocatorManager.collect()` (unused) only fills the new fields so `tsc` passes. `buildPrompt()` keeps reading named fields, so the prompt is unchanged. Update Relevant Files, Changes by Layer, traceability, Verification and the rules wording (Q3) accordingly.
- H2: Keep the strict `failedLocator === newValue` classification (keep it simple). A wrong template patch (`dynamic<Name>` tokens) is classified "next failure" and corrected or restored within the budget, as described in Risks; no token-aware matching. No change beyond keeping this in Risks.

## Verification

1. `yarn tsc --noEmit`: 0 errors.
2. `yarn harness:check-arch models/components/Component.ts tests/fixtures/base.ts models/pages/FailedLocatorManager.ts ai/self-healing/HealingEngine.ts ai/self-healing/TestRerunner.ts ai/self-healing/Metadata.ts ai/self-healing/collectors/ComponentFailureCollector.ts ai/self-healing/collectors/AssertionFailureCollector.ts models/ai/HealingResult.ts`: PASSED. `yarn playwright test --list --config=playwright.config.web.js`: lists all specs, with no probe spec.
3. Greps:
   - `grep -rn "originalLocator\|healedLocator" --include=*.ts ai models tests harness`: no match.
   - `grep -rn "FailureContext" ai models tests harness .claude/rules`: no match, and `test ! -e models/ai/FailureContext.ts`.
   - `grep -n "maxHealingRetries: 2\|healingRerunArtifactFolderPrefix\|healingAttemptFileSuffix" config/framework.config.ts`: 3 matches.
   - `grep -n "skipsCollection" models/components/Component.ts tests/fixtures/base.ts`: 1 match in each file.
   - `grep -c "metadataName" ai/self-healing/HealingEngine.ts`: 1 (only in `readMetadata()`).
   - `git diff --stat ai/self-healing/FailureAnalyzer.ts ai/self-healing/TestCommandBuilder.ts ai/self-healing/promptBuilder.ts`: empty.
   - `grep -n 'HEALING_RERUN: "true"' ai/self-healing/TestRerunner.ts`: 1 match.
4. `yarn harness:run-tests tests/web/Day25/TestCheapComponent.spec.ts tests/web/Day25/TestStandardComponent.spec.ts`: passed (healing off, no breakage).
5. Chain script: `yarn tsx <scratch>/req009-chain.mts` prints `OK` for these cases, exit 0:
   - `rerunner`, `same-file`, `assertion-next`, `wrong-then-right`, `kept-then-wrong`
   - `two-files`, `same-file-two-forms`, `budget`, `manual-later`, `engine-error`, `no-metadata`, `locked`, `rejected-later`

   After it runs, `git status` shows no change under `models/` (the script works on copies).
6. AC2 with the rerun folder:
   - **Action.** `yarn harness:clean`, then break `firstNameInputSel` locally. Run `HEALING_RERUN=true HEALING_RERUN_ARTIFACT_FOLDER=artifacts/req009-rerun-action yarn playwright test tests/web/Day25/TestCheapComponent.spec.ts --config=playwright.config.web.js --project="Desktop Chromium" 2>&1 | tee <scratch>/req009-ac2a.log`. Check:
     - It exits 1 with the `locator.fill` timeout for `#BillingNewAddress_FirstNameX`.
     - `artifacts/req009-rerun-action/` holds the 4 files, with `failureSource` `ACTION`, `failedLocator` `#BillingNewAddress_FirstNameX`, `sourceFile` `models/components/checkout/BillingAddressComponent.ts` and a non-empty `error`.
     - `test ! -e "artifacts/Desktop Chromium/_Regression_Test_Cheap_Component"`.
     - `grep "\[HealingEngine\]"` on the log finds nothing.
   - **Assertion.** Create the probe spec and run it the same way with `HEALING_RERUN_ARTIFACT_FOLDER=artifacts/req009-rerun-assert`. Check:
     - It fails with `expect(received).toBe(expected)`.
     - The folder holds the 4 files, with `failureSource` `ASSERTION`, `failedLocator` `""` and `sourceFile` `""` (the probe has no frame under `models/`).
     - `artifacts/Desktop Chromium/Req009_assertion_probe` does not exist.
7. AC2 without the rerun folder: `yarn harness:clean`, then the same two runs with only `HEALING_RERUN=true`. Both fail with their original errors, and `test ! -e artifacts` passes. Delete the probe spec (`ls tests/web/Day25/Req009*` finds nothing) and restore `BillingAddressComponent.ts` from git.
8. Regression (healing on, OpenAI): only `firstNameInputSel` broken. Run `yarn harness:clean`, note the start time, then `yarn playwright test tests/web/Day25/TestCheapComponent.spec.ts --config=playwright.config.web.js --project="Desktop Chromium" 2>&1 | tee <scratch>/req009-one.log`. Expect:
   - passed, `HEALED on attempt 1 | #BillingNewAddress_FirstNameX → …`, `Rerun passed.`
   - `<folder>/metadata.json` has `failureSource` `ACTION` and `sourceFile` `models/components/checkout/BillingAddressComponent.ts`
   - `<folder>/rerun-attempt-1/` does not exist, or is empty because the child passed
   - `summary.json` shows `passed` / `HEALED`

   Restore from git and delete the `.bak`.
9. Same file (healing on, OpenAI): break `firstNameInputSel` and `lastNameInputSel`, and save `<scratch>/req009-billing.pre.ts`. Run `yarn harness:clean`, then the step-8 command with `tee <scratch>/req009-same.log`. Expect:
   - passed, `Patch kept on attempt 1 | …FirstNameX → …`, and `HEALED on attempt 2 | … → … (…BillingAddressComponent.ts); … → … (…)`
   - `git diff models/components/checkout/BillingAddressComponent.ts` against HEAD is empty, or only shows the AI's equivalent values (both `X` breakages gone)
   - `<folder>/ai-response.json` `field` `firstNameInputSel`, and `<folder>/rerun-attempt-1/ai-response.json` `field` `lastNameInputSel`
   - `<folder>/rerun-attempt-1/metadata.json` `failedLocator` `#BillingNewAddress_LastNameX`, and its `component.ts` contains attempt 1's `newValue` and `#BillingNewAddress_LastNameX`
   - `<folder>/metadata.json` `failedLocator` `#BillingNewAddress_FirstNameX` (parent folder untouched)
   - only one `BillingAddressComponent.ts.bak`, equal to `<scratch>/req009-billing.pre.ts`
   - `summary.json` shows `passed` / `HEALED`

   Restore from git and delete the `.bak`.
10. Two files (healing on, OpenAI): break `BillingAddressComponent.firstNameInputSel` → `#BillingNewAddress_FirstNameX` and `PaymentMethodComponent.creditCardSel` → `input[value='Payments.ManualX']`. In a second shell during the run, `ls models/components/checkout/*.healing.lock models/components/checkout/*.bak` (best effort). Expect:
    - passed, and `HEALED on attempt 2` naming both files
    - both `X` breakages gone from the source
    - `PaymentMethodComponent.ts.bak` equals the broken pre-run copy
    - after the run, no `*.healing.lock` remains

    Restore both files from git and delete the `.bak` files. If the AI's proposals are wrong (budget 2), record it: the expected outcome is `FAILED` with both files `cmp`-equal to their pre-run copies (AC6 / E3 end to end).
11. `yarn harness:check-scope implementation-plans/REQ-009-chained-healing-multiple-locators.md`: PASSED. `git status` shows no breakage, no probe spec, no `.bak`, no lock file, and `models/ai/FailureContext.ts` deleted.

Project: Desktop Chromium for all runs.

## Review Resolution

OpenAI plan review: `implementation-review/REQ-009-chained-healing-multiple-locators.plan.json` — verdict `APPROVE_WITH_CHANGES`, 2 findings.

- F1 Accepted: correct. `tests/fixtures/base.ts:57` guards the assertion branch with `!HealingEngine.isRerunProcess()`, so without a change no assertion evidence would be collected in a rerun child, and the plan did not describe that change. Added `### Fixture` under Changes by Layer: the guard becomes `!HealingEngine.skipsCollection()`, `handle()` is skipped via `isRerunProcess()` (`result` stays `null`, so the original error is re-thrown), and the rest of `withSelfHealingGuard()` is unchanged. The Objective, AC2 traceability and Scenario 2 now name the `base.ts` path. Verification step 3 greps `skipsCollection` in both callers, and steps 6–7 already run the assertion probe with and without the rerun folder.
- F2 Accepted, implemented differently: correct. AC8 requires that no attempt overwrites another's files, and the old Q1 accepted overwrites on same-folder retries. Instead of the suggested change in `FailureAnalyzer` (its request is out of scope in the requirement), `HealingEngine` gets `archiveAnalysis(folder, attempt)`, which renames the previous attempt's `prompt.txt` / `ai-response.json` / `ai-response.md` to `<name>.attempt-<k>.<ext>` before a same-folder re-analysis (tracked in `analysedBy`). The suffix comes from the new `frameworkConfig.healingAttemptFileSuffix`, per the rule "all artifact file names from `config/framework.config.ts`". The plain names keep the latest analysis, so `/debug-failure` and the report attachment are unaffected. Updated the Objective, Config, the engine section, AC3/AC8/E5 traceability (chain-script cases `wrong-then-right` / `rejected-later` assert the archived files), the Scenario 1 stub, the docs lifecycle, Verification step 3 (3 config matches, `FailureAnalyzer.ts` unchanged) and Q1, which now asks the human to approve this approach.
- H1 Done: `Metadata.ts` now holds `FailureSource`, required `failureSource` / `sourceFile` / `error`, and a `toMetadataPath()` normalizer (project-relative, `/` separators) used by both collectors. `models/ai/FailureContext.ts` is deleted. The collectors write one `Metadata` and return `Promise<string>` (the folder). `Component.ts` / `base.ts` pass that folder to `HealingEngine.handle(folder, testInfo)`. The engine reads `metadata.json` once per folder through `readMetadata()` (initial folder in `handle()`, rerun folder in `classifyRerun()`), carries `{ folder, metadata }` through the chain, and passes the held metadata to `TestCommandBuilder.build()`, so the second read in step C is gone. The lock / backup sets are keyed by the normalized `sourceFile`. `FailedLocatorManager.collect()` only fills `failureSource` / `sourceFile` (new `### Page Object` entry). `buildPrompt()`, `FailureAnalyzer` and `TestCommandBuilder` stay unchanged. Updated the Objective, Reuse, Changes by Layer, Documentation (Failure Record Collection, `handle(folder, testInfo)`, no `FailureContext`), AC2/AC4/AC5/AC9/AC10 traceability (new chain-script case `same-file-two-forms`), Scenario 1 (full fake metadata), Risks (path forms, guarded `models/ai/` and `FailedLocatorManager.ts`), Verification (check-arch list, `FailureContext` / `metadataName` greps, metadata fields in steps 6 and 8, single `.bak` in step 9, deletion in step 11) and Relevant Files (`models/pages/FailedLocatorManager.ts`).
- H2 Done: the strict `failedLocator === newValue` classification is unchanged. The Template locators risk and Out of Scope now cite H2 as the human decision; no token-aware matching is planned.

## Implementation Notes

Implemented in an interactive session. Changed: `ai/self-healing/Metadata.ts` (`FailureSource`, required `failureSource` / `sourceFile` / `error`, `toMetadataPath()`), `models/ai/FailureContext.ts` (deleted, `git rm`), `models/ai/HealingResult.ts` (`HealingPatch`, `patches?`, three single fields removed), both collectors (rerun-folder override, full `Metadata`, return the folder), `ai/self-healing/TestRerunner.ts` (`run(command, artifactFolder)`, stale folder removed, `HEALING_RERUN_ARTIFACT_FOLDER`), `config/framework.config.ts` (`maxHealingRetries: 2`, `healingRerunArtifactFolderPrefix`, `healingAttemptFileSuffix`), `ai/self-healing/HealingEngine.ts` (`rerunArtifactFolder()`, `skipsCollection()`, `handle(folder, testInfo)`, chain state, `readMetadata()`, `classifyRerun()`, `archiveAnalysis()`, `restoreAll()`), `models/components/Component.ts` and `tests/fixtures/base.ts` (collection gate + `handle(folder, …)`), `models/pages/FailedLocatorManager.ts` (new fields only), `.claude/rules/self-healing.md`.

Deviations:
- D1: Chain-script case `locked` asserts `analyze()` is called **2** times, not once as in the E2 traceability row. The plan's own engine section acquires the lock of a newly touched file in step C, after validation, so attempt 2's analysis runs before the lock is tried. Behaviour otherwise as E2 (FAILED, reason names the locked file, A restored, the other worker's lock kept, A's lock released).
- D2: The budget-exhausted `FAILED` reason ends with `; last attempt: <Patch/rerun failed: … | AI analysis failed: …>` after the planned `Max attempts (<n>) exhausted; kept patches: …; last failure: …`, so the existing reason forms (REQ-007 E2) stay visible.
- D4: Relevant Files lists `models/ai/` instead of `models/ai/FailureContext.ts`: `harness:check-plan` rejects a listed file that no longer exists and has no marker for a deleted file (only `(new)`), while `check-scope` still needs the deletion covered. The folder entry covers the deletion; every other file in `models/ai/` was already listed or unchanged. Changing the checker is in `harness/`, outside this plan.
- D3: The chain script and logs live in the session scratchpad (`…/scratchpad/req009-chain.mts`, `req009-*.log`, pre-run copies), as `<scratch>` in the plan.

Gates (after the final change, breakages restored):
- `yarn tsc --noEmit` — 0 errors.
- `yarn harness:check-arch` (step 2 file list) — PASSED.
- `yarn harness:check-scope implementation-plans/REQ-009-chained-healing-multiple-locators.md` — PASSED (12 changed files).
- `yarn playwright test --list --config=playwright.config.web.js` — 70 tests in 14 files (no probe spec).
- Step 3 greps: `originalLocator|healedLocator` no match; `FailureContext` no match and the file is gone; 3 config matches; `skipsCollection` 1 match each in `Component.ts` / `base.ts`; `metadataName` 1 match in `HealingEngine.ts`; `FailureAnalyzer.ts` / `TestCommandBuilder.ts` / `promptBuilder.ts` unchanged; `HEALING_RERUN: "true"` 1 match in `TestRerunner.ts`.

Tests:
- Step 4: `yarn harness:run-tests tests/web/Day25/TestCheapComponent.spec.ts tests/web/Day25/TestStandardComponent.spec.ts` — 4 passed, `harness-results/tests/2026-12-10T03-02-31-126Z.json`.
- Step 5: `yarn tsx <scratch>/req009-chain.mts` — `OK` for `rerunner`, `same-file`, `assertion-next`, `wrong-then-right`, `kept-then-wrong`, `two-files`, `same-file-two-forms`, `budget`, `manual-later`, `engine-error`, `no-metadata`, `locked` (D1), `rejected-later`; `ALL OK`, exit 0; no change under `models/` from the script (copies only).
- Step 6 (AC2, rerun folder set): action run exit 1 with `waiting for locator('#opc-billing').locator('#BillingNewAddress_FirstNameX')`; `artifacts/req009-rerun-action/` holds the 4 files, `failureSource` `ACTION`, `failedLocator` `#BillingNewAddress_FirstNameX`, `sourceFile` `models/components/checkout/BillingAddressComponent.ts`, non-empty `error`; parent folder absent; 0 `[HealingEngine]` lines. Probe run exit 1 with `expect(received).toBe(expected)`; `artifacts/req009-rerun-assert/` holds the 4 files, `ASSERTION`, `failedLocator` `""`, `sourceFile` `""`; probe parent folder absent; 0 `[HealingEngine]` lines.
- Step 7 (AC2, only `HEALING_RERUN=true`): both runs exit 1, `artifacts/` absent. Probe spec deleted, file restored.
- Step 8 (one broken locator, healing on): start 2026-12-10T03:06:53Z — exit 0, `1 passed (1.0m)`, child `1 passed (23.4s)`, `HEALED on attempt 1 | #BillingNewAddress_FirstNameX → #BillingNewAddress_FirstName (models/components/checkout/BillingAddressComponent.ts)`; `metadata.json` `ACTION` + `sourceFile`; no `rerun-attempt-1/`; `summary.json` `run.startedAt` 2026-12-10T03:06:54.108Z, `passed` / `HEALED`.
- Step 9 (first + last name broken, same file): start 2026-12-10T03:08:07Z — exit 0, `1 passed (1.5m)`; `Patch kept on attempt 1 | …: #BillingNewAddress_FirstNameX → #BillingNewAddress_FirstName — next failure: #BillingNewAddress_LastNameX`; `HEALED on attempt 2` naming both patches; `git diff` of the file against HEAD empty; parent `metadata.json` `failedLocator` `…FirstNameX`, `ai-response.json` `field` `firstNameInputSel`; `rerun-attempt-1/metadata.json` `failedLocator` `…LastNameX`, `ai-response.json` `field` `lastNameInputSel`, its `component.ts` has `#BillingNewAddress_FirstName` and `#BillingNewAddress_LastNameX`; one `.bak`, `cmp` with the pre-run copy exit 0; `summary.json` `passed` / `HEALED`.
- Step 10 (Billing first name + Payment `creditCardSel` broken, two files): start 2026-12-10T03:09:51Z — exit 0, `1 passed (1.8m)`; `Patch kept on attempt 1 | …BillingAddressComponent.ts: … — next failure: input[value='Payments.ManualX']`; `HEALED on attempt 2 | … (…BillingAddressComponent.ts); input[value='Payments.ManualX'] → #paymentmethod_2 (models/components/checkout/PaymentMethodComponent.ts)` (the AI chose an equivalent locator, not the original value); both breakages gone; `PaymentMethodComponent.ts.bak` and `BillingAddressComponent.ts.bak` equal the pre-run copies; watcher saw `BillingAddressComponent.ts.healing.lock` (from s29) and `PaymentMethodComponent.ts.healing.lock` (from s78); no lock after the run; `summary.json` `passed` / `HEALED`. Both files restored from git, `.bak` deleted.
- Final run (clean tree, no breakage): `yarn harness:run-tests tests/web/Day25/TestCheapComponent.spec.ts tests/web/Day25/TestStandardComponent.spec.ts` — 4 passed, `harness-results/tests/2026-12-10T03-11-52-610Z.json`.
- After C1 (code review): `yarn tsx <scratch>/req009-malformed.mts` (a truncated `metadata.json` → `handle()` resolves `FAILED`, reason `metadata.json missing or unreadable in …`) — `OK`; chain script rerun — all 13 cases `OK`, `ALL OK`; gates unchanged (tsc 0 errors, check-arch PASSED, check-scope PASSED, 70 tests listed).
- Final run after C1 (clean tree): `yarn harness:run-tests tests/web/Day25/TestCheapComponent.spec.ts tests/web/Day25/TestStandardComponent.spec.ts` — 4 passed, `harness-results/tests/2026-12-10T08-20-59-233Z.json`.

## Human Code Review Notes

## Code Review Resolution

OpenAI code review: `implementation-review/REQ-009-chained-healing-multiple-locators.code.json`, verdict `APPROVE` (RECOMMENDED 1).
- C1 Accepted: correct — `handle()` calls `readMetadata()` before its `try`, so a truncated `metadata.json` made `JSON.parse()` throw out of `handle()`. `readMetadata()` now catches the parse error, logs `[HealingEngine] Unreadable <file>: <message>` and returns `null`; `handle()` returns `FAILED` with reason `metadata.json missing or unreadable in <folder>`, and `classifyRerun()` treats an unreadable rerun `metadata.json` like a missing one (E1: undo, same folder). Checked with a malformed-metadata script and the chain script; Day25 rerun 4 passed.

## Commit Message

```text
Implement REQ-009: chained healing fixes several broken locators

- HealingEngine.handle(folder, testInfo) runs a chain: a failed rerun
  on the patched locator undoes that patch; a failure elsewhere keeps
  it and heals the next failure from the rerun's folder, across files
  (lock + one .bak per file). Only a passing rerun keeps patches;
  MANUAL / FAILED / engine errors restore every touched file.
- Rerun child gets HEALING_RERUN_ARTIFACT_FOLDER (rerun-attempt-<n>)
  and collects there; Component.ts / base.ts never call handle() in a
  child and still skip collection without that folder (REQ-008).
- metadata.json is the single failure record (failureSource,
  normalized sourceFile); collectors return the folder and
  FailureContext is deleted. Same-folder retries archive the previous
  prompt.txt / ai-response.* as *.attempt-<k>.
- HealingResult.patches lists every kept patch; maxHealingRetries 2.
- .claude/rules/self-healing.md describes the chain and new rules.

OpenAI code review: APPROVE, C1 accepted. 4 Day25 passed.
```

## Relevant Files

- knowledge-base/requirements/REQ-009-chained-healing-multiple-locators.md
- ai/self-healing/HealingEngine.ts
- ai/self-healing/TestRerunner.ts
- ai/self-healing/Metadata.ts
- ai/self-healing/collectors/ComponentFailureCollector.ts
- ai/self-healing/collectors/AssertionFailureCollector.ts
- models/ai/HealingResult.ts
- models/ai/
- models/pages/FailedLocatorManager.ts
- models/components/Component.ts
- tests/fixtures/base.ts
- config/framework.config.ts
- .claude/rules/self-healing.md
- ai/self-healing/BackupManager.ts
- ai/self-healing/HealingLock.ts
- ai/self-healing/PatchApplier.ts
- ai/self-healing/PatchVerifier.ts
- ai/self-healing/AIResponseValidator.ts
- ai/self-healing/FailureAnalyzer.ts
- ai/self-healing/TestCommandBuilder.ts
- ai/self-healing/promptBuilder.ts
- models/ai/LocatorPatch.ts
- models/ai/AIAnalysis.ts
- harness/reporters/summary-reporter.ts
- .claude/skills/debug-failure/SKILL.md
- playwright.config.web.js
- models/components/checkout/BillingAddressComponent.ts
- models/components/checkout/PaymentMethodComponent.ts
- models/components/checkout/ShippingMethodComponent.ts
- test-flows/computer/OrderTestFlow.ts
- tests/web/Day25/TestCheapComponent.spec.ts
- implementation-plans/REQ-008-rerun-skips-artifact-collection.md
- implementation-plans/REQ-007-healing-retry-feedback.md
