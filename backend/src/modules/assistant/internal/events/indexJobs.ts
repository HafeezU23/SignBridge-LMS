import { registerJobHandler, type IJob } from "../../../../shared/index.js";
import { JOB_INDEX_CAPTIONS, JOB_INDEX_MATERIAL } from "../constants/assistant.js";
import type { MaterialIndexService } from "../services/materialIndex.service.js";

export const registerAssistantJobs = (index: MaterialIndexService): void => {
  registerJobHandler(JOB_INDEX_MATERIAL, async (job: IJob) => {
    const materialId = String(job.payload.materialId ?? "");
    if (materialId) await index.indexMaterial(materialId);
  });
  registerJobHandler(JOB_INDEX_CAPTIONS, async (job: IJob) => {
    const lessonId = String(job.payload.lessonId ?? "");
    if (lessonId) await index.indexLessonCaptions(lessonId);
  });
};
