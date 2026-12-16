import mongoose, { Schema, type Document } from "mongoose";

/**
 * Background jobs (womens `shared/queue`). Own collection `shared_jobs`, NOT HunarHubApp's `jobs`, so
 * the two workers never pick up each other's work while both apps run on the same database.
 */
export type JobStatus = "pending" | "processing" | "done" | "failed";

export interface IJob extends Document {
  type: string;
  payload: Record<string, unknown>;
  status: JobStatus;
  attempts: number;
  maxAttempts: number;
  runAt: Date;
  lockedUntil?: Date | null;
  workerId?: string | null;
  progress?: Record<string, unknown> | null;
  lastError?: string | null;
  dedupeKey?: string;
  createdAt: Date;
  updatedAt: Date;
}

const jobSchema = new Schema<IJob>(
  {
    type: { type: String, required: true, index: true },
    payload: { type: Schema.Types.Mixed, default: {} },
    status: { type: String, enum: ["pending", "processing", "done", "failed"], default: "pending", index: true },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 5 },
    runAt: { type: Date, default: Date.now, index: true },
    lockedUntil: { type: Date, default: null },
    workerId: { type: String, default: null },
    progress: { type: Schema.Types.Mixed, default: null },
    lastError: { type: String, default: null },
    dedupeKey: { type: String, sparse: true, unique: true },
  },
  { timestamps: true, collection: "shared_jobs" }
);

jobSchema.index({ runAt: 1, status: 1 });
// Finished jobs are kept 30 days for the admin page, then removed by MongoDB
jobSchema.index({ updatedAt: 1 }, { expireAfterSeconds: 30 * 86_400, partialFilterExpression: { status: "done" } });

export const JobModel = (mongoose.models.shared_Job as mongoose.Model<IJob>) || mongoose.model<IJob>("shared_Job", jobSchema);
