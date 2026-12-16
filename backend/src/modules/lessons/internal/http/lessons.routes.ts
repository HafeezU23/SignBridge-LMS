import { Router, type Request, type Response } from "express";
import { asyncHandler, docRoute, requireRole, validateBody, validateParams, validateQuery } from "../../../../shared/index.js";
import type { LessonsService } from "../services/lessons.service.js";
import type { PlaybackService } from "../services/playback.service.js";
import type { Viewer } from "../services/ports.js";
import {
  captionsUpdateSchema,
  idParamsSchema,
  keyQuerySchema,
  lessonBatchSchema,
  lessonOrderSchema,
  lessonSourceSchema,
  lessonUpdateSchema,
  progressSchema,
} from "../validator/lessons.validator.js";

const ok = (res: Response, data: unknown, message = "Done.") => res.status(200).json({ status: "success", message, data });
const id = (req: Request) => String(req.params.id);
const me = (req: Request) => req.auth!.userId;
const noStore = (res: Response) => res.set({ "Cache-Control": "no-store, private", Pragma: "no-cache" });

/**
 * /api/lessons
 *   /teacher/*  lessons of own courses: upload videos, publish, order, delete/restore, preview
 *   /student/*  lesson page, progress, watching (enrolled students only)
 * Both roles: lessons/:id/play-session, playlist.m3u8 (text) and key (16 bytes), fetched by the
 * desktop main process only (the portal guard refuses them from the page).
 */
export const makeLessonsRoutes = (lessons: LessonsService, playback: PlaybackService): Router => {
  const router = Router();
  const params = validateParams(idParamsSchema);

  const watching = (role: Viewer["role"]) => {
    const r = Router();
    const viewer = (req: Request): Viewer => ({ id: me(req), role });
    r.get("/lessons/:id/play-session", params, asyncHandler(async (req, res) => ok(noStore(res), await playback.playSession(viewer(req), id(req)))));
    r.get("/lessons/:id/captions", params, asyncHandler(async (req, res) => ok(res, await playback.captions(viewer(req), id(req)))));
    r.get("/lessons/:id/playlist.m3u8", params, asyncHandler(async (req, res) => {
      const text = await playback.playlist(viewer(req), id(req));
      noStore(res).type("application/vnd.apple.mpegurl").send(text);
    }));
    r.get("/lessons/:id/key", params, validateQuery(keyQuerySchema), asyncHandler(async (req, res) => {
      const key = await playback.key(viewer(req), id(req), Number((req.query as unknown as { v: number }).v));
      noStore(res).type("application/octet-stream").send(key);
    }));
    return r;
  };

  // ---------------- teacher ----------------
  const teacher = Router();
  teacher.use(requireRole("teacher"));
  teacher.get("/courses/:id/lessons", params, asyncHandler(async (req, res) => ok(res, await lessons.courseLessons(me(req), id(req)))));
  teacher.post("/courses/:id/lessons/uploads", params, validateBody(lessonBatchSchema), asyncHandler(async (req, res) => {
    const made = await lessons.createBatch(me(req), id(req), req.body);
    ok(res, made, made.lessons.length === 1 ? "Lesson added. Its video is uploading." : `${made.lessons.length} lessons added. Their videos are uploading.`);
  }));
  teacher.post("/courses/:id/lessons/order", params, validateBody(lessonOrderSchema), asyncHandler(async (req, res) => ok(res, await lessons.reorder(me(req), id(req), req.body.ids), "Order saved.")));
  teacher.get("/lessons/:id/upload", params, asyncHandler(async (req, res) => ok(noStore(res), await lessons.uploadParts(me(req), id(req)))));
  teacher.post("/lessons/:id/upload/complete", params, asyncHandler(async (req, res) => ok(res, await lessons.completeUpload(me(req), id(req)), "Video uploaded. It is being prepared.")));
  teacher.post("/lessons/:id/upload/cancel", params, asyncHandler(async (req, res) => {
    const { removed } = await lessons.cancelUpload(me(req), id(req));
    ok(res, { removed }, removed ? "Upload stopped. The lesson was removed." : "Upload stopped. The lesson keeps its video.");
  }));
  teacher.post("/lessons/:id/source", params, validateBody(lessonSourceSchema), asyncHandler(async (req, res) => ok(res, await lessons.startReplace(me(req), id(req), req.body), "The new video is uploading. The old one plays until it is ready.")));
  teacher.get("/lessons/:id", params, asyncHandler(async (req, res) => ok(res, await lessons.teacherLessonDetail(me(req), id(req)))));
  teacher.patch("/lessons/:id", params, validateBody(lessonUpdateSchema), asyncHandler(async (req, res) => ok(res, await lessons.update(me(req), id(req), req.body), "Saved.")));
  teacher.patch("/lessons/:id/captions", params, validateBody(captionsUpdateSchema), asyncHandler(async (req, res) => ok(res, await lessons.saveCaptions(me(req), id(req), req.body), "Captions saved.")));
  teacher.post("/lessons/:id/captions/approve", params, asyncHandler(async (req, res) => ok(res, await lessons.approveCaptions(me(req), id(req)), "Captions marked as checked.")));
  teacher.post("/lessons/:id/retry", params, asyncHandler(async (req, res) => ok(res, await lessons.retry(me(req), id(req)), "Trying again.")));
  teacher.delete("/lessons/:id", params, asyncHandler(async (req, res) => {
    const result = await lessons.remove(me(req), id(req));
    ok(res, result, result.restorable ? "Lesson deleted. You can bring it back for a few days." : "Lesson removed.");
  }));
  teacher.post("/lessons/:id/restore", params, asyncHandler(async (req, res) => ok(res, await lessons.restore(me(req), id(req)), "Lesson brought back. It is not published.")));
  teacher.use(watching("teacher"));
  router.use("/teacher", teacher);

  // ---------------- student ----------------
  const student = Router();
  student.use(requireRole("student"));
  student.get("/lessons/:id", params, asyncHandler(async (req, res) => ok(res, await playback.studentLesson(me(req), id(req)))));
  student.post("/lessons/:id/progress", params, validateBody(progressSchema), asyncHandler(async (req, res) => ok(res, await playback.saveProgress(me(req), id(req), req.body), "Saved.")));
  student.use(watching("student"));
  router.use("/student", student);

  registerDocs();
  return router;
};

const registerDocs = () => {
  const t = (m: "get" | "post" | "patch" | "delete", p: string, s: string, opts = {}) => docRoute(m, `/api/lessons/teacher${p}`, "Lessons (teacher)", s, ["teacher"], opts);
  t("get", "/courses/{id}/lessons", "Lessons of my course (with upload and processing state) and deleted ones");
  t("post", "/courses/{id}/lessons/uploads", "1-20 videos → draft lessons; then upload each", { body: lessonBatchSchema });
  t("post", "/courses/{id}/lessons/order", "Save the lesson order", { body: lessonOrderSchema });
  t("get", "/lessons/{id}/upload", "Part links still to send (resumable multipart)");
  t("post", "/lessons/{id}/upload/complete", "All parts sent: join them and start processing");
  t("post", "/lessons/{id}/upload/cancel", "Stop an upload");
  t("post", "/lessons/{id}/source", "Replace the video", { body: lessonSourceSchema });
  t("get", "/lessons/{id}", "Lesson detail with editable captions");
  t("patch", "/lessons/{id}", "Rename, describe, publish or hide", { body: lessonUpdateSchema });
  t("patch", "/lessons/{id}/captions", "Save corrected captions and rebuild signs", { body: captionsUpdateSchema });
  t("post", "/lessons/{id}/captions/approve", "Mark generated captions as checked");
  t("post", "/lessons/{id}/retry", "Try processing a failed lesson again");
  t("delete", "/lessons/{id}", "Delete a lesson (restorable for a few days)");
  t("post", "/lessons/{id}/restore", "Bring a deleted lesson back");
  for (const role of ["teacher", "student"] as const) {
    const tag = role === "teacher" ? "Lessons (teacher)" : "Lessons (student)";
    docRoute("get", `/api/lessons/${role}/lessons/{id}/play-session`, tag, "Start watching: playlist path + watermark text", [role]);
    docRoute("get", `/api/lessons/${role}/lessons/{id}/captions`, tag, "Caption cues and WebVTT", [role]);
    docRoute("get", `/api/lessons/${role}/lessons/{id}/playlist.m3u8`, tag, "HLS playlist with 5-minute part links (desktop main process only)", [role]);
    docRoute("get", `/api/lessons/${role}/lessons/{id}/key`, tag, "16-byte AES key of a version (desktop main process only)", [role], { query: keyQuerySchema });
  }
  docRoute("get", "/api/lessons/student/lessons/{id}", "Lessons (student)", "Lesson page: details, saved place, previous/next", ["student"]);
  docRoute("post", "/api/lessons/student/lessons/{id}/progress", "Lessons (student)", "Save the place, finished, study time", ["student"], { body: progressSchema });
};
