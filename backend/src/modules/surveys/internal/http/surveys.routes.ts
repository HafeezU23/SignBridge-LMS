import { Router, type Request, type Response } from "express";
import { asyncHandler, docRoute, requirePermission, requireRole, validateBody, validateParams, validateQuery } from "../../../../shared/index.js";
import type { SurveysService } from "../services/surveys.service.js";
import { idParamsSchema, responsesQuerySchema, surveyInputSchema, surveyListQuerySchema, surveySubmitSchema } from "../validator/surveys.validator.js";

const ok = (res: Response, data: unknown, message = "Done.") => res.status(200).json({ status: "success", message, data });
const id = (req: Request) => String(req.params.id);
const me = (req: Request) => req.auth!.userId;

/** /api/surveys — teacher pending/submit + admin builder/results/CSV. */
export const makeSurveysRoutes = (surveys: SurveysService): Router => {
  const router = Router();
  const params = validateParams(idParamsSchema);

  const teacher = Router();
  teacher.use(requireRole("teacher"));
  teacher.get("/pending", asyncHandler(async (req, res) => ok(res, await surveys.pendingForTeacher(me(req)))));
  teacher.post("/:id/submit", params, validateBody(surveySubmitSchema), asyncHandler(async (req, res) => ok(res, await surveys.submit(me(req), id(req), req.body.answers), "Thank you for your feedback.")));
  router.use("/teacher", teacher);

  const admin = Router();
  admin.use(requirePermission("surveys"));
  admin.get("/", validateQuery(surveyListQuerySchema), asyncHandler(async (req, res) => ok(res, await surveys.list(req.query as unknown as { status: string; q: string; page: number }))));
  admin.post("/", validateBody(surveyInputSchema), asyncHandler(async (req, res) => ok(res, await surveys.create(me(req), req.body), "Survey created.")));
  admin.get("/:id", params, asyncHandler(async (req, res) => ok(res, await surveys.getOne(id(req)))));
  admin.patch("/:id", params, validateBody(surveyInputSchema), asyncHandler(async (req, res) => ok(res, await surveys.update(me(req), id(req), req.body), "Survey saved.")));
  admin.post("/:id/publish", params, asyncHandler(async (req, res) => ok(res, await surveys.publish(me(req), id(req)), "Survey published.")));
  admin.post("/:id/close", params, asyncHandler(async (req, res) => ok(res, await surveys.close(me(req), id(req)), "Survey closed.")));
  admin.delete("/:id", params, asyncHandler(async (req, res) => ok(res, await surveys.remove(me(req), id(req)), "Survey deleted.")));
  admin.get("/:id/results", params, asyncHandler(async (req, res) => ok(res, await surveys.results(id(req)))));
  admin.get("/:id/responses", params, validateQuery(responsesQuerySchema), asyncHandler(async (req, res) => ok(res, await surveys.responses(id(req), req.query as unknown as { q: string; page: number }))));
  admin.get("/:id/export", params, asyncHandler(async (req, res) => {
    const file = await surveys.exportCsv(id(req));
    res.set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${file.filename}"` }).send(file.csv);
  }));
  router.use("/admin", admin);

  docRoute("get", "/api/surveys/teacher/pending", "Surveys (teacher)", "Unanswered published teacher surveys", ["teacher"]);
  docRoute("post", "/api/surveys/teacher/{id}/submit", "Surveys (teacher)", "Submit answers once", ["teacher"], { body: surveySubmitSchema });
  const a = (m: "get" | "post" | "patch" | "delete", p: string, s: string, opts = {}) => docRoute(m, `/api/surveys/admin${p}`, "Surveys (admin)", s, ["admin"], opts);
  a("get", "", "List surveys, 10 a page", { query: surveyListQuerySchema });
  a("post", "", "Create a draft survey", { body: surveyInputSchema });
  a("get", "/{id}", "Get survey details");
  a("patch", "/{id}", "Edit survey (questions locked after publish)", { body: surveyInputSchema });
  a("post", "/{id}/publish", "Publish survey to teachers");
  a("post", "/{id}/close", "Close survey");
  a("delete", "/{id}", "Delete survey and its responses");
  a("get", "/{id}/results", "Aggregated results per question");
  a("get", "/{id}/responses", "Paged individual responses", { query: responsesQuerySchema });
  a("get", "/{id}/export", "Export responses as CSV");
  return router;
};
