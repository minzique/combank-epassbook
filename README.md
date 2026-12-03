# combank-epassbook

[![npm](https://img.shields.io/npm/v/combank-epassbook)](https://www.npmjs.com/package/combank-epassbook)
[![license](https://img.shields.io/npm/l/combank-epassbook)](LICENSE)

Unofficial client for [Commercial Bank of Ceylon](https://www.combank.net)'s ePassbook API.

Reverse-engineered from the Android APK by static analysis — no traffic capture, no frida, just JADX and reading Java. 19 API operations, custom DES/RSA/SHA-512 encrypted envelope, full registration→OTP→device-login flow.

13 of 19 operations verified against production.

## Install

```
npm install combank-epassbook
```

Node ≥ 20. DES needs `--openssl-legacy-provider`.

## Quick start

```typescript
import { EPassbookClient } from "combank-epassbook";

const client = new EPassbookClient({
  nic: "200012345678",
  iac: "1234",
  deviceUUID: crypto.randomUUID(),
});

// no auth
const forex = await client.getExchangeRates();
const branches = await client.getBranchLocations();

// login + read
await client.registerDevice();
const accounts = await client.getAllAccounts();
const parsed = EPassbookClient.parseAccounts(accounts);
const history = await client.getAccountHistory("8012774377", "20250101", "20250627");
const user = await client.getUserInfo();
```

### Registration

```typescript
await client.registerUser("8012774377", "+94771234567", "VAL");  // triggers OTP
await client.validateOTP("123456");
await client.registerUser("8012774377", "+94771234567", "REG");  // completes
await client.registerDevice();                                    // login
```

## CLI

```
export EPASSBOOK_NIC=200012345678
export EPASSBOOK_IAC=1234
export EPASSBOOK_DEVICE_UUID=$(uuidgen)

epassbook login
epassbook accounts
epassbook transactions 8012774377
epassbook user-info
epassbook forex
epassbook branches
epassbook --help
```

## Endpoints

19 operations across 5 service groups.

**Registration & config** — `eslip.commercialbk.com` — Basic Auth

| | Route | Op |
|-|-------|----|
| POST | `/cbc/epassbook/register/v1.0/new` | register / complete |
| PUT | `/com/cbc/otp/check` | validate OTP |
| POST | `/cbc/epassbook/sms/v1.0/sender` | resend OTP |
| POST | `/cbc/epassbook/transactions/v1.0/subscribe/new` | enroll accounts |
| GET | `cbc/epassbook/v1.0/force/getconfig/version/{v}/key/{k}` | check updates |

**Accounts & cards** — `mbanking.combank.net:1010` — Encrypted envelope

| | Route | Op |
|-|-------|----|
| POST | `device` | device login |
| POST | `customer` | user profile |
| POST | `account/accList` | list accounts |
| POST | `creditCard/accList` | list cards |
| POST | `account/transactions` | tx history |
| POST | `account/unrealizedChksHolds` | holds + cheques |
| POST | `creditCard/currentCycle` | card current cycle |

**Statements** — same host — Encrypted envelope

| | Route | Op |
|-|-------|----|
| POST | `cards/statements/summary` | statement list |
| POST | `cards/statements/details` | statement detail |
| POST | `creditCard/monthlyInterestRate` | statement rate |

**Public info** — `combankapps.lk` — Basic Auth

| | Route | Op |
|-|-------|----|
| GET | `info/arcade` | branches + ATMs |
| GET | `info/exchangerates` | forex rates |
| GET | `interestRate` | interest rates |

**Push** — same host — Basic Auth

| | Route | Op |
|-|-------|----|
| POST | `PushNotificationService/subscribe/{appId}` | FCM registration |

## Crypto

```
req:  json → DES/ECB encrypt → SHA-512 hash → RSA/PKCS1 encrypt DES key
      → POST { symmetricKey, encryptedMessage, hashValue }

res:  DES/ECB/NoPadding decrypt → strip non-printable → verify SHA-512 → parse
```

Server public key is an X.509 cert from the APK (`assets/public_key.der.b64`).

## Provenance

Static analysis of `combank-epassbook.apk` v1.4.4 build 68 (`net.combank.passbook`). Full endpoint catalog with decompiled source links in [`API.md`](API.md).

## License

MIT
