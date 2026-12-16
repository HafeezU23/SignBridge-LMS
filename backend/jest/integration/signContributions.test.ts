import { gunzipSync } from "node:zlib";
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
import { makeTestVideo, setSttForTests } from "../../src/modules/lessons/index.js";
import { FRAME_SIZE, TRACK_SCALE } from "../../src/modules/signs/internal/constants/signs.js";
import { SignContributionModel, SignModel } from "../../src/modules/signs/internal/models/sign.model.js";
import { encodeTrack } from "../../src/modules/signs/internal/utils/signTrack.js";
import { UserModel } from "../../src/modules/identity/internal/models/user.model.js";
import { hashPassword } from "../../src/modules/identity/internal/utils/password.js";
import { makeDevice, makePkce } from "../helpers/dpopClient.js";

/**
 * Integration tests for privacy-preserving teacher sign recording, gesture editing completion,
 * admin review workflow, notifications, and .signpack.gz training data export.
 */
const sent: { to: string; type: string; vars: Record<string, string | number> }[] = [];
const mailer = { sendTemplate: async (e: (typeof sent)[number]) => void sent.push(e), trySendTemplate: async (e: (typeof sent)[number]) => (sent.push(e), true) };
const lastCode = (to: string) => String([...sent].reverse().find((e) => e.to === to && e.type === "otp")!.vars.code);
const storage = makeMemoryStorage();

let server: Server;
let base: string;
const dbName = `hunarhub_signs_${Date.now()}`;
const PASS = "Test-Pass-12345";

const people = {
  teacher: { name: "Sara Teacher", email: "teacher1.signs@test.edupercept", role: "teacher" },
  otherTeacher: { name: "Bilal Teacher", email: "teacher2.signs@test.edupercept", role: "teacher" },
  student: { name: "Ayesha Student", email: "student.signs@test.edupercept", role: "student" },
  admin: { name: "Admin Reviewer", email: "admin.signs@test.edupercept", role: "admin", adminRole: "super" },
} as const;

type Device = Awaited<ReturnType<typeof makeDevice>>;
type Who = { device: Device; token: string };

const call = async (who: Who, method: "get" | "post" | "patch" | "delete", p: string, body?: unknown) => {
  const req = request(server)
    [method](p)
    .set("DPoP", await who.device.proof(method.toUpperCase(), `${base}${p.split("?")[0]}`, who.token))
    .set("Authorization", `DPoP ${who.token}`);
  return body === undefined ? req : req.send(body as object);
};

const downloadGz = async (who: Who, p: string): Promise<Buffer> => {
  const res = await request(server)
    .get(p)
    .set("DPoP", await who.device.proof("GET", `${base}${p.split("?")[0]}`, who.token))
    .set("Authorization", `DPoP ${who.token}`)
    .buffer(true)
    .parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on("data", (chunk: Buffer) => chunks.push(chunk));
      r.on("end", () => cb(null, Buffer.concat(chunks)));
    });
  expect(res.status).toBe(200);
  return res.body as Buffer;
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

function makeValidTrack(framesCount = 24, handOffset = 0.25): string {
  const frames: number[][] = [];
  for (let i = 0; i < framesCount; i++) {
    const f = new Array<number>(FRAME_SIZE).fill(0);
    // Visible right & left hand motion
    f[0] = handOffset + i * 0.005;
    f[1] = 0.35;
    f[63] = -handOffset;
    f[64] = 0.3;
    // Pose shoulders centered around origin with distance 1.0
    f[126 + 0 * 3 + 1] = -0.75; // nose
    f[126 + 1 * 3] = 0.5; // L shoulder
    f[126 + 2 * 3] = -0.5; // R shoulder
    frames.push(f);
  }
  return encodeTrack(frames, TRACK_SCALE);
}

function makeEmptyHandTrack(framesCount = 20): string {
  const frames: number[][] = [];
  for (let i = 0; i < framesCount; i++) {
    const f = new Array<number>(FRAME_SIZE).fill(0);
    f[126 + 1 * 3] = 0.5;
    f[126 + 2 * 3] = -0.5;
    frames.push(f);
  }
  return encodeTrack(frames, TRACK_SCALE);
}

let teacher: Who, otherTeacher: Who, student: Who, admin: Who;
let courseId = "";
let lessonId = "";

beforeAll(async () => {
  useStorage(storage);
  await connectDB(dbName);
  await UserModel.syncIndexes();
  await JobModel.syncIndexes();
  const passwordHash = await hashPassword(PASS);
  await UserModel.create(Object.values(people).map((p) => ({ ...p, passwordHash, emailVerifiedAt: new Date() })));
  server = createApp({ mailer }).listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  [teacher, otherTeacher, student, admin] = await Promise.all([
    appSignIn(people.teacher.email),
    appSignIn(people.otherTeacher.email),
    appSignIn(people.student.email),
    adminSignIn(people.admin.email),
  ]);

  const course = await call(teacher, "post", "/api/courses/teacher/courses", { title: "PSL Science 101" });
  courseId = course.body.data.id;
  await call(teacher, "post", `/api/courses/teacher/courses/${courseId}/students`, { email: people.student.email });

  const dir = await mkdtemp(path.join(tmpdir(), "ep-signs-"));
  await makeTestVideo(path.join(dir, "lesson.mp4"), 3);
  const videoBytes = await readFile(path.join(dir, "lesson.mp4"));
  await rm(dir, { recursive: true, force: true });

  setSttForTests({
    name: "mock-stt",
    async transcribe() {
      return {
        language: "en",
        durationSec: 3,
        segments: [
          {
            start: 0.1,
            end: 2.8,
            text: "Quantum ab",
            words: [
              { w: "Quantum", start: 0.1, end: 1.4 },
              { w: "ab", start: 1.5, end: 2.7 },
            ],
          },
        ],
      };
    },
  });

  const batch = await call(teacher, "post", `/api/lessons/teacher/courses/${courseId}/lessons/uploads`, {
    videos: [{ title: "Quantum Intro", filename: "q.mp4", size: videoBytes.length, mime: "video/mp4" }],
  });
  expect(batch.status).toBe(200);
  lessonId = batch.body.data.lessons[0].lessonId;
  const upParts = await call(teacher, "get", `/api/lessons/teacher/lessons/${lessonId}/upload`);
  expect(upParts.status).toBe(200);
  const lessonDoc = (await mongoose.connection.db!.collection("lectures").findOne({ _id: new mongoose.Types.ObjectId(lessonId) }))!;
  storage.putPartForTests(lessonDoc.source.uploadId, 1, videoBytes.length);
  const doneUp = await call(teacher, "post", `/api/lessons/teacher/lessons/${lessonId}/upload/complete`);
  expect(doneUp.status).toBe(200);
  await storage.putObject(lessonDoc.source.key, videoBytes, "video/mp4");

  while (await worker.runOnce()) {
    // Process video + transcription + initial timeline build
  }
}, 120_000);

afterAll(async () => {
  setSttForTests(null);
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (mongoose.connection.db) await mongoose.connection.db.dropDatabase();
  await mongoose.disconnect();
});

describe("Teacher sign recording, complete editing, and admin training export", () => {
  let quantumContribId = "";
  let rejectContribId = "";

  it("rejects sign recordings without consent or without visible hands", async () => {
    const noConsent = await call(teacher, "post", "/api/signs/teacher/recordings", {
      word: "quantum",
      lectureId: lessonId,
      frames: 24,
      fps: 20,
      aspect: 1.333,
      data: makeValidTrack(24),
      consent: false,
    });
    expect(noConsent.status).toBe(400);

    const noHands = await call(teacher, "post", "/api/signs/teacher/recordings", {
      word: "quantum",
      lectureId: lessonId,
      frames: 20,
      fps: 20,
      aspect: 1.333,
      data: makeEmptyHandTrack(20),
      consent: true,
    });
    expect(noHands.status).toBe(400);
  });

  it("blocks another teacher from attaching recordings to or completing gesture editing on a lesson they do not own", async () => {
    const rec = await call(otherTeacher, "post", "/api/signs/teacher/recordings", {
      word: "quantum",
      lectureId: lessonId,
      frames: 24,
      fps: 20,
      data: makeValidTrack(24),
      consent: true,
    });
    expect(rec.status).toBe(404);

    const complete = await call(otherTeacher, "post", `/api/signs/teacher/lessons/${lessonId}/complete-editing`, {});
    expect(complete.status).toBe(404);
  });

  it("lets a teacher record avatar signs (without raw video), complete gesture editing, and serve them in lesson playback", async () => {
    // Initially "quantum" and "ab" have no sign (text)
    const before = await call(teacher, "get", `/api/signs/teacher/lessons/${lessonId}`);
    expect(before.status).toBe(200);
    expect(before.body.data.items.map((i: { word: string; kind: string }) => [i.word, i.kind])).toEqual([
      ["quantum", "text"],
      ["ab", "text"],
    ]);

    // Check needed words shows both missing words
    const needed = await call(teacher, "get", "/api/signs/teacher/needed");
    expect(needed.status).toBe(200);
    expect(needed.body.data.items.map((w: { word: string }) => w.word)).toContain("quantum");

    // Record "quantum" (24 raw frames -> resampled 32 frames for avatar playback, raw saved in sign_contributions)
    const rec = await call(teacher, "post", "/api/signs/teacher/recordings", {
      word: "Quantum",
      lectureId: lessonId,
      frames: 24,
      fps: 20,
      aspect: 1.333,
      data: makeValidTrack(24),
      consent: true,
    });
    expect(rec.status).toBe(201);
    quantumContribId = rec.body.data.id;
    expect(rec.body.data.word).toBe("quantum");
    expect(rec.body.data.status).toBe("pending");
    expect(rec.body.data.preview.frames).toBe(32);

    // Record fingerspelled letters a and b as well
    expect(
      (
        await call(teacher, "post", "/api/signs/teacher/recordings", {
          word: "letter a",
          lectureId: lessonId,
          frames: 16,
          fps: 20,
          data: makeValidTrack(16, 0.2),
          consent: true,
        })
      ).status
    ).toBe(201);
    expect(
      (
        await call(teacher, "post", "/api/signs/teacher/recordings", {
          word: "letter b",
          lectureId: lessonId,
          frames: 16,
          fps: 20,
          data: makeValidTrack(16, 0.35),
          consent: true,
        })
      ).status
    ).toBe(201);

    // Verify SignContribution stores only raw holistic landmarks (24 frames * 147 * 2 bytes), never video
    const savedDoc = await SignContributionModel.findById(quantumContribId).select("+data");
    expect(Buffer.isBuffer(savedDoc?.data)).toBe(true);
    expect(savedDoc?.data.length).toBe(24 * FRAME_SIZE * 2);

    // Complete gesture editing -> rebuilds timeline, marks captionsReviewed, publishes cleanly
    const done = await call(teacher, "post", `/api/signs/teacher/lessons/${lessonId}/complete-editing`, {});
    expect(done.status).toBe(200);
    expect(done.body.data.completed).toBe(true);
    expect(done.body.data.recordedForLesson).toBe(3);
    expect(done.body.data.signs.items.map((i: { word: string; provider: string; kind: string }) => [i.word, i.provider, i.kind])).toEqual([
      ["quantum", "teacher", "sign"],
      ["ab", "fingerspell", "spelled"],
      ["ab", "fingerspell", "spelled"],
    ]);

    // Publish and verify enrolled student gets the teacher's avatar signs immediately
    const pub = await call(teacher, "patch", `/api/lessons/teacher/lessons/${lessonId}`, { published: true });
    expect(pub.status).toBe(200);
    expect(pub.body.data.published).toBe(true);

    const stuSigns = await call(student, "get", `/api/signs/student/lessons/${lessonId}`);
    expect(stuSigns.status).toBe(200);
    expect(stuSigns.body.data.items.some((i: { word: string; provider: string }) => i.word === "quantum" && i.provider === "teacher")).toBe(true);
  });

  it("lets admins review, approve globally, notify teacher, and export .signpack.gz for PSL retraining", async () => {
    const list = await call(admin, "get", "/api/signs/admin/recordings?status=pending");
    expect(list.status).toBe(200);
    expect(list.body.data.counts.pending).toBe(3);

    const inspect = await call(admin, "get", `/api/signs/admin/recordings/${quantumContribId}`);
    expect(inspect.status).toBe(200);
    expect(inspect.body.data.recording.word).toBe("quantum");
    expect(inspect.body.data.recording.frames).toBe(32);

    const approved = await call(admin, "post", `/api/signs/admin/recordings/${quantumContribId}/review`, {
      decision: "approve",
      word: "quantum",
      note: "Clear handshape.",
    });
    expect(approved.status).toBe(200);
    expect(approved.body.data.status).toBe("approved");

    while (await worker.runOnce()) {
      // rebuild queued timelines
    }

    // Teacher's lesson timeline now uses the promoted "contributed" global entry (and temporary teacher:id row was cleaned up)
    const afterApprove = await call(student, "get", `/api/signs/student/lessons/${lessonId}`);
    expect(afterApprove.status).toBe(200);
    expect(afterApprove.body.data.items[0].provider).toBe("contributed");
    expect(await SignModel.countDocuments({ word: "quantum", packVersion: "contributed" })).toBe(1);

    // Teacher received approval notification
    const notes = await call(teacher, "get", "/api/notifications/me");
    expect(notes.status).toBe(200);
    expect(notes.body.data.items.some((n: { title: string }) => n.title.includes('Sign approved: "quantum"'))).toBe(true);

    // Withdrawing an already approved recording fails with 409
    const withdrawApproved = await call(teacher, "delete", `/api/signs/teacher/recordings/${quantumContribId}`);
    expect(withdrawApproved.status).toBe(409);

    // Export approved training pack and verify GestureTrainer v2 NDJSON format + raw whole 24 frames
    const gzBytes = await downloadGz(admin, "/api/signs/admin/recordings/export");
    const lines = gunzipSync(gzBytes).toString("utf8").trim().split("\n").map((l) => JSON.parse(l));
    expect(lines[0]).toMatchObject({
      type: "manifest",
      formatVersion: 2,
      language: "psl",
      featureLayout: "holistic-147-v1",
      encoding: "int16-le-base64",
      scale: TRACK_SCALE,
      words: 1,
    });
    expect(lines[1]).toMatchObject({
      type: "sign",
      word: "quantum",
      source: "real_clip",
      quality: "good",
      frames: 24,
      fps: 20,
    });
  });

  it("supports rejecting a pending sign and withdrawing another pending sign", async () => {
    const rec1 = await call(teacher, "post", "/api/signs/teacher/recordings", {
      word: "molecule",
      frames: 20,
      fps: 20,
      data: makeValidTrack(20),
      consent: true,
    });
    expect(rec1.status).toBe(201);
    rejectContribId = rec1.body.data.id;

    const rej = await call(admin, "post", `/api/signs/admin/recordings/${rejectContribId}/review`, {
      decision: "reject",
      note: "Please hold the hand slightly higher.",
    });
    expect(rej.status).toBe(200);
    expect(rej.body.data.status).toBe("rejected");

    const rec2 = await call(teacher, "post", "/api/signs/teacher/recordings", {
      word: "atom",
      frames: 20,
      fps: 20,
      data: makeValidTrack(20),
      consent: true,
    });
    expect(rec2.status).toBe(201);
    const withdrawn = await call(teacher, "delete", `/api/signs/teacher/recordings/${rec2.body.data.id}`);
    expect(withdrawn.status).toBe(200);
    expect(withdrawn.body.data.withdrawn).toBe(true);
  });
});
