import type { Router } from "express";
import type { CalendarAudience, CalendarEventType } from "./internal/constants/calendar.js";
import { makeCalendarRoutes } from "./internal/http/calendar.routes.js";
import { makeCalendarService } from "./internal/services/calendar.service.js";
import type { CalendarActivityPort, CalendarActor, CalendarCoursesPort, CalendarDeps, CalendarNotificationsPort, CalendarPeoplePort } from "./internal/services/ports.js";

export type { CalendarActivityPort, CalendarActor, CalendarCoursesPort, CalendarDeps, CalendarNotificationsPort, CalendarPeoplePort };

export interface CalendarEventSummary {
  id: string;
  title: string;
  description: string;
  type: CalendarEventType;
  allDay: boolean;
  startsAt: string;
  endsAt: string | null;
  audience: CalendarAudience;
  courseId: string | null;
  courseTitle: string | null;
  source: "admin" | "mine" | "teacher";
  createdByName: string;
  canEdit: boolean;
}

export interface CalendarPublicApi {
  listForUser(actor: CalendarActor, range: { from: Date; to: Date }, courseId?: string): Promise<{ from: string; to: string; events: CalendarEventSummary[]; courses: { id: string; title: string }[] }>;
}

export interface CalendarModule {
  name: "calendar";
  router: Router;
  api: CalendarPublicApi;
}

/** Calendar (shared `calendar_events` collection). Only src/app.ts imports this. */
export const createCalendarModule = (deps: CalendarDeps): CalendarModule => {
  const service = makeCalendarService(deps);
  return Object.freeze({
    name: "calendar" as const,
    router: makeCalendarRoutes(service),
    api: Object.freeze({ listForUser: service.listForUser }),
  });
};

export default createCalendarModule;
