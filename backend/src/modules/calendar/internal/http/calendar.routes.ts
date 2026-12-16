import { Router, type Request, type Response } from "express";
import { asyncHandler, badRequest, docRoute, requirePermission, requireRole, validateBody, validateParams, validateQuery } from "../../../../shared/index.js";
import type { CalendarService } from "../services/calendar.service.js";
import type { CalendarActor } from "../services/ports.js";
import { adminCalendarQuerySchema, calendarEventInputSchema, calendarRangeQuerySchema, idParamsSchema, parseCalendarRange } from "../validator/calendar.validator.js";

const ok = (res: Response, data: unknown, message = "Done.") => res.status(200).json({ status: "success", message, data });
const id = (req: Request) => String(req.params.id);
const me = (req: Request) => req.auth!.userId;

const mustRange = (from?: string, to?: string) => {
  const r = parseCalendarRange(from, to);
  if (!r) throw badRequest("Choose a valid date range (at most 100 days).", { code: "VALIDATION_ERROR" });
  return r;
};

/** /api/calendar — student reminders/events, teacher reminders/course events, admin announcements. */
export const makeCalendarRoutes = (calendar: CalendarService): Router => {
  const router = Router();
  const params = validateParams(idParamsSchema);

  const portal = (role: "student" | "teacher") => {
    const r = Router();
    const actor = (req: Request): CalendarActor => ({ id: me(req), role });
    r.use(requireRole(role));
    r.get("/", validateQuery(calendarRangeQuerySchema), asyncHandler(async (req, res) => {
      const q = req.query as { from?: string; to?: string; courseId?: string };
      ok(res, await calendar.listForUser(actor(req), mustRange(q.from, q.to), q.courseId));
    }));
    r.get("/upcoming", asyncHandler(async (req, res) => ok(res, await calendar.upcoming(actor(req)))));
    r.post("/", validateBody(calendarEventInputSchema), asyncHandler(async (req, res) => ok(res, await calendar.create(req.body, actor(req), false), "Event added.")));
    r.patch("/:id", params, validateBody(calendarEventInputSchema), asyncHandler(async (req, res) => ok(res, await calendar.update(id(req), req.body, actor(req), false), "Event saved.")));
    r.delete("/:id", params, asyncHandler(async (req, res) => ok(res, await calendar.remove(id(req), actor(req), false), "Event removed.")));
    return r;
  };

  router.use("/student", portal("student"));
  router.use("/teacher", portal("teacher"));

  const admin = Router();
  admin.use(requirePermission("calendar"));
  const adminActor = (req: Request): CalendarActor => ({ id: me(req), role: "admin" });
  admin.get("/", validateQuery(adminCalendarQuerySchema), asyncHandler(async (req, res) => {
    const q = req.query as { from?: string; to?: string; scope: "announcements" | "all" };
    ok(res, await calendar.adminList(mustRange(q.from, q.to), q.scope));
  }));
  admin.post("/", validateBody(calendarEventInputSchema), asyncHandler(async (req, res) => ok(res, await calendar.create(req.body, adminActor(req), true), "Announcement added.")));
  admin.patch("/:id", params, validateBody(calendarEventInputSchema), asyncHandler(async (req, res) => ok(res, await calendar.update(id(req), req.body, adminActor(req), true), "Announcement saved.")));
  admin.delete("/:id", params, asyncHandler(async (req, res) => ok(res, await calendar.remove(id(req), adminActor(req), true), "Announcement removed.")));
  router.use("/admin", admin);

  for (const role of ["student", "teacher"] as const) {
    const tag = `Calendar (${role})`;
    docRoute("get", `/api/calendar/${role}`, tag, "Events in range", [role], { query: calendarRangeQuerySchema });
    docRoute("get", `/api/calendar/${role}/upcoming`, tag, "Next 5 upcoming events", [role]);
    docRoute("post", `/api/calendar/${role}`, tag, "Add a reminder or course event", [role], { body: calendarEventInputSchema });
    docRoute("patch", `/api/calendar/${role}/{id}`, tag, "Update own event", [role], { body: calendarEventInputSchema });
    docRoute("delete", `/api/calendar/${role}/{id}`, tag, "Delete own event", [role]);
  }
  docRoute("get", "/api/calendar/admin", "Calendar (admin)", "Announcements and optional course events", ["admin"], { query: adminCalendarQuerySchema });
  docRoute("post", "/api/calendar/admin", "Calendar (admin)", "Publish an announcement", ["admin"], { body: calendarEventInputSchema });
  docRoute("patch", "/api/calendar/admin/{id}", "Calendar (admin)", "Update an announcement", ["admin"], { body: calendarEventInputSchema });
  docRoute("delete", "/api/calendar/admin/{id}", "Calendar (admin)", "Delete an announcement", ["admin"]);
  return router;
};
