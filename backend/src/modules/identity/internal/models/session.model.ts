import mongoose, { Schema, type Model, type Types } from "mongoose";
import { randomUUID } from "node:crypto";
import { ROLES, type UserRole } from "../constants/identity.js";

export type SessionPortal = "app" | "admin";
export type SessionRevocationReason =
  | "sign_out"
  | "new_device"
  | "password_changed"
  | "password_reset"
  | "admin_forced"
  | "token_reuse"
  | "account_suspended"
  | "account_deleted";

/**
 * One signed-in device (womens layout). The refresh token is stored only as a hash and rotates
 * on every refresh: each rotation is a new document in the same `familyId`. Every session is
 * bound to the device key that signed in (`dpopJkt`), so a copied token is useless elsewhere.
 */
export interface ISession {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  role: UserRole;
  portal: SessionPortal;
  familyId: string;
  used: boolean;
  rotatedAt?: Date | null;
  refreshTokenHash: string;
  dpopJkt: string;
  userAgent?: string | null;
  deviceLabel?: string | null;
  ipAddress?: string | null;
  isRevoked: boolean;
  revokedAt?: Date | null;
  revocationReason?: SessionRevocationReason | null;
  lastActiveAt: Date;
  expiresAt: Date;
  createdAt: Date;
}

const sessionSchema = new Schema<ISession>(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    role: { type: String, enum: ROLES, required: true },
    portal: { type: String, enum: ["app", "admin"], required: true },
    familyId: { type: String, required: true, default: () => randomUUID() },
    used: { type: Boolean, default: false },
    rotatedAt: { type: Date, default: null },
    refreshTokenHash: { type: String, required: true },
    dpopJkt: { type: String, required: true },
    userAgent: { type: String, default: null },
    deviceLabel: { type: String, default: null },
    ipAddress: { type: String, default: null },
    isRevoked: { type: Boolean, default: false },
    revokedAt: { type: Date, default: null },
    revocationReason: { type: String, default: null },
    lastActiveAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true, collection: "identity_sessions" }
);

sessionSchema.index({ refreshTokenHash: 1 }, { unique: true });
sessionSchema.index({ userId: 1, isRevoked: 1 });
sessionSchema.index({ familyId: 1 });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const SessionModel: Model<ISession> =
  mongoose.models.identity_Session || mongoose.model<ISession>("identity_Session", sessionSchema);
