#!/usr/bin/env node
/**
 * ePassbook CLI — interactive client for all 19 operations.
 *
 * Usage:
 *   epassbook <command> [options]
 *
 * Configuration via environment variables:
 *   EPASSBOOK_NIC          Customer NIC / passport
 *   EPASSBOOK_IAC          Access code (PIN)
 *   EPASSBOOK_DEVICE_UUID  Device UUID
 *   EPASSBOOK_MOBILE       Mobile number (+94XXXXXXXXX)
 *   EPASSBOOK_FCM_TOKEN    FCM token (optional)
 *   EPASSBOOK_PUBLIC_KEY   Path to public key file (optional)
 */

import { EPassbookClient } from "./client.js";
import type { EPassbookConfig } from "./types.js";
import { randomUUID } from "node:crypto";

// ── Config from env ──

function loadConfig(): EPassbookConfig {
  const nic = process.env["EPASSBOOK_NIC"];
  const iac = process.env["EPASSBOOK_IAC"];
  if (!nic || !iac) {
    console.error("Error: EPASSBOOK_NIC and EPASSBOOK_IAC are required.");
    console.error("Export them as environment variables before running.");
    process.exit(1);
  }
  return {
    nic,
    iac,
    deviceUUID: process.env["EPASSBOOK_DEVICE_UUID"] ?? randomUUID(),
    mobile: process.env["EPASSBOOK_MOBILE"] ?? "",
    fcmToken: process.env["EPASSBOOK_FCM_TOKEN"] ?? "",
    publicKeyPath: process.env["EPASSBOOK_PUBLIC_KEY"],
    rejectUnauthorized: false,
  };
}

// ── Command dispatch ──

const COMMANDS: Record<string, { desc: string; args: string; run: (client: EPassbookClient, args: string[]) => Promise<void> }> = {
  // Group 1 — Registration
  register: {
    desc: "Register user (validation step)",
    args: "<accountNo> <mobile>",
    run: async (c, a) => {
      const [account, mobile] = a;
      if (!account || !mobile) throw new Error("Usage: register <accountNo> <mobile>");
      console.log(JSON.stringify(await c.registerUser(account, mobile, "VAL"), null, 2));
    },
  },
  "register-reset": {
    desc: "Reset registration",
    args: "<mobile>",
    run: async (c, a) => {
      const [mobile] = a;
      if (!mobile) throw new Error("Usage: register-reset <mobile>");
      console.log(JSON.stringify(await c.registerUser("", mobile, "RSV"), null, 2));
    },
  },
  "validate-otp": {
    desc: "Validate OTP code",
    args: "<otp>",
    run: async (c, a) => {
      const [otp] = a;
      if (!otp) throw new Error("Usage: validate-otp <otp>");
      console.log(JSON.stringify(await c.validateOTP(otp), null, 2));
    },
  },
  "resend-otp": {
    desc: "Resend OTP",
    args: "[mobile]",
    run: async (c, a) => {
      console.log(JSON.stringify(await c.resendOTP(a[0]), null, 2));
    },
  },
  "enroll-accounts": {
    desc: "Enroll account selections",
    args: "<savings> <current> <credit>",
    run: async (c, a) => {
      const [sav, cur, cred] = a;
      if (!sav || !cur || !cred) throw new Error("Usage: enroll-accounts <savings> <current> <credit>");
      console.log(JSON.stringify(await c.enrollAccounts(sav, cur, cred), null, 2));
    },
  },
  "check-updates": {
    desc: "Check for app updates",
    args: "",
    run: async (c) => {
      console.log(JSON.stringify(await c.checkForUpdates(), null, 2));
    },
  },

  // Group 2 — Device / Accounts
  login: {
    desc: "Register device (sign in)",
    args: "",
    run: async (c) => {
      console.log(JSON.stringify(await c.registerDevice(), null, 2));
    },
  },
  "user-info": {
    desc: "Get user profile",
    args: "",
    run: async (c) => {
      console.log(JSON.stringify(await c.getUserInfo(), null, 2));
    },
  },
  accounts: {
    desc: "List savings/current accounts",
    args: "[--enrolled]",
    run: async (c, a) => {
      const enrolled = a.includes("--enrolled");
      const sr = await c.getAllAccounts(enrolled);
      if (sr.responseCode === "000") {
        console.log(JSON.stringify(EPassbookClient.parseAccounts(sr), null, 2));
      } else {
        console.log(JSON.stringify(sr, null, 2));
      }
    },
  },
  cards: {
    desc: "List credit cards",
    args: "[--enrolled]",
    run: async (c, a) => {
      const enrolled = a.includes("--enrolled");
      const sr = await c.getAllCreditCards(enrolled);
      if (sr.responseCode === "000") {
        console.log(JSON.stringify(EPassbookClient.parseCards(sr), null, 2));
      } else {
        console.log(JSON.stringify(sr, null, 2));
      }
    },
  },
  transactions: {
    desc: "Account transaction history",
    args: "<accountNo> [startDate] [endDate] [page]",
    run: async (c, a) => {
      const [acc, start, end, pg] = a;
      if (!acc) throw new Error("Usage: transactions <accountNo> [startDate] [endDate] [page]");
      console.log(JSON.stringify(await c.getAccountHistory(acc, start, end, pg ? parseInt(pg, 10) : 0), null, 2));
    },
  },
  holds: {
    desc: "Account holds & unrealized cheques",
    args: "<accountNo>",
    run: async (c, a) => {
      const [acc] = a;
      if (!acc) throw new Error("Usage: holds <accountNo>");
      const sr = await c.getAccountHolds(acc);
      if (sr.responseCode === "000") {
        console.log(JSON.stringify(EPassbookClient.parseHolds(sr), null, 2));
      } else {
        console.log(JSON.stringify(sr, null, 2));
      }
    },
  },
  "card-cycle": {
    desc: "Credit card current billing cycle",
    args: "<cardNumber>",
    run: async (c, a) => {
      const [card] = a;
      if (!card) throw new Error("Usage: card-cycle <cardNumber>");
      console.log(JSON.stringify(await c.getCreditCardCurrentCycle(card), null, 2));
    },
  },

  // Group 3 — Statements
  statements: {
    desc: "Credit card statement summaries",
    args: "<cardNumber>",
    run: async (c, a) => {
      const [card] = a;
      if (!card) throw new Error("Usage: statements <cardNumber>");
      console.log(JSON.stringify(await c.getStatementSummaries(card), null, 2));
    },
  },
  "statement-detail": {
    desc: "Statement details for a month",
    args: "<cardNumber> <yyyyMMdd>",
    run: async (c, a) => {
      const [card, date] = a;
      if (!card || !date) throw new Error("Usage: statement-detail <cardNumber> <yyyyMMdd>");
      console.log(JSON.stringify(await c.getStatementDetails(card, date), null, 2));
    },
  },
  "statement-rate": {
    desc: "Monthly interest rate for a statement",
    args: "<cardNumber> <yyyy> <MM>",
    run: async (c, a) => {
      const [card, year, month] = a;
      if (!card || !year || !month) throw new Error("Usage: statement-rate <cardNumber> <yyyy> <MM>");
      console.log(JSON.stringify(await c.getStatementInterestRate(card, year, month), null, 2));
    },
  },

  // Group 4 — Public info
  branches: {
    desc: "Branch & ATM directory",
    args: "",
    run: async (c) => {
      console.log(JSON.stringify(await c.getBranchLocations(), null, 2));
    },
  },
  forex: {
    desc: "Exchange rates",
    args: "",
    run: async (c) => {
      console.log(JSON.stringify(await c.getExchangeRates(), null, 2));
    },
  },
  "interest-rates": {
    desc: "Published interest rates",
    args: "",
    run: async (c) => {
      console.log(JSON.stringify(await c.getInterestRates(), null, 2));
    },
  },

  // Group 5 — Notifications
  "fcm-register": {
    desc: "Register FCM push token",
    args: "[--unsubscribe]",
    run: async (c, a) => {
      const action = a.includes("--unsubscribe") ? "U" as const : "S" as const;
      console.log(JSON.stringify(await c.registerFCMToken(action), null, 2));
    },
  },
};

// ── Main ──

function printHelp(): void {
  console.log("ePassbook CLI — Commercial Bank of Ceylon ePassbook client\n");
  console.log("Usage: epassbook <command> [args]\n");
  console.log("Environment: EPASSBOOK_NIC, EPASSBOOK_IAC, EPASSBOOK_DEVICE_UUID, EPASSBOOK_MOBILE\n");
  console.log("Commands:");
  const pad = 20;
  for (const [name, cmd] of Object.entries(COMMANDS)) {
    const left = `  ${name} ${cmd.args}`.padEnd(pad + cmd.args.length);
    console.log(`${left}  ${cmd.desc}`);
  }
}

async function main(): Promise<void> {
  const [cmdName, ...args] = process.argv.slice(2);

  if (!cmdName || cmdName === "--help" || cmdName === "-h") {
    printHelp();
    process.exit(0);
  }

  const cmd = COMMANDS[cmdName];
  if (!cmd) {
    console.error(`Unknown command: ${cmdName}\n`);
    printHelp();
    process.exit(1);
  }

  const config = loadConfig();
  const client = new EPassbookClient(config);

  try {
    await cmd.run(client, args);
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}

main();
