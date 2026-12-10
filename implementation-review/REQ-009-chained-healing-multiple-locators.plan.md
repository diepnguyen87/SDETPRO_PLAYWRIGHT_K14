# Plan Review: implementation-plans/REQ-009-chained-healing-multiple-locators.md

- Verdict: **APPROVE_WITH_CHANGES**
- Model: gpt-5.3-codex
- Findings: REQUIRED_FIX 2, RECOMMENDED 0, VERIFICATION 0

## Summary

The overall approach is aligned with REQ-009 and the existing self-healing architecture, especially for chained keep/undo behavior, multi-file lock/backup intent, and result-shape changes. However, there are two requirement-level gaps that must be fixed before implementation: assertion-path rerun collection is not actually planned in `base.ts`, and AC8 is explicitly left non-compliant for same-folder retries. Once those are corrected in the plan, the implementation direction is solid.

## Findings

### F1 [HIGH] REQUIRED_FIX (AC2)

- File: `implementation-plans/REQ-009-chained-healing-multiple-locators.md`
- Problem: AC2 requires assertion failures in rerun children (when `HEALING_RERUN_ARTIFACT_FOLDER` is set) to collect artifacts into that rerun folder and skip `HealingEngine.handle()`. The plan only specifies `Component.ts` changes and does not define equivalent `tests/fixtures/base.ts` logic. Current source `base.ts` skips assertion collection for all reruns via `!HealingEngine.isRerunProcess()`, so AC2 assertion coverage cannot be met as written.
- Action: Add explicit `tests/fixtures/base.ts` changes in the plan: implement the same rerun-folder gating model as actions (collect when rerun+folder, skip collection when rerun without folder), and ensure `handle()` is not called in rerun children. Update AC2 traceability/assertions and verification steps accordingly.

### F2 [HIGH] REQUIRED_FIX (AC8, AC3, E5)

- File: `implementation-plans/REQ-009-chained-healing-multiple-locators.md`
- Problem: The plan’s Open Question Q1 accepts overwriting `prompt.txt`/`ai-response.*` for same-folder retries, but AC8 explicitly requires that no attempt overwrites another attempt’s files and that each attempt’s prompt/AI response is retained in the folder it analyzed. The current assumption is directly non-compliant with AC8.
- Action: Revise the plan to make AC8 fully compliant: define a concrete per-attempt persistence strategy for analysis artifacts even when the same folder is re-analyzed (e.g., attempt-suffixed filenames or per-attempt subfolder inside the analyzed folder), and update `FailureAnalyzer`/attachment behavior plus verification steps to prove no overwrite across all attempts.

## Assumptions

- Adding `sourceFile` to `metadata.json` is acceptable because it is internal artifact schema and does not alter AI prompt semantics.
- No external callers depend on removed `HealingResult` fields (`originalLocator`, `healedLocator`, `sourceFile`) beyond engine internals already reviewed by grep in the plan.

## Validation Checklist

- Run `yarn tsc --noEmit` and ensure zero errors after the final plan is implemented.
- Execute the AC2 assertion probe with `HEALING_RERUN=true HEALING_RERUN_ARTIFACT_FOLDER=<folder>` and verify `metadata.json/dom.html/screenshot.png/component.ts` are created in that rerun folder, with no `[HealingEngine]` handling in child.
- Execute the same assertion probe with only `HEALING_RERUN=true` and verify no artifacts are collected (REQ-008 behavior preserved).
- Run a deterministic chain-script case with same-folder retry (validator reject or patched-locator-still-fails) and verify attempt-1 and attempt-2 `prompt`/`ai-response` artifacts both exist (no overwrite).
- Run `yarn harness:check-arch` on all changed TS files and `yarn harness:check-scope implementation-plans/REQ-009-chained-healing-multiple-locators.md`.
