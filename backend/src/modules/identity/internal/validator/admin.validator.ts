/** Admin website: students, teachers and admins (same rules as HunarHubApp `shared/schemas/auth.ts`). */
import { z } from "zod";
import { ADMIN_PERMISSIONS, DISABILITIES, USER_STATUSES } from "../constants/identity.js";
import { newPassword } from "./auth.validator.js";

const email = z.email({ error: "Enter a valid email address." }).max(254).transform((v) => v.trim().toLowerCase());
const name = z.string().trim().min(2, { error: "Enter the full name." }).max(120, { error: "That name is too long." });
const reason = z
  .string()
  .trim()
  .min(3, { error: "Write a short reason (the person sees it)." })
  .max(1000, { error: "Keep the reason under 1000 characters." });
const objectId = z.string().regex(/^[a-f0-9]{24}$/i, { error: "Not found." });
const page = z.coerce.number().int().min(1).max(100_000).catch(1);
const q = z.string().trim().max(100).catch("");

export const idParamsSchema = z.object({ id: objectId }).strict();

export const userListQuerySchema = z.object({
  role: z.enum(["student", "teacher"]).catch("student"),
  status: z.enum(USER_STATUSES).optional().catch(undefined),
  q,
  page,
});
export type UserListQuery = z.infer<typeof userListQuerySchema>;

/** Admin makes a ready account; the person must choose their own password at first sign-in. */
export const userCreateSchema = z
  .object({
    role: z.enum(["student", "teacher"]),
    name,
    email,
    password: newPassword,
    disability: z.array(z.enum(DISABILITIES)).max(5).default(["none"]),
    institution: z.string().trim().max(200, { error: "That name is too long." }).default(""),
  })
  .strict()
  .check((ctx) => {
    if (ctx.value.role === "teacher" && ctx.value.institution.length < 2) {
      ctx.issues.push({ code: "custom", input: ctx.value.institution, path: ["institution"], message: "Write the teacher's school, college or organisation." });
    }
    if (ctx.value.role === "student" && ctx.value.disability.length === 0) {
      ctx.issues.push({ code: "custom", input: ctx.value.disability, path: ["disability"], message: 'Choose at least one, or "None of these".' });
    }
  })
  .transform((data) => {
    const real = data.disability.filter((d) => d !== "none");
    return { ...data, disability: data.role === "student" && real.length ? real : ["none" as const] };
  });
export type UserCreateInput = z.output<typeof userCreateSchema>;

export const moderationSchema = z.object({ action: z.enum(["warn", "suspend", "restore"]), reason }).strict();
export type ModerationInput = z.infer<typeof moderationSchema>;

/** New email and/or new (default) password. At least one. */
export const credentialsSchema = z
  .object({ email: email.optional(), password: newPassword.optional(), reason })
  .strict()
  .check((ctx) => {
    if (!ctx.value.email && !ctx.value.password) {
      ctx.issues.push({ code: "custom", input: ctx.value, path: ["email"], message: "Enter a new email, a new password, or both." });
    }
  });
export type CredentialsInput = z.infer<typeof credentialsSchema>;

export const adminListQuerySchema = z.object({ q, page });

const permissions = z.array(z.enum(ADMIN_PERMISSIONS)).min(1, { error: "Choose at least one section." }).max(ADMIN_PERMISSIONS.length);

export const adminCreateSchema = z.object({ name, email, password: newPassword, permissions }).strict();
export type AdminCreateInput = z.infer<typeof adminCreateSchema>;

export const adminUpdateSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("permissions"), permissions }).strict(),
  z.object({ action: z.literal("suspend"), reason }).strict(),
  z.object({ action: z.literal("restore"), reason }).strict(),
]);
export type AdminUpdateInput = z.infer<typeof adminUpdateSchema>;

/** Delete a student or teacher: the reason is emailed; the admin types the email to confirm. */
export const userDeleteSchema = z.object({ reason, confirmEmail: z.string().trim().toLowerCase().max(254) }).strict();
export type UserDeleteInput = z.infer<typeof userDeleteSchema>;
