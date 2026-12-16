import { z } from "zod";
import { openApiManager, type OpenApiPortal } from "../../../../shared/openapi/index.js";
import {
  adminSignInSchema,
  appSignInSchema,
  changePasswordSchema,
  forgotPasswordSchema,
  refreshSchema,
  resetPasswordSchema,
  ticketCodeSchema,
  ticketPasswordSchema,
  ticketSchema,
  tokenExchangeSchema,
} from "../validator/auth.validator.js";

const user = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  role: z.enum(["admin", "teacher", "student"]),
  status: z.enum(["onboarding", "active", "suspended"]),
  disability: z.array(z.string()),
  preferences: z.record(z.string(), z.unknown()),
  adminRole: z.string().nullable(),
  permissions: z.array(z.string()),
  mustChangePassword: z.boolean(),
  emailVerified: z.boolean(),
  lastLoginAt: z.string().nullable(),
  createdAt: z.string(),
});

const tokens = z.object({
  accessToken: z.string(),
  refreshToken: z.string().optional().openapi({ description: "Desktop app only. The admin website gets an HttpOnly cookie." }),
  accessTokenExpiresIn: z.number(),
  refreshTokenExpiresAt: z.string(),
});

const step = z.union([
  z.object({ next: z.literal("device_code"), ticket: z.string(), sentTo: z.string() }),
  z.object({ next: z.literal("set_password"), ticket: z.string() }),
  z.object({ next: z.literal("code"), code: z.string(), expiresIn: z.number() }),
]);

const envelope = (data: z.ZodType) => z.object({ status: z.literal("success"), message: z.string(), data });
const failure = z.object({ status: z.enum(["fail", "error"]), message: z.string(), details: z.object({ code: z.string() }).loose().optional() });

const dpopHeader = z.object({ DPoP: z.string().openapi({ description: "DPoP proof (RFC 9449) signed with the device key" }) });

const route = (
  method: "get" | "post",
  path: string,
  tag: string,
  summary: string,
  portals: OpenApiPortal[],
  opts: { body?: z.ZodType; data?: z.ZodType; secured?: boolean; dpop?: boolean } = {}
) =>
  openApiManager.registerRoute(
    {
      method,
      path,
      tags: [tag],
      summary,
      ...(opts.secured ? {} : { security: [] }),
      request: {
        ...(opts.dpop ? { headers: dpopHeader } : {}),
        ...(opts.body ? { body: { content: { "application/json": { schema: opts.body } } } } : {}),
      },
      responses: {
        200: { description: "OK", content: { "application/json": { schema: envelope(opts.data ?? z.null()) } } },
        400: { description: "Invalid input / wrong code", content: { "application/json": { schema: failure } } },
        401: { description: "Not signed in, bad signature, session ended", content: { "application/json": { schema: failure } } },
        403: { description: "Not allowed (wrong portal, suspended)", content: { "application/json": { schema: failure } } },
        429: { description: "Too many attempts / locked", content: { "application/json": { schema: failure } } },
      },
    },
    portals
  );

export const registerIdentityOpenApi = (): void => {
  const A = "/api/identity/auth";
  const APP = "Auth - desktop app (SSO)";
  route("post", `${A}/sign-in`, APP, "Step 1: email + password + PKCE challenge, signed with the device key", ["app"], { body: appSignInSchema, data: step, dpop: true });
  route("post", `${A}/sign-in/verify-code`, APP, "New device: the 6-digit email code", ["app"], { body: ticketCodeSchema, data: step, dpop: true });
  route("post", `${A}/sign-in/resend-code`, APP, "Send the device code again", ["app"], { body: ticketSchema, data: z.object({ sentTo: z.string() }), dpop: true });
  route("post", `${A}/sign-in/new-password`, APP, "First sign-in: replace the admin's default password", ["app"], { body: ticketPasswordSchema, data: step, dpop: true });
  route("post", `${A}/token`, APP, "Swap the one-time SSO code (+ PKCE verifier) for tokens; signs other devices out", ["app"], {
    body: tokenExchangeSchema,
    data: tokens.extend({ user }),
    dpop: true,
  });
  route("post", `${A}/refresh`, APP, "Rotate the refresh token (same device key)", ["app"], { body: refreshSchema, data: tokens, dpop: true });
  route("post", `${A}/sign-out`, APP, "Sign out this device", ["app"], { secured: true });
  route("get", `${A}/me`, APP, "The signed-in student or teacher", ["app"], { secured: true, data: z.object({ user }) });
  route("post", `${A}/password/forgot`, APP, "Email a reset code (same answer for unknown emails)", ["app"], { body: forgotPasswordSchema });
  route("post", `${A}/password/reset`, APP, "Code + new password; signs out everywhere", ["app"], { body: resetPasswordSchema });
  route("post", `${A}/password/change`, APP, "Change password; signs out other devices", ["app"], { body: changePasswordSchema, secured: true });

  const D = "/api/identity/admin/auth";
  const ADM = "Auth - admin website";
  route("post", `${D}/sign-in`, ADM, "Admin sign-in (refresh token set as HttpOnly cookie)", ["admin"], {
    body: adminSignInSchema,
    data: tokens.extend({ user }),
    dpop: true,
  });
  route("post", `${D}/refresh`, ADM, "Rotate the refresh cookie", ["admin"], { data: tokens, dpop: true });
  route("post", `${D}/sign-out`, ADM, "Sign out", ["admin"], { secured: true });
  route("get", `${D}/me`, ADM, "The signed-in admin", ["admin"], { secured: true, data: z.object({ user }) });
  route("post", `${D}/password/forgot`, ADM, "Email a reset code", ["admin"], { body: forgotPasswordSchema });
  route("post", `${D}/password/reset`, ADM, "Code + new password", ["admin"], { body: resetPasswordSchema });
  route("post", `${D}/password/change`, ADM, "Change password", ["admin"], { body: changePasswordSchema, secured: true });
};
