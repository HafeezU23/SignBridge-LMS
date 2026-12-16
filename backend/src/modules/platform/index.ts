import type { Router } from "express";
import { makePlatformRoutes } from "./internal/http/platform.routes.js";
import { makePlatformService, type PlatformDeps } from "./internal/services/platform.service.js";
import type { PlatformSettings } from "./internal/validator/platform.validator.js";

export type { PlatformDeps, PlatformSettings };

export interface PlatformPublicApi {
  settings(): Promise<PlatformSettings>;
  activeSignPack(): Promise<string | null>;
  setActiveSignPack(packId: string | null): Promise<void>;
}

export interface PlatformModule {
  name: "platform";
  router: Router;
  api: PlatformPublicApi;
}

/** Platform settings (shared `settings` rows) and processing jobs for admins. Only src/app.ts imports this. */
export const createPlatformModule = (deps: PlatformDeps): PlatformModule => {
  const platform = makePlatformService(deps);
  return Object.freeze({
    name: "platform" as const,
    router: makePlatformRoutes(platform),
    api: Object.freeze({
      settings: platform.settings,
      activeSignPack: platform.activeSignPack,
      setActiveSignPack: platform.setActiveSignPack,
    }),
  });
};

export default createPlatformModule;
