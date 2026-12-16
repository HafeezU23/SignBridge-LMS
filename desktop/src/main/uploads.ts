/**
 * Course files (teacher), as in HunarHubApp `lms/src/main/uploads.ts`. The portal never sees a path
 * or a storage link:
 * 1. pickFile() opens the Windows "Open" dialog and keeps the path here; the portal gets a one-time
 *    token with the name, size and type;
 * 2. upload asks the API for a presigned PUT, streams the file from disk straight to Cloudflare R2
 *    (nothing held in memory, progress sent to the portal), then tells the API it finished (the API
 *    checks the stored size). A failed or cancelled upload is cancelled on the API too.
 */
import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { basename, extname } from "node:path";
import { Readable, Transform } from "node:stream";
import { dialog, type BrowserWindow } from "electron";
import { PORTAL_EVENTS, type ApiResponse, type PickedFile } from "../shared/bridge";
import type { AuthClient } from "./authClient";

/** Same list as the backend's MATERIAL_FILE_TYPES. */
const TYPES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  doc: "application/msword",
  txt: "text/plain",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ppt: "application/vnd.ms-powerpoint",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel",
  csv: "text/csv",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
  mp4: "video/mp4",
  webm: "video/webm",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  zip: "application/zip",
};
const FILTERS = [{ name: "Documents, slides, sheets, audio, video, pictures", extensions: Object.keys(TYPES) }];

const objectId = /^[a-f0-9]{24}$/i;
/** Uploads may only go to Cloudflare R2 over https. */
const isStorageUrl = (url: string) => {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname.endsWith(".r2.cloudflarestorage.com");
  } catch {
    return false;
  }
};

type Picked = { path: string; size: number; mime: string; name: string };
const picked = new Map<string, Picked>();
const running = new Map<string, AbortController>();

const fail = (code: string, message: string, status = 400): ApiResponse<never> => ({ ok: false, status, code, message });

export const makeUploads = (auth: AuthClient, portal: () => BrowserWindow | null) => {
  const report = (token: string, percent: number, phase: "uploading" | "checking" = "uploading") =>
    portal()?.webContents.send(PORTAL_EVENTS.uploadProgress, { token, percent, phase });

  const pickFile = async (): Promise<PickedFile | null> => {
    const win = portal();
    if (!win) return null;
    const { canceled, filePaths } = await dialog.showOpenDialog(win, { title: "Choose a file", properties: ["openFile"], filters: FILTERS });
    if (canceled || !filePaths[0]) return null;
    const path = filePaths[0];
    const mime = TYPES[extname(path).slice(1).toLowerCase()];
    const info = await stat(path).catch(() => null);
    if (!mime || !info?.isFile() || info.size === 0) return null;
    const token = randomUUID();
    picked.set(token, { path, size: info.size, mime, name: basename(path) });
    return { token, name: basename(path), size: info.size, mime };
  };

  /** PUT the file to the presigned link, reporting progress as the bytes go out. */
  const put = async (token: string, file: Picked, upload: { url: string; headers?: Record<string, string> }): Promise<"ok" | "failed" | "cancelled"> => {
    if (!isStorageUrl(upload.url)) return "failed";
    const controller = new AbortController();
    running.set(token, controller);
    let sent = 0;
    let last = -1;
    const counter = new Transform({
      transform(chunk: Buffer, _enc, done) {
        sent += chunk.length;
        const percent = Math.min(99, Math.floor((sent / Math.max(1, file.size)) * 100));
        if (percent !== last) report(token, (last = percent));
        done(null, chunk);
      },
    });
    try {
      const response = await fetch(upload.url, {
        method: "PUT",
        headers: { ...(upload.headers ?? {}), "Content-Type": file.mime, "Content-Length": String(file.size) },
        body: Readable.toWeb(createReadStream(file.path).pipe(counter)) as ReadableStream,
        duplex: "half",
        signal: controller.signal,
      } as RequestInit);
      return response.ok ? "ok" : "failed";
    } catch {
      return controller.signal.aborted ? "cancelled" : "failed";
    } finally {
      running.delete(token);
    }
  };

  type Started = { materialId: string; upload: { url: string; headers?: Record<string, string> } };

  const run = async <T>(token: unknown, start: (file: Picked) => Promise<ApiResponse<Started>>, confirmPath: (id: string) => string, cancelPath: ((id: string) => string) | null) => {
    const file = typeof token === "string" ? picked.get(token) : undefined;
    if (!file) return fail("FILE_NOT_CHOSEN", "Choose the file again.");
    picked.delete(token as string);
    const started = await start(file);
    if (!started.ok) return started;
    report(token as string, 0);
    const result = await put(token as string, file, started.data.upload);
    if (result !== "ok") {
      if (cancelPath) await auth.authed("POST", cancelPath(started.data.materialId)).catch(() => undefined);
      return result === "cancelled" ? fail("UPLOAD_CANCELLED", "Upload cancelled.") : fail("UPLOAD_FAILED", "The file could not be sent. Check your internet connection and try again.", 502);
    }
    report(token as string, 100, "checking");
    return auth.authed<T>("POST", confirmPath(started.data.materialId));
  };

  const uploadMaterial = (input: { token?: unknown; courseId?: unknown; title?: unknown; lectureId?: unknown }) => {
    const courseId = typeof input?.courseId === "string" && objectId.test(input.courseId) ? input.courseId : null;
    const lectureId = typeof input?.lectureId === "string" && objectId.test(input.lectureId) ? input.lectureId : null;
    const title = typeof input?.title === "string" ? input.title.slice(0, 200) : "";
    if (!courseId) return Promise.resolve(fail("NOT_FOUND", "This course does not exist.", 404));
    return run(
      input.token,
      (file) => auth.authed<Started>("POST", `/api/courses/teacher/courses/${courseId}/files`, { title, lectureId, filename: file.name, size: file.size, mime: file.mime }),
      (id) => `/api/courses/teacher/materials/${id}/uploaded`,
      (id) => `/api/courses/teacher/materials/${id}/cancel`
    );
  };

  const replaceMaterial = (input: { token?: unknown; materialId?: unknown }) => {
    const materialId = typeof input?.materialId === "string" && objectId.test(input.materialId) ? input.materialId : null;
    if (!materialId) return Promise.resolve(fail("NOT_FOUND", "This file does not exist.", 404));
    return run(
      input.token,
      (file) => auth.authed<Started>("POST", `/api/courses/teacher/materials/${materialId}/replace`, { filename: file.name, size: file.size, mime: file.mime }),
      (id) => `/api/courses/teacher/materials/${id}/replaced`,
      null // the old file stays; the next replace overwrites `pending`
    );
  };

  const cancelUpload = (token: unknown) => {
    if (typeof token === "string") running.get(token)?.abort();
  };

  return Object.freeze({ pickFile, uploadMaterial, replaceMaterial, cancelUpload });
};

export type Uploads = ReturnType<typeof makeUploads>;
