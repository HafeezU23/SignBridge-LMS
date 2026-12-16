import type { Request, Response } from "express";
import { logEvent } from "../services/ports.js";
import { asyncHandler } from "../../../../shared/http/index.js";
import { notFound } from "../../../../shared/errors/index.js";
import { APP_ROLES } from "../constants/identity.js";
import { toUserDto } from "../dto.js";
import { userRepository } from "../repository/userRepository.js";
import { verifyDpopProof } from "../utils/dpop.js";
import { ssoService } from "../services/sso.service.js";
import { tokenService } from "../services/token.service.js";
import { changePassword, requestPasswordReset, resetPassword } from "../services/password.service.js";

const meta = (req: Request) => ({ userAgent: req.get("user-agent") ?? null, ipAddress: req.ip ?? null });
const ok = (res: Response, data: unknown, message = "Done.") => res.status(200).json({ status: "success", message, data });

/** Desktop app (students + teachers): the SSO provider and the app's session. Every step is signed by the device key. */
export const makeAppAuthController = () => ({
  signIn: asyncHandler(async (req, res) => {
    const jkt = await verifyDpopProof(req);
    ok(res, await ssoService.signIn(req.body, jkt));
  }),

  verifyCode: asyncHandler(async (req, res) => {
    const jkt = await verifyDpopProof(req);
    ok(res, await ssoService.verifyDeviceCode(req.body.ticket, req.body.code, jkt));
  }),

  resendCode: asyncHandler(async (req, res) => {
    const jkt = await verifyDpopProof(req);
    ok(res, await ssoService.resendDeviceCode(req.body.ticket, jkt), "A new code was sent.");
  }),

  newPassword: asyncHandler(async (req, res) => {
    const jkt = await verifyDpopProof(req);
    ok(res, await ssoService.setNewPassword(req.body.ticket, req.body.newPassword, jkt), "Your password is saved.");
  }),

  token: asyncHandler(async (req, res) => {
    const jkt = await verifyDpopProof(req);
    ok(res, await ssoService.exchangeCode(req.body.code, req.body.codeVerifier, jkt, meta(req)), "Signed in.");
  }),

  refresh: asyncHandler(async (req, res) => {
    const jkt = await verifyDpopProof(req);
    ok(res, await tokenService.refresh(req.body.refreshToken, jkt, "app", meta(req)));
  }),

  signOut: asyncHandler(async (req, res) => {
    await tokenService.signOut(req.auth!.sessionId);
    logEvent(req.auth!.userId, "auth.logout");
    ok(res, null, "Signed out.");
  }),

  me: asyncHandler(async (req, res) => {
    const user = await userRepository.findById(req.auth!.userId);
    if (!user) throw notFound("Account not found.", { code: "NOT_FOUND" });
    ok(res, { user: toUserDto(user) });
  }),

  forgotPassword: asyncHandler(async (req, res) => {
    await requestPasswordReset(req.body.email, APP_ROLES);
    ok(res, null, "If this email has an EduPercept account, a code is on its way.");
  }),

  resetPassword: asyncHandler(async (req, res) => {
    await resetPassword(req.body.email, req.body.code, req.body.newPassword, APP_ROLES);
    ok(res, null, "Your password is changed. Please sign in.");
  }),

  changePassword: asyncHandler(async (req, res) => {
    await changePassword(req.auth!.userId, req.auth!.sessionId, req.body.currentPassword, req.body.newPassword);
    ok(res, null, "Your password is changed. Other devices were signed out.");
  }),
});

export const appAuthController = makeAppAuthController();
export type AppAuthController = typeof appAuthController;
