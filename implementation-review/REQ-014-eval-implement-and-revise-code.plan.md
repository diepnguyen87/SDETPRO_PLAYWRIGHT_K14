# Plan Review: implementation-plans/REQ-014-eval-implement-and-revise-code.md

- Verdict: **APPROVE_WITH_CHANGES**
- Model: gpt-5.3-codex
- Findings: REQUIRED_FIX 1, RECOMMENDED 2, VERIFICATION 0

## Summary

The plan is well-structured and covers the new eval scenarios, fixtures, restore mechanics, and most REQ-014 acceptance criteria in a concrete, implementable way. The main gap is a mismatch between the requirement’s E1 behavior and the current `harness/evals/run.ts` control flow: clean-tree failures are currently possible before `prepare`, while the plan claims they fail in `prepare` with restore handling. Addressing that alignment issue should make the plan implementation-ready.

## Findings

### F1 [HIGH] REQUIRED_FIX (E1)

- File: `implementation-plans/REQ-014-eval-implement-and-revise-code.md`
- Problem: Traceability for E1 says tree-not-clean failures happen in `prepare` (with `StageFailure`) and that `restore()` runs via `finally`, but current `harness/evals/run.ts` has pre-prepare clean checks (`main()` and `runScenario()`) that can fail before `prepare` and before the `try/finally` restore path. The plan does not explicitly resolve this conflict.
- Action: Update the plan to explicitly change `harness/evals/run.ts` so clean-tree gating for these scenarios is enforced inside scenario `prepare` (or otherwise adjust E1 traceability/assertions to match actual behavior). The planned behavior and the implemented control flow must agree on where failure occurs and whether restore is guaranteed.

### F2 [LOW] RECOMMENDED (AC10)

- File: `implementation-plans/REQ-014-eval-implement-and-revise-code.md`
- Problem: `knowledge-base/technical-debt.md` is listed in Relevant Files even though the plan says it is only updated conditionally (“only if friction is found”). This can broaden scope unnecessarily.
- Action: Either remove `knowledge-base/technical-debt.md` from Relevant Files until it is actually needed, or keep it but add a clear note in the plan body that it is conditional and should be touched only when AC10 requires recording unresolved friction.

### F3 [LOW] RECOMMENDED (AC7, E4)

- File: `implementation-plans/REQ-014-eval-implement-and-revise-code.md`
- Problem: The `run.check.ts` strategy is slightly underspecified (`restore()` optional root vs running with cwd, “implementer picks smaller change”), which can lead to implementation drift.
- Action: Pin one exact approach in the plan (e.g., export `restore()` with an explicit root/cwd parameter, or keep it internal and test through a dedicated wrapper) so `run.check.ts` has deterministic, non-ambiguous test targets.

## Assumptions

- The intent is to satisfy REQ-014 exactly, not preserve legacy `harness:eval` preflight behavior when it conflicts with E1 wording.
- No additional hidden constraints exist beyond the provided CLAUDE.md, requirement, and source files.

## Validation Checklist

- yarn harness:check-plan implementation-plans/REQ-014-eval-implement-and-revise-code.md
- Verify `harness/evals/run.ts` control flow matches E1 traceability: tree-not-clean path fails at `prepare` (or traceability updated to match actual behavior)
- yarn tsc --noEmit
- yarn harness:check-arch
- yarn harness:test
- yarn harness:eval --list
- yarn harness:eval implement-plan revise-code
