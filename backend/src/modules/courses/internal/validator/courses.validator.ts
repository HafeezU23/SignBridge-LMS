/** Same rules as HunarHubApp `shared/schemas/lms.ts`; strict (unknown fields refused). */
import { z } from "zod";
import { COURSE_CATEGORIES, COURSE_LEVELS, MATERIAL_MIMES } from "../constants/courses.js";

const objectId = z.string().regex(/^[a-f0-9]{24}$/i, { error: "Not found." });
export const idParamsSchema = z.object({ id: objectId }).strict();
export const studentParamsSchema = z.object({ id: objectId, studentId: objectId }).strict();
export const pageQuerySchema = z.object({ q: z.string().trim().max(100).catch(""), page: z.coerce.number().int().min(1).max(100_000).catch(1) });

const courseFields = {
  title: z.string().trim().min(3, { error: "Use at least 3 characters." }).max(200, { error: "Use at most 200 characters." }),
  description: z.string().trim().max(5000, { error: "Use at most 5,000 characters." }),
  category: z.enum(COURSE_CATEGORIES, { error: "Choose a subject." }),
  level: z.enum(COURSE_LEVELS, { error: "Choose a level." }),
  /** "This course suits": short lines, e.g. "Complete beginners". */
  suitableFor: z.array(z.string().trim().min(2, { error: "Use at least 2 characters." }).max(120)).max(6, { error: "Use at most 6 lines." }),
};

export const courseCreateSchema = z
  .object({
    ...courseFields,
    description: courseFields.description.default(""),
    category: courseFields.category.default("code"),
    level: courseFields.level.default("Beginner"),
    suitableFor: courseFields.suitableFor.default([]),
  })
  .strict();
export type CourseCreateInput = z.output<typeof courseCreateSchema>;

export const courseUpdateSchema = z.object(courseFields).partial().strict();
export type CourseUpdateInput = z.output<typeof courseUpdateSchema>;

export const enrolSchema = z.object({ email: z.string().trim().toLowerCase().pipe(z.email({ error: "Enter a valid email address." })) }).strict();

const title = z.string().trim().min(3, { error: "Use at least 3 characters." }).max(200, { error: "Use at most 200 characters." });
const lectureId = objectId.nullable().default(null);
const fileFields = {
  filename: z.string().trim().min(1).max(255),
  size: z.number().int().positive(),
  mime: z.enum(MATERIAL_MIMES, { error: "This kind of file cannot be added." }),
};
const webUrl = z.url({ protocol: /^https?$/, error: "Use a web address that starts with https://" }).max(2000);

export const materialUploadSchema = z.object({ title, lectureId, ...fileFields }).strict();
export const materialLinkSchema = z.object({ title, lectureId, url: webUrl }).strict();
export const materialNoteSchema = z.object({ title, lectureId, body: z.string().trim().min(1, { error: "Write the note." }).max(20000, { error: "Use at most 20,000 characters." }) }).strict();
export const materialUpdateSchema = z
  .object({ title, lectureId: objectId.nullable(), url: webUrl, body: z.string().trim().min(1, { error: "Write the note." }).max(20000) })
  .partial()
  .strict();
export const materialReplaceSchema = z.object(fileFields).strict();

export type MaterialUploadInput = z.output<typeof materialUploadSchema>;
export type MaterialLinkInput = z.output<typeof materialLinkSchema>;
export type MaterialNoteInput = z.output<typeof materialNoteSchema>;
export type MaterialUpdateInput = z.output<typeof materialUpdateSchema>;
export type MaterialReplaceInput = z.output<typeof materialReplaceSchema>;
