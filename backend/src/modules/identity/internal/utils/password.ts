import argon2 from "argon2";
import bcrypt from "bcryptjs";

/**
 * argon2id with OWASP's minimum (19 MiB, 2 passes, 1 lane), same as HunarHubApp, so both apps
 * accept each other's hashes. Old bcrypt hashes still verify and are upgraded at the next sign-in.
 */
const OPTIONS = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;
const isBcrypt = (hash: string) => /^\$2[aby]\$/.test(hash);

export const hashPassword = (plain: string): Promise<string> => argon2.hash(plain, OPTIONS);

export const verifyPassword = async (plain: string, hash: string): Promise<boolean> => {
  if (!hash) return false;
  if (isBcrypt(hash)) return bcrypt.compare(plain, hash);
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
};

export const needsRehash = (hash: string): boolean => {
  if (isBcrypt(hash)) return true;
  try {
    return argon2.needsRehash(hash, OPTIONS);
  } catch {
    return true;
  }
};

/** A real hash to compare against when the email does not exist, so timing does not reveal accounts. */
let dummyHash: Promise<string> | null = null;
export const dummyPasswordCheck = async (plain: string): Promise<void> => {
  dummyHash ??= argon2.hash("not-a-real-password-for-timing", OPTIONS);
  await argon2.verify(await dummyHash, plain).catch(() => false);
};
