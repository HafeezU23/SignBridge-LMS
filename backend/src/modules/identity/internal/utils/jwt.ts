import { randomUUID } from "node:crypto";
import { SignJWT, jwtVerify, importPKCS8, importSPKI, errors } from "jose";
import { config } from "../../../../shared/config/index.js";
import type { SessionPortal } from "../models/session.model.js";
import type { UserRole } from "../constants/identity.js";

export interface VerifiedAccessToken {
  userId: string;
  sessionId: string;
  role: UserRole;
  portal: SessionPortal;
  jkt: string;
}

const FORBIDDEN_HEADER_PARAMS = ["jku", "x5u", "jwk", "x5c", "zip", "cty"] as const;
const PORTALS: SessionPortal[] = ["app", "admin"];
type SigningKey = Awaited<ReturnType<typeof importPKCS8>>;
type VerifyingKey = Awaited<ReturnType<typeof importSPKI>>;

interface KeyRing {
  signing: Map<SessionPortal, { kid: string; key: SigningKey }>;
  verifying: Map<string, { portal: SessionPortal; key: VerifyingKey }>;
}

let ring: Promise<KeyRing> | null = null;

/** Each portal has its own ES256 key pair (a leaked admin key can't sign app tokens and the reverse). */
const keyRing = (): Promise<KeyRing> =>
  (ring ??= (async () => {
    const signing = new Map<SessionPortal, { kid: string; key: SigningKey }>();
    const verifying = new Map<string, { portal: SessionPortal; key: VerifyingKey }>();
    for (const portal of PORTALS) {
      const cfg = config.jwt[portal];
      const [priv, pub] = await Promise.all([importPKCS8(cfg.privateKey, "ES256"), importSPKI(cfg.publicKey, "ES256")]);
      signing.set(portal, { kid: cfg.kid, key: priv });
      verifying.set(cfg.kid, { portal, key: pub });
      if (cfg.previousKid && cfg.previousPublicKey) {
        verifying.set(cfg.previousKid, { portal, key: await importSPKI(cfg.previousPublicKey, "ES256") });
      }
    }
    return { signing, verifying };
  })());

/** Short-lived (10 min) access token bound to the device key: `cnf.jkt` (RFC 9449). */
export const issueAccessToken = async (p: { userId: string; sessionId: string; role: UserRole; portal: SessionPortal; jkt: string }) => {
  const entry = (await keyRing()).signing.get(p.portal)!;
  return new SignJWT({ role: p.role, portal: p.portal, sessionId: p.sessionId, cnf: { jkt: p.jkt } })
    .setProtectedHeader({ alg: "ES256", typ: "at+jwt", kid: entry.kid })
    .setIssuer(config.jwt.issuer)
    .setAudience(config.jwt.audience)
    .setSubject(p.userId)
    .setIssuedAt()
    .setNotBefore("0s")
    .setExpirationTime(config.jwt.accessTokenExpiry)
    .setJti(randomUUID())
    .sign(entry.key);
};

export const verifyAccessTokenJwt = async (token: string): Promise<VerifiedAccessToken> => {
  const { verifying } = await keyRing();
  let keyPortal: SessionPortal | undefined;
  const { payload } = await jwtVerify(
    token,
    async (header) => {
      for (const param of FORBIDDEN_HEADER_PARAMS) {
        if (header[param] !== undefined) throw new errors.JWSSignatureVerificationFailed(`Forbidden JWT header: ${param}`);
      }
      if (header.alg !== "ES256" || header.typ !== "at+jwt") throw new errors.JWSSignatureVerificationFailed("Bad alg or typ");
      const entry = typeof header.kid === "string" ? verifying.get(header.kid) : undefined;
      if (!entry) throw new errors.JWSSignatureVerificationFailed("Unknown kid");
      keyPortal = entry.portal;
      return entry.key;
    },
    {
      algorithms: ["ES256"],
      issuer: config.jwt.issuer,
      audience: config.jwt.audience,
      typ: "at+jwt",
      requiredClaims: ["sub", "exp", "iat", "jti", "role", "portal", "sessionId", "cnf"],
      clockTolerance: 5,
      maxTokenAge: "15m",
    }
  );
  const cnf = payload.cnf as { jkt?: unknown } | undefined;
  const role = payload.role as UserRole;
  const portal = payload.portal as SessionPortal;
  // The portal claim must match the key that signed it
  if (
    typeof payload.sub !== "string" ||
    typeof payload.sessionId !== "string" ||
    typeof cnf?.jkt !== "string" ||
    portal !== keyPortal ||
    !["admin", "teacher", "student"].includes(role)
  ) {
    throw new errors.JWTClaimValidationFailed("Bad access token claims", payload);
  }
  return { userId: payload.sub, sessionId: payload.sessionId, role, portal, jkt: cnf.jkt };
};
