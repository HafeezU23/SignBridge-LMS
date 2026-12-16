import type { Types } from "mongoose";
import { SignInTicketModel, type ISignInTicket, type TicketStage } from "../models/signInTicket.model.js";

export const makeSignInTicketRepository = () => {
  const create = async (data: {
    userId: Types.ObjectId;
    jkt: string;
    codeChallenge: string;
    deviceName?: string | null;
    stage: TicketStage;
    ticketHash: string;
    codeHash?: string | null;
    expiresAt: Date;
  }): Promise<ISignInTicket> => {
    // One sign-in in progress per person and device key: an older unfinished one is dropped
    await SignInTicketModel.deleteMany({ userId: data.userId, jkt: data.jkt, usedAt: null }).exec();
    return (await SignInTicketModel.create(data)).toObject();
  };

  /** A pending ticket (not used, not expired). */
  const findPending = (ticketHash: string) =>
    SignInTicketModel.findOne({ ticketHash, usedAt: null, expiresAt: { $gt: new Date() } }).lean<ISignInTicket>().exec();

  const advance = (id: Types.ObjectId, update: { stage: TicketStage; codeHash?: string | null; expiresAt: Date }) =>
    SignInTicketModel.updateOne({ _id: id, usedAt: null }, { $set: { ...update, attempts: 0 } }).exec();

  const countAttempt = (id: Types.ObjectId) =>
    SignInTicketModel.findOneAndUpdate({ _id: id }, { $inc: { attempts: 1 } }, { returnDocument: "after" }).lean<ISignInTicket>().exec();

  const remove = (id: Types.ObjectId) => SignInTicketModel.deleteOne({ _id: id }).exec();

  /** Atomically uses the SSO code: only one caller can ever win. */
  const claimCode = (codeHash: string) =>
    SignInTicketModel.findOneAndUpdate(
      { codeHash, stage: "code", usedAt: null, expiresAt: { $gt: new Date() } },
      { $set: { usedAt: new Date() } },
      { returnDocument: "after" }
    )
      .lean<ISignInTicket>()
      .exec();

  const findByCodeHash = (codeHash: string) => SignInTicketModel.findOne({ codeHash }).lean<ISignInTicket>().exec();

  const linkSession = (id: Types.ObjectId, familyId: string) =>
    SignInTicketModel.updateOne({ _id: id }, { $set: { sessionFamilyId: familyId } }).exec();

  return Object.freeze({ create, findPending, advance, countAttempt, remove, claimCode, findByCodeHash, linkSession });
};

export type SignInTicketRepository = ReturnType<typeof makeSignInTicketRepository>;
export const signInTicketRepository = makeSignInTicketRepository();
