import mongoose, { Schema, type Model, type Types } from "mongoose";

/**
 * The ONE desktop-app device a student or teacher may use (owner 2026-12-10: one device at a time).
 * `jkt` = SHA-256 thumbprint of the device's public key (the private key never leaves that computer).
 * Signing in on another device needs an email code and replaces this row; the old device's
 * sessions are revoked at the same moment.
 */
export interface IDevice {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  jkt: string;
  label?: string | null;
  userAgent?: string | null;
  ipAddress?: string | null;
  registeredAt: Date;
  lastUsedAt: Date;
}

const deviceSchema = new Schema<IDevice>(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    jkt: { type: String, required: true },
    label: { type: String, default: null },
    userAgent: { type: String, default: null },
    ipAddress: { type: String, default: null },
    registeredAt: { type: Date, default: Date.now },
    lastUsedAt: { type: Date, default: Date.now },
  },
  { collection: "identity_devices" }
);

deviceSchema.index({ userId: 1 }, { unique: true });

export const DeviceModel: Model<IDevice> = mongoose.models.identity_Device || mongoose.model<IDevice>("identity_Device", deviceSchema);
