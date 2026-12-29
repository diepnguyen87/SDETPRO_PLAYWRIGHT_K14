# Test Cases: Register

- Environment: SIT, https://demowebshop.tricentis.com
- Precondition (all cases): not logged in
- Default data, unless the row says otherwise: any Gender, First name and Last name; an email that is not registered; the same password of 6 or more characters in Password and Confirm password

## Test Case List

| # | Summary | Steps | Test data | Expected |
|---|---|---|---|---|
| TC-REGISTER-001 | Register with valid credentials | 1. Open `/register`<br>2. Fill in the form, click Register | Default data | 1. Register page is displayed<br>2. Registration succeeds, the URL contains `/registerresult` |
| TC-REGISTER-002 | Register with missing first name | 1. Open `/register`<br>2. Fill in the form, click Register | First name: blank | 1. Register page is displayed<br>2. "First name is required." is displayed for First name |
| TC-REGISTER-003 | Register with missing last name | 1. Open `/register`<br>2. Fill in the form, click Register | Last name: blank | 1. Register page is displayed<br>2. "Last name is required." is displayed for Last name |
| TC-REGISTER-004 | Register with missing email | 1. Open `/register`<br>2. Fill in the form, click Register | Email: blank | 1. Register page is displayed<br>2. "Email is required." is displayed for Email |
| TC-REGISTER-005 | Register with missing password | 1. Open `/register`<br>2. Fill in the form, click Register | Password: blank<br>Confirm password: blank | 1. Register page is displayed<br>2. "Password is required." is displayed for Password |
| TC-REGISTER-006 | Register with missing confirm password | 1. Open `/register`<br>2. Fill in the form, click Register | Confirm password: blank | 1. Register page is displayed<br>2. "Password is required." is displayed for Confirm password |
| TC-REGISTER-007 | Register with invalid email format | 1. Open `/register`<br>2. Fill in the form, click Register | Email: `notanemail@x` | 1. Register page is displayed<br>2. "Wrong email" is displayed for Email |
| TC-REGISTER-008 | Register with confirm password mismatch | 1. Open `/register`<br>2. Fill in the form, click Register | Confirm password: different from Password | 1. Register page is displayed<br>2. "The password and confirmation password do not match." is displayed for Confirm password |
| TC-REGISTER-009 | Register with password less than 6 characters | 1. Open `/register`<br>2. Fill in the form, click Register | Password: `12345`<br>Confirm password: `12345` | 1. Register page is displayed<br>2. "The password should have at least 6 characters." is displayed for Password |
| TC-REGISTER-010 | Register with existing email | 1. Open `/register`<br>2. Fill in the form, click Register | Email: already registered | 1. Register page is displayed<br>2. Error summary: "The specified email already exists" |

## Automation Mapping

| # | Spec | Test title | Suite | Requirement |
|---|---|---|---|---|
| TC-REGISTER-001 | `Register.spec.ts` | `Register with valid credentials` | Smoke | None |
| TC-REGISTER-002 | `Register.spec.ts` | `Register with missing first name` | Regression | None |
| TC-REGISTER-003 | `Register.spec.ts` | `Register with missing last name` | Regression | None |
| TC-REGISTER-004 | `Register.spec.ts` | `Register with missing email` | Regression | None |
| TC-REGISTER-005 | `Register.spec.ts` | `Register with missing password` | Regression | None |
| TC-REGISTER-006 | `Register.spec.ts` | `Register with missing confirm password` | Regression | None |
| TC-REGISTER-007 | `Register.spec.ts` | `Register with invalid email format` | Regression | None |
| TC-REGISTER-008 | `Register.spec.ts` | `Register with confirm password mismatch` | Regression | None |
| TC-REGISTER-009 | `Register.spec.ts` | `Register with password less than 6 characters` | Regression | None |
| TC-REGISTER-010 | `Register.spec.ts` | `Register with existing email` | Regression | None |
