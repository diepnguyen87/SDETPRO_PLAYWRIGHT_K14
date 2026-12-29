# Test Cases: <Area>

<!--
Rules
- One row per automated test. Never reuse or renumber an id.
- Steps, Test data and Expected: one short line each, separated by `<br>`. Expected numbers match the step numbers.
- A step with several expected results: a short lead line, then one result per indented line (`<br>&nbsp;&nbsp;&nbsp;&nbsp;- `). Never join results with `;`.
- Write what a person sees on the screen, not method names or selectors. Every Expected line can be judged pass or fail.
- Put what is common to all cases above the list, not in every row.
- Never write credentials, emails or card numbers: say where the tester finds them (e.g. "SIT login account from the environment file").
- Spec (path under tests/web/) and Test title (without the tag) must match the code exactly.
- When a TestFlow changes what it does or checks, update the matching row in the same change.
-->

- Environment: SIT, <base URL>
- Precondition (all cases): <state before step 1>

## Test Case List

| # | Summary | Steps | Test data | Expected |
|---|---|---|---|---|
| TC-<AREA>-001 | <Title> | 1. <action><br>2. <action> | <name>: <value><br><name>: <value> | 1. <visible result><br>2. <short lead>:<br>&nbsp;&nbsp;&nbsp;&nbsp;- <visible result><br>&nbsp;&nbsp;&nbsp;&nbsp;- <visible result> |

## Automation Mapping

| # | Spec | Test title | Suite | Requirement |
|---|---|---|---|---|
| TC-<AREA>-001 | `<spec path>` | `<test title>` | <Smoke or Regression> | <REQ-nnn (AC1, E1) or None> |
