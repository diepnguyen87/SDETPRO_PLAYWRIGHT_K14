# Test Cases: Cart

- Environment: SIT, https://demowebshop.tricentis.com
- Precondition (all cases): guest, header shows `Shopping cart (0)`
- Add a PC: open `/build-your-own-computer`, untick all Software, select the options, click **Add to cart** next to Qty. Each add shows "The product has been added to your shopping cart" and raises the header quantity by 1.
- Test data order: Processor / RAM / HDD / OS / Software

## Test Case List

| # | Summary | Steps | Test data | Expected |
|---|---|---|---|---|
| TC-CART-001 | Remove single item from cart | 1. Add PC1<br>2. Open Shopping cart from the header<br>3. Tick Remove on row 1, click Update shopping cart | PC1: 2.2 GHz Intel / 2 GB / 320 GB / Ubuntu / Microsoft Office | 1. Header: `Shopping cart (1)`<br>2. Cart has 1 row<br>3. Cart is empty:<br>&nbsp;&nbsp;&nbsp;&nbsp;- "Your Shopping Cart is empty!"<br>&nbsp;&nbsp;&nbsp;&nbsp;- No Update shopping cart button<br>&nbsp;&nbsp;&nbsp;&nbsp;- Header: `Shopping cart (0)` |
| TC-CART-002 | Remove one of two items from cart | 1. Add PC1, PC2<br>2. Open Shopping cart, note the row values<br>3. Tick Remove on row 1, click Update shopping cart<br>4. Check the totals | PC1: 2.2 GHz Intel / 2 GB / 320 GB / Ubuntu / Microsoft Office<br>PC2: 2.5 GHz Intel / 4GB / 400 GB / Windows 7 / Acrobat Reader | 1. Header: `Shopping cart (2)`<br>2. Cart has 2 rows<br>3. Only PC2 remains:<br>&nbsp;&nbsp;&nbsp;&nbsp;- Values unchanged<br>&nbsp;&nbsp;&nbsp;&nbsp;- No Remove button on the row (checkbox only)<br>&nbsp;&nbsp;&nbsp;&nbsp;- Header: `Shopping cart (1)`<br>4. Totals are correct:<br>&nbsp;&nbsp;&nbsp;&nbsp;- Sub-Total = PC2 row total<br>&nbsp;&nbsp;&nbsp;&nbsp;- Sub-Total + Shipping + Tax = Total |
| TC-CART-003 | Remove multiple items from cart | 1. Add PC1, PC2, PC3<br>2. Open Shopping cart, note the row values<br>3. Tick Remove on rows 1 and 2, click Update shopping cart<br>4. Check the totals | PC1: 2.2 GHz Intel / 2 GB / 320 GB / Ubuntu / Microsoft Office<br>PC2: 2.5 GHz Intel / 4GB / 400 GB / Windows 7 / Acrobat Reader<br>PC3: 2.5 GHz Intel / 8GB / 400 GB / Windows 10 / Total Commander | 1. Header: `Shopping cart (3)`<br>2. Cart has 3 rows<br>3. Only PC3 remains:<br>&nbsp;&nbsp;&nbsp;&nbsp;- Values unchanged<br>&nbsp;&nbsp;&nbsp;&nbsp;- No Remove button on the row (checkbox only)<br>&nbsp;&nbsp;&nbsp;&nbsp;- Header: `Shopping cart (1)`<br>4. Totals are correct:<br>&nbsp;&nbsp;&nbsp;&nbsp;- Sub-Total = PC3 row total<br>&nbsp;&nbsp;&nbsp;&nbsp;- Sub-Total + Shipping + Tax = Total |
| TC-CART-004 | Keep items when Update is not clicked, then remove all | 1. Add PC1, PC2<br>2. Open Shopping cart, note the row values<br>3. Tick Remove on row 1, do not click Update; click Shopping cart in the header<br>4. Tick Remove on both rows, click Update shopping cart | PC1: 2.2 GHz Intel / 2 GB / 320 GB / Ubuntu / Microsoft Office<br>PC2: 2.5 GHz Intel / 4GB / 400 GB / Windows 7 / Acrobat Reader | 1. Header: `Shopping cart (2)`<br>2. Cart has 2 rows<br>3. Both rows remain:<br>&nbsp;&nbsp;&nbsp;&nbsp;- Values unchanged<br>&nbsp;&nbsp;&nbsp;&nbsp;- Row 1 is unticked<br>&nbsp;&nbsp;&nbsp;&nbsp;- Header: `Shopping cart (2)`<br>4. Cart is empty:<br>&nbsp;&nbsp;&nbsp;&nbsp;- "Your Shopping Cart is empty!"<br>&nbsp;&nbsp;&nbsp;&nbsp;- No Update shopping cart button<br>&nbsp;&nbsp;&nbsp;&nbsp;- Header: `Shopping cart (0)` |
| TC-CART-005 | Cart stays unchanged when the update request fails | 1. Add PC1, PC2<br>2. Open Shopping cart, note the row values and Sub-Total<br>3. Tick Remove on row 1<br>4. Chrome DevTools > Network: select Offline, click Update shopping cart<br>5. Select No throttling, open `/build-your-own-computer`, click Shopping cart in the header | PC1: 2.2 GHz Intel / 2 GB / 320 GB / Ubuntu / Microsoft Office<br>PC2: 2.5 GHz Intel / 4GB / 400 GB / Windows 7 / Acrobat Reader | 1. Header: `Shopping cart (2)`<br>2. Cart has 2 rows<br>3. Row 1 is ticked<br>4. Browser shows its offline error page<br>5. Both rows remain:<br>&nbsp;&nbsp;&nbsp;&nbsp;- Values and Sub-Total unchanged<br>&nbsp;&nbsp;&nbsp;&nbsp;- Row 1 is unticked<br>&nbsp;&nbsp;&nbsp;&nbsp;- Header: `Shopping cart (2)` |

## Automation Mapping

| # | Spec | Test title | Suite | Requirement |
|---|---|---|---|---|
| TC-CART-001 | `Day25/TestRemoveCartItems.spec.ts` | `Remove single item from cart` | Regression | REQ-001 (AC1, AC6, AC7, E2) |
| TC-CART-002 | `Day25/TestRemoveCartItems.spec.ts` | `Remove one of two items from cart` | Regression | REQ-001 (AC1, AC2, AC4, AC5, AC8, AC9) |
| TC-CART-003 | `Day25/TestRemoveCartItems.spec.ts` | `Remove multiple items from cart` | Regression | REQ-001 (AC2, AC3, AC4, AC5, AC8) |
| TC-CART-004 | `Day25/TestRemoveCartItems.spec.ts` | `Keep items when Update is not clicked, then remove all` | Regression | REQ-001 (AC3, AC6, AC7, E1, E2) |
| TC-CART-005 | `Day25/TestRemoveCartItems.spec.ts` | `Cart stays unchanged when the update request fails` | Regression | REQ-001 (E3) |

Note: TC-CART-005 automated aborts only the update request; by hand, Offline mode produces the same failure.
