import type { Router } from "express";
import { makeSurveysRoutes } from "./internal/http/surveys.routes.js";
import type { SurveysActivityPort, SurveysDeps, SurveysPeoplePort } from "./internal/services/ports.js";
import { makeSurveysService } from "./internal/services/surveys.service.js";

export type { SurveysActivityPort, SurveysDeps, SurveysPeoplePort };

export interface SurveysPublicApi {
  pendingForTeacher(teacherId: string): Promise<{ id: string; title: string; required: boolean }[]>;
}

export interface SurveysModule {
  name: "surveys";
  router: Router;
  api: SurveysPublicApi;
}

/** Teacher surveys (`surveys`, `survey_responses`). Only src/app.ts imports this. */
export const createSurveysModule = (deps: SurveysDeps): SurveysModule => {
  const service = makeSurveysService(deps);
  return Object.freeze({
    name: "surveys" as const,
    router: makeSurveysRoutes(service),
    api: Object.freeze({ pendingForTeacher: service.pendingForTeacher }),
  });
};

export default createSurveysModule;
