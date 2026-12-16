import type { Router } from "express";
import { queue } from "../../shared/index.js";
import { JOB_BUILD_TIMELINE } from "./internal/constants/signs.js";
import { registerSignJobs } from "./internal/events/signJobs.js";
import { makeSignsRoutes } from "./internal/http/signs.routes.js";
import type { SignsActivityPort, SignsDeps, SignsLessonsPort, SignsSettingsPort, SignsViewer } from "./internal/services/ports.js";
import { makeSignsService } from "./internal/services/signs.service.js";
import { makeTimelineService } from "./internal/services/timeline.service.js";

export type { SignsActivityPort, SignsDeps, SignsLessonsPort, SignsSettingsPort, SignsViewer };

export interface SignsPublicApi {
  buildTimeline(lessonId: string): Promise<boolean>;
  enqueueTimeline(lessonId: string): Promise<void>;
  importPack(packId: string): Promise<void>;
  onJobRetry(job: { type: string; payload: Record<string, unknown> }): Promise<void>;
}

export interface SignsModule {
  name: "signs";
  router: Router;
  api: SignsPublicApi;
}

/**
 * Sign language library and lesson sign timelines (shared `signs`, `sign_packs`, `sign_timelines`).
 * Only src/app.ts imports this.
 */
export const createSignsModule = (deps: SignsDeps): SignsModule => {
  const timelines = makeTimelineService(deps);
  const signs = makeSignsService(deps, timelines);
  registerSignJobs(timelines, signs);
  return Object.freeze({
    name: "signs" as const,
    router: makeSignsRoutes(signs),
    api: Object.freeze({
      buildTimeline: timelines.buildTimeline,
      enqueueTimeline: async (lessonId: string) => {
        await queue.enqueue(JOB_BUILD_TIMELINE, { lessonId });
      },
      importPack: signs.importPack,
      onJobRetry: signs.onJobRetry,
    }),
  });
};

export default createSignsModule;
