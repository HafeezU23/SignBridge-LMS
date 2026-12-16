import { z } from "zod";
import { ACTIVITY_RANGES, ACTIVITY_WHO } from "../constants/activity.js";

/** A day "2026-11-13"; anything else is ignored (filters come from a URL). */
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().catch(undefined);

/** Lenient on purpose (like HunarHubApp): a bad filter value falls back instead of failing the page. */
export const activityQuerySchema = z.object({
  who: z.enum(ACTIVITY_WHO).catch("all"),
  range: z.enum(ACTIVITY_RANGES).catch("all"),
  from: day,
  to: day,
  q: z.string().trim().max(100).catch(""),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});
export type ActivityQuery = z.infer<typeof activityQuerySchema>;
