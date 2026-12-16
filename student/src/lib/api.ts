/**
 * The portal's only way to the API: `window.edupercept.request` (desktop app main process).
 * The portal never sees a token; the app adds `Authorization: DPoP …` and a proof signed with the
 * computer's device key. In a normal browser there is no bridge, so nothing can be loaded.
 * If the session ends (signed in on another computer, expired), the app itself closes this window
 * and shows its sign-in screen.
 */
import type { ApiMethod } from "@/types";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Please try again.");
export const errorCode = (e: unknown) => (e instanceof ApiError ? e.code : undefined);

/** Field messages from a VALIDATION error, by field name. */
export const fieldErrors = (e: unknown): Record<string, string> => {
  const issues = e instanceof ApiError ? (e.details as { issues?: { field: string; message: string }[] } | undefined)?.issues : undefined;
  return Object.fromEntries((issues ?? []).map((i) => [i.field, i.message]));
};

export const desktopBridge = () => (typeof window === "undefined" ? undefined : window.edupercept);

export async function api<T>(path: string, options: { method?: ApiMethod; body?: unknown } = {}): Promise<T> {
  const bridge = desktopBridge();
  if (!bridge) throw new ApiError(0, "NOT_DESKTOP", "Open EduPercept in the desktop app.");
  const res = await bridge.request<T>(options.method ?? "GET", path, options.body);
  if (!res.ok) throw new ApiError(res.status, res.code, res.message, res.details);
  return res.data;
}

/** The same for the desktop app's file calls (upload, replace, open), which answer like `request`. */
export async function unwrap<T>(call: Promise<import("@/types").BridgeResponse<T>> | undefined): Promise<T> {
  if (!call) throw new ApiError(0, "NOT_DESKTOP", "Open EduPercept in the desktop app.");
  const res = await call;
  if (!res.ok) throw new ApiError(res.status, res.code, res.message, res.details);
  return res.data;
}
