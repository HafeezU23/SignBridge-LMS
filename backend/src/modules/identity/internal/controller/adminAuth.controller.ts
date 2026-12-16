import type { CookieOptions, Request, Response } from "express";
import { logEvent } from "../services/ports.js";
import { asyncHandler } from "../../../../shared/http/index.js";
import { config } from "../../../../shared/config/index.js";
import { notFound, unauthorized } from "../../../../shared/errors/index.js";
import { toUserDto } from "../dto.js";
import { userRepository } from "../repository/userRepository.js";
import { verifyDpopProof } from "../utils/dpop.js";
import { adminAuthService } from "../services/adminAuth.service.js";
import { tokenService } from "../services/token.service.js";
import { changePassword, requestPasswordReset, resetPassword } from "../services/password.service.js";

export const ADMIN_REFRESH_COOKIE = "ep_admin_refresh";
const COOKIE_PATH = "/api/identity/admin/auth";

const cookieOptions = (expires: Date): CookieOptions => ({
  httpOnly: true,
  secure: config.isProduction,
  sameSite: "strict",
  path: COOKIE_PATH,
  expires,
});

const meta = (req: Request) => ({ userAgent: req.get("user-agent") ?? null, ipAddress: req.ip ?? null });
const ok = (res: Response, data: unknown, message = "Done.") => res.status(200).json({ status: "success", message, data });

/** Admin website: refresh token only in an HttpOnly cookie (never readable by page scripts). */
export const makeAdminAuthController = () => ({
  signIn: asyncHandler(async (req, res) => {
    const jkt = await verifyDpopProof(req);
    const { refreshToken, ...rest } = await adminAuthService.signIn(req.body, jkt, meta(req));
    res.cookie(ADMIN_REFRESH_COOKIE, refreshToken, cookieOptions(new Date(rest.refreshTokenExpiresAt)));
    ok(res, rest, "Signed in.");
  }),

  refresh: asyncHandler(async (req, res) => {
    const token = req.cookies?.[ADMIN_REFRESH_COOKIE] as string | undefined;
    if (!token) throw unauthorized("Please sign in.", { code: "SESSION_ENDED" });
    const jkt = await verifyDpopProof(req);
    const { refreshToken, ...rest } = await tokenService.refresh(token, jkt, "admin", meta(req));
    // No new refresh token = a racing request inside the grace window: the browser already has the current cookie
    if (refreshToken) res.cookie(ADMIN_REFRESH_COOKIE, refreshToken, cookieOptions(new Date(rest.refreshTokenExpiresAt)));
    ok(res, rest);
  }),

  signOut: asyncHandler(async (req, res) => {
    await tokenService.signOut(req.auth!.sessionId);
    logEvent(req.auth!.userId, "auth.logout");
    res.clearCookie(ADMIN_REFRESH_COOKIE, { path: COOKIE_PATH });
    ok(res, null, "Signed out.");
  }),

  me: asyncHandler(async (req, res) => {
    const user = await userRepository.findById(req.auth!.userId);
    if (!user) throw notFound("Account not found.", { code: "NOT_FOUND" });
    ok(res, { user: toUserDto(user) });
  }),

  forgotPassword: asyncHandler(async (req, res) => {
    await requestPasswordReset(req.body.email, ["admin"]);
    ok(res, null, "If this email has an admin account, a code is on its way.");
  }),

  resetPassword: asyncHandler(async (req, res) => {
    await resetPassword(req.body.email, req.body.code, req.body.newPassword, ["admin"]);
    ok(res, null, "Your password is changed. Please sign in.");
  }),

  changePassword: asyncHandler(async (req, res) => {
    await changePassword(req.auth!.userId, req.auth!.sessionId, req.body.currentPassword, req.body.newPassword);
    ok(res, null, "Your password is changed. Other devices were signed out.");
  }),
});

export const adminAuthController = makeAdminAuthController();
export type AdminAuthController = typeof adminAuthController;
