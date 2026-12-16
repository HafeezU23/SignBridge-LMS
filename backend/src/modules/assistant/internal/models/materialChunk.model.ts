import mongoose, { Schema, type Model, type Types } from "mongoose";
import { CHUNK_SOURCES, type ChunkSource } from "../constants/assistant.js";

export interface IMaterialChunk {
  _id: Types.ObjectId;
  courseId: Types.ObjectId;
  lessonId: Types.ObjectId | null;
  materialId: Types.ObjectId | null;
  source: ChunkSource;
  title: string;
  text: string;
  startSec: number | null;
  embedding: number[];
  createdAt: Date;
  updatedAt: Date;
}

/** Shared `material_chunks` collection with HunarHubApp (`strict: false`). */
const materialChunkSchema = new Schema<IMaterialChunk>(
  {
    courseId: { type: Schema.Types.ObjectId, required: true, index: true },
    lessonId: { type: Schema.Types.ObjectId, default: null },
    materialId: { type: Schema.Types.ObjectId, default: null, index: true },
    source: { type: String, enum: CHUNK_SOURCES, required: true },
    title: { type: String, required: true },
    text: { type: String, required: true },
    startSec: { type: Number, default: null },
    embedding: { type: [Number], default: [] },
  },
  { timestamps: true, collection: "material_chunks", strict: false }
);
materialChunkSchema.index({ lessonId: 1, source: 1 });

export const MaterialChunkModel =
  (mongoose.models.assistant_MaterialChunk as Model<IMaterialChunk>) ||
  mongoose.model<IMaterialChunk>("assistant_MaterialChunk", materialChunkSchema);
