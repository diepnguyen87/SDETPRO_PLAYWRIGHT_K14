# Implementation Plan: Relevant Files Support a "(deleted)" Marker

Status: Accepted
Requirement: knowledge-base/requirements/REQ-011-plan-check-deleted-marker.md

## Objective

Let a plan list a file it removes as `- path (deleted)` in `## Relevant Files`. `harness/checks/plan-check.ts` parses the marker and checks it by status (the file must exist before `Implemented`, must be gone from `Implemented` on, and must not be a folder); `harness/checks/scope-check.ts` keeps counting the exact path as in scope; `ai/review/review.ts` parses the marker too and sends the file to the plan reviewer labelled `FILE TO BE DELETED` (code mode: not resent when it is in the diff, flagged when it still exists). A new regression script `harness/checks/plan-check.check.ts`, run by `yarn harness:test`, covers all three, and the plan format docs plus TD-001 are updated.

## Acceptance Criteria Traceability

| ID | Covered by (spec › flow step) | Assertion |
|---|---|---|
| AC1 | harness/checks/plan-check.check.ts › "deleted entry, Draft, file exists" and "deleted entry with backticks, Draft, file exists" | `checkPlan()` returns no issue (in particular no `Relevant file does not exist`) |
| AC2 | harness/checks/plan-check.check.ts › "deleted entry, Draft, file missing" and "deleted entry, Approved, file missing" | an issue matches `/File marked "\(deleted\)" does not exist: /` and none matches `/Relevant file does not exist/` |
| AC3 | harness/checks/plan-check.check.ts › "deleted entry, Implemented, file still exists" and "deleted entry, Accepted, file still exists"; "deleted entry, Implemented, file gone" passes | an issue matches `/File marked "\(deleted\)" still exists: /`; the gone case returns no issue |
| AC4 | harness/checks/plan-check.check.ts › "deleted folder entry" | an issue matches `/Only a file can be marked "\(deleted\)": /` |
| AC5 | harness/checks/plan-check.check.ts › "scope: listed deleted file" and "scope: unlisted deleted file" (`outOfScope(planPath, changed)` with an explicit `changed` list) | listed path is not in the result; unlisted path is in the result; a path under a listed `folder/` is not in the result |
| AC6 | harness/checks/plan-check.check.ts › "no parsable entry" | the issue equals `Relevant Files must list paths as "- path", "- path (new)" or "- path (deleted)"` |
| AC7 | harness/checks/plan-check.check.ts run by `yarn harness:test` (cases above plus "plain entry exists", "plain entry missing", "new entry, Draft, missing", "new entry, Draft, exists", "new entry, Implemented, exists", and the `review:` cases of AC9) | plain/new cases keep today's results (no issue / `Relevant file does not exist` / `File marked "(new)" already exists`; review labels `SOURCE` / `NEW FILE` / `UNCHANGED SOURCE` unchanged); `yarn harness:test` exits 0 |
| AC8 | Not automated: documentation change; checked by reading the diff of `_TEMPLATE.md`, `write-plan/SKILL.md`, `CLAUDE.md` and `technical-debt.md` in code review | — |
| AC9 | harness/checks/plan-check.check.ts › "review: parse markers", "review: plan, deleted exists", "review: plan, deleted missing", "review: plan, new and plain", "review: code, deleted in diff", "review: code, deleted still exists", "review: code, new and plain"; Verification step 7 (`yarn ai:review … --dry-run`) | `extractRelevantFiles()` returns `marker: "deleted"`; plan mode label `FILE TO BE DELETED` with the content, or the placeholder when missing; code mode returns `null` for a deleted path in `changed`, and `UNCHANGED SOURCE` with the "still exists" note otherwise; new/plain results equal today's |
| E1 | harness/checks/plan-check.check.ts › "both markers" (`- x (new) (deleted)`), "unknown marker" (`- x (removed)`) and "review: parse markers" | the line is not an entry: with it as the only line, the issue is the AC6 format message; with a valid plain entry next to it, no issue; `extractRelevantFiles()` skips both lines |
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

The `review:` cases import the pure helpers exported from `ai/review/review.ts` (see Config) and pass strings directly — no file, git or OpenAI call. `extractRelevantFiles()` rejects absolute paths, so these cases use project-relative strings that need not exist (`a.ts`, `b.ts`, …).

| Case | Input | Expected |
|---|---|---|
| review: parse markers | `## Relevant Files` with `- a.ts`, ``- `b.ts` (new)``, `- c.ts (deleted)`, ``- `d.ts` (deleted)``, `- e.ts (new) (deleted)`, `- f.ts (removed)` | `[{a.ts, null}, {b.ts, "new"}, {c.ts, "deleted"}, {d.ts, "deleted"}]` (E1: `e.ts`, `f.ts` skipped) |
| review: plan, deleted exists | `planRelevantFile({c.ts, "deleted"}, "x")` | `{ label: "FILE TO BE DELETED", path: "c.ts", content: "x" }` |
| review: plan, deleted missing | `planRelevantFile({c.ts, "deleted"}, null)` | label `FILE TO BE DELETED`, content `[FILE TO BE DELETED — it no longer exists]` |
| review: plan, new and plain | `planRelevantFile({b.ts, "new"}, null)`, `planRelevantFile({a.ts, null}, "x")`, `planRelevantFile({a.ts, null}, null)` | today's `NEW FILE` placeholder; `SOURCE` / `x`; `SOURCE` / `[FILE COULD NOT BE READ OR DOES NOT EXIST]` |
| review: code, deleted in diff | `codeRelevantFile({c.ts, "deleted"}, null, ["c.ts"])` | `null` (the diff and `CHANGED FILE` already carry the deletion) |
| review: code, deleted still exists | `codeRelevantFile({c.ts, "deleted"}, "x", [])` | label `UNCHANGED SOURCE`, content starts with `[MARKED (deleted) IN THE PLAN BUT STILL EXISTS]` and ends with `x` |
| review: code, new and plain | `codeRelevantFile({b.ts, "new"}, null, [])`, `codeRelevantFile({a.ts, null}, "x", [])`, `codeRelevantFile({a.ts, null}, "x", ["a.ts"])` | `UNCHANGED SOURCE` / today's `[NOT CREATED — …]`; `UNCHANGED SOURCE` / `x`; `null` |

## Reuse

- `checkPlan()`, `STATUSES` in `harness/checks/plan-check.ts` — status index comparison as the `(new)` rule.
- `outOfScope(planPath, changed)` / `plannedPaths()` in `harness/checks/scope-check.ts` — unchanged; their parser `^\s*[-*]\s+`?([^`\s]+)`?` already returns the path before ` (deleted)`.
- `PROJECT_ROOT`, `readMarkdown()` in `harness/checks/markdown.ts`; the `isMainModule(import.meta.url)` guard pattern of the harness scripts (re-implemented as one line in `review.ts`, so `ai/review/` does not import from `harness/`).
- `extractRelevantFiles()`, `isSafeProjectRelativePath()`, the existing `NEW FILE` / `SOURCE` / `UNCHANGED SOURCE` labels and placeholders in `ai/review/review.ts`.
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
- `ai/review/review.ts` (standalone review CLI, not self-healing — CLAUDE.md › AI Review):
  - `RelevantFile` becomes `{ path: string; marker: "new" | "deleted" | null }`; `extractRelevantFiles()` uses the same regex as `plan-check.ts` (`(?:\((new|deleted)\))?`), so two or unknown markers are still skipped (E1). Comment updated to list `(deleted)`.
  - New exported pure helper `planRelevantFile(entry, content): ContextFile` holding the body of today's plan-mode loop: `"new"` → today's `NEW FILE` placeholder; `"deleted"` → label `FILE TO BE DELETED`, the content, or `[FILE TO BE DELETED — it no longer exists]` when `null`; plain → `SOURCE` as today. `collectContextFiles()` reads the file only when the marker is not `"new"` and calls the helper.
  - New exported pure helper `codeRelevantFile(entry, content, changed): ContextFile | null`: `null` when `changed` includes the path (today's skip, so a deleted file in the diff is not resent); a `"deleted"` entry with content → `UNCHANGED SOURCE`, content prefixed with `[MARKED (deleted) IN THE PLAN BUT STILL EXISTS]\n`; otherwise today's result (`isNew` → `marker === "new"`). The requirement/`CLAUDE.md`/plan skips stay in `collectCodeContext()`.
  - `export` added to `extractRelevantFiles`; `runReview()` runs only when the module is the entry point (`process.argv[1]` resolves to this file, as `isMainModule` does), so the check script can import it without starting a review. `yarn ai:review` behaviour is unchanged.
  - Reviewer instructions: plan mode adds `* FILE TO BE DELETED — files the plan removes; check that nothing listed still depends on them.`; code mode notes that an `UNCHANGED SOURCE` marked `(deleted)` but still present is a plan departure.
- `harness/checks/plan-check.check.ts` (new): the Scenarios above (plan-check, scope and `review:` cases).
- `package.json`: append `&& tsx harness/checks/plan-check.check.ts` to `harness:test` (script only, no dependency change).
- `implementation-plans/_TEMPLATE.md`: add `- <removed/file/path.ts> (deleted)` to the Relevant Files example.
- `.claude/skills/write-plan/SKILL.md`: Relevant Files bullet → "new files marked `(new)`, files the plan removes marked `(deleted)` (a single file, never a folder)".
- `CLAUDE.md`: Plan contract → `## Relevant Files` (new files marked `(new)`, removed files `(deleted)`).
- `knowledge-base/technical-debt.md`: move TD-001 under `## Resolved` with `- **Resolved by:** REQ-011 (...)`, like TD-007.

## Out of Scope

- Any other change to `ai/review/review.ts` (context size limits, diff handling, `ReviewSchema.ts`), and any OpenAI call during verification (only `--dry-run`).
- `yarn agent:accept` staging deletions (TD-002), REQ-009's `models/ai/` entry, read-only vs changed split (TD-003), other plan-check rules, `(deleted)` on folders beyond the AC4 message.

## Risks

- Regex change could alter matching of existing lines: guarded by "existing plans" in the script and the before/after `--json` diff (E2).
- `PROJECT_ROOT` is `process.cwd()`; the script relies on `path.resolve(PROJECT_ROOT, <absolute>)` returning the absolute temp path, so it writes nothing in the repository.
- Importing `ai/review/review.ts` from the check script evaluates its top level (`dotenv/config`, argv parsing, OpenAI import) — no network call and nothing printed; the entry-point guard must be right, or `yarn harness:test` would start a review (it would then fail on the missing plan argument, which the check makes visible). Verification step 7 proves `yarn ai:review` still runs as a CLI.
- `harness/` importing from `ai/review/` adds a test-only dependency between the folders; the reverse direction is avoided.
- `plan-check.check.ts` depends on the requirement contract: if `requirement-check` rules change, the fixture requirement must be updated (the script will fail loudly on the "plain entry exists" case).

## Open Questions

- Q1: Should `ai/review/review.ts` also parse `- path (deleted)` (e.g. send it labelled "[TO BE DELETED]" in plan mode, or as deleted in code mode)? It is not in the requirement's In Scope list, so this plan leaves it unchanged; a `(deleted)` line is silently not sent to the reviewer.
  → A: Yes — option (a): `ai/review/review.ts` parses `(deleted)` and sends the file in plan mode (requirement updated: In Scope + AC9, AC7); see H1.

## Human Review Notes

- H1: Q1 → (a). The requirement now has AC9 (and AC7 covers it): `ai/review/review.ts` `extractRelevantFiles()` accepts `- path (deleted)`; plan mode sends the file's current content under a label saying the plan deletes it (placeholder when it no longer exists); code mode does not resend a deleted file that is in the diff and notes the marker for one that still exists; `(new)` / plain entries unchanged. Add `ai/review/review.ts` to Changes by Layer and Relevant Files, extend traceability (AC9) and the regression check, and update Verification. The review CLI is not part of self-healing (CLAUDE.md › AI Review) and is not guarded by the hook.

## Verification

1. Before implementing, record the baseline: `mkdir -p harness-results/req-011 && for f in implementation-plans/*.md; do yarn -s harness:check-plan "$f" --json > "harness-results/req-011/$(basename "$f").before.json"; done` and `yarn -s ai:review implementation-plans/REQ-011-plan-check-deleted-marker.md --dry-run > harness-results/req-011/review-dry-run.before.txt`.
2. `yarn tsc --noEmit` — zero errors.
3. `yarn harness:test` — all fixture, summary-reporter, failure-report and new plan-check checks (including the `review:` cases) print `PASS`, exit 0.
4. Repeat step 1 with `.after.json` and `diff` each pair — no difference (E2).
5. `yarn harness:check-plan implementation-plans/REQ-011-plan-check-deleted-marker.md` and `yarn harness:check-scope implementation-plans/REQ-011-plan-check-deleted-marker.md` pass.
6. `yarn harness:check-arch` and `yarn playwright test --list --config=playwright.config.web.js` still pass (no spec touched). No Playwright spec run is needed; no browser project applies.
7. `yarn ai:review implementation-plans/REQ-011-plan-check-deleted-marker.md --dry-run` — runs as a CLI (entry-point guard works), lists the same `[label] path` entries as `review-dry-run.before.txt` (char counts may differ as files changed; this plan has no `(deleted)` entry), no OpenAI call.

## Review Resolution

Review: `implementation-review/REQ-011-plan-check-deleted-marker.plan.json` — verdict `APPROVE`, no findings.

- None (no `F<n>` findings to answer; the reviewer's validation checklist matches Verification steps 1–5).
- H1 Done: `ai/review/review.ts` moved from Out of Scope into Changes by Layer › Config — `RelevantFile.marker`, shared regex, exported pure helpers `planRelevantFile()` / `codeRelevantFile()` (label `FILE TO BE DELETED` / placeholder in plan mode; `null` when in the diff, "still exists" note otherwise in code mode), entry-point guard so the check can import it, reviewer instruction lines. Added the AC9 traceability row, `review:` rows in AC7/E1, seven `review:` scenarios, Reuse/Risks entries and Verification step 7 (`--dry-run` only). Objective updated; `review.ts` was already in Relevant Files.

## Implementation Notes

Changed: `harness/checks/plan-check.ts` (`RelevantFile.marker`, regex with one optional `(new|deleted)` marker, `(deleted)` rules, AC6 message), `harness/checks/scope-check.ts` (comment only), `harness/checks/plan-check.check.ts` (new, 26 cases), `ai/review/review.ts` (`RelevantFile.marker`, exported `extractRelevantFiles()` / `planRelevantFile()` / `codeRelevantFile()` / types, reviewer instruction lines, entry-point guard around `runReview()`), `package.json` (`harness:test` runs the new check), `implementation-plans/_TEMPLATE.md`, `.claude/skills/write-plan/SKILL.md`, `CLAUDE.md` (Plan contract), `knowledge-base/technical-debt.md` (TD-001 moved to *Resolved*).

Deviations:
- D1: Verification steps 1 and 4 use `yarn harness:check-plan …` / `yarn ai:review …` without `-s`: Yarn 4 rejects `-s` ("Unsupported option name"), and `yarn <script>` prints no header, so the JSON output is the same.
- D2: `plan-check.ts` already declares a `statusIndex` later in `checkPlan()`; the new loop uses `fileStatusIndex` (same `STATUSES.indexOf(status)` value) instead of moving that declaration.
- D3: The before/after comparison (step 4) excludes this plan's own file, whose content and status change during implementation; all 38 other plans are identical.
- D4: The plan-mode label for a `(deleted)` entry and the code-mode note are produced by the two helpers; `collectContextFiles()` no longer reads a `(new)` file at all (it never did: the old loop returned the placeholder before reading).

- D5: Verification needs no Playwright run, but `yarn ai:review --mode code` and `yarn agent:accept` require a cited `harness-results/tests/<timestamp>.json`; the Day25 specs were run once with `yarn harness:run-tests` (healing off) as a regression check and are cited as the final run.
- D6: `knowledge-base/technical-debt.md` also gets a new TD-009 (code review / accept require a cited test result even when a plan runs no spec — the reason for D5), at the human's request.

Gates (after the final change):
- `yarn tsc --noEmit` — 0 errors.
- `yarn harness:check-arch` — PASSED; `yarn playwright test --list --config=playwright.config.web.js` — 70 tests in 14 files.
- `yarn harness:check-scope implementation-plans/REQ-011-plan-check-deleted-marker.md` — PASSED (9 changed files).
- `yarn harness:check-plan implementation-plans/REQ-011-plan-check-deleted-marker.md` — PASSED once `Status: Implemented` (before that it correctly reported `File marked "(new)" already exists: harness/checks/plan-check.check.ts`).

Tests:
- Step 3 `yarn harness:test` — arch fixtures, summary reporter, failure report and `plan-check.check` all passed: 26 `PASS` (plain / new / deleted / folder / format / both / unknown markers, scope listed / unlisted, existing plans, 7 `review:` cases). Importing `ai/review/review.ts` started no review and made no OpenAI call.
- Step 4 before/after `--json` of every `implementation-plans/*.md` (`harness-results/req-011/*.before.json` / `*.after.json`): identical for all 38 other plans (D3) — E2.
- Step 7 `yarn ai:review implementation-plans/REQ-011-plan-check-deleted-marker.md --dry-run` — exit 0, runs as a CLI (entry-point guard), the `[label] path` list equals the baseline (`harness-results/req-011/review-dry-run.before.txt` vs `.after.txt`, char counts ignored); no OpenAI call.
- Final run (D5): `yarn harness:run-tests tests/web/Day25/TestCheapComponent.spec.ts tests/web/Day25/TestStandardComponent.spec.ts` — 4 passed, `harness-results/tests/2026-12-12T08-33-52-039Z.json`.

## Human Code Review Notes

## Code Review Resolution

OpenAI code review: `implementation-review/REQ-011-plan-check-deleted-marker.code.json`, verdict `APPROVE`, 0 findings. No code change.

## Commit Message

```text
Implement REQ-011: (deleted) marker in plan Relevant Files

- plan-check: "- path (deleted)" is an entry; the file must exist
  before Implemented and be gone from Implemented on; folders cannot
  be marked; the format message lists all three forms.
- scope-check keeps covering the exact deleted path (comment only).
- ai/review/review.ts parses the marker: plan mode sends the file as
  FILE TO BE DELETED, code mode skips it when in the diff and flags
  it when it still exists; runReview() runs only as the entry point.
- New harness/checks/plan-check.check.ts (26 cases) in harness:test.
- Template, write-plan skill and CLAUDE.md document the marker;
  TD-001 resolved, TD-009 added.

OpenAI code review: APPROVE, 0 findings. harness:test and 4 Day25 passed.
```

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
