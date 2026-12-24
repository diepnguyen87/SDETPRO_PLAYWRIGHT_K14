# REQ-902: Logged-in User Sees the Logged-in Header Links

## Metadata
- ID: REQ-902
- Area: header
- Source: manual
- Author: Claude

## Goal
Eval fixture for `yarn harness:eval` (copied to `knowledge-base/requirements/` for the scenario and deleted afterwards; never implemented). A logged-in user can tell from the header of the home page that they are logged in: it offers to log out and no longer offers to register or log in.

## Scope
### In Scope
- The links in the header of the home page for a logged-in user.
- One new spec file.

### Out of Scope
- The login form and its error messages.
- Logging out.
- The account link and account pages.
- Cart, wishlist and checkout.
- New pages, or any change to account data.
- Guest users.

## Preconditions
- The user has an account and is logged in.
- The user is on the home page.

## Actors
- Logged-in user.

## User Flow
1. The logged-in user opens the home page.
2. The user looks at the links in the header.

## Acceptance Criteria
- [ ] AC1: The header shows the "Log out" link.
- [ ] AC2: The header shows neither the "Register" link nor the "Log in" link.

## Expected Results
- The header shows the links of a logged-in user.
- No account data is changed.

## Error Cases
- None

## Test Data
- An existing account on SIT.

## Notes
- Fixture only: it is never implemented.
