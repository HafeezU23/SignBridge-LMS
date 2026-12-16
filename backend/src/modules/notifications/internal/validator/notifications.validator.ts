import { z } from "zod";

const objectId = z.string().regex(/^[a-f0-9]{24}$/i, { error: "Invalid notice id." });

export const markReadSchema = z
  .object({
    ids: z.array(objectId).max(100).optional(),
  })
  .strict();

export type MarkReadInput = z.output<typeof markReadSchema>;
