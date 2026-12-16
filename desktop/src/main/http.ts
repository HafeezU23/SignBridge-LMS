/**
 * Every API call of the app goes through here: adds the DPoP proof (device key) and, when signed in,
 * `Authorization: DPoP <access token>`. If the PC clock is wrong the server answers DPOP_IAT_INVALID;
 * the clock difference is read from the `Date` header and the call is tried once more.
 */
import type { ApiMethod, ApiResponse } from "../shared/bridge";
import type { DeviceKey } from "./deviceKey";

export interface HttpClient {
  call<T = unknown>(method: ApiMethod, path: string, body?: unknown, accessToken?: string): Promise<ApiResponse<T>>;
  /** A GET whose answer is not JSON (video playlist, key): the bytes and the error code if any. */
  raw(path: string, accessToken: string): Promise<RawResponse>;
  /** Binary POST (short microphone audio clip) -> JSON response. */
  postRaw<T = unknown>(path: string, body: Uint8Array, contentType: string, accessToken: string): Promise<ApiResponse<T>>;
}

export interface RawResponse {
  status: number;
  body: ArrayBuffer | null;
  code: string | null;
}

export const makeHttpClient = (apiUrl: string, key: DeviceKey, userAgent: string, fetchImpl: typeof fetch = fetch): HttpClient => {
  let clockOffsetMs = 0;

  const once = async <T>(method: ApiMethod, path: string, body: unknown, accessToken?: string): Promise<{ res: ApiResponse<T>; date: string | null }> => {
    const url = `${apiUrl}${path}`;
    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": userAgent,
      DPoP: key.proof(method, url.split("?")[0]!, accessToken, clockOffsetMs),
    };
    if (accessToken) headers.Authorization = `DPoP ${accessToken}`;
    const rawBytes = body instanceof Uint8Array;
    if (body !== undefined && !rawBytes) headers["Content-Type"] = "application/json";

    let response: Response;
    try {
      response = await fetchImpl(url, {
        method,
        headers,
        body: body === undefined ? undefined : rawBytes ? (body as BodyInit) : JSON.stringify(body),
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      return { res: { ok: false, status: 0, code: "OFFLINE", message: "Can't reach EduPercept. Check your internet connection." }, date: null };
    }
    const json = (await response.json().catch(() => null)) as { message?: string; data?: T; details?: { code?: string } } | null;
    const date = response.headers.get("date");
    if (response.ok) return { res: { ok: true, status: response.status, data: json?.data as T, message: json?.message }, date };
    return {
      res: {
        ok: false,
        status: response.status,
        code: json?.details?.code ?? (response.status === 429 ? "TOO_MANY_REQUESTS" : "ERROR"),
        message: json?.message ?? "Something went wrong. Please try again.",
        details: json?.details,
      },
      date,
    };
  };

  const onceBinary = async <T>(path: string, body: Uint8Array, contentType: string, accessToken: string): Promise<{ res: ApiResponse<T>; date: string | null }> => {
    const url = `${apiUrl}${path}`;
    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": userAgent,
      "Content-Type": contentType,
      DPoP: key.proof("POST", url.split("?")[0]!, accessToken, clockOffsetMs),
      Authorization: `DPoP ${accessToken}`,
    };
    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: "POST",
        headers,
        body: Buffer.from(body),
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      return { res: { ok: false, status: 0, code: "OFFLINE", message: "Can't reach EduPercept. Check your internet connection." }, date: null };
    }
    const json = (await response.json().catch(() => null)) as { message?: string; data?: T; details?: { code?: string } } | null;
    const date = response.headers.get("date");
    if (response.ok) return { res: { ok: true, status: response.status, data: json?.data as T, message: json?.message }, date };
    return {
      res: {
        ok: false,
        status: response.status,
        code: json?.details?.code ?? (response.status === 429 ? "TOO_MANY_REQUESTS" : "ERROR"),
        message: json?.message ?? "Something went wrong. Please try again.",
        details: json?.details,
      },
      date,
    };
  };

  const raw = async (path: string, accessToken: string): Promise<RawResponse> => {
    const url = `${apiUrl}${path}`;
    try {
      const response = await fetchImpl(url, {
        method: "GET",
        headers: { "User-Agent": userAgent, DPoP: key.proof("GET", url.split("?")[0]!, accessToken, clockOffsetMs), Authorization: `DPoP ${accessToken}` },
        cache: "no-store",
        signal: AbortSignal.timeout(30_000),
      });
      if (response.ok) return { status: response.status, body: await response.arrayBuffer(), code: null };
      const json = (await response.json().catch(() => null)) as { details?: { code?: string } } | null;
      return { status: response.status, body: null, code: json?.details?.code ?? null };
    } catch {
      return { status: 0, body: null, code: "OFFLINE" };
    }
  };

  return {
    raw,
    async call<T>(method: ApiMethod, path: string, body?: unknown, accessToken?: string) {
      const first = await once<T>(method, path, body, accessToken);
      if (!first.res.ok && first.res.code === "DPOP_IAT_INVALID" && first.date) {
        clockOffsetMs = new Date(first.date).getTime() - Date.now();
        return (await once<T>(method, path, body, accessToken)).res;
      }
      return first.res;
    },
    async postRaw<T>(path: string, body: Uint8Array, contentType: string, accessToken: string) {
      const first = await onceBinary<T>(path, body, contentType, accessToken);
      if (!first.res.ok && first.res.code === "DPOP_IAT_INVALID" && first.date) {
        clockOffsetMs = new Date(first.date).getTime() - Date.now();
        return (await onceBinary<T>(path, body, contentType, accessToken)).res;
      }
      return first.res;
    },
  };
};
