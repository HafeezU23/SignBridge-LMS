import { z } from "zod";
import { ASSISTANT_PAGES } from "../constants/assistant.js";

const id = z.string().trim().min(1).max(64);
const title = z.string().trim().min(1).max(200);

export const assistantLectureSchema = z
  .object({
    id,
    title,
    completed: z.boolean(),
    positionSec: z.number().min(0).max(24 * 3600).default(0),
    durationSec: z.number().min(0).max(24 * 3600).default(0),
    lastSeen: z.number().min(0).default(0),
    available: z.boolean().default(true),
  })
  .strict();

export const assistantContextSchema = z
  .object({
    courses: z
      .array(
        z
          .object({
            id,
            title,
            lectures: z.array(assistantLectureSchema).max(200),
          })
          .strict()
      )
      .max(50),
    documents: z
      .array(
        z
          .object({
            id,
            title,
            courseTitle: z.string().max(200).default(""),
          })
          .strict()
      )
      .max(200)
      .default([]),
  })
  .strict();

export const assistantAskSchema = z
  .object({
    text: z.string().trim().min(1, { error: "Type or say something first." }).max(500, { error: "Keep it under 500 characters." }),
    place: z
      .object({
        page: z.enum(ASSISTANT_PAGES),
        courseId: id.optional(),
        lectureId: id.optional(),
      })
      .strict(),
    context: assistantContextSchema,
    history: z
      .array(
        z
          .object({
            from: z.enum(["you", "assistant"]),
            text: z.string().trim().min(1).max(1500),
          })
          .strict()
      )
      .max(8)
      .default([]),
    mode: z.enum(["voice", "chat"]).default("chat"),
  })
  .strict();

export type AssistantAskInput = z.output<typeof assistantAskSchema>;

export const assistantSpeakSchema = z
  .object({
    text: z.string().trim().min(1).max(600),
    rate: z.number().min(0.5).max(2).optional(),
  })
  .strict();

export type AssistantSpeakInput = z.output<typeof assistantSpeakSchema>;
