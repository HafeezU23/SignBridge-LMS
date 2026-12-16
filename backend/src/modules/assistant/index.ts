import type { Router } from "express";
import { registerAssistantJobs } from "./internal/events/indexJobs.js";
import { makeAssistantRoutes } from "./internal/http/assistant.routes.js";
import { makeAssistantService } from "./internal/services/assistant.service.js";
import { makeMaterialIndexService } from "./internal/services/materialIndex.service.js";
import type { AssistantActivityPort, AssistantCalendarPort, AssistantCoursesPort, AssistantDeps, AssistantLessonsPort, AssistantSurveysPort } from "./internal/services/ports.js";
import { makeToolsService } from "./internal/services/tools.service.js";

export type {
  AssistantActivityPort,
  AssistantCalendarPort,
  AssistantCoursesPort,
  AssistantDeps,
  AssistantLessonsPort,
  AssistantSurveysPort,
};
export type { AssistantAction, AssistantPage, AssistantPlace, AssistantReply, MediaCommand, StudentContext } from "./internal/constants/assistant.js";
export { appCommand } from "./internal/utils/commands.js";
export { answerAssistant, answerByRules, applyChoice } from "./internal/utils/brain.js";
export { plainText, setAgentRunnerForTests, type AgentRunnerFn } from "./internal/utils/llm.js";
export { setAssistantSttForTests, type AssistantSttFn } from "./internal/utils/stt.js";
export { chunkText, setEmbedderForTests, type EmbedderFn } from "./internal/services/materialIndex.service.js";

export interface AssistantPublicApi {
  indexMaterial(materialId: string): Promise<void>;
  indexLesson(lessonId: string): Promise<void>;
  onJobRetry(job: { type: string; payload: Record<string, unknown> }): Promise<void>;
}

export interface AssistantModule {
  name: "assistant";
  router: Router;
  api: AssistantPublicApi;
}

/** Voice & chat assistant + material search (`material_chunks` collection). Only src/app.ts imports this. */
export const createAssistantModule = (deps: AssistantDeps): AssistantModule => {
  const index = makeMaterialIndexService(deps);
  const tools = makeToolsService(deps, index);
  const service = makeAssistantService(deps, index, tools);
  registerAssistantJobs(index);
  return Object.freeze({
    name: "assistant" as const,
    router: makeAssistantRoutes(service),
    api: Object.freeze({
      indexMaterial: service.indexMaterialNow,
      indexLesson: service.indexLessonNow,
      onJobRetry: service.onJobRetry,
    }),
  });
};

export default createAssistantModule;
