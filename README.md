# combank-epassbook

Unofficial client for Commercial Bank of Ceylon's ePassbook API. Reverse-engineered from the Android APK by static analysis — no traffic capture, no frida, just JADX and reading Java.

Implements all 19 API operations across 5 service groups. Handles the DES/RSA/SHA-512 encrypted envelope, Basic Auth endpoints, and the full registration→OTP→device-login flow.

## Install

```
npm install combank-epassbook
```

Requires Node ≥ 20. DES needs the OpenSSL legacy provider:

```
node --openssl-legacy-provider your-script.js
```

## Usage

```typescript
import { EPassbookClient } from "combank-epassbook";

const client = new EPassbookClient({
  nic: "200012345678",
  iac: "1234",
  deviceUUID: crypto.randomUUID(),
});

// public — no auth needed
const forex = await client.getExchangeRates();
const branches = await client.getBranchLocations();
const rates = await client.getInterestRates();

// login (encrypted envelope)
await client.registerDevice();

// read account data
const accounts = await client.getAllAccounts();
const parsed = EPassbookClient.parseAccounts(accounts);
const history = await client.getAccountHistory("8012774377", "20250101", "20250627");
const holds = await client.getAccountHolds("8012774377");
const user = await client.getUserInfo();
```

### Registration flow

```typescript
// 1. trigger OTP
await client.registerUser("8012774377", "+94771234567", "VAL");

// 2. validate
await client.validateOTP("123456");

// 3. complete registration
await client.registerUser("8012774377", "+94771234567", "REG");

// 4. device login with the IAC you receive
await client.registerDevice();
```

## CLI

```
export EPASSBOOK_NIC=200012345678
export EPASSBOOK_IAC=1234
export EPASSBOOK_DEVICE_UUID=$(uuidgen)

epassbook login
epassbook accounts
epassbook transactions 8012774377 20250101 20250627
epassbook holds 8012774377
epassbook user-info
epassbook forex
epassbook branches
epassbook cards
epassbook check-updates
epassbook --help
```

## Crypto

The passbook and statement endpoints use a custom envelope:

```
request:  json → DES/ECB encrypt → SHA-512 hash → RSA/PKCS1 encrypt DES key
          → POST { symmetricKey, encryptedMessage, hashValue }

response: DES/ECB/NoPadding decrypt → strip non-printable → verify SHA-512 → parse json
```

Server's RSA public key is an X.509 cert shipped in the APK at `assets/public_key.der.b64`.

## Endpoints

| # | Method | Path | Auth | What |
|---|--------|------|------|------|
| 1 | POST | `/cbc/epassbook/register/v1.0/new` | Basic | register / complete |
| 2 | PUT | `/com/cbc/otp/check` | Basic | validate OTP |
| 3 | POST | `/cbc/epassbook/sms/v1.0/sender` | Basic | resend OTP |
| 4 | POST | `/cbc/epassbook/transactions/v1.0/subscribe/new` | Basic | enroll accounts |
| 5 | GET | `cbc/epassbook/v1.0/force/getconfig/version/{v}/key/{k}` | Basic | check updates |
| 6 | POST | `device` | Envelope | device login |
| 7 | POST | `customer` | Envelope | user profile |
| 8 | POST | `account/accList` | Envelope | list accounts |
| 9 | POST | `creditCard/accList` | Envelope | list cards |
| 10 | POST | `account/transactions` | Envelope | tx history |
| 11 | POST | `account/unrealizedChksHolds` | Envelope | holds + cheques |
| 12 | POST | `creditCard/currentCycle` | Envelope | card current cycle |
| 13 | POST | `cards/statements/summary` | Envelope | statement list |
| 14 | POST | `cards/statements/details` | Envelope | statement detail |
| 15 | POST | `creditCard/monthlyInterestRate` | Envelope | statement rate |
| 16 | GET | `info/arcade` | Basic | branches + ATMs |
| 17 | GET | `info/exchangerates` | Basic | forex rates |
| 18 | GET | `interestRate` | Basic | interest rates |
| 19 | POST | `PushNotificationService/subscribe/{appId}` | Basic | FCM registration |

13 of 19 verified against production. Remaining 6: no credit card on test account, or intentionally skipped write ops.

## Provenance

Decompiled from `combank-epassbook.apk` v1.4.4 build 68 (`net.combank.passbook`). Full endpoint catalog with source links: [`API.md`](https://github.com/minzique/combank-epassbook/blob/main/API.md).

## License

MIT
