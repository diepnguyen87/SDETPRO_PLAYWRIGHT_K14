---
paths:
  - "ai/self-healing/**"
  - "models/ai/**"
  - "models/components/Component.ts"
  - "models/pages/BasePage.ts"
  - "models/pages/FailedLocatorManager.ts"
  - "tests/fixtures/**"
  - "config/framework.config.ts"
---

## AI Self-Healing — Critical

The self-healing pipeline is a core part of this framework.
Do not remove, bypass, or restructure it.

---

### Entry Points

There are two entry points into the healing pipeline:

**1 — Component Action Failure** (triggered from `Component.ts`)

Any CSS/XPath locator action goes through `Component.withHealing(selectorStr, action)`.
When the action fails:
- In a healing rerun process with no rerun folder (`HealingEngine.skipsCollection()`) the original error
  is re-thrown at once. With a rerun folder (`HEALING_RERUN_ARTIFACT_FOLDER`), the collector writes the
  evidence there, `handle()` is not called (`isRerunProcess()`), and the original error is re-thrown.
  The parent's folder is never written
- `ComponentFailureCollector.collect()` is called to gather artifacts
- `HealingEngine.handle(folder, testInfo)` is called with the folder the collector returns

**2 — Assertion Failure** (triggered from `tests/fixtures/base.ts`)

When `expect()` fails and the error bubbles to the global fixture:
- In a healing rerun process with no rerun folder (`HealingEngine.skipsCollection()`) the original error
  is re-thrown at once. With a rerun folder (`HEALING_RERUN_ARTIFACT_FOLDER`), the collector writes the
  evidence there, `handle()` is not called (`isRerunProcess()`), and the original error is re-thrown.
  The parent's folder is never written
- `AssertionFailureCollector.isAssertionError(error)` checks whether it is a genuine
  Playwright assertion error (detected via the `matcherResult` property)
- If yes: `AssertionFailureCollector.collect()` is called to gather artifacts
- `HealingEngine.handle(folder, testInfo)` is called with the folder the collector returns

Action errors re-thrown from `withHealing()` are NOT routed through assertion healing —
the `isAssertionError()` guard prevents double-routing.

---

### Failure Record Collection

`metadata.json` is the single record of a failure (`ai/self-healing/Metadata.ts`): `failureSource`,
`testName`, `testFile`, `browser`, `error`, `stackTrace`, `url`, `failedLocator`, `sourceFile`
(project-relative via `toMetadataPath()`, `""` when unknown) and `timestamp`. Both collectors write it
and return the artifact folder; there is no separate in-memory context. In a rerun child the folder is
`HealingEngine.rerunArtifactFolder()` (`HEALING_RERUN_ARTIFACT_FOLDER`) instead of the parent's folder.

**`ai/self-healing/collectors/ComponentFailureCollector.ts`**
- Calls `FailedLocatorManager.set(selectorStr)` — records the failed locator (do not remove)
- Creates artifact folder: `artifacts/{browser}/{test_title}/`
- Copies the source file of the class that declares the failing selector via
  `SourceCodeCollector.findDeclaring(componentClassName, selectorStr)`:
  - starts at the runtime class's file and follows `extends <Name>` through `find()` (stops before `Component`)
  - a class matches when one of its string property initializers equals the selector or, as a
    `dynamic<Name>` template (each token a wildcard), matches it; the nearest class wins
  - a class whose file is missing ends the walk; no match → the runtime class's file (as before)
  - the file it returns is `metadata.json` `sourceFile`, used by the validator, lock, backup and patch
- Takes screenshot scoped to `componentLocator`
- Reads DOM via `componentLocator.innerHTML()`
- Writes `metadata.json` with `failureSource: "ACTION"`
- Returns the artifact folder

**`ai/self-healing/collectors/AssertionFailureCollector.ts`**
- Takes full-page screenshot (`page.screenshot({ fullPage: true })`)
- Reads full DOM via `page.content()`
- Uses `StackTraceParser` to find the source class from the error stack trace.
  Search priority: `models/components/` → `models/pages/` → `test-flows/` → `tests/`
- Uses the matched frame's own file path (`frame.sourceFile`) — accurate for inherited methods
- Only files under `models/` are eligible: if the frame is in `models/` and exists, copies it as `component.ts`
- Otherwise (no frame, frame in `test-flows/` or `tests/`, file missing): writes empty `component.ts` → AI returns MANUAL (safe fallback)
- Writes `metadata.json` with `failureSource: "ASSERTION"`, `failedLocator: ""`
- Returns the artifact folder

---

### HealingEngine Lifecycle

`HealingEngine.handle(folder, testInfo)` in `ai/self-healing/HealingEngine.ts` owns the full healing
workflow. It reads `metadata.json` once per folder (missing → `FAILED`). Neither `Component.ts` nor
`base.ts` contains any healing logic beyond the `HealingEngine.skipsCollection()` /
`isRerunProcess()` checks and calling this method.

On each call:
1. **Guards** — return `SKIPPED` immediately (before lock, timeout extension and retry loop):
   - **Disabled guard** — if `SELF_HEALING_DISABLED === "true"` (set by `yarn harness:run-tests` for agent test runs),
     reason `"Self-healing disabled for this run"`
   - **Rerun guard** — if `HEALING_RERUN === "true"` (child process), reason `"Recursive healing prevented"`
     (safety net; the callers already skip `handle()` in a rerun process via `isRerunProcess()`)
2. **Lock** — `HealingLock.acquire(sourceFile)` for the first source file — atomic cross-process file lock.
   If already locked by another worker: return `SKIPPED`.
   Stale locks older than 5 minutes are removed automatically.
3. **Timeout extension** — `testInfo.setTimeout()` adds
   `frameworkConfig.healingTimeoutPerRetryMs × maxHealingRetries` (currently `60_000 × 2`)
   so AI analysis + rerun can finish. Skipped when the test has no timeout (`timeout = 0`).
   Applies to both ACTION and ASSERTION failures — `base.ts` does not extend the timeout itself.
4. **Chain** (one shared budget of `frameworkConfig.maxHealingRetries` attempts, currently `2`). The chain
   tracks only the current folder and its metadata (starts with the collector's folder). Per attempt:
   - Same-folder retry: the previous attempt's `prompt.txt` / `ai-response.*` in that folder are renamed to
     `<name><frameworkConfig.healingAttemptFileSuffix><k>.<ext>` first, so no attempt overwrites another's files
   - Previous-attempts feedback: the chain keeps, per folder, the attempts that failed on it (analysis error;
     validator / apply / verify error; a rerun that still fails on the patched locator or left no
     `metadata.json`), each with its number, the proposal (`field` / `oldValue` / `newValue` /
     `patchConfidence`) when there was one, and the failure message (the same text as the `FAILED` reason's
     `last attempt:` part). `FailureAnalyzer.analyze(folder, previousAttempts)` passes them to `buildPrompt()`,
     which appends a *Previous attempts* section (do not repeat, no higher confidence without new evidence,
     otherwise `MANUAL`) only when the list is not empty — the first prompt on a folder is unchanged. A kept
     patch is not a failure: the rerun folder starts with no previous attempts. Each failure message is
     bounded by `frameworkConfig.healingFeedbackMaxChars`
   - `FailureAnalyzer.analyze(folder, previousAttempts)` → `FailureAnalysis`
   - Attach AI response JSON to Playwright test report (`AI Analysis — <failureSource> (attempt n)`)
   - If `patchType === MANUAL` → log root cause + reason, return `MANUAL` (touched files restored, or kept
     patches kept — see step 5)
   - `AIResponseValidator.validate()` — requires `field`, `oldValue`, `newValue`, `rootCause`,
     `patchType`; gates on `patchConfidence ≥ 80`; `field` and `oldValue` must exist in the source file;
     `newValue` must keep the same placeholder tokens (`dynamic<Name>`) as `oldValue`, so a template
     locator is never patched into one caller's hardcoded value
   - A source file not yet touched in this call: `HealingLock.acquire()` (held by another worker →
     return `FAILED` "Source file locked by another worker: <file>", files handled as in step 5), then
     `BackupManager.create(sourceFile)` once — `<file>.bak` keeps the pre-healing content. Locks and
     backups are keyed by the normalized `sourceFile`
   - `PatchApplier.applyToSource()` — replaces `oldValue` → `newValue` in source
   - `PatchVerifier.verify()` — confirms old value gone, new value present
   - `TestCommandBuilder.build(metadata)` (the metadata already read) → `yarn playwright test --grep="<escaped full title>$" --project="..." --headed --config=playwright.config.web.js --output="<frameworkConfig.healingRerunOutputFolder>/<uuid>"`
     (full title incl. tag, regex-escaped, anchored at the end so a longer title sharing the prefix is not rerun;
     own output folder per rerun, because Playwright empties its output folder at start and the parent's in-progress trace lives in `test-results/`)
   - `TestRerunner.run(command, rerunFolder)` — removes a stale `rerunFolder`
     (`<folder>/<frameworkConfig.healingRerunArtifactFolderPrefix><n>`), spawns the child with
     `HEALING_RERUN=true` and `HEALING_RERUN_ARTIFACT_FOLDER=<rerunFolder>`; on a non-zero exit it rejects with
     `Rerun failed with exit code <n>` plus the last `frameworkConfig.healingRerunOutputTailChars` characters of
     the child's stdout/stderr (ANSI codes removed); the output is still piped to the parent console
     - Child passes → return `HEALED` with every kept patch, release all locks
     - Child fails, its `metadata.json` `failedLocator === newValue` or no `metadata.json` → undo only this
       patch (file back to its content before the attempt), next attempt on the same folder
     - Child fails elsewhere (any other `failedLocator`, incl. `""` for an assertion) → keep the patch,
       next attempt on the rerun folder (its `component.ts` is the patched source)
   - A validator / verifier / apply error → undo this attempt's patch if applied, next attempt on the same folder
5. Budget exhausted → return `FAILED` (reason lists the kept patches and the last failure), release all locks.
   End of a chain that is not `HEALED` (`MANUAL`, `FAILED` from the budget or a lock), decided by
   `frameworkConfig.keepVerifiedPatchesOnFailure` (default `false`; only a human sets it to `true` in
   `config/framework.config.ts` — no environment or CLI override, also under `yarn agent:execute`):
   - off → every file backed up in the call is restored (no `patches` in the result)
   - on, with kept patches (rerun failed at a different point) → those patches stay in their files, files
     without a kept patch are restored, every `.bak` stays, the console logs
     `[HealingEngine] Kept <n> verified patch(es) after <status>: <file>: <old> → <new>; …`, the result carries
     `patches`, and the test still fails with its original error. A wrong patch is still undone at once
   - an unexpected engine error restores every touched file whatever the switch. The reason's
   `last attempt:` part uses the same wording as the prompt — `Rerun still failed on the patched locator: <msg>` /
   `Rerun left no failure record: <msg>` (patch undone), `Rerun failed at a different point: <msg>` (patch kept),
   `Patch/rerun failed: <msg>` (validator / apply / verify error), `AI analysis failed: <msg>`; the console lines
   (`[HealingEngine] Patch/rerun failed on attempt n/m: …`, `[HealingEngine] AI analysis failed on attempt n: …`)
   are unchanged

---

### AI Analysis Model (`models/ai/AIAnalysis.ts`)

```
rootCause:           LOCATOR_BROKEN | TIMING | ASSERTION | LOGIC
patchType:           LOCATOR | MANUAL
reason:              string
rootCauseConfidence: 0–100   confidence in the root cause classification
patchConfidence:     0–100   confidence in the proposed fix
                             = 0 when patchType = MANUAL
                             = rootCauseConfidence when rootCause = LOCATOR_BROKEN
field:               string  variable name in the component source
oldValue:            string  current locator value (exact match required)
newValue:            string  proposed replacement locator
strategy:            string
explanation:         string
```

---

### Healing Result (`models/ai/HealingResult.ts`)

```
status:               HEALED | MANUAL | FAILED | SKIPPED
rootCause?:           string
patchType?:           string
rootCauseConfidence?: number
patchConfidence?:     number
patches?:             HealingPatch[]   HEALED, or MANUAL / FAILED with keepVerifiedPatchesOnFailure on and
                                       patches kept; in order: { sourceFile, field, oldValue, newValue }
reason?:              string
retryCount:           number
```

---

### Outcome Handling

| HealingEngine result | Component.withHealing()           | base.ts fixture                      |
|----------------------|-----------------------------------|--------------------------------------|
| `HEALED`             | throws `SelfHealingSuccess`       | returns cleanly                      |
| `MANUAL`             | re-throws original action error   | re-throws original assertion error   |
| `FAILED`             | re-throws original action error   | re-throws original assertion error   |
| `SKIPPED`            | re-throws original action error   | re-throws original assertion error   |
| Rerun process, no rerun folder (`skipsCollection()`, before collection) | re-throws original action error | re-throws original assertion error |
| Rerun process with rerun folder (`isRerunProcess()`, after collection, no `handle()`) | re-throws original action error | re-throws original assertion error |

`SelfHealingSuccess` thrown by `withHealing()` propagates to the global fixture in
`tests/fixtures/base.ts`, which swallows it — the test exits without a failure.

---

### Rules

- **Never remove** `FailedLocatorManager.set(selectorStr)` inside
  `ComponentFailureCollector.collect()`.
- **Never remove** `ComponentFailureCollector.collect()` from `withHealing()`'s catch block.
- **Never remove** `AssertionFailureCollector.isAssertionError()` guard from `base.ts` —
  it prevents action errors from being double-routed through assertion healing.
- **Never remove** `HealingLock` from `HealingEngine.handle()` — it is the only mechanism
  preventing concurrent workers from corrupting the same source file.
- **Never remove** `HEALING_RERUN=true` from `TestRerunner.run()` — it prevents the child
  process from triggering another healing loop, causing infinite recursion.
- **Never remove** `BackupManager.create()` or `BackupManager.restore()` — they are the only
  rollback mechanism if a patch or rerun fails.
- **Never remove** `PatchVerifier.verify()` — post-patch safety check.
- **Never remove** the `HEALING_RERUN` guard at the start of `HealingEngine.handle()`.
- **Never remove** the `SELF_HEALING_DISABLED` guard at the start of `HealingEngine.handle()` — agent test runs rely
  on it so failures surface instead of being patched. Do not reuse `HEALING_RERUN` to disable healing.
- **Never change** the stale lock timeout in `HealingLock` (currently 5 minutes) without explicit instruction.
- The healing timeout extension lives only in `HealingEngine.handle()` (value from
  `frameworkConfig.healingTimeoutPerRetryMs`) — do not add `testInfo.setTimeout()` for healing
  in `Component.ts`, `base.ts`, or collectors.
- `HealingEngine` is the **single** healing orchestrator — never add healing workflow logic
  to `Component.ts`, `base.ts`, or any other class; the only checks allowed in `Component.ts` /
  `base.ts` are `HealingEngine.skipsCollection()` before collection and `isRerunProcess()` before `handle()`.
- `AIResponseValidator` gates on `patchConfidence ≥ 80` — do not lower this threshold.
- Do not change `OPEN_ANALYSIS_MODEL` in `.env` (currently `gpt-5-mini`), `OPEN_ANALYSIS_REASONING_EFFORT`
  (optional, defaults to `medium` in `FailureAnalyzer`) or the system prompt in
  `ai/self-healing/prompts/FailureAnalysisPrompt.ts` without explicit instruction.
- All artifact folder and file names must come from `config/framework.config.ts` — never
  hardcode paths.
- Artifact collection happens **before** any healing attempt — do not reorder this sequence;
  a rerun process collects only with a rerun folder and never calls `handle()`.
- **Never write into the parent's artifact folder in a rerun process** — the child collects only into
  `HEALING_RERUN_ARTIFACT_FOLDER`; `/debug-failure` and the chain rely on the parent's files.
- **Never keep a partial chain** unless `keepVerifiedPatchesOnFailure` is on — only a passing rerun proves
  the patches; otherwise every touched file is restored. With the switch on only the kept patches stay (a wrong
  patch is still undone at once), and an engine error still restores every file. Never turn the switch on
  automatically (environment variable, CLI flag, runner, CI).
- A patch must only change the failed locator — never modify surrounding code or test logic.
- Never automatically modify assertion expected values or business logic.
- When a self-healing patch may affect framework behavior beyond the failed locator,
  stop and ask for approval.
