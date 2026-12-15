# Implementation Plan: Separate Files Read from Relevant Files in a Plan

Status: Accepted
Requirement: knowledge-base/requirements/REQ-013-plan-files-read-section.md

## Objective

Add an optional `## Files Read` section, placed right after `## Relevant Files`, that lists the files a plan only reads. `## Relevant Files` keeps its format and from now on lists only the files the plan changes. `harness/checks/plan-check.ts` validates the new section: entries must exist, folder entries must end with `/`, entries carry no marker, and they must not overlap Relevant Files. `harness/checks/scope-check.ts` already reads only `## Relevant Files`, so Files Read entries stay out of scope. The plan adds a comment there and regression cases. `ai/review/review.ts` sends Files Read entries as `READ-ONLY SOURCE` in both modes. Both review prompts describe the two sections, and the code-mode prompt says a change to a Files Read file is a finding. The template, the three plan skills, `CLAUDE.md` and TD-003 are updated, and `harness/checks/plan-check.check.ts` covers the new rules.

## Acceptance Criteria Traceability

| ID | Covered by (spec › flow step) | Assertion |
|---|---|---|
| AC1 | harness/checks/plan-check.check.ts › "read: plain entry exists", "read: backticks and folder entry", "read: no section", "read: folder without trailing slash" | first three: `checkPlan()` returns no issue; folder without `/`: an issue matches `/^Files Read folder entries must end with "\/": /` |
| AC2 | harness/checks/plan-check.check.ts › "scope: Files Read only" (`outOfScope(planPath, changed)` with an explicit `changed` list) | a file listed only in Files Read and a file under a Files Read folder are in the result; a file under a Relevant Files folder is not |
| AC3 | harness/checks/plan-check.check.ts › all existing cases unchanged (plain / new / deleted / format / scope) plus "existing plans" (no issue mentions `Files Read`); Verification steps 1 and 4 (before/after `--json` of every plan and of `check-scope`) | existing cases keep their results; per-plan `check-plan --json` output identical before and after |
| AC4 | harness/checks/plan-check.check.ts › "review: parse Files Read", "review: Relevant Files stops at Files Read", "review: no Files Read section", "review: read-only file"; Verification step 7 (`yarn ai:review … --dry-run` on REQ-012 and on this plan) | `extractFilesRead()` returns the plain paths; `extractRelevantFiles()` does not pick up Files Read lines; `[]` without the section; `readOnlyFile()` returns `READ-ONLY SOURCE` / placeholders / `null` when changed; dry run of REQ-012 lists the same `[label] path` entries as before; dry run of this plan lists its Files Read entries as `[READ-ONLY SOURCE]` |
| AC5 | Not automated: documentation change. Checked in code review by reading the diff of `_TEMPLATE.md`, the `write-plan`, `revise-plan` and `implement-plan` skills, and `CLAUDE.md` | — |
| AC6 | `yarn harness:test` (Verification step 3) running harness/checks/plan-check.check.ts with the `read:`, `scope:` and `review:` cases listed here | every case prints `PASS`; `yarn harness:test` exits 0 |
| AC7 | Not automated: documentation change. Checked in code review by reading the diff of `knowledge-base/technical-debt.md` | — |
| E1 | harness/checks/plan-check.check.ts › "read: entry missing" | an issue matches `/^Files Read entry does not exist: .*missing\.ts$/` |
| E2 | harness/checks/plan-check.check.ts › "read: same path as Relevant Files", "read: under a Relevant Files folder", "read: folder containing a Relevant file" | first two: an issue matches `/^Files Read entry is also covered by Relevant Files: /` naming the Files Read path; folder containing a Relevant file: no issue (one direction only, Q1) |
| E3 | harness/checks/plan-check.check.ts › "read: (new) marker", "read: (deleted) marker", "read: no path" | marker cases: an issue matches `/^Files Read entries cannot be marked "\(new\)" or "\(deleted\)": /`; no-path case: the issue matches `/^Files Read must list paths as "- path"/` |

## Scenarios

The new cases go into the existing `harness/checks/plan-check.check.ts` and reuse its temp folder, its fixture requirement (`AC1` / `E1`) and its `record()` / `same()` helpers. `plan(status, relevantFiles)` gets an optional third parameter `filesRead?: string[]`. When it is given, the parameter appends `\n## Files Read\n\n<lines>\n` after the Relevant Files lines. A helper `runRead(name, relevantFiles, filesRead, expected, absent = [])` writes a `Draft` plan and asserts the same way as `run()`. Setup also creates `<tmp>/folder/inner.ts`. All plan paths are absolute temp paths, as in the existing cases.

| Case | Relevant Files | Files Read | Expected |
|---|---|---|---|
| read: plain entry exists | `- <tmp>/other.ts`* | `- <tmp>/existing.ts` | no issue |
| read: backticks and folder entry | `- <tmp>/other.ts` | ``- `<tmp>/existing.ts` ``, `- <tmp>/folder/` | no issue |
| read: no section | `- <tmp>/existing.ts` | (section absent) | no issue |
| read: folder without trailing slash | `- <tmp>/other.ts` | `- <tmp>/folder` | `Files Read folder entries must end with "/": <tmp>/folder` |
| read: entry missing | `- <tmp>/other.ts` | `- <tmp>/missing.ts` | `Files Read entry does not exist: <tmp>/missing.ts` |
| read: same path as Relevant Files | `- <tmp>/existing.ts` | `- <tmp>/existing.ts` | `Files Read entry is also covered by Relevant Files: <tmp>/existing.ts` |
| read: under a Relevant Files folder | `- <tmp>/folder/` | `- <tmp>/folder/inner.ts` | same message, path `<tmp>/folder/inner.ts` |
| read: folder containing a Relevant file | `- <tmp>/folder/inner.ts` | `- <tmp>/folder/` | no issue (Q1: a Files Read folder may contain a Relevant file) |
| read: (new) marker | `- <tmp>/other.ts` | `- <tmp>/missing.ts (new)` | `Files Read entries cannot be marked "(new)" or "(deleted)": <tmp>/missing.ts` |
| read: (deleted) marker | `- <tmp>/other.ts` | `- <tmp>/existing.ts (deleted)` | same message, path `<tmp>/existing.ts` |
| read: no path | `- <tmp>/other.ts` | `Nothing listed.` | `Files Read must list paths as "- path" (no markers)` |

\* Setup creates `<tmp>/other.ts` so that Relevant Files has a valid, non-overlapping entry.

Scope case: a separate temp plan `# Scope\n\n## Relevant Files\n\n- models/other/\n\n## Files Read\n\n- models/ai/Read.ts\n- models/read/\n`.

| Case | Call | Expected |
|---|---|---|
| scope: Files Read only | `outOfScope(plan, ["models/ai/Read.ts", "models/read/x.ts", "models/other/x.ts"])` | `["models/ai/Read.ts", "models/read/x.ts"]` |

"existing plans" is extended: every `implementation-plans/*.md` (not `_` files) gets no issue that contains `(deleted)` **or** `Files Read`.

Review cases call exported pure helpers of `ai/review/review.ts` with strings (no file, git or OpenAI call):

| Case | Input | Expected |
|---|---|---|
| review: parse Files Read | `extractFilesRead("## Relevant Files\n\n- a.ts\n\n## Files Read\n\n- r.ts\n- \`s/\`\n- t.ts (new)\n- u.ts (deleted)\n")` | `["r.ts", "s/"]` (marked lines skipped; plan-check reports them) |
| review: Relevant Files stops at Files Read | `extractRelevantFiles(<same string>)` | `[{ path: "a.ts", marker: null }]` |
| review: no Files Read section | `extractFilesRead("## Relevant Files\n\n- a.ts\n")` | `[]` |
| review: read-only file | `readOnlyFile("r.ts", "x", [])`, `readOnlyFile("r.ts", null, [])`, `readOnlyFile("s/", null, [])`, `readOnlyFile("r.ts", "x", ["r.ts"])` | `{ label: "READ-ONLY SOURCE", path: "r.ts", content: "x" }`; content `[FILE COULD NOT BE READ OR DOES NOT EXIST]`; content `[FOLDER — contents not sent]`; `null` |

## Reuse

- `checkPlan()`, `STATUSES`, `parseRelevantFiles()` and `RelevantFile` in `harness/checks/plan-check.ts`. The overlap check runs on the parsed Relevant Files entries.
- `readMarkdown()` in `harness/checks/markdown.ts`. Its `sections` map already ends `## Relevant Files` at the next `##` heading, so `## Files Read` lines never reach `parseRelevantFiles()` or `plannedPaths()`.
- `plannedPaths()` / `outOfScope()` / `changedPaths()` in `harness/checks/scope-check.ts`. They are unchanged because they read only `sections.get("Relevant Files")`.
- `harness/agent/implement.ts` (`planScope()`) and `harness/agent/accept.ts` (commit stage). Both call `yarn harness:check-scope --json`, so they get the new behaviour with no change.
- In `ai/review/review.ts`: `extractSection(content, heading)`, `isSafeProjectRelativePath()`, `readTextFile()`, `readAtTarget()`, `RULE_FILES`, `ContextFile`, and the entry-point guard added by REQ-011.
- The existing structure of `harness/checks/plan-check.check.ts`.

## Changes by Layer

### Spec

None. There is no Playwright spec; the regression cases live in the `tsx` check script (see Config).

### TestFlow

None.

### Page Object

None.

### Component

None.

### Test Data

None. The check script builds its data in the OS temp folder.

### Config

- `harness/checks/plan-check.ts`
  - New `parseFilesRead(body): { paths: string[]; marked: string[] }`:
    - `paths` are lines that match `^\s*-\s+`?([^`\s]+)`?\s*$`.
    - `marked` are lines that match `^\s*-\s+`?([^`\s]+)`?\s*\((?:new|deleted)\)\s*$`.
    - Other lines are ignored, as in Relevant Files.
  - `## Files Read` is not added to `REQUIRED_SECTIONS`. When `doc.sections.has("Files Read")`:
    - For each marked path: `Files Read entries cannot be marked "(new)" or "(deleted)": <path>` (E3).
    - If there are no paths and no marked lines: `Files Read must list paths as "- path" (no markers)` (E3).
    - For each path that does not exist (`fs.existsSync(path.resolve(PROJECT_ROOT, p))`): `Files Read entry does not exist: <path>` (E1).
    - For each existing path that is a directory (`fs.statSync(...).isDirectory()`) but does not end with `/`: `Files Read folder entries must end with "/": <path>` (AC1). The overlap check and `ai:review` only treat entries ending with `/` as folders, so a folder without `/` would get past E2 unchecked.
    - For each path that overlaps a Relevant Files entry `r` (any marker): `Files Read entry is also covered by Relevant Files: <path>` (E2). They overlap when `p === r`, or when `r` ends with `/` and `p.startsWith(r)`. One direction only (Q1): a Files Read folder `p` that contains a Relevant Files path is allowed, and that file stays in scope because `check-scope` reads only Relevant Files.
  - A plan without the section runs none of this code (AC3).
- `harness/checks/scope-check.ts`: no logic change. Add a one-line comment on `plannedPaths()`: only `## Relevant Files` puts a file in scope, and `## Files Read` entries never do. AC2 is proven by the check script.
- `ai/review/review.ts` (standalone review CLI, not self-healing — CLAUDE.md › AI Review)
  - New exported `extractFilesRead(planContent): string[]`:
    - It reads `extractSection(planContent, "Files Read")` and returns the unique paths of lines that match `^\s*[-*]\s+`?([^`\s]+)`?\s*$`. Marked lines are skipped, and the result is `[]` without the section.
    - Each path must pass `isSafeProjectRelativePath()`, or the function throws, as `extractRelevantFiles()` does.
  - New exported pure helper `readOnlyFile(filePath, content, changed): ContextFile | null`:
    - `null` when `changed` includes the path. The diff and `CHANGED FILE` carry it, and the prompt makes that a finding.
    - Otherwise label `READ-ONLY SOURCE` with the content.
    - When the content is `null`: `[FOLDER — contents not sent]` for a path ending with `/`, else `[FILE COULD NOT BE READ OR DOES NOT EXIST]`.
  - `collectContextFiles()` (plan mode):
    - After the Relevant Files loop, it pushes `readOnlyFile(p, content, [])` for each Files Read path. It skips the requirement path and `CLAUDE.md`, which are already sent.
    - It does not read a path ending with `/`.
    - `RULE_FILES` are selected from the Relevant Files and Files Read paths together. A plan that moves e.g. `models/pages/BasePage.ts` to Files Read still gets `self-healing.md`.
  - `collectCodeContext()` (code mode):
    - After the Relevant Files loop, it pushes `readOnlyFile(p, await readAtTarget(base, p), changed)` for each Files Read path. It skips the requirement, `CLAUDE.md` and the plan, and paths ending with `/` are not read.
    - `scopedPaths` adds the Files Read paths.
  - Order: Files Read context comes after Relevant Files, so `MAX_TOTAL_CONTEXT_CHARS` truncation drops read-only files first.
  - Plan-mode prompt (`buildReviewInstructions()`), Inputs:
    - `SOURCE` now describes the files the plan changes (`## Relevant Files`).
    - A new line describes `READ-ONLY SOURCE` as files under `## Files Read`, read for the design and not changed.
    - It notes that plans without `## Files Read` may still list read-only files under Relevant Files, where a listed file without planned edits is intentional context.
    - Review area 9 adds that a file the plan changes but lists only under `## Files Read` (or not at all) is a finding.
  - Code-mode prompt (`buildCodeReviewInstructions()`):
    - Inputs add `READ-ONLY SOURCE` (files under `## Files Read`).
    - Review area 2 "Plan conformance" adds that every changed file must be in Relevant Files, and that a change to a file listed in `## Files Read`, or under a Files Read folder without being covered by Relevant Files, is a finding (REQUIRED_FIX).
    - Principle 3 ("stays within the plan's Relevant Files") is unchanged.
- `harness/checks/plan-check.check.ts`
  - Adds the `read:`, `scope: Files Read only` and `review:` cases from Scenarios.
  - Adds the optional `filesRead` parameter to `plan()`, the `runRead()` helper, and `other.ts` / `folder/inner.ts` to setup.
  - Extends the "existing plans" filter.
  - Updates the header comment to mention `## Files Read`.
  - Imports `extractFilesRead` and `readOnlyFile`.
- `implementation-plans/_TEMPLATE.md`: add after `## Relevant Files`:

  ```
  ## Files Read

  - <read/only/file/path.ts>
  - <read/only/folder/>
  ```

  Add one sentence under the Relevant Files heading: it lists only files the plan changes, creates or deletes, and files only read go in Files Read.
- `.claude/skills/write-plan/SKILL.md`
  - Step 6: the *Relevant Files* bullet becomes "every file the plan changes, new files marked `(new)`, files the plan removes marked `(deleted)` (a single file, never a folder)".
  - A new *Files Read* bullet: "every file or folder (`folder/`) read for the design but not changed, including the requirement, as `- path`, no markers, never also covered by Relevant Files".
- `.claude/skills/revise-plan/SKILL.md`: line 28 adds `Files Read` to the sections changed for an Accepted finding. Line 42's consistency re-read adds "Relevant Files lists only changed files, read-only files are in Files Read".
- `.claude/skills/implement-plan/SKILL.md`: in the "outside Relevant Files" rule (line 62), add "files listed in `## Files Read` are read-only: a change needed there is outside Relevant Files". The `Implementation Notes` instruction ("before *Relevant Files*") is unchanged.
- `CLAUDE.md`:
  - Plan contract (line 106): "`## Relevant Files` (only files the plan changes; new files marked `(new)`, removed files `(deleted)`), optional `## Files Read` after it (files only read, never in scope)".
  - `harness:test` line (line 133): "plan/scope `(new)`/`(deleted)` markers and `## Files Read`".
- `knowledge-base/technical-debt.md`: move TD-003 under `## Resolved`, with `- **Resolved by:** REQ-013 (...)` and `- **Requirement:** ...` lines like TD-001.

## Out of Scope

- Editing existing plans to add `## Files Read`, or renaming `## Relevant Files` or its markers.
- A `(read)` marker, and detecting Relevant Files entries that were never changed.
- `harness/agent/*` (no change needed, see Reuse), `harness/checks/arch-check.ts`, `ReviewSchema.ts`, the self-healing pipeline, and TD-009.
- The `revise-code` skill and the `check-scope` line in `CLAUDE.md`. Neither is in the requirement's list, and both are still correct.
- Any OpenAI call during verification (only `--dry-run`).

## Risks

- A plan that writes `- None` under `## Files Read` gets `Files Read entry does not exist: None` (E1). The skill tells writers to omit the section when there is nothing to list.
- Existence is not status-aware: if a later change deletes a file that an Accepted plan lists in Files Read, `check-plan` on that old plan fails. Relevant Files has the same exposure today.
- E2 is one direction only (Q1): a Files Read folder may contain a file the plan changes. `check-scope` still keeps that file in scope through Relevant Files. In code mode, `readOnlyFile()` returns a placeholder for the folder (contents not sent), so the changed file is sent only as `CHANGED FILE`; the code-mode prompt flags a change under a Files Read folder only when Relevant Files does not cover it.
- Adding Files Read paths to `RULE_FILES` selection can send a rule file the plan does not touch. This matches today's behaviour, where read-only files sat in Relevant Files.
- `plan-check.check.ts` imports `ai/review/review.ts`. The REQ-011 entry-point guard must keep `runReview()` from starting, and the check would surface it if it did.

## Open Questions

- Q1: E2 says an entry is "covered by `## Relevant Files` (same path, under a listed folder, or a listed folder containing it)". This plan reads the last clause as the reverse direction: a Files Read folder entry that contains a Relevant Files path. So both `Files Read: x/a.ts` with `Relevant: x/`, and `Files Read: x/` with `Relevant: x/a.ts`, are rejected. Is the reverse direction intended? If not, the "read: folder containing a Relevant file" case expects no issue and that branch is dropped.
  → A: No, only one direction. Reject a Files Read entry that is the same path as a Relevant Files entry or lies under a Relevant Files folder. A Files Read folder that contains a Relevant Files path is allowed (reading a folder while changing one file in it is normal; `check-scope` uses only Relevant Files, so that file stays in scope). The "read: folder containing a Relevant file" case expects no issue.

## Human Review Notes

- H1: Apply the Q1 answer: E2 is one direction only. Update the E2 row in Acceptance Criteria Traceability, the "read: folder containing a Relevant file" scenario (expects no issue), the E2 overlap check in Changes by Layer, and the "E2 in both directions" item in Risks.

## Verification

1. Record the baseline before implementing:
   - `mkdir -p harness-results/req-013`
   - `for f in implementation-plans/*.md; do yarn harness:check-plan "$f" --json > "harness-results/req-013/$(basename "$f").before.json"; done`
   - `yarn ai:review implementation-plans/REQ-012-accept-staged-deletions.md --dry-run > harness-results/req-013/review-dry-run.before.txt`
2. `yarn tsc --noEmit`: zero errors.
3. `yarn harness:test`: arch fixtures, summary reporter, failure report, `plan-check.check` (existing cases plus the new `read:`, `scope:` and `review:` cases) and `accept.check` all print `PASS`, and the command exits 0 (AC6).
4. Repeat step 1's loop with `.after.json` and `diff` each pair. There must be no difference for every plan except this one (AC3).
5. `yarn harness:check-plan implementation-plans/REQ-013-plan-files-read-section.md` and `yarn harness:check-scope implementation-plans/REQ-013-plan-files-read-section.md` pass. This plan uses `## Files Read` itself.
6. `yarn harness:check-arch` and `yarn playwright test --list --config=playwright.config.web.js` still pass.
7. Run `yarn ai:review implementation-plans/REQ-012-accept-staged-deletions.md --dry-run`. Its `[label] path` list must equal the step 1 baseline (char counts ignored) (AC4, plan without the section). Then run `yarn ai:review implementation-plans/REQ-013-plan-files-read-section.md --dry-run`, which lists this plan's Files Read files (except the requirement and folders) as `[READ-ONLY SOURCE]`. Neither run makes an OpenAI call.
8. `yarn harness:run-tests tests/web/Day25/TestCheapComponent.spec.ts tests/web/Day25/TestStandardComponent.spec.ts` (Desktop Chromium, healing off). This regression run is cited in Implementation Notes because `ai:review --mode code` and `agent:accept` need a cited result (TD-009).

## Review Resolution

Review: `implementation-review/REQ-013-plan-files-read-section.plan.json`, verdict `APPROVE_WITH_CHANGES`.

- F1 Accepted: AC1 says folder entries end in `/`, and folder detection depends on that suffix (`scope-check.ts:32` `entry.endsWith("/")`, the planned E2 overlap check and `readOnlyFile()`). A folder without `/` would get past E2 unchecked. Changes by Layer › Config adds a `checkPlan()` rule: an existing directory entry without a trailing `/` gives `Files Read folder entries must end with "/": <path>`. Scenarios add "read: folder without trailing slash" (`<tmp>/folder` → issue). The passing case F1 asked for (folder with `/`) is already "read: backticks and folder entry" (`<tmp>/folder/`). The AC1 traceability row and the Objective are updated.
- H1 Done: E2 is one direction only, per the Q1 answer. The E2 traceability row now expects no issue for "read: folder containing a Relevant file", and the scenario row says the same. Changes by Layer › Config drops the reverse-direction overlap clause (`p` ends with `/` and `r.startsWith(p)`). The Risks item is rewritten: a Files Read folder may contain a Relevant file, which stays in scope via Relevant Files. The code-mode prompt line now flags a change under a Files Read folder only when Relevant Files does not cover it, so the prompt agrees with the allowed overlap.

## Implementation Notes

Implemented in an interactive session: the headless `/implement-plan` run (2026-12-15) was blocked because its `allowed-tools` exclude `harness/`, `ai/review/` and `.claude/`.

Changed: `harness/checks/plan-check.ts` (`parseFilesRead()`, Files Read rules E1 / E2 one direction / E3 / folder without `/`), `harness/checks/scope-check.ts` (comment only), `harness/checks/plan-check.check.ts` (`plan()` `filesRead` parameter, `runRead()`, `other.ts` / `folder/inner.ts` setup, 11 `read:` cases, `scope: Files Read only`, "existing plans" filter, 5 `review:` cases), `ai/review/review.ts` (exported `extractFilesRead()` / `readOnlyFile()`, Files Read context in plan and code mode, `RULE_FILES` selection over both sections, prompt lines), `implementation-plans/_TEMPLATE.md`, `.claude/skills/write-plan/SKILL.md`, `.claude/skills/revise-plan/SKILL.md`, `.claude/skills/implement-plan/SKILL.md`, `CLAUDE.md` (Plan contract, `harness:test` line), `knowledge-base/technical-debt.md` (TD-003 moved to *Resolved*).

Deviations:
- D1: In code mode the Files Read context is pushed after `TEST RESULTS`, not right after the Relevant Files loop, so `MAX_TOTAL_CONTEXT_CHARS` truncation drops read-only files before the test results (the plan's stated intent for the order).
- D2: `extractFilesRead()` matches the heading with its own regex anchored at the start of a line instead of `extractSection()`. With `extractSection()` the step 7 dry run of this plan picked up the indented `## Files Read` example in Changes by Layer (sent `<read/only/...>` placeholders and `.claude/skills/write-plan/SKILL.md`, none of the real entries). Added case "review: indented Files Read heading ignored". `extractSection()` is unchanged.
- D3: Step 1 baseline was recorded with `yarn harness:check-plan` / `yarn ai:review` without `-s` (Yarn 4 rejects it).

Gates:
- `yarn tsc --noEmit` — 0 errors.
- `yarn harness:test` — arch fixtures, summary reporter, failure report, `plan-check.check` (43 cases) and `accept.check` all pass; exit 0.
- Step 4: `check-plan --json` before / after for every `implementation-plans/*.md` — no difference (REQ-006 keeps its existing `models/ai/FailureContext.ts` issue).
- `yarn harness:check-plan` and `yarn harness:check-scope` on this plan — PASSED (11 changed files).
- `yarn harness:check-arch` — PASSED; `yarn playwright test --list --config=playwright.config.web.js` — 70 tests in 14 files.
- Step 7: `yarn ai:review implementation-plans/REQ-012-accept-staged-deletions.md --dry-run` — same `[label] path` list as the baseline; dry run of this plan lists `harness/checks/markdown.ts`, `harness/agent/implement.ts`, `harness/agent/accept.ts`, `package.json`, `implementation-plans/REQ-011-plan-check-deleted-marker.md` as `[READ-ONLY SOURCE]` (requirement sent once as `REQUIREMENT`). No OpenAI call.

Tests:
- Step 8: `yarn harness:run-tests tests/web/Day25/TestCheapComponent.spec.ts tests/web/Day25/TestStandardComponent.spec.ts` — 4 passed, `harness-results/tests/2026-12-15T01-32-00-769Z.json`.

## Code Review Resolution

OpenAI code review: `implementation-review/REQ-013-plan-files-read-section.code.json`, verdict `APPROVE` (REQUIRED_FIX 0, RECOMMENDED 0, VERIFICATION 0). No finding to answer.

## Commit Message

```text
Implement REQ-013: separate Files Read from Relevant Files in plans

- New optional "## Files Read" section after "## Relevant Files" for
  files a plan only reads; Relevant Files now lists only files the
  plan changes, so check-scope no longer accepts edits to read-only
  files.
- plan-check validates Files Read: entries exist, folders end in /,
  no (new)/(deleted) markers, not covered by Relevant Files (one
  direction: a read folder may contain a changed file).
- ai:review sends Files Read as READ-ONLY SOURCE in plan and code
  mode; its heading must start a line, so an indented example in a
  plan is not parsed. Prompts treat a change to a Files Read file as
  a finding.
- plan-check.check covers the new rules; template, write-plan,
  revise-plan, implement-plan skills and CLAUDE.md describe the
  section; TD-003 resolved.

OpenAI code review: APPROVE. harness:test and 4 Day25 passed.
```

## Relevant Files

- harness/checks/plan-check.ts
- harness/checks/scope-check.ts
- harness/checks/plan-check.check.ts
- ai/review/review.ts
- implementation-plans/_TEMPLATE.md
- .claude/skills/write-plan/SKILL.md
- .claude/skills/revise-plan/SKILL.md
- .claude/skills/implement-plan/SKILL.md
- CLAUDE.md
- knowledge-base/technical-debt.md

## Files Read

- knowledge-base/requirements/REQ-013-plan-files-read-section.md
- harness/checks/markdown.ts
- harness/agent/implement.ts
- harness/agent/accept.ts
- package.json
- implementation-plans/REQ-011-plan-check-deleted-marker.md
