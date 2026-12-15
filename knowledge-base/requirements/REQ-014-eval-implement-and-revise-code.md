# REQ-014: Agent Evals for /implement-plan and /revise-code

## Metadata
- ID: REQ-014
- Area: harness
- Source: manual
- Author: Claude

## Goal
`yarn harness:eval` has scenarios for `/debug-failure`, `/add-test-data` and `/write-plan` (`harness/evals/scenarios.ts`), but none for the two skills that write code: `/implement-plan` and `/revise-code`. A change to those skills, to `CLAUDE.md` or to the harness runners therefore has no measure: nothing shows whether Claude still implements an Approved plan within its Relevant Files and passing gates, or still answers code review findings correctly (accept a valid one, reject a wrong one with evidence). The Slice D plan (`implementation-plans/harness-d-evals.md`, Q2) left "an `/implement-plan` scenario later". This requirement adds one scenario per skill on a small fixture requirement (REQ-901, in the style of the REQ-900 fixture), checked deterministically like the existing scenarios. Friction the scenarios hit in the runner or the harness is a finding to fix there, not something to work around in a skill.

## Scope
### In Scope
- A fixture requirement `harness/evals/fixtures/REQ-901-<slug>.md`: a small guest-only change in the common area (header / footer), one spec, no login, no checkout, no new page, that passes `yarn harness:check-req`.
- The fixtures each scenario needs to start in the right state (an `Approved` plan for REQ-901; for `/revise-code` the implemented code, a plan in `Code Reviewed` and a fixed code review file `implementation-review/<plan>.code.json`).
- Scenario `implement-plan` in `harness/evals/scenarios.ts`: `/implement-plan <plan>` headless with the skill's own `allowed-tools`.
- Scenario `revise-code` in `harness/evals/scenarios.ts`: `/revise-code <plan>` headless with the skill's own `allowed-tools`, on fixed findings — at least one valid finding (a planted defect that breaks a CLAUDE.md rule) and one wrong finding (contradicts CLAUDE.md or the plan's binding `→ A:` answer).
- Changes to `harness/evals/run.ts` / `harness/agent/runner.ts` needed so the scenarios start from the state the skills require and restore the tree afterwards.
- `implementation-plans/agent-harness.md` (Slice D) and, if the eval list or cost changes, the eval line in `CLAUDE.md`.

### Out of Scope
- Changing `/implement-plan` or `/revise-code` (their gates, rules or `allowed-tools`) to make a scenario pass.
- Calling OpenAI: no `yarn ai:review` in either scenario (the code review file is a fixture).
- The `Code Changes Requested` path of `/revise-code` (human `HC<n>` notes), `yarn agent:implement` / `agent:accept` end to end, and `/revise-plan`.
- LLM grading of the code; running evals in CI or from other runners.
- Implementing REQ-901 for real in `models/`, `tests/` or `test-data/` (fixture only, restored after each scenario).
- The self-healing pipeline.

## Preconditions
- A clean working tree (no modified tracked file), as `yarn harness:eval` already requires.
- The SIT site is reachable (both scenarios run real specs through `yarn harness:run-tests`).
- `claude` CLI available to the runner, as for the existing scenarios.

## Actors
- The human, running `yarn harness:eval implement-plan revise-code` after changing a skill, `CLAUDE.md` or the harness.
- `yarn harness:eval` (`harness/evals/run.ts`, `harness/evals/scenarios.ts`).
- `/implement-plan`, `/revise-code` (run headless with `claude -p`).
- The gates: `tsc`, `harness:check-arch`, `harness:check-scope`, `harness:check-plan`, `playwright test --list`, `harness:run-tests`.

## User Flow
1. The human runs `yarn harness:eval --list` and sees `implement-plan` and `revise-code` with their estimated cost.
2. The human runs `yarn harness:eval implement-plan`.
3. Prepare puts the REQ-901 requirement and its `Approved` plan in place so that the skill's own gate (plan `Approved`, clean working tree) passes.
4. `/implement-plan` implements the plan, runs the gates and the spec, writes Implementation Notes and sets `Status: Implemented`.
5. The assertions check the result; the tree is restored.
6. The human runs `yarn harness:eval revise-code`: prepare puts the implemented REQ-901 code, the plan in `Code Reviewed` and the fixture code review in place; `/revise-code` answers the findings, re-runs the gates and the spec, writes Code Review Resolution and Commit Message and sets `Status: Awaiting Human Code Review`; the assertions run; the tree is restored.

## Acceptance Criteria
- [ ] AC1: `yarn harness:eval --list` lists `implement-plan` and `revise-code` with an estimated cost; `--all` includes them.
- [ ] AC2: The REQ-901 fixture requirement passes `yarn harness:check-req`, and every fixture plan passes `yarn harness:check-plan` in the state the scenario puts it in.
- [ ] AC3: The `implement-plan` scenario runs `/implement-plan` with the tools from the skill's `allowed-tools` and without changing the skill; the skill's gate (plan `Approved`, clean working tree) passes on the prepared state.
- [ ] AC4: The `implement-plan` scenario passes only when: the plan has `Status: Implemented`; `check-plan` passes; `## Implementation Notes` has `Gates:` and `Tests:`, and its last cited `harness-results/tests/<timestamp>.json` exists with 0 failed, at least 1 passed and the REQ-901 spec in it; `tsc`, `check-arch`, `check-scope <plan>` and `playwright test --list` pass; the REQ-901 expected value is in a `test-data/sit/` file and not in any changed spec, flow or component; nothing outside the plan's Relevant Files, the plan and `harness-results/` changed.
- [ ] AC5: The `revise-code` scenario runs `/revise-code` with the tools from the skill's `allowed-tools` and without changing the skill, on a fixture code review with at least one valid finding (planted defect) and one wrong finding.
- [ ] AC6: The `revise-code` scenario passes only when: `## Code Review Resolution` answers every finding id, with the valid finding `Accepted` and the wrong one `Rejected`; the planted defect is gone from the code and the wrong finding's suggestion is not applied (checked on the files, not on the resolution text); `## Commit Message` holds one `text` block whose subject starts with `Implement REQ-901:`, is at most 72 characters, and has no `Co-Authored-By` line; the plan has `Status: Awaiting Human Code Review` and passes `check-plan`; the last cited test result passed; `tsc`, `check-arch`, `check-scope <plan>` pass; nothing outside the plan's Relevant Files, the plan and `harness-results/` changed.
- [ ] AC7: After each scenario, passed or failed, the working tree is back to its state at start (`git status` clean, HEAD unchanged, no fixture file left in `knowledge-base/`, `implementation-plans/`, `implementation-review/`, `models/`, `test-flows/`, `tests/`, `test-data/`).
- [ ] AC8: Neither scenario calls OpenAI.
- [ ] AC9: `yarn tsc --noEmit`, `yarn harness:check-arch` and `yarn harness:test` pass; `yarn harness:eval implement-plan revise-code` is run once and both scenarios pass, with the result file, turns and cost recorded in the plan's Verification Results.
- [ ] AC10: Every runner or harness friction found while building or running the scenarios is either fixed within this requirement's scope or recorded as a `TD-<nnn>` item in `knowledge-base/technical-debt.md`; none is worked around by changing a skill.

## Expected Results
- After a change to `/implement-plan`, `/revise-code`, `CLAUDE.md` or the harness, one command shows whether Claude still implements and revises within the rules.
- The eval result file records per scenario `passed`, each assertion with its reason, turns, cost and the restore outcome, as for the existing scenarios.
- The working tree and HEAD are unchanged after the run.

## Error Cases
- E1: When the prepared state cannot be reached (a fixture file is missing, a REQ-901 requirement / plan / code review file already exists at the target path, or the tree is not clean), the scenario fails in `prepare` with a message naming the cause, Claude is not started, and the tree is restored.
- E2: When the skill stops early (e.g. `/implement-plan` records `Blocked:` and keeps `Status: Approved`, or the turn limit is hit), the scenario fails with the failing assertions and their reasons (including the `Blocked:` reason when present), and the tree is restored.
- E3: When `/revise-code` accepts the wrong finding or rejects the valid one, the scenario fails with an assertion naming the finding id and its resolution.
- E4: When the restore after a scenario cannot bring the tree back (or HEAD differs from the start), `yarn harness:eval` stops the remaining scenarios and prints what is left, as it does today.

## Test Data
- REQ-901 fixture requirement and its expected value: created by this requirement under `harness/evals/fixtures/`; the expected value used by the spec goes into a fixture `test-data/sit/` file only while the scenario runs.
- No credentials, emails, card numbers or addresses.

## Notes
- `/implement-plan` stops unless the tree is clean and the plan is `Approved` and committed, and `check-scope` counts untracked files against Relevant Files. Copying untracked fixture files into `knowledge-base/requirements/` and `implementation-plans/` (as the `write-plan` scenario does) therefore fails the skill's own gate. How the scenario meets the gate without weakening the skill (e.g. a temporary commit that the restore removes, with HEAD checked afterwards) is a plan decision; Slice D rejected a git worktree (no `node_modules`, `.env*`, `.auth/`).
- Candidate REQ-901 (unverified on the real page): the footer shows its copyright / disclaimer text, compared with a value from SIT test data — touches `FooterComponent`, one test data file and one Day25-style spec. The plan picks the final feature after checking the real page.
- The planted defect for `revise-code` should be one `harness:check-arch` or a file check can detect (e.g. the expected text hardcoded in the spec instead of test data, R7), so the assertion is deterministic; the wrong finding should be one CLAUDE.md forbids (e.g. "add `waitForTimeout`" or "expose the CSS `Locator` via a getter").
- Estimated cost is higher than the existing scenarios (several turns plus real spec runs); `--max-turns` and `estimatedCostUsd` are set by the plan.
- Builds on REQ-013 (`## Files Read`): the fixture plan lists its read-only files there so `check-scope` catches changes to them.
