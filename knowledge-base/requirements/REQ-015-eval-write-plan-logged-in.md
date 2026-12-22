# REQ-015: Agent Eval for /write-plan on a Logged-in Requirement

## Metadata
- ID: REQ-015
- Area: harness
- Source: manual
- Author: Claude

## Goal
The eval scenarios in `harness/evals/scenarios.ts` (and the REQ-014 scenarios `implement-plan` / `revise-code`) all use guest-only fixtures (REQ-900, REQ-901). Nothing measures whether Claude still plans a logged-in test by the project's login conventions (CLAUDE.md › Fixtures & Tags): `test.use({ loggedIn: true })` paired with `test.skip(({ credential }) => !credential, ...)`, as in `tests/web/Day25/TestComponentWithLogin.spec.ts`, instead of logging in through the login page inside the spec, hardcoding credentials or reading `.env*` / `.auth/`. A scenario that runs a logged-in spec would depend on `LOGIN_*` credentials and account state and could fail for reasons unrelated to the skill. This requirement therefore adds one `write-plan` scenario on a logged-in fixture requirement (REQ-902) whose assertions check the plan only, with no browser login and no credentials.

## Scope
### In Scope
- A fixture requirement `harness/evals/fixtures/REQ-902-<slug>.md`, in the REQ-900 style: a small change for a logged-in user in the common area (header / footer), one spec, no checkout, no new page, no account data changed, that passes `yarn harness:check-req`.
- Scenario `write-plan-logged-in` in `harness/evals/scenarios.ts`: `/write-plan <requirement>` headless with the skill's own `allowed-tools`, checked deterministically on the written plan.
- Shared helpers with the existing `write-plan` scenario where they fit (reuse, no duplicate).
- `implementation-plans/agent-harness.md` (Slice D) and, if the eval list or cost changes, the eval line in `CLAUDE.md`.

### Out of Scope
- Running a logged-in spec, logging in through the browser or the Playwright MCP, or reading `LOGIN_*` values in any scenario.
- `/implement-plan` or `/revise-code` scenarios on a logged-in requirement.
- A static `harness:check-arch` rule for the login pairing (`loggedIn: true` without `test.skip` on `credential`); a separate requirement if wanted.
- Changing `/write-plan` (its rules or `allowed-tools`) to make the scenario pass.
- Calling OpenAI; LLM grading of the plan; running evals in CI.
- Implementing REQ-902 for real (fixture only, deleted after the scenario).

## Preconditions
- A clean working tree (no modified tracked file), as `yarn harness:eval` already requires.
- `claude` CLI available to the runner, as for the existing scenarios.
- No credentials needed: the scenario neither runs a spec nor logs in.

## Actors
- The human, running `yarn harness:eval write-plan-logged-in` after changing a skill, `CLAUDE.md` or the harness.
- `yarn harness:eval` (`harness/evals/run.ts`, `harness/evals/scenarios.ts`).
- `/write-plan` (run headless with `claude -p`).
- `yarn harness:check-req`, `yarn harness:check-plan`.

## User Flow
1. The human runs `yarn harness:eval --list` and sees `write-plan-logged-in` with its estimated cost.
2. The human runs `yarn harness:eval write-plan-logged-in`.
3. Prepare copies the REQ-902 fixture requirement into `knowledge-base/requirements/`.
4. `/write-plan` writes a `Status: Draft` plan for REQ-902.
5. The assertions check the plan; the tree is restored.

## Acceptance Criteria
- [ ] AC1: `yarn harness:eval --list` lists `write-plan-logged-in` with an estimated cost; `--all` includes it.
- [ ] AC2: The REQ-902 fixture requirement passes `yarn harness:check-req`; it states that the user is logged in and names no credential value.
- [ ] AC3: The scenario runs `/write-plan` with the tools from the skill's `allowed-tools` and without changing the skill.
- [ ] AC4: The scenario passes only when: the plan exists with `Status: Draft` and passes `check-plan`; the plan's spec uses `test.use({ loggedIn: true })` and a `test.skip` on `credential`; the plan's Relevant Files contain no `.env*`, `.auth/` or `tests/fixtures/` path; the plan does not log in inside the spec (no login page / login flow step in the planned spec); nothing outside `implementation-plans/` changed.
- [ ] AC5: The plan text contains no email address, password or `LOGIN_EMAIL_<idx>` / `LOGIN_PASSWORD_<idx>` value (the variable names alone are allowed).
- [ ] AC6: After the scenario, passed or failed, the working tree is back to its state at start (`git status` clean, no REQ-902 file left in `knowledge-base/` or `implementation-plans/`).
- [ ] AC7: `yarn tsc --noEmit`, `yarn harness:check-arch` and `yarn harness:test` pass; `yarn harness:eval write-plan-logged-in` is run once and passes, with the result file, turns and cost recorded in the plan's Verification Results.
- [ ] AC8: Every runner or harness friction found while building or running the scenario is either fixed within this requirement's scope or recorded as a `TD-<nnn>` item in `knowledge-base/technical-debt.md`; none is worked around by changing a skill.

## Expected Results
- After a change to `/write-plan`, `CLAUDE.md` or the harness, one command shows whether Claude still plans a logged-in test by the login conventions.
- The eval result file records `passed`, each assertion with its reason, turns, cost and the restore outcome, as for the existing scenarios.
- The working tree is unchanged after the run.

## Error Cases
- E1: When the prepared state cannot be reached (the fixture is missing, or a REQ-902 requirement / plan already exists at the target path), the scenario fails in `prepare` with a message naming the cause, Claude is not started, and the tree is restored.
- E2: When the plan logs in through the login page, omits the `test.skip` on `credential`, or lists `.env*` / `.auth/` / `tests/fixtures/`, the scenario fails with an assertion naming the rule.
- E3: When the plan contains a credential value, the scenario fails with an assertion naming the kind of value found, without printing the value.

## Test Data
- REQ-902 fixture requirement: created by this requirement under `harness/evals/fixtures/`.
- No credentials, emails, card numbers or addresses.

## Notes
- Candidate REQ-902 (unverified on the real page): a logged-in user sees the "Log out" link (or the account link) in the header instead of "Log in". It reads the header only, so no account data changes. The plan picks the final feature.
- The checks on the plan text (login pairing, no login step in the spec) are pattern checks and can miss wording variations; the plan states the exact patterns so the result stays deterministic.
- Independent of REQ-014 at runtime; if REQ-014 lands first, reuse its shared assertion helpers.
