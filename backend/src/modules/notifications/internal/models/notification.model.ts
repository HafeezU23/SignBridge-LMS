import mongoose, { Schema, type Model, type Types } from "mongoose";

export type NotificationKind = "warning" | "suspended" | "restored" | "info";

export interface INotification {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  kind: NotificationKind;
  title: string;
  body: string;
  readAt?: Date | null;
  createdAt: Date;
}

/** `notifications` (SHARED with HunarHubApp): bell notices shown in student and teacher portals. */
const notificationSchema = new Schema<INotification>(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    kind: { type: String, enum: ["warning", "suspended", "restored", "info"], required: true },
    title: { type: String, required: true, maxlength: 200 },
    body: { type: String, default: "", maxlength: 2000 },
    readAt: { type: Date, default: null },
    createdAt: { type: Date, default: Date.now },
  },
  { collection: "notifications", strict: false }
);
notificationSchema.index({ userId: 1, createdAt: -1 });

export const NotificationModel =
  (mongoose.models.notifications_Notification as Model<INotification>) ||
  mongoose.model<INotification>("notifications_Notification", notificationSchema);
