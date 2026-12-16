import type { Router } from "express";
import { makeActivityRoutes } from "./internal/http/activity.routes.js";
import { makeActivityService, type ActivityEntry, type PeoplePort, type Person } from "./internal/services/activity.service.js";

export type { ActivityEntry, PeoplePort, Person };

export interface ActivityPublicApi {
  /** Records an action (ip + device from the request context). Never throws. */
  log(entry: ActivityEntry): Promise<void>;
  recent(limit?: number): ReturnType<ReturnType<typeof makeActivityService>["recent"]>;
  signInsPerDay(days?: number): Promise<{ day: string; signIns: number; people: number }[]>;
  distinctTargets(actorId: string, action: string, since: Date): Promise<number>;
  recentForActor(actorId: string, days?: number): Promise<{ createdAt: string; text: string; target: string | null }[]>;
}

export interface ActivityModule {
  name: "activity";
  router: Router;
  api: ActivityPublicApi;
}

/**
 * Activity logs (shared `activity_logs` collection with HunarHubApp). Needs the people port from
 * identity for names and the who / search filters. Only src/app.ts imports this file.
 */
export const createActivityModule = (deps: { people: PeoplePort }): ActivityModule => {
  const service = makeActivityService(deps.people);
  return Object.freeze({
    name: "activity" as const,
    router: makeActivityRoutes(service),
    api: Object.freeze({
      log: service.log,
      recent: service.recent,
      signInsPerDay: service.signInsPerDay,
      distinctTargets: service.distinctTargets,
      recentForActor: service.recentForActor,
    }),
  });
};

export default createActivityModule;
