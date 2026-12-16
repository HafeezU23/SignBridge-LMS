import mongoose, { Schema, type Model, type Types } from "mongoose";
import { SUPPORT_TOPICS, type SupportTopic } from "../constants/support.js";

export interface ISupportReply {
  adminId?: Types.ObjectId;
  adminName?: string;
  message: string;
  emailed: boolean;
  sentAt: Date;
}

export interface ISupportRequest {
  _id: Types.ObjectId;
  reference: string;
  userId: Types.ObjectId;
  name: string;
  email: string;
  role: string;
  topic: SupportTopic;
  subject: string;
  message: string;
  status: "open" | "closed";
  teamNotified: boolean;
  replies: ISupportReply[];
  closedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** `support_requests` (SHARED with HunarHubApp): Help Center contact messages and admin replies. */
const supportRequestSchema = new Schema<ISupportRequest>(
  {
    reference: { type: String, required: true, unique: true },
    userId: { type: Schema.Types.ObjectId, required: true, index: true },
    name: { type: String, required: true },
    email: { type: String, required: true },
    role: { type: String, required: true },
    topic: { type: String, enum: SUPPORT_TOPICS, required: true },
    subject: { type: String, required: true },
    message: { type: String, required: true },
    status: { type: String, enum: ["open", "closed"], default: "open" },
    teamNotified: { type: Boolean, default: false },
    replies: {
      type: [
        {
          adminId: Schema.Types.ObjectId,
          adminName: String,
          message: { type: String, required: true },
          emailed: { type: Boolean, default: false },
          sentAt: { type: Date, default: Date.now },
          _id: false,
        },
      ],
      default: [],
    },
    closedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "support_requests", strict: false }
);
supportRequestSchema.index({ status: 1, createdAt: -1 });

export const SupportRequestModel =
  (mongoose.models.support_Request as Model<ISupportRequest>) ||
  mongoose.model<ISupportRequest>("support_Request", supportRequestSchema);
