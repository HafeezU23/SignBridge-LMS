import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { Request, Response, NextFunction } from "express";

export interface RequestContext {
  requestId: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  device?: string | null;
  actorId?: string | null;
  actorRole?: string | null;
}

/** "EduPercept app on Windows", "Chrome on Windows"... (shown in device lists and activity logs) */
export const deviceLabel = (userAgent?: string | null): string => {
  if (!userAgent) return "Unknown device";
  const os = /windows/i.test(userAgent)
    ? "Windows"
    : /mac os x|macintosh/i.test(userAgent)
      ? "Mac"
      : /android/i.test(userAgent)
        ? "Android"
        : /iphone|ipad/i.test(userAgent)
          ? "iPhone"
          : /linux/i.test(userAgent)
            ? "Linux"
            : "unknown system";
  if (/EduPercept-Desktop/i.test(userAgent)) return `EduPercept app on ${os}`;
  const browser = /edg\//i.test(userAgent)
    ? "Edge"
    : /firefox\//i.test(userAgent)
      ? "Firefox"
      : /chrome\//i.test(userAgent)
        ? "Chrome"
        : /safari\//i.test(userAgent)
          ? "Safari"
          : "Browser";
  return `${browser} on ${os}`;
};

const storage = new AsyncLocalStorage<RequestContext>();

export const getRequestContext = (): RequestContext | undefined => storage.getStore();

export const requestContextMiddleware = (req: Request, res: Response, next: NextFunction): void => {
  const incoming = req.headers["x-request-id"];
  const requestId = typeof incoming === "string" && /^[\w-]{8,64}$/.test(incoming) ? incoming : randomUUID();
  // `trust proxy` is set in app.ts, so req.ip already honours X-Forwarded-For from our own proxy only
  const ipAddress = req.ip || req.socket.remoteAddress || null;
  const userAgent = (req.headers["user-agent"] as string | undefined) || null;
  res.setHeader("x-request-id", requestId);
  storage.run({ requestId, ipAddress, userAgent, device: deviceLabel(userAgent) }, () => next());
};
