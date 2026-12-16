import mongoose, { Schema, type Model, type Types } from "mongoose";

export interface ICertificate {
  _id: Types.ObjectId;
  code: string;
  studentId: Types.ObjectId;
  courseId: Types.ObjectId;
  learnerName: string;
  courseTitle: string;
  teacherName: string;
  lessons: number;
  completedAt: Date;
  revokedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** `certificates` (SHARED with HunarHubApp): issued when a student completes all published lessons of a course. */
const certificateSchema = new Schema<ICertificate>(
  {
    code: { type: String, required: true, unique: true },
    studentId: { type: Schema.Types.ObjectId, required: true },
    courseId: { type: Schema.Types.ObjectId, required: true },
    learnerName: { type: String, required: true },
    courseTitle: { type: String, required: true },
    teacherName: { type: String, default: "" },
    lessons: { type: Number, required: true },
    completedAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "certificates", strict: false }
);
certificateSchema.index({ studentId: 1, courseId: 1 }, { unique: true });

export const CertificateModel =
  (mongoose.models.certificates_Certificate as Model<ICertificate>) ||
  mongoose.model<ICertificate>("certificates_Certificate", certificateSchema);
