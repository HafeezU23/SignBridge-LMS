import { z } from "zod";
import { SUPPORT_MESSAGE_MAX, SUPPORT_MESSAGE_MIN, SUPPORT_REPLY_MAX, SUPPORT_SUBJECT_MAX, SUPPORT_TOPICS } from "../constants/support.js";

const objectId = z.string().regex(/^[a-f0-9]{24}$/i, { error: "Not found." });

export const idParamsSchema = z.object({ id: objectId }).strict();

export const supportContactSchema = z
  .object({
    topic: z.enum(SUPPORT_TOPICS, { error: "Choose a topic." }),
    subject: z
      .string()
      .trim()
      .min(5, { error: "Write a short title (at least 5 letters)." })
      .max(SUPPORT_SUBJECT_MAX, { error: `Keep the title under ${SUPPORT_SUBJECT_MAX} letters.` }),
    message: z
      .string()
      .trim()
      .min(SUPPORT_MESSAGE_MIN, { error: `Tell us a little more (at least ${SUPPORT_MESSAGE_MIN} letters).` })
      .max(SUPPORT_MESSAGE_MAX, { error: `Keep the message under ${SUPPORT_MESSAGE_MAX} letters.` }),
  })
  .strict();
export type SupportContactInput = z.output<typeof supportContactSchema>;

export const supportReplySchema = z
  .object({
    message: z.string().trim().min(2, { error: "Write your answer." }).max(SUPPORT_REPLY_MAX),
    close: z.boolean().default(true),
  })
  .strict();
export type SupportReplyInput = z.output<typeof supportReplySchema>;

export const supportStatusSchema = z.object({ status: z.enum(["open", "closed"]) }).strict();

export const supportListQuerySchema = z.object({
  status: z.enum(["open", "closed", "all"]).catch("open"),
  q: z.string().max(100).catch(""),
  page: z.coerce.number().int().min(1).max(100_000).catch(1),
});
