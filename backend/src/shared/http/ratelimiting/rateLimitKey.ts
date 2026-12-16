import type { Request } from "express";
import { ipKeyGenerator } from "express-rate-limit";

/** IP + route section (+ user agent), so one office IP does not share a single quota and sections don't eat each other's. */
export const getRateLimitKey = (req: Request): string => {
  const ip = ipKeyGenerator(req.ip || req.socket?.remoteAddress || "127.0.0.1");
  const path = req.baseUrl || req.originalUrl || "";
  const section = path.match(/\/api\/([^/?#]+)/i)?.[1]?.toLowerCase() ?? "global";
  const ua = typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"].replace(/\s+/g, "").slice(0, 40) : "";
  return `${ip}_${ua}_${section}`;
};
