// Copied from HunarHubApp backend/packages/shared/src/schemas/email.ts (types + presets only; schemas are in validator/).
export const EMAIL_PROVIDERS = ["gmail", "office365", "sendgrid", "aws_ses", "custom"] as const;
export type EmailProvider = (typeof EMAIL_PROVIDERS)[number];

export const EMAIL_SECURITY = ["TLS", "SSL", "STARTTLS"] as const;
export type EmailSecurity = (typeof EMAIL_SECURITY)[number];

/** Usual settings per provider; the admin form fills these in. */
export const EMAIL_PROVIDER_PRESETS: Record<
  EmailProvider,
  { label: string; host: string; port: number; security: EmailSecurity; fixedHost: boolean; username?: string }
> = {
  gmail: { label: "Gmail", host: "smtp.gmail.com", port: 587, security: "TLS", fixedHost: true },
  office365: { label: "Office365 / Outlook", host: "smtp.office365.com", port: 587, security: "STARTTLS", fixedHost: true },
  sendgrid: { label: "SendGrid", host: "smtp.sendgrid.net", port: 587, security: "TLS", fixedHost: true, username: "apikey" },
  aws_ses: { label: "AWS SES", host: "email-smtp.us-east-1.amazonaws.com", port: 587, security: "TLS", fixedHost: false },
  custom: { label: "Custom", host: "", port: 587, security: "TLS", fixedHost: false },
};

export interface EmailTypeInfo {
  key: string;
  name: string;
  group: "Sign-in and security" | "Accounts" | "Teacher applications" | "Help Center";
  /** Who gets it and when, in plain words. */
  description: string;
  /** {{values}} the code fills in, with an example used for previews and test emails. */
  variables: Record<string, string>;
}

const APP = "https://edupercept.app";

/** Every email the platform sends. The key is what the code asks for (mailer.ts). */
export const EMAIL_TYPES: readonly EmailTypeInfo[] = [
  {
    key: "otp",
    name: "Email code",
    group: "Sign-in and security",
    description: "The 6-digit code for signing up, resetting a password or changing an email address.",
    variables: { name: "Ayesha Khan", code: "482913", minutes: "10" },
  },
  {
    key: "password_changed",
    name: "Password changed (students and teachers)",
    group: "Sign-in and security",
    description: "Sent after someone changes their password in the desktop app's Settings.",
    variables: { name: "Ayesha Khan" },
  },
  {
    key: "admin_password_changed",
    name: "Password changed (admins)",
    group: "Sign-in and security",
    description: "Sent after an admin changes their password on this website.",
    variables: { name: "Ayesha Khan" },
  },
  {
    key: "email_changed",
    name: "Sign-in email changed",
    group: "Sign-in and security",
    description: "Sent to the old address after the super admin changes their sign-in email.",
    variables: { name: "Ayesha Khan", email: "new.address@example.com" },
  },
  {
    key: "account_warned",
    name: "Account warning",
    group: "Accounts",
    description: "Sent when an admin adds a warning to a student or teacher account.",
    variables: { name: "Ayesha Khan", reason: "Please keep course comments respectful." },
  },
  {
    key: "account_suspended",
    name: "Account suspended",
    group: "Accounts",
    description: "Sent when an admin suspends an account.",
    variables: { name: "Ayesha Khan", reason: "Repeated rude messages to other learners." },
  },
  {
    key: "account_restored",
    name: "Account restored",
    group: "Accounts",
    description: "Sent when an admin makes a suspended account active again.",
    variables: { name: "Ayesha Khan", reason: "Thank you for your reply.", appUrl: APP },
  },
  {
    key: "credentials_changed",
    name: "Sign-in details changed by an admin",
    group: "Accounts",
    description: "Sent to the new (and the old) address when an admin changes a student's or teacher's sign-in email or password.",
    variables: { name: "Ayesha Khan", email: "ayesha.new@example.com", reason: "You asked the Help Center for a new sign-in email." },
  },
  {
    key: "account_deleted",
    name: "Account deleted",
    group: "Accounts",
    description: "Sent when an admin deletes a student or teacher account.",
    variables: { name: "Ayesha Khan", reason: "You asked us to close your account." },
  },
  {
    key: "admin_added",
    name: "New admin added",
    group: "Accounts",
    description: "Sent to a new admin when the super admin adds them.",
    variables: { name: "Ayesha Khan", loginUrl: `${APP}/admin/login` },
  },
  {
    key: "application_received",
    name: "Application received",
    group: "Teacher applications",
    description: "Sent to a teacher when they send their application.",
    variables: { name: "Ayesha Khan" },
  },
  {
    key: "application_changes_requested",
    name: "Application needs a change",
    group: "Teacher applications",
    description: "Sent when an admin sends a teacher application back with a reason.",
    variables: { name: "Ayesha Khan", reason: "Please upload a clearer photo of your institution card.", appUrl: APP },
  },
  {
    key: "teacher_approved",
    name: "Teacher approved",
    group: "Teacher applications",
    description: "Sent when an admin approves a teacher application.",
    variables: { name: "Ayesha Khan", appUrl: APP },
  },
  {
    key: "support_request",
    name: "Help Center message (to the team)",
    group: "Help Center",
    description: "A Help Center message, sent to the support inbox.",
    variables: {
      reference: "EP-H-4F7K2Q",
      name: "Ayesha Khan",
      role: "student",
      email: "ayesha@example.com",
      topic: "Captions and sign language",
      subject: "Captions are too small",
      message: "Can I make the captions bigger?",
    },
  },
  {
    key: "support_received",
    name: "Help Center confirmation",
    group: "Help Center",
    description: "Sent to the person who wrote, with their reference number.",
    variables: { name: "Ayesha Khan", reference: "EP-H-4F7K2Q", subject: "Captions are too small" },
  },
  {
    key: "support_reply",
    name: "Help Center answer",
    group: "Help Center",
    description: "The team's answer to a Help Center message, written on the admin website (Help Center messages).",
    variables: { name: "Ayesha Khan", reference: "EP-H-4F7K2Q", subject: "Captions are too small", reply: "Yes: open Settings, then Captions & Signs, and choose a bigger caption size." },
  },
];

export const EMAIL_TYPE_KEYS = EMAIL_TYPES.map((t) => t.key);
export const emailTypeInfo = (key: string) => EMAIL_TYPES.find((t) => t.key === key);
