/**
 * Admin website: students and teachers (Moodle style, owner 2026-12-10). The admin makes the account
 * with a default password and hands it over; the person must choose their own at first sign-in
 * (`mustChangePassword`). Warn / suspend / restore always carry a reason the person is emailed.
 * Deleting an account comes with the courses module (it must also remove courses and enrolments).
 */
import mongoose, { type Types } from "mongoose";
import { config } from "../../../../shared/config/index.js";
import { badRequest, conflict, notFound } from "../../../../shared/errors/index.js";
import { cleanSearch } from "../../../../shared/db/index.js";
import { defaultPreferencesFor } from "../constants/preferences.js";
import { adminRepository } from "../repository/adminRepository.js";
import { deviceRepository } from "../repository/deviceRepository.js";
import { sessionRepository } from "../repository/sessionRepository.js";
import { OtpModel } from "../models/otp.model.js";
import { hashPassword } from "../utils/password.js";
import { SessionModel } from "../models/session.model.js";
import { SignInTicketModel } from "../models/signInTicket.model.js";
import type { CredentialsInput, ModerationInput, UserCreateInput, UserDeleteInput, UserListQuery } from "../validator/admin.validator.js";
import { getIdentityMailer, getIdentityUserData, logEvent } from "./ports.js";

const iso = (d?: Date | null) => (d ? new Date(d).toISOString() : null);
const TEMPLATE = { warn: "account_warned", suspend: "account_suspended", restore: "account_restored" } as const;

export const makeAdminUsersService = () => {
  const list = async (query: UserListQuery) => {
    const page = await adminRepository.listUsers(query);
    return {
      ...page,
      q: cleanSearch(query.q),
      items: page.items.map((row) => ({
        id: String(row._id),
        name: row.name,
        email: row.email,
        status: row.status,
        disability: row.disability ?? ["none"],
        createdAt: iso(row.createdAt)!,
        lastLoginAt: iso(row.lastLoginAt),
        warnings: row.warnings,
        /** Has not chosen their own password yet (never signed in). */
        firstSignInPending: Boolean(row.mustChangePassword),
      })),
    };
  };

  const detail = async (id: string) => {
    const user = await adminRepository.findManagedLean(id);
    if (!user) throw notFound("This account does not exist.", { code: "NOT_FOUND" });
    const [device, owns] = await Promise.all([deviceRepository.findForUser(user._id), getIdentityUserData().footprint(String(user._id), user.role)]);
    return {
      id: String(user._id),
      name: user.name,
      email: user.email,
      role: user.role as "student" | "teacher",
      status: user.status,
      disability: user.disability ?? ["none"],
      institution: (user.teacherApplication?.institution as string | undefined) ?? null,
      createdAt: iso(user.createdAt)!,
      lastLoginAt: iso(user.lastLoginAt),
      emailVerified: Boolean(user.emailVerifiedAt),
      firstSignInPending: Boolean(user.mustChangePassword),
      suspensionReason: user.suspensionReason ?? null,
      suspendedAt: iso(user.suspendedAt),
      warnings: (user.warnings ?? []).map((w) => ({ reason: w.reason, at: iso(w.at)! })).reverse(),
      device: device ? { label: device.label ?? "EduPercept app", registeredAt: iso(device.registeredAt), lastUsedAt: iso(device.lastUsedAt) } : null,
      /** What deleting the account would remove. */
      owns,
    };
  };

  const create = async (adminId: string, input: UserCreateInput) => {
    if (await adminRepository.emailTaken(input.email)) throw conflict("An account with this email already exists.", { code: "EMAIL_TAKEN" });
    const teacher = input.role === "teacher";
    const now = new Date();
    const needs = teacher ? ["none"] : input.disability;
    const user = await adminRepository.create({
      name: input.name,
      email: input.email,
      passwordHash: await hashPassword(input.password),
      role: input.role,
      status: "active",
      disability: needs,
      preferences: defaultPreferencesFor(needs),
      // The institution vouches for the address; the first computer is still confirmed with an emailed code
      emailVerifiedAt: now,
      mustChangePassword: true,
      createdBy: adminId,
      ...(teacher
        ? {
            approvedAt: now,
            approvedBy: adminId,
            teacherApplication: {
              status: "approved",
              institution: input.institution,
              submittedAt: now,
              reviewedAt: now,
              reviewedBy: adminId,
              reviewNote: "Account made by an admin",
            },
          }
        : {}),
    });
    logEvent(adminId, "admin.user_create", { targetType: "user", targetId: String(user._id), meta: { role: input.role, label: `${input.name} (${input.email})` } });
    return { id: String(user._id), name: user.name, email: user.email, role: user.role };
  };

  const moderate = async (adminId: string, id: string, input: ModerationInput) => {
    const user = await adminRepository.findManaged(id);
    if (!user) throw notFound("This account does not exist.", { code: "NOT_FOUND" });
    if (input.action === "warn") {
      user.warnings = [...(user.warnings ?? []), { reason: input.reason, by: adminId as unknown as Types.ObjectId, at: new Date() }];
    } else if (input.action === "suspend") {
      if (user.status === "suspended") throw badRequest("This account is already suspended.", { code: "ALREADY_SUSPENDED" });
      user.status = "suspended";
      user.suspendedAt = new Date();
      user.suspensionReason = input.reason;
    } else {
      if (user.status !== "suspended") throw badRequest("This account is not suspended.", { code: "NOT_SUSPENDED" });
      const approved = user.role !== "teacher" || (user.get("teacherApplication.status") as string | undefined) === "approved" || Boolean(user.get("approvedAt"));
      user.status = approved ? "active" : "onboarding";
      user.suspendedAt = undefined;
      user.suspensionReason = undefined;
    }
    await user.save();
    if (input.action === "suspend") await sessionRepository.revokeAllForUser(user._id, "account_suspended");
    const emailed = await getIdentityMailer().trySendTemplate({
      type: TEMPLATE[input.action],
      to: user.email,
      vars: { name: user.name, reason: input.reason, appUrl: config.frontendUrls.student },
    });
    logEvent(adminId, `admin.user_${input.action}`, { targetType: "user", targetId: id, meta: { reason: input.reason } });
    return { name: user.name, status: user.status, emailed };
  };

  /**
   * New sign-in email and/or a new default password (person lost access). Data stays. Every device is
   * signed out and forgotten, so the next sign-in confirms the (new) email with a code; a new password
   * must be replaced by their own at that sign-in. The password is never emailed.
   */
  const changeCredentials = async (adminId: string, id: string, input: CredentialsInput) => {
    const user = await adminRepository.findManaged(id);
    if (!user) throw notFound("This account does not exist.", { code: "NOT_FOUND" });
    const oldEmail = user.email;
    const emailChanged = Boolean(input.email && input.email !== oldEmail);
    if (emailChanged && (await adminRepository.emailTaken(input.email!, user._id))) {
      throw conflict("Another account already uses this email.", { code: "EMAIL_TAKEN" });
    }
    if (emailChanged) user.email = input.email!;
    if (input.password) {
      user.set("passwordHash", await hashPassword(input.password));
      user.mustChangePassword = true;
      user.passwordChangedAt = new Date();
    }
    user.emailVerifiedAt = undefined;
    user.failedLogins = 0;
    user.lockedUntil = undefined;
    await user.save();
    await sessionRepository.revokeAllForUser(user._id, "admin_forced");
    await deviceRepository.removeForUser(user._id);
    await OtpModel.deleteMany({ email: { $in: [oldEmail, user.email] } }).exec();

    const vars = { name: user.name, email: user.email, reason: input.reason };
    const mailer = getIdentityMailer();
    const emailed = await mailer.trySendTemplate({ type: "credentials_changed", to: user.email, vars });
    if (emailChanged) await mailer.trySendTemplate({ type: "credentials_changed", to: oldEmail, vars });
    logEvent(adminId, "admin.user_credentials", {
      targetType: "user",
      targetId: id,
      meta: { reason: input.reason, emailChanged, passwordChanged: Boolean(input.password), ...(emailChanged ? { from: oldEmail, to: user.email } : {}) },
    });
    return { name: user.name, email: user.email, emailChanged, passwordChanged: Boolean(input.password), emailed };
  };

  /**
   * Delete a student or teacher (HunarHubApp `deleteUserAccount`): emailed first (the address goes
   * with the account), signed out, then a teacher's courses with everything in them, a student's
   * enrolments, their notices, codes and the account itself. Cannot be undone.
   */
  const remove = async (adminId: string, id: string, input: UserDeleteInput) => {
    const user = await adminRepository.findManagedLean(id);
    if (!user) throw notFound("This account does not exist.", { code: "NOT_FOUND" });
    if (input.confirmEmail !== user.email) {
      throw badRequest("Type the account's email exactly to confirm.", { code: "VALIDATION_ERROR", issues: [{ field: "confirmEmail", message: "This is not the account's email." }] });
    }
    const emailed = await getIdentityMailer().trySendTemplate({ type: "account_deleted", to: user.email, vars: { name: user.name, reason: input.reason } });
    const { courses } = await getIdentityUserData().removeUserData(String(user._id), user.role);
    // Deleting the sessions signs them out at once (tokens need a live session). Notices have no module yet (shared collection)
    await Promise.all([
      mongoose.connection.db!.collection("notifications").deleteMany({ userId: user._id }),
      SessionModel.deleteMany({ userId: user._id }).exec(),
      SignInTicketModel.deleteMany({ userId: user._id }).exec(),
      deviceRepository.removeForUser(user._id),
      OtpModel.deleteMany({ email: user.email }).exec(),
    ]);
    await adminRepository.deleteUser(user._id);
    logEvent(adminId, "admin.user_delete", {
      targetType: "user",
      targetId: id,
      meta: { label: `${user.name} (${user.email})`, role: user.role, reason: input.reason, courses },
    });
    return { name: user.name, email: user.email, courses, emailed };
  };

  return Object.freeze({ list, detail, create, moderate, changeCredentials, remove });
};

export const adminUsersService = makeAdminUsersService();
