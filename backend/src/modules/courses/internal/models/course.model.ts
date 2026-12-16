/**
 * The SAME collections as HunarHubApp (`courses`, `enrollments`, `materials`, read-only `lectures`),
 * same fields. `strict: false` keeps fields other parts write (progress details, OCR data, video
 * versions) untouched when a document is saved here.
 */
import mongoose, { Schema, type Model, type Types } from "mongoose";
import { COURSE_CATEGORIES, COURSE_LEVELS, MATERIAL_SOURCES } from "../constants/courses.js";

export interface ICourse {
  _id: Types.ObjectId;
  title: string;
  description: string;
  teacherId: Types.ObjectId;
  language: string;
  isPublic: boolean;
  inviteCode?: string;
  category: (typeof COURSE_CATEGORIES)[number];
  level: (typeof COURSE_LEVELS)[number];
  suitableFor: string[];
  createdAt: Date;
  updatedAt: Date;
}

const courseSchema = new Schema<ICourse>(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, default: "", maxlength: 5000 },
    teacherId: { type: Schema.Types.ObjectId, required: true, index: true },
    language: { type: String, default: "en" },
    isPublic: { type: Boolean, default: false },
    inviteCode: { type: String, unique: true, sparse: true },
    category: { type: String, enum: COURSE_CATEGORIES, default: "code" },
    level: { type: String, enum: COURSE_LEVELS, default: "Beginner" },
    suitableFor: { type: [String], default: [] },
  },
  { timestamps: true, collection: "courses", strict: false }
);
courseSchema.index({ createdAt: -1 });
courseSchema.index({ isPublic: 1, createdAt: -1 });

export interface IProgress {
  lectureId: Types.ObjectId;
  positionSec?: number;
  completed?: boolean;
  completedAt?: Date | null;
  updatedAt?: Date;
}

export interface IEnrollment {
  _id: Types.ObjectId;
  courseId: Types.ObjectId;
  studentId: Types.ObjectId;
  progress: IProgress[];
  enrolledAt: Date;
}

const enrollmentSchema = new Schema<IEnrollment>(
  {
    courseId: { type: Schema.Types.ObjectId, required: true },
    studentId: { type: Schema.Types.ObjectId, required: true, index: true },
    progress: { type: Schema.Types.Mixed, default: () => [] },
    enrolledAt: { type: Date, default: Date.now },
  },
  { timestamps: true, collection: "enrollments", strict: false }
);
enrollmentSchema.index({ courseId: 1, studentId: 1 }, { unique: true });

export interface IMaterial {
  _id: Types.ObjectId;
  courseId: Types.ObjectId;
  teacherId?: Types.ObjectId;
  lectureId: Types.ObjectId | null;
  source: (typeof MATERIAL_SOURCES)[number];
  url: string | null;
  body: string | null;
  title: string;
  fileKey: string | null;
  pending: { fileKey: string; mime: string; filename: string; sizeBytes: number } | null;
  mime: string | null;
  filename?: string;
  sizeBytes?: number;
  uploaded: boolean;
  audioStatus?: string;
  extractedTextKey?: string;
  pageCount?: number;
  charCount?: number;
  error?: string | null;
  ocrTried?: boolean;
  createdAt: Date;
}

const materialSchema = new Schema<IMaterial>(
  {
    courseId: { type: Schema.Types.ObjectId, required: true, index: true },
    teacherId: Schema.Types.ObjectId,
    lectureId: { type: Schema.Types.ObjectId, default: null, index: true },
    source: { type: String, enum: MATERIAL_SOURCES, default: "file" },
    url: { type: String, default: null, maxlength: 2000 },
    body: { type: String, default: null, maxlength: 20000 },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    fileKey: { type: String, default: null },
    pending: { type: Schema.Types.Mixed, default: null },
    mime: { type: String, default: null },
    filename: String,
    sizeBytes: Number,
    uploaded: { type: Boolean, default: false },
    audioStatus: { type: String, default: "none" },
    extractedTextKey: String,
    pageCount: Number,
    charCount: Number,
    error: { type: String, default: null },
    ocrTried: { type: Boolean, default: false },
  },
  { timestamps: true, collection: "materials", strict: false }
);

/** Lessons are made in phase 5 (video module); here they are only read (titles, counts, ownership). */
export interface ILecture {
  _id: Types.ObjectId;
  courseId: Types.ObjectId;
  title: string;
  order?: number;
  published?: boolean;
  status?: string;
  durationSec?: number;
  uploaded?: boolean;
  deletedAt?: Date | null;
  createdAt: Date;
}
const lectureSchema = new Schema<ILecture>(
  { courseId: Schema.Types.ObjectId, title: String, order: Number, published: Boolean, status: String, durationSec: Number, uploaded: Boolean, deletedAt: Date },
  { timestamps: true, collection: "lectures", strict: false }
);

const model = <T>(name: string, schema: Schema<T>): Model<T> => (mongoose.models[name] as Model<T>) || mongoose.model<T>(name, schema);

export const CourseModel = model("courses_Course", courseSchema);
export const EnrollmentModel = model("courses_Enrollment", enrollmentSchema);
export const MaterialModel = model("courses_Material", materialSchema);
export const LectureModel = model("courses_Lecture", lectureSchema);
