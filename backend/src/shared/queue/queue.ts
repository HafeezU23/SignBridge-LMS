import type { ClientSession } from "mongoose";
import { JobModel, type IJob } from "./job.model.js";
import { logger } from "../logger/logger.js";

export interface EnqueueOptions {
  /** Only one job with this key exists; a second enqueue returns the first. */
  dedupeKey?: string;
  runAt?: Date;
  maxAttempts?: number;
  session?: ClientSession;
}

export interface IQueue {
  enqueue(type: string, payload?: Record<string, unknown>, options?: EnqueueOptions): Promise<IJob>;
}

export class Queue implements IQueue {
  async enqueue(type: string, payload: Record<string, unknown> = {}, options: EnqueueOptions = {}): Promise<IJob> {
    const { dedupeKey, runAt = new Date(), maxAttempts = 5, session } = options;
    try {
      if (dedupeKey) {
        const existing = await JobModel.findOne({ dedupeKey }).session(session ?? null);
        if (existing) return existing;
      }
      const [job] = await JobModel.create([{ type, payload, status: "pending", attempts: 0, maxAttempts, runAt, dedupeKey: dedupeKey || undefined }], { session });
      logger.info({ jobId: job!._id, type }, "job enqueued");
      return job!;
    } catch (err: any) {
      if (err?.code === 11000 && dedupeKey) {
        const existing = await JobModel.findOne({ dedupeKey }).session(session ?? null);
        if (existing) return existing;
      }
      logger.error({ err, type, dedupeKey }, "could not enqueue job");
      throw err;
    }
  }
}

export const queue: IQueue = new Queue();
export default queue;
