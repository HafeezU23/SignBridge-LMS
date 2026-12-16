import mongoose, { Schema, type Model, type Types } from "mongoose";

/**
 * The SAME collections HunarHubApp's admin "Emails" pages write (shared database):
 * `smtp_profiles` (sending accounts, password AES-GCM encrypted) and `email_templates`.
 * This module only reads them in phase 1; the admin screens come with the admin portal.
 */
export interface ISmtpProfile {
  _id: Types.ObjectId;
  provider?: string | null;
  host: string;
  port: number;
  security?: "TLS" | "SSL" | "STARTTLS" | null;
  user: string;
  passEncrypted: string;
  fromName: string;
  fromEmail: string;
  isDefault?: boolean;
  isActive?: boolean;
  sentCount?: number;
  lastSentAt?: Date | null;
  lastError?: string | null;
  lastErrorAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

const smtpProfileSchema = new Schema<ISmtpProfile>(
  {
    provider: String,
    host: String,
    port: Number,
    security: String,
    user: String,
    passEncrypted: { type: String, select: false },
    fromName: String,
    fromEmail: String,
    isDefault: Boolean,
    isActive: Boolean,
    sentCount: Number,
    lastSentAt: Date,
    lastError: String,
    lastErrorAt: Date,
  },
  { timestamps: true, collection: "smtp_profiles", strict: false }
);

export interface IEmailTemplate {
  _id: Types.ObjectId;
  key: string;
  type: string;
  name: string;
  builtIn?: boolean;
  inUse?: boolean;
  variables?: string[];
  createdAt?: Date;
  updatedAt?: Date;
  subject: string;
  bodyHtml: string;
  bodyText: string;
  senderIds?: Types.ObjectId[];
  rrCursor?: number;
}

const emailTemplateSchema = new Schema<IEmailTemplate>(
  {
    key: String,
    type: String,
    name: String,
    builtIn: Boolean,
    inUse: Boolean,
    variables: [String],
    subject: String,
    bodyHtml: String,
    bodyText: String,
    senderIds: [Schema.Types.ObjectId],
    rrCursor: Number,
  },
  { timestamps: true, collection: "email_templates", strict: false }
);

export const SmtpProfileModel: Model<ISmtpProfile> =
  mongoose.models.email_SmtpProfile || mongoose.model<ISmtpProfile>("email_SmtpProfile", smtpProfileSchema);

export const EmailTemplateModel: Model<IEmailTemplate> =
  mongoose.models.email_Template || mongoose.model<IEmailTemplate>("email_Template", emailTemplateSchema);
