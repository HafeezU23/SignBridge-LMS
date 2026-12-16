import { Router, type Request, type Response } from "express";
import { asyncHandler, docRoute, requirePermission, requireRole, validateBody, validateParams, validateQuery } from "../../../../shared/index.js";
import type { SupportService } from "../services/support.service.js";
import { idParamsSchema, supportContactSchema, supportListQuerySchema, supportReplySchema, supportStatusSchema } from "../validator/support.validator.js";

const ok = (res: Response, data: unknown, message = "Done.") => res.status(200).json({ status: "success", message, data });
const id = (req: Request) => String(req.params.id);
const me = (req: Request) => req.auth!.userId;

/** /api/support — student & teacher Help Center messages + admin replies. */
export const makeSupportRoutes = (support: SupportService): Router => {
  const router = Router();
  const params = validateParams(idParamsSchema);
  const appUser = requireRole("student", "teacher");

  router.post("/contact", appUser, validateBody(supportContactSchema), asyncHandler(async (req, res) => ok(res, await support.createRequest(me(req), req.body), "Message sent.")));
  router.get("/my", appUser, asyncHandler(async (req, res) => ok(res, await support.myRequests(me(req)))));

  const admin = Router();
  admin.use(requirePermission("support_requests"));
  admin.get("/", validateQuery(supportListQuerySchema), asyncHandler(async (req, res) => ok(res, await support.adminList(req.query as unknown as { status: string; q: string; page: number }))));
  admin.get("/:id", params, asyncHandler(async (req, res) => ok(res, await support.adminGet(id(req)))));
  admin.post("/:id/reply", params, validateBody(supportReplySchema), asyncHandler(async (req, res) => ok(res, await support.adminReply(id(req), req.body, me(req)), "Reply sent.")));
  admin.patch("/:id/status", params, validateBody(supportStatusSchema), asyncHandler(async (req, res) => ok(res, await support.adminSetStatus(id(req), req.body.status, me(req)), "Updated.")));
  router.use("/admin", admin);

  docRoute("post", "/api/support/contact", "Support", "Send a Help Center message", ["student", "teacher"], { body: supportContactSchema });
  docRoute("get", "/api/support/my", "Support", "My Help Center messages and replies", ["student", "teacher"]);
  const a = (m: "get" | "post" | "patch", p: string, s: string, opts = {}) => docRoute(m, `/api/support/admin${p}`, "Support (admin)", s, ["admin"], opts);
  a("get", "", "List Help Center messages, 10 a page", { query: supportListQuerySchema });
  a("get", "/{id}", "Read one Help Center message");
  a("post", "/{id}/reply", "Reply to a message (emailed + bell notice)", { body: supportReplySchema });
  a("patch", "/{id}/status", "Open or close a message", { body: supportStatusSchema });
  return router;
};
