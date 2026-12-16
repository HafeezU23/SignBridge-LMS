import type { Category, Level, MaterialKind } from "@/types/courses";

export const CATEGORY_LABEL: Record<Category, string> = { design: "Design", code: "Code", business: "Business", data: "Data" };
export const CATEGORIES = Object.keys(CATEGORY_LABEL) as Category[];
export const LEVELS: Level[] = ["Beginner", "Intermediate", "Expert"];

export const KIND_LABEL: Record<MaterialKind, string> = {
  pdf: "PDF",
  word: "Word",
  slides: "Slides",
  spreadsheet: "Spreadsheet",
  audio: "Audio",
  video: "Video",
  image: "Picture",
  archive: "Zip file",
  notes: "Note",
  link: "Link",
};

export function fileSize(bytes: number | null | undefined): string {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
