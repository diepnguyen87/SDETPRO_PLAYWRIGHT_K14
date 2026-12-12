# REQ-012: agent:accept Commits Deletions That Are Already Staged

## Metadata
- ID: REQ-012
- Area: harness
- Source: manual
- Author: Claude

## Goal
`yarn agent:accept` commits a plan's change in its stage "commit on main": it takes the changed files from `yarn harness:check-scope <plan> --json` (`git diff --name-only HEAD` plus untracked files), filters out other plans' review files, runs `git add -- <changed files>` and commits. A file deleted with `git rm` is already removed from both the working tree and the index, so `git add -- <that file>` fails with `fatal: pathspec '<file>' did not match any files`, the stage fails and nothing is committed. This happened on the first `yarn agent:accept` of REQ-009 (`models/ai/FailureContext.ts`, 2026-12-10); it worked only after `git restore --staged <file>`. A probe on 2026-12-12 showed that `git add -A -- <file>` (the fix first noted in TD-002) fails the same way, while a deletion made with plain `rm` (unstaged) is staged fine by `git add -- <file>`. `agent:accept` must commit every in-scope change, including deletions that are already staged (technical debt TD-002).

## Scope
### In Scope
- The "commit on main" stage of `harness/agent/accept.ts`: stage the in-scope changed files so that a deletion already staged in the index does not make `git add` fail, and the commit contains it.
- Unstaged deletions, modifications, untracked new files and staged changes keep being committed as today.
- A regression check, run by `yarn harness:test`, that exercises the staging step against a throwaway git repository (no network, no change to the project repository).
- `knowledge-base/technical-debt.md`: TD-002's proposed fix corrected (`git add -A` does not work) and TD-002 moved to *Resolved* ("Resolved by REQ-012").

### Out of Scope
- The other stages of `agent:accept` (check-plan, status, branch, gates, re-run of the cited specs) and the commit message.
- `yarn harness:check-scope` (the changed-file list already contains staged deletions).
- Telling `/implement-plan` to delete with `rm` instead of `git rm` (no longer needed once both work).
- Pushing (`agent:accept` never pushes).
- TD-009 (a cited test result is still required).

## Preconditions
- A clean working tree before the change; `yarn harness:test` passes.
- `git` available (as for every harness runner).

## Actors
- `yarn agent:accept` (harness runner) on `main`.
- `/implement-plan` / a human who deleted files with `git rm` or `rm`.

## User Flow
1. A plan deletes a file (listed as `- path (deleted)`, REQ-011); the implementer removes it with `git rm` or `rm`.
2. The human sets `Status: Accepted` and runs `yarn agent:accept <plan>`.
3. The gates and the re-run pass; the "commit on main" stage stages every in-scope change without failing on the already-staged deletion.
4. One commit on `main` contains the modifications, the new files and both kinds of deletion.

## Acceptance Criteria
- [ ] AC1: When an in-scope file was deleted with `git rm` (staged deletion), the "commit on main" stage does not fail and the commit deletes that file.
- [ ] AC2: When an in-scope file was deleted with plain `rm` (unstaged deletion), the commit deletes that file (as today).
- [ ] AC3: Modified tracked files, staged or not, and untracked new files in scope are committed as today; a change set with a staged deletion, an unstaged deletion, a modification and a new file ends in one commit containing all four.
- [ ] AC4: Files outside the plan's scope are still neither staged nor committed by this stage (the existing other-plans review-file filter and the scope check stay as they are).
- [ ] AC5: A regression check run by `yarn harness:test` creates a throwaway git repository (OS temp folder), reproduces the four kinds of change of AC3, runs the same staging logic `agent:accept` uses, and asserts that it succeeds and that the resulting commit contains every change; it prints PASS / FAIL like the other `*.check.ts` scripts and never touches the project repository.
- [ ] AC6: `knowledge-base/technical-debt.md` corrects TD-002's proposed fix and moves TD-002 to *Resolved* with "Resolved by REQ-012".

## Expected Results
- A plan that deletes a file can be accepted whether the file was removed with `git rm` or `rm`.
- No manual `git restore --staged` workaround is needed.
- Accept behaves exactly as before for every change without a staged deletion.

## Error Cases
- E1: When the change set has nothing to commit after filtering, the stage still fails with `Nothing to commit` (unchanged).
- E2: When `git add` or `git commit` fails for another reason, the stage still fails with the git error message (unchanged).

## Test Data
- None (the regression check builds its own throwaway repository with small text files).

## Notes
- Probe (2026-12-12, throwaway repo): with `a.txt` removed by `git rm`, `b.txt` removed by `rm`, `c.txt` modified — `git add -- a.txt b.txt c.txt` and `git add -A -- a.txt b.txt c.txt` both fail with `fatal: pathspec 'a.txt' did not match any files`; `git add -- b.txt c.txt` succeeds and the following commit contains all three changes, because the staged deletion is already in the index. `git diff --cached --name-only --diff-filter=D` lists the staged deletions.
- `harness/agent/accept.ts` runs its CLI at module level; the plan decides how the regression check reaches the staging logic (e.g. a small exported helper or a module guard), without changing how `yarn agent:accept` is called.
- `harness/` is not guarded by the PreToolUse hook; no self-healing file is involved.
