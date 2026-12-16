import type { Request, Response, NextFunction } from "express";
import { unauthorized, forbidden } from "../errors/index.js";
import { getRequestContext } from "../requestContext/index.js";

/** Who is calling. Filled by `verifyAuth` from identity's public api (shared never imports a module). */
export interface AuthContext {
  userId: string;
  sessionId: string;
  role: "student" | "teacher" | "admin";
  portal: "app" | "admin";
  /** Admin sections (rbac); "*" = super admin */
  permissions: string[];
}

export interface TokenVerifier {
  /** Verifies `Authorization: DPoP <token>` + the `DPoP` proof header. Throws an AppError with details.code. */
  authenticateRequest(req: Request): Promise<AuthContext>;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
      /** Why a token that was sent couldn't be used; protected routes report it */
      authError?: { message: string; code: string; status: number };
    }
  }
}

/**
 * Global: identifies the caller but never rejects. A bad or expired token leaves the request signed out
 * (reason in `req.authError`), so public routes (sign-in, refresh) still work; guards reject protected ones.
 */
export const verifyAuth =
  (verifier: TokenVerifier) =>
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const header = req.headers.authorization;
    if (!header) return next();
    try {
      req.auth = await verifier.authenticateRequest(req);
      const ctx = getRequestContext();
      if (ctx) {
        ctx.actorId = req.auth.userId;
        ctx.actorRole = req.auth.role;
      }
    } catch (err: any) {
      // Only a real token problem (401/403 with a code) signs the caller out. A database or network
      // failure while checking is a server error: answering 401 would make the desktop app end a
      // good session during a short Atlas outage.
      if (err?.statusCode !== 401 && err?.statusCode !== 403) return next(err);
      const code: string = err?.details?.code ?? "INVALID_TOKEN";
      if (code.startsWith("DPOP_")) res.setHeader("WWW-Authenticate", 'DPoP algs="ES256"');
      req.authError = {
        message: err?.message || "Authentication failed. Please sign in again.",
        code,
        status: err?.statusCode === 403 ? 403 : 401,
      };
    }
    next();
  };

const notSignedIn = (req: Request) =>
  req.authError
    ? req.authError.status === 403
      ? forbidden(req.authError.message, { code: req.authError.code })
      : unauthorized(req.authError.message, { code: req.authError.code })
    : unauthorized("Please sign in.", { code: "NOT_SIGNED_IN" });

export const requireAuth = (req: Request, _res: Response, next: NextFunction): void => {
  if (!req.auth) throw notSignedIn(req);
  next();
};

/** Role guard. Students and teachers use the desktop app; admins the admin website (portal is in the token). */
export const requireRole =
  (...roles: AuthContext["role"][]) =>
  (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) throw notSignedIn(req);
    if (!roles.includes(req.auth.role)) {
      throw forbidden("You do not have access to this.", { code: "WRONG_ROLE" });
    }
    next();
  };

/** Admin section guard (HunarHubApp rbac): super admins ("*") pass every section. */
export const requirePermission =
  (...sections: string[]) =>
  (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) throw notSignedIn(req);
    if (req.auth.role !== "admin") throw forbidden("You do not have access to this.", { code: "WRONG_ROLE" });
    const have = new Set(req.auth.permissions);
    if (!have.has("*") && !sections.every((s) => have.has(s))) {
      throw forbidden("Your admin account does not include this section.", { code: "MISSING_PERMISSION", sections });
    }
    next();
  };
