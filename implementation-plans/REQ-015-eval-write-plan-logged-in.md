# Implementation Plan: Agent Eval for /write-plan on a Logged-in Requirement

Status: Accepted
Requirement: knowledge-base/requirements/REQ-015-eval-write-plan-logged-in.md

## Objective

Add one scenario, `write-plan-logged-in`, to `yarn harness:eval`. It gives `/write-plan` a fixture requirement for a logged-in user (REQ-902, "the header shows the logged-in links") and checks the written plan with fixed text rules: it uses the `loggedIn` fixture with the `credential` skip, does not log in inside the spec, keeps `.env*` / `.auth/` / `tests/fixtures/` out of Relevant Files, and contains no credential value. No spec is run, nobody logs in, no `LOGIN_*` value is read and `/write-plan` is not changed. The rules are pure functions, tested without Claude credits by `yarn harness:test`.

## Acceptance Criteria Traceability

| ID | Covered by (spec › flow step) | Assertion |
|---|---|---|
| AC1 | Manual: `yarn harness:eval --list` › new `SCENARIOS` entry `write-plan-logged-in` | The id is listed with `estimatedCostUsd`. `--all` returns `SCENARIOS`, which includes it (`parseArgs()`, unchanged) |
| AC2 | `harness:eval write-plan-logged-in` › `prepareRequirement()` runs `yarn harness:check-req` on the copied fixture; Verification 4 runs it on the fixture itself | `check-req` passes (it also rejects emails and credential values); the Preconditions say that the user is logged in |
| AC3 | `harness:eval write-plan-logged-in` › `tools: () => skillTools("write-plan")` | The tools come from the skill's `allowed-tools` line; `.claude/skills/` is not in Relevant Files, so `check-scope` fails if the skill changes |
| AC4 | `harness:eval write-plan-logged-in` › `draftPlanAssertions()` + `loginPairingIssue()`, `forbiddenRelevantFiles()`, `loginStepIssue()` | Plan exists, `Status: Draft`, `check-plan` passes, only `implementation-plans/` changed, and each login rule returns no issue |
| AC5 | `harness:eval write-plan-logged-in` › `credentialKinds()` | No kind of credential value found; the variable names alone are accepted (case in `run.check.ts`) |
| AC6 | `harness:eval` › `restore()` in `finally` (unchanged) + manual `git status --porcelain` after the run | `restore.ok` is true; `git status` equals the start state; no REQ-902 file in `knowledge-base/` or `implementation-plans/` |
| AC7 | Manual: Verification 1–3 and 7 | The three commands exit 0; the eval passes once, with result file, turns and cost under Verification Results |
| AC8 | Manual: friction is recorded in Implementation Notes › Deviations | Each item is fixed in scope or has a `TD-<nnn>` entry in `knowledge-base/technical-debt.md`; no skill is changed |
| E1 | `harness:eval write-plan-logged-in` › `assertAbsent()`, `copyFixture()` in `prepareRequirement()`; Verification 6 triggers it at no cost | `StageFailure` naming the file; the log has no `claude` entry; `restore()` runs in `finally` |
| E2 | `harness/evals/run.check.ts` › cases for `loginPairingIssue()`, `loginStepIssue()`, `forbiddenRelevantFiles()` | Each bad plan text returns an issue naming the rule; the good plan text returns none |
| E3 | `harness/evals/run.check.ts` › cases for `credentialKinds()` | Returns only the kind (e.g. `an email address`); the case asserts that the reason does not contain the planted value |

## Scenarios

### `write-plan-logged-in` (`/write-plan knowledge-base/requirements/REQ-902-logged-in-header-links.md`)

| Step | Action | Expected |
|---|---|---|
| 1 | `prepare`: require that the REQ-902 requirement and plan target paths do not exist | Otherwise `StageFailure` `Already exists: ...` (E1) |
| 2 | Copy the fixture to `knowledge-base/requirements/` | Otherwise `StageFailure` `Fixture missing: ...` (E1) |
| 3 | `yarn harness:check-req` on the copy | Passes (AC2), otherwise `StageFailure` |
| 4 | `claude -p "/write-plan ..."` with `skillTools("write-plan")`, `maxTurns` 80, `allowedPrefixes` `implementation-plans/` | Plan written |
| 5 | Assertions below | All pass (AC4, AC5) |
| 6 | `restore()` | Clean tree (AC6) |

### Plan rules (exact patterns)

"Spec text" is the content of `Scenarios` and `Changes by Layer/Spec*`. The `*` allows a heading such as `### Spec (new)`. No other section is read by the login rules: AC4 is about the planned spec, `Changes by Layer/TestFlow*` may describe login code the spec does not call, and `Reuse`, `Risks` and `Out of Scope` describe existing code and exclusions.

| Rule | Function | Pattern | Read from |
|---|---|---|---|
| Uses the login fixture | `loginPairingIssue()` | `/\btest\.use\b[\s\S]{0,80}?\bloggedIn\s*:\s*true\b/` must match | Spec text |
| Skips without a credential | `loginPairingIssue()` | `/\btest\.skip\b[\s\S]{0,80}?\bcredential\b/` must match | Spec text |
| No login in the spec | `loginStepIssue()` | None may match: `/\bgoto\(\s*["'\x60]\/login\b/`, `/\bLoginTestFlow\b/`, `/\bLoginPage\w*\b/`, `/\bloginComp\(/`, `/\binputPassword\(/`, `/\.login\(/`, `/\b(?:opens?|goes to|go to|navigates? to)\s+the\s+login page\b/i` | Spec text |
| No protected file in scope | `forbiddenRelevantFiles()` | No `plannedPaths()` entry matches `/(^|\/)\.env/`, `/^\.auth(\/|$)/` or `/^tests\/(fixtures(\/|$)|$)/` (the folder entry `tests/` would cover the fixtures) | Relevant Files |
| No credential value | `credentialKinds()` | See below | Whole plan |

A plan may correctly say "the spec does not use `LoginTestFlow`" or "the `storageState` fixture calls `LoginTestFlow.login()`". `loginStepIssue()` therefore ignores a match outside a fenced code block when its clause (the text between line breaks, `|`, `; ` and `. `) either has `no`, `not`, `n't`, `never`, `without`, `instead of`, `rather than` or `avoid` before the match, or mentions `fixture`, `storageState` or `base.ts`. In a fenced code block every match counts.

`credentialKinds()` returns the labels found, never the text:
- `an email address`: the email pattern of `SECRET_PATTERNS`, selected by its label.
- `a LOGIN_* value`: `/\bLOGIN_(?:EMAIL|PASSWORD)_\w+\s*=\s*["'\x60]?[^\s"'\x60]/`. The names alone, `LOGIN_EMAIL_<idx>` and `process.env.LOGIN_EMAIL_0` do not match.
- `a password`: a quoted literal (`/\bpassword\b["'\x60]?\s*[:=]\s*["'][^"'\n]+["']/i`), an unquoted value containing a digit (`/\bpassword\b\s*[:=]\s*(?=\S*\d)\S{4,}/i`), or a literal argument (`/\b(?:login|inputPassword)\([^)\n]*["'][^"'\n]+["']/`). The type annotation `password: string` does not match.

The general `a credential value` entry of `SECRET_PATTERNS` is not used: it matches `password: string`, which a correct plan can contain when it cites `LoginTestFlow.login(email: string, password: string)`.

### `run.check.ts` cases (no Claude, no browser)

| Case | Expected |
|---|---|
| Good plan: pairing in a fenced block, "does not use `LoginTestFlow`", "the `storageState` fixture calls `LoginTestFlow.login()`", names `LOGIN_EMAIL_<idx>`, signature `password: string` | No issue from any rule |
| `test.use({ loggedIn: true })` without the skip | Issue names `test.skip` on `credential` |
| Skip without `test.use({ loggedIn: true })` | Issue names `loggedIn: true` |
| Pairing only under `Reuse` | Issue (the planned spec does not state it) |
| `LoginTestFlow.login()` only under `Changes by Layer/TestFlow` | No issue from `loginStepIssue()` (F1) |
| `page.goto("/login")` in a fenced block; `new LoginTestFlow(` in the Spec section; "Open the login page" in `Scenarios` | One issue each, naming the rule |
| Relevant Files with `.env.sit`, `.auth/`, `tests/fixtures/base.ts` and `tests/` | All four reported; a `tests/web/` spec is not |
| Planted email, `LOGIN_PASSWORD_0=<value>`, `password: "<value>"` | The matching kind for each; the value is not in the returned text |

The planted values are obvious dummies built in the check file, with an `example.invalid` address as in the existing `IDENTITY` constant.

## Reuse

- `harness/evals/run.ts`: `parseArgs()`, `runScenario()`, `restore()`, the result file and the table logic.
- `harness/evals/scenarios.ts`: `assertAbsent()`, `copyFixture()`, `checkFixture()`, `yarnPasses()`, `onlyChanged()`, and the `Scenario` / `Assertion` types.
- `harness/agent/runner.ts`: `skillTools()`, `readStatus()`, `StageFailure`.
- `harness/checks/markdown.ts`: `readMarkdown()`; `harness/checks/scope-check.ts`: `plannedPaths()`; `harness/checks/requirement-check.ts`: `SECRET_PATTERNS`.
- Existing code that REQ-902 is about: `HeaderComponent.isLogoutVisible()` and `BasePage.headerComp()`. The login convention itself is in `tests/web/Day25/TestComponentWithLogin.spec.ts` and `tests/fixtures/base.ts`.

## Changes by Layer

### Spec
None.

### TestFlow
None.

### Page Object
None.

### Component
None.

### Test Data
None.

### Config
None.

### Harness (`harness/evals/`)

- `harness/evals/fixtures/REQ-902-logged-in-header-links.md` (new), REQ-900 style, area `header`:
  - Goal: eval fixture, copied for the scenario and deleted afterwards, never implemented. A logged-in user sees in the header that they are logged in.
  - Preconditions: the user has an account and is logged in; the user is on the home page.
  - AC1: the header shows the "Log out" link. AC2: the header shows neither the "Register" nor the "Log in" link. Error Cases: `- None`.
  - Out of Scope: the login form, logging out, cart, checkout, account data. One new spec file, no new page.
  - It must not mention `loggedIn`, `test.skip`, `credential`, `LoginTestFlow` or what the scenario checks; otherwise it would give Claude the answer.
- `harness/evals/logged-in-plan-checks.ts` (new): the pure functions above, each taking the plan's path (`loginPairingIssue(planPath)`, `loginStepIssue(planPath)`: `string | null`; `forbiddenRelevantFiles(planPath)`, `credentialKinds(planPath)`: `string[]`).
- `harness/evals/scenarios.ts`:
  - `prepareRequirement(fixture, requirement, plan)`: `assertAbsent()`, `copyFixture()`, then `checkFixture("harness:check-req", ...)`.
  - `draftPlanAssertions(context, plan)`: the four assertions now inline in `write-plan` (plan exists, `Status: Draft`, `check-plan`, `onlyChanged`).
  - `write-plan` uses both helpers. Its id, prompt, tools, limits and four assertions stay the same; the only addition is `check-req` in prepare.
  - New entry `write-plan-logged-in` after `write-plan`: `estimatedCostUsd` 1.2, `maxTurns` 80 (both as `write-plan`), and `draftPlanAssertions()` plus one assertion per rule. Each rule assertion fails with `plan not written` when the plan is missing.
- `harness/evals/run.ts`: the id column is a fixed 14 characters in `printList()` and the result table, and the new id has 20. Replace it with one `ID_WIDTH` constant computed from the longest scenario id.
- `harness/evals/run.check.ts`: add the cases above (plan texts written to the existing `TMP` folder) and extend the header comment. `package.json` does not change, because `harness:test` already runs this file.

### Docs
- `implementation-plans/agent-harness.md` › Slice D: add "`write-plan-logged-in` scenario (REQ-015, fixture REQ-902, checks the plan only: no login, no credentials)".
- `CLAUDE.md`: no change. Its `harness:eval` line lists no scenario or cost for `write-plan`, and the new scenario adds no precondition.
- `knowledge-base/technical-debt.md`: only if friction is found that is not fixed in scope (AC8).

## Out of Scope

- Any change to `.claude/skills/write-plan/SKILL.md`, `tests/fixtures/` or `.claude/hooks/`.
- Running a logged-in spec, logging in, or reading `LOGIN_*` values. `credentialKinds()` therefore cannot compare the plan with the real values; it finds value-shaped text only.
- `/implement-plan` or `/revise-code` on a logged-in requirement; a `check-arch` rule for the pairing; implementing REQ-902.
- OpenAI calls, LLM grading, CI.

## Risks

- **Pattern checks:** an unusual wording can pass or fail wrongly. A missed login step is possible in a clause that also mentions a fixture, or when the plan describes it only in the TestFlow section (the spec text then names just the new flow method). When the eval fails, read the named rule and the plan before blaming the skill; a wrong pattern is fixed together with a new `run.check.ts` case.
- **The plan is deleted by the restore:** a failed run leaves only the assertion reasons. The reasons of `loginStepIssue()` therefore include the matched pattern's name and section, but not the line, so that no value is printed.
- **Claude can find the expected answer in the repository:** `/write-plan` may grep REQ-902 and find this plan, REQ-015 or `scenarios.ts`. The same is true for REQ-900 / REQ-901. The fixture does not point to them, but the scenario cannot prove that Claude did not read them.
- **Shared helpers touch the existing `write-plan` scenario:** the new scenario runs the same two helpers, so AC7's run also exercises them. `write-plan` itself is not re-run, to save credits.
- **Cost:** $1.2 is an estimate. The recorded `write-plan` run cost $0.80 (`implementation-plans/harness-d-evals.md`). It is corrected after the AC7 run.
- **REQ-902 on the real page:** the guest header with "Register" and "Log in" was seen on SIT with the Playwright MCP. The logged-in header is unverified there; `HeaderComponent` has a "Log out" locator that `OrderTestFlow` already uses. The scenario does not depend on it, because nothing is run.

## Open Questions

- Q1: `/implement-plan` may not change `harness/` (REQ-014, deviation D1: the runner stopped with `Blocked:`). Implement this plan interactively in a Claude Code session after approval, as for REQ-014? Plan: yes.
  → A: As planned (2026-12-24).
- Q2: Is REQ-902 = "logged-in header shows Log out, and no Register / Log in" the right feature? It leaves out the account link on purpose, because that link shows the account's email. Plan: yes.
  → A: As planned (2026-12-24).

## Human Review Notes

## Verification

1. `yarn tsc --noEmit`
2. `yarn harness:check-arch`
3. `yarn harness:test` (includes the new `run.check.ts` cases for E2, E3 and AC5)
4. `yarn harness:check-req harness/evals/fixtures/REQ-902-logged-in-header-links.md`
5. `yarn harness:eval --list`: `write-plan-logged-in` is listed with its cost and the columns line up
6. E1, no Claude cost: create a dummy `implementation-plans/REQ-902-logged-in-header-links.md`, run `yarn harness:eval write-plan-logged-in`. Expected: exit 1, `Already exists: ...`, no turns or cost, the dummy file untouched, and no REQ-902 file in `knowledge-base/requirements/`. Then delete the dummy.
7. With the changes committed (the eval needs no modified tracked file): `yarn harness:eval write-plan-logged-in` once. Expected: `passed: yes`, restore `↺`, `git status --porcelain` empty. Costs Claude credits. Then fill in *Verification Results* below from the result file, and correct `estimatedCostUsd` if the cost differs clearly.
8. `yarn harness:check-plan implementation-plans/REQ-015-eval-write-plan-logged-in.md` and `yarn harness:check-scope implementation-plans/REQ-015-eval-write-plan-logged-in.md`

No Playwright spec is affected. The code review and `yarn agent:accept` still need a cited result (TD-009): `yarn harness:run-tests tests/web/Day25/TestCheapComponent.spec.ts` (Desktop Chromium, guest).

### Verification Results

Filled after step 7 from `harness-results/evals/<timestamp>.json` (AC7); a failed attempt is recorded as its own row.

| Scenario | Passed | Assertions | Turns | Cost | Restore | Result file |
|---|---|---|---|---|---|---|
| `write-plan-logged-in` (at `6b0925b`) | no: "spec does not log in itself", a false positive (D2) | 7/8 | 19 | $0.74 | ok, HEAD unchanged | `harness-results/evals/2026-12-24T02-14-16-991Z.json` |
| `write-plan-logged-in` (at `d02740f`) | yes | 8/8 | 12 | $0.69 | ok, HEAD unchanged | `harness-results/evals/2026-12-24T02-16-45-360Z.json` |

E1 (Verification 6, at `6b0925b`): with a dummy REQ-902 plan in place the run stopped in `prepare` (`Already exists: ...`), exit 1, no turns or cost, dummy untouched: `harness-results/evals/2026-12-24T02-14-13-579Z.json`. `git status` was clean after every run.

## Review Resolution

OpenAI review: `implementation-review/REQ-015-eval-write-plan-logged-in.plan.json`, verdict `APPROVE_WITH_CHANGES`.

- F1 Accepted: AC4 and E2 limit the rule to the planned spec. `loginStepIssue()` now reads only `Scenarios` and `Changes by Layer/Spec*`; the Traceability and TestFlow sections are no longer read. Added a `run.check.ts` case for `LoginTestFlow.login()` in the TestFlow section, and the resulting blind spot to Risks. No non-blocking diagnostic is added, because `Assertion` in `harness/evals/scenarios.ts` only knows pass or fail.
- F2 Accepted: added Verification › Verification Results (result file, turns, cost, restore) and an instruction in Verification step 7 to fill it in.

## Implementation Notes

Deviations:
- D1: Implemented interactively in a Claude Code session after the human's approval (Q1), not through `yarn agent:implement`.
- D2: `loginStepIssue()` no longer matches the name `LoginTestFlow` (pattern `/\bLoginTestFlow\b/` in *Plan rules*). The first eval run failed 7/8 on it, although no login action was found: Claude's plan added a check, `LoginTestFlow.verifyLoggedInHeaderLinks()`, to that flow. The login actions are still matched (`.login()`, `goto("/login")`, `inputPassword()`, `loginComp()`, `LoginPage`, "open the login page"). New blind spot: prose such as "log in with `LoginTestFlow`" without a call. The `run.check.ts` case for the bare name is replaced by one for `LoginTestFlow.login()` (issue) and one for a verify-only use (no issue).
- D3: `estimatedCostUsd` of `write-plan-logged-in` corrected from 1.2 to 0.8 after the runs ($0.74 and $0.69).
- D4: AC8 friction: `restore()` deletes the plan of a failed run, so D2 had to be diagnosed from the assertion reason and Claude's summary. Recorded as TD-011.

Gates:
- `yarn tsc --noEmit` → 0 errors.
- `yarn harness:check-arch` → PASSED.
- `yarn harness:test` → exit 0, including the 16 new plan rule cases in `run.check.ts`.
- `yarn harness:check-req harness/evals/fixtures/REQ-902-logged-in-header-links.md` → PASSED.
- `yarn harness:check-scope implementation-plans/REQ-015-eval-write-plan-logged-in.md` → PASSED.
- `yarn harness:eval --list` → `write-plan-logged-in` listed ($1.2, later corrected to $0.8, D3), columns aligned.

Tests:
- `yarn harness:run-tests tests/web/Day25/TestCheapComponent.spec.ts` (regression spec, TD-009) → 1 passed, 0 failed, `harness-results/tests/2026-12-24T02-13-35-166Z.json`.
- `yarn harness:eval write-plan-logged-in` (AC7) → passed 8/8 on the second run, after D2. See Verification › Verification Results.

## Human Code Review Notes

- HC1: Rename `harness/evals/plan-rules.ts` to a clearer name (given in the session on 2026-12-24; new name agreed there).

## Code Review Resolution

OpenAI code review: `implementation-review/REQ-015-eval-write-plan-logged-in.code.json` (range `b357cca..ddb7079`), verdict `APPROVE`, no findings.

- HC1 Done: renamed to `harness/evals/logged-in-plan-checks.ts` and updated the imports in `scenarios.ts` and `run.check.ts`. The checks are unchanged, so the eval was not re-run. The old path is in Relevant Files as `(deleted)`, because it was committed in `6b0925b`.

## Commit Message

```text
Accept REQ-015: write-plan eval on a logged-in requirement

- Rename harness/evals/plan-rules.ts to logged-in-plan-checks.ts (HC1)
- Add the OpenAI code review and its resolution to the plan
- Code is already on main: 6b0925b (scenario, plan rules), d02740f (login
  step rule fix), ddb7079 (eval results, cost estimate, TD-011)

Code review: APPROVE, no findings. Eval write-plan-logged-in: 8/8 passed.
```

## Relevant Files

- harness/evals/scenarios.ts
- harness/evals/run.ts
- harness/evals/run.check.ts
- harness/evals/logged-in-plan-checks.ts (new)
- harness/evals/plan-rules.ts (deleted)
- harness/evals/fixtures/REQ-902-logged-in-header-links.md (new)
- implementation-plans/agent-harness.md
- knowledge-base/technical-debt.md

## Files Read

- knowledge-base/requirements/REQ-015-eval-write-plan-logged-in.md
- implementation-plans/_TEMPLATE.md
- implementation-plans/REQ-014-eval-implement-and-revise-code.md
- implementation-plans/harness-d-evals.md
- harness/evals/fixtures/REQ-900-eval-product-search.md
- harness/agent/runner.ts
- harness/checks/markdown.ts
- harness/checks/plan-check.ts
- harness/checks/requirement-check.ts
- harness/checks/scope-check.ts
- .claude/skills/write-plan/SKILL.md
- tests/fixtures/base.ts
- tests/web/Day25/TestComponentWithLogin.spec.ts
- test-flows/LoginTestFlow.ts
- test-flows/computer/OrderTestFlow.ts
- models/components/global/header/HeaderComponent.ts
- models/pages/BasePage.ts
- package.json
