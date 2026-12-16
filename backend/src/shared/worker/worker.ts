import { randomUUID } from "node:crypto";
import type { Types } from "mongoose";
import { JobModel, type IJob } from "../queue/job.model.js";
import { getJobHandler, PermanentJobError } from "./jobRegistry.js";
import { logger } from "../logger/logger.js";

const DEFAULT_LEASE_MS = 60_000;
const POLL_INTERVAL_MS = 2_000;
/** Jobs run side by side in one process (video encodes also wait for each other, see the lessons module). */
const CONCURRENCY = 2;

type Daily = { name: string; run: () => Promise<unknown> };

/**
 * The womens worker (lease + heartbeat + backoff), plus: two jobs at a time, teachers take turns
 * (`payload.teacherId`: a teacher with nothing running goes first, so one teacher's 20 videos do not
 * hold everyone else up), permanent errors are not retried, and daily tasks (the video purge).
 */
export class BackgroundWorker {
  private workerId = `worker-${randomUUID().slice(0, 8)}`;
  private isRunning = false;
  private running = 0;
  private pollTimeout: NodeJS.Timeout | null = null;
  private dailyTimer: NodeJS.Timeout | null = null;
  private daily: Daily[] = [];
  lastBeat: Date | null = null;

  private backoffMs(attempts: number): number {
    return Math.min(1000 * Math.pow(2, attempts + 4), 15 * 60_000); // 32 s, 64 s ... up to 15 min
  }

  private async claimNextJob(leaseMs: number): Promise<IJob | null> {
    const now = new Date();
    const due = { runAt: { $lte: now }, $or: [{ status: "pending" }, { status: "processing", lockedUntil: { $lt: now } }] };
    const claim = (filter: Record<string, unknown>) =>
      JobModel.findOneAndUpdate(filter, { $set: { status: "processing", workerId: this.workerId, lockedUntil: new Date(now.getTime() + leaseMs) }, $inc: { attempts: 1 } }, { sort: { runAt: 1 }, returnDocument: "after" });
    const busy = (await JobModel.distinct("payload.teacherId", { status: "processing", lockedUntil: { $gte: now } })).filter(Boolean);
    if (busy.length) {
      const fair = await claim({ ...due, "payload.teacherId": { $nin: busy } });
      if (fair) return fair;
    }
    return claim(due);
  }

  private async extendLease(jobId: Types.ObjectId | string, leaseMs: number): Promise<void> {
    await JobModel.updateOne({ _id: jobId, workerId: this.workerId, status: "processing" }, { $set: { lockedUntil: new Date(Date.now() + leaseMs) } });
  }

  async runJob(job: IJob): Promise<void> {
    logger.info({ jobId: job._id, type: job.type, attempt: job.attempts }, "job claimed");
    const handler = getJobHandler(job.type);
    if (!handler) {
      await JobModel.updateOne({ _id: job._id }, { $set: { status: "failed", lastError: `No handler for job type ${job.type}` }, $unset: { lockedUntil: "" } });
      return;
    }
    const heartbeat = setInterval(() => void this.extendLease(job._id as Types.ObjectId, DEFAULT_LEASE_MS).catch((err) => logger.warn({ err, jobId: job._id }, "could not extend job lease")), DEFAULT_LEASE_MS / 3);
    try {
      await handler(job, { saveProgress: async (progress) => void (await JobModel.updateOne({ _id: job._id }, { $set: { progress } })) });
      await JobModel.updateOne({ _id: job._id }, { $set: { status: "done", lastError: null }, $unset: { lockedUntil: "" } });
      logger.info({ jobId: job._id, type: job.type }, "job done");
    } catch (err: any) {
      const exhausted = err instanceof PermanentJobError || job.attempts >= job.maxAttempts;
      const message = String(err?.message || err).slice(0, 1000);
      logger.error({ err, jobId: job._id, type: job.type, exhausted }, "job failed");
      await JobModel.updateOne(
        { _id: job._id },
        { $set: exhausted ? { status: "failed", lastError: message } : { status: "pending", lastError: message, runAt: new Date(Date.now() + this.backoffMs(job.attempts)) }, $unset: { lockedUntil: "" } }
      );
      const onFail = (handler as { onFinalFailure?: (job: IJob, message: string) => Promise<void> }).onFinalFailure;
      if (exhausted && onFail) await onFail(job, message).catch(() => undefined);
    } finally {
      clearInterval(heartbeat);
    }
  }

  /** Claims and runs one job; true when there was one. Tests call this directly. */
  async runOnce(): Promise<boolean> {
    const job = await this.claimNextJob(DEFAULT_LEASE_MS);
    if (!job) return false;
    await this.runJob(job);
    return true;
  }

  private async loop(): Promise<void> {
    if (!this.isRunning) return;
    this.lastBeat = new Date();
    try {
      while (this.isRunning && this.running < CONCURRENCY) {
        const job = await this.claimNextJob(DEFAULT_LEASE_MS);
        if (!job) break;
        this.running += 1;
        void this.runJob(job).finally(() => {
          this.running -= 1;
          if (this.isRunning) setImmediate(() => void this.loop());
        });
      }
    } catch (err) {
      logger.error({ err }, "worker loop error");
    }
    if (this.isRunning) {
      if (this.pollTimeout) clearTimeout(this.pollTimeout);
      this.pollTimeout = setTimeout(() => void this.loop(), POLL_INTERVAL_MS);
    }
  }

  /** Runs once at start and then every 24 hours while the worker runs. */
  addDailyTask(name: string, run: () => Promise<unknown>): void {
    this.daily.push({ name, run });
  }

  private runDaily(): void {
    for (const task of this.daily) void task.run().catch((err) => logger.error({ err, task: task.name }, "daily task failed"));
  }

  start(): void {
    if (this.isRunning) return;
    this.isRunning = true;
    logger.info({ workerId: this.workerId }, "background worker started");
    void this.loop();
    this.runDaily();
    this.dailyTimer = setInterval(() => this.runDaily(), 24 * 3600_000);
    this.dailyTimer.unref();
  }

  stop(): void {
    if (!this.isRunning) return;
    this.isRunning = false;
    if (this.pollTimeout) clearTimeout(this.pollTimeout);
    if (this.dailyTimer) clearInterval(this.dailyTimer);
    this.pollTimeout = this.dailyTimer = null;
    logger.info({ workerId: this.workerId }, "background worker stopped");
  }

  get alive(): boolean {
    return this.isRunning;
  }
}

export const worker = new BackgroundWorker();
export default worker;
