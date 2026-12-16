import express, { Router, type Request, type Response } from "express";
import { asyncHandler, docRoute, requirePermission, requireRole, validateBody, validateParams, validateQuery } from "../../../../shared/index.js";
import type { SignsService } from "../services/signs.service.js";
import {
  exportQuerySchema,
  idParamsSchema,
  recordingsQuerySchema,
  signContributionInputSchema,
  signReviewSchema,
} from "../validator/signs.validator.js";

const ok = (res: Response, data: unknown, message = "Done.") => res.status(200).json({ status: "success", message, data });
const created = (res: Response, data: unknown, message = "Saved.") => res.status(201).json({ status: "success", message, data });
const id = (req: Request) => String(req.params.id);
const me = (req: Request) => req.auth!.userId;

/**
 * /api/signs
 *   /student/lessons/:id                 lesson sign timeline + tracks
 *   /teacher/lessons/:id                 teacher preview sign timeline + tracks
 *   /teacher/lessons/:id/complete-editing rebuild timeline & mark gestures checked
 *   /teacher/recordings/*                record, list, withdraw custom avatar signs
 *   /teacher/needed                      top words missing from teacher's lessons
 *   /admin/packs/*                       upload, activate, deactivate, delete sign packs (`sign_library`)
 *   /admin/recordings/*                  review teacher avatar signs & export .signpack.gz (`sign_review`)
 */
export const makeSignsRoutes = (signs: SignsService): Router => {
  const router = Router();
  const params = validateParams(idParamsSchema);

  const student = Router();
  student.use(requireRole("student"));
  student.get("/lessons/:id", params, asyncHandler(async (req, res) => ok(res, await signs.lessonSigns({ id: me(req), role: "student" }, id(req)))));
  router.use("/student", student);

  const teacher = Router();
  teacher.use(requireRole("teacher"));
  teacher.get("/lessons/:id", params, asyncHandler(async (req, res) => ok(res, await signs.lessonSigns({ id: me(req), role: "teacher" }, id(req)))));
  teacher.post(
    "/lessons/:id/complete-editing",
    params,
    asyncHandler(async (req, res) => ok(res, await signs.completeGestureEditing(me(req), id(req)), "Gesture editing completed."))
  );
  teacher.get("/recordings", asyncHandler(async (req, res) => ok(res, await signs.myContributions(me(req)))));
  teacher.post(
    "/recordings",
    validateBody(signContributionInputSchema),
    asyncHandler(async (req, res) => created(res, await signs.createContribution(me(req), req.body), "Avatar sign saved."))
  );
  teacher.delete(
    "/recordings/:id",
    params,
    asyncHandler(async (req, res) => ok(res, await signs.withdrawContribution(me(req), id(req)), "Recording withdrawn."))
  );
  teacher.get("/needed", asyncHandler(async (req, res) => ok(res, await signs.neededWords(me(req)))));
  router.use("/teacher", teacher);

  const adminPacks = Router();
  adminPacks.use(requirePermission("sign_library"));
  adminPacks.get("/packs", asyncHandler(async (_req, res) => ok(res, await signs.listPacks())));
  adminPacks.post(
    "/packs",
    express.raw({ type: ["application/gzip", "application/x-gzip", "application/octet-stream"], limit: "60mb" }),
    asyncHandler(async (req, res) => ok(res, await signs.uploadPack(me(req), Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0)), "Sign pack uploaded. Checking signs in the background."))
  );
  adminPacks.post("/packs/use-none", asyncHandler(async (req, res) => ok(res, await signs.activatePack(me(req), null), "Sign pack switched off. Lesson timelines are rebuilding.")));
  adminPacks.post("/packs/:id/activate", params, asyncHandler(async (req, res) => ok(res, await signs.activatePack(me(req), id(req)), "Sign pack switched on. Lesson timelines are rebuilding.")));
  adminPacks.delete("/packs/:id", params, asyncHandler(async (req, res) => ok(res, await signs.deletePack(me(req), id(req)), "Sign pack deleted.")));
  router.use("/admin", adminPacks);

  const adminReview = Router();
  adminReview.use(requirePermission("sign_review"));
  adminReview.get(
    "/recordings",
    validateQuery(recordingsQuerySchema),
    asyncHandler(async (req, res) => ok(res, await signs.listContributions(req.query as never)))
  );
  adminReview.get(
    "/recordings/export",
    validateQuery(exportQuerySchema),
    asyncHandler(async (req, res) => {
      const exported = await signs.exportContributions(req.query as never);
      res
        .status(200)
        .setHeader("Content-Type", "application/gzip")
        .setHeader("Content-Disposition", `attachment; filename="${exported.filename}"`)
        .send(exported.bytes);
    })
  );
  adminReview.get("/recordings/:id", params, asyncHandler(async (req, res) => ok(res, await signs.getContribution(id(req)))));
  adminReview.post(
    "/recordings/:id/review",
    params,
    validateBody(signReviewSchema),
    asyncHandler(async (req, res) => ok(res, await signs.reviewContribution(me(req), id(req), req.body), "Review saved."))
  );
  router.use("/admin", adminReview);

  docRoute("get", "/api/signs/student/lessons/{id}", "Signs (student)", "Lesson sign timeline and motion tracks", ["student"]);
  docRoute("get", "/api/signs/teacher/lessons/{id}", "Signs (teacher)", "Lesson sign timeline and motion tracks", ["teacher"]);
  docRoute("post", "/api/signs/teacher/lessons/{id}/complete-editing", "Signs (teacher)", "Complete gesture editing and apply teacher signs to the lesson", ["teacher"]);
  docRoute("get", "/api/signs/teacher/recordings", "Signs (teacher)", "List teacher's recorded avatar signs", ["teacher"]);
  docRoute("post", "/api/signs/teacher/recordings", "Signs (teacher)", "Save a privacy-preserving avatar sign recording", ["teacher"], { body: signContributionInputSchema });
  docRoute("delete", "/api/signs/teacher/recordings/{id}", "Signs (teacher)", "Withdraw a pending sign recording", ["teacher"]);
  docRoute("get", "/api/signs/teacher/needed", "Signs (teacher)", "Words missing signs across the teacher's lessons", ["teacher"]);
  docRoute("get", "/api/signs/admin/packs", "Signs (admin)", "List uploaded sign packs", ["admin"]);
  docRoute("post", "/api/signs/admin/packs", "Signs (admin)", "Upload a .signpack.gz file", ["admin"], { consumes: "application/gzip" });
  docRoute("post", "/api/signs/admin/packs/use-none", "Signs (admin)", "Switch off the active sign pack", ["admin"]);
  docRoute("post", "/api/signs/admin/packs/{id}/activate", "Signs (admin)", "Switch on a ready sign pack", ["admin"]);
  docRoute("delete", "/api/signs/admin/packs/{id}", "Signs (admin)", "Delete an inactive sign pack", ["admin"]);
  docRoute("get", "/api/signs/admin/recordings", "Signs (admin)", "List teacher sign recordings for review", ["admin"], { query: recordingsQuerySchema });
  docRoute("get", "/api/signs/admin/recordings/export", "Signs (admin)", "Export recordings as a .signpack.gz training pack", ["admin"], {
    query: exportQuerySchema,
    produces: "application/gzip",
  });
  docRoute("get", "/api/signs/admin/recordings/{id}", "Signs (admin)", "Inspect a teacher avatar recording alongside any existing library sign", ["admin"]);
  docRoute("post", "/api/signs/admin/recordings/{id}/review", "Signs (admin)", "Approve or reject a teacher avatar sign recording", ["admin"], { body: signReviewSchema });
  return router;
};
