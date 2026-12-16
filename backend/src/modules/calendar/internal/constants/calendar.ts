export const CALENDAR_EVENT_TYPES = ["exam", "quiz", "assignment", "class", "holiday", "reminder", "announcement", "other"] as const;
export type CalendarEventType = (typeof CALENDAR_EVENT_TYPES)[number];

export const CALENDAR_AUDIENCES = ["self", "course", "everyone", "students", "teachers"] as const;
export type CalendarAudience = (typeof CALENDAR_AUDIENCES)[number];

export const ADMIN_CALENDAR_AUDIENCES = ["everyone", "students", "teachers"] as const;

export const CALENDAR_TYPE_LABELS: Record<CalendarEventType, string> = {
  exam: "Exam",
  quiz: "Quiz",
  assignment: "Assignment due",
  class: "Live class",
  holiday: "Holiday",
  reminder: "Reminder",
  announcement: "Announcement",
  other: "Other",
};

export const CALENDAR_MAX_RANGE_DAYS = 100;
