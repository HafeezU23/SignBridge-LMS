/**
 * The SSO client (owner 2026-12-10). Runs only in the main process; no Electron import, so it can be
 * checked against the real API outside Electron (scripts/ssoClientCheck.ts).
 *
 * Secrets and where they live:
 * - PKCE verifier, sign-in ticket, one-time SSO code: memory, only during a sign-in, never sent to a screen.
 * - access token (10 min): memory.
 * - refresh token: encrypted file (safeStorage), rotated on every refresh.
 */
import { createHash, randomBytes } from "node:crypto";
import type { ApiMethod, ApiResponse, Result, SessionUser, SignInStep } from "../shared/bridge";
import type { SecretFile } from "./deviceKey";
import type { HttpClient } from "./http";

type ServerStep = { next: "device_code"; ticket: string; sentTo: string } | { next: "set_password"; ticket: string } | { next: "code"; code: string };
interface Tokens {
  accessToken: string;
  refreshToken?: string;
  accessTokenExpiresIn: number;
  user?: SessionUser;
}

export type EndReason = "signed_out_elsewhere" | "session_ended";

const fail = <T>(res: Extract<ApiResponse, { ok: false }>): Result<T> => {
  const details = (res.details ?? {}) as { retryAfterSec?: number; issues?: { field: string; message: string }[] };
  return {
    ok: false,
    code: res.code,
    message: res.message,
    ...(details.retryAfterSec ? { retryAfterSec: details.retryAfterSec } : {}),
    ...(details.issues ? { fields: Object.fromEntries(details.issues.map((i) => [i.field, i.message])) } : {}),
  };
};

export const makeAuthClient = (deps: { http: HttpClient; refreshFile: SecretFile; deviceName: string; onEnded: (reason: EndReason) => void }) => {
  const { http, refreshFile } = deps;
  let accessToken: string | null = null;
  let accessExpiresAt = 0;
  let user: SessionUser | null = null;
  let pending: { ticket: string | null; verifier: string } | null = null;
  let refreshing: Promise<boolean> | null = null;

  const keep = async (tokens: Tokens) => {
    accessToken = tokens.accessToken;
    accessExpiresAt = Date.now() + tokens.accessTokenExpiresIn * 1000;
    if (tokens.refreshToken) await refreshFile.save(tokens.refreshToken);
    if (tokens.user) user = tokens.user;
  };

  const clear = async () => {
    accessToken = null;
    accessExpiresAt = 0;
    user = null;
    pending = null;
    await refreshFile.clear();
  };

  /** Handles the server's next step; a one-time code is swapped for tokens at once. */
  const follow = async (res: ApiResponse<ServerStep>): Promise<Result<SignInStep>> => {
    if (!res.ok) return fail(res);
    const step = res.data;
    if (step.next === "device_code") {
      pending = { ...pending!, ticket: step.ticket };
      return { ok: true, data: { next: "device_code", sentTo: step.sentTo } };
    }
    if (step.next === "set_password") {
      pending = { ...pending!, ticket: step.ticket };
      return { ok: true, data: { next: "set_password" } };
    }
    const verifier = pending?.verifier;
    pending = null;
    if (!verifier) return { ok: false, code: "SIGN_IN_EXPIRED", message: "Please sign in again." };
    const tokens = await http.call<Tokens & { user: SessionUser }>("POST", "/api/identity/auth/token", { code: step.code, codeVerifier: verifier });
    if (!tokens.ok) return fail(tokens);
    await keep(tokens.data);
    return { ok: true, data: { next: "done", user: tokens.data.user } };
  };

  const needPending = (): Result<never> | null =>
    pending?.ticket ? null : { ok: false, code: "SIGN_IN_EXPIRED", message: "This sign-in has expired. Please sign in again." };

  const signIn = async (email: string, password: string): Promise<Result<SignInStep>> => {
    const verifier = randomBytes(32).toString("base64url");
    pending = { ticket: null, verifier };
    const res = await http.call<ServerStep>("POST", "/api/identity/auth/sign-in", {
      email,
      password,
      codeChallenge: createHash("sha256").update(verifier).digest("base64url"),
      codeChallengeMethod: "S256",
      deviceName: deps.deviceName.slice(0, 80),
    });
    return follow(res);
  };

  const verifyCode = async (code: string): Promise<Result<SignInStep>> =>
    needPending() ?? follow(await http.call<ServerStep>("POST", "/api/identity/auth/sign-in/verify-code", { ticket: pending!.ticket, code }));

  const resendCode = async (): Promise<Result<{ sentTo: string }>> => {
    const problem = needPending();
    if (problem) return problem;
    const res = await http.call<{ sentTo: string }>("POST", "/api/identity/auth/sign-in/resend-code", { ticket: pending!.ticket });
    return res.ok ? { ok: true, data: res.data } : fail(res);
  };

  const newPassword = async (password: string): Promise<Result<SignInStep>> =>
    needPending() ?? follow(await http.call<ServerStep>("POST", "/api/identity/auth/sign-in/new-password", { ticket: pending!.ticket, newPassword: password }));

  const cancel = () => {
    pending = null;
  };

  /** One refresh at a time (parallel portal requests share it). */
  const refresh = (): Promise<boolean> =>
    (refreshing ??= (async () => {
      try {
        const refreshToken = await refreshFile.load();
        if (!refreshToken) return false;
        const res = await http.call<Tokens>("POST", "/api/identity/auth/refresh", { refreshToken });
        if (res.ok) {
          await keep(res.data);
          return true;
        }
        if (res.status === 401 || res.status === 403) await clear();
        return false;
      } finally {
        refreshing = null;
      }
    })());

  const end = async (reason: EndReason) => {
    await clear();
    deps.onEnded(reason);
  };

  /** A call as the signed-in person: refreshes a nearly expired token first, and once more on TOKEN_EXPIRED. */
  const withFreshAuth = async <T>(send: (token: string) => Promise<ApiResponse<T>>): Promise<ApiResponse<T>> => {
    if (!accessToken || Date.now() > accessExpiresAt - 30_000) {
      if (!(await refresh())) {
        if (user) await end("session_ended");
        return { ok: false, status: 401, code: "SESSION_ENDED", message: "Please sign in again." };
      }
    }
    let res = await send(accessToken!);
    if (!res.ok && res.status === 401 && res.code === "TOKEN_EXPIRED" && (await refresh())) {
      res = await send(accessToken!);
    }
    if (!res.ok && res.status === 401 && ["SESSION_REVOKED", "SESSION_ENDED", "INVALID_TOKEN", "DPOP_KEY_MISMATCH"].includes(res.code)) {
      // Most often: the person signed in on another computer (one device at a time)
      await end(res.code === "SESSION_REVOKED" ? "signed_out_elsewhere" : "session_ended");
    }
    if (!res.ok && res.status === 403 && res.code === "ACCOUNT_SUSPENDED") await end("session_ended");
    return res;
  };

  const authed = <T>(method: ApiMethod, path: string, body?: unknown): Promise<ApiResponse<T>> =>
    withFreshAuth((token) => http.call<T>(method, path, body, token));

  const authedPostRaw = <T>(path: string, body: Uint8Array, contentType: string): Promise<ApiResponse<T>> =>
    withFreshAuth((token) => http.postRaw<T>(path, body, contentType, token));

  /** A GET that is not JSON (video playlist and key), with the same token handling as `authed`. */
  const authedRaw = async (path: string) => {
    if (!accessToken || Date.now() > accessExpiresAt - 30_000) {
      if (!(await refresh())) return { status: 401, body: null, code: "SESSION_ENDED" };
    }
    let res = await http.raw(path, accessToken!);
    if (res.status === 401 && res.code === "TOKEN_EXPIRED" && (await refresh())) res = await http.raw(path, accessToken!);
    return res;
  };

  /** At start: a saved refresh token opens the app without the sign-in screen. */
  const restore = async (): Promise<SessionUser | null> => {
    if (!(await refresh())) return null;
    const me = await authed<{ user: SessionUser }>("GET", "/api/identity/auth/me");
    if (!me.ok) return null;
    user = me.data.user;
    return user;
  };

  const signOut = async () => {
    if (accessToken) await http.call("POST", "/api/identity/auth/sign-out", {}, accessToken).catch(() => undefined);
    await clear();
  };

  const forgotPassword = async (email: string): Promise<Result<null>> => {
    const res = await http.call("POST", "/api/identity/auth/password/forgot", { email });
    return res.ok ? { ok: true, data: null, message: res.message } : fail(res);
  };

  const resetPassword = async (input: { email: string; code: string; newPassword: string }): Promise<Result<null>> => {
    const res = await http.call("POST", "/api/identity/auth/password/reset", input);
    return res.ok ? { ok: true, data: null, message: res.message } : fail(res);
  };

  return Object.freeze({
    signIn,
    verifyCode,
    resendCode,
    newPassword,
    cancel,
    restore,
    authed,
    authedPostRaw,
    authedRaw,
    signOut,
    forgotPassword,
    resetPassword,
    currentUser: () => user,
    setUser: (u: SessionUser) => {
      user = u;
    },
  });
};

export type AuthClient = ReturnType<typeof makeAuthClient>;
