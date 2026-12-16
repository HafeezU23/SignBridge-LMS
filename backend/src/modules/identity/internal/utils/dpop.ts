import type { Request } from "express";
import { jwtVerify, EmbeddedJWK, calculateJwkThumbprint } from "jose";
import { config } from "../../../../shared/config/index.js";
import { unauthorized } from "../../../../shared/errors/index.js";
import { logger } from "../../../../shared/logger/index.js";
import { sha256Base64Url } from "../../../../shared/utils/index.js";
import { DpopJtiModel } from "../models/dpopJti.model.js";

const requestPath = (req: Request): string => (req.originalUrl || req.path || "/").split("?")[0]!;

const htuMatches = (htu: unknown, req: Request): boolean => {
  if (typeof htu !== "string" || !htu) return false;
  const path = requestPath(req);
  if (htu === `${config.publicOrigin}${path}`) return true;
  // Outside production also accept the actual host (tests on random ports, localhost aliases)
  return !config.isProduction && htu === `${req.protocol}://${req.get("host")}${path}`;
};

/**
 * Verifies the `DPoP` proof header (RFC 9449), as in womens:
 * ES256, typ "dpop+jwt", at most 60 s old, bound to this method + URL (+ the access token via `ath`),
 * single use (jti stored 2 min). Returns the key's thumbprint (jkt).
 *
 * The desktop app makes these proofs in its main process with the DEVICE key; the admin website
 * with a non-extractable WebCrypto key. Pages never hold a token without its key.
 */
export async function verifyDpopProof(req: Request, accessToken?: string): Promise<string> {
  const proof = req.header("DPoP");
  if (!proof) throw unauthorized("This request must come from the EduPercept app.", { code: "DPOP_MISSING" });

  let payload: Record<string, unknown>;
  let jwk: Record<string, unknown> | undefined;
  try {
    const verified = await jwtVerify(proof, EmbeddedJWK, {
      typ: "dpop+jwt",
      algorithms: ["ES256"],
      maxTokenAge: "60s",
      clockTolerance: 5,
      requiredClaims: ["jti", "htm", "htu", "iat"],
    });
    payload = verified.payload as Record<string, unknown>;
    jwk = verified.protectedHeader.jwk as Record<string, unknown> | undefined;
  } catch (err: any) {
    if (err?.claim === "iat") {
      // A genuine proof from a computer whose clock is off: the client resyncs from the `Date` header and retries
      throw unauthorized("The computer's clock is wrong. Please check the date and time.", { code: "DPOP_IAT_INVALID" });
    }
    logger.warn({ err: err?.message, path: req.originalUrl }, "invalid DPoP proof");
    throw unauthorized("Invalid request signature.", { code: "DPOP_INVALID" });
  }

  if (payload.htm !== req.method || !htuMatches(payload.htu, req)) {
    throw unauthorized("Request signature does not match this request.", { code: "DPOP_HTM_HTU_MISMATCH" });
  }
  if (accessToken && payload.ath !== sha256Base64Url(accessToken)) {
    throw unauthorized("Request signature does not match the token.", { code: "DPOP_ATH_MISMATCH" });
  }
  if (!jwk) throw unauthorized("Invalid request signature.", { code: "DPOP_INVALID" });

  try {
    await DpopJtiModel.create({ jti: String(payload.jti) });
  } catch (err: any) {
    if (err?.code === 11000) throw unauthorized("This request was already used.", { code: "DPOP_REPLAY" });
    throw err;
  }
  return calculateJwkThumbprint(jwk as any, "sha256");
}
