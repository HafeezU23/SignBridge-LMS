import { z } from "zod";

/** Only settings that something really uses (no "coming soon" values). Same keys as HunarHubApp. */
export const DEFAULT_SETTINGS = { maxUploadMB: 1024, maxMaterialMB: 50 } as const;
export type PlatformSettings = { maxUploadMB: number; maxMaterialMB: number };

export const settingsSchema = z
  .object({
    maxUploadMB: z.number({ error: "Enter a number." }).int({ error: "Enter a whole number." }).min(10, { error: "At least 10 MB." }).max(5000, { error: "At most 5,000 MB." }),
    maxMaterialMB: z.number({ error: "Enter a number." }).int({ error: "Enter a whole number." }).min(1, { error: "At least 1 MB." }).max(500, { error: "At most 500 MB." }),
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { error: "Nothing to change." });

export const JOB_STATUSES = ["pending", "processing", "done", "failed"] as const;
export const jobsQuerySchema = z.object({
  status: z.enum([...JOB_STATUSES, "all"]).catch("all"),
  page: z.coerce.number().int().min(1).max(100_000).catch(1),
});
export const idParamsSchema = z.object({ id: z.string().regex(/^[a-f0-9]{24}$/i, { error: "Not found." }) }).strict();
