import { z } from "zod";
import { MAX_CONTRIBUTION_FRAMES, MIN_CONTRIBUTION_FRAMES } from "../constants/signs.js";
import { normaliseSignWord } from "../utils/signTrack.js";

const OBJECT_ID = /^[a-f0-9]{24}$/i;
const WORD_CHARS = /^[\p{L}\p{N}' -]+$/u;
const validWord = (raw: string) => {
  const w = normaliseSignWord(raw);
  return w.length >= 1 && WORD_CHARS.test(w);
};

export const idParamsSchema = z.object({ id: z.string().regex(OBJECT_ID, { error: "Not found." }) }).strict();

export const signContributionInputSchema = z
  .object({
    word: z.string().trim().min(1).max(80).refine(validWord, { error: "Use plain words or letters." }),
    lectureId: z.string().regex(OBJECT_ID, { error: "Lesson not found." }).optional(),
    frames: z.number().int().min(MIN_CONTRIBUTION_FRAMES).max(MAX_CONTRIBUTION_FRAMES),
    fps: z.number().min(5).max(60),
    aspect: z.number().min(0.4).max(3).optional(),
    data: z.string().min(4).max(1_000_000),
    consent: z.literal(true, { error: "Please confirm you agree to share this avatar sign movement." }),
  })
  .strict();

export const signReviewSchema = z
  .object({
    decision: z.enum(["approve", "reject"]),
    word: z.string().trim().min(1).max(80).refine(validWord, { error: "Use plain words or letters." }).optional(),
    note: z.string().trim().max(400).optional(),
  })
  .strict();

export const recordingsQuerySchema = z
  .object({
    status: z.enum(["pending", "approved", "rejected", "all"]).optional(),
    word: z.string().trim().max(80).optional(),
  })
  .strict();

export const exportQuerySchema = z
  .object({
    includePending: z.enum(["true", "false"]).optional(),
  })
  .strict();

export type SignContributionInput = z.output<typeof signContributionInputSchema>;
export type SignReviewInput = z.output<typeof signReviewSchema>;
export type RecordingsQuery = z.output<typeof recordingsQuerySchema>;
export type ExportQuery = z.output<typeof exportQuerySchema>;
