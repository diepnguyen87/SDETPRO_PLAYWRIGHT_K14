# REQ-011: Relevant Files Support a "(deleted)" Marker

## Metadata
- ID: REQ-011
- Area: harness
- Source: manual
- Author: Claude

## Goal
A plan's `## Relevant Files` accepts `- path` (the file must exist) and `- path (new)` (the plan creates it). There is no way to say the plan deletes a file. `harness/checks/plan-check.ts` reports `Relevant file does not exist (mark it "(new)" if the plan creates it)` once the file is gone, so the plan fails `yarn harness:check-plan` (and with it `yarn agent:accept`), while `yarn harness:check-scope` still needs the deletion covered by an entry. A line `- path (deleted)` is not rejected either: the parser in `plan-check.ts` skips it silently, so nothing checks it. REQ-009 deleted `models/ai/FailureContext.ts` and had to list the whole folder `models/ai/` instead (deviation D4), which widens the scope. The plan format must support `- path (deleted)` with its own checks (technical debt TD-001).

## Scope
### In Scope
- `harness/checks/plan-check.ts`: parse `- path (deleted)` in `## Relevant Files` and check it by status (see AC2–AC4); a deleted entry is not reported as a missing relevant file.
- `harness/checks/scope-check.ts`: a `(deleted)` entry covers the deletion of that exact path (the current parser already reads the path before the marker; keep that behaviour and cover it with a check).
- `ai/review/review.ts` (`extractRelevantFiles()`): parse `- path (deleted)`; in plan mode send the file's current content labelled as a file the plan deletes, so the reviewer can check what still uses it; in code mode the deletion is already part of the diff.
- A regression check script for `plan-check` (and the scope coverage) run by `yarn harness:test`, as the existing `*.check.ts` scripts are.
- The plan format docs: `implementation-plans/_TEMPLATE.md`, `.claude/skills/write-plan/SKILL.md`, and the Plan contract line in `CLAUDE.md`.
- `knowledge-base/technical-debt.md`: TD-001 moved to *Resolved* ("Resolved by REQ-011").

### Out of Scope
- `yarn agent:accept` staging of deletions (`git add -A`, TD-002).
- Rewriting the Relevant Files of already accepted plans (e.g. REQ-009's `models/ai/` entry stays).
- Splitting Relevant Files into changed / read-only files (TD-003).
- Any other plan-check rule (traceability, review resolution, commit message, `(new)` rules).
- Folder entries (`folder/`) with `(deleted)`: only a single file path can carry the marker.

## Preconditions
- `yarn harness:test` passes before the change.
- A clean working tree.

## Actors
- `/write-plan` and `/revise-plan` (write plans), `/implement-plan` (implements them).
- `yarn harness:check-plan`, `yarn harness:check-scope`, `yarn agent:accept` (validate them).
- A human reviewing plans.

## User Flow
1. `/write-plan` lists a file the plan removes as `- path (deleted)` in `## Relevant Files`.
2. Before implementation the file still exists, and `yarn harness:check-plan` passes.
3. `/implement-plan` deletes the file; `yarn harness:check-scope` counts the deletion as in scope.
4. From `Status: Implemented` on, `yarn harness:check-plan` passes only if the file is gone, so `yarn agent:accept` can commit without a folder workaround.

## Acceptance Criteria
- [ ] AC1: `plan-check` parses `- path (deleted)` (with or without backticks around the path, like `(new)`) as a relevant-file entry marked deleted; such an entry never produces `Relevant file does not exist …`.
- [ ] AC2: For a plan whose status is before `Implemented` (e.g. `Draft`, `Approved`), a `(deleted)` entry whose file does not exist is reported: `File marked "(deleted)" does not exist: <path>`.
- [ ] AC3: For a plan whose status is `Implemented` or later, a `(deleted)` entry whose file still exists is reported: `File marked "(deleted)" still exists: <path>`.
- [ ] AC4: A `(deleted)` entry whose path ends with `/` is reported: `Only a file can be marked "(deleted)": <path>`.
- [ ] AC5: `scope-check` treats a deleted file listed as `- path (deleted)` as in scope, and a deleted file that is not listed (nor covered by a folder entry) as out of scope.
- [ ] AC6: The Relevant Files format message lists all three forms (`- path`, `- path (new)`, `- path (deleted)`).
- [ ] AC7: A regression check script covers AC1–AC5 and the `review.ts` parsing of AC9 (and that `- path` / `- path (new)` keep their current results) and is run by `yarn harness:test`.
- [ ] AC9: `ai/review/review.ts` accepts `- path (deleted)` in `## Relevant Files`. In plan mode the file is sent with its current content under a label that says the plan deletes it (e.g. `FILE TO BE DELETED`), or a clear placeholder when it no longer exists. In code mode a deleted file that is in the diff is not sent again; one that still exists is sent as today with a note that the plan marks it deleted. `(new)` and plain entries are sent as today.
- [ ] AC8: `implementation-plans/_TEMPLATE.md`, `.claude/skills/write-plan/SKILL.md` and `CLAUDE.md` (Plan contract) describe the `(deleted)` marker; TD-001 is moved to *Resolved* in `knowledge-base/technical-debt.md`.

## Expected Results
- A plan that deletes a file lists that file, not its folder, and passes `check-plan` before and after implementation.
- A wrong marker (file already gone before implementation, or still present after it) is reported with a clear message.
- Existing plans keep passing `yarn harness:check-plan` unchanged.

## Error Cases
- E1: When a line has both markers or an unknown marker (e.g. `- path (removed)`), it is not a relevant-file entry, as today for unknown suffixes; no new error is introduced for it.
- E2: When every existing plan in `implementation-plans/` is checked after the change, none gets a new issue (regression across the repository's plans).

## Test Data
- None (the regression check script builds temporary plan files and folders under the session scratchpad or the OS temp folder, never in `implementation-plans/`).

## Notes
- TD-001 in `knowledge-base/technical-debt.md` describes the problem and the REQ-009 evidence (D4).
- The status order comes from `STATUSES` in `plan-check.ts`; "before `Implemented`" and "`Implemented` or later" use the same index comparison as the existing `(new)` rule.
- `harness/` and `.claude/skills/` changes are allowed here because the plan lists them in Relevant Files; `.claude/hooks/guard.mjs` does not guard them.
