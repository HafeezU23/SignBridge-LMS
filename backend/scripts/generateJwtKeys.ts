/**
 * Prints fresh ES256 key pairs for the .env (one per portal: APP = desktop app, ADMIN = admin website).
 * Usage: npm run keys:jwt   (paste the output into .env)
 */
import { generateKeyPairSync, randomUUID } from "node:crypto";

for (const prefix of ["APP", "ADMIN"]) {
  const { privateKey, publicKey } = generateKeyPairSync("ec", {
    namedCurve: "P-256",
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
  const oneLine = (pem: string) => JSON.stringify(pem.trim()).replace(/^"|"$/g, "");
  console.log(`${prefix}_JWT_KID=${prefix.toLowerCase()}-${randomUUID().slice(0, 8)}`);
  console.log(`${prefix}_JWT_PRIVATE_KEY="${oneLine(privateKey)}"`);
  console.log(`${prefix}_JWT_PUBLIC_KEY="${oneLine(publicKey)}"`);
}
