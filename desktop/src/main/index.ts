/**
 * EduPercept desktop app, main process.
 *
 *  start ── saved sign-in? ──yes──► portal window (student or teacher website, locked down)
 *               │no
 *               ▼
 *        native sign-in window (screens shipped inside the app) ── SSO ──► portal window
 *
 * The portal never holds a token: it asks for API calls over `window.edupercept`, and this process adds
 * the access token and the device-key signature. Screen capture is blocked in the portal window
 * (setContentProtection). Electron security checklist: no Node in pages, context isolation, sandbox,
 * no navigation away, no new windows, permissions denied unless needed, DevTools only while developing.
 */
import { hostname } from "node:os";
import { join } from "node:path";
import { BrowserWindow, app, dialog, ipcMain, session, shell, type IpcMainInvokeEvent, type WebContents } from "electron";
import { AUTH_CHANNELS, PORTAL_CHANNELS, type SessionUser, type StartNotice } from "../shared/bridge";
import { CONFIG, assertSafeUrls } from "./config";
import { loadDeviceKey } from "./deviceKey";
import { makeHttpClient } from "./http";
import { makeAuthClient, type AuthClient, type EndReason } from "./authClient";
import { secureFile } from "./secureFile";
import { checkPortalRequest } from "./portalGuard";
import { makeUploads, type Uploads } from "./uploads";
import { makeLessonUploads, type LessonUploads } from "./lessonUploads";
import { handleMediaScheme, registerMediaScheme } from "./media";

const ICON = join(__dirname, "../../resources", process.platform === "win32" ? "icon.ico" : "icon.png");
const PORTAL_PARTITION = "persist:portal";

let auth: AuthClient;
let uploads: Uploads;
let lessonUploads: LessonUploads;
let authWindow: BrowserWindow | null = null;
let portalWindow: BrowserWindow | null = null;
let portalOrigin = "";
let startNotice: StartNotice = null;

const NOTICES: Record<EndReason | "signed_out" | "password_reset", NonNullable<StartNotice>> = {
  signed_out_elsewhere: {
    kind: "signed_out_elsewhere",
    message: "You were signed out because your account was used to sign in on another computer. Only one computer can be signed in at a time.",
  },
  session_ended: { kind: "session_ended", message: "Your session has ended. Please sign in again." },
  signed_out: { kind: "signed_out", message: "You are signed out." },
  password_reset: { kind: "password_reset", message: "Your password is changed. Sign in with the new one." },
};

const baseWebPreferences = (preload: string) => ({
  preload: join(__dirname, "../preload", preload),
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  webSecurity: true,
  webviewTag: false,
  devTools: !app.isPackaged,
  spellcheck: false,
});

/** No new windows, no navigation away from `allowedOrigin`; https links open in the normal browser. */
const lockDown = (contents: WebContents, allowedOrigin: () => string) => {
  contents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) void shell.openExternal(url);
    return { action: "deny" };
  });
  contents.on("will-navigate", (event, url) => {
    if (new URL(url).origin !== allowedOrigin()) {
      event.preventDefault();
      if (url.startsWith("https://")) void shell.openExternal(url);
    }
  });
  contents.on("will-attach-webview", (event) => event.preventDefault());
};

const rendererUrl = (): string =>
  !app.isPackaged && process.env.ELECTRON_RENDERER_URL ? process.env.ELECTRON_RENDERER_URL : `file://${join(__dirname, "../renderer/index.html")}`;

function openAuthWindow(notice: StartNotice = null): void {
  startNotice = notice;
  if (authWindow) return void authWindow.focus();
  authWindow = new BrowserWindow({
    width: 1180,
    height: 800,
    minWidth: 1000,
    minHeight: 680,
    show: false,
    title: "EduPercept",
    icon: ICON,
    backgroundColor: "#f6f7fb",
    autoHideMenuBar: true,
    webPreferences: baseWebPreferences("auth.js"),
  });
  const origin = new URL(rendererUrl()).origin;
  lockDown(authWindow.webContents, () => origin);
  authWindow.once("ready-to-show", () => authWindow?.show());
  authWindow.on("closed", () => {
    authWindow = null;
    if (!portalWindow) app.quit();
  });
  void authWindow.loadURL(rendererUrl());
}

function openPortal(user: SessionUser): void {
  const base = CONFIG.portals[user.role];
  portalOrigin = new URL(base).origin;
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    title: "EduPercept",
    icon: ICON,
    backgroundColor: "#f6f7fb",
    autoHideMenuBar: true,
    webPreferences: { ...baseWebPreferences("portal.js"), partition: PORTAL_PARTITION, autoplayPolicy: "no-user-gesture-required" as const },
  });
  portalWindow = win;
  if (user.role === "teacher") void lessonUploads.signedIn(user.id);
  // Screenshots, screen recording and screen sharing see a black window in production (off in development)
  win.setContentProtection(app.isPackaged && process.env.NODE_ENV !== "development");
  lockDown(win.webContents, () => portalOrigin);

  let retry: NodeJS.Timeout | null = null;
  win.webContents.on("did-fail-load", (_e, code, _desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3) return; // -3 = navigation replaced, not a failure
    void win.webContents.executeJavaScript(
      `document.body.innerHTML='<main style="font-family:Segoe UI,sans-serif;padding:48px;color:#111827"><h1>Can\\'t reach EduPercept</h1><p>Check your internet connection. The app tries again every few seconds.</p></main>'`
    );
    retry ??= setTimeout(() => {
      retry = null;
      if (!win.isDestroyed()) void win.loadURL(url || base);
    }, 5000);
  });
  win.once("ready-to-show", () => {
    win.show();
    authWindow?.close();
  });
  // Closing while lesson videos still upload: ask first (they continue next time the app opens)
  let closing = false;
  win.on("close", (event) => {
    if (closing || lessonUploads.active() === 0) return;
    event.preventDefault();
    const choice = dialog.showMessageBoxSync(win, {
      type: "warning",
      buttons: ["Keep uploading", "Close anyway"],
      defaultId: 0,
      cancelId: 0,
      title: "Videos are still uploading",
      message: `${lessonUploads.active()} lesson video(s) are still uploading.`,
      detail: "If you close the app now, the uploads stop and continue the next time you open EduPercept.",
    });
    if (choice === 1) {
      closing = true;
      void lessonUploads.stopForQuit().finally(() => win.close());
    }
  });
  win.on("closed", () => {
    if (portalWindow === win) portalWindow = null;
    if (!authWindow) app.quit();
  });
  void win.loadURL(base);
}

/** The session ended (signed in elsewhere, expired, signed out): back to the native sign-in. */
function backToSignIn(notice: StartNotice): void {
  void lessonUploads.signedOut();
  const old = portalWindow;
  portalWindow = null;
  openAuthWindow(notice);
  old?.destroy();
  void session.fromPartition(PORTAL_PARTITION).clearStorageData();
}

// ---- IPC: every call is checked to come from the right window and page ----

const fromAuth = (e: IpcMainInvokeEvent) =>
  Boolean(authWindow && e.sender === authWindow.webContents && e.senderFrame && new URL(e.senderFrame.url).origin === new URL(rendererUrl()).origin);
const fromPortal = (e: IpcMainInvokeEvent) =>
  Boolean(portalWindow && e.sender === portalWindow.webContents && e.senderFrame && new URL(e.senderFrame.url).origin === portalOrigin);

const NOT_ALLOWED = { ok: false as const, code: "NOT_ALLOWED", message: "Not allowed." };
const str = (v: unknown, max = 256) => (typeof v === "string" && v.length <= max ? v : "");

function registerIpc(): void {
  const handleAuth = (channel: string, fn: (...args: any[]) => unknown) =>
    ipcMain.handle(channel, (e, ...args) => (fromAuth(e) ? fn(...args) : NOT_ALLOWED));

  handleAuth(AUTH_CHANNELS.notice, () => startNotice);
  handleAuth(AUTH_CHANNELS.appInfo, () => ({ version: app.getVersion(), apiUrl: CONFIG.apiUrl }));
  handleAuth(AUTH_CHANNELS.signIn, async (input: { email?: unknown; password?: unknown }) => {
    const result = await auth.signIn(str(input?.email).trim().toLowerCase(), str(input?.password, 128));
    if (result.ok && result.data.next === "done") openPortal(result.data.user);
    return result;
  });
  handleAuth(AUTH_CHANNELS.verifyCode, async (code: unknown) => {
    const result = await auth.verifyCode(str(code, 6));
    if (result.ok && result.data.next === "done") openPortal(result.data.user);
    return result;
  });
  handleAuth(AUTH_CHANNELS.resendCode, () => auth.resendCode());
  handleAuth(AUTH_CHANNELS.newPassword, async (password: unknown) => {
    const result = await auth.newPassword(str(password, 128));
    if (result.ok && result.data.next === "done") openPortal(result.data.user);
    return result;
  });
  handleAuth(AUTH_CHANNELS.cancel, () => auth.cancel());
  handleAuth(AUTH_CHANNELS.forgot, (email: unknown) => auth.forgotPassword(str(email).trim().toLowerCase()));
  handleAuth(AUTH_CHANNELS.reset, (input: { email?: unknown; code?: unknown; newPassword?: unknown }) =>
    auth.resetPassword({ email: str(input?.email).trim().toLowerCase(), code: str(input?.code, 6), newPassword: str(input?.newPassword, 128) })
  );

  ipcMain.handle(PORTAL_CHANNELS.request, async (e, method: unknown, path: unknown, body: unknown) => {
    if (!fromPortal(e)) return { ...NOT_ALLOWED, status: 403 };
    const problem = checkPortalRequest(method, path, body);
    if (problem) return { ok: false, status: 400, code: "NOT_ALLOWED", message: problem };
    return auth.authed(method as "GET", path as string, body);
  });
  ipcMain.handle(PORTAL_CHANNELS.me, (e) => (fromPortal(e) ? auth.currentUser() : null));
  ipcMain.handle(PORTAL_CHANNELS.info, (e) => (fromPortal(e) ? { version: app.getVersion(), platform: process.platform } : null));
  ipcMain.handle(PORTAL_CHANNELS.pickFile, (e) => (fromPortal(e) ? uploads.pickFile() : null));
  ipcMain.handle(PORTAL_CHANNELS.uploadMaterial, (e, input) => (fromPortal(e) ? uploads.uploadMaterial(input) : NOT_ALLOWED));
  ipcMain.handle(PORTAL_CHANNELS.replaceMaterial, (e, input) => (fromPortal(e) ? uploads.replaceMaterial(input) : NOT_ALLOWED));
  ipcMain.handle(PORTAL_CHANNELS.cancelUpload, (e, token) => (fromPortal(e) ? uploads.cancelUpload(token) : undefined));
  // A file opens in the computer's own program through a 15-minute link; a link in the browser. Only http(s).
  ipcMain.handle(PORTAL_CHANNELS.openMaterial, async (e, role: unknown, id: unknown) => {
    if (!fromPortal(e)) return NOT_ALLOWED;
    if ((role !== "student" && role !== "teacher") || typeof id !== "string" || !/^[a-f0-9]{24}$/i.test(id)) return { ok: false, status: 400, code: "NOT_FOUND", message: "This file does not exist." };
    const res = await auth.authed<{ url: string }>("GET", `/api/courses/${role}/materials/${id}/open`);
    if (res.ok) {
      const url = new URL(res.data.url);
      if (url.protocol !== "https:" && url.protocol !== "http:") return { ok: false, status: 400, code: "NOT_ALLOWED", message: "This link cannot be opened." };
      await shell.openExternal(url.toString());
    }
    return res;
  });
  ipcMain.handle(PORTAL_CHANNELS.pickVideos, (e, multiple: unknown) => (fromPortal(e) ? lessonUploads.pickVideos(multiple === true) : []));
  ipcMain.handle(PORTAL_CHANNELS.lessonUploadsStart, (e, input) => (fromPortal(e) ? lessonUploads.start(input) : NOT_ALLOWED));
  ipcMain.handle(PORTAL_CHANNELS.lessonUploadReplace, (e, input) => (fromPortal(e) ? lessonUploads.replace(input) : NOT_ALLOWED));
  ipcMain.handle(PORTAL_CHANNELS.lessonUploads, (e) => (fromPortal(e) ? lessonUploads.list() : []));
  ipcMain.handle(PORTAL_CHANNELS.lessonUploadRetry, (e, lessonId: unknown) => (fromPortal(e) ? lessonUploads.retry(lessonId) : []));
  ipcMain.handle(PORTAL_CHANNELS.lessonUploadCancel, (e, lessonId: unknown) => (fromPortal(e) ? lessonUploads.cancel(lessonId) : NOT_ALLOWED));
  ipcMain.handle(PORTAL_CHANNELS.transcribeAudio, async (e, audio: unknown, mime: unknown) => {
    if (!fromPortal(e)) return { ...NOT_ALLOWED, status: 403 };
    const bytes = audio instanceof Uint8Array ? audio : null;
    if (!bytes || bytes.byteLength === 0 || bytes.byteLength > 3 * 1024 * 1024) {
      return { ok: false, status: 400, code: "VALIDATION_ERROR", message: "Audio clip must be between 1 byte and 3 MB." };
    }
    const rawMime = typeof mime === "string" ? mime.split(";")[0]?.trim().toLowerCase() : "audio/webm";
    const cleanMime = ["audio/webm", "audio/ogg", "audio/wav", "audio/mp4"].includes(rawMime ?? "") ? rawMime! : "audio/webm";
    return auth.authedPostRaw<{ text: string; mock?: boolean }>("/api/assistant/transcribe", bytes, cleanMime);
  });
  ipcMain.handle(PORTAL_CHANNELS.signOut, async (e) => {
    if (!fromPortal(e)) return;
    await auth.signOut();
    backToSignIn(NOTICES.signed_out);
  });
}

// ---- start ----

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const win = portalWindow ?? authWindow;
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  registerMediaScheme(); // before ready
  app.whenReady().then(async () => {
    assertSafeUrls();
    // Deny camera/notifications/etc. by default; the microphone is allowed only for our portal (voice assistant)
    session.fromPartition(PORTAL_PARTITION).setPermissionRequestHandler((contents, permission, callback, details) => {
      const ok = permission === "media" && new URL(details.requestingUrl).origin === portalOrigin && contents === portalWindow?.webContents;
      callback(ok);
    });
    session.defaultSession.setPermissionRequestHandler((_c, _p, callback) => callback(false));

    const key = await loadDeviceKey(secureFile("device-key.bin"));
    const http = makeHttpClient(CONFIG.apiUrl, key, `EduPercept-Desktop/${app.getVersion()} (${process.platform})`);
    auth = makeAuthClient({
      http,
      refreshFile: secureFile("session.bin"),
      deviceName: `${hostname()} (${process.platform === "win32" ? "Windows" : process.platform})`,
      onEnded: (reason) => backToSignIn(NOTICES[reason]),
    });
    uploads = makeUploads(auth, () => portalWindow);
    lessonUploads = makeLessonUploads(auth, () => portalWindow);
    handleMediaScheme(session.fromPartition(PORTAL_PARTITION), () => auth);
    registerIpc();

    const user = await auth.restore().catch(() => null);
    if (user) openPortal(user);
    else openAuthWindow();
  });

  app.on("window-all-closed", () => app.quit());
}
