import { Router } from "express";
import { asyncHandler, docRoute, requirePermission, validateQuery } from "../../../../shared/index.js";
import type { ActivityService } from "../services/activity.service.js";
import { activityQuerySchema, type ActivityQuery } from "../validator/activity.validator.js";

const ok = (res: import("express").Response, data: unknown, message = "Done.") => res.status(200).json({ status: "success", message, data });

/** Mounted at /api/activity. Admin website only, section `activity_logs`. */
export const makeActivityRoutes = (service: ActivityService): Router => {
  const router = Router();
  const guard = requirePermission("activity_logs");

  router.get(
    "/admin",
    guard,
    validateQuery(activityQuerySchema),
    asyncHandler(async (req, res) => ok(res, await service.list(req.query as unknown as ActivityQuery)))
  );

  router.get(
    "/admin/export",
    guard,
    validateQuery(activityQuerySchema),
    asyncHandler(async (req, res) => {
      const csv = await service.csv(req.query as unknown as ActivityQuery);
      const day = new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="edupercept-activity-${day}.csv"`);
      res.setHeader("Cache-Control", "no-store");
      res.status(200).send(`﻿${csv}`);
    })
  );

  docRoute("get", "/api/activity/admin", "Activity logs", "Activity logs, 10 a page (who, range or from/to in Pakistan days, search)", ["admin"], {
    query: activityQuerySchema,
  });
  docRoute("get", "/api/activity/admin/export", "Activity logs", "The same rows as CSV (up to 10,000)", ["admin"], {
    query: activityQuerySchema,
    produces: "text/csv",
  });
  return router;
};
