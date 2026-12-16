import mongoose, { Schema, type Model, type Types } from "mongoose";
import { OTP_PURPOSES, type OtpPurpose } from "../constants/identity.js";

/** The SHARED `otps` collection (same hash format as HunarHubApp: sha256("<purpose>:<email>:<code>")). */
export interface IOtp {
  _id: Types.ObjectId;
  userId?: Types.ObjectId;
  email: string;
  purpose: OtpPurpose;
  codeHash: string;
  expiresAt: Date;
  attempts: number;
}

const otpSchema = new Schema<IOtp>(
  {
    userId: { type: Schema.Types.ObjectId },
    email: { type: String, required: true, lowercase: true },
    purpose: { type: String, enum: OTP_PURPOSES, required: true },
    codeHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    attempts: { type: Number, default: 0 },
  },
  { timestamps: true, collection: "otps" }
);

otpSchema.index({ email: 1, purpose: 1 });
otpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const OtpModel: Model<IOtp> = mongoose.models.identity_Otp || mongoose.model<IOtp>("identity_Otp", otpSchema);
