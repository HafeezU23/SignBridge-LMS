/**
 * Calendar service (port of HunarHubApp `calendar/events.ts`):
 * - Students see own reminders, enrolled course events, and admin announcements to everyone/students.
 * - Teachers see own reminders, own course events, and admin announcements to everyone/teachers.
 * - Admins announce to everyone/students/teachers and can view all course events read-only.
 */
import mongoose from "mongoose";
import { badRequest, notFound } from "../../../../shared/index.js";
import { ADMIN_CALENDAR_AUDIENCES, CALENDAR_TYPE_LABELS, type CalendarAudience } from "../constants/calendar.js";
import { CalendarEventModel, type ICalendarEvent } from "../models/calendarEvent.model.js";
import type { CalendarEventInput } from "../validator/calendar.validator.js";
import type { CalendarActor, CalendarDeps } from "./ports.js";

const oid = (id: string) => new mongoose.Types.ObjectId(id);
const str = (v: unknown) => String(v);
const ANNOUNCED: readonly CalendarAudience[] = ADMIN_CALENDAR_AUDIENCES;

const overlapping = (from: Date, to: Date) => ({
  $or: [
    { endsAt: null, startsAt: { $gte: from, $lt: to } },
    { endsAt: { $gte: from }, startsAt: { $lt: to } },
  ],
});

const calendarWhenText = (startsAt: Date, allDay: boolean): string =>
  startsAt.toLocaleString("en-GB", {
    timeZone: "Asia/Karachi",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(allDay ? {} : { hour: "numeric", minute: "2-digit", hour12: true }),
  });

const noticeBody = (row: ICalendarEvent, courseTitle?: string | null) =>
  `${CALENDAR_TYPE_LABELS[row.type]} · ${calendarWhenText(new Date(row.startsAt), Boolean(row.allDay))}${courseTitle ? ` · ${courseTitle}` : ""}`;

export const makeCalendarService = (deps: CalendarDeps) => {
  const log = (actorId: string, action: string, targetId: string, meta: Record<string, unknown> = {}) =>
    void deps.activity?.log({ actorId, action, targetType: "calendar_event", targetId, meta }).catch(() => undefined);

  const views = async (rows: ICalendarEvent[], viewerId: string | null, adminView = false) => {
    const courseIds = [...new Set(rows.map((r) => (r.courseId ? str(r.courseId) : null)).filter((x): x is string => Boolean(x)))];
    const creatorIds = [...new Set(rows.map((r) => str(r.createdBy)))];
    const [courses, people] = await Promise.all([
      deps.courses.courseTitles(courseIds),
      creatorIds.length ? deps.people.byIds(creatorIds) : Promise.resolve([]),
    ]);
    const courseMap = new Map(courses.map((c) => [c.id, c.title]));
    const personMap = new Map(people.map((p) => [p.id, p.name]));
    return rows.map((r) => {
      const mine = viewerId !== null && str(r.createdBy) === viewerId;
      const announced = ANNOUNCED.includes(r.audience);
      return {
        id: str(r._id),
        title: r.title,
        description: r.description ?? "",
        type: r.type,
        allDay: Boolean(r.allDay),
        startsAt: new Date(r.startsAt).toISOString(),
        endsAt: r.endsAt ? new Date(r.endsAt).toISOString() : null,
        audience: r.audience,
        courseId: r.courseId ? str(r.courseId) : null,
        courseTitle: r.courseId ? (courseMap.get(str(r.courseId)) ?? null) : null,
        source: announced ? ("admin" as const) : mine ? ("mine" as const) : r.audience === "course" ? ("teacher" as const) : ("mine" as const),
        createdByName: personMap.get(str(r.createdBy)) ?? "",
        canEdit: adminView ? announced : mine,
      };
    });
  };

  const courseIdsFor = async (actor: CalendarActor): Promise<string[]> => {
    if (actor.role === "teacher") return deps.courses.teacherCourseIds(actor.id);
    if (actor.role === "student") return deps.courses.studentCourseIds(actor.id);
    return [];
  };

  const listForUser = async (actor: CalendarActor, range: { from: Date; to: Date }, courseId?: string) => {
    const myCourseIds = await courseIdsFor(actor);
    const courseObjectIds = myCourseIds.map(oid);
    const announced: CalendarAudience[] = actor.role === "teacher" ? ["everyone", "teachers"] : ["everyone", "students"];
    const visible: Record<string, unknown>[] = [
      { audience: "self", createdBy: oid(actor.id) },
      { audience: "course", courseId: { $in: courseObjectIds } },
      { audience: { $in: announced } },
    ];
    const filter: Record<string, unknown> = { $and: [{ $or: visible }, overlapping(range.from, range.to)] };
    if (courseId) filter.courseId = oid(courseId);
    const [rows, courses] = await Promise.all([
      CalendarEventModel.find(filter).sort({ startsAt: 1 }).limit(500).lean<ICalendarEvent[]>().exec(),
      deps.courses.courseTitles(myCourseIds),
    ]);
    return { from: range.from.toISOString(), to: range.to.toISOString(), events: await views(rows, actor.id), courses };
  };

  const upcoming = async (actor: CalendarActor, limit = 5) => {
    const now = new Date();
    const { events } = await listForUser(actor, { from: now, to: new Date(+now + 60 * 86_400_000) });
    return events.slice(0, limit);
  };

  const audienceIds = async (event: ICalendarEvent): Promise<string[]> => {
    let ids: string[] = [];
    if (event.audience === "course" && event.courseId) {
      ids = await deps.courses.enrolledStudentIds(str(event.courseId));
    } else if (ANNOUNCED.includes(event.audience)) {
      const roles: ("student" | "teacher")[] =
        event.audience === "everyone" ? ["student", "teacher"] : [event.audience === "students" ? "student" : "teacher"];
      ids = await deps.people.activeUserIdsByRoles(roles);
    }
    return ids.filter((id) => id !== str(event.createdBy));
  };

  const assertAudience = async (input: CalendarEventInput, actor: CalendarActor, admin: boolean) => {
    const announced = ANNOUNCED.includes(input.audience);
    if (admin) {
      if (!announced) throw badRequest("Choose everyone, students or teachers.", { code: "VALIDATION_ERROR", issues: [{ field: "audience", message: "Choose everyone, students or teachers." }] });
      return;
    }
    if (announced) throw badRequest("Only the EduPercept team can announce to everyone.", { code: "VALIDATION_ERROR", issues: [{ field: "audience", message: "Only the EduPercept team can announce to everyone." }] });
    if (input.audience === "course") {
      if (actor.role !== "teacher") throw badRequest("Only teachers can add events for a course.", { code: "VALIDATION_ERROR", issues: [{ field: "audience", message: "Only teachers can add events for a course." }] });
      if (!input.courseId || !(await deps.courses.ownedCourse(actor.id, input.courseId))) {
        throw badRequest("Choose one of your courses.", { code: "VALIDATION_ERROR", issues: [{ field: "courseId", message: "Choose one of your courses." }] });
      }
    }
  };

  const eventFields = (input: CalendarEventInput) => ({
    title: input.title,
    description: input.description,
    type: input.type,
    allDay: input.allDay,
    startsAt: new Date(input.startsAt),
    endsAt: input.endsAt ? new Date(input.endsAt) : null,
    audience: input.audience,
    courseId: input.audience === "course" && input.courseId ? oid(input.courseId) : null,
  });

  const create = async (input: CalendarEventInput, actor: CalendarActor, admin = false) => {
    await assertAudience(input, actor, admin);
    const created = await CalendarEventModel.create({
      ...eventFields(input),
      createdBy: oid(actor.id),
      createdByRole: admin ? "admin" : actor.role,
    });
    const row = created.toObject() as ICalendarEvent;
    const [view] = await views([row], actor.id, admin);
    if (input.notify && input.audience !== "self") {
      const recipients = await audienceIds(row);
      await deps.notifications.notifyMany(
        recipients,
        "info",
        admin ? `New on the calendar: ${row.title}` : `Your teacher added: ${row.title}`,
        noticeBody(row, view!.courseTitle)
      );
    }
    log(actor.id, "calendar.create", str(created._id), { title: row.title, audience: row.audience });
    return view!;
  };

  const editable = async (id: string, actor: CalendarActor, admin: boolean) => {
    const event = await CalendarEventModel.findById(id);
    if (!event) throw notFound("This event does not exist.", { code: "NOT_FOUND" });
    if (admin ? !ANNOUNCED.includes(event.audience) : str(event.createdBy) !== actor.id) {
      throw notFound("This event does not exist.", { code: "NOT_FOUND" });
    }
    return event;
  };

  const update = async (id: string, input: CalendarEventInput, actor: CalendarActor, admin = false) => {
    const event = await editable(id, actor, admin);
    await assertAudience(input, actor, admin);
    event.set(eventFields(input));
    await event.save();
    const row = event.toObject() as ICalendarEvent;
    const [view] = await views([row], actor.id, admin);
    if (input.notify && input.audience !== "self") {
      const recipients = await audienceIds(row);
      await deps.notifications.notifyMany(recipients, "info", `Changed on the calendar: ${row.title}`, noticeBody(row, view!.courseTitle));
    }
    log(actor.id, "calendar.update", id, { title: row.title });
    return view!;
  };

  const remove = async (id: string, actor: CalendarActor, admin = false) => {
    const event = await editable(id, actor, admin);
    const row = event.toObject() as ICalendarEvent;
    await event.deleteOne();
    if (row.audience !== "self" && +new Date(row.endsAt ?? row.startsAt) > Date.now()) {
      const [course] = row.courseId ? await deps.courses.courseTitles([str(row.courseId)]) : [];
      const recipients = await audienceIds(row);
      await deps.notifications.notifyMany(recipients, "info", `Cancelled: ${row.title}`, noticeBody(row, course?.title));
    }
    log(actor.id, "calendar.delete", id, { title: row.title });
    return { deleted: true };
  };

  const adminList = async (range: { from: Date; to: Date }, scope: "announcements" | "all") => {
    const shown: CalendarAudience[] = scope === "all" ? [...ANNOUNCED, "course"] : [...ANNOUNCED];
    const now = new Date();
    const [rows, next, upcomingAnnouncements, upcomingCourseEvents] = await Promise.all([
      CalendarEventModel.find({ $and: [{ audience: { $in: shown } }, overlapping(range.from, range.to)] }).sort({ startsAt: 1 }).limit(1000).lean<ICalendarEvent[]>().exec(),
      CalendarEventModel.find({ audience: { $in: [...ANNOUNCED] }, $or: [{ startsAt: { $gte: now } }, { endsAt: { $gte: now } }] }).sort({ startsAt: 1 }).limit(8).lean<ICalendarEvent[]>().exec(),
      CalendarEventModel.countDocuments({ audience: { $in: [...ANNOUNCED] }, startsAt: { $gte: now } }),
      CalendarEventModel.countDocuments({ audience: "course", startsAt: { $gte: now } }),
    ]);
    return {
      from: range.from.toISOString(),
      to: range.to.toISOString(),
      scope,
      events: await views(rows, null, true),
      upcoming: await views(next, null, true),
      counts: { upcomingAnnouncements, upcomingCourseEvents },
    };
  };

  return Object.freeze({ listForUser, upcoming, create, update, remove, adminList });
};

export type CalendarService = ReturnType<typeof makeCalendarService>;
