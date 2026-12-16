import mongoose, { Schema, type Model, type Types } from "mongoose";

/**
 * The SHARED `activity_logs` collection (HunarHubApp writes it too, same fields). The TTL index on
 * createdAt (90 days) already exists in Atlas; it is declared here for fresh test databases.
 * Never put secrets or disability information in `meta`. `meta.label` = what was acted on, as people read it.
 */
export interface IActivityLog {
  _id: Types.ObjectId;
  actorId?: Types.ObjectId | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  meta?: Record<string, unknown>;
  createdAt: Date;
}

const activityLogSchema = new Schema<IActivityLog>(
  {
    actorId: { type: Schema.Types.ObjectId, index: true },
    action: { type: String, required: true },
    targetType: String,
    targetId: String,
    ip: String,
    userAgent: String,
    meta: { type: Schema.Types.Mixed },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: "activity_logs", strict: false }
);

activityLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 86_400 });

export const ActivityLogModel: Model<IActivityLog> =
  mongoose.models.activity_Log || mongoose.model<IActivityLog>("activity_Log", activityLogSchema);
