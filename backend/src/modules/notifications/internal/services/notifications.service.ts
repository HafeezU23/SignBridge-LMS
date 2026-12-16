/**
 * Bell notices for students and teachers (port of HunarHubApp `account/notifications.ts`).
 * Creating a notice never throws so the calling operation (calendar event, support reply, etc.) succeeds.
 */
import mongoose from "mongoose";
import { logger } from "../../../../shared/index.js";
import { NotificationModel, type INotification, type NotificationKind } from "../models/notification.model.js";

const oid = (id: string) => new mongoose.Types.ObjectId(id);

export const makeNotificationsService = () => {
  const notify = async (userId: string, kind: NotificationKind, title: string, body = ""): Promise<void> => {
    if (!mongoose.isValidObjectId(userId)) return;
    try {
      await NotificationModel.create({ userId: oid(userId), kind, title: title.slice(0, 200), body: body.slice(0, 2000) });
    } catch (err) {
      logger.error({ err, kind }, "notification not saved");
    }
  };

  const notifyMany = async (userIds: string[], kind: NotificationKind, title: string, body = ""): Promise<void> => {
    const valid = [...new Set(userIds)].filter((id) => mongoose.isValidObjectId(id));
    if (!valid.length) return;
    const safeTitle = title.slice(0, 200);
    const safeBody = body.slice(0, 2000);
    try {
      for (let i = 0; i < valid.length; i += 1000) {
        const docs = valid.slice(i, i + 1000).map((id) => ({ userId: oid(id), kind, title: safeTitle, body: safeBody }));
        await NotificationModel.insertMany(docs, { ordered: false });
      }
    } catch (err) {
      logger.error({ err, kind, count: valid.length }, "bulk notifications failed");
    }
  };

  const listForUser = async (userId: string) => {
    const uid = oid(userId);
    const [rows, unread] = await Promise.all([
      NotificationModel.find({ userId: uid }).sort({ createdAt: -1 }).limit(20).lean<INotification[]>().exec(),
      NotificationModel.countDocuments({ userId: uid, readAt: null }),
    ]);
    return {
      unread,
      items: rows.map((n) => ({
        id: String(n._id),
        kind: n.kind,
        title: n.title,
        body: n.body ?? "",
        read: Boolean(n.readAt),
        createdAt: new Date(n.createdAt).toISOString(),
      })),
    };
  };

  const markRead = async (userId: string, ids?: string[]) => {
    const filter: Record<string, unknown> = { userId: oid(userId), readAt: null };
    if (ids?.length) filter._id = { $in: ids.map(oid) };
    const res = await NotificationModel.updateMany(filter, { $set: { readAt: new Date() } });
    return { marked: res.modifiedCount };
  };

  return Object.freeze({ notify, notifyMany, listForUser, markRead });
};

export type NotificationsService = ReturnType<typeof makeNotificationsService>;
