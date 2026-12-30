# Implementation Plan: Remove One or Multiple Items from the Shopping Cart

Status: Awaiting Human Code Review
Requirement: knowledge-base/requirements/REQ-001-remove-cart-items.md

## Objective

Add a guest-cart removal spec in `tests/web/Day25/` that builds Build Your Own Computer configurations from `testData.standardComputer`, opens the cart from the header, removes one, several or all rows through the Remove checkbox + **Update shopping cart**, and verifies the remaining rows, header quantity, totals and the empty-cart state. The change reuses the existing build/cart flow in `OrderTestFlow` and the existing `ShoppingCartPage` / `CartItemRowComponent`, adding only the missing cart-removal steps and read methods.

## Acceptance Criteria Traceability

| ID | Covered by (spec › flow step) | Assertion |
|---|---|---|
| AC1 | `Remove single item from cart` and `Remove one of two items from cart` › `OrderTestFlow.removeCartItemsAndVerify([0])` | `const beforeCount = (await shoppingCartPage.cartItemRowCompList()).length` captured before removal, then `expect.poll(() => shoppingCartPage.getCartItemRowCount()).toBe(beforeCount - 1)` |
| AC2 | `Remove one of two items from cart`, `Remove multiple items from cart` › `OrderTestFlow.removeCartItemsAndVerify()` | `expect(afterSnapshots).toEqual(remainingSnapshots)` (product name, attributes, unit price, quantity, row total) |
| AC3 | `Remove multiple items from cart` › `OrderTestFlow.removeCartItemsAndVerify([0, 1])` | `expect.poll(() => shoppingCartPage.getCartItemRowCount()).toBe(1)` |
| AC4 | `Remove one of two items from cart`, `Remove multiple items from cart` › `OrderTestFlow.removeCartItemsAndVerify()` | `expect.poll(() => headerComp().getCartQty()).toBe(sum of remaining quantities)` |
| AC5 | `Remove one of two items from cart`, `Remove multiple items from cart` › `OrderTestFlow.removeCartItemsAndVerify()` | `expect(subTotal).toBeCloseTo(sum of remaining row totals, 2)` and `expect(subTotal + shipping + tax).toBeCloseTo(total, 2)` |
| AC6 | `Remove single item from cart`, `Keep items when Update is not clicked, then remove all` › `OrderTestFlow.verifyEmptyShoppingCart()` | `expect(await shoppingCartPage.getEmptyCartMessage()).toEqual(shoppingCartData.emptyCartMessage)`; `expect.poll(getCartItemRowCount).toBe(0)`; `expect(updateCartBtn()).toBeHidden()` |
| AC7 | `Remove single item from cart`, `Keep items when Update is not clicked, then remove all` › `OrderTestFlow.verifyEmptyShoppingCart()` | `expect.poll(() => headerComp().getShoppingCartLinkText()).toEqual(shoppingCartData.emptyCartHeaderText)` (`Shopping cart (0)`) |
| AC8 | `Remove one of two items from cart`, `Remove multiple items from cart` › `OrderTestFlow.removeCartItemsAndVerify()` | `expect(afterAttributes).not.toContain(removedAttributes)` per removed row; removed row total excluded from Sub-Total (AC5 check) |
| AC9 | `Remove one of two items from cart` › `OrderTestFlow.removeCartItemsAndVerify()` | `expect(await row.hasRemoveButton()).toBe(false)` for every remaining row |
| E1 | `Keep items when Update is not clicked, then remove all` › `OrderTestFlow.selectRemoveWithoutUpdateAndVerify([0])` | `expect.poll(() => row.isRemoveSelected()).toBe(false)` after reopening the cart; `expect.poll(getCartItemRowCount).toBe(2)`; snapshots unchanged; header quantity unchanged |
| E2 | `Remove single item from cart`, `Keep items when Update is not clicked, then remove all` › `OrderTestFlow.verifyEmptyShoppingCart()` | `expect.poll(getCartItemRowCount).toBe(0)` (no Remove checkbox) and `expect(updateCartBtn()).toBeHidden()` |
| E3 | `Cart stays unchanged when the update request fails` › `OrderTestFlow.removeCartItemsWithFailedUpdateAndVerify([0])` | after reopening the cart: `expect.poll(getCartItemRowCount).toBe(before)`; snapshots unchanged; `expect.poll(getCartQty).toBe(before)`; Sub-Total unchanged |

## Scenarios

All tests run as guest: each test gets a fresh browser context, so the cart starts empty (requirement precondition). Each test starts with `page.goto("/build-your-own-computer")`, creates `OrderTestFlow(page, StandardComputerComponent, undefined, <data subset>, testInfo)`, calls `buildComputerDetailListAndAddToCart()` (which already asserts the header quantity grows by 1 per add) and `navigateToShoppingCartPage()`. Tag: `TAG.regression`.

1. `${TAG.regression} | Remove single item from cart` — data `standardComputer.slice(0, 1)`
   - `removeCartItemsAndVerify([0])` → row disappears, flow calls `verifyEmptyShoppingCart()`: empty message shown, no rows, no Update button, header `(0)`.
2. `${TAG.regression} | Remove one of two items from cart` — data `standardComputer.slice(0, 2)`
   - `removeCartItemsAndVerify([0])` → 1 row left, equal to the second row's snapshot; removed attributes absent; header = remaining quantity; Sub-Total = remaining row total; Sub-Total + Shipping + Tax = Total; no Remove button in the row.
3. `${TAG.regression} | Remove multiple items from cart` — data `standardComputer` (3 entries)
   - `removeCartItemsAndVerify([0, 1])` → 1 row left (third configuration) with the same checks as scenario 2.
4. `${TAG.regression} | Keep items when Update is not clicked, then remove all` — data `standardComputer.slice(0, 2)`
   - `selectRemoveWithoutUpdateAndVerify([0])` → reopen the cart from the header; checkbox is unchecked, both rows and header quantity unchanged (E1).
   - `removeCartItemsAndVerify([0, 1])` → empty-cart state (AC6, AC7, E2).
5. `${TAG.regression} | Cart stays unchanged when the update request fails` — data `standardComputer.slice(0, 2)`
   - `removeCartItemsWithFailedUpdateAndVerify([0])` → the next Update request is aborted, the cart is reopened from the header; both rows, header quantity and Sub-Total are unchanged (E3).

## Reuse

- `tests/fixtures/base.ts` — `test` (self-healing guard).
- `constant/Tag.ts` — `TAG.regression`.
- `test-data/TestDataProvider.ts` — `testData.standardComputer` (`test-data/sit/StandardComputer.json`, 3 entries; subsets via `slice()` in the spec).
- `models/components/computer/StandardComputerComponent.ts` — passed to `OrderTestFlow`.
- `test-flows/computer/OrderTestFlow.ts` — constructor, `buildComputerDetailListAndAddToCart()`.
- `test-flows/BaseFlow.ts` — `navigateToShoppingCartPage()`.
- `models/pages/ShoppingCartPage.ts` — `cartItemRowCompList()`, `totalComp()`, `headerComp()` (from `BasePage`), `updateCartBtnName`.
- `models/components/cart/CartItemRowComponent.ts` — `selectRemove()`, `getProductUnitPrice()`, `getQuantity()`, `getProductSubTotal()`.
- `models/components/cart/TotalComponent.ts` — `priceCategories()` (`Sub-Total:`, `Shipping:`, `Tax:`, `Total:`).
- `models/components/global/header/HeaderComponent.ts` — `getCartQty()`.
- `config/pages.json` — `/cart` → `ShoppingCartPage` already registered (needed by `ensureLoaded()`).

## Changes by Layer

### Spec
- `tests/web/Day25/TestRemoveCartItems.spec.ts` (new) — the five scenarios above. Imports `test` from `../../fixtures/base.js`, `TAG`, `testData`, `StandardComputerComponent`, `OrderTestFlow`. Only `page.goto()` and flow calls; assertions live in the flow steps, matching `TestStandardComponent.spec.ts`.

### TestFlow
`test-flows/computer/OrderTestFlow.ts` (extend; it already owns build + cart steps):
- Private type `CartItemSnapshot = { name: string; attributes: string; unitPrice: number; quantity: number; subTotal: number }` and private `snapshotCartItems(rows: CartItemRowComponent[]): Promise<CartItemSnapshot[]>`.
- `public async removeCartItemsAndVerify(rowIndexes: number[]): Promise<void>` — snapshot rows, `selectRemove()` on each index, `shoppingCartPage.clickOnUpdateCartBtn()`, `expect.poll(() => shoppingCartPage.getCartItemRowCount()).toBe(remaining)` (retries until the postback reload has removed the rows, since the URL stays `/cart`). If no rows remain → `verifyEmptyShoppingCart()`. Otherwise: compare remaining snapshots (AC2), removed attributes absent (AC8), `hasRemoveButton()` false per row (AC9), `expect.poll(getCartQty)` = sum of remaining quantities (AC4), `priceCategories()` Sub-Total = sum of remaining row totals and Sub-Total + Shipping + Tax = Total via `toBeCloseTo(…, 2)` (AC5).
- `public async selectRemoveWithoutUpdateAndVerify(rowIndexes: number[]): Promise<void>` — snapshot + header quantity, `selectRemove()` on each index, `navigateToShoppingCartPage()`, `expect.poll(() => rows[i].isRemoveSelected()).toBe(false)` (reload done, selection discarded), row count, snapshots and header quantity unchanged (E1).
- `public async verifyEmptyShoppingCart(): Promise<void>` — empty message equals `testData.shoppingCart.emptyCartMessage`, `expect.poll(getCartItemRowCount).toBe(0)`, `updateCartBtn()` hidden, `expect.poll(getShoppingCartLinkText).toEqual(testData.shoppingCart.emptyCartHeaderText)` (AC6, AC7, E2).
- `public async removeCartItemsWithFailedUpdateAndVerify(rowIndexes: number[]): Promise<void>` — snapshot rows, header quantity and Sub-Total; `selectRemove()` on each index; `shoppingCartPage.submitUpdateCartWithFailedRequest()`; `navigateToShoppingCartPage()` (fresh server state); row count, snapshots, header quantity and Sub-Total unchanged (E3). No raw Playwright API in the flow — interception lives in the page.

### Page Object
`models/pages/ShoppingCartPage.ts`:
- `private readonly emptyCartMessageSel = ".order-summary-content"` (confirmed on the live empty `/cart`: element text `Your Shopping Cart is empty!`).
- `public async getCartItemRowCount(): Promise<number>` → `ensureLoaded()`, then `this.withHealing(CartItemRowComponent.selectorValue, l => l.count())` (H1: no CSS `Locator` getter; reuses the row component's root selector instead of duplicating it). `count()` does not auto-wait, so every caller asserts with `expect.poll()`.
- `public updateCartBtn(): Locator` → `this.page.getByRole("button", { name: this.updateCartBtnName })`.
- `public async clickOnUpdateCartBtn(): Promise<void>` → `await this.updateCartBtn().click()`; `removeAllItems()` calls it instead of its inline locator (same behaviour).
- `public async getEmptyCartMessage(): Promise<string>` → `(await this.withHealing(this.emptyCartMessageSel, l => l.innerText())).trim()`.
- `private readonly updateCartRequestUrl = "**/cart"` (the cart form posts to `/cart`: `<form action="/cart" method="post">` in `artifacts/**/dom.html`).
- `public async submitUpdateCartWithFailedRequest(): Promise<void>` — simulates the removal failure for E3 (human decision Q3: interception is allowed, encapsulated in the page). In order: `ensureLoaded()`; `this.page.route(this.updateCartRequestUrl, route => route.request().method() === "POST" ? route.abort("failed") : route.fallback(), { times: 1 })`; `await Promise.all([this.page.waitForEvent("requestfailed", request => request.method() === "POST"), this.updateCartBtn().click()])` so the step continues only once the POST has really failed, without swallowing other errors; `this.page.unroute(this.updateCartRequestUrl)`; `this.page.goBack()` to leave the browser error page; `ensureLoaded()`.
- New async public methods call `await this.ensureLoaded()` first (page reached by the header link). Existing methods are left unchanged.

### Component
`models/components/cart/CartItemRowComponent.ts`:
- `private productNameSel = ".product-name"`, `private attributesSel = ".attributes"` (from `artifacts/**/dom.html`: `<a class="product-name">`, `<div class="attributes">`). All rows share the name `Build your own computer`, so `attributes` is what identifies a row.
- `private removeBtnName = /remove/i`.
- `public async getProductName(): Promise<string>` and `public async getAttributes(): Promise<string>` — `withHealing(sel, l => l.innerText())`, trimmed.
- `public async isRemoveSelected(): Promise<boolean>` → `this.componentLocator.getByRole("checkbox").isChecked()`.
- `public async hasRemoveButton(): Promise<boolean>` → `(await this.componentLocator.getByRole("button", { name: this.removeBtnName }).count()) > 0`.

`models/components/global/header/HeaderComponent.ts`:
- `public async getShoppingCartLinkText(): Promise<string>` → `withHealing(this.shoppingCartLinkSel, l => l.innerText())` with whitespace collapsed (`.replace(/\s+/g, " ").trim()`), reusing the existing `shoppingCartLinkSel` (AC7).

### Test Data
- `test-data/sit/cart/ShoppingCartData.json` (new) — `{ "emptyCartMessage": "Your Shopping Cart is empty!", "emptyCartHeaderText": "Shopping cart (0)" }`.
- `test-data/TestDataProvider.ts` — import `sitShoppingCart` and register it as `shoppingCart` in `sitData` (UAT stays `undefined`).

### Config
- None (`/cart` already in `config/pages.json`).

## Out of Scope

- Changing quantity, discount codes, other add-to-cart flows, checkout after removal (per requirement).
- Logged-in removal (requirement allows guest; the account cart would need `clearShoppingCart()` cleanup).
- Refactoring `cartItemRowCompList()`, `verifyShoppingCart()` or the `waitForTimeout()` calls in `buildComputerDetailAndAddToCart()`.

## Risks

- `cartItemRowCompList()` uses `locator.all()`, which does not auto-wait; new methods call `ensureLoaded()` first and the flow waits with `expect.poll(getCartItemRowCount)` after Update, before reading rows again.
- Row components from `.all()` are `nth()` locators; after the postback they point to the new DOM order, so the flow re-reads the row list after Update instead of reusing the old components.
- Each scenario builds 1–3 computers (≈1 s fixed wait per build in the existing flow), so the spec adds runtime; tagged `@Regression`, not `@Smoke`.
- E3: an aborted form POST leaves the browser on an error page; `submitUpdateCartWithFailedRequest()` synchronises on the `requestfailed` event instead of tolerating a click error; if the click itself rejects on the aborted navigation in Chromium, handle it inside this page method only and confirm when implementing.
- `getShoppingCartLinkText()` depends on the rendered whitespace between `Shopping cart` and `(0)`; it is normalised before comparing.
- Floating-point sums of prices use `toBeCloseTo(…, 2)` rather than `toEqual`.
- Row counts are read through `withHealing()` (`getCartItemRowCount()`); `count()` never throws, so a wrong row selector shows up as a failed `expect.poll()` (assertion healing in `base.ts`), not as action healing. Only the `getByRole` locator `updateCartBtn()` is asserted directly, which CLAUDE.md allows.

## Open Questions

- Q1: Should the removal steps live in `OrderTestFlow` (planned, it already owns build + cart verification) or in a new `CartTestFlow`? A new flow would need the build steps moved or duplicated.
  → A: Keep the removal steps in `OrderTestFlow`.
- Q2: Tag for the new spec — `TAG.regression` (planned) or `TAG.smoke`?
  → A: `TAG.regression`.
- Q3: E3 is planned as Not automated. Is request interception acceptable in a flow for this case, or does it stay manual?
  → A: Request interception is accepted so that E3 is automated.
- Q4: AC4 asserts the numeric header quantity via `getCartQty()`; is that enough for AC7, or should the exact header text `Shopping cart (0)` be asserted (would need a new header read method)?
  → A: Assert the exact header text `Shopping cart (0)` (as written in the requirement).

## Human Review Notes

- H1: Replace the CSS Locator getter `ShoppingCartPage.cartItemRows()` (`this.page.locator(CartItemRowComponent.selectorValue)`) with a withHealing wait/read method per CLAUDE.md (Components: never expose a CSS/XPath locator through a getter) and update every assertion that uses it.

## Verification

1. `yarn tsc --noEmit` → 0 errors.
2. `yarn playwright test --list --config=playwright.config.web.js` → the five new tests are listed; `TestDataProvider` loads with the new `shoppingCart` key (no TypeScript or runtime load error).
3. `yarn playwright test tests/web/Day25/TestRemoveCartItems.spec.ts --config=playwright.config.web.js` (Desktop Chromium) → 5 passed.
4. Regression on touched code: `yarn playwright test tests/web/Day25/TestStandardComponent.spec.ts tests/web/Day25/TestComponentWithLogin.spec.ts --config=playwright.config.web.js` → pass (uses `verifyShoppingCart()` and `removeAllItems()` / `clearShoppingCart()`).

## Review Resolution

OpenAI review: `implementation-review/REQ-001-remove-cart-items.plan.md` (APPROVE_WITH_CHANGES, 4 required fixes).

- F1 Accepted: E3 is now one page method, `ShoppingCartPage.submitUpdateCartWithFailedRequest()`, which waits for the `requestfailed` event of the POST together with the click, then unroutes and goes back to the cart. No try/catch in the flow, because swallowing errors there could hide real failures.
- F2 Rejected: UAT has no dataset yet. `dataSets.uat` is `undefined`, `test-data/uat/` only has `sample.json`, and `TestData` is derived from `sitData`. The `/add-test-data` skill says not to create or register UAT files, and existing keys (e.g. `orderCompleted`) follow the same rule. `test-data/uat/cart/ShoppingCartData.json` is added when UAT is activated.
- F3 Accepted: AC1 captures `beforeCount` from `cartItemRowCompList()` before removal and asserts `toHaveCount(beforeCount - 1)`.
- F4 Accepted: Verification step 2 now says `TestDataProvider` must load with the new `shoppingCart` key (no TypeScript or runtime load error).
- H1 Done: `ShoppingCartPage.cartItemRows(): Locator` is replaced by `getCartItemRowCount(): Promise<number>` (`ensureLoaded()`, then `withHealing(CartItemRowComponent.selectorValue, l => l.count())`). Every row-count assertion (AC1, AC3, AC6, E1, E2, E3, `removeCartItemsAndVerify`, `verifyEmptyShoppingCart`) now uses `expect.poll(() => shoppingCartPage.getCartItemRowCount()).toBe(n)`; Risks updated. `updateCartBtn()` stays a getter because it is a `getByRole` locator.

## Implementation Notes

Deviations:
- D1: `submitUpdateCartWithFailedRequest()` waits for the main frame's `framenavigated` event (the commit of the browser error page) together with `requestfailed` and the click. In run 1, `requestfailed` fired before Chromium committed `chrome-error://chromewebdata/`, so `goBack()` raced with the frame swap and failed with `Protocol error (Page.getNavigationHistory): Not attached to an active page` (`harness-results/tests/2026-11-17T08-37-32-004Z.json`).
- D2: `submitUpdateCartWithFailedRequest()` does not call `ensureLoaded()` after `goBack()`. The form POSTs to `/cart` from `/cart`, a same-URL navigation, so the error page replaces the `/cart` history entry. `goBack()` therefore lands on the page before the cart (`/build-your-own-computer` in the spec), and waiting for `/cart` timed out after 30 s in run 2 (`harness-results/tests/2026-11-17T08-40-32-478Z.json`; error-context snapshot showed the build page). `reload()` was not used because it would re-send the POST without the route and really remove the rows. The flow then reopens the cart from the header, as planned, and `getCartItemRowCount()` waits for `/cart`. A comment on the method explains this.
- D3: `removeCartItemsWithFailedUpdateAndVerify()` also polls `isRemoveSelected()` to `false` for the selected rows after reopening the cart, using the same signal as E1. This confirms the unchanged checks read a freshly loaded cart, not the page from before the failure.
- D4: `verifyEmptyShoppingCart()` polls `getCartItemRowCount()` to `0` before it reads the empty-cart message, so the message is read after the postback reload. The plan listed the message check first.

Gates: (last run, after the final fix)
- `yarn tsc --noEmit` → 0 errors.
- `yarn harness:check-arch` → PASSED (5 files, 0 baselined violations).
- `yarn harness:check-scope implementation-plans/REQ-001-remove-cart-items.md` → PASSED (7 changed files, all in Relevant Files).
- `yarn playwright test --list --config=playwright.config.web.js` → 70 tests in 14 files; the 5 new tests are listed and `TestDataProvider` loads with `shoppingCart`.

Tests: `yarn harness:run-tests tests/web/Day25/TestRemoveCartItems.spec.ts tests/web/Day25/TestStandardComponent.spec.ts tests/web/Day25/TestComponentWithLogin.spec.ts` (Desktop Chromium, self-healing disabled). Final run: 10 passed, 0 failed (2.6 min), `harness-results/tests/2026-11-17T08-44-13-122Z.json`:
- `TestRemoveCartItems.spec.ts`: `Remove single item from cart` passed (7.7s), `Remove one of two items from cart` passed (8.6s), `Remove multiple items from cart` passed (12.1s), `Keep items when Update is not clicked, then remove all` passed (9.3s), `Cart stays unchanged when the update request fails` passed (10.3s).
- `TestStandardComponent.spec.ts`: `Test Credit Card Checkout` passed (21.7s), `Test Cash On Delivery Checkout` passed (21.0s), `Test Check Money Order Checkout` passed (21.5s).
- `TestComponentWithLogin.spec.ts`: `Test Standard Component With Login` passed (19.4s), `Test Cheap Component With Login` passed (19.1s).
- Earlier runs: run 1 (`2026-11-17T08-37-32-004Z.json`) had 9 passed, 1 failed (E3, see D1). Run 2 (`2026-11-17T08-40-32-478Z.json`) had 9 passed, 1 failed (E3, see D2).

## Code Review Resolution

OpenAI code review: `implementation-review/REQ-001-remove-cart-items.code.md` (APPROVE_WITH_CHANGES, 1 required fix).

- C1 Rejected: `ShoppingCartPage.cartItemRowCompList()` is existing code (added in `93dddfb`, last touched in `5515f36`), and this change does not modify it (`git diff HEAD -- models/pages/ShoppingCartPage.ts` shows no change to the method). The approved plan names it under Reuse and lists "Refactoring `cartItemRowCompList()`" under Out of Scope. Its `.all()` behaviour is also listed under Risks, together with the mitigation: `ensureLoaded()` runs first, and `expect.poll(getCartItemRowCount)` runs before rows are read again. The approved plan is binding, so the refactor is not made here. `yarn harness:check-arch` does not flag `.all()` (no R1 violation and no baseline entry). The suggested `count()` + `nth(i)` rewrite would also affect the existing callers `removeAllItems()` / `clearShoppingCart()` and `verifyShoppingCart()`. If the human wants it, it belongs in a separate requirement or plan.

## Commit Message

```text
Implement REQ-001: Remove One or Multiple Items from the Shopping Cart

Requirement: requirements/REQ-001-remove-cart-items.md

Changes:
- Spec: tests/web/Day25/TestRemoveCartItems.spec.ts (new)
- TestFlow: test-flows/computer/OrderTestFlow.ts — removeCartItemsAndVerify(), selectRemoveWithoutUpdateAndVerify(), verifyEmptyShoppingCart(), removeCartItemsWithFailedUpdateAndVerify()
- Page Object: models/pages/ShoppingCartPage.ts — getCartItemRowCount(), updateCartBtn(), clickOnUpdateCartBtn(), getEmptyCartMessage(), submitUpdateCartWithFailedRequest()
- Component: models/components/cart/CartItemRowComponent.ts — getProductName(), getAttributes(), isRemoveSelected(), hasRemoveButton(); models/components/global/header/HeaderComponent.ts — getShoppingCartLinkText()
- Test Data: test-data/TestDataProvider.ts; test-data/sit/cart/ShoppingCartData.json (new)

Plan review: APPROVE_WITH_CHANGES, 4 finding(s). Code review: APPROVE_WITH_CHANGES, 1 finding(s).
Tests: 10/10 passed (harness-results/tests/2026-11-17T09-52-29-786Z.json, self-healing disabled).
```

## Relevant Files

- knowledge-base/requirements/REQ-001-remove-cart-items.md
- tests/web/Day25/TestStandardComponent.spec.ts
- tests/web/Day25/TestComponentWithLogin.spec.ts
- tests/web/Day25/TestRemoveCartItems.spec.ts (new)
- tests/fixtures/base.ts
- constant/Tag.ts
- test-flows/BaseFlow.ts
- test-flows/computer/OrderTestFlow.ts
- models/pages/BasePage.ts
- models/pages/ShoppingCartPage.ts
- models/components/cart/CartItemRowComponent.ts
- models/components/cart/TotalComponent.ts
- models/components/global/header/HeaderComponent.ts
- config/pages.json
- test-data/TestDataProvider.ts
- test-data/sit/StandardComputer.json
- test-data/sit/cart/ShoppingCartData.json (new)
