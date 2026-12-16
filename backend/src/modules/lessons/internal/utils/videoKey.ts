/**
 * Each version's 16-byte AES-128 HLS key, sealed at rest with AES-256-GCM under VIDEO_KEY_MASTER_KEY
 * (same format and key as HunarHubApp). The plain key exists only in memory: in the worker while it
 * encodes, and in the answer to an allowed /key request. Never logged, never in R2.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { config } from "../../../../shared/index.js";

export interface SealedKey {
  keyCipher: string;
  keyIv: string;
  keyTag: string;
}

const masterKey = (): Buffer => {
  const value = config.video.keyMasterKey;
  if (!value) throw new Error("VIDEO_KEY_MASTER_KEY is not set: lesson videos cannot be used.");
  const key = Buffer.from(value, "base64");
  if (key.length !== 32) throw new Error("VIDEO_KEY_MASTER_KEY must be 32 bytes, base64.");
  return key;
};

export const isVideoKeyConfigured = (): boolean => Boolean(config.video.keyMasterKey);

export const sealVideoKey = (key: Buffer): SealedKey => {
  if (key.length !== 16) throw new Error("A video key is exactly 16 bytes.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", masterKey(), iv);
  const sealed = Buffer.concat([cipher.update(key), cipher.final()]);
  return { keyCipher: sealed.toString("base64"), keyIv: iv.toString("base64"), keyTag: cipher.getAuthTag().toString("base64") };
};

export const openVideoKey = (doc: { keyCipher?: string | null; keyIv?: string | null; keyTag?: string | null }): Buffer => {
  if (!doc.keyCipher || !doc.keyIv || !doc.keyTag) throw new Error("This video key was purged.");
  const decipher = createDecipheriv("aes-256-gcm", masterKey(), Buffer.from(doc.keyIv, "base64"));
  decipher.setAuthTag(Buffer.from(doc.keyTag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(doc.keyCipher, "base64")), decipher.final()]);
};
