/** Same values as HunarHubApp (`@hunarhub/shared` constants): the `users` collection is shared. */
export const ROLES = ["admin", "teacher", "student"] as const;
export type UserRole = (typeof ROLES)[number];

/** Roles that sign in through the desktop app (SSO). Admins use the admin website. */
export const APP_ROLES = ["student", "teacher"] as const satisfies readonly UserRole[];
export type AppRole = (typeof APP_ROLES)[number];

export const USER_STATUSES = ["onboarding", "active", "suspended"] as const;
export const DISABILITIES = ["blind", "deaf", "hard_of_hearing", "speech_impaired", "none"] as const;
export const OTP_PURPOSES = ["register", "login", "reset", "email_change"] as const;
export type OtpPurpose = (typeof OTP_PURPOSES)[number];
export const ADMIN_ROLES = ["super", "admin"] as const;

export const ADMIN_PERMISSIONS = [
  "full_access",
  "teacher_applications",
  "user_management",
  "activity_logs",
  "platform_settings",
  "surveys",
  "calendar",
  "sign_library",
  "sign_review",
  "support_requests",
] as const;

/** Rules of the sign-in flow. */
export const AUTH_RULES = Object.freeze({
  minPasswordLength: 10,
  maxPasswordLength: 128,
  /** Failed passwords before the account is locked; each lock in a row lasts twice as long */
  maxFailedLogins: 5,
  lockMinutes: 15,
  maxLockMinutes: 24 * 60,
  /** Email codes */
  otpMinutes: 10,
  otpMaxAttempts: 5,
  /** A sign-in that is waiting for the device code or the new password */
  pendingTicketMinutes: 15,
  /** The one-time SSO code the app swaps for tokens */
  ssoCodeSeconds: 60,
  /** Wrong device codes on one sign-in before it is cancelled */
  ticketMaxAttempts: 5,
});

export const ACTIONS = Object.freeze({
  signIn: "auth.sign_in",
  signInFailed: "auth.login_failed",
  locked: "auth.locked",
  newDevice: "auth.new_device",
  signOut: "auth.sign_out",
  passwordSet: "auth.password_set",
  passwordReset: "auth.password_reset",
  passwordChanged: "auth.password_changed",
});
