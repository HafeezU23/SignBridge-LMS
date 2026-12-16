import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import mongoose from "mongoose";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { CertificateModel } from "../../src/modules/certificates/internal/models/certificate.model.js";
import { CERTIFICATE_CODE } from "../../src/modules/certificates/index.js";
import { UserModel } from "../../src/modules/identity/internal/models/user.model.js";
import { hashPassword } from "../../src/modules/identity/internal/utils/password.js";
import { LessonModel } from "../../src/modules/lessons/internal/models/lecture.model.js";
import { SurveyResponseModel } from "../../src/modules/surveys/internal/models/survey.model.js";
import { connectDB } from "../../src/shared/db/index.js";
import { makeDevice, makePkce } from "../helpers/dpopClient.js";

/**
 * Phase 7 end-to-end tests against a throwaway Atlas database:
 * - Notifications bell list & mark read
 * - Calendar (student reminders, teacher course events + notify + cancel notify, admin announcements)
 * - Surveys (admin draft/publish/results/responses/CSV/close + teacher pending/submit/duplicate-409)
 * - Help Center / Support (student contact, email confirmation, admin list/reply/close/reopen, bell notice)
 * - Student report & certificates (7d study stats, completion auto-issue, public /api/certificates/verify/:code & /verify HTML)
 */
const sent: { to: string; type: string; vars: Record<string, string | number> }[] = [];
const mailer = {
  sendTemplate: async (e: (typeof sent)[number]) => void sent.push(e),
  trySendTemplate: async (e: (typeof sent)[number]) => (sent.push(e), true),
};
const lastCode = (to: string) => String([...sent].reverse().find((e) => e.to === to && e.type === "otp")!.vars.code);

let server: Server;
let base: string;
const dbName = `hunarhub_p7_${Date.now()}`;
const PASS = "Test-Pass-12345";
const people = {
  teacher: { name: "Bilal Teacher", email: "teacher.p7@test.edupercept", role: "teacher" },
  student: { name: "Ayesha Student", email: "student.p7@test.edupercept", role: "student" },
  outsider: { name: "Zara Student", email: "outsider.p7@test.edupercept", role: "student" },
  admin: { name: "Sara Super", email: "super.p7@test.edupercept", role: "admin", adminRole: "super" },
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

beforeAll(async () => {
  await connectDB(dbName);
  await Promise.all([UserModel.syncIndexes(), SurveyResponseModel.syncIndexes(), CertificateModel.syncIndexes()]);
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
  const course = await call(teacher, "post", "/api/courses/teacher/courses", { title: "Inclusive Web Design" });
  expect(course.status).toBe(200);
  courseId = course.body.data.id;
  const enrolled = await call(teacher, "post", `/api/courses/teacher/courses/${courseId}/students`, { email: people.student.email });
  expect(enrolled.status).toBe(200);
}, 60_000);

afterAll(async () => {
  server?.close();
  await mongoose.connection.db?.dropDatabase();
  await mongoose.disconnect();
});

describe("calendar and notifications", () => {
  const tomorrow = new Date(Date.now() + 86_400_000);
  const later = new Date(tomorrow.getTime() + 3_600_000);
  const from = new Date(Date.now() - 86_400_000).toISOString();
  const to = new Date(Date.now() + 14 * 86_400_000).toISOString();

  it("enforces calendar audience roles and delivers bell notices for course & admin events", async () => {
    expect((await call(admin, "get", "/api/notifications/me")).status).toBe(403);

    // Students cannot publish course events or announcements
    const badStudentCourse = await call(student, "post", "/api/calendar/student", {
      title: "Not allowed",
      type: "quiz",
      allDay: false,
      startsAt: tomorrow.toISOString(),
      audience: "course",
      courseId,
    });
    expect(badStudentCourse.status).toBe(400);

    // Student personal reminder
    const selfEvent = await call(student, "post", "/api/calendar/student", {
      title: "Revise lesson 1",
      type: "reminder",
      allDay: true,
      startsAt: tomorrow.toISOString(),
      audience: "self",
    });
    expect(selfEvent.status).toBe(200);
    expect(selfEvent.body.data).toMatchObject({ title: "Revise lesson 1", audience: "self", canEdit: true });

    // Teacher creates a future course event with notify=true -> enrolled student gets a bell notification
    const courseEvent = await call(teacher, "post", "/api/calendar/teacher", {
      title: "Live accessibility Q&A",
      description: "Bring questions",
      type: "class",
      allDay: false,
      startsAt: tomorrow.toISOString(),
      endsAt: later.toISOString(),
      audience: "course",
      courseId,
      notify: true,
    });
    expect(courseEvent.status).toBe(200);
    const courseEventId = courseEvent.body.data.id;

    // Admin creates an announcement for everyone
    const announce = await call(admin, "post", "/api/calendar/admin", {
      title: "Platform maintenance",
      type: "announcement",
      allDay: true,
      startsAt: tomorrow.toISOString(),
      audience: "everyone",
      notify: true,
    });
    expect(announce.status).toBe(200);

    // Enrolled student sees personal + course + admin announcement; outsider only sees admin announcement
    const sList = await call(student, "get", `/api/calendar/student?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
    expect(sList.status).toBe(200);
    expect(sList.body.data.events.map((e: { title: string }) => e.title)).toEqual(
      expect.arrayContaining(["Revise lesson 1", "Live accessibility Q&A", "Platform maintenance"])
    );
    const oList = await call(outsider, "get", `/api/calendar/student?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
    expect(oList.body.data.events.map((e: { title: string }) => e.title)).toEqual(["Platform maintenance"]);

    // Student reads notifications and marks one / all read
    const notes1 = await call(student, "get", "/api/notifications/me");
    expect(notes1.status).toBe(200);
    expect(notes1.body.data.unread).toBeGreaterThanOrEqual(2);
    expect(notes1.body.data.items.some((n: { title: string }) => n.title.includes("Live accessibility Q&A"))).toBe(true);

    const readAll = await call(student, "post", "/api/notifications/me/read", {});
    expect(readAll.status).toBe(200);
    expect(readAll.body.data.marked).toBeGreaterThanOrEqual(2);
    expect((await call(student, "get", "/api/notifications/me")).body.data.unread).toBe(0);

    // Teacher deletes future course event -> student receives "Cancelled:" notice
    const del = await call(teacher, "delete", `/api/calendar/teacher/${courseEventId}`);
    expect(del.status).toBe(200);
    const notes2 = await call(student, "get", "/api/notifications/me");
    expect(notes2.body.data.items[0].title).toContain("Cancelled: Live accessibility Q&A");
  });
});

describe("surveys (admin builder & teacher gate)", () => {
  it("runs draft -> publish -> submit -> duplicate guard -> results -> CSV -> close", async () => {
    expect((await call(teacher, "get", "/api/surveys/admin")).status).toBe(403);
    expect((await call(student, "get", "/api/surveys/teacher/pending")).status).toBe(403);

    const draft = await call(admin, "post", "/api/surveys/admin", {
      title: "Teacher Onboarding Feedback",
      description: "Tell us how uploading felt",
      audience: "teacher",
      required: true,
      questions: [
        { id: "qrate1", type: "number", label: "Ease of use (1-5)", required: true, min: 1, max: 5 },
        { id: "qpace1", type: "single_choice", label: "Upload speed", required: true, options: ["Fast", "Okay", "Slow"] },
        { id: "qnote1", type: "short_text", label: "Any tip?", required: false },
      ],
    });
    expect(draft.status).toBe(200);
    const surveyId = draft.body.data.id;
    expect(draft.body.data.status).toBe("draft");

    // Draft is hidden from teacher pending list until published
    expect((await call(teacher, "get", "/api/surveys/teacher/pending")).body.data).toEqual([]);

    const pub = await call(admin, "post", `/api/surveys/admin/${surveyId}/publish`);
    expect(pub.status).toBe(200);
    expect(pub.body.data.status).toBe("published");

    const pending = await call(teacher, "get", "/api/surveys/teacher/pending");
    expect(pending.status).toBe(200);
    expect(pending.body.data.map((s: { id: string }) => s.id)).toContain(surveyId);

    // Invalid answer fails validation
    const badSubmit = await call(teacher, "post", `/api/surveys/teacher/${surveyId}/submit`, {
      answers: [
        { questionId: "qrate1", value: 10 },
        { questionId: "qpace1", value: "Fast" },
      ],
    });
    expect(badSubmit.status).toBe(400);

    // Valid answer succeeds and blocks duplicate submit
    const goodSubmit = await call(teacher, "post", `/api/surveys/teacher/${surveyId}/submit`, {
      answers: [
        { questionId: "qrate1", value: 5 },
        { questionId: "qpace1", value: "Fast" },
        { questionId: "qnote1", value: "Worked smoothly" },
      ],
    });
    expect(goodSubmit.status).toBe(200);
    expect(goodSubmit.body.data).toEqual({ submitted: true });

    const dupSubmit = await call(teacher, "post", `/api/surveys/teacher/${surveyId}/submit`, {
      answers: [
        { questionId: "qrate1", value: 5 },
        { questionId: "qpace1", value: "Fast" },
      ],
    });
    expect(dupSubmit.status).toBe(409);

    expect((await call(teacher, "get", "/api/surveys/teacher/pending")).body.data).toEqual([]);

    const results = await call(admin, "get", `/api/surveys/admin/${surveyId}/results`);
    expect(results.status).toBe(200);
    expect(results.body.data.survey.responses).toBe(1);

    const responses = await call(admin, "get", `/api/surveys/admin/${surveyId}/responses`);
    expect(responses.status).toBe(200);
    expect(responses.body.data.items).toHaveLength(1);
    expect(responses.body.data.items[0].person.email).toBe(people.teacher.email);

    const csv = await call(admin, "get", `/api/surveys/admin/${surveyId}/export`);
    expect(csv.status).toBe(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.text).toContain("Ease of use (1-5)");
    expect(csv.text).toContain("Worked smoothly");

    const closed = await call(admin, "post", `/api/surveys/admin/${surveyId}/close`);
    expect(closed.status).toBe(200);
    expect(closed.body.data.status).toBe("closed");
  });
});

describe("help center support requests", () => {
  it("submits request, emails confirmation, lets admin reply/close/reopen, and notifies student", async () => {
    const contact = await call(student, "post", "/api/support/contact", {
      topic: "captions_signs",
      subject: "Need larger captions",
      message: "Hello team, please explain how I can make the video captions slightly larger on Windows.",
    });
    expect(contact.status).toBe(200);
    expect(contact.body.data.reference).toMatch(/^EP-H-[A-Z2-9]{6}$/);
    expect(contact.body.data.confirmationSent).toBe(true);
    const ref = contact.body.data.reference;

    expect(sent.some((m) => m.to === people.student.email && m.type === "support_received" && m.vars.reference === ref)).toBe(true);

    const my1 = await call(student, "get", "/api/support/my");
    expect(my1.status).toBe(200);
    expect(my1.body.data[0]).toMatchObject({ reference: ref, status: "open" });

    const list = await call(admin, "get", "/api/support/admin?status=open");
    expect(list.status).toBe(200);
    const item = list.body.data.items.find((r: { reference: string }) => r.reference === ref);
    expect(item).toBeDefined();

    const reply = await call(admin, "post", `/api/support/admin/${item.id}/reply`, {
      message: "Open Settings and switch Caption Size to Large.",
      close: true,
    });
    expect(reply.status).toBe(200);
    expect(reply.body.data.item.status).toBe("closed");
    expect(reply.body.data.item.replies).toHaveLength(1);
    expect(sent.some((m) => m.to === people.student.email && m.type === "support_reply" && m.vars.reference === ref)).toBe(true);

    const studentNotes = await call(student, "get", "/api/notifications/me");
    expect(studentNotes.body.data.items.some((n: { kind: string; title: string }) => n.kind === "info" && n.title.includes(ref))).toBe(true);

    const reopen = await call(admin, "patch", `/api/support/admin/${item.id}/status`, { status: "open" });
    expect(reopen.status).toBe(200);
    expect(reopen.body.data.status).toBe("open");
  });
});

describe("student report and certificates with public verify", () => {
  it("tracks study stats, auto-issues completion certificate, and verifies publicly", async () => {
    const teacherDoc = await UserModel.findOne({ email: people.teacher.email }).select("_id").lean();
    const lesson = await LessonModel.create({
      courseId: new mongoose.Types.ObjectId(courseId),
      teacherId: teacherDoc!._id,
      title: "Screen Reader Basics",
      order: 1,
      published: true,
      status: "ready",
      progress: 100,
      durationSec: 180,
    });

    const saveProg = await call(student, "post", `/api/lessons/student/lessons/${lesson._id}/progress`, {
      positionSec: 180,
      watchedSec: 180,
      completed: true,
    });
    expect(saveProg.status).toBe(200);

    const report = await call(student, "get", "/api/courses/student/report");
    expect(report.status).toBe(200);
    expect(report.body.data.totalMinutes7d).toBeGreaterThanOrEqual(3);
    expect(report.body.data.totalLessonsDone).toBe(1);
    expect(report.body.data.totalLessons).toBe(1);
    expect(report.body.data.courses[0]).toMatchObject({ title: "Inclusive Web Design", percent: 100, lessonsDone: 1, lessons: 1 });

    const certs = await call(student, "get", "/api/certificates/student");
    expect(certs.status).toBe(200);
    expect(certs.body.data.earned).toHaveLength(1);
    expect(certs.body.data.inProgress).toEqual([]);
    const cert = certs.body.data.earned[0];
    expect(CERTIFICATE_CODE.test(cert.code)).toBe(true);
    expect(cert).toMatchObject({ learner: people.student.name, course: "Inclusive Web Design", teacher: people.teacher.name, lessons: 1 });

    // Public verification API & HTML routes work without auth
    const apiVerify = await request(server).get(`/api/certificates/verify/${cert.code}`);
    expect(apiVerify.status).toBe(200);
    expect(apiVerify.body.data).toMatchObject({ code: cert.code, valid: true, learner: people.student.name, course: "Inclusive Web Design" });

    const htmlVerify = await request(server).get(`/verify/${cert.code}`);
    expect(htmlVerify.status).toBe(200);
    expect(htmlVerify.headers["content-type"]).toContain("text/html");
    expect(htmlVerify.text).toContain(people.student.name);
    expect(htmlVerify.text).toContain("Inclusive Web Design");

    const missingApi = await request(server).get("/api/certificates/verify/EP-ZZZZ-ZZZZ");
    expect(missingApi.status).toBe(404);
    const missingHtml = await request(server).get("/verify/EP-ZZZZ-ZZZZ");
    expect(missingHtml.status).toBe(404);
  });
});
