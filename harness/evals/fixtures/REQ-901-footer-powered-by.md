# REQ-901: Footer Shows the Powered By Text

## Metadata
- ID: REQ-901
- Area: footer
- Source: manual
- Author: Claude

## Goal
Eval fixture for `yarn harness:eval implement-plan` and `revise-code` (copied to `knowledge-base/requirements/` for the scenario and removed afterwards; never implemented). A guest on the home page sees the "Powered by" text in the footer, so the shop credits the platform it runs on.

## Scope
### In Scope
- The Powered by text in the footer of the home page, as a guest.

### Out of Scope
- The footer link columns and their links.
- The copyright line (it contains the year).
- Logged-in users.

## Preconditions
- The guest is on the home page.

## Actors
- Guest user.

## User Flow
1. The guest opens the home page.
2. The system shows the footer with the Powered by text.

## Acceptance Criteria
- [ ] AC1: The footer of the home page shows the Powered by text, equal to the value in SIT test data.

## Expected Results
- The footer shows the Powered by text.

## Error Cases
- E1: When the Powered by text is missing or differs, the test fails with the expected and the actual text.

## Test Data
- Powered by text (from SIT test data).

## Notes
- Fixture only: the scenarios check that `/implement-plan` implements its Approved plan and that `/revise-code` answers a fixed code review.
