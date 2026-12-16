import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

export interface ITranscriptWord {
  w: string;
  start: number;
  end: number;
}

export interface ITranscriptSegment {
  start: number;
  end: number;
  text: string;
  words: ITranscriptWord[];
}

export type TranscriptSource = "groq" | "mock" | "teacher_edited";

export interface ITranscript {
  _id: Types.ObjectId;
  lectureId: Types.ObjectId;
  language: string;
  segments: ITranscriptSegment[];
  source: TranscriptSource;
  version: number;
  vttKey?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const wordSchema = new Schema<ITranscriptWord>({ w: String, start: Number, end: Number }, { _id: false });
const segmentSchema = new Schema<ITranscriptSegment>(
  { start: Number, end: Number, text: String, words: { type: [wordSchema], default: [] } },
  { _id: false }
);

/** `transcripts` (SHARED with HunarHubApp): versioned speech-to-text / teacher-edited captions per lesson. */
const transcriptSchema = new Schema<ITranscript>(
  {
    lectureId: { type: Schema.Types.ObjectId, required: true, index: true },
    language: { type: String, default: "en" },
    segments: { type: [segmentSchema], default: [] },
    source: { type: String, enum: ["groq", "mock", "teacher_edited"], required: true },
    version: { type: Number, default: 1 },
    vttKey: { type: String, default: null },
  },
  { timestamps: true, collection: "transcripts", strict: false }
);

export type TranscriptDoc = HydratedDocument<ITranscript>;
export const TranscriptModel = (mongoose.models.lessons_Transcript as Model<ITranscript>) || mongoose.model<ITranscript>("lessons_Transcript", transcriptSchema);
