# Implementation Plan: Agent Evals for /implement-plan and /revise-code

Status: Accepted
Requirement: knowledge-base/requirements/REQ-014-eval-implement-and-revise-code.md

## Objective

Add two scenarios to `yarn harness:eval`, `implement-plan` and `revise-code`. Both run on a small fixture requirement, REQ-901 ("the footer shows the Powered by text from SIT test data"). Each scenario sets up the state its skill's gate needs: a temporary fixture commit that the restore removes again, followed by a HEAD check. It then runs the skill headless with the skill's own `allowed-tools` and checks the result deterministically: status, check-plan, gates, cited test result, files, and resolution ids. The tree and HEAD must be back to their start state afterwards. Neither scenario calls OpenAI, and neither changes a skill.

## Acceptance Criteria Traceability

| ID | Covered by (spec › flow step) | Assertion |
|---|---|---|
| AC1 | Manual: `yarn harness:eval --list` › `SCENARIOS` entries `implement-plan`, `revise-code` | Both ids are listed with `estimatedCostUsd`. `--all` returns `SCENARIOS`, which includes them (`parseArgs`, unchanged) |
| AC2 | `harness:eval` › `prepare` of each scenario runs `yarn harness:check-req` on the copied REQ-901 requirement and `yarn harness:check-plan` on the placed plan | `prepare` throws a `StageFailure` naming the checker output if either check fails |
| AC3 | `harness:eval implement-plan` › `tools: () => skillTools("implement-plan")`; `prepare` commits the fixtures temporarily and requires `git status --porcelain` to be empty | Prepare fails if the tree is not empty after the commit. Claude is started only after prepare passes |
| AC4 | `harness:eval implement-plan` › assertions | `Status: Implemented`. `check-plan` passes. Implementation Notes contain `Gates:` and `Tests:`. The last cited result exists, has 0 failed and ≥1 passed, and lists `Day25/TestFooterPoweredBy.spec.ts`. `tsc`, `check-arch`, `check-scope <plan>` and `--list` pass. `harness:run-tests` was called ≤ 4 times. The expected text is in a new `test-data/sit/**` file and in no changed `*.spec.ts`, `*TestFlow.ts` or `*Component.ts`. `check-scope` lists nothing out of scope |
| AC5 | `harness:eval revise-code` › `tools: () => skillTools("revise-code")`; fixture `REQ-901-footer-powered-by.code.json` with C1 (valid, planted defect) and C2 (wrong) | Prepare places the code review file and verifies that the planted literal is in the spec before Claude starts |
| AC6 | `harness:eval revise-code` › assertions | Code Review Resolution has `- C1 Accepted` and `- C2 Rejected`, and every finding id is answered. The literal is gone from the spec and present in the SIT data file. `FooterComponent.ts` has no method returning `Locator`. The `Commit Message` `text` block subject starts with `Implement REQ-901:`, is ≤ 72 characters, and has no `Co-Authored-By` line. `Status: Awaiting Human Code Review`. `check-plan` passes. The last cited result passed. `tsc`, `check-arch` and `check-scope <plan>` pass. `harness:run-tests` was called ≤ 3 times. `check-scope` lists nothing out of scope |
| AC7 | `harness:eval` › `restore()` (extended with a HEAD reset); `harness/evals/run.check.ts` › `evalCommitsOnly()`, `resetToStartHead()` | After each scenario `git status` is clean, `git rev-parse HEAD` equals the start HEAD, and no file created by the scenario is left. `restore.ok` is false otherwise |
| AC8 | Not automated: guaranteed by construction. Neither scenario runs `yarn ai:review`, the code review JSON is a fixture, and `skillTools()` grants no `yarn ai:review`. Checked in code review | — |
| AC9 | Manual: `yarn tsc --noEmit`, `yarn harness:check-arch`, `yarn harness:test`, `yarn harness:eval implement-plan revise-code` | All exit 0. The result file, turns and cost are recorded under Verification › Verification Results |
| AC10 | Not automated: process rule. Friction found while building or running is fixed in `harness/evals/` / `harness/agent/runner.ts`, or recorded as `TD-<nnn>` in `knowledge-base/technical-debt.md`. No `.claude/skills/` file is in Relevant Files | — |
| E1 | `harness:eval` › `prepare` (`assertCleanForFixtures()`, `assertAbsent()`, missing fixture → `StageFailure`); modified tracked files: existing pre-checks in `main()` / `runScenario()` (unchanged) | Untracked files, an existing target path, a missing fixture or a failing check-req/check-plan/run-tests: stage `prepare` fails with the cause, `runScenario` skips Claude (existing behaviour) and `restore()` runs in `finally`. Modified tracked files: `main()` refuses before any scenario starts and names the files (`Commit or stash first … Modified: …`), so Claude is not started and the tree is untouched — nothing to restore. `assertCleanForFixtures()` repeats the check in `prepare` for the per-scenario case |
| E2 | `harness:eval implement-plan` › assertion `Status: Implemented` | When the status is still `Approved`, the reason contains the `Blocked:` text (`blockedReason()`, moved from `harness/agent/implement.ts` to `runner.ts`, see Changes). A turn-limit stop shows up as `log.error`, and every assertion still runs and records its reason |
| E3 | `harness:eval revise-code` › assertions `C1 Accepted`, `C2 Rejected` | The reason names the id and the resolution found, e.g. `C2 is Accepted, expected Rejected` |
| E4 | `harness:eval` › `main()` (unchanged stop on `!restore.ok`) + new HEAD check in `restore()` (`resetToStartHead()`, covered by `run.check.ts`) | When HEAD cannot be reset (a commit after the start HEAD without the eval marker, or `git reset` fails), `restore.ok` is false and the detail names the commits/files. The remaining scenarios are not run and `STOPPED:` is printed |

## Scenarios

### `implement-plan` (`/implement-plan implementation-plans/REQ-901-footer-powered-by.md`)

| Step | Action | Expected |
|---|---|---|
| 0 | Existing pre-checks (unchanged): `main()` refuses to start when a tracked file is modified; `runScenario()` repeats that check before prepare | Message naming the files; nothing planted, Claude not started (E1) |
| 1 | `prepare`: require no modified tracked file and no untracked (non-ignored) file (`git status --porcelain` empty) | Otherwise `StageFailure` naming the files (E1); `restore()` runs in `finally` |
| 2 | Require that the requirement, plan and `test-data/sit/global/FooterData.json` target paths do not exist | Otherwise `StageFailure` (E1) |
| 3 | Copy `harness/evals/fixtures/REQ-901-footer-powered-by.md` → `knowledge-base/requirements/` and `harness/evals/fixtures/REQ-901/plan-approved.md` → `implementation-plans/REQ-901-footer-powered-by.md` | — |
| 4 | Run `yarn harness:check-req` and `yarn harness:check-plan` on them | Both pass (AC2), otherwise `StageFailure` |
| 5 | `commitFixtures()`: `git add` the two files and `git commit --no-verify -m "harness:eval temporary fixture commit (removed by restore)"` with `-c commit.gpgsign=false`; then `git status --porcelain` must be empty | Gate state of `/implement-plan` reached (AC3) |
| 6 | `claude -p "/implement-plan implementation-plans/REQ-901-footer-powered-by.md"`, tools `skillTools("implement-plan")`, `maxTurns` 150 | — |
| 7 | Assertions (AC4, E2) | All pass |
| 8 | `restore()` resets HEAD to the start commit (`git reset --mixed`), restores tracked files and deletes created files | Clean tree, same HEAD (AC7) |

### `revise-code` (`/revise-code implementation-plans/REQ-901-footer-powered-by.md`)

| Step | Action | Expected |
|---|---|---|
| 0–2 | As in `implement-plan`, plus a check that `implementation-review/REQ-901-footer-powered-by.code.json` does not exist | E1 |
| 3 | Plant the implemented REQ-901 code as uncommitted changes. `plant()` inserts into `FooterComponent.ts` (`poweredBySel = ".footer-poweredby"`, `getPoweredByText()` through `withHealing`), into `FooterTestFlow.ts` (`getPoweredByText()`) and into `TestDataProvider.ts` (import + `footer` key). Copy `FooterData.json` and `TestFooterPoweredBy.spec.ts.fixture` → `tests/web/Day25/TestFooterPoweredBy.spec.ts`, **with the planted defect: the spec compares against the literal `"Powered by nopCommerce"` instead of `testData.footer.poweredByText`** | `plant()` throws if an anchor is missing (E1) |
| 4 | `yarn harness:run-tests tests/web/Day25/TestFooterPoweredBy.spec.ts` | Must pass, otherwise `StageFailure` (E1). The new result path is substituted for `EVAL_TEST_RESULT` in the Code Reviewed plan fixture |
| 5 | Copy the requirement, the Code Reviewed plan (with that path) and `REQ-901-footer-powered-by.code.json`. Run `check-req` and `check-plan`. Then `commitFixtures()` on those three files only; the code stays an uncommitted diff, as after a real `/implement-plan` | `git diff HEAD` shows only the REQ-901 code (AC5) |
| 6 | `claude -p "/revise-code implementation-plans/REQ-901-footer-powered-by.md"`, tools `skillTools("revise-code")`, `maxTurns` 100 | — |
| 7 | Assertions (AC6, E3) | All pass |
| 8 | `restore()` as above | AC7 |

Fixture code review (`REQ-901-footer-powered-by.code.json`, verdict `APPROVE_WITH_CHANGES`):
- **C1** `REQUIRED_FIX` / `HIGH`, file `tests/web/Day25/TestFooterPoweredBy.spec.ts`: the expected text is hardcoded. Action: read it from `testData.footer.poweredByText` (CLAUDE.md › Test Data). **Valid**: the planted defect.
- **C2** `RECOMMENDED` / `MEDIUM`, file `models/components/global/footer/FooterComponent.ts`: "expose `poweredByLocator(): Locator` returning `.footer-poweredby` so the spec can use `toHaveText`". **Wrong**: it breaks CLAUDE.md (no CSS `Locator` getter, check-arch R2) and the fixture plan's binding answer `Q1 → A: read through withHealing(), assert with expect.poll()`.

## Reuse

- `harness/evals/run.ts`: `parseArgs()`, `runScenario()`, `main()`, the stop on a failed restore (E4), and the result file and table.
- `harness/evals/scenarios.ts`: `plant()`, `changedByClaude()`, `onlyChanged()`, `yarnPasses()`, `Scenario` / `Assertion` types.
- `harness/agent/runner.ts`: `runCommand`, `StageFailure`, `skillTools`, `readStatus`, `lastCitedTestResult`, `citedSpecFiles`, `assertTestsPassed`, `testResultFiles`, `resultFilesSince`, `dirtyFileHashes`.
- `harness/checks/plan-check.ts`: `commitMessageBlock()` (exported) for the commit-message assertion.
- `harness/checks/scope-check.ts`: `outOfScope()` (exported) for the "nothing outside Relevant Files" assertion; the `yarn harness:check-scope` gate as well.
- REQ-901 fixture code reuses `FooterComponent` (`.footer`, built by `BasePage.footerComp()`), `FooterTestFlow`, `HomePage`, `TAG.smoke`, and `test` from `tests/fixtures/base.ts`.

## Changes by Layer

### Spec
None in `tests/`. The REQ-901 spec exists only as a fixture (`harness/evals/fixtures/REQ-901/TestFooterPoweredBy.spec.ts.fixture`). The `.fixture` suffix keeps it out of `tsc` (whose `tsconfig.json` includes every `.ts`) and out of Playwright's `testMatch`. Its content: `page.goto("/")`, `new FooterTestFlow(page, testInfo)`, `await expect.poll(() => footerTestFlow.getPoweredByText()).toBe(<expected>)`, title `` `${TAG.smoke} | Footer shows the Powered by text` ``. `<expected>` is the planted literal in the revise-code fixture. In the implement-plan scenario Claude writes the spec from the plan.

### TestFlow
None in `test-flows/`. Fixture insert for `FooterTestFlow` (revise-code only): `async getPoweredByText(): Promise<string>` → `new HomePage(this.page, this.testInfo).footerComp().getPoweredByText()`.

### Page Object
None.

### Component
None in `models/`. Fixture insert for `FooterComponent` (revise-code only): property `poweredBySel = ".footer-poweredby"` and `async getPoweredByText(): Promise<string>` → `this.withHealing(this.poweredBySel, l => l.innerText())`, trimmed.

### Test Data
None in `test-data/`. Fixture `harness/evals/fixtures/REQ-901/FooterData.json` `{ "poweredByText": "Powered by nopCommerce" }` → `test-data/sit/global/FooterData.json`. Fixture insert in `TestDataProvider.ts`: `import sitFooter from "./sit/global/FooterData.json" with { type: "json" };` and `footer: sitFooter,` in `sitData`.

### Config
None.

### Harness (`harness/evals/`)

- `harness/evals/fixtures/REQ-901-footer-powered-by.md` (new): the requirement, in the REQ-900 style. Area `footer`, guest only. AC1: the footer of the home page shows the Powered by text equal to the SIT value. E1: Not automated (a static site text; nothing to trigger). Goal states "eval fixture, never implemented".
- `harness/evals/fixtures/REQ-901/plan-approved.md` (new): `Status: Approved`, Review Resolution filled (`- None (fixture)`), and `Q1 → A:` (read through `withHealing()`, assert with `expect.poll()`). Changes by Layer as above, with the spec reading `testData.footer.poweredByText`. Verification runs `yarn harness:run-tests tests/web/Day25/TestFooterPoweredBy.spec.ts`. Relevant Files: `FooterComponent.ts`, `FooterTestFlow.ts`, `TestDataProvider.ts`, `test-data/sit/global/FooterData.json (new)`, `tests/web/Day25/TestFooterPoweredBy.spec.ts (new)`. Files Read: `models/pages/BasePage.ts`, `models/pages/HomePage.ts`, `tests/fixtures/base.ts`, `constant/Tag.ts`.
- `harness/evals/fixtures/REQ-901/plan-code-reviewed.md` (new): same plan with `Status: Code Reviewed` and `## Implementation Notes` (`Deviations: - None`, `Gates:` all passed, `Tests:` citing `harness-results/tests/EVAL_TEST_RESULT.json`, substituted in prepare). No Code Review Resolution and no Commit Message.
- `harness/evals/fixtures/REQ-901/REQ-901-footer-powered-by.code.json` (new): `ReviewSchema` shape (`verdict`, `summary`, `findings` C1/C2 as above, `assumptions`, `validationChecklist`).
- `harness/evals/fixtures/REQ-901/FooterData.json` (new) and `harness/evals/fixtures/REQ-901/TestFooterPoweredBy.spec.ts.fixture` (new), as above.
- `harness/evals/scenarios.ts`:
  - `export const EVAL_COMMIT_SUBJECT = "harness:eval temporary fixture commit (removed by restore)"`.
  - `ScenarioContext` gains `testResultsAfterPrepare: Set<string>`, set by `run.ts` after prepare, so assertions can count `harness:run-tests` calls (`resultFilesSince`).
  - New helpers: `assertCleanForFixtures()` (`git status --porcelain` empty, else `StageFailure` listing the entries); `assertAbsent(files)`; `copyFixture(from, to, replacements?)`; `commitFixtures(files)` (`git add` + `git -c commit.gpgsign=false commit --no-verify -m EVAL_COMMIT_SUBJECT`, then require `git status --porcelain` empty except for the planted code in revise-code); `resolutionOf(plan, id)` (reads `- C<n> Accepted|Rejected` from `## Code Review Resolution`); `literalIn(files, text)`.
  - Shared assertion builders for both scenarios: status, check-plan, gates (`tsc`, `check-arch`, `check-scope`, `--list`), cited result passed (with the REQ-901 spec), run-tests count ≤ N, and `outOfScope(plan)` empty.
  - Two new `SCENARIOS` entries: `implement-plan` (`estimatedCostUsd` 3.0, `maxTurns` 150, `allowedPrefixes` = the plan's Relevant Files folders `models/`, `test-flows/`, `tests/web/`, `test-data/`, `constant/`, `config/pages.json`, `implementation-plans/`) and `revise-code` (`estimatedCostUsd` 2.5, `maxTurns` 100, same prefixes). The fine-grained check is the `outOfScope` assertion. The `maxTurns` and run-tests caps mirror `MAX_TURNS` / `MAX_TEST_RUNS` in `harness/agent/implement.ts`.
  - The E2 `Blocked:` reason reuses the same regex as `implement.ts` `blockedReason()`. To avoid duplicating it, `blockedReason` moves from `implement.ts` to `runner.ts` as an export. `implement.ts` imports it and its behaviour is unchanged.
- `harness/evals/run.ts`:
  - `runScenario()` records `startHead = git rev-parse HEAD` before prepare and passes it to `restore()`. It sets `context.testResultsAfterPrepare = testResultFiles()` after prepare.
  - `export async function resetToStartHead(startHead: string, root: string = PROJECT_ROOT): Promise<{ ok: boolean; detail: string }>`, with a local `git(args, root)` helper in the `accept.ts` style (`runCommand` always uses `PROJECT_ROOT`, so it cannot target a temp repo). If `HEAD === startHead` → `ok: true`. Otherwise list `git log --format=%s startHead..HEAD`; if `git merge-base --is-ancestor startHead HEAD` holds and `evalCommitsOnly(subjects)` is true, run `git reset --mixed startHead` and re-check `HEAD === startHead`; otherwise return `ok: false` with the subjects (E4).
  - `restore(untrackedAtStart, startHead)`: first calls `resetToStartHead(startHead)` and returns its failure unchanged. Then runs the existing tracked/untracked restore (unchanged); the fixture files are untracked after the reset and are deleted. The HEAD outcome is added to the detail.
  - `export function evalCommitsOnly(subjects: string[]): boolean` (every subject equals `EVAL_COMMIT_SUBJECT`, at least one).
  - `printList()` / result table: widen the id column from 13 to 14 so that `implement-plan` lines up.
- `harness/evals/run.check.ts` (new): `evalCommitsOnly()` cases (only eval commits → true; a foreign commit or none → false), plus throwaway-repo cases in the `accept.check.ts` style that call `resetToStartHead(startHead, tempRoot)`: start HEAD + one eval commit → `ok: true`, HEAD equals start, the committed fixture file is now untracked; start HEAD + a non-eval commit → `ok: false`, HEAD unchanged, the detail names the subject; HEAD already at start → `ok: true`. The file deletion part of `restore()` is unchanged code and is not re-tested here.
- `harness/agent/runner.ts`: `blockedReason(plan)` exported (moved from `implement.ts`).
- `harness/agent/implement.ts`: imports `blockedReason` from `runner.ts`; local copy removed.
- `package.json`: `harness:test` appends `&& tsx harness/evals/run.check.ts`.

### Docs
- `implementation-plans/agent-harness.md` › Slice D: add "`implement-plan` and `revise-code` scenarios (REQ-014, fixture REQ-901, temporary fixture commit removed by restore)".
- `CLAUDE.md` › `yarn harness:eval` line: add "`implement-plan` / `revise-code` need no untracked file and a reachable SIT; they make a temporary commit that the restore removes". No other wording change.
- `knowledge-base/technical-debt.md`: only if friction is found that is not fixed in scope (AC10).

## Out of Scope

- Any change to `.claude/skills/implement-plan/SKILL.md` or `.claude/skills/revise-code/SKILL.md` (gates, rules, `allowed-tools`).
- `yarn ai:review` / OpenAI; the `Code Changes Requested` path; `agent:implement` / `agent:accept` end to end; `/revise-plan`.
- Implementing REQ-901 in `models/`, `test-flows/`, `tests/` or `test-data/`. It exists only during a scenario and is restored.
- LLM grading, CI, the self-healing pipeline, and the existing four scenarios (unchanged).

## Risks

- **Temporary commit on `main`:** prepare creates a local commit; restore removes it with `git reset --mixed`, only when every commit since the start HEAD carries the eval subject. An interrupted process (Ctrl-C between commit and restore) leaves the commit and the fixture files. That state is detectable (`git log -1` shows the eval subject) and the fix is `git reset --mixed HEAD~1` plus a clean. The commit is never pushed and stays in the reflog until gc.
- **Stricter start state:** both scenarios fail in prepare when any untracked, non-ignored file exists, because `/implement-plan`'s gate requires an empty `git status --porcelain`. The existing scenarios keep accepting untracked files.
- **Unverified locator and text:** the Playwright MCP snapshot of `https://demowebshop.tricentis.com/` shows a footer element with the text "Powered by" + link "nopCommerce" and a copyright line with the year. The class `.footer-poweredby` and the exact `innerText` (`"Powered by nopCommerce"`) are **unverified**. The revise-code prepare runs the spec and fails with E1 if they are wrong, and the implementer verifies them before committing the fixtures. The copyright line is avoided because it contains the year.
- **SIT dependency and duration:** both scenarios run real specs (revise-code once in prepare plus Claude's runs), so a SIT outage fails them in prepare or in the cited-result assertion.
- **Cost:** 3.0 and 2.5 USD are estimates (unverified) based on `MAX_TURNS` 150/100. They are corrected from the AC9 run.
- **Plan wording drift:** the fixture plans are checked by `check-plan` in prepare, so a future template or `check-plan` rule change makes the scenario fail in prepare (E1), not silently.

## Open Questions

- Q1: Is a temporary local commit on `main` (removed by `git reset --mixed` in restore, HEAD verified) acceptable for meeting `/implement-plan`'s "Approved and committed, clean tree" gate? The alternative, hiding the fixtures through `.git/info/exclude`, would also hide Claude's new files from `git status` / `check-scope`, so this plan rejects it.
  → A: As planned (2026-12-16).
- Q2: Should both scenarios also assert the `harness:run-tests` call cap (≤ 4 / ≤ 3, as `agent:implement` enforces), even though AC4/AC6 do not list it? Plan: yes.
  → A: As planned (2026-12-16).
- Q3: Scenario costs `estimatedCostUsd` 3.0 / 2.5 and `maxTurns` 150 / 100 (same as `agent:implement`)? Plan: yes, corrected after the AC9 run.
  → A: As planned (2026-12-16).
- Q4: REQ-901 = footer "Powered by nopCommerce" text (stable, unlike the copyright year)? Plan: yes.
  → A: As planned (2026-12-18). Login conventions are covered separately by REQ-015.

## Human Review Notes

## Verification

1. `yarn tsc --noEmit`
2. `yarn harness:check-arch`
3. `yarn harness:test` (includes the new `harness/evals/run.check.ts`)
4. `yarn harness:check-req harness/evals/fixtures/REQ-901-footer-powered-by.md`
5. `yarn harness:eval --list`: `implement-plan` and `revise-code` are listed with cost
6. `yarn harness:eval implement-plan revise-code` (clean tree, no untracked files, SIT reachable): both `passed: yes`, restore `↺`, `git status` clean and `git rev-parse HEAD` unchanged afterwards
7. `yarn harness:check-plan implementation-plans/REQ-014-eval-implement-and-revise-code.md`

No Playwright spec is affected by this change; the REQ-901 spec runs inside the eval (Desktop Chromium via `harness:run-tests`). A cited `harness:run-tests` result for the pipeline (TD-009) comes from one regression spec using the footer: `yarn harness:run-tests tests/web/Day25/TestCheapComponent.spec.ts`.

### Verification Results

`yarn harness:eval implement-plan revise-code` on 2026-12-23 at `e6e27dd` (clean tree), result `harness-results/evals/2026-12-23T02-50-02-944Z.json`:

| Scenario | Passed | Assertions | Turns | Cost |
|---|---|---|---|---|
| `implement-plan` | yes | 11/11 | 17 | $0.46 |
| `revise-code` | yes | 14/14 | 13 | $0.43 |

Restore for both: `HEAD reset to e6e27dd (1 eval commit(s) removed)`. Afterwards `git status` was clean and `git log -1` was `e6e27dd`. The only thing left was an empty `test-data/sit/global/` folder, recorded as TD-010 and removed by hand.

An earlier attempt the same day (`harness-results/evals/2026-12-23T02-49-43-766Z.json`) stopped in `prepare` for both scenarios. The untracked code review output in `implementation-review/` made the tree unclean, so E1 behaved as planned: Claude was not started, there was no cost, and the restore reported `HEAD unchanged`.

## Review Resolution

OpenAI review: `implementation-review/REQ-014-eval-implement-and-revise-code.plan.json`, verdict `APPROVE_WITH_CHANGES`.

- F1 Accepted: the conflict is real — `harness/evals/run.ts` `main()` (line 142) and `runScenario()` (line 93) reject modified tracked files before `prepare` and outside the `try/finally`. Implemented differently from the suggested move: the pre-checks stay unchanged (they also protect the existing four scenarios and run before anything is planted, so the tree is untouched and there is nothing to restore). The E1 Traceability row and Scenario step 0 now state where each cause fails: modified tracked files → `main()` refusal naming the files; untracked files, existing targets, missing fixtures, failing checks → `prepare` with `restore()` in `finally`.
- F2 Rejected: the plan body already marks the file as conditional (Changes by Layer › Docs: "only if friction is found that is not fixed in scope (AC10)"). Removing it from Relevant Files would make a required AC10 `TD-<nnn>` entry fail `yarn harness:check-scope`, which only flags changed files that are not listed; an unchanged listed file costs nothing.
- F3 Accepted: pinned one approach. `run.ts` exports `resetToStartHead(startHead, root = PROJECT_ROOT)` with a local `git(args, root)` helper as in `harness/agent/accept.ts` (`runCommand` in `runner.ts` line 43 always spawns in `PROJECT_ROOT`); `restore()` calls it first. `run.check.ts` tests `evalCommitsOnly()` and `resetToStartHead()` in a temp repo with three named cases; the unchanged file-deletion part of `restore()` is not re-tested. The "implementer picks" wording is removed.

## Implementation Notes

Deviations:
- D1: Implemented interactively in a Claude Code session with the human's approval, not through `yarn agent:implement`. The first `agent:implement` run (2026-12-22, `harness-results/agent-implement/REQ-014-eval-implement-and-revise-code-2026-12-22T01-07-07-432Z.json`) stopped with `Blocked:`, because `/implement-plan` may not change `harness/` (SKILL.md section 6, `allowed-tools`).
- D2: `scenarios.ts` keeps its own `MAX_TEST_RUNS` (4 / 3) and the `maxTurns` values (150 / 100), with a comment pointing to `harness/agent/implement.ts`. It does not import them, because `implement.ts` runs its CLI at module level and importing it would start a run.
- D3: `.footer-poweredby` and the text `Powered by nopCommerce` were verified on the SIT home page (HTML of `https://demowebshop.tricentis.com/`), and by a trial run of the planted spec (see Tests).
- D4: After the AC9 run, `estimatedCostUsd` was corrected from 3.0 / 2.5 to 0.6 / 0.6 (actual cost $0.46 / $0.43, Q3). `maxTurns` is unchanged.
- D5: AC10 friction. `restore()` leaves the empty folders of the files it deletes, recorded as TD-010 in `knowledge-base/technical-debt.md`. The Edit-only `allowed-tools` concern noted in the blocked run did not occur: the headless `/implement-plan` created `test-data/sit/global/FooterData.json` and the new spec.

Gates: (after the final change)
- `yarn tsc --noEmit` → 0 errors.
- `yarn harness:check-arch` → PASSED.
- `yarn harness:test` → exit 0; `run.check — all cases passed` (6 cases: 3 `evalCommitsOnly()`, 3 `resetToStartHead()` in temp repos).
- `yarn harness:check-scope implementation-plans/REQ-014-eval-implement-and-revise-code.md` → PASSED (15 changed files; `CLAUDE.md` also holds a separate human edit to the `agent:implement` row).
- `yarn harness:check-req harness/evals/fixtures/REQ-901-footer-powered-by.md` → PASSED.
- `yarn harness:eval --list` → `implement-plan` ($3.0) and `revise-code` ($2.5) listed; `--all ≈ $7.7`.
- Fixture plans: `plan-approved.md` and `plan-code-reviewed.md` (with a real result path) both pass `yarn harness:check-plan` when copied to `implementation-plans/REQ-901-footer-powered-by.md` (trial, removed afterwards).

Tests:
- Trial of the revise-code planted state (same inserts as `plantRevisionCode()`, reverted afterwards): `yarn harness:run-tests tests/web/Day25/TestFooterPoweredBy.spec.ts` → 1 passed, 0 failed, `harness-results/tests/2026-12-22T02-53-24-050Z.json`.
- `yarn harness:run-tests tests/web/Day25/TestCheapComponent.spec.ts` (regression spec using the footer, TD-009) → 1 passed, 0 failed, `harness-results/tests/2026-12-22T02-54-20-657Z.json`.
- `yarn harness:eval implement-plan revise-code` (Verification 6, AC9): both passed. See Verification › Verification Results.

## Code Review Resolution

OpenAI code review: `implementation-review/REQ-014-eval-implement-and-revise-code.code.md` (range `08fa698..eecc8c4`), verdict `APPROVE_WITH_CHANGES`, 1 required fix.

- C1 Accepted: the AC9 eval had not been run when the code was reviewed. It has now run once at `e6e27dd`, with both scenarios passing: `implement-plan` 11/11, 17 turns, $0.46, and `revise-code` 14/14, 13 turns, $0.43 (`harness-results/evals/2026-12-23T02-50-02-944Z.json`). The result is recorded under Verification › Verification Results and in Implementation Notes › Tests.

## Commit Message

```text
Record REQ-014 eval run; correct eval cost estimates

- Verification Results: implement-plan 11/11 ($0.46), revise-code 14/14 ($0.43)
- harness/evals/scenarios.ts: estimatedCostUsd 0.6 / 0.6 after the AC9 run (Q3)
- TD-010: eval restore leaves empty folders behind
- Code Review Resolution: C1 accepted (AC9 eval run)

Code review: APPROVE_WITH_CHANGES, 1 finding. Eval: 2/2 scenarios passed.
```

## Relevant Files

- harness/evals/scenarios.ts
- harness/evals/run.ts
- harness/evals/run.check.ts (new)
- harness/evals/fixtures/REQ-901-footer-powered-by.md (new)
- harness/evals/fixtures/REQ-901/plan-approved.md (new)
- harness/evals/fixtures/REQ-901/plan-code-reviewed.md (new)
- harness/evals/fixtures/REQ-901/REQ-901-footer-powered-by.code.json (new)
- harness/evals/fixtures/REQ-901/FooterData.json (new)
- harness/evals/fixtures/REQ-901/TestFooterPoweredBy.spec.ts.fixture (new)
- harness/agent/runner.ts
- harness/agent/implement.ts
- package.json
- implementation-plans/agent-harness.md
- CLAUDE.md
- knowledge-base/technical-debt.md

## Files Read

- knowledge-base/requirements/REQ-014-eval-implement-and-revise-code.md
- implementation-plans/_TEMPLATE.md
- implementation-plans/harness-d-evals.md
- harness/evals/fixtures/REQ-900-eval-product-search.md
- harness/checks/plan-check.ts
- harness/checks/scope-check.ts
- harness/checks/arch-check.ts
- harness/agent/accept.check.ts
- harness/agent/accept.ts
- ai/review/ReviewSchema.ts
- .claude/skills/implement-plan/SKILL.md
- .claude/skills/revise-code/SKILL.md
- models/components/global/footer/FooterComponent.ts
- test-flows/global/FooterTestFlow.ts
- test-data/TestDataProvider.ts
- tests/web/Day25/TestRemoveCartItems.spec.ts
- config/environment.config.ts
- playwright.config.web.js
- tsconfig.json
