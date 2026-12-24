import type { Types } from "mongoose";
import { config } from "../../../../shared/config/index.js";
import { badRequest, forbidden, tooManyRequests, unauthorized } from "../../../../shared/errors/index.js";
import { hashToken, maskEmail, randomToken } from "../../../../shared/utils/index.js";
import { APP_ROLES, AUTH_RULES, type AppRole } from "../constants/identity.js";
import { toUserDto, type TokenPairDto, type UserDto } from "../dto.js";
import type { ISignInTicket } from "../models/signInTicket.model.js";
import { deviceRepository } from "../repository/deviceRepository.js";
import { sessionRepository } from "../repository/sessionRepository.js";
import { signInTicketRepository } from "../repository/signInTicketRepository.js";
import { userRepository } from "../repository/userRepository.js";
import { hashPassword, verifyPassword } from "../utils/password.js";
import { pkceMatches } from "../utils/pkce.js";
import { otpService } from "./otp.service.js";
import { checkPassword, otpProblem, recordGoodPassword, sendCode } from "./password.service.js";
import { tokenService, type ClientMeta } from "./token.service.js";
import { logEvent } from "./ports.js";

/**
 * The SSO provider of the desktop app (owner 2026-12-10).
 *
 *  native sign-in screen ──email+password+PKCE challenge, signed with the DEVICE key──► signIn
 *      new device / first sign-in ──► "device_code": 6-digit code emailed ──► verifyDeviceCode
 *      default password from the admin ──► "set_password" ──► setNewPassword
 *      ──► "code": one-time SSO code (256-bit, hashed, 60 s, single use)
 *  app ──code + PKCE verifier, signed with the same device key──► exchangeCode ──► access + refresh tokens
 *
 * One device at a time: exchanging a code makes this device THE device and signs every other one out.
 */
export type SignInStep =
  | { next: "device_code"; ticket: string; sentTo: string }
  | { next: "set_password"; ticket: string }
  | { next: "code"; code: string; expiresIn: number };

const minutes = (n: number) => new Date(Date.now() + n * 60_000);

const pendingTicket = async (ticket: string, jkt: string): Promise<ISignInTicket> => {
  const row = await signInTicketRepository.findPending(hashToken(ticket));
  if (!row) throw badRequest("This sign-in has expired. Please sign in again.", { code: "SIGN_IN_EXPIRED" });
  if (row.jkt !== jkt) throw unauthorized("This sign-in started on another device.", { code: "DEVICE_MISMATCH" });
  return row;
};

/** Moves a sign-in to its next step: the new password if still needed, else the SSO code. */
const nextStep = async (row: Pick<ISignInTicket, "_id">, mustChangePassword: boolean, ticket: string): Promise<SignInStep> => {
  if (mustChangePassword) {
    await signInTicketRepository.advance(row._id, { stage: "set_password", expiresAt: minutes(AUTH_RULES.pendingTicketMinutes) });
    return { next: "set_password", ticket };
  }
  const code = randomToken(32);
  await signInTicketRepository.advance(row._id, {
    stage: "code",
    codeHash: hashToken(code),
    expiresAt: new Date(Date.now() + AUTH_RULES.ssoCodeSeconds * 1000),
  });
  return { next: "code", code, expiresIn: AUTH_RULES.ssoCodeSeconds };
};

export const makeSsoService = () => {
  const signIn = async (
    input: { email: string; password: string; codeChallenge: string; deviceName?: string },
    jkt: string
  ): Promise<SignInStep> => {
    const user = await checkPassword(input.email, input.password);
    if (!(APP_ROLES as readonly string[]).includes(user.role)) {
      // Admins sign in on the admin website, never in the app
      throw forbidden("Admins sign in on the EduPercept admin website.", { code: "USE_ADMIN_WEBSITE" });
    }
    await recordGoodPassword(user, input.password);

    const device = await deviceRepository.findForUser(user._id);
    const trustedDevice = Boolean(device && device.jkt === jkt && user.emailVerifiedAt);
    const skipDeviceOtp = config.env === "development";
    const ticket = randomToken(32);
    const row = await signInTicketRepository.create({
      userId: user._id,
      jkt,
      codeChallenge: input.codeChallenge,
      deviceName: input.deviceName ?? null,
      stage: "device_code",
      ticketHash: hashToken(ticket),
      expiresAt: minutes(AUTH_RULES.pendingTicketMinutes),
    });

    if (!trustedDevice && !skipDeviceOtp) {
      await sendCode(user, "login");
      return { next: "device_code", ticket, sentTo: maskEmail(user.email) };
    }
    if (skipDeviceOtp && !user.emailVerifiedAt) {
      await userRepository.markEmailVerified(user._id);
    }
    return nextStep(row, Boolean(user.mustChangePassword), ticket);
  };

  const verifyDeviceCode = async (ticket: string, code: string, jkt: string): Promise<SignInStep> => {
    const row = await pendingTicket(ticket, jkt);
    if (row.stage !== "device_code") throw badRequest("This step is already done.", { code: "WRONG_STEP" });
    const user = await userRepository.findById(row.userId);
    if (!user) throw badRequest("This sign-in has expired. Please sign in again.", { code: "SIGN_IN_EXPIRED" });
    const check = await otpService.verify(user.email, "login", code);
    if (check !== "ok") {
      const after = await signInTicketRepository.countAttempt(row._id);
      if (check === "too_many_attempts" || (after?.attempts ?? 0) >= AUTH_RULES.ticketMaxAttempts) {
        await signInTicketRepository.remove(row._id);
        throw tooManyRequests("Too many wrong codes. Please sign in again.", { code: "CODE_TOO_MANY_ATTEMPTS" });
      }
      throw otpProblem(check);
    }
    await userRepository.markEmailVerified(user._id);
    return nextStep(row, Boolean(user.mustChangePassword), ticket);
  };

  const resendDeviceCode = async (ticket: string, jkt: string): Promise<{ sentTo: string }> => {
    const row = await pendingTicket(ticket, jkt);
    if (row.stage !== "device_code") throw badRequest("This step is already done.", { code: "WRONG_STEP" });
    const user = await userRepository.findById(row.userId);
    if (!user) throw badRequest("This sign-in has expired. Please sign in again.", { code: "SIGN_IN_EXPIRED" });
    await sendCode(user, "login");
    return { sentTo: maskEmail(user.email) };
  };

  /** First sign-in with the admin's default password: the person sets their own before any token exists. */
  const setNewPassword = async (ticket: string, newPassword: string, jkt: string): Promise<SignInStep> => {
    const row = await pendingTicket(ticket, jkt);
    if (row.stage !== "set_password") throw badRequest("This step is not open.", { code: "WRONG_STEP" });
    const user = await userRepository.findByIdWithPassword(row.userId);
    if (!user) throw badRequest("This sign-in has expired. Please sign in again.", { code: "SIGN_IN_EXPIRED" });
    if (await verifyPassword(newPassword, user.passwordHash)) {
      throw badRequest("Choose a new password, not the one you were given.", { code: "SAME_PASSWORD" });
    }
    await userRepository.setPassword(user._id, await hashPassword(newPassword));
    logEvent(user._id, "auth.password_set");
    return nextStep(row, false, ticket);
  };

  /** The app swaps the one-time code for tokens. A code used twice also ends the sign-in it already made. */
  const exchangeCode = async (
    code: string,
    codeVerifier: string,
    jkt: string,
    meta: ClientMeta
  ): Promise<TokenPairDto & { user: UserDto }> => {
    const codeHash = hashToken(code);
    const row = await signInTicketRepository.claimCode(codeHash);
    if (!row) {
      const old = await signInTicketRepository.findByCodeHash(codeHash);
      if (old?.usedAt && old.sessionFamilyId) await sessionRepository.revokeFamily(old.sessionFamilyId, "token_reuse");
      throw unauthorized("This sign-in code has expired or was already used. Please sign in again.", { code: "CODE_USED_OR_EXPIRED" });
    }
    if (row.jkt !== jkt || !pkceMatches(codeVerifier, row.codeChallenge)) {
      throw unauthorized("This sign-in code belongs to another device.", { code: "DEVICE_MISMATCH" });
    }
    const user = await userRepository.findById(row.userId);
    if (!user || !(APP_ROLES as readonly string[]).includes(user.role)) {
      throw unauthorized("Please sign in again.", { code: "SIGN_IN_EXPIRED" });
    }
    if (user.status === "suspended") throw forbidden("Your account is suspended. Please contact EduPercept.", { code: "ACCOUNT_SUSPENDED" });
    if (user.mustChangePassword) throw badRequest("Set your own password first.", { code: "PASSWORD_CHANGE_REQUIRED" });

    // One device at a time: this device becomes THE device; every earlier app sign-in ends now
    const previous = await deviceRepository.findForUser(user._id as Types.ObjectId);
    await deviceRepository.setDevice(user._id as Types.ObjectId, {
      jkt,
      label: row.deviceName ?? null,
      userAgent: meta.userAgent ?? null,
      ipAddress: meta.ipAddress ?? null,
    });
    await sessionRepository.revokeAllForUser(user._id, "new_device", { portal: "app" });

    const tokens = await tokenService.issue({ userId: String(user._id), role: user.role as AppRole, portal: "app", jkt, meta });
    await signInTicketRepository.linkSession(row._id, tokens.familyId);
    if (previous?.jkt !== jkt) logEvent(user._id, "auth.new_device", { meta: { label: row.deviceName ?? undefined } });
    logEvent(user._id, "auth.login");
    const { familyId: _f, sessionId: _s, ...pair } = tokens;
    return { ...pair, user: toUserDto(user) };
  };

  return Object.freeze({ signIn, verifyDeviceCode, resendDeviceCode, setNewPassword, exchangeCode });
};

export type SsoService = ReturnType<typeof makeSsoService>;
export const ssoService = makeSsoService();
