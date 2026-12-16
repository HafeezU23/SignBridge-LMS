/**
 * Calls the EduPercept API (womens admin `lib/api.ts` pattern).
 * The access token lives in memory only; the refresh token is the backend's HttpOnly cookie
 * (`ep_admin_refresh`, path /api/identity/admin/auth) that this code never reads. Both are bound to
 * this browser's DPoP key (lib/dpop.ts). A page load refreshes once, silently, before its first call.
 */
import { ENDPOINTS } from "@/api/endpoints";
import type { ApiResponse } from "@/types";
import { dpopFetch } from "./dpop";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string | undefined,
    message: string,
    public details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Please try again.");

/** Field messages from a 400 (`details.issues: [{field, message}]`). */
export function fieldErrors(e: unknown): Record<string, string> {
  if (!(e instanceof ApiError)) return {};
  const issues = (e.details?.issues as { field?: string; path?: string; message: string }[] | undefined) ?? [];
  const out: Record<string, string> = {};
  for (const i of issues) {
    const key = i.field ?? i.path ?? "";
    if (key && !out[key]) out[key] = i.message;
  }
  return out;
}

interface Memory {
  accessToken: string | null;
  onSessionEnded: () => void;
  refreshing: Promise<boolean> | null;
  startup: Promise<void> | null;
}
const memory = ((globalThis as { __epAdminAuth?: Memory }).__epAdminAuth ??= {
  accessToken: null,
  onSessionEnded: () => {},
  refreshing: null,
  startup: null,
});

export const setAccessToken = (token: string | null) => {
  memory.accessToken = token;
};
export const whenSessionEnds = (handler: () => void) => {
  memory.onSessionEnded = handler;
};

/** One refresh at a time across every tab: the cookie rotates, and reusing an old one ends the session. */
const oneTabAtATime = (fn: () => Promise<boolean>) =>
  typeof navigator !== "undefined" && navigator.locks ? navigator.locks.request("ep-admin-refresh", fn).then((ok) => ok) : fn();

export function refreshAccessToken() {
  memory.refreshing ??= oneTabAtATime(async () => {
    const res = await dpopFetch(`${API_URL}${ENDPOINTS.auth.refresh}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: "{}",
    });
    if (!res.ok) return false;
    const body: ApiResponse<{ accessToken: string }> = await res.json();
    setAccessToken(body.data?.accessToken ?? null);
    return Boolean(body.data?.accessToken);
  })
    .catch(() => false)
    .finally(() => {
      memory.refreshing = null;
    });
  return memory.refreshing;
}

/** True when this page has an access token after the first silent refresh (signed in). */
export const ensureSession = async () => {
  await startupRefresh();
  return Boolean(memory.accessToken);
};

function startupRefresh() {
  if (typeof window === "undefined" || memory.accessToken) return Promise.resolve();
  memory.startup ??= refreshAccessToken().then(() => {});
  return memory.startup;
}

export interface Options {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  /** Off for sign-in and password reset, where a 401 means wrong details. */
  refresh?: boolean;
}

async function send(path: string, { method = "GET", body, refresh = true }: Options): Promise<Response> {
  if (refresh) await startupRefresh();
  const token = memory.accessToken;
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let res: Response;
  try {
    res = await dpopFetch(`${API_URL}${path}`, { method, headers, credentials: "include", body: body === undefined ? undefined : JSON.stringify(body) }, token);
  } catch {
    throw new ApiError(0, "OFFLINE", "Can't reach the server. Check your connection and try again.");
  }
  if (res.status === 401 && refresh) {
    const revoked = (await res.clone().json().catch(() => null))?.details?.code === "SESSION_REVOKED";
    if (token && !revoked && (await refreshAccessToken())) return send(path, { method, body, refresh: false });
    setAccessToken(null);
    memory.onSessionEnded();
  }
  return res;
}

const failure = async (res: Response) => {
  const json = (await res.json().catch(() => null)) as ApiResponse<unknown> | null;
  const details = (json?.details ?? undefined) as Record<string, unknown> | undefined;
  return new ApiError(res.status, details?.code as string | undefined, json?.message ?? "Something went wrong. Please try again.", details);
};

/** Whole body ({ message, data }). */
export async function apiResponse<T>(path: string, options: Options = {}): Promise<ApiResponse<T>> {
  const res = await send(path, options);
  if (!res.ok) throw await failure(res);
  return (await res.json()) as ApiResponse<T>;
}

/** Only `data`. */
export const api = async <T>(path: string, options: Options = {}): Promise<T> => (await apiResponse<T>(path, options)).data as T;

/** Raw binary upload (e.g. .signpack.gz) with DPoP + silent refresh retry. */
export async function apiUpload<T>(path: string, body: Blob | ArrayBuffer, contentType: string): Promise<T> {
  const attempt = async (refresh: boolean): Promise<Response> => {
    if (refresh) await startupRefresh();
    const token = memory.accessToken;
    let res: Response;
    try {
      res = await dpopFetch(`${API_URL}${path}`, { method: "POST", headers: { "Content-Type": contentType }, credentials: "include", body }, token);
    } catch {
      throw new ApiError(0, "OFFLINE", "Can't reach the server. Check your connection and try again.");
    }
    if (res.status === 401 && refresh) {
      const revoked = (await res.clone().json().catch(() => null))?.details?.code === "SESSION_REVOKED";
      if (token && !revoked && (await refreshAccessToken())) return attempt(false);
      setAccessToken(null);
      memory.onSessionEnded();
    }
    return res;
  };
  const res = await attempt(true);
  if (!res.ok) throw await failure(res);
  return ((await res.json()) as ApiResponse<T>).data as T;
}

/** A file answer (CSV export). */
export async function apiFile(path: string): Promise<Blob> {
  const res = await send(path, {});
  if (!res.ok) throw await failure(res);
  return res.blob();
}

/** "/path" plus the query values that are set. */
export function withQuery(path: string, query: Record<string, string | number | undefined | null>) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== "") params.set(k, String(v));
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

/** Saves a Blob as a file. */
export function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
