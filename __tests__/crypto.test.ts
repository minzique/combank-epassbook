import { describe, it, expect } from "vitest";
import {
  toHex,
  fromHex,
  sha512Hex,
  desEncrypt,
  desDecryptNoPadding,
  loadPublicKeyFromFile,
  encryptRequest,
  decryptResponse,
} from "../src/crypto.js";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes, createCipheriv } from "node:crypto";

const __dirname = dirname(fileURLToPath(import.meta.url));
const keyPath = resolve(__dirname, "..", "assets", "public_key.der.b64");

describe("hex helpers", () => {
  it("round-trips bytes through hex", () => {
    const buf = Buffer.from([0x00, 0x0f, 0x10, 0xff, 0xab]);
    expect(fromHex(toHex(buf))).toEqual(buf);
  });

  it("produces lowercase hex matching the APK", () => {
    expect(toHex(Buffer.from([0x0a, 0xbc]))).toBe("0abc");
  });
});

describe("sha512Hex", () => {
  it("matches a known SHA-512 for empty string", () => {
    const hash = sha512Hex("");
    expect(hash).toMatch(/^cf83e1357/); // well-known prefix
    expect(hash).toHaveLength(128);
  });

  it("hashes UTF-8 consistently", () => {
    const a = sha512Hex("hello world");
    const b = sha512Hex("hello world");
    expect(a).toBe(b);
    expect(a).toHaveLength(128);
  });
});

describe("DES encrypt / decrypt round-trip", () => {
  it("encrypts and decrypts with padding cleanup", () => {
    const key = randomBytes(8);
    const plaintext = '{"nic":"123456789V","iac":"1234"}';

    // Encrypt with PKCS5 padding (like the APK sends)
    const cipherHex = desEncrypt(plaintext, key);
    expect(cipherHex).toBeTruthy();

    // Decrypt with NoPadding (like the APK receives)
    const raw = desDecryptNoPadding(cipherHex, key);

    // Strip non-printable (matches APK's replaceAll("[^\\x20-\\x7e]", ""))
    const cleaned = raw.replace(/[^\x20-\x7e]/g, "");
    expect(cleaned).toBe(plaintext);
  });

  it("handles payloads that need multiple DES blocks", () => {
    const key = randomBytes(8);
    const plaintext = "A".repeat(100); // > 8 bytes

    const cipherHex = desEncrypt(plaintext, key);
    const raw = desDecryptNoPadding(cipherHex, key);
    const cleaned = raw.replace(/[^\x20-\x7e]/g, "");
    expect(cleaned).toBe(plaintext);
  });
});

describe("loadPublicKeyFromFile", () => {
  it("loads the server public key from the APK asset", () => {
    const key = loadPublicKeyFromFile(keyPath);
    expect(key.type).toBe("public");
    expect(key.asymmetricKeyType).toBe("rsa");
  });
});

describe("encryptRequest", () => {
  it("produces a valid envelope with three fields", () => {
    const serverKey = loadPublicKeyFromFile(keyPath);
    const payload = '{"identificationNumber":"TEST","iac":"0000"}';

    const { body, desKey } = encryptRequest(payload, serverKey);
    expect(desKey).toHaveLength(8);

    const envelope = JSON.parse(body) as Record<string, string>;
    expect(envelope).toHaveProperty("symmetricKey");
    expect(envelope).toHaveProperty("encryptedMessage");
    expect(envelope).toHaveProperty("hashValue");

    // hashValue should match SHA-512 of the plaintext
    expect(envelope["hashValue"]).toBe(sha512Hex(payload));
  });
});

describe("decryptResponse", () => {
  it("decrypts a simulated server response", () => {
    // Simulate: server encrypts a JSON response with the same DES key
    const desKey = randomBytes(8);
    const serverPayload = '{"responseCode":"000","data":"[]","ticket":"abc"}';

    // Server-side: DES/ECB encrypt (with padding, as server would)
    const cipher = createCipheriv("des-ecb", desKey, null);
    const encrypted = Buffer.concat([
      cipher.update(serverPayload, "utf-8"),
      cipher.final(),
    ]);
    const responseMessage = toHex(encrypted);
    const hashValue = sha512Hex(serverPayload);

    const result = decryptResponse(
      {
        responseMessage,
        hashValue,
        responseCode: "000",
        responseDescription: "Success",
      },
      desKey,
    );

    expect(result.hashValid).toBe(true);
    expect(result.payload).toBe(serverPayload);
    expect(result.responseCode).toBe("000");
  });

  it("detects hash mismatch (tampered response)", () => {
    const desKey = randomBytes(8);
    const serverPayload = '{"responseCode":"000"}';

    const cipher = createCipheriv("des-ecb", desKey, null);
    const encrypted = Buffer.concat([
      cipher.update(serverPayload, "utf-8"),
      cipher.final(),
    ]);

    const result = decryptResponse(
      {
        responseMessage: toHex(encrypted),
        hashValue: "0000deadbeef", // wrong hash
        responseCode: "000",
        responseDescription: "Success",
      },
      desKey,
    );

    expect(result.hashValid).toBe(false);
    expect(result.payload).toBe(serverPayload);
  });

  it("handles empty responseMessage gracefully", () => {
    const desKey = randomBytes(8);
    const result = decryptResponse(
      {
        responseMessage: "",
        hashValue: "",
        responseCode: "111",
        responseDescription: "Auth error",
      },
      desKey,
    );

    expect(result.payload).toBe("");
    expect(result.hashValid).toBe(false);
    expect(result.responseCode).toBe("111");
  });
});
