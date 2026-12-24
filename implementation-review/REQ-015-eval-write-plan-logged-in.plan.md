# Plan Review: implementation-plans/REQ-015-eval-write-plan-logged-in.md

- Verdict: **APPROVE_WITH_CHANGES**
- Model: gpt-5.3-codex
- Findings: REQUIRED_FIX 1, RECOMMENDED 1, VERIFICATION 0

## Summary

The plan is solid overall and maps most requirement criteria to concrete scenario/assertion work in the existing harness structure. Reuse choices and file scope are largely consistent with the current codebase and project rules. One requirement-coverage issue must be corrected: the login-step detection scope is broader than AC4 and can reject valid plans. After that adjustment, this plan is implementation-ready.

## Findings

### F1 [HIGH] REQUIRED_FIX (AC4, E2)

- File: `implementation-plans/REQ-015-eval-write-plan-logged-in.md`
- Problem: The planned `loginStepIssue()` rule is defined to scan "Planned test text" including `Changes by Layer/TestFlow*`, but AC4/E2 constrain "no login page / login flow step" specifically in the planned spec. Scanning TestFlow sections can fail scenarios even when the spec itself follows the logged-in fixture convention, causing false failures against AC4.
- Action: Revise the plan so `loginStepIssue()` checks only spec-scoped text (`Scenarios` and `Changes by Layer/Spec*`), not TestFlow sections. Keep TestFlow scanning out of blocking assertions (or make it non-blocking diagnostics) to align pass/fail behavior with AC4/E2.

### F2 [LOW] RECOMMENDED (AC7)

- File: `implementation-plans/REQ-015-eval-write-plan-logged-in.md`
- Problem: AC7 requires the eval run outcome (result file, turns, cost) to be recorded in the plan’s Verification Results, but the verification steps do not explicitly say where/how to record that evidence after step 7.
- Action: Add an explicit post-run instruction under Verification (or a "Verification Results" subsection) to capture the exact `harness-results/evals/<timestamp>.json` path, turns, and cost for `write-plan-logged-in`.

## Assumptions

- The new helper module `harness/evals/plan-rules.ts` will be imported by both `harness/evals/scenarios.ts` and `harness/evals/run.check.ts` and covered by existing `harness:test` execution.
- No CLAUDE.md update is required for this requirement because the current `harness:eval` line does not enumerate scenario IDs/costs for write-plan scenarios.

## Validation Checklist

- yarn harness:check-plan implementation-plans/REQ-015-eval-write-plan-logged-in.md
- yarn tsc --noEmit
- yarn harness:check-arch
- yarn harness:test
- yarn harness:check-req harness/evals/fixtures/REQ-902-logged-in-header-links.md
- yarn harness:eval --list
- yarn harness:eval write-plan-logged-in
- git status --porcelain
