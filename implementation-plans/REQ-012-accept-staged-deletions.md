# Implementation Plan: agent:accept Commits Deletions That Are Already Staged

Status: Accepted
Requirement: knowledge-base/requirements/REQ-012-accept-staged-deletions.md

## Objective

The "commit on main" stage of `harness/agent/accept.ts` stops passing already-staged deletions (`git rm`) to `git add`, which is what makes it fail today; those deletions are already in the index, so the commit still contains them. The staging logic moves into a small exported helper `stageChanges(changed, root)` so a new regression script `harness/agent/accept.check.ts`, run by `yarn harness:test`, can exercise it against a throwaway git repository. TD-002 is moved to *Resolved*.

## Acceptance Criteria Traceability

| ID | Covered by (spec › flow step) | Assertion |
|---|---|---|
| AC1 | harness/agent/accept.check.ts › "mixed change set" (`a.txt` removed with `git rm`) | `stageChanges()` resolves; `git show --name-status --format= HEAD` in the temp repo contains `D\ta.txt` |
| AC2 | harness/agent/accept.check.ts › "mixed change set" (`b.txt` removed with plain `rm`) | the same commit contains `D\tb.txt` |
| AC3 | harness/agent/accept.check.ts › "mixed change set" (`c.txt` modified and staged, `d.txt` modified unstaged, `new.txt` untracked) plus "only staged deletions" | one new commit (`git rev-list --count HEAD` grows by 1) whose name-status equals exactly `D a.txt`, `D b.txt`, `M c.txt`, `M d.txt`, `A new.txt`; "only staged deletions": with every changed file a staged deletion, `stageChanges()` resolves without calling `git add` and the commit contains the deletion |
| AC4 | harness/agent/accept.check.ts › "mixed change set" (`out.txt` modified, `outnew.txt` untracked, both not in `changed`) | `git status --porcelain` after the commit still shows ` M out.txt` and `?? outnew.txt`; neither is in the commit. The scope check and other-plans review filter in `accept.ts` are not changed (code review) |
| AC5 | harness/agent/accept.check.ts, appended to `harness:test` in `package.json` | the script creates its repo with `fs.mkdtempSync(path.join(os.tmpdir(), "accept-check-"))`, prints `PASS` / `FAIL` per case, removes the folder in `finally`, exits 1 on any failure; `git status --porcelain` of the project is identical before and after `yarn harness:test` (Verification step 4) |
| AC6 | Not automated: documentation change in `knowledge-base/technical-debt.md`; checked by reading the diff in code review | — |
| E1 | Not automated: the `if (changed.length === 0) throw new StageFailure("Nothing to commit")` line in the stage is kept as is, before `stageChanges()`; checked in code review | — |
| E2 | harness/agent/accept.check.ts › "git add error" (`changed` contains `missing.txt`, never tracked and not on disk) | `stageChanges()` rejects with a `StageFailure` whose message matches `/^git .*add -- .*missing\.txt failed: .*pathspec/`; `git commit` errors keep going through the unchanged `git()` helper |

## Scenarios

The check script follows `harness/checks/plan-check.check.ts`: a `record(name, ok, detail)` helper prints `PASS`/`FAIL` and counts failures, `finally` removes the temp folder, the script exits 1 on any failure and prints `accept.check — all cases passed` otherwise.

Every git call in the script goes through a local `git(root, args)` helper (`execFileSync("git", ["-C", root, ...args], { encoding: "utf8" })`) and commits with `-c user.name=accept-check -c user.email=accept-check@example.invalid -c commit.gpgsign=false`, so no global git identity or signing setting is needed. The project repository is never the `root` of any call.

Each case builds a fresh repo in its own subfolder of the temp folder: `git init -q`, write the files, `git add -A`, commit `base`.

| Case | Setup after the base commit | `changed` passed to `stageChanges(changed, repo)` | Expected |
|---|---|---|---|
| mixed change set | base: `a.txt`, `b.txt`, `c.txt`, `d.txt`, `out.txt`. Then `git rm -q a.txt`; `fs.rmSync(b.txt)`; modify `c.txt` + `git add c.txt`; modify `d.txt`; modify `out.txt`; create `new.txt`, `outnew.txt` | `["a.txt", "b.txt", "c.txt", "d.txt", "new.txt"]` | resolves; after `git commit -m accept-check`: commit count +1, name-status = `A new.txt`, `D a.txt`, `D b.txt`, `M c.txt`, `M d.txt` (sorted, nothing else); `git status --porcelain` = ` M out.txt`, `?? outnew.txt` |
| only staged deletions | base: `a.txt`, `keep.txt`. Then `git rm -q a.txt` | `["a.txt"]` | resolves; commit name-status = `D a.txt` |
| git add error | base: `a.txt` | `["missing.txt"]` | rejects with `StageFailure`, message matches the E2 pattern |

## Reuse

- `git(args)` and `StageFailure` in `harness/agent/accept.ts` / `harness/agent/runner.ts` — the helper keeps raising `StageFailure("git … failed: <stderr>")`, so E2 is unchanged.
- `runCommand(command, args, env)` in `harness/agent/runner.ts` — unchanged (always `cwd: PROJECT_ROOT`); the helper reaches another repo with `git -C <root>`, so `runner.ts` needs no change.
- `PROJECT_ROOT`, `isMainModule(import.meta.url)` in `harness/checks/markdown.ts` — the same entry-point guard as `scope-check.ts`, `clean.ts`, `execute.ts`.
- `yarn harness:check-scope <plan> --json` (`changed` = `git diff --name-only HEAD` + untracked, `harness/checks/scope-check.ts`) — unchanged; it already lists staged deletions.
- Script structure of `harness/checks/plan-check.check.ts`.

## Changes by Layer

### Spec

None (no Playwright spec; the regression is a `tsx` check script, see Config).

### TestFlow

None.

### Page Object

None.

### Component

None.

### Test Data

None (the check script builds its repo in the OS temp folder).

### Config

- `harness/agent/accept.ts`
  - `git(args, root = PROJECT_ROOT)`: runs `runCommand("git", ["-C", root, ...args])`; the error message keeps the form `git <args> failed: <stderr>` (it now includes `-C <root>`). Existing callers pass no `root`.
  - New exported `stageChanges(changed: string[], root: string = PROJECT_ROOT): Promise<void>`, with a one-line comment:
    1. `staged = git(["diff", "--cached", "--name-only", "--diff-filter=D", "--", ...changed], root)` → set of already-staged deletions (paths relative to the repo root, the same form as `changed`).
    2. `toAdd = changed.filter(file => !staged.has(file))`.
    3. `if (toAdd.length > 0) await git(["add", "--", ...toAdd], root)` — no `-A`, no extra paths, so AC4 holds.
  - Stage "commit on main": `await git(["add", "--", ...changed])` → `await stageChanges(changed)`. The scope check, the other-plans review filter, `Nothing to commit` (E1), `git commit`, `rev-parse` and the detail line stay unchanged.
  - The CLI block at the bottom (`const target = …` / usage / `void accept(…)`) runs only under `if (isMainModule(import.meta.url))`, so the check script can import `stageChanges` without starting an accept. `yarn agent:accept <plan>` behaves as before.
- `harness/agent/accept.check.ts` (new): the Scenarios above; imports `stageChanges` from `./accept.js` and `StageFailure` from `./runner.js`.
- `package.json`: append `&& tsx harness/agent/accept.check.ts` to `harness:test` (script only, no dependency change).
- `knowledge-base/technical-debt.md`: move TD-002 from *Open* to *Resolved* (after TD-001, keeping id order); add `**Resolved by:** REQ-012 (already-staged deletions are left out of \`git add\`; they are in the index, so the commit contains them).`; the *Proposed fix* keeps the struck-through `git add -A` and states it does not work (probe 2026-12-12), and drops the optional "tell `/implement-plan` to use `rm`" (out of scope, no longer needed).

## Out of Scope

- The other stages of `agent:accept` (check-plan, status, branch, gates, re-run of the cited specs) and the commit message.
- `harness/checks/scope-check.ts`, `harness/agent/runner.ts`.
- `/implement-plan` instructions about `git rm` vs `rm`.
- Pushing; TD-009.
- Changes already staged in the index outside the plan's scope (see Risks).

## Risks

- **Pre-staged out-of-scope changes:** `git commit` commits the whole index. A file staged before `agent:accept` that the stage filters out (another plan's `implementation-review/` file) would still be committed. This is today's behaviour and not changed here; any other staged change is in `git diff --name-only HEAD`, so `check-scope` already fails on it.
- **Renames:** a `git mv` shows in `git diff --name-only HEAD` as the old path (deleted) and the new path. The old path is a staged deletion and is now skipped; the new path is added. Before this change the old path made `git add` fail, so this only improves it. Not covered by the check (not in the requirement).
- **Path form:** `git diff --cached --name-only` prints paths relative to the repo root, as `scope-check` does; both are run from the repo root (`-C <root>`), so the set lookup matches. A path with special characters would be quoted by git in both outputs the same way (today's behaviour).
- **Temp repo on macOS:** `os.tmpdir()` is under `/var/folders` (a symlink to `/private/var`); `git -C` resolves it, and the check only compares repo-relative paths.

## Open Questions

- None

## Human Review Notes

## Verification

1. `yarn tsc --noEmit` — zero errors.
2. `git status --porcelain > /tmp/req-012-status.before`.
3. `yarn harness:test` — all fixture, summary-reporter, failure-report, plan-check and the new accept checks print `PASS`, exit 0.
4. `git status --porcelain | diff /tmp/req-012-status.before -` — no difference (AC5: the check never touches the project repository).
5. `yarn harness:check-plan implementation-plans/REQ-012-accept-staged-deletions.md` and `yarn harness:check-scope implementation-plans/REQ-012-accept-staged-deletions.md` pass.
6. `yarn harness:check-arch` and `yarn playwright test --list --config=playwright.config.web.js` pass (no spec touched).
7. `yarn agent:accept` without arguments prints the usage line and exits 2 (entry-point guard works; it does not commit).
8. No Playwright spec is affected. Because `yarn ai:review --mode code` and `yarn agent:accept` need a cited test result (TD-009), run the Day25 specs once as a regression: `yarn harness:run-tests tests/web/Day25/TestCheapComponent.spec.ts tests/web/Day25/TestStandardComponent.spec.ts` (Desktop Chromium, healing off) and cite the result file in Implementation Notes.

## Review Resolution

Review: `implementation-review/REQ-012-accept-staged-deletions.plan.json` — verdict `APPROVE`, no findings. Its assumptions (PASS/FAIL style with exit 1 on failure; `stageChanges` exported from `accept.ts` and imported by the check) and validation checklist already match the Scenarios, Changes by Layer and Verification sections; nothing in the plan body changed.

## Implementation Notes

Changed: `harness/agent/accept.ts` (`git(args, root)` runs `git -C <root>`; new exported `stageChanges(changed, root)`; the commit stage calls it; the CLI block runs only under `isMainModule(import.meta.url)`), `harness/agent/accept.check.ts` (new), `package.json` (`harness:test` runs the new check), `knowledge-base/technical-debt.md` (TD-002 moved to *Resolved*, proposed fix corrected).

Deviations:
- D1: The check script wraps its cases in `async function main()` + `void main()`: the project `tsconfig` does not allow top-level `await` (TS1378), which the first version used.
- D2: Step 2/4 save the `git status --porcelain` snapshots in the session scratchpad instead of `/tmp/` (session rule); the comparison is the same.
- D3: The failure message of `git()` now starts `git -C <root> …` (the plan foresaw this); the E2 pattern `^git .*add -- .*missing\.txt failed: .*pathspec` matches it.

Gates (after the final change):
- `yarn tsc --noEmit` — 0 errors.
- `yarn harness:check-arch` — PASSED; `yarn playwright test --list --config=playwright.config.web.js` — 70 tests in 14 files.
- `yarn harness:check-scope implementation-plans/REQ-012-accept-staged-deletions.md` — PASSED (4 changed files).
- `yarn harness:check-plan implementation-plans/REQ-012-accept-staged-deletions.md` — PASSED.

Tests:
- Step 3 `yarn harness:test` — exit 0: arch fixtures, summary reporter, failure report, `plan-check.check` and `accept.check` all passed; `accept.check`: PASS "mixed change set: one commit with every in-scope change" (`A new.txt`, `D a.txt` (git rm), `D b.txt` (rm), `M c.txt` (staged), `M d.txt`), PASS "mixed change set: out-of-scope changes not committed" (` M out.txt`, `?? outnew.txt` left), PASS "only staged deletions" (`D a.txt`, no `git add`), PASS "git add error" (`StageFailure`, `pathspec`).
- Step 4 `git status --porcelain` of the project identical before and after `yarn harness:test` (AC5).
- Step 7 `yarn agent:accept` without arguments — prints `Usage: yarn agent:accept implementation-plans/<plan>.md`, exit 2, no commit (HEAD still `26142b3`).
- Step 8 `yarn harness:run-tests tests/web/Day25/TestCheapComponent.spec.ts tests/web/Day25/TestStandardComponent.spec.ts` — 4 passed, `harness-results/tests/2026-12-12T12-18-14-379Z.json`.

## Human Code Review Notes

## Code Review Resolution

OpenAI code review: `implementation-review/REQ-012-accept-staged-deletions.code.json`, verdict `APPROVE` (VERIFICATION 1).
- C1 Accepted (verification passed, no code change): re-ran `yarn harness:test` and kept its full output in `harness-results/req-012/harness-test.log` (gitignored, like the other run logs). Exit 0; the log has `PASS mixed change set: one commit with every in-scope change`, `PASS mixed change set: out-of-scope changes not committed`, `PASS only staged deletions`, `PASS git add error` and `accept.check — all cases passed`, after the arch-fixture, summary-reporter, failure-report and plan-check checks.

## Commit Message

```text
Implement REQ-012: agent:accept commits staged deletions

- accept.ts stageChanges(): leaves deletions already staged with
  git rm out of git add (they are in the index, and git add would
  reject their paths); the commit still contains them. Unstaged
  deletions, modifications and new files are added as before.
- git() runs with -C <root>; the CLI runs only as the entry point,
  so the new harness/agent/accept.check.ts can import stageChanges.
- accept.check (in harness:test) builds throwaway git repos: mixed
  change set in one commit, out-of-scope files untouched, only staged
  deletions, git add error.
- TD-002 resolved (git add -A does not fix it, as a probe showed).

OpenAI code review: APPROVE, C1 verified. harness:test and 4 Day25 passed.
```

## Relevant Files

- harness/agent/accept.ts
- harness/agent/accept.check.ts (new)
- harness/agent/runner.ts
- harness/checks/markdown.ts
- harness/checks/scope-check.ts
- harness/checks/plan-check.check.ts
- package.json
- knowledge-base/technical-debt.md
