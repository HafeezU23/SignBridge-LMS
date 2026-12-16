import type { Types } from "mongoose";
import { EmailTemplateModel, SmtpProfileModel, type IEmailTemplate, type ISmtpProfile } from "../models/emailConfig.model.js";

export type Sender = Pick<ISmtpProfile, "_id" | "host" | "port" | "security" | "user" | "passEncrypted" | "fromName" | "fromEmail">;

const SENDER_FIELDS = "host port security user +passEncrypted fromName fromEmail";

export const makeEmailRepository = () => {
  /** The template in use for the type, else the built-in one (key = type). */
  const findTemplate = async (type: string): Promise<IEmailTemplate | null> =>
    (await EmailTemplateModel.findOne({ type, inUse: true }).lean().exec()) ??
    (await EmailTemplateModel.findOne({ key: type }).lean().exec());

  const findActiveSenders = async (ids: Types.ObjectId[]): Promise<Sender[]> =>
    SmtpProfileModel.find({ _id: { $in: ids }, isActive: true }).select(SENDER_FIELDS).lean().exec();

  /** The main account, else the oldest active one. */
  const findMainSender = async (): Promise<Sender | null> =>
    (await SmtpProfileModel.findOne({ isDefault: true, isActive: true }).select(SENDER_FIELDS).lean().exec()) ??
    (await SmtpProfileModel.findOne({ isActive: true }).sort({ createdAt: 1 }).select(SENDER_FIELDS).lean().exec());

  /** Advances the template's round-robin counter; returns the value before. */
  const nextTurn = async (templateId: Types.ObjectId): Promise<number> => {
    const before = await EmailTemplateModel.findOneAndUpdate({ _id: templateId }, { $inc: { rrCursor: 1 } }, { projection: { rrCursor: 1 } })
      .lean()
      .exec();
    return before?.rrCursor ?? 0;
  };

  const recordSend = async (senderId: Types.ObjectId, error: unknown): Promise<void> => {
    await SmtpProfileModel.updateOne(
      { _id: senderId },
      error
        ? { $set: { lastError: error instanceof Error ? error.message.slice(0, 300) : String(error).slice(0, 300), lastErrorAt: new Date() } }
        : { $inc: { sentCount: 1 }, $set: { lastSentAt: new Date(), lastError: null } }
    ).exec();
  };

  return Object.freeze({ findTemplate, findActiveSenders, findMainSender, nextTurn, recordSend });
};

export const emailRepository = makeEmailRepository();
