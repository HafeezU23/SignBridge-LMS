import type { Router } from "express";
import { makeNotificationsRoutes } from "./internal/http/notifications.routes.js";
import type { NotificationKind } from "./internal/models/notification.model.js";
import { makeNotificationsService } from "./internal/services/notifications.service.js";

export type { NotificationKind };

export interface NotificationsPublicApi {
  notify(userId: string, kind: NotificationKind, title: string, body?: string): Promise<void>;
  notifyMany(userIds: string[], kind: NotificationKind, title: string, body?: string): Promise<void>;
}

export interface NotificationsModule {
  name: "notifications";
  router: Router;
  api: NotificationsPublicApi;
}

/** In-app notification bell (`notifications` collection). Only src/app.ts imports this. */
export const createNotificationsModule = (): NotificationsModule => {
  const service = makeNotificationsService();
  return Object.freeze({
    name: "notifications" as const,
    router: makeNotificationsRoutes(service),
    api: Object.freeze({ notify: service.notify, notifyMany: service.notifyMany }),
  });
};

export default createNotificationsModule;
