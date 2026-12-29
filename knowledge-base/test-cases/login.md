# Test Cases: Login

- Environment: SIT, https://demowebshop.tricentis.com
- Precondition (all cases): not logged in

## Test Case List

| # | Summary | Steps | Test data | Expected |
|---|---|---|---|---|
| TC-LOGIN-001 | Login with valid credentials | 1. Open `/login`<br>2. Enter Email and Password, click Log in | Email, Password: SIT test account | 1. Login page is displayed<br>2. After login:<br>&nbsp;&nbsp;&nbsp;&nbsp;- Home page opens<br>&nbsp;&nbsp;&nbsp;&nbsp;- Header shows the account email |
| TC-LOGIN-002 | Login with invalid credentials | 1. Open `/login`<br>2. Enter Email and Password, click Log in | Email: not registered<br>Password: any | 1. Login page is displayed<br>2. Login fails:<br>&nbsp;&nbsp;&nbsp;&nbsp;- Stays on `/login`<br>&nbsp;&nbsp;&nbsp;&nbsp;- "Login was unsuccessful. Please correct the errors and try again."<br>&nbsp;&nbsp;&nbsp;&nbsp;- "No customer account found" |
| TC-LOGIN-003 | Login with empty email | 1. Open `/login`<br>2. Enter Email and Password, click Log in | Email: blank<br>Password: any | 1. Login page is displayed<br>2. Login fails:<br>&nbsp;&nbsp;&nbsp;&nbsp;- Stays on `/login`<br>&nbsp;&nbsp;&nbsp;&nbsp;- "Login was unsuccessful. Please correct the errors and try again."<br>&nbsp;&nbsp;&nbsp;&nbsp;- "No customer account found" |
| TC-LOGIN-004 | Login with empty password | 1. Open `/login`<br>2. Enter Email and Password, click Log in | Email: registered<br>Password: blank | 1. Login page is displayed<br>2. Login fails:<br>&nbsp;&nbsp;&nbsp;&nbsp;- Stays on `/login`<br>&nbsp;&nbsp;&nbsp;&nbsp;- "Login was unsuccessful. Please correct the errors and try again."<br>&nbsp;&nbsp;&nbsp;&nbsp;- "The credentials provided are incorrect" |
| TC-LOGIN-005 | Login with invalid email format | 1. Open `/login`<br>2. Enter Email and Password, click Log in | Email: `notaemail@g`<br>Password: blank | 1. Login page is displayed<br>2. Login fails:<br>&nbsp;&nbsp;&nbsp;&nbsp;- Stays on `/login`<br>&nbsp;&nbsp;&nbsp;&nbsp;- Email field: "Please enter a valid email address." |
| TC-LOGIN-006 | Login with wrong password | 1. Open `/login`<br>2. Enter Email and Password, click Log in | Email: registered<br>Password: wrong | 1. Login page is displayed<br>2. Login fails:<br>&nbsp;&nbsp;&nbsp;&nbsp;- Stays on `/login`<br>&nbsp;&nbsp;&nbsp;&nbsp;- "Login was unsuccessful. Please correct the errors and try again."<br>&nbsp;&nbsp;&nbsp;&nbsp;- "The credentials provided are incorrect" |

## Automation Mapping

| # | Spec | Test title | Suite | Requirement |
|---|---|---|---|---|
| TC-LOGIN-001 | `Login.spec.ts` | `Login with valid credentials` | Smoke | None |
| TC-LOGIN-002 | `Login.spec.ts` | `Login with invalid credentials` | Regression | None |
| TC-LOGIN-003 | `Login.spec.ts` | `Login with empty email` | Regression | None |
| TC-LOGIN-004 | `Login.spec.ts` | `Login with empty password` | Regression | None |
| TC-LOGIN-005 | `Login.spec.ts` | `Login with invalid email format` | Regression | None |
| TC-LOGIN-006 | `Login.spec.ts` | `Login with wrong password` | Regression | None |
