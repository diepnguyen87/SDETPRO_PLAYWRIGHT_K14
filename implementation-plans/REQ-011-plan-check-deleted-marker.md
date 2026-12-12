# Implementation Plan: Relevant Files Support a "(deleted)" Marker

Status: Changes Requested
Requirement: knowledge-base/requirements/REQ-011-plan-check-deleted-marker.md

## Objective

Let a plan list a file it removes as `- path (deleted)` in `## Relevant Files`. `harness/checks/plan-check.ts` parses the marker and checks it by status (the file must exist before `Implemented`, must be gone from `Implemented` on, and must not be a folder); `harness/checks/scope-check.ts` keeps counting the exact path as in scope. A new regression script `harness/checks/plan-check.check.ts`, run by `yarn harness:test`, covers both, and the plan format docs plus TD-001 are updated.

## Acceptance Criteria Traceability

| ID | Covered by (spec › flow step) | Assertion |
|---|---|---|
| AC1 | harness/checks/plan-check.check.ts › "deleted entry, Draft, file exists" and "deleted entry with backticks, Draft, file exists" | `checkPlan()` returns no issue (in particular no `Relevant file does not exist`) |
| AC2 | harness/checks/plan-check.check.ts › "deleted entry, Draft, file missing" and "deleted entry, Approved, file missing" | an issue matches `/File marked "\(deleted\)" does not exist: /` and none matches `/Relevant file does not exist/` |
| AC3 | harness/checks/plan-check.check.ts › "deleted entry, Implemented, file still exists" and "deleted entry, Accepted, file still exists"; "deleted entry, Implemented, file gone" passes | an issue matches `/File marked "\(deleted\)" still exists: /`; the gone case returns no issue |
| AC4 | harness/checks/plan-check.check.ts › "deleted folder entry" | an issue matches `/Only a file can be marked "\(deleted\)": /` |
| AC5 | harness/checks/plan-check.check.ts › "scope: listed deleted file" and "scope: unlisted deleted file" (`outOfScope(planPath, changed)` with an explicit `changed` list) | listed path is not in the result; unlisted path is in the result; a path under a listed `folder/` is not in the result |
| AC6 | harness/checks/plan-check.check.ts › "no parsable entry" | the issue equals `Relevant Files must list paths as "- path", "- path (new)" or "- path (deleted)"` |
| AC7 | harness/checks/plan-check.check.ts run by `yarn harness:test` (cases above plus "plain entry exists", "plain entry missing", "new entry, Draft, missing", "new entry, Draft, exists", "new entry, Implemented, exists") | plain/new cases keep today's results (no issue / `Relevant file does not exist` / `File marked "(new)" already exists`); `yarn harness:test` exits 0 |
| AC8 | Not automated: documentation change; checked by reading the diff of `_TEMPLATE.md`, `write-plan/SKILL.md`, `CLAUDE.md` and `technical-debt.md` in code review | — |
| E1 | harness/checks/plan-check.check.ts › "both markers" (`- x (new) (deleted)`) and "unknown marker" (`- x (removed)`) | the line is not an entry: with it as the only line, the issue is the AC6 format message; with a valid plain entry next to it, no issue |
| E2 | harness/checks/plan-check.check.ts › "existing plans" (every `implementation-plans/*.md`) plus Verification step 4 (before/after `--json` diff) | no existing plan gets an issue mentioning `(deleted)`; the per-plan `--json` output is identical before and after |

## Scenarios

The check script follows `harness/checks/failure-report-check.check.ts`: a `run(name, …, expected)` helper prints `PASS`/`FAIL`, counts failures, cleans up in `finally`, exits 1 on any failure.

Setup (once): `fs.mkdtempSync(path.join(os.tmpdir(), "plan-check-"))` creates a temp folder with
- `knowledge-base/requirements/REQ-999-plan-check-fixture.md`: a minimal valid requirement (all sections of the requirement template, `AC1`, `E1`);
- `existing.ts` (a file), `folder/` (a folder).

Each plan case writes `<tmp>/REQ-999-plan-check-fixture.md` from one base plan (all required sections filled, Traceability rows `AC1` / `E1` with `Not automated: fixture`, Review Resolution `- None`, Open Questions `- None`, Implementation Notes with `Tests: fixture`, a valid ```` ```text ```` Commit Message) where only `Status:` and the Relevant Files lines vary. `Requirement:` and relevant paths are **absolute temp paths** (`path.resolve(PROJECT_ROOT, absolute)` returns the absolute path, so nothing is written in the repository). The plan basename has no `implementation-review/*.json`, so review-resolution rules do not apply.

| Case | Status | Relevant Files | Expected |
|---|---|---|---|
| plain entry exists | Draft | `- <tmp>/existing.ts` | no issue |
| plain entry missing | Draft | `- <tmp>/missing.ts` | `Relevant file does not exist` |
| new entry, Draft, missing | Draft | `- <tmp>/missing.ts (new)` | no issue |
| new entry, Draft, exists | Draft | `- <tmp>/existing.ts (new)` | `File marked "(new)" already exists` |
| new entry, Implemented, exists | Implemented | `- <tmp>/existing.ts (new)` | no issue |
| deleted entry, Draft, file exists | Draft | `- <tmp>/existing.ts (deleted)` | no issue |
| deleted entry with backticks, Draft, file exists | Draft | ``- `<tmp>/existing.ts` (deleted)`` | no issue |
| deleted entry, Draft, file missing | Draft | `- <tmp>/missing.ts (deleted)` | `File marked "(deleted)" does not exist`, no `Relevant file does not exist` |
| deleted entry, Approved, file missing | Approved | same | same |
| deleted entry, Implemented, file still exists | Implemented | `- <tmp>/existing.ts (deleted)` | `File marked "(deleted)" still exists` |
| deleted entry, Accepted, file still exists | Accepted | same | same |
| deleted entry, Implemented, file gone | Implemented | `- <tmp>/missing.ts (deleted)` | no issue |
| deleted folder entry | Draft | `- <tmp>/folder/ (deleted)` | `Only a file can be marked "(deleted)"` |
| no parsable entry | Draft | `- just words here` | the AC6 format message |
| both markers | Draft | `- <tmp>/existing.ts (new) (deleted)` only | the AC6 format message |
| unknown marker | Draft | `- <tmp>/existing.ts` and `- <tmp>/missing.ts (removed)` | no issue |
| scope: listed deleted file | — | scope plan: `- models/ai/Gone.ts (deleted)`, `- models/other/` | `outOfScope(plan, ["models/ai/Gone.ts", "models/other/x.ts"])` is `[]` |
| scope: unlisted deleted file | — | same scope plan | `outOfScope(plan, ["models/ai/Other.ts"])` is `["models/ai/Other.ts"]` |
| existing plans | as in each file | every `implementation-plans/*.md` (except `_` files) | no issue message contains `(deleted)` |

The scope plan is a separate temp file (only `## Relevant Files` matters to `outOfScope`; `changed` is passed explicitly, so no git call). `finally` removes the temp folder.

## Reuse

- `checkPlan()`, `STATUSES` in `harness/checks/plan-check.ts` — status index comparison as the `(new)` rule.
- `outOfScope(planPath, changed)` / `plannedPaths()` in `harness/checks/scope-check.ts` — unchanged; their parser `^\s*[-*]\s+`?([^`\s]+)`?` already returns the path before ` (deleted)`.
- `PROJECT_ROOT`, `readMarkdown()` in `harness/checks/markdown.ts`.
- Script structure of `harness/checks/failure-report-check.check.ts`.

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

None (the check script builds its data in the OS temp folder).

### Config

- `harness/checks/plan-check.ts`
  - `RelevantFile` becomes `{ path: string; marker: "new" | "deleted" | null }` (or `isNew` + `isDeleted`; one marker per entry).
  - `parseRelevantFiles()`: regex `^\s*-\s+`?([^`\s]+)`?\s*(?:\((new|deleted)\))?\s*$` — one optional marker; two markers or an unknown one still do not match (E1).
  - Format message: `Relevant Files must list paths as "- path", "- path (new)" or "- path (deleted)"` (AC6).
  - Loop: a `(deleted)` entry skips the `Relevant file does not exist …` check and the `NEW_FILE_RULES` check, and adds:
    - path ends with `/` → `Only a file can be marked "(deleted)": <path>` (AC4), no further check;
    - status index `< IMPLEMENTED_FROM` and not exists → `File marked "(deleted)" does not exist: <path>` (AC2);
    - status index `>= IMPLEMENTED_FROM` and exists → `File marked "(deleted)" still exists: <path>` (AC3).
  - The `(new)` checks stay unchanged.
- `harness/checks/scope-check.ts`: no logic change; add a one-line comment on the parser that a trailing `(new)` / `(deleted)` marker is ignored, so an exact `(deleted)` path is covered (AC5 is proven by the check script).
- `harness/checks/plan-check.check.ts` (new): the Scenarios above.
- `package.json`: append `&& tsx harness/checks/plan-check.check.ts` to `harness:test` (script only, no dependency change).
- `implementation-plans/_TEMPLATE.md`: add `- <removed/file/path.ts> (deleted)` to the Relevant Files example.
- `.claude/skills/write-plan/SKILL.md`: Relevant Files bullet → "new files marked `(new)`, files the plan removes marked `(deleted)` (a single file, never a folder)".
- `CLAUDE.md`: Plan contract → `## Relevant Files` (new files marked `(new)`, removed files `(deleted)`).
- `knowledge-base/technical-debt.md`: move TD-001 under `## Resolved` with `- **Resolved by:** REQ-011 (...)`, like TD-007.

## Out of Scope

- `ai/review/review.ts` `extractRelevantFiles()` (regex accepts only `(new)`): a `(deleted)` line is skipped there, so the reviewer does not see the deleted file's current content. Not in the requirement's scope (see Q1).
- `yarn agent:accept` staging deletions (TD-002), REQ-009's `models/ai/` entry, read-only vs changed split (TD-003), other plan-check rules, `(deleted)` on folders beyond the AC4 message.

## Risks

- Regex change could alter matching of existing lines: guarded by "existing plans" in the script and the before/after `--json` diff (E2).
- `PROJECT_ROOT` is `process.cwd()`; the script relies on `path.resolve(PROJECT_ROOT, <absolute>)` returning the absolute temp path, so it writes nothing in the repository.
- `plan-check.check.ts` depends on the requirement contract: if `requirement-check` rules change, the fixture requirement must be updated (the script will fail loudly on the "plain entry exists" case).

## Open Questions

- Q1: Should `ai/review/review.ts` also parse `- path (deleted)` (e.g. send it labelled "[TO BE DELETED]" in plan mode, or as deleted in code mode)? It is not in the requirement's In Scope list, so this plan leaves it unchanged; a `(deleted)` line is silently not sent to the reviewer.
  → A: Yes — option (a): `ai/review/review.ts` parses `(deleted)` and sends the file in plan mode (requirement updated: In Scope + AC9, AC7); see H1.

## Human Review Notes

- H1: Q1 → (a). The requirement now has AC9 (and AC7 covers it): `ai/review/review.ts` `extractRelevantFiles()` accepts `- path (deleted)`; plan mode sends the file's current content under a label saying the plan deletes it (placeholder when it no longer exists); code mode does not resend a deleted file that is in the diff and notes the marker for one that still exists; `(new)` / plain entries unchanged. Add `ai/review/review.ts` to Changes by Layer and Relevant Files, extend traceability (AC9) and the regression check, and update Verification. The review CLI is not part of self-healing (CLAUDE.md › AI Review) and is not guarded by the hook.

## Verification

1. Before implementing, record the baseline: `mkdir -p harness-results/req-011 && for f in implementation-plans/*.md; do yarn -s harness:check-plan "$f" --json > "harness-results/req-011/$(basename "$f").before.json"; done`.
2. `yarn tsc --noEmit` — zero errors.
3. `yarn harness:test` — all fixture, summary-reporter, failure-report and new plan-check checks print `PASS`, exit 0.
4. Repeat step 1 with `.after.json` and `diff` each pair — no difference (E2).
5. `yarn harness:check-plan implementation-plans/REQ-011-plan-check-deleted-marker.md` and `yarn harness:check-scope implementation-plans/REQ-011-plan-check-deleted-marker.md` pass.
6. `yarn harness:check-arch` and `yarn playwright test --list --config=playwright.config.web.js` still pass (no spec touched). No Playwright spec run is needed; no browser project applies.

## Review Resolution

Review: `implementation-review/REQ-011-plan-check-deleted-marker.plan.json` — verdict `APPROVE`, no findings.

- None (no `F<n>` findings to answer; the reviewer's validation checklist matches Verification steps 1–5).

## Implementation Notes

## Human Code Review Notes

## Code Review Resolution

## Commit Message

## Relevant Files

- knowledge-base/requirements/REQ-011-plan-check-deleted-marker.md
- harness/checks/plan-check.ts
- harness/checks/scope-check.ts
- harness/checks/plan-check.check.ts (new)
- harness/checks/markdown.ts
- harness/checks/requirement-check.ts
- harness/checks/failure-report-check.check.ts
- harness/checks/run-fixtures.ts
- package.json
- implementation-plans/_TEMPLATE.md
- .claude/skills/write-plan/SKILL.md
- CLAUDE.md
- knowledge-base/technical-debt.md
- ai/review/review.ts
