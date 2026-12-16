import { createHash, randomBytes, randomUUID } from "node:crypto";
import { SignJWT, exportJWK, generateKeyPair } from "jose";

/**
 * Plays the desktop app's main process (or the admin browser): one device key, DPoP proofs,
 * PKCE verifier/challenge. Mirrors what desktop/ will do.
 */
export const makeDevice = async () => {
  const { privateKey, publicKey } = await generateKeyPair("ES256", { extractable: true });
  const jwk = await exportJWK(publicKey);

  const proof = async (method: string, url: string, accessToken?: string, iat = Math.floor(Date.now() / 1000)) =>
    new SignJWT({
      htm: method,
      htu: url.split("?")[0],
      jti: randomUUID(),
      iat,
      ...(accessToken ? { ath: createHash("sha256").update(accessToken).digest("base64url") } : {}),
    })
      .setProtectedHeader({ alg: "ES256", typ: "dpop+jwt", jwk })
      .sign(privateKey);

  return { proof };
};

export const makePkce = () => {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
};
