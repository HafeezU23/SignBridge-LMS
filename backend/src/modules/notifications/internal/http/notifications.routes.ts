import { Router, type Request, type Response } from "express";
import { asyncHandler, docRoute, requireRole, validateBody } from "../../../../shared/index.js";
import type { NotificationsService } from "../services/notifications.service.js";
import { markReadSchema } from "../validator/notifications.validator.js";

const ok = (res: Response, data: unknown, message = "Done.") => res.status(200).json({ status: "success", message, data });
const me = (req: Request) => req.auth!.userId;

/** /api/notifications — student & teacher bell notices. */
export const makeNotificationsRoutes = (notifications: NotificationsService): Router => {
  const router = Router();
  const appUser = requireRole("student", "teacher");

  router.get("/me", appUser, asyncHandler(async (req, res) => ok(res, await notifications.listForUser(me(req)))));
  router.post("/me/read", appUser, validateBody(markReadSchema), asyncHandler(async (req, res) => ok(res, await notifications.markRead(me(req), req.body.ids))));

  docRoute("get", "/api/notifications/me", "Notifications", "Newest 20 notices and unread count", ["student", "teacher"]);
  docRoute("post", "/api/notifications/me/read", "Notifications", "Mark some or all notices as read", ["student", "teacher"], { body: markReadSchema });
  return router;
};
