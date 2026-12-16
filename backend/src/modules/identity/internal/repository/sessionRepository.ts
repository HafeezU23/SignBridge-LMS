import type { Types } from "mongoose";
import { SessionModel, type ISession, type SessionPortal, type SessionRevocationReason } from "../models/session.model.js";
import type { UserRole } from "../constants/identity.js";

export interface CreateSessionData {
  userId: Types.ObjectId | string;
  role: UserRole;
  portal: SessionPortal;
  familyId?: string;
  refreshTokenHash: string;
  dpopJkt: string;
  userAgent?: string | null;
  deviceLabel?: string | null;
  ipAddress?: string | null;
  expiresAt: Date;
}

const live = () => ({ isRevoked: false, expiresAt: { $gt: new Date() } });

export const makeSessionRepository = () => {
  const create = async (data: CreateSessionData): Promise<ISession> => (await SessionModel.create(data)).toObject();

  /** Only what request authentication needs. */
  const findLiveById = (id: string) =>
    SessionModel.findOne({ _id: id, ...live() })
      .select("userId role portal dpopJkt lastActiveAt")
      .lean<Pick<ISession, "_id" | "userId" | "role" | "portal" | "dpopJkt" | "lastActiveAt">>()
      .exec();

  /** Atomically marks an unused refresh token as used: only one concurrent caller wins. */
  const claimRefreshToken = (tokenHash: string, dpopJkt: string) =>
    SessionModel.findOneAndUpdate(
      { refreshTokenHash: tokenHash, dpopJkt, used: false, ...live() },
      { $set: { used: true, rotatedAt: new Date() } },
      { returnDocument: "before" }
    )
      .lean<ISession>()
      .exec();

  const findByRefreshTokenHash = (tokenHash: string) => SessionModel.findOne({ refreshTokenHash: tokenHash }).lean<ISession>().exec();

  /** The family's current session (refresh token not yet used). */
  const findLiveInFamily = (familyId: string) => SessionModel.findOne({ familyId, used: false, ...live() }).lean<ISession>().exec();

  const revokeFamily = async (familyId: string, reason: SessionRevocationReason): Promise<number> => {
    const res = await SessionModel.updateMany(
      { familyId, isRevoked: false },
      { $set: { isRevoked: true, used: true, revokedAt: new Date(), revocationReason: reason } }
    ).exec();
    return res.modifiedCount;
  };

  const revokeFamilyOf = async (sessionId: string, reason: SessionRevocationReason): Promise<number> => {
    const session = await SessionModel.findById(sessionId).select("familyId").lean().exec();
    return session ? revokeFamily(session.familyId, reason) : 0;
  };

  /** Every session of the user (optionally of one portal, optionally keeping one sign-in family). */
  const revokeAllForUser = async (
    userId: Types.ObjectId | string,
    reason: SessionRevocationReason,
    options: { portal?: SessionPortal; exceptFamilyId?: string } = {}
  ): Promise<number> => {
    const res = await SessionModel.updateMany(
      {
        userId,
        isRevoked: false,
        ...(options.portal ? { portal: options.portal } : {}),
        ...(options.exceptFamilyId ? { familyId: { $ne: options.exceptFamilyId } } : {}),
      },
      { $set: { isRevoked: true, revokedAt: new Date(), revocationReason: reason } }
    ).exec();
    return res.modifiedCount;
  };

  const touch = (id: string) => SessionModel.updateOne({ _id: id }, { $set: { lastActiveAt: new Date() } }).exec();

  const familyIdOf = async (sessionId: string): Promise<string | null> =>
    (await SessionModel.findById(sessionId).select("familyId").lean().exec())?.familyId ?? null;

  return Object.freeze({
    create,
    findLiveById,
    claimRefreshToken,
    findByRefreshTokenHash,
    findLiveInFamily,
    revokeFamily,
    revokeFamilyOf,
    revokeAllForUser,
    touch,
    familyIdOf,
  });
};

export type SessionRepository = ReturnType<typeof makeSessionRepository>;
export const sessionRepository = makeSessionRepository();
