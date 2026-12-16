import { z } from "zod";
import { LESSON_BATCH_MAX, VIDEO_MIMES } from "../constants/lessons.js";

const objectId = z.string().regex(/^[a-f0-9]{24}$/i, { error: "Not found." });
export const idParamsSchema = z.object({ id: objectId }).strict();
export const keyQuerySchema = z.object({ v: z.coerce.number().int().min(1).max(10_000) });

const title = z.string().trim().min(3, { error: "Use at least 3 characters." }).max(200, { error: "Use at most 200 characters." });
const video = {
  filename: z.string().trim().min(1).max(255),
  size: z.number().int().positive({ error: "This file is empty." }),
  mime: z.enum(VIDEO_MIMES, { error: "Choose an MP4, WebM, MOV or MKV video." }),
};

/** "Add lessons": 1-20 videos, each becomes a draft lesson at once. */
export const lessonBatchSchema = z
  .object({
    videos: z
      .array(z.object({ ...video, title, description: z.string().trim().max(2000).default("") }).strict())
      .min(1, { error: "Choose at least one video." })
      .max(LESSON_BATCH_MAX, { error: `Choose at most ${LESSON_BATCH_MAX} videos at a time.` }),
  })
  .strict();
export type LessonBatchInput = z.output<typeof lessonBatchSchema>;

/** Replace a lesson's video. */
export const lessonSourceSchema = z.object(video).strict();
export type LessonSourceInput = z.output<typeof lessonSourceSchema>;

export const lessonUpdateSchema = z
  .object({
    title,
    description: z.string().trim().max(2000, { error: "Use at most 2,000 characters." }),
    published: z.boolean(),
    skipReview: z.boolean(),
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { error: "Nothing to change." });
export type LessonUpdateInput = z.output<typeof lessonUpdateSchema>;

export const captionsUpdateSchema = z
  .object({
    segments: z
      .array(
        z
          .object({
            start: z.number().min(0).max(24 * 3600),
            end: z.number().min(0).max(24 * 3600),
            text: z.string().trim().min(1, { error: "Caption lines cannot be empty." }).max(1000, { error: "Use at most 1,000 characters per line." }),
          })
          .strict()
      )
      .min(1, { error: "Keep at least one caption line." })
      .max(5000),
  })
  .strict();
export type CaptionsUpdateInput = z.output<typeof captionsUpdateSchema>;

export const lessonOrderSchema = z.object({ ids: z.array(objectId).min(1).max(500) }).strict();

export const progressSchema = z
  .object({
    positionSec: z.number().min(0).max(24 * 3600),
    completed: z.boolean().optional(),
    /** Seconds watched since the last save (study time); at most a few minutes per save. */
    watchedSec: z.number().min(0).max(600).optional(),
  })
  .strict();
