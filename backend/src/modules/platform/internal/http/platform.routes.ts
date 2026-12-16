import { Router, type Request, type Response } from "express";
import { asyncHandler, docRoute, requirePermission, validateBody, validateParams, validateQuery } from "../../../../shared/index.js";
import type { PlatformService } from "../services/platform.service.js";
import { idParamsSchema, jobsQuerySchema, settingsSchema } from "../validator/platform.validator.js";

const ok = (res: Response, data: unknown, message = "Done.") => res.status(200).json({ status: "success", message, data });
const me = (req: Request) => req.auth!.userId;

/** /api/platform/admin (section platform_settings): settings, processing jobs. */
export const makePlatformRoutes = (platform: PlatformService): Router => {
  const router = Router();
  const admin = Router();
  admin.use(requirePermission("platform_settings"));
  admin.get("/settings", asyncHandler(async (_req, res) => ok(res, await platform.view())));
  admin.patch("/settings", validateBody(settingsSchema), asyncHandler(async (req, res) => ok(res, await platform.save(me(req), req.body), "Settings saved.")));
  admin.get("/jobs", validateQuery(jobsQuerySchema), asyncHandler(async (req, res) => {
    const { status, page } = req.query as unknown as { status: string; page: number };
    ok(res, await platform.jobs(status, page));
  }));
  admin.post("/jobs/:id/retry", validateParams(idParamsSchema), asyncHandler(async (req, res) => ok(res, await platform.retryJob(me(req), String(req.params.id)), "The job will run again.")));
  router.use("/admin", admin);

  const d = (m: "get" | "patch" | "post", p: string, s: string, opts = {}) => docRoute(m, `/api/platform/admin${p}`, "Platform (admin)", s, ["admin"], opts);
  d("get", "/settings", "Settings, set-up checks and job counts");
  d("patch", "/settings", "Change settings", { body: settingsSchema });
  d("get", "/jobs", "Processing jobs, 10 a page", { query: jobsQuerySchema });
  d("post", "/jobs/{id}/retry", "Run a failed job again");
  return router;
};
