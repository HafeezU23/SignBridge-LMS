import type { Types } from "mongoose";
import { UserModel, type IUser } from "../models/user.model.js";

/** Fields needed to authenticate a request (kept small: this runs on every API call). */
const AUTH_FIELDS = "role status adminRole permissions";

export const makeUserRepository = () => {
  const findByEmailWithPassword = (email: string) =>
    UserModel.findOne({ email: email.trim().toLowerCase() }).select("+passwordHash").exec();

  const findByEmail = (email: string) => UserModel.findOne({ email: email.trim().toLowerCase() }).lean<IUser>().exec();

  const findById = (id: Types.ObjectId | string) => UserModel.findById(id).lean<IUser>().exec();

  const findByIdWithPassword = (id: Types.ObjectId | string) => UserModel.findById(id).select("+passwordHash").exec();

  const findAuthInfo = (id: Types.ObjectId | string) =>
    UserModel.findById(id).select(AUTH_FIELDS).lean<Pick<IUser, "_id" | "role" | "status" | "adminRole" | "permissions">>().exec();

  const setPassword = async (id: Types.ObjectId | string, passwordHash: string): Promise<void> => {
    await UserModel.updateOne(
      { _id: id },
      {
        $set: { passwordHash, passwordChangedAt: new Date(), failedLogins: 0, lockCount: 0 },
        $unset: { mustChangePassword: "", lockedUntil: "" },
      }
    ).exec();
  };

  const recordFailedLogin = async (id: Types.ObjectId, update: Partial<Pick<IUser, "failedLogins" | "lockedUntil" | "lockCount">>) => {
    await UserModel.updateOne({ _id: id }, { $set: update }).exec();
  };

  const recordGoodLogin = async (id: Types.ObjectId, extra: Record<string, unknown> = {}) => {
    await UserModel.updateOne(
      { _id: id },
      { $set: { failedLogins: 0, lockCount: 0, lastLoginAt: new Date(), ...extra }, $unset: { lockedUntil: "" } }
    ).exec();
  };

  const markEmailVerified = async (id: Types.ObjectId | string) => {
    await UserModel.updateOne({ _id: id, emailVerifiedAt: { $exists: false } }, { $set: { emailVerifiedAt: new Date() } }).exec();
  };

  return Object.freeze({
    findByEmailWithPassword,
    findByEmail,
    findById,
    findByIdWithPassword,
    findAuthInfo,
    setPassword,
    recordFailedLogin,
    recordGoodLogin,
    markEmailVerified,
  });
};

export type UserRepository = ReturnType<typeof makeUserRepository>;
export const userRepository = makeUserRepository();
