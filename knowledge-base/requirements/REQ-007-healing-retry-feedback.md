# REQ-007: Self-Healing Retries Learn from the Previous Attempt

## Metadata
- ID: REQ-007
- Area: self-healing
- Source: manual
- Author: Claude

## Goal
`HealingEngine.healWithRetries()` loops up to `frameworkConfig.maxHealingRetries` attempts, but every attempt calls `new FailureAnalyzer().analyze(context.artifactFolder)` with exactly the same input (metadata, DOM, screenshot, `component.ts`). Why the previous attempt failed is never sent to the AI: an `AIResponseValidator` rejection (`Old value not found in component source: …`, `AI patch confidence is too low: 65`, missing placeholder tokens), a `PatchVerifier` failure, a rerun that still fails, or an analysis error (e.g. a response that is not valid JSON). A retry only relies on the model's randomness and can return the same rejected proposal. In addition `TestRerunner.run()` rejects with `Rerun failed with exit code <n>` only, so the reason a rerun failed is lost, and `FailureAnalyzer` sends no sampling setting (`temperature`) to the model. Each retry must tell the AI what was proposed before and why it was rejected, and the analysis request must support a configurable temperature.

## Scope
### In Scope
- `HealingEngine` keeps, per `handle()` call, a list of the failed attempts (attempt number, the proposal `field` / `oldValue` / `newValue` / `patchConfidence` when there was one, and the failure message) and passes it to the next `FailureAnalyzer.analyze()` call.
- `buildPrompt()` adds a "previous attempts" section to the user prompt only when the list is not empty; the first attempt's prompt is unchanged.
- `TestRerunner.run()` includes a bounded tail of the child process output (ANSI codes removed) in its rejection message, so a failed rerun can be reported to the AI.
- A temperature setting for the analysis request in `config/framework.config.ts`, sent to the OpenAI request only when set.
- The value of `frameworkConfig.maxHealingRetries` (currently `1`, so no retry ever runs) — see Notes.
- `.claude/rules/self-healing.md` describes the feedback and the temperature setting.

### Out of Scope
- The system prompt `ai/self-healing/prompts/FailureAnalysisPrompt.ts` and the output schema (`FailureAnalysis`, `FailtureAnalysisSchemas.ts`).
- `OPEN_ANALYSIS_MODEL` in `.env`.
- `AIResponseValidator` rules (confidence ≥ 80, field / oldValue / placeholder checks), `PatchVerifier`, `HealingLock`, `BackupManager`, guards, outcome handling, `HealingResult` shape.
- Re-collecting DOM / screenshot between attempts.
- Retrying after a `MANUAL` outcome.
- The AI review (`ai/review/`) and RAG (`ai/rag/`) clients.

## Preconditions
- Self-healing enabled (no `SELF_HEALING_DISABLED=true`) and `OPEN_API_KEY` with credits, for the end-to-end check.
- Day25 specs pass with healing off (`yarn harness:run-tests`).

## Actors
- `HealingEngine` / `FailureAnalyzer` / `TestRerunner` (test process).
- A human or `yarn agent:execute` running Playwright with healing on.

## User Flow
1. A CSS/XPath action or an assertion fails and `HealingEngine.handle()` starts attempt 1 with the same prompt as today.
2. Attempt 1 fails (analysis error, validator rejection, verify failure or failed rerun); the source is restored from backup as today.
3. Attempt 2 sends the AI the same input plus a section listing attempt 1's proposal and the reason it failed, asking for a different proposal or `MANUAL`.
4. The loop ends as today: `HEALED`, `MANUAL`, or `FAILED` after the last attempt.

## Acceptance Criteria
- [ ] AC1: With no previous attempts, the prompt built by `buildPrompt()` is identical to the prompt built today for the same metadata, DOM and component source.
- [ ] AC2: When an attempt fails after the AI returned a proposal (validator, verify or rerun failure), the next attempt's prompt lists that attempt's number, `field`, `oldValue`, `newValue`, `patchConfidence` and the failure message.
- [ ] AC3: When an attempt fails in `FailureAnalyzer.analyze()` (no proposal), the next attempt's prompt lists that attempt's number and the error message, without proposal fields.
- [ ] AC4: The previous-attempts section asks the AI not to repeat a rejected proposal, not to raise a confidence without new evidence from the DOM / screenshot, and to return `MANUAL` when it has no other credible candidate.
- [ ] AC5: When the rerun child exits non-zero, `TestRerunner.run()` rejects with a message that starts with `Rerun failed with exit code <n>` and contains the last characters of the child's stdout/stderr (bounded by a `frameworkConfig` value, ANSI escape codes removed); the child output is still piped to the parent console and `HEALING_RERUN=true` is still set.
- [ ] AC6: A `frameworkConfig` temperature setting is sent as `temperature` in the `FailureAnalyzer` request when it is a number, and the request is unchanged (no `temperature` key) when it is not set.
- [ ] AC7: `.claude/rules/self-healing.md` describes the previous-attempts feedback, the rerun output tail and the temperature setting, and shows the configured `maxHealingRetries`.

## Expected Results
- A retry can propose a different locator because it knows which one was rejected and why.
- A failed rerun leaves a readable reason in the console, the healing result `reason` and the next prompt.
- The first attempt behaves exactly as today.

## Error Cases
- E1: When an attempt returns `MANUAL`, the loop stops without a retry and the result is `MANUAL` (unchanged).
- E2: When the last attempt fails, the result is `FAILED` with `reason` `Patch/rerun failed: <message>` or `AI analysis failed: <message>` as today (the rerun message now carries the output tail).
- E3: When a failure message is very long (e.g. a large rerun output), the text added to the prompt per attempt is bounded, so the prompt does not grow without limit.

## Test Data
- None (Day25 specs; broken locators are local, uncommitted changes restored after each run).

## Notes
- `OPEN_ANALYSIS_MODEL` is `gpt-5-mini`, a reasoning model: the OpenAI API rejects a `temperature` other than the default for these models. The temperature setting must therefore be optional and unset by default unless the human decides otherwise (plan Open Question).
- With `maxHealingRetries: 1` the feedback is never used; raising it doubles the healing time budget per failure (`healingTimeoutPerRetryMs × maxHealingRetries`). The value is decided by the human (plan Open Question).
- The rerun output tail is sent to OpenAI in the next prompt, like `metadata.error` and the stack trace today; it contains Playwright test output only.
- `ai/self-healing/`, `config/framework.config.ts` and `.claude/rules/` are guarded by the PreToolUse hook; implement in an interactive session (as REQ-005 / REQ-006).
