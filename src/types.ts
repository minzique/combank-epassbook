// ── Wire types: requests ──

export interface RegistrationRequest {
  nic: string;
  account: string | null;
  mobile: string;
  fcmtoken: string;
  reqtype: string; // "V" = validation, "RV" = reset-validation
  device: DeviceInfo;
}

export interface DeviceInfo {
  os: string;
  manufacturer: string;
  model: string;
  reference: string;
}

export interface OTPValidationRequest {
  userid: string;
  transactionId: string;
  otp?: string;
  mobile?: string;
}

export interface EnrollAccountRequest {
  regtype: string; // "SUB"
  nic: string;
  mobile: string;
  savingaclist: string;
  currentaclist: string;
  creditaclist: string;
  loanaclist: string;
  fdaclist: string;
}

export interface ServerRequest {
  identificationNumber: string;
  iac: string;
  deviceIdentifire: string; // sic — matches the wire name
  deviceOS: string;
  dateTime: string;
  accountNumber?: string | null;
  cardNumber?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  latitude?: string;
  longitude?: string;
  ticket?: string;
  pageCount?: number;
  isAllAccounts?: string;
}

export interface CardStatementRequest {
  inAuditDS: {
    application: string;
    company: string;
    participantID: string;
    serviceID: string;
    sequence: string;
  };
  routingFilter: string;
  participantID: string;
  accountNumber: string;
  acctToken: string;
  currency: string;
  stmtDate: string | null;
  returnTransactions: string | null;
  identificationNumber: string;
  iac: string;
  ticket: string;
}

export interface CardStatementInterestRequest {
  nicNo: string;
  creditCardNumber: string;
  statementMonth: string;
  statementYear: string;
}

export interface FCMRegistrationRequest {
  appId: string;
  uuid: string;
  brand: string;
  model: string;
  os: string;
  osVersion: string;
  reference: string;
  iac: string;
  token: string;
  function: string; // "S" = subscribe, "U" = unsubscribe
}

// ── Wire types: responses ──

export interface ErrorBody {
  statusCode: string;
  message: string;
}

export interface RegistrationResponse extends ErrorBody {
  pin: string;
}

export interface OTPValidationResponse extends ErrorBody {
  status: boolean;
}

export interface OTPResendResponse extends ErrorBody {
  OTP: string;
  isSuccess: boolean;
}

export interface EnrollAccountResponse {
  statusCode: string;
  message: string;
}

export interface AppUpdateResponse {
  updatestatus: boolean;
  isMandatory: string;
  messageen: string;
  messagesn: string;
  messagetm: string;
}

export interface LoginResponse {
  responseCode: string;
  responseDescription: string;
}

export interface EncryptedEnvelopeResponse {
  responseCode: string;
  responseDescription: string;
  responseMessage: string;
  hashValue: string;
}

export interface ServerResponse {
  responseCode: string;
  responseDescription: string;
  ticket: string;
  data: string; // JSON-encoded inner payload
}

// ── Decoded domain models ──

export interface Account {
  accNo: string;
  nic: string;
  shortname: string;
  currCode: string;
  currancyType: string;
  prodCode: string;
  prodName: string;
  accType: string;
  isEnrolled: boolean;
  openDate: string;
  branch: string;
  branchname: string;
  accRate: string;
  relation: string;
  availableBalance: string;
  currentBalance: string;
  hold: string;
  odLimit: string;
}

export interface Card {
  cardNumber: string;
  availableBalance: string;
  presentOutStan: string;
  lastPayment: string;
  statementDate: string;
  outSlststatmn: string;
  outSauthamt: string;
  miniDuePayment: string;
  paymDueDate: string;
  accountStatus: string;
  creditLimit: string;
  isEnrolled: boolean;
}

export interface AccountTransaction {
  date: string;
  description: string;
  amount: string;
  debitOrCredit: string;
  runningBalance: string;
  chequeNumber: string;
}

export interface CardTransaction {
  date: string;
  description: string;
  amount: string;
  currencyCode: string;
}

export interface AccountHold {
  holdAmount: string;
  holdDescription: string;
  enteredDate: string;
  expirationDate: string;
}

export interface UnrealizedCheque {
  chequeAmount: string;
  chequeDate: string;
  chequeNumber: string;
  withdrawalDate: string;
}

export interface HoldsResponse {
  accountHolds: AccountHold[];
  unrealizedCheques: UnrealizedCheque[];
  totChkAmt: string;
  chkCount: string;
}

export interface User {
  responseCode: string;
  responseDescription: string;
  phone: string;
  email: string;
  address: string;
  name: string;
  iac: string;
  nic: string;
}

export interface ForexRate {
  currency: string;
  buyingRate: string;
  sellingRate: string;
}

export interface InterestRate {
  [key: string]: string;
}

export interface BankLocation {
  name: string;
  latitude: string;
  longitude: string;
  type: string;
  address: string;
}

export interface CardStatementSummary {
  stmtDate: string;
  openingBalance: string;
  closingBalance: string;
}

export interface CardStatementDetail {
  transactions: CardTransaction[];
  openingBalance: string;
  closingBalance: string;
  totalDebits: string;
  totalCredits: string;
}

export interface CardStatementInterestRateResponse {
  creditCardMonthlyInterestRate: string;
  creditCardNumber: string;
  nicNo: string;
  statementMonth: string;
  statementYear: string;
}

// ── Client configuration ──

export interface EPassbookConfig {
  /** Customer NIC / passport */
  nic: string;
  /** Access code (IAC / PIN) returned during registration */
  iac: string;
  /** Device UUID (persisted across sessions) */
  deviceUUID: string;
  /** Device OS string, e.g. "Android 14" */
  deviceOS?: string;
  /** Device manufacturer */
  manufacturer?: string;
  /** Device model */
  model?: string;
  /** Mobile number in +94XXXXXXXXX format */
  mobile?: string;
  /** FCM token for push (optional) */
  fcmToken?: string;
  /** Override base URLs (for testing) */
  baseUrls?: Partial<BaseUrls>;
  /** Path to the server public key (X.509 cert, base64 DER) */
  publicKeyPath?: string;
  /** PEM or base64-DER public key string (alternative to file path) */
  publicKeyData?: string;
  /** Request timeout in ms (default 60000) */
  timeout?: number;
  /** Skip TLS verification (matches the APK behavior) */
  rejectUnauthorized?: boolean;
}

export interface BaseUrls {
  onlineBanking: string; // registration, OTP, enrollment, updates
  passbook: string;      // device login, accounts, cards, transactions
  commonService: string; // forex, interest rates, branch locations
  notification: string;  // FCM token registration
}

export const DEFAULT_BASE_URLS: BaseUrls = {
  onlineBanking: "https://eslip.commercialbk.com",
  passbook: "https://mbanking.combank.net:1010/epassbookV3/combank/",
  commonService: "https://www.combankapps.lk/epassbookcommonservice/",
  notification: "https://www.combankapps.lk/",
};
