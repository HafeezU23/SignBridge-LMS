/**
 * Small secrets on disk, encrypted with Electron safeStorage (async API; the sync one is deprecated).
 * On Windows this is DPAPI: only the same Windows user on the same computer can decrypt it.
 * If the system has no encryption available, nothing is written (the person signs in each time).
 */
import { existsSync } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { app, safeStorage } from "electron";
import type { SecretFile } from "./deviceKey";

export const secureFile = (name: string): SecretFile => {
  const path = () => join(app.getPath("userData"), name);
  let memoryOnly: string | null = null;

  return {
    async load() {
      if (!(await safeStorage.isAsyncEncryptionAvailable())) return memoryOnly;
      if (!existsSync(path())) return null;
      try {
        const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(await readFile(path()));
        if (shouldReEncrypt) await writeFile(path(), await safeStorage.encryptStringAsync(result));
        return result;
      } catch {
        await rm(path(), { force: true });
        return null;
      }
    },
    async save(value) {
      if (!(await safeStorage.isAsyncEncryptionAvailable())) {
        memoryOnly = value;
        return;
      }
      await writeFile(path(), await safeStorage.encryptStringAsync(value), { mode: 0o600 });
    },
    async clear() {
      memoryOnly = null;
      await rm(path(), { force: true });
    },
  };
};
