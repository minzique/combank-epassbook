/**
 * Encryption envelope matching the ePassbook APK's SecurityHelper / CryptoHelper.
 *
 * Request flow:
 *   1. Generate a random 8-byte DES key
 *   2. DES/ECB/PKCS5Padding-encrypt the JSON plaintext
 *   3. SHA-512 hash the plaintext
 *   4. RSA/ECB/PKCS1Padding-encrypt the DES key with the server's public key
 *   5. Send { symmetricKey, encryptedMessage, hashValue }
 *
 * Response flow:
 *   1. DES/ECB/NoPadding-decrypt responseMessage with the same DES key
 *   2. Strip non-printable bytes (keep 0x20–0x7e)
 *   3. Verify SHA-512 hash matches hashValue
 *   4. Parse the resulting JSON
 */

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  publicEncrypt,
  constants,
  type KeyObject,
} from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// ── Hex helpers (match CryptoHelper.getHexString / getByteArray) ──

export function toHex(buf: Buffer): string {
  return buf.toString("hex");
}

export function fromHex(hex: string): Buffer {
  return Buffer.from(hex, "hex");
}

// ── SHA-512 (match SecurityHelper.getHashString) ──

export function sha512Hex(input: string): string {
  return createHash("sha512").update(input, "utf-8").digest("hex");
}

// ── DES/ECB encrypt (PKCS5 padding — Java default for "DES") ──

export function desEncrypt(plaintext: string, key: Buffer): string {
  const cipher = createCipheriv("des-ecb", key, null);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf-8"),
    cipher.final(),
  ]);
  return toHex(encrypted);
}

// ── DES/ECB decrypt (NoPadding — explicit in the APK) ──

export function desDecryptNoPadding(ciphertextHex: string, key: Buffer): string {
  const decipher = createDecipheriv("des-ecb", key, null);
  decipher.setAutoPadding(false);
  const decrypted = Buffer.concat([
    decipher.update(fromHex(ciphertextHex)),
    decipher.final(),
  ]);
  return decrypted.toString("utf-8");
}

// ── RSA/ECB/PKCS1Padding encrypt ──

export function rsaEncrypt(data: Buffer, publicKey: KeyObject): string {
  const encrypted = publicEncrypt(
    { key: publicKey, padding: constants.RSA_PKCS1_PADDING },
    data,
  );
  return toHex(encrypted);
}

// ── Load server public key from X.509 certificate (base64-DER) ──

import { createPublicKey, type KeyLike } from "node:crypto";
import { X509Certificate } from "node:crypto";

export function loadPublicKeyFromCertB64(b64: string): KeyObject {
  const der = Buffer.from(b64, "base64");
  const cert = new X509Certificate(der);
  // cert.publicKey is already a KeyObject — return it directly
  return cert.publicKey as KeyObject;
}

export function loadPublicKeyFromFile(path?: string): KeyObject {
  const resolved =
    path ??
    resolve(
      dirname(fileURLToPath(import.meta.url)),
      "..",
      "assets",
      "public_key.der.b64",
    );
  const raw = readFileSync(resolved, "utf-8").trim();
  return loadPublicKeyFromCertB64(raw);
}

// ── Envelope: prepare request ──

export interface EncryptedRequest {
  /** The JSON body to POST (stringified { symmetricKey, encryptedMessage, hashValue }) */
  body: string;
  /** The DES key (kept for decrypting the response) */
  desKey: Buffer;
}

export function encryptRequest(
  jsonPayload: string,
  serverPublicKey: KeyObject,
): EncryptedRequest {
  // 1. Generate random DES key (8 bytes)
  const desKey = randomBytes(8);

  // 2. DES-encrypt the payload
  const encryptedMessage = desEncrypt(jsonPayload, desKey);

  // 3. SHA-512 hash the plaintext
  const hashValue = sha512Hex(jsonPayload);

  // 4. RSA-encrypt the DES key
  const symmetricKey = rsaEncrypt(desKey, serverPublicKey);

  // 5. Build the envelope
  const envelope = JSON.stringify({ symmetricKey, encryptedMessage, hashValue });
  return { body: envelope, desKey };
}

// ── Envelope: process response ──

export interface DecryptedResponse {
  /** Decrypted JSON string */
  payload: string;
  /** Whether the hash matched */
  hashValid: boolean;
  /** Raw response code from the outer envelope */
  responseCode: string;
  responseDescription: string;
}

export function decryptResponse(
  responseBody: {
    responseMessage: string;
    hashValue: string;
    responseCode: string;
    responseDescription: string;
  },
  desKey: Buffer,
): DecryptedResponse {
  const { responseMessage, hashValue, responseCode, responseDescription } =
    responseBody;

  if (!responseMessage) {
    return {
      payload: "",
      hashValid: false,
      responseCode,
      responseDescription,
    };
  }

  // 1. DES/ECB/NoPadding decrypt
  const raw = desDecryptNoPadding(responseMessage, desKey);

  // 2. Strip non-printable (keep 0x20–0x7e, matching the APK regex)
  const cleaned = raw.replace(/[^\x20-\x7e]/g, "");

  // 3. Verify hash
  const computedHash = sha512Hex(cleaned);
  const hashValid = computedHash === hashValue;

  return { payload: cleaned, hashValid, responseCode, responseDescription };
}
