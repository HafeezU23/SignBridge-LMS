import type { Types } from "mongoose";
import { badRequest, forbidden, serviceUnavailable, tooManyRequests } from "../../../../shared/errors/index.js";
import { logger } from "../../../../shared/logger/index.js";
import { AUTH_RULES, type UserRole } from "../constants/identity.js";
import type { IUser } from "../models/user.model.js";
import { userRepository } from "../repository/userRepository.js";
import { sessionRepository } from "../repository/sessionRepository.js";
import { hashPassword, needsRehash, verifyPassword, dummyPasswordCheck } from "../utils/password.js";
import { otpService, type OtpCheck } from "./otp.service.js";
import { getIdentityMailer, logEvent } from "./ports.js";

export const otpProblem = (check: Exclude<OtpCheck, "ok">) =>
  check === "too_many_attempts"
    ? tooManyRequests("Too many wrong codes. Ask for a new code.", { code: "CODE_TOO_MANY_ATTEMPTS" })
    : check === "expired"
      ? badRequest("This code has expired. Ask for a new code.", { code: "CODE_EXPIRED" })
      : badRequest("That code is not right. Check the email and try again.", { code: "CODE_INVALID" });

/** Sends a 6-digit code. If the email cannot be sent, the person is told (they need it to continue). */
export const sendCode = async (user: Pick<IUser, "_id" | "name" | "email">, purpose: "login" | "reset"): Promise<void> => {
  const code = await otpService.create(user.email, purpose, user._id as Types.ObjectId);
  try {
    await getIdentityMailer().sendTemplate({ type: "otp", to: user.email, vars: { name: user.name, code, minutes: AUTH_RULES.otpMinutes } });
  } catch (err) {
    logger.error({ err }, "could not send code email");
    throw serviceUnavailable("We could not send the email. Please try again in a few minutes.", { code: "EMAIL_NOT_SENT" });
  }
};

/**
 * Checks the password with HunarHubApp's lockout: 5 wrong in a row locks the account for 15 min,
 * doubling each time (up to 24 h). Unknown emails cost the same time (no account discovery).
 * Returns the user (with hash) when the password is right.
 */
export const checkPassword = async (email: string, password: string) => {
  const user = await userRepository.findByEmailWithPassword(email);
  const wrong = () => badRequest("Email or password is not right.", { code: "WRONG_CREDENTIALS" });
  if (!user) {
    await dummyPasswordCheck(password);
    throw wrong();
  }
  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    const retryAfterSec = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 1000);
    throw tooManyRequests(`Too many wrong passwords. Try again in ${Math.ceil(retryAfterSec / 60)} minutes or reset your password.`, {
      code: "ACCOUNT_LOCKED",
      retryAfterSec,
    });
  }
  if (!(await verifyPassword(password, user.passwordHash))) {
    const failed = (user.failedLogins ?? 0) + 1;
    if (failed >= AUTH_RULES.maxFailedLogins) {
      const minutes = Math.min(AUTH_RULES.maxLockMinutes, AUTH_RULES.lockMinutes * 2 ** (user.lockCount ?? 0));
      await userRepository.recordFailedLogin(user._id, {
        failedLogins: 0,
        lockCount: (user.lockCount ?? 0) + 1,
        lockedUntil: new Date(Date.now() + minutes * 60_000),
      });
      logEvent(user._id, "auth.locked", { meta: { minutes } });
      throw tooManyRequests(`Too many wrong passwords. Try again in ${minutes} minutes or reset your password.`, {
        code: "ACCOUNT_LOCKED",
        retryAfterSec: minutes * 60,
      });
    }
    await userRepository.recordFailedLogin(user._id, { failedLogins: failed });
    logEvent(user._id, "auth.login_failed");
    throw wrong();
  }
  if (user.status === "suspended") {
    throw forbidden("Your account is suspended. Please contact EduPercept.", { code: "ACCOUNT_SUSPENDED" });
  }
  return user;
};

/** After a good password check: reset counters, upgrade an old hash. */
export const recordGoodPassword = async (user: { _id: Types.ObjectId; passwordHash: string }, password: string) => {
  const extra = needsRehash(user.passwordHash) ? { passwordHash: await hashPassword(password) } : {};
  await userRepository.recordGoodLogin(user._id, extra);
};

/** Forgot password: always the same answer, so it never tells whether an email has an account. */
export const requestPasswordReset = async (email: string, roles: readonly UserRole[]): Promise<void> => {
  const user = await userRepository.findByEmail(email);
  if (!user || !roles.includes(user.role) || user.status === "suspended") return;
  await sendCode(user, "reset");
  logEvent(user._id, "auth.code_sent.reset");
};

export const resetPassword = async (email: string, code: string, newPassword: string, roles: readonly UserRole[]): Promise<void> => {
  const user = await userRepository.findByEmail(email);
  const check = await otpService.verify(email, "reset", code);
  if (check !== "ok") throw otpProblem(check);
  if (!user || !roles.includes(user.role)) throw otpProblem("invalid");
  if (user.status === "suspended") throw forbidden("Your account is suspended. Please contact EduPercept.", { code: "ACCOUNT_SUSPENDED" });
  await userRepository.setPassword(user._id, await hashPassword(newPassword));
  await userRepository.markEmailVerified(user._id);
  // Everywhere signed out: whoever knew the old password is out
  await sessionRepository.revokeAllForUser(user._id, "password_reset");
  logEvent(user._id, "auth.password_reset");
  void getIdentityMailer().trySendTemplate({ type: "password_changed", to: user.email, vars: { name: user.name } });
};

export const changePassword = async (userId: string, sessionId: string, currentPassword: string, newPassword: string): Promise<void> => {
  const user = await userRepository.findByIdWithPassword(userId);
  if (!user) throw badRequest("Account not found.", { code: "NOT_FOUND" });
  if (!(await verifyPassword(currentPassword, user.passwordHash))) {
    throw badRequest("Your current password is not right.", { code: "WRONG_PASSWORD" });
  }
  await userRepository.setPassword(user._id, await hashPassword(newPassword));
  const familyId = await sessionRepository.familyIdOf(sessionId);
  await sessionRepository.revokeAllForUser(user._id, "password_changed", familyId ? { exceptFamilyId: familyId } : {});
  logEvent(user._id, "account.password_changed");
  void getIdentityMailer().trySendTemplate({ type: "password_changed", to: user.email, vars: { name: user.name } });
};
