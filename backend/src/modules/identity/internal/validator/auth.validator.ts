import { z } from "zod";
import { AUTH_RULES } from "../constants/identity.js";

const email = z.email({ error: "Enter a valid email address." }).max(254).transform((v) => v.trim().toLowerCase());
const currentPassword = z.string().min(1, { error: "Enter your password." }).max(AUTH_RULES.maxPasswordLength);
export const newPassword = z
  .string()
  .min(AUTH_RULES.minPasswordLength, { error: `Use at least ${AUTH_RULES.minPasswordLength} characters.` })
  .max(AUTH_RULES.maxPasswordLength, { error: `Use at most ${AUTH_RULES.maxPasswordLength} characters.` })
  .check((ctx) => {
    if (/^(.)\1*$/.test(ctx.value)) ctx.issues.push({ code: "custom", input: ctx.value, message: "Choose a password that is harder to guess." });
  });
const base64url = (min: number, max: number) => z.string().min(min).max(max).regex(/^[A-Za-z0-9_-]+$/, { error: "Invalid value." });
const ticket = base64url(40, 64);
const sixDigits = z.string().regex(/^\d{6}$/, { error: "Enter the 6-digit code from the email." });

/** Desktop sign-in, step 1 (the native screen). `codeChallenge` = base64url(SHA-256(codeVerifier)). */
export const appSignInSchema = z
  .object({
    email,
    password: currentPassword,
    codeChallenge: base64url(43, 43),
    codeChallengeMethod: z.literal("S256"),
    deviceName: z.string().trim().max(80).optional(),
  })
  .strict();

export const ticketCodeSchema = z.object({ ticket, code: sixDigits }).strict();
export const ticketSchema = z.object({ ticket }).strict();
export const ticketPasswordSchema = z.object({ ticket, newPassword }).strict();

/** The app swaps the one-time SSO code for tokens. */
export const tokenExchangeSchema = z.object({ code: base64url(40, 64), codeVerifier: base64url(43, 128) }).strict();

export const refreshSchema = z.object({ refreshToken: base64url(40, 64) }).strict();

export const forgotPasswordSchema = z.object({ email }).strict();
export const resetPasswordSchema = z.object({ email, code: sixDigits, newPassword }).strict();
export const changePasswordSchema = z
  .object({ currentPassword, newPassword })
  .strict()
  .check((ctx) => {
    if (ctx.value.currentPassword === ctx.value.newPassword) {
      ctx.issues.push({ code: "custom", input: ctx.value, path: ["newPassword"], message: "The new password must be different." });
    }
  });

export const adminSignInSchema = z.object({ email, password: currentPassword }).strict();
export const emptyBodySchema = z.object({}).strict();
