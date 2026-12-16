import mongoose, { Schema, type Model, type Types } from "mongoose";

/**
 * One desktop sign-in in progress (the SSO provider's state).
 *
 * stage "device_code"  -> waiting for the 6-digit email code (new device / first sign-in)
 * stage "set_password" -> waiting for the person's own password (admin-made default password)
 * stage "code"         -> the one-time SSO code was issued (60 s, single use)
 *
 * Only hashes are stored: `ticketHash` (what the app holds between screens) and `codeHash`
 * (the SSO code). Everything is bound to the device key (`jkt`) and the PKCE challenge the app
 * sent first, so a code or ticket copied to another computer is useless.
 */
export type TicketStage = "device_code" | "set_password" | "code";

export interface ISignInTicket {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  jkt: string;
  codeChallenge: string;
  deviceName?: string | null;
  stage: TicketStage;
  ticketHash: string;
  codeHash?: string | null;
  attempts: number;
  usedAt?: Date | null;
  /** The session the code was exchanged for (a second use of the code revokes it) */
  sessionFamilyId?: string | null;
  expiresAt: Date;
  createdAt: Date;
}

const ticketSchema = new Schema<ISignInTicket>(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    jkt: { type: String, required: true },
    codeChallenge: { type: String, required: true },
    deviceName: { type: String, default: null },
    stage: { type: String, enum: ["device_code", "set_password", "code"], required: true },
    ticketHash: { type: String, required: true },
    codeHash: { type: String, default: null },
    attempts: { type: Number, default: 0 },
    usedAt: { type: Date, default: null },
    sessionFamilyId: { type: String, default: null },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: "identity_sign_in_tickets" }
);

ticketSchema.index({ ticketHash: 1 }, { unique: true });
ticketSchema.index({ codeHash: 1 }, { sparse: true });
ticketSchema.index({ userId: 1 });
// Kept 10 minutes past expiry so a late second use of a code is still recognised as reuse
ticketSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 600 });

export const SignInTicketModel: Model<ISignInTicket> =
  mongoose.models.identity_SignInTicket || mongoose.model<ISignInTicket>("identity_SignInTicket", ticketSchema);
