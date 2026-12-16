import type { Types } from "mongoose";
import { OtpModel, type IOtp } from "../models/otp.model.js";
import type { OtpPurpose } from "../constants/identity.js";

export const makeOtpRepository = () => {
  /** A new code replaces any older one for the same email + purpose. */
  const replace = async (data: { email: string; purpose: OtpPurpose; userId?: Types.ObjectId; codeHash: string; expiresAt: Date }) => {
    await OtpModel.deleteMany({ email: data.email, purpose: data.purpose }).exec();
    await OtpModel.create(data);
  };

  const find = (email: string, purpose: OtpPurpose) => OtpModel.findOne({ email, purpose }).lean<IOtp>().exec();

  const remove = (id: Types.ObjectId) => OtpModel.deleteOne({ _id: id }).exec();

  const countAttempt = (id: Types.ObjectId) =>
    OtpModel.findOneAndUpdate({ _id: id }, { $inc: { attempts: 1 } }, { returnDocument: "after" }).lean<IOtp>().exec();

  return Object.freeze({ replace, find, remove, countAttempt });
};

export type OtpRepository = ReturnType<typeof makeOtpRepository>;
export const otpRepository = makeOtpRepository();
