# Implementation Plan: Self-Healing Retries Learn from the Previous Attempt

Status: Draft
Requirement: knowledge-base/requirements/REQ-007-healing-retry-feedback.md

## Objective

Each healing retry tells the AI what the previous attempts proposed and why they failed, instead of resending the identical input. `HealingEngine.healWithRetries()` collects one `AttemptFeedback` per failed attempt and passes the list to `FailureAnalyzer.analyze(folder, previousAttempts)`; `buildPrompt()` appends a "Previous attempts" section to the user prompt only when the list is not empty, so attempt 1 is byte-identical to today. `TestRerunner.run()` puts a bounded, ANSI-free tail of the child output in its rejection message so a failed rerun has a reason. `FailureAnalyzer` sends `temperature` from `frameworkConfig.analysisTemperature` only when it is a number. The system prompt, the validator and the rest of the pipeline are unchanged.

## Acceptance Criteria Traceability

Self-healing pipeline requirement: no spec is added. AC1–AC5 and E3 are covered by a one-off script (Verification step 4, no browser, no OpenAI), AC6 by the same script on the request options, AC7 by review; the loop wiring end to end needs OpenAI credits (Verification step 6).

| ID | Covered by (spec › flow step) | Assertion |
|---|---|---|
| AC1 | One-off script: `buildPrompt(metadata, html, component)` and `buildPrompt(metadata, html, component, [])` vs the output of today's `buildPrompt` (captured with `git show HEAD:ai/self-healing/promptBuilder.ts` into the script's temp folder) for the same inputs | Strings strictly equal |
| AC2 | Same script: `buildPrompt(…, [{ attempt: 1, field: "addToCartSel", oldValue: "input[id^='add-to-cart-btn']", newValue: "#add-to-cart", patchConfidence: 65, failure: "AI patch confidence is too low: 65" }])` | Output contains `Previous attempts`, `Attempt 1`, the field, both values, `65` and the failure message |
| AC3 | Same script: `buildPrompt(…, [{ attempt: 1, failure: "Unexpected token < in JSON" }])` | Output contains `Attempt 1` and the message; contains no `oldValue` / `newValue` labels |
| AC4 | Same script on the AC2 output | Contains the three instructions: do not repeat a rejected proposal, do not raise a confidence without new evidence from the DOM / screenshot, return `MANUAL` when there is no other credible candidate |
| AC5 | Same script: `TestRerunner.run('node -e "console.log(\'\\x1b[31mline-a\\x1b[0m\'); console.error(\'x\'.repeat(5000) + \'TAIL-END\'); process.exit(3)"')`, and `TestRerunner.run('node -e "process.exit(0)"')` | Rejects with a message starting `Rerun failed with exit code 3`, containing `TAIL-END`, no `\x1b[`, tail part ≤ `frameworkConfig.rerunOutputTailChars`; the exit-0 command resolves. `grep -n 'HEALING_RERUN: "true"' ai/self-healing/TestRerunner.ts` still matches and both `.pipe(process.std…)` lines remain |
| AC6 | Same script: the exported helper `FailureAnalyzer.buildRequestOptions(textPrompt, base64, temperature)` with `undefined` and with `0.2` | `undefined` → no `temperature` key (`"temperature" in options === false`); `0.2` → `options.temperature === 0.2`; `model`, `input` unchanged |
| AC7 | Review of `.claude/rules/self-healing.md`, HealingEngine Lifecycle step 3–5 | Describes the previous-attempts feedback, the rerun output tail, `analysisTemperature`, and the configured `maxHealingRetries` / timeout extension values |
| E1 | Not automated: `MANUAL` branch in `runSingleAttempt()` is unchanged (`git diff` review shows it returns before any feedback is recorded) | — |
| E2 | Not automated: the `FAILED` returns keep `reason: \`Patch/rerun failed: ${msg}\`` / `\`AI analysis failed: ${msg}\`` (diff review); only `msg` of a rerun failure is longer | — |
| E3 | Same script: an entry with `failure` of 10 000 characters | The section for that attempt is ≤ `frameworkConfig.feedbackFailureMaxChars` + fixed label text; the message is cut with a `…` marker |

## Scenarios

1. One-off script `/tmp/req-007-check.mts` (outside the repo, so `tsc` and `check-scope` never see it), run with `yarn tsx /tmp/req-007-check.mts` from the project root. It imports `ai/self-healing/promptBuilder.ts`, `ai/self-healing/TestRerunner.ts` and `ai/self-healing/FailureAnalyzer.ts` by absolute path (FailureAnalyzer needs `OPEN_API_KEY` / `OPEN_ANALYSIS_MODEL` present; it never calls the API), runs every case in the Traceability table, prints `OK` or the failing cases and exits 0/1.
2. End to end (Verification step 6, needs credits): a locally broken Day25 locator with healing on; attempt 1 is expected to heal as today. The retry path is exercised only if attempt 1 fails; the run is recorded either way (attempt count, `prompt.txt` of the last attempt).

## Reuse

- `HealingEngine.handle()` guards, lock, timeout extension and outcome handling — unchanged.
- `runSingleAttempt()` steps A–C (analysis, attach, MANUAL check, validate, backup, apply, verify, rerun, restore) — unchanged order; only a feedback record is pushed before each `return null`.
- `AIResponseValidator`, `PatchVerifier`, `PatchApplier`, `BackupManager`, `HealingLock`, `TestCommandBuilder` — unchanged; their existing error messages become the feedback text.
- `FAILURE_ANALYSIS_PROMPT` (system prompt) and `FAILURE_ANALYSIS_SCHEMA` — unchanged.
- `Metadata` (`ai/self-healing/Metadata.ts`) — pattern for the new small type file.
- `HealingResult`, `FailureAnalysis` — unchanged.

## Changes by Layer

### Spec
None.

### TestFlow
None.

### Page Object
None.

### Component
None.

### Test Data
None.

### Config

**`ai/self-healing/AttemptFeedback.ts` (new)**
```ts
export interface AttemptFeedback {
    attempt:          number;
    failure:          string;   // error message of the failed step
    field?:           string;   // set when the AI returned a proposal
    oldValue?:        string;
    newValue?:        string;
    patchConfidence?: number;
}
```

**`ai/self-healing/HealingEngine.ts`**
- `healWithRetries()`: `const previousAttempts: AttemptFeedback[] = [];` passed to each `runSingleAttempt(context, testInfo, attempt, maxRetries, previousAttempts)`.
- `runSingleAttempt()`:
  - Step A: `new FailureAnalyzer().analyze(context.artifactFolder, previousAttempts)`; in the analysis `catch`, before `return null`, push `{ attempt, failure: msg }`.
  - Step C `catch`: before `return null` (after the backup restore), push `{ attempt, failure: msg, field, oldValue, newValue, patchConfidence }` from `analysis`.
  - Log line `[HealingEngine] Attempt n/m` adds ` | previous attempts: k` when k > 0.

**`ai/self-healing/FailureAnalyzer.ts`**
- `analyze(folder: string, previousAttempts: AttemptFeedback[] = [])` → `buildPrompt(metadata, html, component, previousAttempts)`.
- Extract the request body into `public static buildRequestOptions(textPrompt, base64, temperature?: number)` returning the same `{ model, input }` object as today plus `temperature` only when `typeof temperature === "number"`; `analyze()` calls `client.responses.create(FailureAnalyzer.buildRequestOptions(textPrompt, base64, frameworkConfig.analysisTemperature))`.
- `prompt.txt` is still written per attempt (the last attempt's prompt remains, with the feedback section visible).

**`ai/self-healing/promptBuilder.ts`**
- `buildPrompt(metadata, html, component, previousAttempts: AttemptFeedback[] = [])`. The existing template string is unchanged; when `previousAttempts.length > 0` a section is appended:
  ```
  ====================================
  Previous attempts (all failed, source restored):
  Attempt 1:
    field: …   oldValue: …   newValue: …   patchConfidence: …
    failed because: <failure, cut to feedbackFailureMaxChars with "…">
  ====================================
  Rules for this attempt:
  - Do not return a proposal already listed above.
  - Do not raise patchConfidence unless the DOM or screenshot gives new evidence.
  - If there is no other credible locator, return patchType MANUAL.
  ```
  Proposal lines are omitted when `field` is undefined (AC3).

**`ai/self-healing/TestRerunner.ts`**
- Keep a rolling buffer of the child's stdout + stderr (in addition to the existing pipes), trimmed to `frameworkConfig.rerunOutputTailChars`.
- On non-zero exit: `new Error(\`Rerun failed with exit code ${code}\n${tail}\`)` with ANSI escape codes removed (`/\x1b\[[0-9;]*m/g`) and trimmed. `HEALING_RERUN: "true"` and the pipes unchanged.

**`config/framework.config.ts`**
- `analysisTemperature: undefined as number | undefined` (value per Q1).
- `rerunOutputTailChars: 2000`, `feedbackFailureMaxChars: 2000` (per Q3).
- `maxHealingRetries: 2` (per Q2) — `healingTimeoutPerRetryMs × maxHealingRetries` becomes 120 s.

**`.claude/rules/self-healing.md`**
- HealingEngine Lifecycle step 3: timeout `60_000 × <maxHealingRetries>`.
- Step 4: retry loop up to `<maxHealingRetries>`; each failed attempt is recorded (`AttemptFeedback`) and passed to the next `FailureAnalyzer.analyze()`, which appends a "Previous attempts" section to the user prompt (system prompt unchanged); `TestRerunner` rejects with the output tail; `analysisTemperature` sent only when set.
- Rules: the validator still gates every attempt; feedback never bypasses it.

## Out of Scope

- System prompt, output schema, `OPEN_ANALYSIS_MODEL`, validator thresholds and checks.
- Re-collecting DOM / screenshot per attempt; retry after `MANUAL`.
- Reasoning-effort settings for GPT-5 models; temperature for `ai/review/` or `ai/rag/`.
- Persisting feedback across test runs.

## Risks

- **Temperature vs `gpt-5-mini`:** reasoning models reject a non-default `temperature` (HTTP 400), which would turn every healing into `AI analysis failed`. Mitigation: unset by default (Q1); when set, it is the human's responsibility to use a model that accepts it.
- **Confidence inflation:** telling the AI "confidence 65 was too low" may push it to report ≥ 80 for the same guess. Mitigation: AC4 rule wording, rejected proposals listed explicitly, validator unchanged (oldValue/field/placeholder checks still apply), and a repeated proposal will still fail the rerun.
- **Longer healing:** `maxHealingRetries: 2` doubles the worst-case time per failing test (extra AI call + rerun) and the OpenAI cost on failures.
- **Rerun tail content:** sent to OpenAI; it holds Playwright reporter output (test titles, errors, stack traces) — same kind of data already sent via `metadata.error` / stack trace. No env values are printed by the reporter.
- `FailureAnalyzer` throws at import when `OPEN_API_KEY` / `OPEN_ANALYSIS_MODEL` are missing; the check script needs `.env` present (it does not read or print it).

## Open Questions

- Q1: `analysisTemperature` — the current model `gpt-5-mini` rejects a non-default temperature. Options: (a) add the setting, default `undefined` (no change today, ready for a non-reasoning model) — recommended; (b) set a value (e.g. `0.2`) and switch `OPEN_ANALYSIS_MODEL` to a model that accepts it (e.g. `gpt-4.1-mini`) — changes `.env`, which the self-healing rules forbid without explicit instruction; (c) instead of temperature, use `reasoning: { effort }` for GPT-5 models.
- Q2: `maxHealingRetries` — raise from `1` to `2` so the feedback is actually used (recommended), or keep `1` and leave it for later?
- Q3: limits `rerunOutputTailChars` and `feedbackFailureMaxChars` = 2000 characters each — OK?

## Human Review Notes

## Verification

1. `yarn tsc --noEmit` — zero errors.
2. `yarn harness:check-arch ai/self-healing/HealingEngine.ts ai/self-healing/FailureAnalyzer.ts ai/self-healing/promptBuilder.ts ai/self-healing/TestRerunner.ts ai/self-healing/AttemptFeedback.ts config/framework.config.ts` and `yarn harness:test` — pass.
3. `git diff --quiet -- ai/self-healing/prompts/ ai/self-healing/AIResponseValidator.ts ai/self-healing/PatchVerifier.ts models/ai/` — exit 0.
4. AC1–AC6, E3: `yarn tsx /tmp/req-007-check.mts` (Scenario 1) — prints `OK`, exit 0.
5. `yarn playwright test --list --config=playwright.config.web.js` — specs and data load. `yarn harness:run-tests tests/web/Day25/TestCheapComponent.spec.ts` — passes (healing off; normal runs unaffected; this is the cited test result).
6. End to end (healing on, OpenAI credits): clean tree; locally break `BaseItemDetailComponent.addToCartSel` to `"input[id^='add-to-cart-btn']"`; `yarn harness:clean`; `yarn playwright test tests/web/Day25/TestCheapComponent.spec.ts --config=playwright.config.web.js --project="Desktop Chromium"`. Record: healing outcome, `HEALED on attempt n`, and when n > 1 that `artifacts/Desktop Chromium/<test>/prompt.txt` contains `Previous attempts`. Then `git checkout -- models/components/BaseItemDetailComponent.ts` and delete the `.bak`.
7. AC7: read the updated sections of `.claude/rules/self-healing.md`.
8. `git status` — only the plan's Relevant Files changed; `yarn harness:check-scope implementation-plans/REQ-007-healing-retry-feedback.md`.

The last result file cited in Implementation Notes must be the passing step 5 `harness:run-tests` run.

## Review Resolution

## Implementation Notes

## Human Code Review Notes

## Code Review Resolution

## Commit Message

## Relevant Files

- knowledge-base/requirements/REQ-007-healing-retry-feedback.md
- ai/self-healing/AttemptFeedback.ts (new)
- ai/self-healing/HealingEngine.ts
- ai/self-healing/FailureAnalyzer.ts
- ai/self-healing/promptBuilder.ts
- ai/self-healing/TestRerunner.ts
- config/framework.config.ts
- .claude/rules/self-healing.md
- ai/self-healing/AIResponseValidator.ts
- ai/self-healing/PatchVerifier.ts
- ai/self-healing/Metadata.ts
- ai/self-healing/prompts/FailureAnalysisPrompt.ts
- models/ai/AIAnalysis.ts
- models/ai/HealingResult.ts
- tests/web/Day25/TestCheapComponent.spec.ts
