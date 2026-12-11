# REQ-007: Self-Healing Retries Learn from the Previous Attempt

## Metadata
- ID: REQ-007
- Area: self-healing
- Source: manual
- Author: Claude

## Goal
`HealingEngine.runHealingLoop()` loops up to `frameworkConfig.maxHealingRetries` attempts. When an attempt's proposal is wrong, the next attempt analyses the same folder with exactly the same input (metadata, DOM, screenshot, `component.ts`). Why the previous attempt failed is never sent to the AI: an `AIResponseValidator` rejection (`Old value not found in component source: …`, `AI patch confidence is too low: 65`, missing placeholder tokens), a `PatchVerifier` failure, a rerun that still fails on the patched locator, or an analysis error (e.g. a response that is not valid JSON). A retry only relies on the model's randomness and can return the same rejected proposal. In addition `TestRerunner.run()` rejects with `Rerun failed with exit code <n>` only, so the reason a rerun failed is lost. Each retry on the same folder must tell the AI what was proposed before and why it failed.

A rerun that fails at a different point is not a wrong proposal: REQ-009 keeps that patch and moves the next attempt to the rerun's own folder. Feedback is about wrong proposals only.

## Scope
### In Scope
- `HealingEngine` keeps, per analysed folder, a list of the failed attempts on that folder (attempt number, the proposal `field` / `oldValue` / `newValue` / `patchConfidence` when there was one, and the failure message) and passes it to the next `FailureAnalyzer.analyze()` call on the same folder.
- Failures recorded: analysis error, validator rejection, `PatchVerifier` failure, and a rerun classified by REQ-009 as "patched locator still fails" (including REQ-009 E1, no rerun metadata).
- `buildPrompt()` adds a "previous attempts" section to the user prompt only when the list is not empty; the first attempt's prompt on a folder is unchanged.
- `TestRerunner.run()` includes a bounded tail of the child process output (ANSI codes removed) in its rejection message, so a failed rerun has a readable reason.
- `.claude/rules/self-healing.md` describes the feedback and the rerun output tail.

### Out of Scope
- A sampling setting (`temperature`) for the analysis request: `OPEN_ANALYSIS_MODEL` is a reasoning model that rejects a non-default `temperature`, and the reasoning effort is already configurable (`OPEN_ANALYSIS_REASONING_EFFORT`).
- The `reasoning` option of the `FailureAnalyzer` request (kept as today).
- Chaining, keep / undo of patches, the rerun artifact folder, the attempt budget and `maxHealingRetries` (REQ-009).
- Feedback for a "next failure" rerun (REQ-009 moves to a new folder; its first attempt there has no previous attempts).
- The system prompt `ai/self-healing/prompts/FailureAnalysisPrompt.ts` and the output schema (`FailureAnalysis`, `FailtureAnalysisSchemas.ts`).
- `OPEN_ANALYSIS_MODEL` and `OPEN_ANALYSIS_REASONING_EFFORT` in `.env`.
- `AIResponseValidator` rules (confidence ≥ 80, field / oldValue / placeholder checks), `PatchVerifier`, `HealingLock`, `BackupManager`, guards, outcome handling, `HealingResult` shape.
- Re-collecting DOM / screenshot between attempts on the same folder.
- Retrying after a `MANUAL` outcome.
- The AI review (`ai/review/`) and RAG (`ai/rag/`) clients.

## Preconditions
- Self-healing enabled (no `SELF_HEALING_DISABLED=true`) and `OPEN_API_KEY` with credits, for the end-to-end check.
- Day25 specs pass with healing off (`yarn harness:run-tests`).
- REQ-009 implemented (rerun classification, rerun artifact folder, `maxHealingRetries` ≥ 2).

## Actors
- `HealingEngine` / `FailureAnalyzer` / `TestRerunner` (test process).
- A human or `yarn agent:execute` running Playwright with healing on.

## User Flow
1. A CSS/XPath action or an assertion fails and `HealingEngine.handle()` starts attempt 1 with the same prompt as today.
2. The attempt's proposal is wrong (analysis error, validator rejection, verify failure, or the rerun still fails on the patched locator); its patch is undone as in REQ-009 and the failure is recorded for that folder.
3. The next attempt on the same folder sends the AI the same input plus a section listing the earlier proposals on that folder and why they failed, asking for a different proposal or `MANUAL`.
4. The loop ends as in REQ-009: `HEALED`, `MANUAL`, or `FAILED`.

## Acceptance Criteria
- [ ] AC1: With no previous attempts on the folder, the prompt built by `buildPrompt()` is identical to the prompt built today for the same metadata, DOM and component source.
- [ ] AC2: When an attempt fails after the AI returned a proposal (validator, verify, or a rerun classified "patched locator still fails"), the next attempt's prompt on the same folder lists that attempt's number, `field`, `oldValue`, `newValue`, `patchConfidence` and the failure message.
- [ ] AC3: When an attempt fails in `FailureAnalyzer.analyze()` (no proposal), the next attempt's prompt on the same folder lists that attempt's number and the error message, without proposal fields.
- [ ] AC4: The previous-attempts section asks the AI not to repeat a listed proposal, not to raise a confidence without new evidence from the DOM / screenshot, and to return `MANUAL` when it has no other credible candidate.
- [ ] AC5: The first attempt on a rerun folder (REQ-009 "next failure") has no previous-attempts section, and failures recorded for one folder never appear in the prompt for another folder.
- [ ] AC6: When the rerun child exits non-zero, `TestRerunner.run()` rejects with a message that starts with `Rerun failed with exit code <n>` and contains the last characters of the child's stdout/stderr (bounded by a `frameworkConfig` value, ANSI escape codes removed); the child output is still piped to the parent console and `HEALING_RERUN=true` and the REQ-009 rerun folder variable are still set.
- [ ] AC7: `.claude/rules/self-healing.md` describes the previous-attempts feedback (per folder, which failures are recorded) and the rerun output tail.

## Expected Results
- A retry on the same failure can propose a different locator because it knows which one was rejected and why.
- A failed rerun leaves a readable reason in the console, the healing result `reason` and the next prompt.
- The first attempt behaves exactly as today, and the analysis request keeps its `reasoning` option.

## Error Cases
- E1: When an attempt returns `MANUAL`, the loop stops without a retry and the result is `MANUAL` (unchanged).
- E2: When the last attempt fails, the result is `FAILED`. Its `reason` describes the last attempt's failure with the same wording as the prompt: a failed rerun uses `Rerun still failed on the patched locator: <message>`, `Rerun left no failure record: <message>` or `Rerun failed at a different point: <message>` (patch kept, REQ-009) — the rerun message carries the output tail; a validator / apply / verify error keeps `Patch/rerun failed: <message>`; an analysis error keeps `AI analysis failed: <message>`.
- E3: When a failure message is very long (e.g. a large rerun output), the text added to the prompt per attempt is bounded, so the prompt does not grow without limit.

## Test Data
- None (Day25 specs; broken locators are local, uncommitted changes restored after each run).
- A wrong first proposal is not reproducible on demand with a live model; the feedback path is checked with a one-off script that feeds recorded attempts to `buildPrompt()`, and end to end only when a run happens to need a retry.

## Notes
- Depends on REQ-009: the "patched locator still fails" classification and the per-folder attempts come from there.
- The rerun output tail is sent to OpenAI in the next prompt, like `metadata.error` and the stack trace today; it contains Playwright test output only.
- The existing draft plan (`implementation-plans/REQ-007-healing-retry-feedback.md`) predates this revision (temperature, `healWithRetries()`, a request helper without `reasoning`, no REQ-009) and must be rewritten from this requirement.
- `ai/self-healing/`, `config/framework.config.ts` and `.claude/rules/` are guarded by the PreToolUse hook; implement in an interactive session (as REQ-005 / REQ-006 / REQ-008).
