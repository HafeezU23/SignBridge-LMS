/**
 * Activity logs: write (never breaks the action), list 10 a page with who / period / search
 * filters (Pakistan days), CSV, recent rows and sign-ins per day for the overview.
 * Names come from the identity module through the injected `people` port (modules never import each other).
 */
import mongoose, { type PipelineStage } from "mongoose";
import { aggregatePage, cleanSearch, csvCell, deviceLabel, getRequestContext, logger } from "../../../../shared/index.js";
import { ACTIVITY_KEEP_DAYS, PKT_OFFSET_MINUTES, QUIET_ACTIONS, SENTENCES } from "../constants/activity.js";
import { ActivityLogModel, type IActivityLog } from "../models/activityLog.model.js";
import type { ActivityQuery } from "../validator/activity.validator.js";

export interface Person {
  id: string;
  name: string;
  email: string;
  role: "student" | "teacher" | "admin";
  adminRole: string | null;
}

export interface PeoplePort {
  byIds(ids: string[]): Promise<Person[]>;
  /** Ids of the people matching a role and/or search text. */
  idsMatching(filter: { role?: Person["role"]; q?: string }): Promise<string[]>;
}

export interface ActivityEntry {
  actorId?: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  meta?: Record<string, unknown>;
}

const DAY = 86_400_000;
const OFFSET = PKT_OFFSET_MINUTES * 60_000;
const startOfDay = (time: number) => Math.floor((time + OFFSET) / DAY) * DAY - OFFSET;
const dayStart = (day: string) => Date.parse(`${day}T00:00:00Z`) - OFFSET;
const dayKey = (time: number) => new Date(time + OFFSET).toISOString().slice(0, 10);

export const describeAction = (action: string) => {
  const known = SENTENCES[action];
  if (known) return known;
  const words = action.replace(/[._]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export const activityPeriod = (query: Pick<ActivityQuery, "range" | "from" | "to">, now = Date.now()): { from?: Date; to?: Date } => {
  if (query.from || query.to) {
    return {
      from: query.from ? new Date(dayStart(query.from)) : undefined,
      to: query.to ? new Date(dayStart(query.to) + DAY - 1) : undefined,
    };
  }
  const back = { all: null, today: 0, "7d": 6, "30d": 29 }[query.range];
  return back === null ? {} : { from: new Date(startOfDay(now) - back * DAY) };
};

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";

type Row = Pick<IActivityLog, "_id" | "actorId" | "action" | "targetType" | "targetId" | "ip" | "userAgent" | "meta" | "createdAt">;

export const makeActivityService = (people: PeoplePort) => {
  const log = async (entry: ActivityEntry): Promise<void> => {
    const ctx = getRequestContext();
    try {
      await ActivityLogModel.create({
        ...entry,
        actorId: entry.actorId && mongoose.isValidObjectId(entry.actorId) ? entry.actorId : undefined,
        ip: ctx?.ipAddress ?? undefined,
        userAgent: ctx?.userAgent?.slice(0, 300) || undefined,
      });
    } catch (err) {
      logger.error({ err, action: entry.action }, "activity log write failed");
    }
  };

  /** Time first (createdAt index), then the people filter as an $in of ids from identity. */
  const filterStages = async (query: ActivityQuery): Promise<PipelineStage[] | null> => {
    const match: Record<string, unknown> = {};
    const { from, to } = activityPeriod(query);
    if (from || to) match.createdAt = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
    const q = cleanSearch(query.q);
    if (query.who !== "all" || q) {
      const ids = await people.idsMatching({ role: query.who === "all" ? undefined : query.who, q });
      if (!ids.length) return null;
      match.actorId = { $in: ids.map((id) => new mongoose.Types.ObjectId(id)) };
    }
    return [{ $match: match }];
  };

  const describeRows = async (rows: Row[]) => {
    const ids = new Set<string>();
    for (const r of rows) {
      if (r.actorId) ids.add(String(r.actorId));
      if (r.targetType === "user" && r.targetId && mongoose.isValidObjectId(r.targetId)) ids.add(r.targetId);
    }
    const found = ids.size ? await people.byIds([...ids]) : [];
    const byId = new Map(found.map((p) => [p.id, p]));
    return rows.map((row) => {
      const meta = (row.meta ?? {}) as Record<string, unknown>;
      const person = row.actorId ? byId.get(String(row.actorId)) : undefined;
      let target = typeof meta.label === "string" ? meta.label : typeof meta.title === "string" ? meta.title : undefined;
      if (!target && row.targetType === "user" && row.targetId && row.targetId !== String(row.actorId)) target = byId.get(row.targetId)?.name;
      return {
        id: String(row._id),
        createdAt: new Date(row.createdAt).toISOString(),
        action: row.action,
        text: describeAction(row.action),
        target: target ?? null,
        actor: person ? { ...person, initials: initials(person.name) } : null,
        ip: row.ip ?? null,
        device: deviceLabel(row.userAgent),
      };
    });
  };

  const list = async (query: ActivityQuery) => {
    const filter = await filterStages(query);
    const empty = { items: [], total: 0, page: 1, pageSize: 10, totalPages: 1 };
    const result = filter ? await aggregatePage<Row>(ActivityLogModel, { filter, sort: { createdAt: -1, _id: -1 }, page: query.page }) : empty;
    return { ...result, q: cleanSearch(query.q), items: await describeRows(result.items), keepDays: ACTIVITY_KEEP_DAYS };
  };

  const csv = async (query: ActivityQuery): Promise<string> => {
    const filter = await filterStages(query);
    const rows = filter ? await ActivityLogModel.aggregate<Row>([...filter, { $sort: { createdAt: -1, _id: -1 } }, { $limit: 10_000 }]) : [];
    const items = await describeRows(rows);
    const header = ["time_utc", "name", "email", "role", "what", "on", "action", "device", "ip"];
    const lines = items.map((i) =>
      [i.createdAt, i.actor?.name, i.actor?.email, i.actor ? (i.actor.adminRole === "super" ? "super admin" : i.actor.role) : "", i.text, i.target, i.action, i.device, i.ip]
        .map(csvCell)
        .join(",")
    );
    return [header.join(","), ...lines].join("\n");
  };

  const recent = async (limit = 5) => {
    const rows = await ActivityLogModel.find({ action: { $nin: QUIET_ACTIONS } })
      .sort({ createdAt: -1, _id: -1 })
      .limit(Math.min(Math.max(1, limit), 10))
      .lean<Row[]>();
    return describeRows(rows);
  };

  /** Sign-ins per Pakistan day for the last `days` days (oldest first, zeros included). */
  const signInsPerDay = async (days = 14) => {
    const from = startOfDay(Date.now()) - (days - 1) * DAY;
    const rows = await ActivityLogModel.aggregate<{ _id: string; n: number; people: number }>([
      { $match: { action: "auth.login", createdAt: { $gte: new Date(from) } } },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "+05:00" } },
          n: { $sum: 1 },
          actors: { $addToSet: "$actorId" },
        },
      },
      { $project: { n: 1, people: { $size: "$actors" } } },
    ]);
    const byDay = new Map(rows.map((r) => [r._id, r]));
    return Array.from({ length: days }, (_, i) => {
      const key = dayKey(from + i * DAY);
      return { day: key, signIns: byDay.get(key)?.n ?? 0, people: byDay.get(key)?.people ?? 0 };
    });
  };

  /** How many different targets this person acted on since a time (e.g. lessons whose key they asked for). */
  const distinctTargets = async (actorId: string, action: string, since: Date): Promise<number> => {
    if (!mongoose.isValidObjectId(actorId)) return 0;
    return (await ActivityLogModel.distinct("targetId", { actorId: new mongoose.Types.ObjectId(actorId), action, createdAt: { $gte: since } })).length;
  };

  /** Recent non-assistant actions of one person for `get_my_activity` assistant tool. */
  const recentForActor = async (actorId: string, days = 7) => {
    if (!mongoose.isValidObjectId(actorId)) return [];
    const since = new Date(Date.now() - Math.min(90, Math.max(1, days)) * DAY);
    const rows = await ActivityLogModel.find({ actorId: new mongoose.Types.ObjectId(actorId), createdAt: { $gte: since }, action: { $ne: "assistant.ask" } })
      .sort({ createdAt: -1 })
      .limit(40)
      .select("action meta createdAt")
      .lean<Pick<IActivityLog, "action" | "meta" | "createdAt">[]>();
    return rows.map((r) => {
      const meta = (r.meta ?? {}) as Record<string, unknown>;
      const target = typeof meta.title === "string" ? meta.title : typeof meta.label === "string" ? meta.label : null;
      return {
        createdAt: new Date(r.createdAt).toISOString(),
        text: describeAction(r.action),
        target: target ? target : null,
      };
    });
  };

  return Object.freeze({ log, list, csv, recent, signInsPerDay, distinctTargets, recentForActor });
};

export type ActivityService = ReturnType<typeof makeActivityService>;
