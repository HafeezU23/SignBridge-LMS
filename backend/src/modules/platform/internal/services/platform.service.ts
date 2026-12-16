/**
 * Platform settings (HunarHubApp Admin → Settings, same `settings` rows) and the processing jobs
 * admins can see and retry. Settings are cached for 30 s: they are read on every upload.
 */
import type { PipelineStage } from "mongoose";
import { aggregatePage, config, JobModel, notFound, worker, type IJob } from "../../../../shared/index.js";
import { SettingModel } from "../models/setting.model.js";
import { DEFAULT_SETTINGS, type PlatformSettings } from "../validator/platform.validator.js";

export interface PlatformDeps {
  activity?: { log(entry: { actorId?: string | null; action: string; targetType?: string; targetId?: string; meta?: Record<string, unknown> }): Promise<void> };
  /** Puts a lesson back in "waiting" when an admin retries its job. */
  onJobRetry?(job: { type: string; payload: Record<string, unknown> }): Promise<void>;
}

const CACHE_MS = 30_000;
let cache: { at: number; value: PlatformSettings } | null = null;

export const makePlatformService = (deps: PlatformDeps) => {
  const settings = async (): Promise<PlatformSettings> => {
    if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;
    const rows = await SettingModel.find({ key: { $in: Object.keys(DEFAULT_SETTINGS) } }).lean().exec();
    const value = { ...DEFAULT_SETTINGS } as PlatformSettings;
    for (const row of rows) if (typeof row.value === "number") value[row.key as keyof PlatformSettings] = row.value;
    cache = { at: Date.now(), value };
    return value;
  };

  const save = async (actorId: string, input: Partial<PlatformSettings>) => {
    await SettingModel.bulkWrite(Object.entries(input).map(([key, value]) => ({ updateOne: { filter: { key }, update: { $set: { key, value } }, upsert: true } })));
    cache = null;
    void deps.activity?.log({ actorId, action: "settings.update", targetType: "settings", meta: { keys: Object.keys(input) } }).catch(() => undefined);
    return view();
  };

  /** The settings page: values, and whether the pieces behind them are set up. */
  const view = async () => {
    const [values, counts] = await Promise.all([
      settings(),
      JobModel.aggregate<{ _id: string; n: number }>([{ $group: { _id: "$status", n: { $sum: 1 } } }]),
    ]);
    const byStatus = Object.fromEntries(counts.map((c) => [c._id, c.n]));
    return {
      settings: values,
      system: {
        videoKey: Boolean(config.video.keyMasterKey),
        storage: Boolean(config.r2.accountId && config.r2.accessKeyId && config.r2.secretAccessKey),
        workerRunning: worker.alive,
        purgeAfterDays: config.video.purgeAfterDays,
        groqStt: Boolean(config.ai.groqApiKey),
        geminiOcr: Boolean(config.ai.geminiApiKey),
      },
      jobs: { waiting: byStatus.pending ?? 0, running: byStatus.processing ?? 0, failed: byStatus.failed ?? 0 },
    };
  };

  const jobRow = (j: IJob & { _id: unknown }) => ({
    id: String(j._id),
    type: j.type,
    status: j.status,
    attempts: j.attempts,
    maxAttempts: j.maxAttempts,
    percent: typeof j.progress?.percent === "number" ? j.progress.percent : null,
    error: j.lastError ?? null,
    lessonId: typeof j.payload?.lessonId === "string" ? j.payload.lessonId : null,
    createdAt: new Date(j.createdAt).toISOString(),
    updatedAt: new Date(j.updatedAt).toISOString(),
  });

  const jobs = async (status: string, page: number) => {
    const stages: PipelineStage[] = status === "all" ? [] : [{ $match: { status } }];
    const result = await aggregatePage<IJob & { _id: unknown }>(JobModel, { filter: stages, sort: { createdAt: -1, _id: -1 }, page });
    return { ...result, items: result.items.map(jobRow) };
  };

  const retryJob = async (actorId: string, id: string) => {
    const job = await JobModel.findOneAndUpdate({ _id: id, status: "failed" }, { $set: { status: "pending", attempts: 0, runAt: new Date(), lastError: null, progress: null } }, { returnDocument: "after" }).lean<IJob & { _id: unknown }>().exec();
    if (!job) throw notFound("This job does not exist or has not failed.", { code: "NOT_FOUND" });
    await deps.onJobRetry?.({ type: job.type, payload: job.payload ?? {} }).catch(() => undefined);
    void deps.activity?.log({ actorId, action: "job.retry", targetType: "job", targetId: id }).catch(() => undefined);
    return jobRow(job);
  };

  const activeSignPack = async (): Promise<string | null> => {
    const row = await SettingModel.findOne({ key: "activeSignPack" }).lean().exec();
    return row && typeof row.value === "string" && row.value ? row.value : null;
  };

  const setActiveSignPack = async (packId: string | null): Promise<void> => {
    await SettingModel.updateOne({ key: "activeSignPack" }, { $set: { key: "activeSignPack", value: packId } }, { upsert: true });
  };

  return Object.freeze({ settings, save, view, jobs, retryJob, activeSignPack, setActiveSignPack });
};

export type PlatformService = ReturnType<typeof makePlatformService>;
