import mongoose, { Schema, type Model, type Types } from "mongoose";
import { ADMIN_PERMISSIONS, ADMIN_ROLES, DISABILITIES, ROLES, USER_STATUSES, type UserRole } from "../constants/identity.js";

/**
 * The SHARED `users` collection (HunarHubApp writes it too). Field names and enums match
 * HunarHubApp's model exactly; `strict: false` keeps fields this module does not know
 * (teacherApplication, savedCourses, preferences details...) untouched when a document is saved.
 * New field: `mustChangePassword` (admin-made default password, owner 2026-12-10).
 */
export interface IUser {
  _id: Types.ObjectId;
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  status: (typeof USER_STATUSES)[number];
  disability?: (typeof DISABILITIES)[number][];
  preferences?: Record<string, unknown>;
  emailVerifiedAt?: Date | null;
  adminRole?: (typeof ADMIN_ROLES)[number] | null;
  permissions?: (typeof ADMIN_PERMISSIONS)[number][];
  mustChangePassword?: boolean;
  passwordChangedAt?: Date | null;
  suspendedAt?: Date | null;
  suspensionReason?: string | null;
  /** Admin warnings (HunarHubApp field). */
  warnings?: { reason: string; by?: Types.ObjectId; at: Date }[];
  /** Who made the account (admin-made accounts). */
  createdBy?: Types.ObjectId | null;
  lastLoginAt?: Date | null;
  failedLogins: number;
  lockedUntil?: Date | null;
  lockCount: number;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ROLES, required: true },
    status: { type: String, enum: USER_STATUSES, default: "active" },
    disability: { type: [String], enum: DISABILITIES, default: undefined },
    preferences: { type: Schema.Types.Mixed, default: undefined },
    emailVerifiedAt: Date,
    adminRole: { type: String, enum: ADMIN_ROLES },
    permissions: { type: [String], enum: ADMIN_PERMISSIONS, default: undefined },
    mustChangePassword: { type: Boolean, default: undefined },
    passwordChangedAt: Date,
    suspendedAt: Date,
    suspensionReason: String,
    warnings: { type: [{ reason: String, by: Schema.Types.ObjectId, at: Date, _id: false }], default: undefined },
    createdBy: Schema.Types.ObjectId,
    lastLoginAt: Date,
    failedLogins: { type: Number, default: 0 },
    lockedUntil: Date,
    lockCount: { type: Number, default: 0 },
  },
  { timestamps: true, collection: "users", strict: false }
);

// Indexes already exist in Atlas (made by HunarHubApp); declared here so a fresh test database has them too.
userSchema.index({ role: 1, status: 1, createdAt: -1 });

export const UserModel: Model<IUser> = mongoose.models.identity_User || mongoose.model<IUser>("identity_User", userSchema);
