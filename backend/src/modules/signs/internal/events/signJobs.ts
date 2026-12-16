import { PermanentJobError, registerJobHandler, type IJob } from "../../../../shared/index.js";
import { JOB_BUILD_TIMELINE, JOB_IMPORT_SIGN_PACK } from "../constants/signs.js";
import type { SignsService } from "../services/signs.service.js";
import type { TimelineService } from "../services/timeline.service.js";

export const registerSignJobs = (timelines: TimelineService, signs: SignsService): void => {
  registerJobHandler(JOB_BUILD_TIMELINE, async (job: IJob) => {
    const lessonId = String(job.payload.lessonId ?? "");
    if (!lessonId) throw new PermanentJobError("Missing lessonId.");
    const ok = await timelines.buildTimeline(lessonId);
    if (!ok) throw new PermanentJobError("Lesson has no captions yet.");
  });

  registerJobHandler(JOB_IMPORT_SIGN_PACK, async (job: IJob) => {
    const packId = String(job.payload.packId ?? "");
    if (!packId) throw new PermanentJobError("Missing packId.");
    await signs.importPack(packId);
  });
};
