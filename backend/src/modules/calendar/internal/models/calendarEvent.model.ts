import mongoose, { Schema, type Model, type Types } from "mongoose";
import { CALENDAR_AUDIENCES, CALENDAR_EVENT_TYPES, type CalendarAudience, type CalendarEventType } from "../constants/calendar.js";

export interface ICalendarEvent {
  _id: Types.ObjectId;
  title: string;
  description: string;
  type: CalendarEventType;
  allDay: boolean;
  startsAt: Date;
  endsAt?: Date | null;
  audience: CalendarAudience;
  courseId?: Types.ObjectId | null;
  createdBy: Types.ObjectId;
  createdByRole: "admin" | "teacher" | "student";
  createdAt: Date;
  updatedAt: Date;
}

/** `calendar_events` (SHARED with HunarHubApp): personal reminders, course events, admin announcements. */
const calendarEventSchema = new Schema<ICalendarEvent>(
  {
    title: { type: String, required: true, maxlength: 120 },
    description: { type: String, default: "", maxlength: 1000 },
    type: { type: String, enum: CALENDAR_EVENT_TYPES, required: true },
    allDay: { type: Boolean, default: false },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, default: null },
    audience: { type: String, enum: CALENDAR_AUDIENCES, required: true },
    courseId: { type: Schema.Types.ObjectId, default: null },
    createdBy: { type: Schema.Types.ObjectId, required: true },
    createdByRole: { type: String, enum: ["admin", "teacher", "student"], required: true },
  },
  { timestamps: true, collection: "calendar_events", strict: false }
);
calendarEventSchema.index({ audience: 1, startsAt: 1 });
calendarEventSchema.index({ courseId: 1, startsAt: 1 });
calendarEventSchema.index({ createdBy: 1, startsAt: 1 });

export const CalendarEventModel =
  (mongoose.models.calendar_Event as Model<ICalendarEvent>) ||
  mongoose.model<ICalendarEvent>("calendar_Event", calendarEventSchema);
