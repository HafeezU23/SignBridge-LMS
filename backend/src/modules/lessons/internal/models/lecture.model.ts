import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

/**
 * `lectures` (SHARED with HunarHubApp: same fields, so either app plays the other's lessons).
 * One encrypted HLS upload = a version (files under `prefix`, AES-128 key sealed with
 * VIDEO_KEY_MASTER_KEY). Replacing a video adds a version; the old one is marked deleted and purged later.
 */
export interface IVideoVersion {
  version: number;
  prefix: string;
  files: string[];
  keyCipher?: string | null;
  keyIv?: string | null;
  keyTag?: string | null;
  status: "pending" | "ready" | "deleted" | "purged";
  deletedAt?: Date | null;
  createdAt?: Date;
}

/** The ORIGINAL video while it uploads (multipart, resumable) and waits for the worker. */
export interface IVideoSource {
  key: string;
  uploadId?: string | null;
  filename?: string;
  mime?: string;
  sizeBytes?: number;
  partSize?: number;
  status: "uploading" | "uploaded" | "encoded";
  createdAt?: Date;
}

export interface ILesson {
  _id: Types.ObjectId;
  courseId: Types.ObjectId;
  teacherId: Types.ObjectId;
  title: string;
  description?: string;
  order: number;
  published: boolean;
  /** uploading → uploaded → encoding → extracting → transcribing → needs_review | generating_signs → ready | failed. */
  status: string;
  progress?: number;
  error?: string | null;
  uploaded?: boolean;
  sizeBytes?: number;
  durationSec?: number;
  videoMime?: string;
  captionsReviewed?: boolean;
  transcriptId?: Types.ObjectId | null;
  timelineId?: Types.ObjectId | null;
  videoVersions: IVideoVersion[];
  currentVersion: number;
  source?: IVideoSource | null;
  /** Older plain mp4 lessons (before encryption): played only by HunarHubApp. */
  videoKey?: string | null;
  audioKey?: string | null;
  deletedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const versionSchema = new Schema<IVideoVersion>(
  {
    version: { type: Number, required: true },
    prefix: { type: String, required: true },
    files: { type: [String], default: [] },
    keyCipher: { type: String, default: null },
    keyIv: { type: String, default: null },
    keyTag: { type: String, default: null },
    status: { type: String, enum: ["pending", "ready", "deleted", "purged"], default: "pending" },
    deletedAt: { type: Date, default: null },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const sourceSchema = new Schema<IVideoSource>(
  {
    key: { type: String, required: true },
    uploadId: { type: String, default: null },
    filename: String,
    mime: String,
    sizeBytes: Number,
    partSize: Number,
    status: { type: String, enum: ["uploading", "uploaded", "encoded"], default: "uploading" },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const lessonSchema = new Schema<ILesson>(
  {
    courseId: { type: Schema.Types.ObjectId, required: true, index: true },
    teacherId: { type: Schema.Types.ObjectId, required: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, default: "", maxlength: 2000 },
    order: { type: Number, default: 0 },
    published: { type: Boolean, default: false },
    status: { type: String, default: "uploading" },
    progress: { type: Number, default: 0 },
    error: { type: String, default: null },
    uploaded: { type: Boolean, default: false },
    sizeBytes: Number,
    durationSec: Number,
    videoMime: String,
    captionsReviewed: { type: Boolean, default: false },
    transcriptId: { type: Schema.Types.ObjectId, default: null },
    timelineId: { type: Schema.Types.ObjectId, default: null },
    videoVersions: { type: [versionSchema], default: [] },
    currentVersion: { type: Number, default: 0 },
    source: { type: sourceSchema, default: null },
    videoKey: String,
    audioKey: String,
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "lectures", strict: false }
);

export type LessonDoc = HydratedDocument<ILesson>;
export const LessonModel = (mongoose.models.lessons_Lesson as Model<ILesson>) || mongoose.model<ILesson>("lessons_Lesson", lessonSchema);
