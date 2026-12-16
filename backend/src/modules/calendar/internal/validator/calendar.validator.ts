import { z } from "zod";
import { CALENDAR_AUDIENCES, CALENDAR_EVENT_TYPES, CALENDAR_MAX_RANGE_DAYS } from "../constants/calendar.js";

const objectId = z.string().regex(/^[a-f0-9]{24}$/i, { error: "Not found." });
const when = z.iso.datetime({ offset: true, error: "Choose a date and time." });

export const idParamsSchema = z.object({ id: objectId }).strict();

export const calendarEventInputSchema = z
  .object({
    title: z.string().trim().min(2, { error: "Use at least 2 characters." }).max(120, { error: "Use at most 120 characters." }),
    description: z.string().trim().max(1000, { error: "Use at most 1,000 characters." }).default(""),
    type: z.enum(CALENDAR_EVENT_TYPES, { error: "Choose a type." }),
    allDay: z.boolean().default(false),
    startsAt: when,
    endsAt: when.nullable().default(null),
    audience: z.enum(CALENDAR_AUDIENCES, { error: "Choose who sees it." }),
    courseId: objectId.nullable().default(null),
    notify: z.boolean().default(true),
  })
  .strict()
  .check((ctx) => {
    const e = ctx.value;
    if (e.endsAt && new Date(e.endsAt) < new Date(e.startsAt)) {
      ctx.issues.push({ code: "custom", input: e.endsAt, path: ["endsAt"], message: "The end must be after the start." });
    }
    if (e.endsAt && +new Date(e.endsAt) - +new Date(e.startsAt) > 31 * 86_400_000) {
      ctx.issues.push({ code: "custom", input: e.endsAt, path: ["endsAt"], message: "An event can last at most 31 days." });
    }
    if (e.audience === "course" && !e.courseId) {
      ctx.issues.push({ code: "custom", input: e.courseId, path: ["courseId"], message: "Choose a course." });
    }
  });
export type CalendarEventInput = z.output<typeof calendarEventInputSchema>;

export const calendarRangeQuerySchema = z.object({
  from: z.string().max(40).optional(),
  to: z.string().max(40).optional(),
  courseId: objectId.optional(),
});

export const adminCalendarQuerySchema = z.object({
  from: z.string().max(40).optional(),
  to: z.string().max(40).optional(),
  scope: z.enum(["announcements", "all"]).catch("announcements"),
});

/** Validates or defaults [from, to) (max 100 days). Returns null if invalid. */
export function parseCalendarRange(from?: string, to?: string): { from: Date; to: Date } | null {
  const now = new Date();
  const start = from ? new Date(from) : new Date(now.getFullYear(), now.getMonth(), 1);
  const end = to ? new Date(to) : new Date(start.getTime() + 62 * 86_400_000);
  if (Number.isNaN(+start) || Number.isNaN(+end) || end <= start) return null;
  if (+end - +start > CALENDAR_MAX_RANGE_DAYS * 86_400_000) return null;
  return { from: start, to: end };
}
