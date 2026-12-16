import { createCipheriv, createDecipheriv, createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { config } from "../config/config.js";

/**
 * Same formats as HunarHubApp (shared database):
 * - encryptSecret/decryptSecret: AES-256-GCM "v1:<iv>:<tag>:<data>" with APP_ENCRYPTION_KEY (SMTP passwords).
 * - hashToken: SHA-256 hex for values only ever compared (codes, refresh tokens, tickets).
 */
const FORMAT = "v1";

const encryptionKey = (): Buffer => {
  if (!config.encryptionKey) throw new Error("APP_ENCRYPTION_KEY is not set.");
  const key = Buffer.from(config.encryptionKey, "base64");
  if (key.length !== 32) throw new Error("APP_ENCRYPTION_KEY must be 32 bytes, base64 encoded.");
  return key;
};

export const encryptSecret = (plain: string): string => {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [FORMAT, iv.toString("base64"), cipher.getAuthTag().toString("base64"), data.toString("base64")].join(":");
};

export const decryptSecret = (stored: string): string => {
  const [format, iv, tag, data] = stored.split(":");
  if (format !== FORMAT || !iv || !tag || !data) throw new Error("Unrecognised encrypted value format");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");
};

export const hashToken = (value: string): string => createHash("sha256").update(value).digest("hex");

export const sha256Base64Url = (value: string): string => createHash("sha256").update(value).digest("base64url");

/** Constant-time comparison of two strings. */
export const safeEqual = (a: string, b: string): boolean => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

/** Random, URL-safe secret (default 256 bits). */
export const randomToken = (bytes = 32): string => randomBytes(bytes).toString("base64url");

/** Six-digit code for emails. */
export const randomDigits = (length = 6): string => String(randomInt(0, 10 ** length)).padStart(length, "0");
