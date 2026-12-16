import type { Request } from "express";
import { logEvent } from "./ports.js";
import { config } from "../../../../shared/config/index.js";
import { forbidden, unauthorized } from "../../../../shared/errors/index.js";
import type { AuthContext } from "../../../../shared/http/index.js";
import { deviceLabel } from "../../../../shared/requestContext/index.js";
import { hashToken, randomToken } from "../../../../shared/utils/index.js";
import { effectivePermissions, type TokenPairDto } from "../dto.js";
import type { UserRole } from "../constants/identity.js";
import type { SessionPortal } from "../models/session.model.js";
import { sessionRepository, type SessionRepository } from "../repository/sessionRepository.js";
import { userRepository, type UserRepository } from "../repository/userRepository.js";
import { verifyAccessTokenJwt, issueAccessToken } from "../utils/jwt.js";
import { verifyDpopProof } from "../utils/dpop.js";

/** "10m" / "30d" / "1d" / "3600" -> milliseconds */
export const durationMs = (value: string): number => {
  const m = /^(\d+)\s*([smhd]?)$/.exec(value.trim());
  if (!m) throw new Error(`Bad duration: ${value}`);
  const n = Number(m[1]);
  return n * ({ s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000, "": 1_000 } as const)[m[2] as "s"];
};

export interface ClientMeta {
  userAgent?: string | null;
  ipAddress?: string | null;
}

/** Sessions and tokens for both portals: issue, refresh (rotating), authenticate requests, sign out. */
export const makeTokenService = (sessions: SessionRepository = sessionRepository, users: UserRepository = userRepository) => {
  const accessSeconds = Math.round(durationMs(config.jwt.accessTokenExpiry) / 1000);

  const issue = async (p: {
    userId: string;
    role: UserRole;
    portal: SessionPortal;
    jkt: string;
    meta: ClientMeta;
    familyId?: string;
  }): Promise<TokenPairDto & { refreshToken: string; familyId: string; sessionId: string }> => {
    const refreshToken = randomToken(32);
    const expiresAt = new Date(Date.now() + durationMs(config.jwt[p.portal].refreshExpiry));
    const session = await sessions.create({
      userId: p.userId,
      role: p.role,
      portal: p.portal,
      ...(p.familyId ? { familyId: p.familyId } : {}),
      refreshTokenHash: hashToken(refreshToken),
      dpopJkt: p.jkt,
      userAgent: p.meta.userAgent ?? null,
      deviceLabel: deviceLabel(p.meta.userAgent),
      ipAddress: p.meta.ipAddress ?? null,
      expiresAt,
    });
    const accessToken = await issueAccessToken({ userId: p.userId, sessionId: String(session._id), role: p.role, portal: p.portal, jkt: p.jkt });
    return {
      accessToken,
      refreshToken,
      accessTokenExpiresIn: accessSeconds,
      refreshTokenExpiresAt: expiresAt.toISOString(),
      familyId: session.familyId,
      sessionId: String(session._id),
    };
  };

  /**
   * Rotating refresh, bound to the device key. A refresh token used twice:
   * - within a few seconds (two requests racing): the family's current session answers, no new refresh token;
   * - later: theft, the whole sign-in is revoked.
   */
  const refresh = async (refreshToken: string, jkt: string, portal: SessionPortal, meta: ClientMeta) => {
    const tokenHash = hashToken(refreshToken);
    const claimed = await sessions.claimRefreshToken(tokenHash, jkt);
    if (!claimed) {
      const known = await sessions.findByRefreshTokenHash(tokenHash);
      if (known && !known.isRevoked && known.used && known.dpopJkt === jkt) {
        const graceMs = config.jwt.refreshReuseGraceSeconds * 1000;
        if (known.rotatedAt && Date.now() - new Date(known.rotatedAt).getTime() <= graceMs) {
          const current = await sessions.findLiveInFamily(known.familyId);
          if (current) {
            const accessToken = await issueAccessToken({
              userId: String(current.userId),
              sessionId: String(current._id),
              role: current.role,
              portal: current.portal,
              jkt,
            });
            return { accessToken, accessTokenExpiresIn: accessSeconds, refreshTokenExpiresAt: new Date(current.expiresAt).toISOString() } as TokenPairDto;
          }
        }
        await sessions.revokeFamily(known.familyId, "token_reuse");
        logEvent(known.userId, "auth.refresh_reuse_detected");
      }
      throw unauthorized("Your session has ended. Please sign in again.", { code: "SESSION_ENDED" });
    }
    if (claimed.portal !== portal) {
      await sessions.revokeFamily(claimed.familyId, "token_reuse");
      throw unauthorized("Your session has ended. Please sign in again.", { code: "SESSION_ENDED" });
    }
    const user = await users.findAuthInfo(claimed.userId);
    if (!user || user.status === "suspended" || user.role !== claimed.role) {
      await sessions.revokeFamily(claimed.familyId, user?.status === "suspended" ? "account_suspended" : "admin_forced");
      throw user?.status === "suspended"
        ? forbidden("Your account is suspended. Please contact EduPercept.", { code: "ACCOUNT_SUSPENDED" })
        : unauthorized("Your session has ended. Please sign in again.", { code: "SESSION_ENDED" });
    }
    const pair = await issue({ userId: String(claimed.userId), role: claimed.role, portal, jkt, meta, familyId: claimed.familyId });
    const { familyId: _f, sessionId: _s, ...dto } = pair;
    return dto as TokenPairDto;
  };

  /** TokenVerifier for `verifyAuth`: `Authorization: DPoP <token>` + `DPoP` proof, session live, account allowed. */
  const authenticateRequest = async (req: Request): Promise<AuthContext> => {
    const header = req.headers.authorization ?? "";
    if (!header.startsWith("DPoP ")) throw unauthorized("This request must come from the EduPercept app.", { code: "DPOP_MISSING" });
    const token = header.slice(5).trim();

    let payload;
    try {
      payload = await verifyAccessTokenJwt(token);
    } catch (err: any) {
      if (err?.code === "ERR_JWT_EXPIRED") throw unauthorized("Your session has expired.", { code: "TOKEN_EXPIRED" });
      throw unauthorized("Please sign in again.", { code: "INVALID_TOKEN" });
    }
    // The proof's single-use record and the session/account reads go to the database at the same time
    // (one round trip instead of two). Nothing is trusted until all three have passed.
    const [proofJkt, session, user] = await Promise.all([
      verifyDpopProof(req, token),
      sessions.findLiveById(payload.sessionId),
      users.findAuthInfo(payload.userId),
    ]);
    if (proofJkt !== payload.jkt) throw unauthorized("This request was not signed by the signed-in device.", { code: "DPOP_KEY_MISMATCH" });

    if (!session || session.dpopJkt !== proofJkt || String(session.userId) !== payload.userId) {
      throw unauthorized("You were signed out. Please sign in again.", { code: "SESSION_REVOKED" });
    }
    if (!user || user.role !== payload.role) throw unauthorized("You were signed out. Please sign in again.", { code: "SESSION_REVOKED" });
    if (user.status === "suspended") throw forbidden("Your account is suspended. Please contact EduPercept.", { code: "ACCOUNT_SUSPENDED" });

    // lastActiveAt at most once a minute (one write per minute per device, not per request)
    const last = (session as { lastActiveAt?: Date }).lastActiveAt;
    if (!last || Date.now() - new Date(last).getTime() > 60_000) sessions.touch(payload.sessionId).catch(() => {});

    return {
      userId: payload.userId,
      sessionId: payload.sessionId,
      role: payload.role,
      portal: payload.portal,
      permissions: effectivePermissions(user),
    };
  };

  const signOut = (sessionId: string) => sessions.revokeFamilyOf(sessionId, "sign_out");

  return Object.freeze({ issue, refresh, authenticateRequest, signOut, accessSeconds });
};

export type TokenService = ReturnType<typeof makeTokenService>;
export const tokenService = makeTokenService();
