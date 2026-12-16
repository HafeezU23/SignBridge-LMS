import { Router } from "express";
import { authRateLimiter, docRoute, requirePermission, requireRole, validateBody, validateParams, validateQuery } from "../../../../shared/index.js";
import { adminManageController as c, requireSuperAdmin } from "../controller/adminManage.controller.js";
import {
  adminCreateSchema,
  adminListQuerySchema,
  adminUpdateSchema,
  credentialsSchema,
  idParamsSchema,
  moderationSchema,
  userCreateSchema,
  userDeleteSchema,
  userListQuerySchema,
} from "../validator/admin.validator.js";

/** /api/identity/admin: students, teachers (section user_management) and admins (super admin only). */
export const makeAdminManageRoutes = (): Router => {
  const router = Router();
  const users = requirePermission("user_management");
  const params = validateParams(idParamsSchema);

  router.get("/users", users, validateQuery(userListQuerySchema), c.listUsers);
  router.post("/users", users, authRateLimiter, validateBody(userCreateSchema), c.createUser);
  router.get("/users/:id", users, params, c.userDetail);
  router.post("/users/:id/moderate", users, params, validateBody(moderationSchema), c.moderateUser);
  router.post("/users/:id/credentials", users, authRateLimiter, params, validateBody(credentialsSchema), c.changeCredentials);
  router.post("/users/:id/delete", users, authRateLimiter, params, validateBody(userDeleteSchema), c.deleteUser);

  router.get("/admins", requireRole("admin"), requireSuperAdmin, validateQuery(adminListQuerySchema), c.listAdmins);
  router.post("/admins", requireRole("admin"), requireSuperAdmin, authRateLimiter, validateBody(adminCreateSchema), c.createAdmin);
  router.post("/admins/:id", requireRole("admin"), requireSuperAdmin, params, validateBody(adminUpdateSchema), c.updateAdmin);

  const tag = "Admin: people";
  docRoute("get", "/api/identity/admin/users", tag, "Students or teachers, 10 a page (role, status, q, page)", ["admin"], { query: userListQuerySchema });
  docRoute("post", "/api/identity/admin/users", tag, "Make a student or teacher account with a default password (changed at first sign-in)", ["admin"], {
    body: userCreateSchema,
  });
  docRoute("get", "/api/identity/admin/users/{id}", tag, "One student or teacher", ["admin"]);
  docRoute("post", "/api/identity/admin/users/{id}/moderate", tag, "Warn, suspend or restore (reason emailed)", ["admin"], { body: moderationSchema });
  docRoute("post", "/api/identity/admin/users/{id}/credentials", tag, "New sign-in email and/or default password", ["admin"], { body: credentialsSchema });
  docRoute("post", "/api/identity/admin/users/{id}/delete", tag, "Delete a student or teacher with their courses / enrolments (typed email confirms)", ["admin"], { body: userDeleteSchema });
  docRoute("get", "/api/identity/admin/admins", tag, "Admins (super admin only)", ["admin"], { query: adminListQuerySchema });
  docRoute("post", "/api/identity/admin/admins", tag, "Add an admin with sections (super admin only)", ["admin"], { body: adminCreateSchema });
  docRoute("post", "/api/identity/admin/admins/{id}", tag, "Change sections, suspend or restore an admin (super admin only)", ["admin"], {
    body: adminUpdateSchema,
  });
  return router;
};
