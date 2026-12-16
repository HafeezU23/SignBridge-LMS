export const ASSISTANT_PAGES = [
  "dashboard",
  "my-courses",
  "report",
  "certificates",
  "manage-courses",
  "students",
  "calendar",
  "help",
  "settings",
] as const;
export type AssistantPage = (typeof ASSISTANT_PAGES)[number];

export const MEDIA_COMMANDS = [
  "play",
  "pause",
  "rewind",
  "forward",
  "faster",
  "slower",
  "captions_on",
  "captions_off",
  "restart",
  "fullscreen",
] as const;
export type MediaCommand = (typeof MEDIA_COMMANDS)[number];

export const CHUNK_SOURCES = ["file", "note", "link", "captions"] as const;
export type ChunkSource = (typeof CHUNK_SOURCES)[number];

export const MAX_AUDIO_BYTES = 3 * 1024 * 1024;
export const VECTOR_INDEX = "material_chunks_vector";
export const EMBED_DIMENSIONS = 768;

export const JOB_INDEX_MATERIAL = "assistant.index_material";
export const JOB_INDEX_CAPTIONS = "assistant.index_captions";

export type AssistantAction =
  | { type: "go"; page: AssistantPage }
  | { type: "open_course"; courseId: string }
  | { type: "play_lecture"; courseId: string; lectureId: string }
  | { type: "open_document"; documentId: string }
  | { type: "media"; command: MediaCommand }
  | { type: "sign_out" };

export interface LectureInfo {
  id: string;
  title: string;
  number: number;
  total: number;
  completed: boolean;
  positionSec: number;
  durationSec: number;
  lastSeen: number;
  available: boolean;
}

export interface CourseInfo {
  id: string;
  title: string;
  lectures: LectureInfo[];
}

export interface DocumentInfo {
  id: string;
  title: string;
  courseTitle: string;
}

export interface StudentContext {
  courses: CourseInfo[];
  documents: DocumentInfo[];
}

export interface AssistantPlace {
  page: AssistantPage;
  courseId?: string;
  lectureId?: string;
}

export interface AssistantReply {
  say: string;
  action?: AssistantAction;
  via: "rules" | "ai" | "none";
}

export const clockTime = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}` : `${m}:${String(rem).padStart(2, "0")}`;
};
