import { Router } from "express";
import { makeAppAuthRoutes } from "./appAuth.routes.js";
import { makeAdminAuthRoutes } from "./adminAuth.routes.js";
import { makeAdminManageRoutes } from "./adminManage.routes.js";

/** Mounted at /api/identity */
export const makeIdentityRoutes = (): Router => {
  const router = Router();
  router.use("/auth", makeAppAuthRoutes());
  router.use("/admin/auth", makeAdminAuthRoutes());
  router.use("/admin", makeAdminManageRoutes());
  return router;
};
