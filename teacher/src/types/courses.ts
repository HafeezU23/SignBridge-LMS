/** Shapes the courses API returns (backend `modules/courses`). */
export type Category = "design" | "code" | "business" | "data";
export type Level = "Beginner" | "Intermediate" | "Expert";
export type MaterialKind = "pdf" | "word" | "slides" | "spreadsheet" | "audio" | "video" | "image" | "archive" | "notes" | "link";

export interface Material {
  id: string;
  courseId: string;
  lectureId: string | null;
  source: "file" | "link" | "note";
  kind: MaterialKind;
  title: string;
  filename: string | null;
  sizeBytes: number | null;
  url: string | null;
  body: string | null;
  readAloud?: string;
  pageCount?: number | null;
  createdAt: string | null;
}

export interface Lesson {
  id: string;
  title: string;
  order: number;
  published: boolean;
  status: string;
  durationSec: number | null;
}

export interface CourseFields {
  title: string;
  description: string;
  category: Category;
  level: Level;
  suitableFor: string[];
}

export interface CourseBase extends CourseFields {
  id: string;
  summary: string;
  createdAt: string;
}
