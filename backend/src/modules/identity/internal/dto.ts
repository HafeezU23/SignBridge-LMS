import type { IUser } from "./models/user.model.js";

/** What clients see of an account. Never the password hash, lock counters or other internals. */
export interface UserDto {
  id: string;
  name: string;
  email: string;
  role: IUser["role"];
  status: IUser["status"];
  disability: string[];
  preferences: Record<string, unknown>;
  adminRole: string | null;
  permissions: string[];
  mustChangePassword: boolean;
  emailVerified: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export const toUserDto = (u: IUser): UserDto => ({
  id: String(u._id),
  name: u.name,
  email: u.email,
  role: u.role,
  status: u.status,
  disability: u.disability ?? ["none"],
  preferences: u.preferences ?? {},
  adminRole: u.role === "admin" ? (u.adminRole ?? null) : null,
  permissions: u.role === "admin" ? effectivePermissions(u) : [],
  mustChangePassword: Boolean(u.mustChangePassword),
  emailVerified: Boolean(u.emailVerifiedAt),
  lastLoginAt: u.lastLoginAt ? new Date(u.lastLoginAt).toISOString() : null,
  createdAt: new Date(u.createdAt).toISOString(),
});

/** Admin sections; super admins and "full_access" get "*" (HunarHubApp rbac). */
export const effectivePermissions = (u: Pick<IUser, "role" | "adminRole" | "permissions">): string[] => {
  if (u.role !== "admin") return [];
  if (u.adminRole === "super" || u.permissions?.includes("full_access")) return ["*"];
  return [...(u.permissions ?? [])];
};

export interface TokenPairDto {
  accessToken: string;
  /** Desktop app only (kept in the main process, encrypted). The admin website gets it as an HttpOnly cookie instead. */
  refreshToken?: string;
  accessTokenExpiresIn: number;
  refreshTokenExpiresAt: string;
}
