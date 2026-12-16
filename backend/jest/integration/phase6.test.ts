import { gzipSync } from "node:zlib";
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
import { setOcrForTests } from "../../src/modules/courses/index.js";
import { requeueScannedDocuments } from "../../src/modules/courses/internal/events/extractDocumentJob.js";
import { makeTestVideo, setSttForTests } from "../../src/modules/lessons/index.js";
import { FRAME_SIZE, TRACK_SCALE } from "../../src/modules/signs/internal/constants/signs.js";
import { encodeTrack } from "../../src/modules/signs/internal/utils/signTrack.js";
import { UserModel } from "../../src/modules/identity/internal/models/user.model.js";
import { hashPassword } from "../../src/modules/identity/internal/utils/password.js";
import { makeDevice, makePkce } from "../helpers/dpopClient.js";

/**
 * Phase 6 end-to-end integration tests (captions, signs, document reader, OCR) against
 * throwaway Atlas db + in-memory storage double.
 */
const sent: { to: string; type: string; vars: Record<string, string | number> }[] = [];
const mailer = { sendTemplate: async (e: (typeof sent)[number]) => void sent.push(e), trySendTemplate: async (e: (typeof sent)[number]) => (sent.push(e), true) };
const lastCode = (to: string) => String([...sent].reverse().find((e) => e.to === to && e.type === "otp")!.vars.code);
const storage = makeMemoryStorage();

let server: Server;
let base: string;
const dbName = `hunarhub_phase6_${Date.now()}`;
const PASS = "Test-Pass-12345";

const people = {
  teacher: { name: "Nadia Teacher", email: "teacher.p6@test.edupercept", role: "teacher" },
  student: { name: "Hamza Student", email: "student.p6@test.edupercept", role: "student" },
  outsider: { name: "Sana Student", email: "outsider.p6@test.edupercept", role: "student" },
  admin: { name: "Tariq Super", email: "super.p6@test.edupercept", role: "admin", adminRole: "super" },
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

function makeSampleSignPackGz(): Buffer {
  const frame = new Array<number>(FRAME_SIZE).fill(0);
  frame[0] = 0.2;
  frame[1] = 0.3;
  frame[126 + 1 * 3] = 0.5;
  frame[126 + 2 * 3] = -0.5;
  const data = encodeTrack([frame, frame, frame, frame], TRACK_SCALE);
  const words = ["hello", "thank you", ..."abcdefghijklmnopqrstuvwxyz".split("").map((c) => `letter ${c}`)];
  const lines = [
    JSON.stringify({
      type: "manifest",
      formatVersion: 2,
      name: "Test PSL Pack",
      version: "v1-test",
      language: "psl",
      featureLayout: "holistic-147-v1",
      frames: 4,
      encoding: "int16-le-base64",
      scale: TRACK_SCALE,
      aspect: 1.333,
      words: words.length,
      createdAt: new Date().toISOString(),
    }),
    ...words.map((word) =>
      JSON.stringify({
        type: "sign",
        word,
        source: "real_clip",
        quality: "good",
        frames: 4,
        fps: 20,
        data,
      })
    ),
  ];
  return gzipSync(lines.join("\n") + "\n");
}

let teacher: Who, student: Who, outsider: Who, admin: Who;
let courseId = "";
let lessonId = "";
let packId = "";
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
  [teacher, student, outsider, admin] = await Promise.all([
    appSignIn(people.teacher.email),
    appSignIn(people.student.email),
    appSignIn(people.outsider.email),
    adminSignIn(people.admin.email),
  ]);
  const course = await call(teacher, "post", "/api/courses/teacher/courses", { title: "Sign & Reading 101" });
  courseId = course.body.data.id;
  await call(teacher, "post", `/api/courses/teacher/courses/${courseId}/students`, { email: people.student.email });
  const dir = await mkdtemp(path.join(tmpdir(), "ep-p6-"));
  await makeTestVideo(path.join(dir, "lesson.mp4"), 3);
  videoBytes = await readFile(path.join(dir, "lesson.mp4"));
  await rm(dir, { recursive: true, force: true });
}, 120_000);

afterAll(async () => {
  setOcrForTests(null);
  setSttForTests(null);
  server?.close();
  await mongoose.connection.db?.dropDatabase();
  await mongoose.disconnect();
});

describe("sign packs (admin)", () => {
  it("rejects invalid packs, imports a valid .signpack.gz via worker, and activates it", async () => {
    expect((await call(teacher, "get", "/api/signs/admin/packs")).status).toBe(403);

    const bad = await request(server)
      .post("/api/signs/admin/packs")
      .set("DPoP", await admin.device.proof("POST", `${base}/api/signs/admin/packs`, admin.token))
      .set("Authorization", `DPoP ${admin.token}`)
      .set("Content-Type", "application/gzip")
      .send(Buffer.from("not-a-gzip"));
    expect(bad.status).toBe(400);

    const packGz = makeSampleSignPackGz();
    const up = await request(server)
      .post("/api/signs/admin/packs")
      .set("DPoP", await admin.device.proof("POST", `${base}/api/signs/admin/packs`, admin.token))
      .set("Authorization", `DPoP ${admin.token}`)
      .set("Content-Type", "application/gzip")
      .send(packGz);
    expect(up.status).toBe(200);
    expect(up.body.data.status).toBe("checking");
    packId = up.body.data.id;

    expect(await worker.runOnce()).toBe(true);
    const list = await call(admin, "get", "/api/signs/admin/packs");
    expect(list.body.data.packs[0]).toMatchObject({ id: packId, status: "ready", stats: { signs: 28, letters: 26, refused: 0 } });

    const act = await call(admin, "post", `/api/signs/admin/packs/${packId}/activate`, {});
    expect(act.status).toBe(200);
    expect(act.body.data.activePackId).toBe(packId);
    // Active pack cannot be deleted
    expect((await call(admin, "delete", `/api/signs/admin/packs/${packId}`)).status).toBe(409);
  });
});

describe("captions and sign timelines", () => {
  it("generates captions and sign timeline (library + fingerspell + text), enforces review before publish", async () => {
    setSttForTests({
      name: "mock-stt",
      async transcribe() {
        return {
          language: "en",
          durationSec: 3,
          segments: [
            {
              start: 0.2,
              end: 2.8,
              text: "Hello cat 123.",
              words: [
                { w: "Hello", start: 0.2, end: 0.9 },
                { w: "cat", start: 1.0, end: 1.9 },
                { w: "123.", start: 2.0, end: 2.8 },
              ],
            },
          ],
        };
      },
    });

    const made = await call(teacher, "post", `/api/lessons/teacher/courses/${courseId}/lessons/uploads`, {
      videos: [{ title: "Greetings", filename: "g.mp4", size: videoBytes.length, mime: "video/mp4" }],
    });
    lessonId = made.body.data.lessons[0].lessonId;
    const upParts = await call(teacher, "get", `/api/lessons/teacher/lessons/${lessonId}/upload`);
    expect(upParts.status).toBe(200);
    const lecture = (await mongoose.connection.db!.collection("lectures").findOne({ _id: new mongoose.Types.ObjectId(lessonId) }))!;
    storage.putPartForTests(lecture.source.uploadId, 1, videoBytes.length);
    const doneUp = await call(teacher, "post", `/api/lessons/teacher/lessons/${lessonId}/upload/complete`);
    expect(doneUp.status).toBe(200);
    await storage.putObject(lecture.source.key, videoBytes, "video/mp4");

    expect(await worker.runOnce()).toBe(true);

    // Captions not checked yet -> publish refused unless skipReview
    const blocked = await call(teacher, "patch", `/api/lessons/teacher/lessons/${lessonId}`, { published: true });
    expect(blocked.status).toBe(409);
    expect(blocked.body.details.code).toBe("CAPTIONS_NOT_REVIEWED");

    const detail = await call(teacher, "get", `/api/lessons/teacher/lessons/${lessonId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.lesson.status).toBe("needs_review");
    expect(detail.body.data.captions).toHaveLength(1);

    // Edit captions -> rebuilds timeline, marks captionsReviewed: true
    const edited = await call(teacher, "patch", `/api/lessons/teacher/lessons/${lessonId}/captions`, {
      segments: [{ start: 0.2, end: 2.8, text: "Thank you cat 123." }],
    });
    expect(edited.status).toBe(200);
    expect(edited.body.data.captionsReviewed).toBe(true);
    expect(edited.body.data.captionsSource).toBe("teacher_edited");

    expect((await call(teacher, "patch", `/api/lessons/teacher/lessons/${lessonId}`, { published: true })).body.data.published).toBe(true);

    // Student gets captions + signs; outsider gets 404
    const sc = await call(student, "get", `/api/lessons/student/lessons/${lessonId}/captions`);
    expect(sc.status).toBe(200);
    expect(sc.body.data.vtt).toContain("WEBVTT");
    expect(sc.body.data.cues[0].text).toContain("Thank you cat 123.");

    const ss = await call(student, "get", `/api/signs/student/lessons/${lessonId}`);
    expect(ss.status).toBe(200);
    // "thank you" (library), c/a/t (fingerspell x3), "123" (text)
    expect(ss.body.data.items.map((i: { word: string; kind: string }) => [i.word, i.kind])).toEqual([
      ["thank you", "sign"],
      ["cat", "spelled"],
      ["cat", "spelled"],
      ["cat", "spelled"],
      ["123", "text"],
    ]);
    expect(Object.keys(ss.body.data.tracks).length).toBeGreaterThanOrEqual(4);

    expect((await call(outsider, "get", `/api/lessons/student/lessons/${lessonId}/captions`)).status).toBe(404);
    expect((await call(outsider, "get", `/api/signs/student/lessons/${lessonId}`)).status).toBe(404);
  }, 120_000);
});

describe("document reader and OCR", () => {
  it("extracts text from .txt files and reads sentences for enrolled students only", async () => {
    const content = Buffer.from("Welcome to EduPercept. This course covers basic signs.", "utf8");
    const up = await call(teacher, "post", `/api/courses/teacher/courses/${courseId}/files`, {
      title: "Welcome guide",
      filename: "guide.txt",
      size: content.length,
      mime: "text/plain",
    });
    const matId = up.body.data.materialId;
    const matDoc = (await mongoose.connection.db!.collection("materials").findOne({ _id: new mongoose.Types.ObjectId(matId) }))!;
    await storage.putObject(matDoc.fileKey, content, "text/plain");
    const conf = await call(teacher, "post", `/api/courses/teacher/materials/${matId}/uploaded`);
    expect(conf.body.data.readAloud).toBe("queued");

    expect(await worker.runOnce()).toBe(true);

    const read = await call(student, "get", `/api/courses/student/materials/${matId}/read`);
    expect(read.status).toBe(200);
    expect(read.body.data).toMatchObject({
      title: "Welcome guide",
      status: "ready",
      sentences: ["Welcome to EduPercept.", "This course covers basic signs."],
    });
    expect((await call(outsider, "get", `/api/courses/student/materials/${matId}/read`)).status).toBe(404);
  });

  it("marks scanned PDFs without text layer as needs_ocr, then extracts text once OCR is available", async () => {
    // Minimal valid blank PDF (1 page, no text layer)
    const blankPdf = Buffer.from(
      "%PDF-1.4\n1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj\n2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj\n3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>endobj\nxref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n0000000058 00000 n \n0000000115 00000 n \ntrailer<< /Size 4 /Root 1 0 R >>\nstartxref\n190\n%%EOF",
      "utf8"
    );
    const up = await call(teacher, "post", `/api/courses/teacher/courses/${courseId}/files`, {
      title: "Scanned handout",
      filename: "scan.pdf",
      size: blankPdf.length,
      mime: "application/pdf",
    });
    const matId = up.body.data.materialId;
    const matDoc = (await mongoose.connection.db!.collection("materials").findOne({ _id: new mongoose.Types.ObjectId(matId) }))!;
    await storage.putObject(matDoc.fileKey, blankPdf, "application/pdf");
    await call(teacher, "post", `/api/courses/teacher/materials/${matId}/uploaded`);

    setOcrForTests(null);
    expect(await worker.runOnce()).toBe(true);

    const needsOcr = await call(student, "get", `/api/courses/student/materials/${matId}/read`);
    expect(needsOcr.status).toBe(200);
    expect(needsOcr.body.data.status).toBe("needs_ocr");
    expect(needsOcr.body.data.sentences).toEqual([]);

    // Now configure mocked Gemini OCR and requeue
    setOcrForTests(async () => "Scanned chapter one. Read carefully.");
    expect(await requeueScannedDocuments()).toBe(1);
    expect(await worker.runOnce()).toBe(true);

    const ready = await call(student, "get", `/api/courses/student/materials/${matId}/read`);
    expect(ready.status).toBe(200);
    expect(ready.body.data).toMatchObject({
      status: "ready",
      sentences: ["Scanned chapter one.", "Read carefully."],
    });
  });

  it("allows deleting a sign pack after switching it off", async () => {
    const off = await call(admin, "post", "/api/signs/admin/packs/use-none", {});
    expect(off.status).toBe(200);
    // Drain queued timeline rebuild job
    while (await worker.runOnce()) {
      // run all
    }
    const del = await call(admin, "delete", `/api/signs/admin/packs/${packId}`);
    expect(del.status).toBe(200);
    expect(del.body.data.deleted).toBe(true);
  });
});
