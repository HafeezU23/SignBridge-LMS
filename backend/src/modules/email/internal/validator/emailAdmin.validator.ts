/** Same rules as HunarHubApp `shared/schemas/email.ts`, strict (unknown fields refused). */
import { z } from "zod";
import { EMAIL_PROVIDERS, EMAIL_SECURITY, EMAIL_TYPE_KEYS } from "../constants/emailTypes.js";

const objectId = z.string().regex(/^[a-f0-9]{24}$/i, { error: "Unknown id" });
export const idParamsSchema = z.object({ id: objectId }).strict();
export const listQuerySchema = z.object({ q: z.string().trim().max(100).catch(""), page: z.coerce.number().int().min(1).max(100_000).catch(1) });

const accountFields = {
  provider: z.enum(EMAIL_PROVIDERS),
  host: z
    .string()
    .trim()
    .min(3, { error: "Enter the mail server address" })
    .max(200)
    .regex(/^[a-z0-9.-]+$/i, { error: "Enter the mail server address" }),
  port: z.number().int().min(1, { error: "Enter a port from 1 to 65535" }).max(65535, { error: "Enter a port from 1 to 65535" }),
  security: z.enum(EMAIL_SECURITY),
  fromEmail: z.string().trim().toLowerCase().pipe(z.email({ error: "Enter a valid email address" })),
  fromName: z.string().trim().min(1, { error: "Use 1 to 100 characters" }).max(100, { error: "Use 1 to 100 characters" }),
  /** Login name when it is not the email address (SendGrid "apikey", AWS SES username). Empty = the address. */
  username: z.string().trim().max(200).default(""),
};

export const accountCreateSchema = z
  .object({
    ...accountFields,
    password: z.string().trim().min(1, { error: "Enter the password for this account" }).max(500),
    isDefault: z.boolean().default(false),
    isActive: z.boolean().default(true),
    templateIds: z.array(objectId).max(100).default([]),
  })
  .strict();
export type AccountCreateInput = z.output<typeof accountCreateSchema>;

/** Only what changed; a blank password keeps the saved one. */
export const accountUpdateSchema = z
  .object({ ...accountFields, username: z.string().trim().max(200), password: z.string().trim().max(500), isActive: z.boolean() })
  .partial()
  .strict();
export type AccountUpdateInput = z.output<typeof accountUpdateSchema>;

export const accountTemplatesSchema = z.object({ templateIds: z.array(objectId).max(100) }).strict();
export const testSchema = z.object({ to: z.string().trim().toLowerCase().pipe(z.email({ error: "Enter a valid email address" })) }).strict();

const templateName = z.string().trim().min(1, { error: "Give the template a name" }).max(100, { error: "Use 1 to 100 characters" });
const templateSubject = z.string().trim().min(1, { error: "Write a subject" }).max(300, { error: "Use up to 300 characters" });
const templateBody = z.string().min(1, { error: "Write the email" }).max(100_000, { error: "The email is too long" });

export const templateCreateSchema = z
  .object({
    type: z.enum(EMAIL_TYPE_KEYS as [string, ...string[]]),
    name: templateName,
    subject: templateSubject,
    bodyHtml: templateBody,
    senderIds: z.array(objectId).max(20).default([]),
  })
  .strict();
export type TemplateCreateInput = z.output<typeof templateCreateSchema>;

export const templateUpdateSchema = z.object({ name: templateName, subject: templateSubject, bodyHtml: templateBody, senderIds: z.array(objectId).max(20) }).partial().strict();
export type TemplateUpdateInput = z.output<typeof templateUpdateSchema>;

export const draftSchema = z.object({ subject: templateSubject.optional(), bodyHtml: templateBody.optional() }).strict();
export const draftPreviewSchema = z.object({ type: z.enum(EMAIL_TYPE_KEYS as [string, ...string[]]), subject: templateSubject, bodyHtml: templateBody }).strict();
export const templateTestSchema = draftSchema.extend(testSchema.shape).strict();
