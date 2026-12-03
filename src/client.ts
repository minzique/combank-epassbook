/**
 * EPassbookClient — typed client for all 19 ePassbook API operations.
 *
 * Groups:
 *   OnlineBanking (5): register, validateOTP, resendOTP, enrollAccounts, checkForUpdates
 *   PassBook (7):      registerDevice, getUserInfo, getAllAccounts, getAllCreditCards,
 *                      getAccountHistory, getAccountHolds, getCreditCardCurrentCycle
 *   Statement (3):     getStatementSummaries, getStatementDetails, getStatementInterestRate
 *   CommonBank (3):    getExchangeRates, getInterestRates, getBranchLocations
 *   Notification (1):  registerFCMToken
 */

import { type KeyObject } from "node:crypto";
import {
  encryptRequest,
  decryptResponse,
  loadPublicKeyFromFile,
  loadPublicKeyFromCertB64,
} from "./crypto.js";
import type {
  EPassbookConfig,
  BaseUrls,
  RegistrationRequest,
  RegistrationResponse,
  OTPValidationRequest,
  OTPValidationResponse,
  OTPResendResponse,
  EnrollAccountRequest,
  EnrollAccountResponse,
  AppUpdateResponse,
  LoginResponse,
  EncryptedEnvelopeResponse,
  ServerResponse,
  ServerRequest,
  CardStatementRequest,
  CardStatementInterestRequest,
  FCMRegistrationRequest,
  Account,
  Card,
  HoldsResponse,
  User,
  CardStatementInterestRateResponse,
  ForexRate,
  InterestRate,
  BankLocation,
} from "./types.js";
import { DEFAULT_BASE_URLS } from "./types.js";

// ── Helpers ──

function now(): string {
  // yyyyMMddHHmmss in local time (matches APK's SimpleDateFormat default)
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}` +
    `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
  );
}

function todayYMD(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
}

function joinUrl(base: string, path: string): string {
  const b = base.endsWith("/") ? base.slice(0, -1) : base;
  const p = path.startsWith("/") ? path : `/${path}`;
  return `${b}${p}`;
}

type HttpMethod = "GET" | "POST" | "PUT";

interface RequestOptions {
  method: HttpMethod;
  url: string;
  headers?: Record<string, string>;
  body?: string;
  timeout: number;
  rejectUnauthorized: boolean;
}

async function httpRequest(opts: RequestOptions): Promise<{ status: number; body: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeout);

  // Node 20+ native fetch with TLS override via agent
  const fetchOpts: RequestInit & { dispatcher?: unknown } = {
    method: opts.method,
    headers: opts.headers,
    body: opts.body,
    signal: controller.signal,
  };

  // For self-signed / disabled TLS verification, use undici dispatcher
  if (!opts.rejectUnauthorized) {
    try {
      const { Agent } = await import("node:https");
      // Node 20 fetch uses undici under the hood; set env var as fallback
      process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
    } catch {
      process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
    }
  }

  try {
    const res = await fetch(opts.url, fetchOpts);
    const body = await res.text();
    return { status: res.status, body };
  } finally {
    clearTimeout(timer);
  }
}

// ── Main client ──

export class EPassbookClient {
  private readonly config: Required<
    Pick<EPassbookConfig, "nic" | "iac" | "deviceUUID" | "deviceOS" | "timeout">
  > & EPassbookConfig;
  private readonly urls: BaseUrls;
  private readonly serverKey: KeyObject;
  private readonly rejectUnauthorized: boolean;

  // Basic auth tokens (from the APK — base64 of the credentials)
  private static readonly AUTH_PROD = "Basic ZXNsaXA6MXFheiFRQVo=";
  private static readonly AUTH_FCM = "Basic ZmNtdXNlcjp0ZXN0QDEyMw==";

  constructor(config: EPassbookConfig) {
    this.config = {
      deviceOS: "Android 14",
      manufacturer: "Google",
      model: "Pixel 8",
      mobile: "",
      fcmToken: "",
      timeout: 60_000,
      ...config,
    };
    this.urls = { ...DEFAULT_BASE_URLS, ...config.baseUrls };
    this.rejectUnauthorized = config.rejectUnauthorized ?? false;

    if (config.publicKeyData) {
      this.serverKey = loadPublicKeyFromCertB64(config.publicKeyData);
    } else {
      this.serverKey = loadPublicKeyFromFile(config.publicKeyPath);
    }
  }

  // ── Internal transport ──

  private async plainRequest<T>(
    method: HttpMethod,
    baseUrl: string,
    path: string,
    auth: string,
    body?: unknown,
  ): Promise<T> {
    const url = joinUrl(baseUrl, path);
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Authorization: auth,
    };
    const res = await httpRequest({
      method,
      url,
      headers,
      body: body != null ? JSON.stringify(body) : undefined,
      timeout: this.config.timeout,
      rejectUnauthorized: this.rejectUnauthorized,
    });
    if (res.status >= 400) {
      throw new Error(`HTTP ${res.status}: ${res.body.slice(0, 500)}`);
    }
    return JSON.parse(res.body) as T;
  }

  private async encryptedRequest<T>(
    baseUrl: string,
    path: string,
    payload: unknown,
  ): Promise<{ parsed: T; raw: string; responseCode: string; responseDescription: string }> {
    const json = JSON.stringify(payload);
    const { body, desKey } = encryptRequest(json, this.serverKey);

    const url = joinUrl(baseUrl, path);
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    const res = await httpRequest({
      method: "POST",
      url,
      headers,
      body,
      timeout: this.config.timeout,
      rejectUnauthorized: this.rejectUnauthorized,
    });
    if (res.status >= 400) {
      throw new Error(`HTTP ${res.status}: ${res.body.slice(0, 500)}`);
    }
    const envelope = JSON.parse(res.body) as EncryptedEnvelopeResponse;
    const decrypted = decryptResponse(envelope, desKey);
    if (!decrypted.hashValid && decrypted.payload) {
      throw new Error("Response hash mismatch — possible tampering or key mismatch");
    }
    const parsed = decrypted.payload ? (JSON.parse(decrypted.payload) as T) : ({} as T);
    return {
      parsed,
      raw: decrypted.payload,
      responseCode: decrypted.responseCode,
      responseDescription: decrypted.responseDescription,
    };
  }

  private makeServerRequest(overrides?: Partial<ServerRequest>): ServerRequest {
    return {
      identificationNumber: this.config.nic.toUpperCase(),
      iac: this.config.iac,
      deviceIdentifire: this.config.deviceUUID,
      deviceOS: this.config.deviceOS,
      dateTime: now(),
      latitude: "0.0",
      longitude: "0.0",
      ticket: " ",
      pageCount: 0,
      ...overrides,
    };
  }

  // ════════════════════════════════════════════════════
  // GROUP 1 — OnlineBanking (plain JSON + Basic Auth)
  // Base: https://eslip.commercialbk.com
  // ════════════════════════════════════════════════════

  /** 1. POST /cbc/epassbook/register/v1.0/new — register or complete registration */
  async registerUser(
    accountNo: string,
    contactNo: string,
    reqType: "VAL" | "REG" | "RSV" | "RST" = "VAL",
  ): Promise<RegistrationResponse> {
    const body: RegistrationRequest = {
      nic: this.config.nic,
      account: reqType === "RSV" ? null : accountNo,
      mobile: contactNo,
      fcmtoken: "ffff",
      reqtype: reqType,
      device: {
        os: this.config.deviceOS,
        manufacturer: this.config.manufacturer ?? "Google",
        model: this.config.model ?? "Pixel 8",
        reference: "00000000-078a-741c-0000-00000b38a7ca",
      },
    };
    return this.plainRequest<RegistrationResponse>(
      "POST",
      this.urls.onlineBanking,
      "/cbc/epassbook/register/v1.0/new",
      EPassbookClient.AUTH_PROD,
      body,
    );
  }

  /** 2. PUT /com/cbc/otp/check — validate an OTP code */
  async validateOTP(otp: string): Promise<OTPValidationResponse> {
    const body: OTPValidationRequest = {
      userid: this.config.nic,
      transactionId: this.config.nic,
      otp,
    };
    return this.plainRequest<OTPValidationResponse>(
      "PUT",
      this.urls.onlineBanking,
      "/com/cbc/otp/check",
      EPassbookClient.AUTH_PROD,
      body,
    );
  }

  /** 3. POST /cbc/epassbook/sms/v1.0/sender — resend OTP */
  async resendOTP(contactNo?: string): Promise<OTPResendResponse> {
    const body: OTPValidationRequest = {
      userid: this.config.nic,
      transactionId: this.config.nic, // not used for resend but wire-compatible
      mobile: contactNo ?? this.config.mobile,
    };
    return this.plainRequest<OTPResendResponse>(
      "POST",
      this.urls.onlineBanking,
      "/cbc/epassbook/sms/v1.0/sender",
      EPassbookClient.AUTH_PROD,
      body,
    );
  }

  /** 4. POST /cbc/epassbook/transactions/v1.0/subscribe/new — enroll accounts */
  async enrollAccounts(
    savings: string,
    current: string,
    credit: string,
    loans = "",
    fd = "",
  ): Promise<EnrollAccountResponse> {
    const body: EnrollAccountRequest = {
      regtype: "SUB",
      nic: this.config.nic,
      mobile: this.config.mobile ?? "",
      savingaclist: savings,
      currentaclist: current,
      creditaclist: credit,
      loanaclist: loans,
      fdaclist: fd,
    };
    return this.plainRequest<EnrollAccountResponse>(
      "POST",
      this.urls.onlineBanking,
      "/cbc/epassbook/transactions/v1.0/subscribe/new",
      EPassbookClient.AUTH_PROD,
      body,
    );
  }

  /** 5. GET cbc/epassbook/v1.0/force/getconfig/version/{v}/key/{k} — check for updates */
  async checkForUpdates(): Promise<AppUpdateResponse> {
    return this.plainRequest<AppUpdateResponse>(
      "GET",
      this.urls.onlineBanking,
      `/cbc/epassbook/v1.0/force/getconfig/version/1.4.4.68/key/android`,
      EPassbookClient.AUTH_PROD,
    );
  }

  // ════════════════════════════════════════════════════
  // GROUP 2 — PassBook (encrypted envelope, no auth header)
  // Base: https://mbanking.combank.net:1010/epassbookV3/combank/
  // ════════════════════════════════════════════════════

  /** 6. POST device — sign in / register device */
  async registerDevice(): Promise<LoginResponse> {
    const req = this.makeServerRequest();
    const { parsed } = await this.encryptedRequest<LoginResponse>(
      this.urls.passbook,
      "device",
      req,
    );
    return parsed;
  }

  /** 7. POST customer — get user profile */
  async getUserInfo(): Promise<User> {
    const req = this.makeServerRequest();
    const { parsed } = await this.encryptedRequest<User>(
      this.urls.passbook,
      "customer",
      req,
    );
    return parsed;
  }

  /** 8. POST account/accList — list savings/current accounts */
  async getAllAccounts(enrolledOnly = false): Promise<ServerResponse> {
    const req = this.makeServerRequest({
      isAllAccounts: enrolledOnly ? "Y" : "N",
    });
    const { parsed } = await this.encryptedRequest<ServerResponse>(
      this.urls.passbook,
      "account/accList",
      req,
    );
    return parsed;
  }

  /** Parse account list from server response */
  static parseAccounts(sr: ServerResponse): Account[] {
    if (!sr.data) return [];
    return JSON.parse(sr.data.replace(/\\\\/g, "")) as Account[];
  }

  /** 9. POST creditCard/accList — list credit cards */
  async getAllCreditCards(enrolledOnly = false): Promise<ServerResponse> {
    const req = this.makeServerRequest({
      isAllAccounts: enrolledOnly ? "Y" : "N",
    });
    const { parsed } = await this.encryptedRequest<ServerResponse>(
      this.urls.passbook,
      "creditCard/accList",
      req,
    );
    return parsed;
  }

  /** Parse card list from server response */
  static parseCards(sr: ServerResponse): Card[] {
    if (!sr.data) return [];
    return JSON.parse(sr.data.replace(/\\\\/g, "")) as Card[];
  }

  /** 10. POST account/transactions — account transaction history */
  async getAccountHistory(
    accountNumber: string,
    startDate?: string,
    endDate?: string,
    page = 0,
  ): Promise<ServerResponse> {
    const today = todayYMD();
    const req = this.makeServerRequest({
      accountNumber,
      startDate: startDate ?? today,
      endDate: endDate ?? today,
      pageCount: page,
    });
    const { parsed } = await this.encryptedRequest<ServerResponse>(
      this.urls.passbook,
      "account/transactions",
      req,
    );
    return parsed;
  }

  /** 11. POST account/unrealizedChksHolds — account holds & unrealized cheques */
  async getAccountHolds(accountNumber: string): Promise<ServerResponse> {
    const today = todayYMD();
    const req = this.makeServerRequest({
      accountNumber,
      startDate: today,
      endDate: today,
    });
    const { parsed } = await this.encryptedRequest<ServerResponse>(
      this.urls.passbook,
      "account/unrealizedChksHolds",
      req,
    );
    return parsed;
  }

  /** Parse holds from server response */
  static parseHolds(sr: ServerResponse): HoldsResponse {
    if (!sr.data) return { accountHolds: [], unrealizedCheques: [], totChkAmt: "0", chkCount: "0" };
    return JSON.parse(sr.data.replace(/\\\\/g, "")) as HoldsResponse;
  }

  /** 12. POST creditCard/currentCycle — current billing cycle */
  async getCreditCardCurrentCycle(cardNumber: string): Promise<ServerResponse> {
    const today = todayYMD();
    const req = this.makeServerRequest({
      cardNumber,
      startDate: today,
      endDate: null,
    });
    const { parsed } = await this.encryptedRequest<ServerResponse>(
      this.urls.passbook,
      "creditCard/currentCycle",
      req,
    );
    return parsed;
  }

  // ════════════════════════════════════════════════════
  // GROUP 3 — Statements (encrypted envelope)
  // Base: https://mbanking.combank.net:1010/epassbookV3/combank/
  // ════════════════════════════════════════════════════

  private makeStatementRequest(
    accountNumber: string,
    stmtDate: string | null,
    serviceID: string,
    sequence: string,
    routingFilter: string,
    returnTransactions: string | null,
  ): CardStatementRequest {
    return {
      inAuditDS: {
        application: "ICC",
        company: "ASI",
        participantID: "001",
        serviceID,
        sequence,
      },
      routingFilter,
      participantID: "001",
      accountNumber,
      acctToken: "",
      currency: "144",
      stmtDate,
      returnTransactions,
      identificationNumber: this.config.nic,
      iac: this.config.iac,
      ticket: "",
    };
  }

  /** 13. POST cards/statements/summary — available statement months */
  async getStatementSummaries(cardNumber: string): Promise<ServerResponse> {
    const req = this.makeStatementRequest(
      cardNumber, null, "CCSTMTSUMM", "1567567", "", null,
    );
    const { parsed } = await this.encryptedRequest<ServerResponse>(
      this.urls.passbook,
      "cards/statements/summary",
      req,
    );
    return parsed;
  }

  /** 14. POST cards/statements/details — statement for a specific month */
  async getStatementDetails(
    cardNumber: string,
    stmtDate: string,
  ): Promise<ServerResponse> {
    const req = this.makeStatementRequest(
      cardNumber, stmtDate, "CCSTMTDET", "5646", "*NONE", "Y",
    );
    const { parsed } = await this.encryptedRequest<ServerResponse>(
      this.urls.passbook,
      "cards/statements/details",
      req,
    );
    return parsed;
  }

  /** 15. POST creditCard/monthlyInterestRate — interest rate for a statement period */
  async getStatementInterestRate(
    cardNumber: string,
    year: string,
    month: string,
  ): Promise<ServerResponse> {
    const req: CardStatementInterestRequest = {
      nicNo: this.config.nic,
      creditCardNumber: cardNumber,
      statementMonth: month,
      statementYear: year,
    };
    const { parsed } = await this.encryptedRequest<ServerResponse>(
      this.urls.passbook,
      "creditCard/monthlyInterestRate",
      req,
    );
    return parsed;
  }

  // ════════════════════════════════════════════════════
  // GROUP 4 — CommonBank (plain JSON + Basic Auth)
  // Base: https://www.combankapps.lk/epassbookcommonservice/
  // ════════════════════════════════════════════════════

  /** 16. GET info/arcade — branch & ATM directory */
  async getBranchLocations(): Promise<{ STATUS: string; DATA: BankLocation[] }> {
    return this.plainRequest(
      "GET",
      this.urls.commonService,
      "info/arcade",
      EPassbookClient.AUTH_PROD,
    );
  }

  /** 17. GET info/exchangerates — forex rates */
  async getExchangeRates(): Promise<{ rates: ForexRate[] }> {
    return this.plainRequest(
      "GET",
      this.urls.commonService,
      "info/exchangerates",
      EPassbookClient.AUTH_PROD,
    );
  }

  /** 18. GET interestRate — published interest rates */
  async getInterestRates(): Promise<{
    STATUS: string;
    DATA: Record<string, InterestRate[]>;
  }> {
    return this.plainRequest(
      "GET",
      this.urls.commonService,
      "interestRate",
      EPassbookClient.AUTH_PROD,
    );
  }

  // ════════════════════════════════════════════════════
  // GROUP 5 — Notification (plain JSON + Basic Auth)
  // Base: https://www.combankapps.lk/
  // ════════════════════════════════════════════════════

  /** 19. POST PushNotificationService/subscribe/{appId} — register FCM token */
  async registerFCMToken(
    action: "S" | "U" = "S",
  ): Promise<string> {
    const appId = "ePassbookSLV0.1";
    const body: FCMRegistrationRequest = {
      appId,
      uuid: this.config.deviceUUID,
      brand: this.config.manufacturer ?? "Google",
      model: this.config.model ?? "Pixel 8",
      os: "android",
      osVersion: "14",
      reference: this.config.nic,
      iac: this.config.iac,
      token: this.config.fcmToken ?? "",
      function: action,
    };
    return this.plainRequest<string>(
      "POST",
      this.urls.notification,
      `PushNotificationService/subscribe/${appId}`,
      EPassbookClient.AUTH_FCM,
      body,
    );
  }
}

export default EPassbookClient;
