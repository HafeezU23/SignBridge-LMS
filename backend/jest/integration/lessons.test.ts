import { createDecipheriv } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import mongoose from "mongoose";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { connectDB } from "../../src/shared/db/index.js";
import { makeMemoryStorage, useStorage } from "../../src/shared/storage/index.js";
import { JobModel, worker } from "../../src/shared/index.js";
import { makeTestVideo } from "../../src/modules/lessons/index.js";
import { makeLessonsService } from "../../src/modules/lessons/internal/services/lessons.service.js";
import { UserModel } from "../../src/modules/identity/internal/models/user.model.js";
import { hashPassword } from "../../src/modules/identity/internal/utils/password.js";
import { makeDevice, makePkce } from "../helpers/dpopClient.js";

/**
 * Lesson videos against a throwaway Atlas database and the in-memory storage double, with a REAL
 * encode: draft lessons from chosen videos, resumable multipart upload (missing parts refused), the
 * worker job (ffmpeg → AES-128 HLS, original deleted), publish rules, who may watch, the playlist and
 * key (the key really decrypts the parts), progress, delete / restore / purge, platform settings + jobs.
 */
const sent: { to: string; type: string; vars: Record<string, string | number> }[] = [];
const mailer = { sendTemplate: async (e: (typeof sent)[number]) => void sent.push(e), trySendTemplate: async (e: (typeof sent)[number]) => (sent.push(e), true) };
const lastCode = (to: string) => String([...sent].reverse().find((e) => e.to === to && e.type === "otp")!.vars.code);
const storage = makeMemoryStorage();

let server: Server;
let base: string;
const dbName = `hunarhub_test_${Date.now()}`;
const PASS = "Test-Pass-12345";
const MB = 1024 * 1024;
const people = {
  teacher: { name: "Bilal Teacher", email: "teacher.lessons@test.edupercept", role: "teacher" },
  other: { name: "Omar Teacher", email: "other.lessons@test.edupercept", role: "teacher" },
  student: { name: "Ayesha Student", email: "student.lessons@test.edupercept", role: "student" },
  outsider: { name: "Zara Student", email: "zara.lessons@test.edupercept", role: "student" },
  admin: { name: "Sara Super", email: "super.lessons@test.edupercept", role: "admin", adminRole: "super" },
} as const;

type Device = Awaited<ReturnType<typeof makeDevice>>;
type Who = { device: Device; token: string };

const call = async (who: Who, method: "get" | "post" | "patch" | "delete", path: string, body?: unknown) => {
  const req = request(server)
    [method](path)
    .set("DPoP", await who.device.proof(method.toUpperCase(), `${base}${path.split("?")[0]}`, who.token))
    .set("Authorization", `DPoP ${who.token}`);
  return body === undefined ? req : req.send(body as object);
};

const appSignIn = async (email: string): Promise<Who> => {
  const device = await makeDevice();
  const post = async (p: string, body: unknown) => request(server).post(p).set("DPoP", await device.proof("POST", `${base}${p}`)).send(body as object);
  const pkce = makePkce();
  let res = await post("/api/identity/auth/sign-in", { email, password: PASS, codeChallenge: pkce.challenge, codeChallengeMethod: "S256", deviceName: "Test PC" });
  if (res.body.data.next === "device_code") res = await post("/api/identity/auth/sign-in/verify-code", { ticket: res.body.data.ticket, code: lastCode(email) });
  const tokens = await post("/api/identity/auth/token", { code: res.body.data.code, codeVerifier: pkce.verifier });
  expect(tokens.status).toBe(200);
  return { device, token: tokens.body.data.accessToken };
};

const adminSignIn = async (email: string): Promise<Who> => {
  const device = await makeDevice();
  const p = "/api/identity/admin/auth/sign-in";
  const res = await request(server).post(p).set("DPoP", await device.proof("POST", `${base}${p}`)).send({ email, password: PASS });
  expect(res.status).toBe(200);
  return { device, token: res.body.data.accessToken };
};

const lectures = () => mongoose.connection.db!.collection("lectures");

let teacher: Who, other: Who, student: Who, outsider: Who, admin: Who;
let courseId = "";
let lessonId = "";
let videoBytes: Buffer;

beforeAll(async () => {
  useStorage(storage);
  await connectDB(dbName);
  await UserModel.syncIndexes();
  await JobModel.syncIndexes();
  const passwordHash = await hashPassword(PASS);
  await UserModel.create(Object.values(people).map((p) => ({ ...p, passwordHash, emailVerifiedAt: new Date() })));
  server = createApp({ mailer }).listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  [teacher, other, student, outsider, admin] = await Promise.all([
    appSignIn(people.teacher.email),
    appSignIn(people.other.email),
    appSignIn(people.student.email),
    appSignIn(people.outsider.email),
    adminSignIn(people.admin.email),
  ]);
  const course = await call(teacher, "post", "/api/courses/teacher/courses", { title: "Computer basics" });
  courseId = course.body.data.id;
  await call(teacher, "post", `/api/courses/teacher/courses/${courseId}/students`, { email: people.student.email });
  const dir = await mkdtemp(path.join(tmpdir(), "ep-test-"));
  await makeTestVideo(path.join(dir, "lesson.mp4"), 4);
  videoBytes = await readFile(path.join(dir, "lesson.mp4"));
  await rm(dir, { recursive: true, force: true });
}, 120_000);

afterAll(async () => {
  server?.close();
  await mongoose.connection.db?.dropDatabase();
  await mongoose.disconnect();
});

describe("adding lessons", () => {
  it("makes draft lessons from chosen videos; refuses other courses, wrong files and too many", async () => {
    const video = (title: string, size = videoBytes.length) => ({ title, filename: `${title}.mp4`, size, mime: "video/mp4" });
    expect((await call(other, "post", `/api/lessons/teacher/courses/${courseId}/lessons/uploads`, { videos: [video("Not mine")] })).status).toBe(404);
    const wrong = await call(teacher, "post", `/api/lessons/teacher/courses/${courseId}/lessons/uploads`, { videos: [{ ...video("Slides"), mime: "application/pdf" }] });
    expect(wrong.status).toBe(400);
    const tooBig = await call(teacher, "post", `/api/lessons/teacher/courses/${courseId}/lessons/uploads`, { videos: [video("Huge", 2000 * MB)] });
    expect(tooBig.body.details).toMatchObject({ code: "FILE_TOO_LARGE", maxMB: 1024 });
    expect((await call(teacher, "post", `/api/lessons/teacher/courses/${courseId}/lessons/uploads`, { videos: Array.from({ length: 21 }, (_, i) => video(`Lesson ${i}`)) })).status).toBe(400);

    const made = await call(teacher, "post", `/api/lessons/teacher/courses/${courseId}/lessons/uploads`, { videos: [video("Using the mouse"), video("Typing")] });
    expect(made.status).toBe(200);
    expect(made.body.data.lessons.map((l: { title: string }) => l.title)).toEqual(["Using the mouse", "Typing"]);
    lessonId = made.body.data.lessons[0].lessonId;
    const list = await call(teacher, "get", `/api/lessons/teacher/courses/${courseId}/lessons`);
    expect(list.body.data.lessons.map((l: { status: string; order: number }) => [l.status, l.order])).toEqual([["uploading", 0], ["uploading", 1]]);
    expect(list.body.data.videoReady).toBe(true);
  });

  it("uploads in parts: a missing part is refused, then the upload resumes and completes", async () => {
    const first = await call(teacher, "get", `/api/lessons/teacher/lessons/${lessonId}/upload`);
    expect(first.body.data).toMatchObject({ sizeBytes: videoBytes.length, done: [] });
    expect(first.body.data.parts).toHaveLength(1);
    expect((await call(teacher, "post", `/api/lessons/teacher/lessons/${lessonId}/upload/complete`)).body.details.code).toBe("UPLOAD_MISSING");

    const { source } = (await lectures().findOne({ _id: new mongoose.Types.ObjectId(lessonId) }))!;
    storage.putPartForTests(source.uploadId, 1, videoBytes.length);
    const again = await call(teacher, "get", `/api/lessons/teacher/lessons/${lessonId}/upload`);
    expect(again.body.data).toMatchObject({ done: [1], parts: [] });
    expect((await call(other, "post", `/api/lessons/teacher/lessons/${lessonId}/upload/complete`)).status).toBe(404);
    const done = await call(teacher, "post", `/api/lessons/teacher/lessons/${lessonId}/upload/complete`);
    expect(done.status).toBe(200);
    expect(done.body.data.status).toBe("uploaded");
    expect(await JobModel.countDocuments({ type: "lessons.process_video", "payload.lessonId": lessonId, status: "pending" })).toBe(1);
  });

  it("stopping an upload removes a lesson that never had a video", async () => {
    const list = await call(teacher, "get", `/api/lessons/teacher/courses/${courseId}/lessons`);
    const typing = list.body.data.lessons.find((l: { title: string }) => l.title === "Typing");
    const stop = await call(teacher, "post", `/api/lessons/teacher/lessons/${typing.id}/upload/cancel`);
    expect(stop.body.data).toEqual({ removed: true });
    expect((await call(teacher, "get", `/api/lessons/teacher/courses/${courseId}/lessons`)).body.data.lessons).toHaveLength(1);
  });
});

describe("processing and watching", () => {
  it("cannot be published before its video is ready", async () => {
    const res = await call(teacher, "patch", `/api/lessons/teacher/lessons/${lessonId}`, { published: true });
    expect(res.body.details.code).toBe("NOT_READY");
  });

  it("the worker encrypts the original (real ffmpeg), keeps only the encrypted parts", async () => {
    // The memory double stores sizes for multipart uploads; put the real bytes where the worker reads
    const { source } = (await lectures().findOne({ _id: new mongoose.Types.ObjectId(lessonId) }))!;
    await storage.putObject(source.key, videoBytes, "video/mp4");
    expect(await worker.runOnce()).toBe(true);

    const lesson = (await lectures().findOne({ _id: new mongoose.Types.ObjectId(lessonId) }))!;
    expect(lesson).toMatchObject({ status: "needs_review", currentVersion: 1, source: null, progress: 100 });
    expect(lesson.durationSec).toBeGreaterThanOrEqual(3);
    expect(lesson.videoVersions[0]).toMatchObject({ status: "ready", prefix: `lectures/${lessonId}/v1/` });
    expect(lesson.videoVersions[0].keyCipher).toBeTruthy();
    expect(storage.has(source.key)).toBe(false);
    expect(storage.has(`lectures/${lessonId}/v1/index.m3u8`)).toBe(true);
    expect(await JobModel.countDocuments({ status: "done" })).toBe(1);
  }, 120_000);

  it("only enrolled students watch published lessons; the key decrypts the parts", async () => {
    expect((await call(student, "get", `/api/lessons/student/lessons/${lessonId}`)).status).toBe(404); // not published yet
    const teacherPreview = await call(teacher, "get", `/api/lessons/teacher/lessons/${lessonId}/play-session`);
    expect(teacherPreview.status).toBe(200);
    expect((await call(teacher, "patch", `/api/lessons/teacher/lessons/${lessonId}`, { published: true, skipReview: true })).body.data.published).toBe(true);

    const page = await call(student, "get", `/api/lessons/student/lessons/${lessonId}`);
    expect(page.body.data).toMatchObject({ title: "Using the mouse", playable: true, positionSec: 0, completed: false, previousId: null, nextId: null });
    expect((await call(outsider, "get", `/api/lessons/student/lessons/${lessonId}/play-session`)).status).toBe(404);
    expect((await call(other, "get", `/api/lessons/teacher/lessons/${lessonId}/play-session`)).status).toBe(404);

    const session = await call(student, "get", `/api/lessons/student/lessons/${lessonId}/play-session`);
    expect(session.body.data.playlistPath).toBe(`/api/lessons/student/lessons/${lessonId}/playlist.m3u8`);
    expect(session.body.data.watermarkText).toMatch(/^Ayesha Student • ID [0-9A-F]{8} • .+ PKT$/);
    expect(session.headers["cache-control"]).toContain("no-store");

    const playlist = await call(student, "get", session.body.data.playlistPath);
    expect(playlist.headers["content-type"]).toContain("mpegurl");
    const text = playlist.text;
    const keyLine = text.split("\n").find((l) => l.startsWith("#EXT-X-KEY"))!;
    expect(keyLine).toContain(`URI="/api/lessons/student/lessons/${lessonId}/key?v=1"`);
    const parts = text.split("\n").filter((l) => l.startsWith("https://"));
    expect(parts.length).toBeGreaterThan(0);
    expect(parts.every((l) => l.startsWith(`https://memory.test/lectures/${lessonId}/v1/seg_`))).toBe(true);

    expect((await call(outsider, "get", `/api/lessons/student/lessons/${lessonId}/key?v=1`)).status).toBe(404);
    const keyPath = `/api/lessons/student/lessons/${lessonId}/key?v=1`;
    const key = await request(server)
      .get(keyPath)
      .set("DPoP", await student.device.proof("GET", `${base}${keyPath.split("?")[0]}`, student.token))
      .set("Authorization", `DPoP ${student.token}`)
      .buffer(true)
      .parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => cb(null, Buffer.concat(chunks)));
    });
    expect(key.status).toBe(200);
    const raw = key.body as Buffer;
    expect(raw.length).toBe(16);
    const iv = Buffer.from(/IV=0x([0-9a-f]+)/i.exec(keyLine)![1]!, "hex");
    const firstPart = await storage.getObject(`lectures/${lessonId}/v1/seg_000.ts`);
    const decipher = createDecipheriv("aes-128-cbc", raw, iv);
    const plain = Buffer.concat([decipher.update(firstPart), decipher.final()]);
    expect(plain[0]).toBe(0x47); // MPEG-TS sync byte: the key really opens the video
    expect(firstPart[0] === 0x47 && firstPart[188] === 0x47).toBe(false); // and the stored part is not plain
  });

  it("saves the student's place, finishing, and study time", async () => {
    expect((await call(student, "post", `/api/lessons/student/lessons/${lessonId}/progress`, { positionSec: 2, watchedSec: 2 })).body.data).toEqual({ completed: false });
    expect((await call(student, "get", `/api/lessons/student/lessons/${lessonId}`)).body.data.positionSec).toBe(2);
    expect((await call(student, "post", `/api/lessons/student/lessons/${lessonId}/progress`, { positionSec: 4, completed: true })).body.data).toEqual({ completed: true });
    const learning = await call(student, "get", "/api/courses/student/learning");
    expect(learning.body.data[0]).toMatchObject({ lessons: 1, lessonsDone: 1 });
    expect((await call(outsider, "post", `/api/lessons/student/lessons/${lessonId}/progress`, { positionSec: 1 })).status).toBe(404);
  });
});

describe("delete, restore, purge", () => {
  it("delete hides the lesson; restore brings it back unpublished; the purge removes files and keys", async () => {
    const del = await call(teacher, "delete", `/api/lessons/teacher/lessons/${lessonId}`);
    expect(del.body.data).toEqual({ deleted: true, restorable: true });
    expect((await call(student, "get", `/api/lessons/student/lessons/${lessonId}/play-session`)).status).toBe(404);
    const list = await call(teacher, "get", `/api/lessons/teacher/courses/${courseId}/lessons`);
    expect(list.body.data).toMatchObject({ lessons: [], deleted: [{ id: lessonId, title: "Using the mouse" }] });
    expect((await call(teacher, "post", `/api/lessons/teacher/lessons/${lessonId}/restore`)).body.data.published).toBe(false);

    await call(teacher, "delete", `/api/lessons/teacher/lessons/${lessonId}`);
    const lessons = makeLessonsService({} as never);
    expect((await lessons.purge(new Date())).lessons).toBe(0); // too recent
    const result = await lessons.purge(new Date(Date.now() + 8 * 86_400_000));
    expect(result.lessons).toBe(1);
    expect(await lectures().countDocuments({ _id: new mongoose.Types.ObjectId(lessonId) })).toBe(0);
    expect(await storage.listKeys(`lectures/${lessonId}/`)).toEqual([]);
  });
});

describe("platform settings and jobs (admin)", () => {
  it("admins change the upload limit; lessons use it; teachers cannot reach it", async () => {
    expect((await call(teacher, "get", "/api/platform/admin/settings")).status).toBe(403);
    const view = await call(admin, "get", "/api/platform/admin/settings");
    expect(view.body.data).toMatchObject({ settings: { maxUploadMB: 1024, maxMaterialMB: 50 }, system: { videoKey: true, workerRunning: false } });
    expect((await call(admin, "patch", "/api/platform/admin/settings", { maxUploadMB: 5 })).status).toBe(400);
    expect((await call(admin, "patch", "/api/platform/admin/settings", { maxUploadMB: 10, maxMaterialMB: 2 })).body.data.settings).toEqual({ maxUploadMB: 10, maxMaterialMB: 2 });

    const big = await call(teacher, "post", `/api/lessons/teacher/courses/${courseId}/lessons/uploads`, { videos: [{ title: "Long one", filename: "a.mp4", size: 20 * MB, mime: "video/mp4" }] });
    expect(big.body.details).toMatchObject({ code: "FILE_TOO_LARGE", maxMB: 10 });
    const file = await call(teacher, "post", `/api/courses/teacher/courses/${courseId}/files`, { title: "Big slides", filename: "s.pdf", size: 3 * MB, mime: "application/pdf" });
    expect(file.body.details).toMatchObject({ code: "FILE_TOO_LARGE", maxMB: 2 });

    const jobs = await call(admin, "get", "/api/platform/admin/jobs?status=done");
    expect(jobs.body.data.items[0]).toMatchObject({ type: "lessons.process_video", status: "done", lessonId });
    expect((await call(admin, "post", `/api/platform/admin/jobs/${jobs.body.data.items[0].id}/retry`)).status).toBe(404); // only failed jobs
  });
});
