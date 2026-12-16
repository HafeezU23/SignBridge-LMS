/** Same values as HunarHubApp `shared/constants.ts` (shared collections). */
export const COURSE_CATEGORIES = ["design", "code", "business", "data"] as const;
export const COURSE_LEVELS = ["Beginner", "Intermediate", "Expert"] as const;
export const MATERIAL_SOURCES = ["file", "link", "note"] as const;

/** Every file a teacher may attach: mime -> extension and the kind the app shows. */
export const MATERIAL_FILE_TYPES = {
  "application/pdf": { ext: "pdf", kind: "pdf" },
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": { ext: "docx", kind: "word" },
  "application/msword": { ext: "doc", kind: "word" },
  "text/plain": { ext: "txt", kind: "notes" },
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": { ext: "pptx", kind: "slides" },
  "application/vnd.ms-powerpoint": { ext: "ppt", kind: "slides" },
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": { ext: "xlsx", kind: "spreadsheet" },
  "application/vnd.ms-excel": { ext: "xls", kind: "spreadsheet" },
  "text/csv": { ext: "csv", kind: "spreadsheet" },
  "audio/mpeg": { ext: "mp3", kind: "audio" },
  "audio/mp4": { ext: "m4a", kind: "audio" },
  "audio/wav": { ext: "wav", kind: "audio" },
  "video/mp4": { ext: "mp4", kind: "video" },
  "video/webm": { ext: "webm", kind: "video" },
  "image/jpeg": { ext: "jpg", kind: "image" },
  "image/png": { ext: "png", kind: "image" },
  "image/webp": { ext: "webp", kind: "image" },
  "application/zip": { ext: "zip", kind: "archive" },
} as const;
export type MaterialMime = keyof typeof MATERIAL_FILE_TYPES;
export const MATERIAL_MIMES = Object.keys(MATERIAL_FILE_TYPES) as [MaterialMime, ...MaterialMime[]];

/** PDF, Word (.docx) and text get their text read aloud (phase 6, the worker extracts it). */
export const READABLE_MIMES: readonly string[] = ["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "text/plain"];

export const JOB_EXTRACT_DOCUMENT = "courses.extract_document";

export const LINK_SECONDS = 15 * 60;
