# Plan Review: implementation-plans/REQ-013-plan-files-read-section.md

- Verdict: **APPROVE_WITH_CHANGES**
- Model: gpt-5.3-codex
- Findings: REQUIRED_FIX 1, RECOMMENDED 0, VERIFICATION 0

## Summary

The plan is strong overall: it covers all AC/E IDs, aligns with the current harness/review architecture, and correctly keeps `scope-check` behavior anchored to `## Relevant Files` only. The proposed updates to `ai/review/review.ts`, the plan template, skills, and debt tracking are consistent with REQ-013 intent. However, one requirement detail is not yet enforced in the planned `plan-check` validation: folder entries in `## Files Read` must end with `/` per AC1.

## Findings

### F1 [HIGH] REQUIRED_FIX (AC1)

- File: `implementation-plans/REQ-013-plan-files-read-section.md`
- Problem: The planned `harness/checks/plan-check.ts` validation for `## Files Read` checks existence and overlap, but does not enforce the AC1 constraint that folder entries must be written with a trailing `/` ("folders (ending in /)"). As written, an existing folder path without `/` would be accepted, which does not fully satisfy AC1.
- Action: Update the plan so `checkPlan()` explicitly rejects `## Files Read` entries that resolve to directories but do not end with `/`, with a clear error message naming the path. Add regression cases in `harness/checks/plan-check.check.ts` for: (a) directory path without trailing slash -> fails, and (b) directory path with trailing slash -> passes.

## Assumptions

- AC1 wording ("folders (ending in /)") is intended as a strict validation rule, not just documentation guidance.
- No additional parser changes are required in `scope-check.ts` because it already reads only the `Relevant Files` markdown section via `readMarkdown().sections`.
- Plans without `## Files Read` must remain fully backward-compatible, as already stated in REQ-013 and reflected in this plan.

## Validation Checklist

- yarn tsc --noEmit
- yarn harness:test
- yarn harness:check-plan implementation-plans/REQ-013-plan-files-read-section.md
- Create a temporary plan fixture with `## Files Read` containing an existing directory path without `/` and verify `yarn harness:check-plan <fixture>` fails with the new directory-format message.
- Create a temporary plan fixture with the same directory path ending in `/` and verify `yarn harness:check-plan <fixture>` passes (assuming all other sections valid).
- yarn ai:review implementation-plans/REQ-013-plan-files-read-section.md --dry-run
