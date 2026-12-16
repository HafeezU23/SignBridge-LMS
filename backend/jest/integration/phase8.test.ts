import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import mongoose from "mongoose";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { setAgentRunnerForTests, setAssistantSttForTests } from "../../src/modules/assistant/index.js";
import { UserModel } from "../../src/modules/identity/internal/models/user.model.js";
import { hashPassword } from "../../src/modules/identity/internal/utils/password.js";
import { LessonModel } from "../../src/modules/lessons/internal/models/lecture.model.js";
import { TranscriptModel } from "../../src/modules/lessons/internal/models/transcript.model.js";
import { JobModel, worker } from "../../src/shared/index.js";
import { connectDB } from "../../src/shared/db/index.js";
import { makeMemoryStorage, useStorage } from "../../src/shared/storage/index.js";
import { makeDevice, makePkce } from "../helpers/dpopClient.js";

/**
 * Phase 8 end-to-end integration tests against a throwaway Atlas DB + memory storage:
 * - Assistant rules, role boundaries, and privacy-preserving activity logging
 * - LLM agent tool execution across all student & teacher tools + strict course/lesson access isolation
 * - Background indexing jobs (`assistant.index_material`, `assistant.index_captions`) + stale-chunk filtering
 * - Voice audio transcription (`/api/assistant/transcribe`) and speech synthesis endpoint (`/api/assistant/speak`)
 */
const sent: { to: string; type: string; vars: Record<string, string | number> }[] = [];
const mailer = {
  sendTemplate: async (e: (typeof sent)[number]) => void sent.push(e),
  trySendTemplate: async (e: (typeof sent)[number]) => (sent.push(e), true),
};
const lastCode = (to: string) => String([...sent].reverse().find((e) => e.to === to && e.type === "otp")!.vars.code);

let server: Server;
let base: string;
const dbName = `hunarhub_p8_${Date.now()}`;
const PASS = "Test-Pass-12345";
const people = {
  teacher: { name: "Bilal Teacher", email: "teacher.p8@test.edupercept", role: "teacher" },
  student: { name: "Ayesha Student", email: "student.p8@test.edupercept", role: "student" },
  outsider: { name: "Zara Student", email: "outsider.p8@test.edupercept", role: "student" },
  admin: { name: "Sara Super", email: "super.p8@test.edupercept", role: "admin", adminRole: "super" },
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

let teacher: Who, student: Who, outsider: Who, admin: Who;
let courseId = "";
let noteId = "";
let pubLessonId = "";
let draftLessonId = "";

beforeAll(async () => {
  useStorage(makeMemoryStorage());
  await connectDB(dbName);
  await Promise.all([UserModel.syncIndexes(), JobModel.syncIndexes()]);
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

  const course = await call(teacher, "post", "/api/courses/teacher/courses", { title: "Binary Foundations" });
  courseId = course.body.data.id;
  await call(teacher, "post", `/api/courses/teacher/courses/${courseId}/students`, { email: people.student.email });

  const note = await call(teacher, "post", `/api/courses/teacher/courses/${courseId}/notes`, {
    title: "Binary Notes",
    body: "Hexadecimal and binary numbers represent computer memory values reliably.",
    lectureId: null,
  });
  noteId = note.body.data.id;

  const teacherDoc = await UserModel.findOne({ email: people.teacher.email }).select("_id").lean();
  const pubLesson = await LessonModel.create({
    courseId: new mongoose.Types.ObjectId(courseId),
    teacherId: teacherDoc!._id,
    title: "Lesson One Bits",
    order: 1,
    published: true,
    status: "ready",
    progress: 100,
    durationSec: 240,
    videoVersions: [{ version: 1, prefix: "x/", files: ["index.m3u8"], status: "ready" }],
    currentVersion: 1,
  });
  pubLessonId = String(pubLesson._id);
  const pubTranscript = await TranscriptModel.create({
    lectureId: pubLesson._id,
    language: "en",
    source: "teacher_edited",
    version: 1,
    segments: [{ start: 12, end: 20, text: "A bit stores either zero or one inside digital circuits.", words: [] }],
  });
  await LessonModel.updateOne({ _id: pubLesson._id }, { $set: { transcriptId: pubTranscript._id } });

  const draftLesson = await LessonModel.create({
    courseId: new mongoose.Types.ObjectId(courseId),
    teacherId: teacherDoc!._id,
    title: "Draft Quantum Notes",
    order: 2,
    published: false,
    status: "needs_review",
    progress: 100,
    durationSec: 180,
  });
  draftLessonId = String(draftLesson._id);
  const draftTranscript = await TranscriptModel.create({
    lectureId: draftLesson._id,
    language: "en",
    source: "mock",
    version: 1,
    segments: [{ start: 5, end: 15, text: "Secret unpublished qubit explanation for teacher review only.", words: [] }],
  });
  await LessonModel.updateOne({ _id: draftLesson._id }, { $set: { transcriptId: draftTranscript._id } });

  // Index captions & run queued indexing jobs via the real worker
  await call(teacher, "patch", `/api/lessons/teacher/lessons/${pubLessonId}/captions`, {
    segments: [{ start: 12, end: 20, text: "A bit stores either zero or one inside digital circuits." }],
  });
  await call(teacher, "patch", `/api/lessons/teacher/lessons/${draftLessonId}/captions`, {
    segments: [{ start: 5, end: 15, text: "Secret unpublished qubit explanation for teacher review only." }],
  });
  while (await worker.runOnce()) {
    // drain pending assistant index jobs
  }

  // Record a bit of student progress and a calendar event
  await call(student, "post", `/api/lessons/student/lessons/${pubLessonId}/progress`, { positionSec: 90, watchedSec: 60, completed: false });
  await call(student, "post", "/api/calendar/student", {
    title: "Revise binary arithmetic",
    type: "reminder",
    allDay: true,
    startsAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
    audience: "self",
  });
}, 60_000);

afterEach(() => {
  setAgentRunnerForTests(null);
  setAssistantSttForTests(null);
});

afterAll(async () => {
  setAgentRunnerForTests(null);
  setAssistantSttForTests(null);
  server?.close();
  await mongoose.connection.db?.dropDatabase();
  await mongoose.disconnect();
});

describe("assistant access, rules, tools, and indexing", () => {
  it("refuses admins and executes fast rule commands for students & teachers", async () => {
    const adminAsk = await call(admin, "post", "/api/assistant/ask", {
      text: "hello",
      place: { page: "dashboard" },
      context: { courses: [], documents: [] },
    });
    expect(adminAsk.status).toBe(403);

    const media = await call(student, "post", "/api/assistant/ask", {
      text: "pause",
      place: { page: "my-courses", courseId, lectureId: pubLessonId },
      context: {
        courses: [{ id: courseId, title: "Binary Foundations", lectures: [{ id: pubLessonId, title: "Lesson One Bits", completed: false, positionSec: 90, lastSeen: 1000, available: true }] }],
        documents: [],
      },
      mode: "voice",
    });
    expect(media.status).toBe(200);
    expect(media.body.data.action).toEqual({ type: "media", command: "pause" });

    const nav = await call(teacher, "post", "/api/assistant/ask", {
      text: "go to calendar",
      place: { page: "dashboard" },
      context: { courses: [], documents: [] },
    });
    expect(nav.status).toBe(200);
    expect(nav.body.data.action).toEqual({ type: "go", page: "calendar" });
  });

  it("runs student tools, enforces enrollment & draft isolation, and opens readable documents", async () => {
    const captured: Record<string, unknown> = {};
    setAgentRunnerForTests(async (input) => {
      captured.toolNames = input.tools.map((t) => t.name);
      captured.courses = (await input.execute("get_my_courses", {})) as unknown;
      captured.resume = (await input.execute("get_resume_point", {})) as unknown;
      captured.lessons = (await input.execute("get_course_lessons", { courseId })) as unknown;
      captured.events = (await input.execute("get_upcoming_events", { days: 14 })) as unknown;
      captured.pending = (await input.execute("get_pending_work", {})) as unknown;
      captured.report = (await input.execute("get_my_report", {})) as unknown;
      captured.activity = (await input.execute("get_my_activity", { days: 7 })) as unknown;
      captured.searchPub = (await input.execute("search_course_material", { query: "digital circuits" })) as unknown;
      captured.searchDraft = (await input.execute("search_course_material", { query: "qubit" })) as unknown;
      captured.readDraftCap = (await input.execute("read_lesson_captions", { lessonId: draftLessonId })) as unknown;
      captured.readPubCap = (await input.execute("read_lesson_captions", { lessonId: pubLessonId })) as unknown;
      captured.readDoc = (await input.execute("read_document", { documentId: noteId })) as unknown;
      captured.teacherToolAttempt = (await input.execute("get_teaching_overview", {})) as unknown;
      const openDoc = await input.execute("open_document", { documentId: noteId });
      if ("final" in openDoc) {
        return { reply: openDoc.final, provider: "test-agent", tools: ["get_my_courses", "open_document"] };
      }
      return { reply: { say: "Done.", via: "ai" }, provider: "test-agent", tools: [] };
    });

    const res = await call(student, "post", "/api/assistant/ask", {
      text: "Check everything and open binary notes for me",
      place: { page: "my-courses", courseId },
      context: { courses: [{ id: courseId, title: "Binary Foundations", lectures: [] }], documents: [{ id: noteId, title: "Binary Notes", courseTitle: "Binary Foundations" }] },
      mode: "chat",
    });
    expect(res.status).toBe(200);
    expect(res.body.data.action).toEqual({ type: "open_document", documentId: noteId });

    expect(captured.toolNames).not.toContain("get_teaching_overview");
    expect((captured.courses as { data: { joinedCourses: unknown[] } }).data.joinedCourses).toHaveLength(1);
    expect((captured.resume as { data: { lessonId: string } }).data.lessonId).toBe(pubLessonId);
    expect((captured.lessons as { data: { lessons: unknown[] } }).data.lessons).toHaveLength(1);
    expect((captured.events as { data: { events: { title: string }[] } }).data.events.some((e) => e.title === "Revise binary arithmetic")).toBe(true);
    expect((captured.report as { data: { minutesThisWeek: number } }).data.minutesThisWeek).toBeGreaterThanOrEqual(1);
    expect((captured.searchPub as { data: { passages: { text: string }[] } }).data.passages[0]?.text).toContain("digital circuits");
    expect((captured.searchDraft as { data: { passages: unknown[] } }).data.passages).toEqual([]);
    expect((captured.readDraftCap as { data: { error?: string } }).data.error).toContain("not one of");
    expect((captured.readPubCap as { data: { captions: string } }).data.captions).toContain("digital circuits");
    expect((captured.readDoc as { data: { text: string } }).data.text).toContain("Hexadecimal");
    expect((captured.teacherToolAttempt as { data: { error: string } }).data.error).toContain("No tool called");

    // Outsider student cannot read enrolled student's note
    let outsiderRead: unknown;
    setAgentRunnerForTests(async (input) => {
      outsiderRead = await input.execute("read_document", { documentId: noteId });
      return { reply: { say: "Checked.", via: "ai" }, provider: "test-agent", tools: ["read_document"] };
    });
    await call(outsider, "post", "/api/assistant/ask", {
      text: "Read binary notes",
      place: { page: "dashboard" },
      context: { courses: [], documents: [] },
    });
    expect((outsiderRead as { data: { error: string } }).data.error).toContain("not one of");
  });

  it("lets teachers inspect teaching overview & drafts, and drops stale chunks on material delete", async () => {
    let teacherData: Record<string, unknown> = {};
    setAgentRunnerForTests(async (input) => {
      teacherData.overview = await input.execute("get_teaching_overview", {});
      teacherData.draftSearch = await input.execute("search_course_material", { query: "qubit" });
      teacherData.noteBeforeDelete = await input.execute("search_course_material", { query: "Hexadecimal" });
      return { reply: { say: "Here is your teaching summary.", via: "ai" }, provider: "test-agent", tools: ["get_teaching_overview"] };
    });

    const tRes = await call(teacher, "post", "/api/assistant/ask", {
      text: "How are my courses doing and search my draft notes?",
      place: { page: "dashboard" },
      context: { courses: [], documents: [] },
    });
    expect(tRes.status).toBe(200);
    expect((teacherData.overview as { data: { stats: { courses: number } } }).data.stats.courses).toBe(1);
    expect((teacherData.draftSearch as { data: { passages: { text: string }[] } }).data.passages).toHaveLength(1);
    expect((teacherData.noteBeforeDelete as { data: { passages: { text: string }[] } }).data.passages).toHaveLength(1);

    // Delete material -> stale chunks disappear cleanly
    const del = await call(teacher, "delete", `/api/courses/teacher/materials/${noteId}`);
    expect(del.status).toBe(200);
    let noteAfterDelete: unknown;
    setAgentRunnerForTests(async (input) => {
      noteAfterDelete = await input.execute("search_course_material", { query: "Hexadecimal" });
      return { reply: { say: "Nothing found.", via: "ai" }, provider: "test-agent", tools: ["search_course_material"] };
    });
    await call(teacher, "post", "/api/assistant/ask", {
      text: "Find hexadecimal",
      place: { page: "dashboard" },
      context: { courses: [], documents: [] },
    });
    expect((noteAfterDelete as { data: { passages: unknown[] } }).data.passages).toEqual([]);
  });

  it("handles voice audio transcription and optional speech synthesis", async () => {
    const empty = await request(server)
      .post("/api/assistant/transcribe")
      .set("DPoP", await student.device.proof("POST", `${base}/api/assistant/transcribe`, student.token))
      .set("Authorization", `DPoP ${student.token}`)
      .set("Content-Type", "audio/webm")
      .send(Buffer.alloc(0));
    expect(empty.status).toBe(400);

    // When GROQ_API_KEY is unset and no test STT override is set, returns mock=true cleanly (or uses override)
    setAssistantSttForTests(async (buf, mime) => {
      expect(buf.length).toBe(4);
      expect(mime).toContain("audio/webm");
      return { text: "open my courses" };
    });
    const ok = await request(server)
      .post("/api/assistant/transcribe")
      .set("DPoP", await student.device.proof("POST", `${base}/api/assistant/transcribe`, student.token))
      .set("Authorization", `DPoP ${student.token}`)
      .set("Content-Type", "audio/webm")
      .send(Buffer.from([1, 2, 3, 4]));
    expect(ok.status).toBe(200);
    expect(ok.body.data).toEqual({ text: "open my courses" });

    const speak = await call(student, "post", "/api/assistant/speak", { text: "Hello learner", rate: 1 });
    expect(speak.status).toBe(204);
  });
});
