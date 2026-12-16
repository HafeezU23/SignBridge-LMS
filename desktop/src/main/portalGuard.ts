/**
 * What the web portal may ask the main process to call. The portal is a website, so it is treated
 * as less trusted than the native screens: it may only call `/api/...` paths, never the sign-in,
 * token, refresh or admin routes (those belong to the native SSO client and the admin website).
 */
import type { ApiMethod } from "../shared/bridge";

const METHODS: readonly ApiMethod[] = ["GET", "POST", "PATCH", "DELETE"];
const BLOCKED = [
  /^\/api\/identity\/auth\/(sign-in|token|refresh|password\/forgot|password\/reset)(\/|$|\?)/,
  /^\/api\/identity\/admin(\/|$|\?)/,
  /^\/api\/admin(\/|$|\?)/,
  // Admin parts of other modules: /api/courses/admin, /api/email/admin...
  /^\/api\/[a-z-]+\/admin(\/|$|\?)/,
  // Video playlist + key and upload part links: only the main process fetches these (media.ts, lessonUploads.ts)
  /^\/api\/lessons\/(student|teacher)\/lessons\/[^/?]+\/(playlist\.m3u8|key|upload)(\/|$|\?)/,
];
const MAX_BODY_BYTES = 1_000_000;

export const checkPortalRequest = (method: unknown, path: unknown, body: unknown): string | null => {
  if (typeof method !== "string" || !METHODS.includes(method as ApiMethod)) return "Method not allowed.";
  if (typeof path !== "string" || path.length > 2048) return "Bad path.";
  if (!/^\/api\/[A-Za-z0-9\-._~/%?=&,:+]*$/.test(path) || path.includes("..") || path.includes("//")) return "Bad path.";
  if (BLOCKED.some((re) => re.test(path))) return "This request is not allowed from the portal.";
  if (body !== undefined) {
    if (method === "GET") return "GET requests have no body.";
    let size = 0;
    try {
      size = Buffer.byteLength(JSON.stringify(body));
    } catch {
      return "Body is not JSON.";
    }
    if (size > MAX_BODY_BYTES) return "Request is too large.";
  }
  return null;
};
