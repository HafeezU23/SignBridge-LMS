import type { Types } from "mongoose";
import { hashToken, randomDigits, safeEqual } from "../../../../shared/utils/index.js";
import { AUTH_RULES, type OtpPurpose } from "../constants/identity.js";
import { otpRepository, type OtpRepository } from "../repository/otpRepository.js";

export type OtpCheck = "ok" | "invalid" | "expired" | "too_many_attempts";

/** Six-digit email codes. Only a hash is stored; 10 minutes; 5 wrong tries destroy it; single use. */
export const makeOtpService = (repo: OtpRepository = otpRepository) => {
  const digest = (purpose: OtpPurpose, email: string, code: string) => hashToken(`${purpose}:${email}:${code}`);

  const create = async (email: string, purpose: OtpPurpose, userId?: Types.ObjectId): Promise<string> => {
    const code = randomDigits(6);
    const normalised = email.toLowerCase();
    await repo.replace({
      email: normalised,
      purpose,
      userId,
      codeHash: digest(purpose, normalised, code),
      expiresAt: new Date(Date.now() + AUTH_RULES.otpMinutes * 60_000),
    });
    return code;
  };

  const verify = async (email: string, purpose: OtpPurpose, code: string): Promise<OtpCheck> => {
    const normalised = email.toLowerCase();
    const otp = await repo.find(normalised, purpose);
    if (!otp) return "invalid";
    if (otp.expiresAt.getTime() < Date.now()) return "expired";
    if (safeEqual(digest(purpose, normalised, code.trim()), otp.codeHash)) {
      await repo.remove(otp._id);
      return "ok";
    }
    const after = await repo.countAttempt(otp._id);
    if ((after?.attempts ?? AUTH_RULES.otpMaxAttempts) >= AUTH_RULES.otpMaxAttempts) {
      await repo.remove(otp._id);
      return "too_many_attempts";
    }
    return "invalid";
  };

  return Object.freeze({ create, verify });
};

export type OtpService = ReturnType<typeof makeOtpService>;
export const otpService = makeOtpService();
