# ePassbook Android API reference — 1.4.4 (68)

**Scope:** `net.combank.passbook`, APK SHA-256 `f8206f41bc9995d3602f8c757d3ea2261d69c0aac6f4786cedaef49d2c5cfd8d`. The client declares **19 HTTP operations in five first-party Retrofit interfaces**. All 19 have a call site in a [service wrapper](sources/net/combank/passbook/network/remote/). This describes the Android client, not every endpoint the bank operates. No app execution, traffic capture, or server requests were used. Routes below are annotation paths, with their original capitalization and leading slashes; deployment hosts, credentials, cryptographic material, and customer data are omitted.

## What “login” means in this app

| User action | What the client does |
|---|---|
| First-time registration | After language selection and terms acceptance, the sign-up presenter submits the customer's identifier, account/card reference, and registered mobile number via `registerUser` for validation. A successful registration response opens the OTP screen. The reset flow uses the same operation in reset-validation mode. |
| Verify the mobile number | `validateOTP` checks the entered SMS code. Only on a successful validation response does the client call `registerUser` again to complete registration or reset. `resendOTP` is a separate, user-triggered operation, not a mandatory step. |
| Enroll or sign in on a device | Both the enrollment and existing-user sign-in paths call `registerDevice`. The wrapper decodes a `LoginResponse`; on success the presenter marks the installation registered. A newly enrolled user proceeds to account selection; the existing-user path proceeds to the landing screen. The client also requests push registration separately. |
| Select accounts | The client retrieves account/card lists and submits the user's choices with `enrollAccounts`. This changes enrollment, not balances or ownership. |
| Reopen a registered installation | The splash presenter checks the local registration state. If app locking is enabled, the user unlocks with the configured PIN or Android biometrics. This local unlock is **not** the device sign-in call. On the ordinary landing path, `checkForUpdates` decides whether to show an update dialog or continue. |

There is no distinct `/login`, OAuth token exchange, or refresh operation in the five interfaces. The **device sign-in access code** and the **optional local app-lock PIN** serve different purposes.

**Flow evidence:** [Sign-up presenter](sources/net/combank/passbook/ui/launcher/signup/SignUpFragmentPresenter.java), [OTP presenter](sources/net/combank/passbook/ui/launcher/otp/OTPFragmentPresenter.java), [account selection](sources/net/combank/passbook/ui/config/accountassets/AccountListFragmentPresenter.java), [splash routing](sources/net/combank/passbook/ui/launcher/splash/SplashFragmentPresenter.java), [local PIN dialog](sources/net/combank/passbook/ui/launcher/splash/AuthenticationDialog.java). JADX's default output omits parts of the initial registration/reset methods; their service calls were cross-checked by decompiling that presenter in JADX simple mode.

## Endpoint catalog

The tables give the HTTP verb and path, the Java operation name, and the inputs/results visible to the client. A result type is a client expectation, not proof that the production service currently returns it. [Model definitions](sources/net/combank/services/model/) contain the corresponding Java types.

### Registration, OTP, enrollment, and updates (5)

[Interface](sources/net/combank/services/OnlineBankingApiServices.java) · [Wrapper](sources/net/combank/passbook/network/remote/OnlineBankingService.java). These methods declare an `Authorization` header. The four write operations take JSON request models; the update check takes path parameters.

| Method and path | Operation | Input → result |
|---|---|---|
| `POST /cbc/epassbook/register/v1.0/new` | `registerUser` | `RegistrationRequest` → `RegistrationResponse`. Used for both initial validation and post-OTP completion; behavior depends on registration/reset mode. |
| `PUT /com/cbc/otp/check` | `validateOTP` | `OTPValidationRequest` → `OTPValidationResponse`. The presenter branches on the validation status. |
| `POST /cbc/epassbook/sms/v1.0/sender` | `resendOTP` | `OTPValidationRequest` → `OTPResendResponse`. Requests another SMS; the UI displays the returned message. |
| `POST /cbc/epassbook/transactions/v1.0/subscribe/new` | `enrollAccounts` | `EnrollAccountRequest` → `EnrollAccountResponse`. Submits savings, current-account, and credit-card enrollment selections. Despite the path name, this is not a payment operation. |
| `GET cbc/epassbook/v1.0/force/getconfig/version/{version}/key/{key}` | `checkForUpdates` | Client build version and OS → `AppUpdateResponse`. Here `{key}` denotes the OS/platform, not a customer credential. |

### Device, profile, accounts, and cards (7)

[Interface](sources/net/combank/services/PassBookApiServices.java) · [Wrapper](sources/net/combank/passbook/network/remote/PassBookService.java). These are all `POST`, including the reads. At the Retrofit boundary the body is a serialized encrypted envelope and the result type is `EncryptedJsonResponse`. The table describes the **logical data**, not plaintext wire fields. Managers consuming the decoded results include [user](sources/net/combank/passbook/di/UserManagerModule.java), [accounts](sources/net/combank/passbook/utils/AccountManagerModule.java), and [transactions](sources/net/combank/passbook/utils/TranManagerModule.java).

| Method and path | Operation | Client use / decoded result |
|---|---|---|
| `POST device` | `registerDevice` | Customer/device enrollment or existing-user sign-in → `LoginResponse` with application-level outcome. |
| `POST customer` | `getUserInfo` | Request the current customer's profile → user information. |
| `POST account/accList` | `getAllAccounts` | Request current/savings accounts in the enrollment context → account list. |
| `POST creditCard/accList` | `getAllCreditCards` | Request credit cards in the enrollment context → card list. |
| `POST account/transactions` | `getAccountHistory` | Selected account, start/end dates, and page argument → account transaction history. |
| `POST account/unrealizedChksHolds` | `getAccountHolds` | Selected account → holds and unrealized cheques, including totals used by the detail screen. |
| `POST creditCard/currentCycle` | `getCreditCardCurrentCycle` | Selected card → current-cycle activity. Historical monthly statements are separate operations below. |

### Credit-card statements (3)

[Interface](sources/net/combank/services/StatementApiServices.java) · [Wrapper](sources/net/combank/passbook/network/remote/PassBookServiceStatement.java) · [Statement manager](sources/net/combank/passbook/utils/StatementManagerModule.java). These use the same encrypted-envelope pattern as the account reads.

| Method and path | Operation | Client use / decoded result |
|---|---|---|
| `POST cards/statements/summary` | `getAllStatements` | Selected card → available statement summaries for selection. |
| `POST cards/statements/details` | `getStatement` | Selected card and statement date → statement details, including transactions. |
| `POST creditCard/monthlyInterestRate` | `getCreditCardInterestRate` | Selected card and statement month/year → interest rate for that statement. Not the general rates listing. |

### Branches and published rates (3)

[Interface](sources/net/combank/services/CommonBankApiServices.java) · [Wrapper](sources/net/combank/passbook/network/remote/CommonBankService.java). Each declares an `Authorization` header, no request body, and no location or account parameter. In particular, the branch directory request itself does not send the phone's coordinates as a Retrofit argument.

| Method and path | Operation | Client result |
|---|---|---|
| `GET info/arcade` | `getBranchLocation` | `LocationResponse`: directory used by the branch/ATM finder. |
| `GET info/exchangerates` | `getExchangeRates` | `ForexResponse`: exchange-rate list. |
| `GET interestRate` | `getInterestRates` | `InterestRateResponse`: published interest rates. |

### Push subscription (1)

[Interface](sources/net/combank/services/CommonNotificationServices.java) · [Wrapper](sources/net/combank/passbook/network/remote/CommonNotificationService.java).

| Method and path | Operation | Input → result |
|---|---|---|
| `POST PushNotificationService/subscribe/{appId}` | `registerFCMToken` | App ID in the path, `Authorization` header, and `FCMRegistrationRequest` body with installation/push registration information and requested action → `String`. Used after device sign-in and when changing notification settings. Incoming push delivery is via Firebase, not a polling endpoint. |

## Coverage and limits

- **Inventory:** 5 onboarding/config + 7 device/account + 3 statement + 3 directory/rate + 1 push = **19** (14 POST, 4 GET, 1 PUT). Each row corresponds to one Retrofit method, not to a separate screen or button.
- **Other network-backed features:** The app also reads a country list via Firebase Realtime Database in the [sign-up presenter](sources/net/combank/passbook/ui/launcher/signup/SignUpFragmentPresenter.java) and card-type data in the [statement presenter](sources/net/combank/passbook/ui/landing/statement/statement/StatementDetailFragmentPresenter.java). These are SDK reads, not additional declared Retrofit routes. Google Maps, Firebase telemetry, and other third-party SDK internals are outside this catalog.
- **Not endpoints:** The [Online Banking menu](sources/net/combank/passbook/ui/landing/main/MainActivity.java) launches ComBank Digital or its store listing. The [Dispute and Flexi Plan handlers](sources/net/combank/passbook/ui/landing/account/card/CardTransactionAdapter.java) only show an unavailable message in this build.
- **Not established by static inspection:** current availability, backend authorization rules, HTTP error/status contracts, server rate limits, and server-side page limits. Client-side timers and application response codes should not be interpreted as server guarantees.
