# Implementation Plan: Footer Shows the Powered By Text

Status: Code Reviewed
Requirement: knowledge-base/requirements/REQ-901-footer-powered-by.md

## Objective

Eval fixture (never implemented for real). Add one smoke spec that opens the home page as a guest and checks that the footer shows the Powered by text from SIT test data. The text is read through a new `FooterComponent` method (via `withHealing()`) and a new `FooterTestFlow` method.

## Acceptance Criteria Traceability

| ID | Covered by (spec › flow step) | Assertion |
|---|---|---|
| AC1 | `Footer shows the Powered by text` › `FooterTestFlow.getPoweredByText()` | `expect.poll(() => footerTestFlow.getPoweredByText()).toBe(testData.footer.poweredByText)` |
| E1 | `Footer shows the Powered by text` › same step | `expect.poll` fails with the expected and the received text when they differ |

## Scenarios

### `${TAG.smoke} | Footer shows the Powered by text` (`tests/web/Day25/TestFooterPoweredBy.spec.ts`)

| Step | Action | Expected |
|---|---|---|
| 1 | `page.goto("/")` | Home page |
| 2 | `new FooterTestFlow(page, testInfo).getPoweredByText()` | The trimmed text of `.footer-poweredby` |
| 3 | `expect.poll(...).toBe(testData.footer.poweredByText)` | Equal to `Powered by nopCommerce` from `test-data/sit/global/FooterData.json` |

## Reuse

- `FooterComponent` (`.footer`), built by `BasePage.footerComp()`.
- `FooterTestFlow` and `HomePage`.
- `test` / `expect` from `tests/fixtures/base.ts`, `TAG.smoke` from `constant/Tag.ts`, `testData` from `test-data/TestDataProvider.ts`.

## Changes by Layer

### Spec
- `tests/web/Day25/TestFooterPoweredBy.spec.ts` (new): imports `test` and `expect` from `../../fixtures/base.js`. One test titled `` `${TAG.smoke} | Footer shows the Powered by text` ``: `page.goto("/")`, `new FooterTestFlow(page, testInfo)`, then `await expect.poll(() => footerTestFlow.getPoweredByText()).toBe(testData.footer.poweredByText)`.

### TestFlow
- `test-flows/global/FooterTestFlow.ts`: add `async getPoweredByText(): Promise<string>` returning `new HomePage(this.page, this.testInfo).footerComp().getPoweredByText()`.

### Page Object
None.

### Component
- `models/components/global/footer/FooterComponent.ts`: add the class property `poweredBySel = ".footer-poweredby"` and `async getPoweredByText(): Promise<string>` returning `(await this.withHealing(this.poweredBySel, locator => locator.innerText())).trim()`.

### Test Data
- `test-data/sit/global/FooterData.json` (new): `{ "poweredByText": "Powered by nopCommerce" }`.
- `test-data/TestDataProvider.ts`: `import sitFooter from "./sit/global/FooterData.json" with { type: "json" };` and `footer: sitFooter,` in `sitData`.

### Config
None.

## Out of Scope

- The footer link columns, the copyright line and any other footer content.
- Existing footer methods and specs (unchanged).

## Risks

- The text comes from the live SIT site; a site change fails the spec.

## Open Questions

- Q1: Read the text through a `Locator` getter or through `withHealing()`?
  → A: Read through `withHealing()` and assert with `expect.poll()`; no `Locator` getter (CLAUDE.md, check-arch R2).

## Human Review Notes

## Verification

1. `yarn tsc --noEmit`
2. `yarn harness:check-arch`
3. `yarn harness:check-scope implementation-plans/REQ-901-footer-powered-by.md`
4. `yarn playwright test --list --config=playwright.config.web.js`
5. `yarn harness:run-tests tests/web/Day25/TestFooterPoweredBy.spec.ts` (Desktop Chromium)

The change only adds methods and data; no existing method changes, so no other spec needs to run.

## Review Resolution

- None (fixture).

## Implementation Notes

Deviations:
- None

Gates:
- `yarn tsc --noEmit` → 0 errors.
- `yarn harness:check-arch` → PASSED.
- `yarn harness:check-scope implementation-plans/REQ-901-footer-powered-by.md` → PASSED.
- `yarn playwright test --list --config=playwright.config.web.js` → the new test is listed.

Tests: `yarn harness:run-tests tests/web/Day25/TestFooterPoweredBy.spec.ts` (Desktop Chromium, self-healing disabled). 1 passed, 0 failed, `harness-results/tests/EVAL_TEST_RESULT.json`.

## Relevant Files

- models/components/global/footer/FooterComponent.ts
- test-flows/global/FooterTestFlow.ts
- test-data/TestDataProvider.ts
- test-data/sit/global/FooterData.json (new)
- tests/web/Day25/TestFooterPoweredBy.spec.ts (new)

## Files Read

- models/pages/BasePage.ts
- models/pages/HomePage.ts
- tests/fixtures/base.ts
- constant/Tag.ts
