---
name: write-testcase
description: Write or update the manual test cases of an implementation plan in knowledge-base/test-cases/<area>.md, after the plan is revised and before the human reviews it (Status Awaiting Human Review). Use when asked to write, update or regenerate test cases for a plan.
allowed-tools: Read, Grep, Glob, Edit(implementation-plans/**), Edit(knowledge-base/test-cases/**), Bash(yarn harness:check-plan *), Bash(yarn testcases:export)
---

# Write the Manual Test Cases of a Plan

Input: a plan path, e.g. `implementation-plans/REQ-001-remove-cart-items.md`.
Output: the plan's test cases in `knowledge-base/test-cases/<area>.md`, listed in the plan's *Relevant Files*.

This skill may run headless (`claude -p`). **Never stop to ask the user.** Edit only the test case files and the plan's file lists (*Relevant Files*, *Files Read*); never change the plan's `Status:` or any other section, and add no test case section to the plan.

## 1. Gate
Read the plan's `Status:` line. Anything but `Awaiting Human Review` → stop and report.

When the plan neither adds, changes nor removes a test in `tests/web/`, nor changes what a flow does or checks for an existing test: go to section 4 (rows of an earlier version of this plan may be obsolete), then report that no test case is needed.

## 2. Read the context
- The plan (including `Human Review Notes` and `Review Resolution`: apply every note about the test cases), its requirement (`Requirement:` line) and `knowledge-base/test-cases/_TEMPLATE.md` (rules and format).
- The area file `knowledge-base/test-cases/<area>.md` (`Area:` of the requirement) and any other area file with a row for a test the plan changes.
- The existing flows, components and `test-data/` files the planned tests use, so that steps, data and messages are the real ones. Never guess a message: quote it from the plan, the requirement, the test data or the code.

## 3. Write the rows
- Create the area file from `_TEMPLATE.md` when the area has none.
- One row per planned test in both tables. New ids continue after the highest one in the file. `Spec`, `Test title` and `Suite` are the ones in the plan; `Requirement` is `REQ-<nnn> (<AC/E ids>)`, the ids the plan's Traceability gives that test.
- A planned change to an existing test updates its row and keeps its id.
- When the file already has rows for this plan, update them; never add a second row for the same test.

## 4. Remove obsolete rows
- Remove the rows of this requirement whose test is neither in the plan nor in the code, and the rows of tests the plan deletes.
- Never touch a row of a test this plan does not change.

## 5. Update Relevant Files
List every test case file that differs from the committed version in the plan's *Relevant Files* **without** `(new)`: it already exists when the plan is checked. Remove it from *Files Read* if it is there. Drop the entry of a test case file the plan no longer changes.

## 6. Validate
Run `yarn harness:check-plan <plan>` and `yarn testcases:export` (tests not in the code yet are exported as `Planned`). Fix the test cases and *Relevant Files* until both pass.

## 7. Report
The test case file, the ids added, updated and removed, and anything the human should look at closely.
