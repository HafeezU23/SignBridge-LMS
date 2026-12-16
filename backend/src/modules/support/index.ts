import type { Router } from "express";
import { makeSupportRoutes } from "./internal/http/support.routes.js";
import type { SupportActivityPort, SupportDeps, SupportMailerPort, SupportNotificationsPort, SupportPeoplePort } from "./internal/services/ports.js";
import { makeSupportService } from "./internal/services/support.service.js";

export type { SupportActivityPort, SupportDeps, SupportMailerPort, SupportNotificationsPort, SupportPeoplePort };

export interface SupportModule {
  name: "support";
  router: Router;
}

/** Help Center contact messages (`support_requests`). Only src/app.ts imports this. */
export const createSupportModule = (deps: SupportDeps): SupportModule => {
  const service = makeSupportService(deps);
  return Object.freeze({ name: "support" as const, router: makeSupportRoutes(service) });
};

export default createSupportModule;
