import { Router, type Request, type Response } from "express";
import { asyncHandler, docRoute, requirePermission, requireRole, validateBody, validateParams, validateQuery } from "../../../../shared/index.js";
import type { CoursesService } from "../services/courses.service.js";
import type { MaterialsService } from "../services/materials.service.js";
import {
  courseCreateSchema,
  courseUpdateSchema,
  enrolSchema,
  idParamsSchema,
  materialLinkSchema,
  materialNoteSchema,
  materialReplaceSchema,
  materialUpdateSchema,
  materialUploadSchema,
  pageQuerySchema,
  studentParamsSchema,
} from "../validator/courses.validator.js";

const ok = (res: Response, data: unknown, message = "Done.") => res.status(200).json({ status: "success", message, data });
const id = (req: Request) => String(req.params.id);
const me = (req: Request) => req.auth!.userId;

/**
 * /api/courses
 *   /teacher/*  own courses, students, files (desktop teacher portal)
 *   /student/*  enrolled courses, course page, open files (desktop student portal; teachers enrol students)
 *   /admin/*    every course, read only (section user_management, as in HunarHubApp)
 */
export const makeCoursesRoutes = (courses: CoursesService, materials: MaterialsService): Router => {
  const router = Router();
  const params = validateParams(idParamsSchema);

  // ---------------- teacher ----------------
  const teacher = Router();
  teacher.use(requireRole("teacher"));
  teacher.get("/dashboard", asyncHandler(async (req, res) => ok(res, await courses.teacherDashboard(me(req)))));
  teacher.get("/courses", asyncHandler(async (req, res) => ok(res, await courses.teacherCourses(me(req)))));
  teacher.post("/courses", validateBody(courseCreateSchema), asyncHandler(async (req, res) => ok(res, await courses.create(me(req), req.body), "Course created.")));
  teacher.get("/courses/:id", params, asyncHandler(async (req, res) => ok(res, await courses.teacherCourse(me(req), id(req)))));
  teacher.patch("/courses/:id", params, validateBody(courseUpdateSchema), asyncHandler(async (req, res) => ok(res, await courses.update(me(req), id(req), req.body), "Saved.")));
  teacher.delete("/courses/:id", params, asyncHandler(async (req, res) => ok(res, await courses.remove(me(req), id(req)), "Course deleted.")));
  teacher.get("/courses/:id/students", params, asyncHandler(async (req, res) => ok(res, await courses.courseStudents(me(req), id(req)))));
  teacher.post("/courses/:id/students", params, validateBody(enrolSchema), asyncHandler(async (req, res) => {
    const added = await courses.enrol(me(req), id(req), req.body.email);
    ok(res, added, `${added.name} was added to the course.`);
  }));
  teacher.delete("/courses/:id/students/:studentId", validateParams(studentParamsSchema), asyncHandler(async (req, res) =>
    ok(res, await courses.unenrol(me(req), id(req), String(req.params.studentId)), "Student removed from the course.")));
  teacher.get("/students", asyncHandler(async (req, res) => ok(res, await courses.allStudents(me(req)))));

  teacher.post("/courses/:id/files", params, validateBody(materialUploadSchema), asyncHandler(async (req, res) => ok(res, await materials.startUpload(me(req), id(req), req.body), "Upload started.")));
  teacher.post("/courses/:id/links", params, validateBody(materialLinkSchema), asyncHandler(async (req, res) => ok(res, await materials.addLink(me(req), id(req), req.body), "Link added.")));
  teacher.post("/courses/:id/notes", params, validateBody(materialNoteSchema), asyncHandler(async (req, res) => ok(res, await materials.addNote(me(req), id(req), req.body), "Note added.")));
  teacher.post("/materials/:id/uploaded", params, asyncHandler(async (req, res) => ok(res, await materials.confirmUpload(me(req), id(req)), "File added.")));
  teacher.post("/materials/:id/cancel", params, asyncHandler(async (req, res) => ok(res, await materials.cancelUpload(me(req), id(req)), "Upload cancelled.")));
  teacher.patch("/materials/:id", params, validateBody(materialUpdateSchema), asyncHandler(async (req, res) => ok(res, await materials.update(me(req), id(req), req.body), "Saved.")));
  teacher.post("/materials/:id/replace", params, validateBody(materialReplaceSchema), asyncHandler(async (req, res) => ok(res, await materials.startReplace(me(req), id(req), req.body), "Upload started.")));
  teacher.post("/materials/:id/replaced", params, asyncHandler(async (req, res) => ok(res, await materials.confirmReplace(me(req), id(req)), "File replaced.")));
  teacher.delete("/materials/:id", params, asyncHandler(async (req, res) => ok(res, await materials.remove(me(req), id(req)), "Deleted.")));
  teacher.get("/materials/:id/open", params, asyncHandler(async (req, res) => ok(res, await materials.teacherOpen(me(req), id(req)))));
  teacher.get("/materials/:id/read", params, asyncHandler(async (req, res) => ok(res, await materials.readMaterial({ id: me(req), role: "teacher" }, id(req)))));
  router.use("/teacher", teacher);

  // ---------------- student ----------------
  const student = Router();
  student.use(requireRole("student"));
  student.get("/learning", asyncHandler(async (req, res) => ok(res, await courses.learning(me(req)))));
  student.get("/report", asyncHandler(async (req, res) => ok(res, await courses.studentReport(me(req)))));
  student.get("/courses/:id", params, asyncHandler(async (req, res) => ok(res, await courses.studentCourse(me(req), id(req)))));
  student.get("/materials/:id/open", params, asyncHandler(async (req, res) => ok(res, await materials.studentOpen(me(req), id(req)))));
  student.get("/materials/:id/read", params, asyncHandler(async (req, res) => ok(res, await materials.readMaterial({ id: me(req), role: "student" }, id(req)))));
  router.use("/student", student);

  // ---------------- admin ----------------
  const admin = Router();
  admin.use(requirePermission("user_management"));
  admin.get("/", validateQuery(pageQuerySchema), asyncHandler(async (req, res) => {
    const { q, page } = req.query as unknown as { q: string; page: number };
    ok(res, await courses.adminList(q, page));
  }));
  admin.get("/materials/:id/open", params, asyncHandler(async (req, res) => ok(res, await materials.adminOpen(id(req)))));
  admin.get("/:id", params, asyncHandler(async (req, res) => ok(res, await courses.adminDetail(id(req)))));
  router.use("/admin", admin);

  registerDocs();
  return router;
};

const registerDocs = () => {
  const t = (m: "get" | "post" | "patch" | "delete", p: string, s: string, opts = {}) => docRoute(m, `/api/courses/teacher${p}`, "Courses (teacher)", s, ["teacher"], opts);
  t("get", "/dashboard", "Teacher dashboard numbers");
  t("get", "/courses", "My courses with counts");
  t("post", "/courses", "Create a course", { body: courseCreateSchema });
  t("get", "/courses/{id}", "One of my courses: lessons, files, code");
  t("patch", "/courses/{id}", "Change a course", { body: courseUpdateSchema });
  t("delete", "/courses/{id}", "Delete a course and everything in it");
  t("get", "/courses/{id}/students", "Students of a course");
  t("post", "/courses/{id}/students", "Add a student by email", { body: enrolSchema });
  t("delete", "/courses/{id}/students/{studentId}", "Remove a student");
  t("get", "/students", "Students across my courses");
  t("post", "/courses/{id}/files", "Start a file upload (presigned PUT)", { body: materialUploadSchema });
  t("post", "/courses/{id}/links", "Add a link", { body: materialLinkSchema });
  t("post", "/courses/{id}/notes", "Add a note", { body: materialNoteSchema });
  t("post", "/materials/{id}/uploaded", "Confirm a finished upload");
  t("post", "/materials/{id}/cancel", "Give up an unfinished upload");
  t("patch", "/materials/{id}", "Change a file, link or note", { body: materialUpdateSchema });
  t("post", "/materials/{id}/replace", "Start replacing a file", { body: materialReplaceSchema });
  t("post", "/materials/{id}/replaced", "Confirm the replacement");
  t("delete", "/materials/{id}", "Delete a file, link or note");
  t("get", "/materials/{id}/open", "15-minute download link");
  t("get", "/materials/{id}/read", "Extracted sentences for Read aloud");
  const s = (m: "get" | "post", p: string, sum: string, opts = {}) => docRoute(m, `/api/courses/student${p}`, "Courses (student)", sum, ["student"], opts);
  s("get", "/learning", "My courses with progress");
  s("get", "/report", "Study time and lesson completion report");
  s("get", "/courses/{id}", "Course page (enrolled only)");
  s("get", "/materials/{id}/open", "15-minute download link (enrolled courses)");
  s("get", "/materials/{id}/read", "Extracted sentences for Read aloud (enrolled courses)");
  docRoute("get", "/api/courses/admin", "Courses (admin)", "Every course, 10 a page", ["admin"], { query: pageQuerySchema });
  docRoute("get", "/api/courses/admin/{id}", "Courses (admin)", "Course detail: lessons, files, students", ["admin"]);
  docRoute("get", "/api/courses/admin/materials/{id}/open", "Courses (admin)", "15-minute download link", ["admin"]);
};
