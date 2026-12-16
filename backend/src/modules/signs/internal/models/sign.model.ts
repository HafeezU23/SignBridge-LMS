/**
 * Shared sign collections with HunarHubApp (`signs`, `sign_packs`, `sign_timelines`), `strict: false`.
 */
import mongoose, { Schema, type Model, type Types } from "mongoose";
import { FEATURE_LAYOUT } from "../constants/signs.js";

export interface ISign {
  _id: Types.ObjectId;
  word: string;
  displayWord: string;
  gloss?: string;
  source: "real_clip" | "generated" | "contributed";
  quality: "good" | "rough";
  signer?: string;
  packVersion: string;
  featureLayout: string;
  frames?: number;
  fps?: number;
  aspect?: number;
  data?: Buffer;
  placeholder?: boolean;
  contributionId?: Types.ObjectId | null;
}

const signSchema = new Schema<ISign>(
  {
    word: { type: String, required: true, lowercase: true, trim: true },
    displayWord: { type: String, required: true },
    gloss: String,
    source: { type: String, required: true },
    quality: { type: String, default: "rough" },
    signer: String,
    packVersion: { type: String, required: true },
    featureLayout: { type: String, default: FEATURE_LAYOUT },
    frames: Number,
    fps: Number,
    aspect: { type: Number, default: 1.333 },
    data: { type: Buffer, select: false },
    placeholder: { type: Boolean, default: false },
    contributionId: { type: Schema.Types.ObjectId, default: null },
  },
  { timestamps: true, collection: "signs", strict: false }
);
signSchema.index({ word: 1, packVersion: 1 }, { unique: true });
signSchema.index({ packVersion: 1, word: 1 });
signSchema.index({ contributionId: 1 }, { sparse: true });

export interface ISignPackStats {
  signs: number;
  letters: number;
  refused: number;
  examples: string[];
  generatorUsed?: boolean;
  generatorCheck?: number | null;
}

export interface ISignPack {
  _id: Types.ObjectId;
  version: string;
  name: string;
  labelsCount: number;
  importedBy?: Types.ObjectId;
  manifest: Record<string, unknown>;
  status: "checking" | "ready" | "failed";
  error?: string | null;
  fileKey?: string | null;
  sizeBytes?: number;
  language?: string | null;
  stats?: ISignPackStats | null;
  createdAt: Date;
  updatedAt: Date;
}

const signPackSchema = new Schema<ISignPack>(
  {
    version: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    labelsCount: { type: Number, default: 0 },
    importedBy: Schema.Types.ObjectId,
    manifest: { type: Schema.Types.Mixed, required: true },
    status: { type: String, enum: ["checking", "ready", "failed"], default: "checking" },
    error: { type: String, default: null },
    fileKey: { type: String, default: null },
    sizeBytes: Number,
    language: { type: String, default: null },
    stats: {
      type: { signs: Number, letters: Number, refused: Number, examples: [String], generatorUsed: Boolean, generatorCheck: Number },
      default: null,
      _id: false,
    },
  },
  { timestamps: true, collection: "sign_packs", strict: false }
);

export interface ITimelineItem {
  word: string;
  start: number;
  end: number;
  signId: string | null;
  provider: string | null;
}

export interface ISignTimeline {
  _id: Types.ObjectId;
  lectureId: Types.ObjectId;
  transcriptVersion?: number;
  signLibraryVersion?: string;
  items: ITimelineItem[];
  missingWords: { word: string; count: number }[];
  createdAt: Date;
  updatedAt: Date;
}

const timelineItemSchema = new Schema<ITimelineItem>(
  {
    word: { type: String, required: true },
    start: { type: Number, required: true },
    end: { type: Number, required: true },
    signId: { type: String, default: null },
    provider: { type: String, default: null },
  },
  { _id: false }
);

const signTimelineSchema = new Schema<ISignTimeline>(
  {
    lectureId: { type: Schema.Types.ObjectId, required: true, index: true },
    transcriptVersion: Number,
    signLibraryVersion: String,
    items: { type: [timelineItemSchema], default: [] },
    missingWords: { type: [{ word: String, count: Number, _id: false }], default: [] },
  },
  { timestamps: true, collection: "sign_timelines", strict: false }
);

export interface ISignContribution {
  _id: Types.ObjectId;
  word: string;
  teacherId: Types.ObjectId;
  lectureId?: Types.ObjectId | null;
  featureLayout: string;
  frames: number;
  fps: number;
  aspect: number;
  data: Buffer;
  status: "pending" | "approved" | "rejected";
  approvedWord?: string | null;
  reviewNote?: string | null;
  reviewedBy?: Types.ObjectId | null;
  reviewedAt?: Date | null;
  consentAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const signContributionSchema = new Schema<ISignContribution>(
  {
    word: { type: String, required: true, lowercase: true, trim: true },
    teacherId: { type: Schema.Types.ObjectId, required: true },
    lectureId: { type: Schema.Types.ObjectId, default: null },
    featureLayout: { type: String, default: FEATURE_LAYOUT },
    frames: { type: Number, required: true },
    fps: { type: Number, required: true },
    aspect: { type: Number, default: 1.333 },
    data: { type: Buffer, required: true, select: false },
    status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending" },
    approvedWord: { type: String, default: null },
    reviewNote: { type: String, default: null },
    reviewedBy: { type: Schema.Types.ObjectId, default: null },
    reviewedAt: { type: Date, default: null },
    consentAt: { type: Date, required: true },
  },
  { timestamps: true, collection: "sign_contributions", strict: false }
);
signContributionSchema.index({ status: 1, createdAt: 1 });
signContributionSchema.index({ teacherId: 1, createdAt: -1 });
signContributionSchema.index({ word: 1, status: 1 });

const model = <T>(name: string, schema: Schema<T>): Model<T> => (mongoose.models[name] as Model<T>) || mongoose.model<T>(name, schema);

export const SignModel = model("signs_Sign", signSchema);
export const SignPackModel = model("signs_SignPack", signPackSchema);
export const SignTimelineModel = model("signs_SignTimeline", signTimelineSchema);
export const SignContributionModel = model("signs_SignContribution", signContributionSchema);
