import { MATERIAL_FILE_TYPES, type MaterialMime } from "../constants/courses.js";
import type { IMaterial } from "../models/course.model.js";

const str = (v: unknown) => String(v);

/** What the apps show for one material (never storage keys). */
export const materialView = (m: Partial<IMaterial> & { _id: unknown; courseId: unknown; title: string }) => {
  const source = (m.source ?? "file") as "file" | "link" | "note";
  const type = m.mime ? MATERIAL_FILE_TYPES[m.mime as MaterialMime] : undefined;
  return {
    id: str(m._id),
    courseId: str(m.courseId),
    lectureId: m.lectureId ? str(m.lectureId) : null,
    source,
    /** pdf, word, slides, spreadsheet, audio, video, image, archive, notes, link. */
    kind: source === "link" ? "link" : source === "note" ? "notes" : (type?.kind ?? "archive"),
    title: m.title,
    filename: m.filename ?? null,
    sizeBytes: m.sizeBytes ?? null,
    url: source === "link" ? (m.url ?? null) : null,
    body: source === "note" ? (m.body ?? "") : null,
    readAloud: source === "note" ? "ready" : (m.audioStatus ?? "none"),
    pageCount: m.pageCount ?? null,
    createdAt: m.createdAt ? new Date(m.createdAt).toISOString() : null,
  };
};
export type MaterialView = ReturnType<typeof materialView>;
