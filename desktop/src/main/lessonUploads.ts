/**
 * Lesson video upload queue (HunarHubApp `lms/src/main/lessonUploads.ts`). Nothing is encoded on this
 * computer: the ORIGINAL videos go to the private bucket and the server encrypts them, one after another.
 * - Many videos at once: each becomes a draft lesson at once; at most MAX_PARALLEL upload together.
 * - Resumable: a video goes in parts (the API gives a PUT link per missing part); a failed part is tried
 *   again; a dropped connection or a closed app continues from the last stored part.
 * - Kept across restarts in userData/lesson-uploads.json (path, size, time of each file, for the
 *   signed-in person only). On the next start they show as "paused"; a moved or changed file as failed.
 * The portal sees only the item list (no paths, no links).
 */
import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, stat, writeFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { Readable, Transform } from "node:stream";
import { app, dialog, type BrowserWindow } from "electron";
import { PORTAL_EVENTS, type ApiResponse, type LessonUpload, type PickedFile } from "../shared/bridge";
import type { AuthClient } from "./authClient";

const MAX_PARALLEL = 2;
const PART_TRIES = 4;
const MAX_BATCH = 20;
const VIDEO_TYPES: Record<string, string> = { mp4: "video/mp4", m4v: "video/mp4", webm: "video/webm", mov: "video/quicktime", mkv: "video/x-matroska" };
const objectId = /^[a-f0-9]{24}$/i;
const isStorageUrl = (url: string) => {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname.endsWith(".r2.cloudflarestorage.com");
  } catch {
    return false;
  }
};

type Item = LessonUpload & { path: string; mtimeMs: number; userId: string };
type Parts = { sizeBytes: number; partSize: number; parts: { partNumber: number; url: string }[]; done: number[] };
type Picked = { path: string; size: number; mime: string; name: string };

const fail = (code: string, message: string, status = 400): ApiResponse<never> => ({ ok: false, status, code, message });

export const makeLessonUploads = (auth: AuthClient, portal: () => BrowserWindow | null) => {
  const items = new Map<string, Item>();
  const running = new Map<string, AbortController>();
  const picked = new Map<string, Picked>();
  let userId: string | null = null;
  let sendTimer: NodeJS.Timeout | null = null;

  const storeFile = () => join(app.getPath("userData"), "lesson-uploads.json");
  const visible = (): LessonUpload[] => [...items.values()].filter((i) => i.userId === userId).map(({ path: _p, mtimeMs: _m, userId: _u, ...item }) => item);

  /** Tells the portal (at most 4 times a second while bytes go out). */
  const changed = (now = false) => {
    const send = () => {
      sendTimer = null;
      const win = portal();
      if (win && !win.isDestroyed()) win.webContents.send(PORTAL_EVENTS.lessonUploads, visible());
    };
    if (now) {
      if (sendTimer) clearTimeout(sendTimer);
      send();
    } else sendTimer ??= setTimeout(send, 250);
  };

  /** Unfinished uploads to disk, so they can continue after a restart. */
  const persist = async () => {
    const keep = [...items.values()].filter((i) => i.state !== "done").map(({ sentBytes: _s, error: _e, ...rest }) => ({ ...rest, state: "paused" }));
    await writeFile(storeFile(), JSON.stringify(keep), { mode: 0o600 }).catch(() => undefined);
  };

  /** Signed in (or session restored): this person's unfinished uploads from last time. */
  const signedIn = async (id: string) => {
    userId = id;
    try {
      const saved = JSON.parse(await readFile(storeFile(), "utf8")) as Item[];
      for (const record of Array.isArray(saved) ? saved : []) {
        if (!record?.lessonId || items.has(record.lessonId)) continue;
        const info = await stat(record.path).catch(() => null);
        const same = info?.isFile() && info.size === record.sizeBytes && Math.abs(info.mtimeMs - record.mtimeMs) < 2000;
        items.set(record.lessonId, { ...record, sentBytes: 0, state: same ? "paused" : "failed", error: same ? null : "file_moved" });
      }
    } catch {
      // nothing saved yet
    }
    changed(true);
  };

  /** Signing out stops this person's uploads (saved, resumable next time). */
  const signedOut = async () => {
    for (const controller of running.values()) controller.abort();
    await persist();
    for (const [id, item] of items) if (item.userId === userId) items.delete(id);
    userId = null;
  };

  /** Videos still going out (the window asks before closing). */
  const active = () => [...items.values()].filter((i) => i.userId === userId && ["queued", "uploading", "finishing"].includes(i.state)).length;

  const stopForQuit = async () => {
    for (const controller of running.values()) controller.abort();
    await persist();
  };

  /** Windows "Open" dialog for one or more videos. The portal gets tokens, never paths. */
  const pickVideos = async (multiple: boolean): Promise<PickedFile[]> => {
    const win = portal();
    if (!win) return [];
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: multiple ? "Choose lesson videos" : "Choose the new video",
      properties: multiple ? ["openFile", "multiSelections"] : ["openFile"],
      filters: [{ name: "Videos (MP4, WebM, MOV, MKV)", extensions: Object.keys(VIDEO_TYPES) }],
    });
    if (canceled) return [];
    const out: PickedFile[] = [];
    for (const path of filePaths.slice(0, MAX_BATCH)) {
      const mime = VIDEO_TYPES[extname(path).slice(1).toLowerCase()];
      const info = await stat(path).catch(() => null);
      if (!mime || !info?.isFile() || info.size === 0) continue;
      const token = randomUUID();
      picked.set(token, { path, size: info.size, mime, name: basename(path) });
      out.push({ token, name: basename(path), size: info.size, mime });
    }
    return out;
  };

  const pump = () => {
    for (const item of items.values()) {
      if (running.size >= MAX_PARALLEL) break;
      if (item.state === "queued" && item.userId === userId && !running.has(item.lessonId)) void run(item);
    }
  };

  /** PUT one part straight from the file (no copy in memory), counting the bytes as they go. */
  const putPart = async (item: Item, url: string, start: number, length: number, signal: AbortSignal): Promise<boolean> => {
    if (!isStorageUrl(url)) return false;
    for (let attempt = 1; attempt <= PART_TRIES; attempt++) {
      let counted = 0;
      const counter = new Transform({
        transform(chunk: Buffer, _enc, done) {
          counted += chunk.length;
          item.sentBytes += chunk.length;
          changed();
          done(null, chunk);
        },
      });
      try {
        const body = Readable.toWeb(createReadStream(item.path, { start, end: start + length - 1 }).pipe(counter)) as ReadableStream;
        const response = await fetch(url, { method: "PUT", headers: { "Content-Length": String(length) }, body, duplex: "half", signal } as RequestInit);
        if (response.ok) return true;
      } catch {
        if (signal.aborted) return false;
      }
      item.sentBytes -= counted; // this part starts again
      changed();
      if (signal.aborted) return false;
      await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
    }
    return false;
  };

  const run = async (item: Item) => {
    const controller = new AbortController();
    running.set(item.lessonId, controller);
    const failItem = (error: string) => Object.assign(item, { state: "failed", error });
    try {
      Object.assign(item, { state: "uploading", error: null });
      changed(true);
      const info = await stat(item.path).catch(() => null);
      if (!info || info.size !== item.sizeBytes) return failItem("file_moved");
      const parts = await auth.authed<Parts>("GET", `/api/lessons/teacher/lessons/${item.lessonId}/upload`);
      if (!parts.ok) return failItem(parts.status === 404 ? "gone" : parts.status === 0 ? "offline" : "server");
      const { partSize, done } = parts.data;
      const lastPart = Math.ceil(item.sizeBytes / partSize);
      const partLength = (n: number) => (n < lastPart ? partSize : item.sizeBytes - partSize * (lastPart - 1));
      item.sentBytes = done.reduce((sum, n) => sum + partLength(n), 0);
      changed();
      for (const part of parts.data.parts) {
        if (!(await putPart(item, part.url, (part.partNumber - 1) * partSize, partLength(part.partNumber), controller.signal))) {
          return controller.signal.aborted ? undefined : failItem("offline");
        }
      }
      Object.assign(item, { state: "finishing" });
      changed(true);
      const complete = await auth.authed("POST", `/api/lessons/teacher/lessons/${item.lessonId}/upload/complete`, {});
      if (!complete.ok) return failItem(complete.status === 0 ? "offline" : "server");
      Object.assign(item, { state: "done", sentBytes: item.sizeBytes });
    } finally {
      running.delete(item.lessonId);
      if (controller.signal.aborted && item.state === "uploading") item.state = "paused"; // stopped on purpose
      changed(true);
      await persist();
      pump();
    }
  };

  const take = (token: unknown) => {
    const file = typeof token === "string" ? picked.get(token) : undefined;
    if (file) picked.delete(token as string);
    return file;
  };

  /** New draft lessons for the picked videos (one API call), then their uploads join the queue. */
  const start = async (input: { courseId?: unknown; videos?: unknown }): Promise<ApiResponse<{ lessons: { lessonId: string; title: string }[] }>> => {
    if (!userId) return fail("SESSION_ENDED", "Please sign in again.", 401);
    const courseId = typeof input?.courseId === "string" && objectId.test(input.courseId) ? input.courseId : null;
    if (!courseId) return fail("NOT_FOUND", "This course does not exist.", 404);
    const videos = (Array.isArray(input?.videos) ? input.videos : []).slice(0, MAX_BATCH) as { token?: unknown; title?: unknown }[];
    const files = videos.map((v) => ({ title: typeof v?.title === "string" ? v.title.slice(0, 200) : "", file: take(v?.token) }));
    if (!files.length || files.some((f) => !f.file)) return fail("FILE_NOT_CHOSEN", "Choose the videos again.");
    const created = await auth.authed<{ lessons: { lessonId: string; title: string }[] }>("POST", `/api/lessons/teacher/courses/${courseId}/lessons/uploads`, {
      videos: files.map(({ title, file }) => ({ title, filename: file!.name, size: file!.size, mime: file!.mime })),
    });
    if (!created.ok) return created;
    for (const [i, lesson] of created.data.lessons.entries()) {
      const file = files[i]!.file!;
      const info = await stat(file.path);
      items.set(lesson.lessonId, { lessonId: lesson.lessonId, courseId, title: lesson.title, fileName: file.name, sizeBytes: file.size, sentBytes: 0, state: "queued", error: null, replace: false, path: file.path, mtimeMs: info.mtimeMs, userId });
    }
    await persist();
    changed(true);
    pump();
    return created;
  };

  /** A new original for an existing lesson: the API records it, then it uploads like the others. */
  const replace = async (input: { lessonId?: unknown; courseId?: unknown; title?: unknown; token?: unknown }): Promise<ApiResponse<{ lessonId: string }>> => {
    if (!userId) return fail("SESSION_ENDED", "Please sign in again.", 401);
    const lessonId = typeof input?.lessonId === "string" && objectId.test(input.lessonId) ? input.lessonId : null;
    const courseId = typeof input?.courseId === "string" && objectId.test(input.courseId) ? input.courseId : "";
    const file = take(input?.token);
    if (!lessonId) return fail("NOT_FOUND", "This lesson does not exist.", 404);
    if (!file) return fail("FILE_NOT_CHOSEN", "Choose the video again.");
    const started = await auth.authed<{ lessonId: string }>("POST", `/api/lessons/teacher/lessons/${lessonId}/source`, { filename: file.name, size: file.size, mime: file.mime });
    if (!started.ok) return started;
    running.get(lessonId)?.abort();
    const info = await stat(file.path);
    const title = typeof input?.title === "string" ? input.title.slice(0, 200) : file.name;
    items.set(lessonId, { lessonId, courseId, title, fileName: file.name, sizeBytes: file.size, sentBytes: 0, state: "queued", error: null, replace: true, path: file.path, mtimeMs: info.mtimeMs, userId });
    await persist();
    changed(true);
    pump();
    return started;
  };

  const list = (): LessonUpload[] => {
    const out = visible();
    for (const [id, item] of items) if (item.state === "done") items.delete(id); // shown once more, then forgotten
    return out;
  };

  /** Retry one failed upload, or resume every paused one. */
  const retry = (lessonId?: unknown): LessonUpload[] => {
    for (const item of items.values()) {
      if (item.userId !== userId) continue;
      const one = typeof lessonId === "string" && lessonId.length > 0;
      if (one ? item.lessonId === lessonId && item.state === "failed" && item.error !== "file_moved" && item.error !== "gone" : item.state === "paused") {
        Object.assign(item, { state: "queued", error: null });
      }
    }
    changed(true);
    pump();
    return visible();
  };

  /** Stop it here and on the server (a new lesson is removed; a replaced one keeps its video). */
  const cancel = async (lessonId: unknown): Promise<ApiResponse<LessonUpload[]>> => {
    if (typeof lessonId !== "string" || !objectId.test(lessonId)) return fail("NOT_FOUND", "Not found.", 404);
    running.get(lessonId)?.abort();
    const result = await auth.authed("POST", `/api/lessons/teacher/lessons/${lessonId}/upload/cancel`, {});
    // 404 = nothing left to stop on the server (finished or removed): forget it here too
    if (!result.ok && result.status !== 404) return result;
    items.delete(lessonId);
    await persist();
    changed(true);
    return { ok: true, status: 200, data: visible() };
  };

  return Object.freeze({ signedIn, signedOut, active, stopForQuit, pickVideos, start, replace, list, retry, cancel });
};

export type LessonUploads = ReturnType<typeof makeLessonUploads>;
