import type { NextFunction, Request, Response } from "express";
import { asyncHandler } from "../../../../shared/http/index.js";
import { forbidden } from "../../../../shared/errors/index.js";
import { userRepository } from "../repository/userRepository.js";
import { adminUsersService } from "../services/adminUsers.service.js";
import { adminsService } from "../services/admins.service.js";
import type { UserListQuery } from "../validator/admin.validator.js";

const ok = (res: Response, data: unknown, message = "Done.") => res.status(200).json({ status: "success", message, data });
const created = (res: Response, data: unknown, message: string) => res.status(201).json({ status: "success", message, data });
const id = (req: Request) => String(req.params.id);

/** Only the super admin (checked against the database, not the token). */
export const requireSuperAdmin = asyncHandler(async (req: Request, _res: Response, next: NextFunction) => {
  const me = req.auth ? await userRepository.findAuthInfo(req.auth.userId) : null;
  if (!me || me.role !== "admin" || me.adminRole !== "super") throw forbidden("Only the super admin can do this.", { code: "SUPER_ADMIN_ONLY" });
  next();
});

export const adminManageController = Object.freeze({
  listUsers: asyncHandler(async (req, res) => ok(res, await adminUsersService.list(req.query as unknown as UserListQuery))),
  userDetail: asyncHandler(async (req, res) => ok(res, await adminUsersService.detail(id(req)))),
  createUser: asyncHandler(async (req, res) => {
    const user = await adminUsersService.create(req.auth!.userId, req.body);
    created(res, user, `The ${user.role} account is ready. Give them the email and password: they choose their own password at first sign-in.`);
  }),
  moderateUser: asyncHandler(async (req, res) => {
    const result = await adminUsersService.moderate(req.auth!.userId, id(req), req.body);
    const done = { warn: "Warning saved", suspend: "Account suspended", restore: "Account restored" }[req.body.action as "warn"];
    ok(res, result, `${done}. ${result.emailed ? "They were emailed the reason." : "The email could not be sent."}`);
  }),
  deleteUser: asyncHandler(async (req, res) => {
    const result = await adminUsersService.remove(req.auth!.userId, id(req), req.body);
    const what = result.courses ? ` Their ${result.courses} course${result.courses === 1 ? "" : "s"} went with it.` : "";
    ok(res, result, `Account deleted.${what} ${result.emailed ? "They were emailed the reason." : "The email could not be sent."}`);
  }),
  changeCredentials: asyncHandler(async (req, res) => {
    const result = await adminUsersService.changeCredentials(req.auth!.userId, id(req), req.body);
    ok(res, result, "Sign-in details changed. They were signed out everywhere and confirm their email at the next sign-in.");
  }),

  listAdmins: asyncHandler(async (req, res) => ok(res, await adminsService.list(req.query as unknown as { q: string; page: number }))),
  createAdmin: asyncHandler(async (req, res) => {
    const result = await adminsService.create(req.auth!.userId, req.body);
    created(res, result, "Admin added. Give them their password yourself: it is never emailed.");
  }),
  updateAdmin: asyncHandler(async (req, res) => ok(res, await adminsService.update(req.auth!.userId, id(req), req.body), "Saved.")),
});
