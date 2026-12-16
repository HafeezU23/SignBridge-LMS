/**
 * Searchable chunks of course material and lesson captions (`material_chunks`).
 * Supports Atlas Vector Search (Gemini 768-dim embeddings) with clean regex keyword fallback.
 */
import mongoose from "mongoose";
import { config, logger } from "../../../../shared/index.js";
import { EMBED_DIMENSIONS, VECTOR_INDEX, type ChunkSource } from "../constants/assistant.js";
import { MaterialChunkModel } from "../models/materialChunk.model.js";
import type { AssistantDeps } from "./ports.js";

const CHUNK_CHARS = 1200;
const OVERLAP_CHARS = 200;
const oid = (id: unknown) => new mongoose.Types.ObjectId(String(id));

export type EmbedderFn = (texts: string[], kind: "document" | "query") => Promise<number[][] | null>;

let testEmbedder: EmbedderFn | null = null;
export const setEmbedderForTests = (fn: EmbedderFn | null): void => {
  testEmbedder = fn;
};

export function chunkText(text: string, size = CHUNK_CHARS, overlap = OVERLAP_CHARS): string[] {
  const clean = text.replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if (!clean) return [];
  const sentences = clean.match(/[^.!?\n]+(?:[.!?]+|\n+|$)/g) ?? [clean];
  const chunks: string[] = [];
  let current = "";
  for (const raw of sentences) {
    const pieces = raw.length > size ? (raw.match(new RegExp(`[\\s\\S]{1,${size}}`, "g")) ?? []) : [raw];
    for (const piece of pieces) {
      if (current && current.length + piece.length > size) {
        chunks.push(current.trim());
        current = current.slice(-overlap).replace(/^\S*\s/, "");
      }
      current += piece;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

export class EmbeddingError extends Error {}
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function embedTexts(texts: string[], kind: "document" | "query"): Promise<number[][] | null> {
  if (testEmbedder) return testEmbedder(texts, kind);
  if (!config.ai.geminiApiKey) return null;
  if (!texts.length) return [];

  const model = `models/${config.ai.geminiEmbedModel}`;
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 100) {
    const batch = texts.slice(i, i + 100);
    for (let attempt = 1; ; attempt++) {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/${model}:batchEmbedContents`, {
        method: "POST",
        headers: { "x-goog-api-key": config.ai.geminiApiKey, "Content-Type": "application/json" },
        body: JSON.stringify({
          requests: batch.map((text) => ({
            model,
            content: { parts: [{ text: text.slice(0, 8000) }] },
            outputDimensionality: EMBED_DIMENSIONS,
            taskType: kind === "query" ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT",
          })),
        }),
        signal: AbortSignal.timeout(30_000),
      });
      if (response.ok) {
        const json = (await response.json()) as { embeddings?: { values?: number[] }[] };
        const vectors = (json.embeddings ?? []).map((e) => e.values ?? []);
        if (vectors.length !== batch.length || vectors.some((v) => v.length !== EMBED_DIMENSIONS)) {
          throw new EmbeddingError("Unexpected embedding response.");
        }
        out.push(...vectors);
        break;
      }
      if ((response.status === 429 || response.status >= 500) && attempt < 4 && kind === "document") {
        await wait(15_000 * attempt);
        continue;
      }
      throw new EmbeddingError(`Embedding failed (${response.status}).`);
    }
  }
  return out;
}

interface ChunkRow {
  courseId: mongoose.Types.ObjectId;
  lessonId: mongoose.Types.ObjectId | null;
  materialId: mongoose.Types.ObjectId | null;
  source: ChunkSource;
  title: string;
  text: string;
  startSec: number | null;
}

export interface MaterialHit {
  source: ChunkSource;
  title: string;
  text: string;
  courseId: string;
  lessonId: string | null;
  materialId: string | null;
  startSec: number | null;
}

const SEARCH_STOP = new Set("the a an and or of to in on for is are was what which who how why when where did does do i me my you about from with this that lesson lecture".split(" "));

export const makeMaterialIndexService = (deps: AssistantDeps) => {
  async function replaceChunks(filter: Record<string, unknown>, rows: ChunkRow[]): Promise<number> {
    const vectors = rows.length ? await embedTexts(rows.map((r) => `${r.title}\n${r.text}`), "document") : [];
    await MaterialChunkModel.deleteMany(filter);
    if (!rows.length) return 0;
    await MaterialChunkModel.insertMany(rows.map((row, i) => ({ ...row, embedding: vectors?.[i] ?? [] })));
    return rows.length;
  }

  const indexMaterial = async (materialId: string): Promise<number> => {
    if (!mongoose.isValidObjectId(materialId)) return 0;
    const material = await deps.courses.assistantMaterialForIndex(materialId);
    if (!material) {
      await MaterialChunkModel.deleteMany({ materialId: oid(materialId) });
      return 0;
    }
    const rows: ChunkRow[] = chunkText(material.text).map((chunk) => ({
      courseId: oid(material.courseId),
      lessonId: material.lessonId ? oid(material.lessonId) : null,
      materialId: oid(material.materialId),
      source: material.source,
      title: material.title,
      text: chunk,
      startSec: null,
    }));
    return replaceChunks({ materialId: oid(materialId) }, rows);
  };

  const indexLessonCaptions = async (lessonId: string): Promise<number> => {
    if (!mongoose.isValidObjectId(lessonId)) return 0;
    const lesson = await deps.lessons.assistantLessonForIndex(lessonId);
    const rows: ChunkRow[] = [];
    if (lesson) {
      let text = "";
      let start: number | null = null;
      const flush = () => {
        if (text.trim()) {
          rows.push({
            courseId: oid(lesson.courseId),
            lessonId: oid(lesson.lessonId),
            materialId: null,
            source: "captions",
            title: lesson.title,
            text: text.trim(),
            startSec: start,
          });
        }
        text = "";
        start = null;
      };
      for (const seg of lesson.segments) {
        if (!seg.text?.trim()) continue;
        start ??= seg.start ?? 0;
        text += `${seg.text.trim()} `;
        if (text.length >= 1000) flush();
      }
      flush();
    }
    return replaceChunks({ lessonId: oid(lessonId), source: "captions" }, rows);
  };

  async function wordSearch(query: string, filter: Record<string, unknown>, limit: number): Promise<ChunkRow[]> {
    const terms = [
      ...new Set(
        query
          .toLowerCase()
          .replace(/[^\p{L}\p{N} ]/gu, " ")
          .split(/\s+/)
          .filter((w) => w.length >= 3 && !SEARCH_STOP.has(w))
      ),
    ].slice(0, 12);
    if (!terms.length) return [];
    const escape = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const rows = await MaterialChunkModel.find({
      ...filter,
      $or: terms.flatMap((w) => [{ text: { $regex: escape(w), $options: "i" } }, { title: { $regex: escape(w), $options: "i" } }]),
    })
      .select("-embedding")
      .limit(300)
      .lean<ChunkRow[]>()
      .exec();
    const score = (r: ChunkRow) => terms.reduce((sum, w) => sum + (`${r.title} ${r.text}`.toLowerCase().includes(w) ? 1 : 0), 0);
    return rows.sort((a, b) => score(b) - score(a)).slice(0, limit);
  }

  const searchMaterial = async (
    query: string,
    scope: { courseIds: string[]; lessonId?: string | null; publishedOnly: boolean; limit?: number }
  ): Promise<MaterialHit[]> => {
    const limit = scope.limit ?? 6;
    if (!scope.courseIds.length || !query.trim()) return [];
    const filter: Record<string, unknown> = { courseId: { $in: scope.courseIds.map(oid) } };
    if (scope.lessonId) filter.lessonId = oid(scope.lessonId);

    let found: ChunkRow[] | null = null;
    try {
      const [vector] = (await embedTexts([query], "query")) ?? [];
      if (vector) {
        found = await MaterialChunkModel.aggregate<ChunkRow>([
          { $vectorSearch: { index: VECTOR_INDEX, path: "embedding", queryVector: vector, numCandidates: 150, limit: limit * 2, filter } },
          { $project: { embedding: 0 } },
        ]);
      }
    } catch (error) {
      logger.warn({ err: error instanceof Error ? error.message : String(error) }, "vector search unavailable, using word search");
    }
    if (!found?.length) found = await wordSearch(query, filter, limit * 2);

    const lessonIds = [...new Set(found.map((c) => c.lessonId).filter(Boolean).map(String))];
    const materialIds = [...new Set(found.map((c) => c.materialId).filter(Boolean).map(String))];
    const [liveLessons, liveMaterials] = await Promise.all([
      deps.lessons.assistantLessonMeta(lessonIds, scope.publishedOnly),
      deps.courses.existingUploadedMaterialIds(materialIds),
    ]);
    const okLessons = new Set(liveLessons.map((l) => l.id));
    const okMaterials = new Set(liveMaterials);

    return found
      .filter((c) => (!c.lessonId || okLessons.has(String(c.lessonId))) && (!c.materialId || okMaterials.has(String(c.materialId))))
      .slice(0, limit)
      .map((c) => ({
        source: c.source,
        title: c.title,
        text: c.text,
        courseId: String(c.courseId),
        lessonId: c.lessonId ? String(c.lessonId) : null,
        materialId: c.materialId ? String(c.materialId) : null,
        startSec: c.startSec ?? null,
      }));
  };

  return Object.freeze({ indexMaterial, indexLessonCaptions, searchMaterial });
};

export type MaterialIndexService = ReturnType<typeof makeMaterialIndexService>;
