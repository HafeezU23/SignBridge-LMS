import type { IJob } from "../queue/job.model.js";

export interface JobHandlerContext {
  saveProgress: (progress: Record<string, unknown>) => Promise<void>;
}

export type JobHandler = (job: IJob, ctx: JobHandlerContext) => Promise<void>;

/** Thrown for errors that will never succeed (a damaged video): no retry. */
export class PermanentJobError extends Error {}

const registry = new Map<string, JobHandler>();

export const registerJobHandler = (type: string, handler: JobHandler): void => {
  registry.set(type, handler);
};

export const getJobHandler = (type: string): JobHandler | undefined => registry.get(type);
