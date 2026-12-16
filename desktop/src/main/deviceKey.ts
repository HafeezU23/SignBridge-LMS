/**
 * The device key: an ES256 (P-256) key pair made on first start. The private key never leaves
 * this computer: it is saved encrypted with safeStorage (Windows DPAPI: only this Windows user can
 * read it) and lives only in the main process. Every API request carries a DPoP proof signed with it
 * (RFC 9449), and the server binds the person's tokens to this key's thumbprint.
 *
 * Plain node:crypto (no Electron import) so the SSO client can be checked outside Electron.
 */
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomUUID, sign, type KeyObject } from "node:crypto";

export interface SecretFile {
  load(): Promise<string | null>;
  save(value: string): Promise<void>;
  clear(): Promise<void>;
}

const b64url = (input: Buffer | string) => Buffer.from(input).toString("base64url");

export interface DeviceKey {
  /** DPoP proof for one request. `clockOffsetMs` = server time - local time (fixes a wrong PC clock). */
  proof(method: string, url: string, accessToken?: string, clockOffsetMs?: number): string;
}

export const loadDeviceKey = async (file: SecretFile): Promise<DeviceKey> => {
  let privateKey: KeyObject;
  const stored = await file.load();
  if (stored) {
    privateKey = createPrivateKey({ key: JSON.parse(stored), format: "jwk" });
  } else {
    privateKey = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
    await file.save(JSON.stringify(privateKey.export({ format: "jwk" })));
  }
  const { kty, crv, x, y } = createPublicKey(privateKey).export({ format: "jwk" }) as Record<string, string>;
  const header = b64url(JSON.stringify({ alg: "ES256", typ: "dpop+jwt", jwk: { kty, crv, x, y } }));

  return {
    proof(method, url, accessToken, clockOffsetMs = 0) {
      const payload = b64url(
        JSON.stringify({
          htm: method,
          htu: url.split("?")[0],
          jti: randomUUID(),
          iat: Math.floor((Date.now() + clockOffsetMs) / 1000),
          ...(accessToken ? { ath: createHash("sha256").update(accessToken).digest("base64url") } : {}),
        })
      );
      const signature = sign("sha256", Buffer.from(`${header}.${payload}`), { key: privateKey, dsaEncoding: "ieee-p1363" });
      return `${header}.${payload}.${b64url(signature)}`;
    },
  };
};
