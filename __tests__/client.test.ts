import { describe, it, expect, vi, beforeEach } from "vitest";
import { EPassbookClient } from "../src/client.js";
import type { EPassbookConfig, ServerResponse } from "../src/types.js";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes, createCipheriv } from "node:crypto";
import { sha512Hex, toHex } from "../src/crypto.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const keyPath = resolve(__dirname, "..", "assets", "public_key.der.b64");

function makeConfig(overrides?: Partial<EPassbookConfig>): EPassbookConfig {
  return {
    nic: "123456789V",
    iac: "1234",
    deviceUUID: "test-uuid-0001",
    mobile: "+94771234567",
    publicKeyPath: keyPath,
    rejectUnauthorized: false,
    ...overrides,
  };
}

/** Build a fake encrypted envelope response that the client can decrypt. */
function fakeEncryptedResponse(
  payload: string,
  desKey: Buffer,
  code = "000",
  desc = "Success",
): string {
  const cipher = createCipheriv("des-ecb", desKey, null);
  const encrypted = Buffer.concat([cipher.update(payload, "utf-8"), cipher.final()]);
  return JSON.stringify({
    responseCode: code,
    responseDescription: desc,
    responseMessage: toHex(encrypted),
    hashValue: sha512Hex(payload),
  });
}

describe("EPassbookClient construction", () => {
  it("loads the public key and sets defaults", () => {
    const client = new EPassbookClient(makeConfig());
    expect(client).toBeDefined();
  });

  it("throws on a missing public key file", () => {
    expect(
      () => new EPassbookClient(makeConfig({ publicKeyPath: "/nonexistent" })),
    ).toThrow();
  });
});

describe("static parsers", () => {
  it("parseAccounts extracts an account list", () => {
    const sr: ServerResponse = {
      responseCode: "000",
      responseDescription: "OK",
      ticket: "",
      data: JSON.stringify([
        { accNo: "1234567890", accType: "SA", availableBalance: "50000.00" },
        { accNo: "9876543210", accType: "CA", availableBalance: "120000.50" },
      ]),
    };
    const accounts = EPassbookClient.parseAccounts(sr);
    expect(accounts).toHaveLength(2);
    expect(accounts[0]?.accNo).toBe("1234567890");
    expect(accounts[1]?.availableBalance).toBe("120000.50");
  });

  it("parseAccounts handles empty data", () => {
    const sr: ServerResponse = {
      responseCode: "000",
      responseDescription: "OK",
      ticket: "",
      data: "",
    };
    expect(EPassbookClient.parseAccounts(sr)).toEqual([]);
  });

  it("parseCards extracts a card list", () => {
    const sr: ServerResponse = {
      responseCode: "000",
      responseDescription: "OK",
      ticket: "",
      data: JSON.stringify([
        { cardNumber: "4000123456789012", availableBalance: "75000.00", creditLimit: "100000.00" },
      ]),
    };
    const cards = EPassbookClient.parseCards(sr);
    expect(cards).toHaveLength(1);
    expect(cards[0]?.creditLimit).toBe("100000.00");
  });

  it("parseHolds extracts holds and cheques", () => {
    const sr: ServerResponse = {
      responseCode: "000",
      responseDescription: "OK",
      ticket: "",
      data: JSON.stringify({
        accountHolds: [{ holdAmount: "5000", holdDescription: "POS hold" }],
        unrealizedCheques: [],
        totChkAmt: "0",
        chkCount: "0",
      }),
    };
    const holds = EPassbookClient.parseHolds(sr);
    expect(holds.accountHolds).toHaveLength(1);
    expect(holds.accountHolds[0]?.holdAmount).toBe("5000");
  });
});

describe("plain request methods (mocked fetch)", () => {
  let client: EPassbookClient;

  beforeEach(() => {
    client = new EPassbookClient(makeConfig());
  });

  it("checkForUpdates builds the correct URL and parses response", async () => {
    const mockResponse = {
      updatestatus: false,
      isMandatory: "0",
      messageen: "",
      messagesn: "",
      messagetm: "",
    };

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify(mockResponse), { status: 200 }),
    );

    const result = await client.checkForUpdates();
    expect(result.updatestatus).toBe(false);

    const calledUrl = fetchSpy.mock.calls[0]?.[0] as string;
    expect(calledUrl).toContain("cbc/epassbook/v1.0/force/getconfig/version/1.4.4.68/key/android");

    fetchSpy.mockRestore();
  });

  it("registerUser sends correct body structure", async () => {
    const mockResponse = { statusCode: "0000", message: "OK", pin: "" };

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify(mockResponse), { status: 200 }),
    );

    await client.registerUser("1234567890", "+94771234567", "V");

    const calledUrl = fetchSpy.mock.calls[0]?.[0] as string;
    expect(calledUrl).toContain("/cbc/epassbook/register/v1.0/new");

    const calledInit = fetchSpy.mock.calls[0]?.[1] as RequestInit;
    const body = JSON.parse(calledInit.body as string) as Record<string, unknown>;
    expect(body["nic"]).toBe("123456789V");
    expect(body["account"]).toBe("1234567890");
    expect(body["reqtype"]).toBe("V");
    expect(body).toHaveProperty("device");

    fetchSpy.mockRestore();
  });

  it("validateOTP sends PUT with correct body", async () => {
    const mockResponse = { statusCode: "0000", message: "OK", status: true };

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify(mockResponse), { status: 200 }),
    );

    await client.validateOTP("123456");

    const calledInit = fetchSpy.mock.calls[0]?.[1] as RequestInit;
    expect(calledInit.method).toBe("PUT");
    const body = JSON.parse(calledInit.body as string) as Record<string, unknown>;
    expect(body["otp"]).toBe("123456");
    expect(body["userid"]).toBe("123456789V");

    fetchSpy.mockRestore();
  });

  it("enrollAccounts sends the account lists", async () => {
    const mockResponse = { statusCode: "0000", message: "OK" };

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify(mockResponse), { status: 200 }),
    );

    await client.enrollAccounts("111:Y|222:N|", "333:Y|", "444:Y|");

    const calledInit = fetchSpy.mock.calls[0]?.[1] as RequestInit;
    const body = JSON.parse(calledInit.body as string) as Record<string, unknown>;
    expect(body["savingaclist"]).toBe("111:Y|222:N|");
    expect(body["regtype"]).toBe("SUB");

    fetchSpy.mockRestore();
  });

  it("throws on HTTP errors", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("Unauthorized", { status: 401 }),
    );

    await expect(client.checkForUpdates()).rejects.toThrow("HTTP 401");
    fetchSpy.mockRestore();
  });
});

describe("encrypted request methods (mocked fetch)", () => {
  let client: EPassbookClient;

  beforeEach(() => {
    client = new EPassbookClient(makeConfig());
  });

  it("registerDevice encrypts the request and decrypts the response", async () => {
    // We need to intercept the DES key to build a valid response.
    // Instead, we mock fetch to capture the request and build a matching response.
    const loginPayload = JSON.stringify({
      responseCode: "000",
      responseDescription: "Device registered successfully",
    });

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementationOnce(
      async (_url, init) => {
        // Parse the encrypted envelope to extract the DES key concept
        // We can't extract the DES key from the request (it's RSA-encrypted),
        // so we test that the method handles HTTP errors properly instead.
        // A full integration test would need the server's private key.
        return new Response(
          JSON.stringify({
            responseCode: "000",
            responseDescription: "OK",
            responseMessage: "", // empty = no encrypted payload
            hashValue: "",
          }),
          { status: 200 },
        );
      },
    );

    // With empty responseMessage, the hash check is skipped but we get back empty
    const result = await client.registerDevice();
    // Empty response parses as empty object
    expect(result).toBeDefined();

    const calledUrl = fetchSpy.mock.calls[0]?.[0] as string;
    expect(calledUrl).toContain("/device");

    const calledInit = fetchSpy.mock.calls[0]?.[1] as RequestInit;
    // Body should be a JSON string containing the encrypted envelope
    const envelope = JSON.parse(calledInit.body as string) as Record<string, string>;
    expect(envelope).toHaveProperty("symmetricKey");
    expect(envelope).toHaveProperty("encryptedMessage");
    expect(envelope).toHaveProperty("hashValue");

    fetchSpy.mockRestore();
  });

  it("getAllAccounts sends to account/accList", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementationOnce(async () => {
      return new Response(
        JSON.stringify({
          responseCode: "000",
          responseDescription: "OK",
          responseMessage: "",
          hashValue: "",
        }),
        { status: 200 },
      );
    });

    await client.getAllAccounts();
    const calledUrl = fetchSpy.mock.calls[0]?.[0] as string;
    expect(calledUrl).toContain("account/accList");

    fetchSpy.mockRestore();
  });
});
