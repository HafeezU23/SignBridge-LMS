import { Router } from "express";
import { appAuthController as c } from "../controller/appAuth.controller.js";
import { authRateLimiter, loginRateLimiter, requireRole, validateBody } from "../../../../shared/http/index.js";
import {
  appSignInSchema,
  changePasswordSchema,
  emptyBodySchema,
  forgotPasswordSchema,
  refreshSchema,
  resetPasswordSchema,
  ticketCodeSchema,
  ticketPasswordSchema,
  ticketSchema,
  tokenExchangeSchema,
} from "../validator/auth.validator.js";

/** /api/identity/auth: the desktop app (students + teachers). */
export const makeAppAuthRoutes = (): Router => {
  const router = Router();
  const appUser = requireRole("student", "teacher");

  router.post("/sign-in", loginRateLimiter, validateBody(appSignInSchema), c.signIn);
  router.post("/sign-in/verify-code", authRateLimiter, validateBody(ticketCodeSchema), c.verifyCode);
  router.post("/sign-in/resend-code", authRateLimiter, validateBody(ticketSchema), c.resendCode);
  router.post("/sign-in/new-password", authRateLimiter, validateBody(ticketPasswordSchema), c.newPassword);
  router.post("/token", authRateLimiter, validateBody(tokenExchangeSchema), c.token);
  router.post("/refresh", authRateLimiter, validateBody(refreshSchema), c.refresh);
  router.post("/sign-out", appUser, validateBody(emptyBodySchema), c.signOut);
  router.get("/me", appUser, c.me);
  router.post("/password/forgot", authRateLimiter, validateBody(forgotPasswordSchema), c.forgotPassword);
  router.post("/password/reset", authRateLimiter, validateBody(resetPasswordSchema), c.resetPassword);
  router.post("/password/change", authRateLimiter, appUser, validateBody(changePasswordSchema), c.changePassword);

  return router;
};
