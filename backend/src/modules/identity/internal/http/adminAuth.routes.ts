import { Router } from "express";
import { adminAuthController as c } from "../controller/adminAuth.controller.js";
import { authRateLimiter, loginRateLimiter, requireRole, validateBody } from "../../../../shared/http/index.js";
import {
  adminSignInSchema,
  changePasswordSchema,
  emptyBodySchema,
  forgotPasswordSchema,
  resetPasswordSchema,
} from "../validator/auth.validator.js";

/** /api/identity/admin/auth: the admin website. */
export const makeAdminAuthRoutes = (): Router => {
  const router = Router();
  const admin = requireRole("admin");

  router.post("/sign-in", loginRateLimiter, validateBody(adminSignInSchema), c.signIn);
  router.post("/refresh", authRateLimiter, validateBody(emptyBodySchema), c.refresh);
  router.post("/sign-out", admin, validateBody(emptyBodySchema), c.signOut);
  router.get("/me", admin, c.me);
  router.post("/password/forgot", authRateLimiter, validateBody(forgotPasswordSchema), c.forgotPassword);
  router.post("/password/reset", authRateLimiter, validateBody(resetPasswordSchema), c.resetPassword);
  router.post("/password/change", authRateLimiter, admin, validateBody(changePasswordSchema), c.changePassword);

  return router;
};
