# REQ-013: Separate Files Read from Files Changed in a Plan

## Metadata
- ID: REQ-013
- Area: harness
- Source: manual
- Author: Claude

## Goal
A plan's `## Relevant Files` lists "every file read for the design or changed" (`/write-plan` skill, `ai/review/review.ts` prompt). `yarn harness:check-scope` treats every listed entry as allowed to change (`plannedPaths()` in `harness/checks/scope-check.ts`), so files the plan only reads — the requirement, other plans, specs and components used only for a breakage test, `playwright.config.web.js`, skill files — are inside the scope gate too. A change left behind in one of them (e.g. a locator broken on purpose to trigger healing and not restored) passes `check-scope`, `agent:implement` and `agent:accept`, and is committed. Seen in the REQ-008 and REQ-009 plans (`BillingAddressComponent.ts`, `PaymentMethodComponent.ts`, REQ-005/006/007 plans in Relevant Files). Plans must list the files they change and the files they only read in two separate sections, so the scope gate covers only the files changed (technical debt TD-003).

## Scope
### In Scope
- A new optional plan section `## Files Read`, placed right after `## Relevant Files`: one `- path` (or ``- `path` ``) per file or folder (ending in `/`) that the plan reads for the design but does not change. No `(new)` / `(deleted)` markers in it.
- `## Relevant Files` keeps its name, format and markers, and from now on lists only files the plan changes, creates (`(new)`) or deletes (`(deleted)`).
- `harness/checks/plan-check.ts`: validates `## Files Read` when present.
- `harness/checks/scope-check.ts`: `## Files Read` entries never put a file in scope.
- `ai/review/review.ts`: reads `## Files Read` in plan and code mode, sends those files as context, and both prompts describe the two sections (code mode: a change to a file in `## Files Read` is a finding).
- `implementation-plans/_TEMPLATE.md`, the `/write-plan`, `/revise-plan` and `/implement-plan` skills, and `CLAUDE.md` (Plan contract and `harness:test` line) describe the new section.
- Regression checks in `harness/checks/plan-check.check.ts` (run by `yarn harness:test`).
- `knowledge-base/technical-debt.md`: TD-003 moved to *Resolved* with "Resolved by REQ-013".

### Out of Scope
- Rewriting existing plans: a plan without `## Files Read` is valid and keeps today's behaviour.
- Renaming `## Relevant Files` or changing its markers.
- A `(read)` marker (the other option in TD-003).
- Detecting files listed in `## Relevant Files` that were never changed.
- Other harness stages, the self-healing pipeline, `harness/checks/arch-check.ts`.
- TD-009.

## Preconditions
- A clean working tree; `yarn harness:test` passes.
- REQ-011 (`(deleted)` marker) is implemented.

## Actors
- `/write-plan`, `/revise-plan` (write the two sections).
- `yarn harness:check-plan`, `yarn harness:check-scope`, `yarn agent:implement`, `yarn agent:accept` (gates).
- `yarn ai:review` (plan and code mode).
- The human reviewing the plan.

## User Flow
1. `/write-plan` lists the files it changes in `## Relevant Files` and the files it only read in `## Files Read`.
2. `yarn harness:check-plan` validates both sections.
3. `/implement-plan` changes a file listed only in `## Files Read` (e.g. leaves a breakage in a component).
4. `yarn harness:check-scope` reports that file as out of scope, so the implement stage fails until the change is undone.
5. Accept commits only files listed in `## Relevant Files`.

## Acceptance Criteria
- [ ] AC1: `harness:check-plan` accepts a plan with a `## Files Read` section whose entries (`- path` or ``- `path` ``) are existing files or folders (ending in `/`), and a plan without the section.
- [ ] AC2: `harness:check-scope` reports a changed file as out of scope when it is listed only in `## Files Read` (as a file or under a folder entry); files covered by `## Relevant Files` stay in scope as today.
- [ ] AC3: A plan without `## Files Read` gives the same `check-plan` and `check-scope` results as before this change.
- [ ] AC4: `ai/review/review.ts` reads `## Files Read` in plan and code mode and sends those files' content as context; both prompts state that `## Relevant Files` lists the files the plan changes and `## Files Read` the files it only reads, and the code-mode prompt states that a change to a file in `## Files Read` is a finding. A plan without the section is reviewed as today.
- [ ] AC5: `implementation-plans/_TEMPLATE.md` contains `## Files Read` after `## Relevant Files`; the `/write-plan`, `/revise-plan` and `/implement-plan` skills and `CLAUDE.md` describe the two sections; `/write-plan` puts every file it only reads in `## Files Read`.
- [ ] AC6: `yarn harness:test` covers AC1, AC2, AC3, E1, E2, E3 and the review parser for `## Files Read`, and passes.
- [ ] AC7: `knowledge-base/technical-debt.md` moves TD-003 to *Resolved* with "Resolved by REQ-013".

## Expected Results
- A change left in a reference-only file stops the pipeline at `check-scope` instead of being committed.
- Existing plans need no edit.
- Reviewers can tell at a glance which files the plan changes and which it only reads.

## Error Cases
- E1: When a `## Files Read` entry does not exist, `harness:check-plan` fails with a message naming the path.
- E2: When a `## Files Read` entry is also covered by `## Relevant Files` (same path, under a listed folder, or a listed folder containing it), `harness:check-plan` fails with a message naming the path.
- E3: When a `## Files Read` entry carries a `(new)` / `(deleted)` marker or `## Files Read` is present but lists no path, `harness:check-plan` fails with a message naming the problem.

## Test Data
- None (the regression checks build their own temporary plan files and paths, as `plan-check.check.ts` does today).

## Notes
- `## Relevant Files` keeps its name so `check-scope`, `agent:implement`, `agent:accept`, `ai:review` and the skills that insert sections "before *Relevant Files*" keep working; `## Files Read` goes after it so those insertions are unaffected.
- E2 keeps the scope unambiguous: a file is either changed or read, never both.
- The requirement file itself is a typical `## Files Read` entry.
- `harness/`, `ai/review/` and `.claude/skills/` are not guarded by the PreToolUse hook; no self-healing file is involved.
