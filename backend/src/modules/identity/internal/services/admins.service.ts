/**
 * Admin accounts (same rules as HunarHubApp `admin/admins.ts`): the super admin is unique and cannot
 * be changed here. Only the super admin adds admins, chooses their sections, suspends and restores them.
 * The password is never emailed: the super admin hands it over.
 */
import { config } from "../../../../shared/config/index.js";
import { badRequest, conflict, forbidden, notFound } from "../../../../shared/errors/index.js";
import { cleanSearch } from "../../../../shared/db/index.js";
import type { ADMIN_PERMISSIONS } from "../constants/identity.js";
import { adminRepository } from "../repository/adminRepository.js";
import { sessionRepository } from "../repository/sessionRepository.js";
import { hashPassword } from "../utils/password.js";
import type { AdminCreateInput, AdminUpdateInput } from "../validator/admin.validator.js";
import { getIdentityMailer, logEvent } from "./ports.js";

type Permission = (typeof ADMIN_PERMISSIONS)[number];
const iso = (d?: Date | null) => (d ? new Date(d).toISOString() : null);
/** full_access already includes every section. */
const tidy = (permissions: Permission[]): Permission[] => (permissions.includes("full_access") ? ["full_access"] : [...new Set(permissions)]);

export const makeAdminsService = () => {
  const list = async (query: { q: string; page: number }) => {
    const page = await adminRepository.listAdmins(query);
    return {
      ...page,
      q: cleanSearch(query.q),
      items: page.items.map((row) => ({
        id: String(row._id),
        name: row.name,
        email: row.email,
        adminRole: row.adminRole ?? "admin",
        permissions: row.permissions ?? [],
        status: row.status,
        lastLoginAt: iso(row.lastLoginAt),
        suspensionReason: row.suspensionReason ?? null,
      })),
    };
  };

  const create = async (superId: string, input: AdminCreateInput) => {
    if (await adminRepository.emailTaken(input.email)) throw conflict("An account with this email already exists.", { code: "EMAIL_TAKEN" });
    const admin = await adminRepository.create({
      name: input.name,
      email: input.email,
      passwordHash: await hashPassword(input.password),
      role: "admin",
      adminRole: "admin",
      permissions: tidy(input.permissions),
      status: "active",
      emailVerifiedAt: new Date(),
      createdBy: superId,
    });
    logEvent(superId, "admin.admin_created", { targetType: "user", targetId: String(admin._id), meta: { label: `${admin.name} (${admin.email})`, permissions: admin.permissions } });
    const emailed = await getIdentityMailer().trySendTemplate({
      type: "admin_added",
      to: admin.email,
      vars: { name: admin.name, loginUrl: `${config.frontendUrls.admin}/login` },
    });
    return { id: String(admin._id), emailed };
  };

  const update = async (superId: string, id: string, change: AdminUpdateInput) => {
    const admin = await adminRepository.findAdmin(id);
    if (!admin) throw notFound("This admin does not exist.", { code: "NOT_FOUND" });
    if (admin.adminRole === "super" || String(admin._id) === superId) throw forbidden("The super admin cannot be changed here.", { code: "SUPER_ADMIN_FIXED" });

    if (change.action === "permissions") {
      admin.permissions = tidy(change.permissions);
    } else if (change.action === "suspend") {
      if (admin.status === "suspended") throw badRequest("This admin is already suspended.", { code: "ALREADY_SUSPENDED" });
      admin.status = "suspended";
      admin.suspendedAt = new Date();
      admin.suspensionReason = change.reason;
    } else {
      if (admin.status !== "suspended") throw badRequest("This admin is not suspended.", { code: "NOT_SUSPENDED" });
      admin.status = "active";
      admin.suspendedAt = undefined;
      admin.suspensionReason = undefined;
    }
    await admin.save();
    // New sections or a suspension apply at once: the admin signs in again
    await sessionRepository.revokeAllForUser(admin._id, change.action === "suspend" ? "account_suspended" : "admin_forced");
    if (change.action !== "permissions") {
      await getIdentityMailer().trySendTemplate({
        type: change.action === "suspend" ? "account_suspended" : "account_restored",
        to: admin.email,
        vars: { name: admin.name, reason: change.reason, appUrl: `${config.frontendUrls.admin}/login` },
      });
    }
    logEvent(superId, `admin.admin_${change.action}`, {
      targetType: "user",
      targetId: id,
      meta: change.action === "permissions" ? { permissions: admin.permissions } : { reason: change.reason },
    });
    return { name: admin.name };
  };

  return Object.freeze({ list, create, update });
};

export const adminsService = makeAdminsService();
