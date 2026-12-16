import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import mongoose from "mongoose";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { connectDB } from "../../src/shared/db/index.js";
import { makeMemoryStorage, useStorage } from "../../src/shared/storage/index.js";
import { UserModel } from "../../src/modules/identity/internal/models/user.model.js";
import { hashPassword } from "../../src/modules/identity/internal/utils/password.js";
import { makeDevice, makePkce } from "../helpers/dpopClient.js";

/**
 * Courses, enrolment and course files against a throwaway Atlas database (dropped after) and the
 * in-memory storage double: teacher CRUD + code + students, files (presigned PUT, size check,
 * cancel, replace), links, notes, students see only courses a teacher enrolled them in, other people's
 * courses refused, admin list + detail, account delete cascading a teacher's courses.
 */
const sent: { to: string; type: string; vars: Record<string, string | number> }[] = [];
const mailer = {
  sendTemplate: async (e: (typeof sent)[number]) => void sent.push(e),
  trySendTemplate: async (e: (typeof sent)[number]) => (sent.push(e), true),
};
const lastCode = (to: string) => String([...sent].reverse().find((e) => e.to === to && e.type === "otp")!.vars.code);
const storage = makeMemoryStorage();

let server: Server;
let base: string;
const dbName = `hunarhub_test_${Date.now()}`;
const PASS = "Test-Pass-12345";
const people = {
  teacher: { name: "Bilal Teacher", email: "teacher.courses@test.edupercept", role: "teacher" },
  other: { name: "Omar Teacher", email: "other.courses@test.edupercept", role: "teacher" },
  student: { name: "Ayesha Student", email: "student.courses@test.edupercept", role: "student" },
  outsider: { name: "Zara Student", email: "zara.courses@test.edupercept", role: "student" },
  admin: { name: "Sara Super", email: "super.courses@test.edupercept", role: "admin", adminRole: "super" },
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
  const post = async (path: string, body: unknown) => request(server).post(path).set("DPoP", await device.proof("POST", `${base}${path}`)).send(body as object);
  const pkce = makePkce();
  let res = await post("/api/identity/auth/sign-in", { email, password: PASS, codeChallenge: pkce.challenge, codeChallengeMethod: "S256", deviceName: "Test PC" });
  if (res.body.data.next === "device_code") res = await post("/api/identity/auth/sign-in/verify-code", { ticket: res.body.data.ticket, code: lastCode(email) });
  expect(res.body.data.next).toBe("code");
  const tokens = await post("/api/identity/auth/token", { code: res.body.data.code, codeVerifier: pkce.verifier });
  expect(tokens.status).toBe(200);
  return { device, token: tokens.body.data.accessToken };
};

const adminSignIn = async (email: string): Promise<Who> => {
  const device = await makeDevice();
  const path = "/api/identity/admin/auth/sign-in";
  const res = await request(server).post(path).set("DPoP", await device.proof("POST", `${base}${path}`)).send({ email, password: PASS });
  expect(res.status).toBe(200);
  return { device, token: res.body.data.accessToken };
};

let teacher: Who, other: Who, student: Who, outsider: Who, admin: Who;
let courseId = "";

beforeAll(async () => {
  useStorage(storage);
  await connectDB(dbName);
  await UserModel.syncIndexes();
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
}, 60_000);

afterAll(async () => {
  server?.close();
  await mongoose.connection.db?.dropDatabase();
  await mongoose.disconnect();
});

describe("teacher courses", () => {
  it("creates a course with a code, refuses bad input, and only the owner can change it", async () => {
    const bad = await call(teacher, "post", "/api/courses/teacher/courses", { title: "AB", level: "Wizard" });
    expect(bad.status).toBe(400);
    expect(bad.body.details.issues.map((i: { field: string }) => i.field).sort()).toEqual(["level", "title"]);

    const res = await call(teacher, "post", "/api/courses/teacher/courses", { title: "Computer basics", description: "Mouse, keyboard and files.\nMore.", suitableFor: ["Complete beginners"] });
    expect(res.status).toBe(200);
    courseId = res.body.data.id;
    expect(res.body.data.inviteCode).toBeUndefined();
    expect(res.body.data).toMatchObject({ category: "code", level: "Beginner", lessons: [], materials: [], studentCount: 0 });

    expect((await call(other, "get", `/api/courses/teacher/courses/${courseId}`)).status).toBe(404);
    expect((await call(other, "patch", `/api/courses/teacher/courses/${courseId}`, { title: "Mine now" })).status).toBe(404);
    expect((await call(student, "get", "/api/courses/teacher/courses")).status).toBe(403);

    const edit = await call(teacher, "patch", `/api/courses/teacher/courses/${courseId}`, { level: "Intermediate", unknown: 1 });
    expect(edit.status).toBe(400);
    const ok = await call(teacher, "patch", `/api/courses/teacher/courses/${courseId}`, { level: "Intermediate" });
    expect(ok.body.data.level).toBe("Intermediate");

    const list = await call(teacher, "get", "/api/courses/teacher/courses");
    expect(list.body.data).toHaveLength(1);
    expect((await call(other, "get", "/api/courses/teacher/courses")).body.data).toHaveLength(0);
  });

  it("a student sees a course only after the teacher adds them; students cannot join, save or leave themselves", async () => {
    expect((await call(student, "get", "/api/courses/student/learning")).body.data).toEqual([]);
    expect((await call(student, "get", `/api/courses/student/courses/${courseId}`)).status).toBe(404);
    for (const p of ["/api/courses/student/join", `/api/courses/student/courses/${courseId}/join`, `/api/courses/student/courses/${courseId}/save`, `/api/courses/student/courses/${courseId}/leave`]) {
      expect((await call(student, "post", p, { code: "ABCDEF" })).status).toBe(404);
    }
    expect((await call(teacher, "post", `/api/courses/teacher/courses/${courseId}/invite-code`)).status).toBe(404);

    expect((await call(teacher, "post", `/api/courses/teacher/courses/${courseId}/students`, { email: "nobody@test.edupercept" })).body.details.code).toBe("STUDENT_NOT_FOUND");
    expect((await call(teacher, "post", `/api/courses/teacher/courses/${courseId}/students`, { email: people.other.email })).body.details.code).toBe("STUDENT_NOT_FOUND");
    expect((await call(teacher, "post", `/api/courses/teacher/courses/${courseId}/students`, { email: people.student.email })).status).toBe(200);
    expect((await call(teacher, "post", `/api/courses/teacher/courses/${courseId}/students`, { email: people.student.email })).body.details.code).toBe("ALREADY_ENROLLED");

    const learning = (await call(student, "get", "/api/courses/student/learning")).body.data;
    expect(learning[0]).toMatchObject({ id: courseId, teacher: "Bilal Teacher", lessons: 0, lessonsDone: 0, summary: "Mouse, keyboard and files." });
  });

  it("the teacher adds and removes students by email", async () => {
    const add = await call(teacher, "post", `/api/courses/teacher/courses/${courseId}/students`, { email: people.outsider.email.toUpperCase() });
    expect(add.status).toBe(200);
    expect(add.body.message).toContain("Zara Student");

    const students = await call(teacher, "get", `/api/courses/teacher/courses/${courseId}/students`);
    expect(students.body.data.map((s: { name: string }) => s.name).sort()).toEqual(["Ayesha Student", "Zara Student"]);
    const outsiderId = students.body.data.find((s: { name: string }) => s.name === "Zara Student").id;
    expect((await call(teacher, "delete", `/api/courses/teacher/courses/${courseId}/students/${outsiderId}`)).status).toBe(200);
    expect((await call(outsider, "get", `/api/courses/student/courses/${courseId}`)).status).toBe(404);
    expect((await call(teacher, "get", "/api/courses/teacher/students")).body.data).toHaveLength(1);
    expect((await call(teacher, "get", "/api/courses/teacher/dashboard")).body.data).toMatchObject({ courses: 1, students: 1 });
  });
});

describe("course files", () => {
  let fileId = "";

  it("file upload: presigned PUT, refused until the bytes arrive, then students can open it", async () => {
    const tooBig = await call(teacher, "post", `/api/courses/teacher/courses/${courseId}/files`, { title: "Huge video", filename: "big.mp4", size: 999 * 1024 * 1024, mime: "video/mp4", lectureId: null });
    expect(tooBig.body.details.code).toBe("FILE_TOO_LARGE");
    expect((await call(teacher, "post", `/api/courses/teacher/courses/${courseId}/files`, { title: "Program", filename: "a.exe", size: 10, mime: "application/x-msdownload" })).status).toBe(400);

    const start = await call(teacher, "post", `/api/courses/teacher/courses/${courseId}/files`, { title: "Keyboard guide", filename: "Keyboard guide.pdf", size: 1234, mime: "application/pdf" });
    expect(start.status).toBe(200);
    fileId = start.body.data.materialId;
    expect(start.body.data.upload).toMatchObject({ method: "PUT", headers: { "Content-Type": "application/pdf" } });

    expect((await call(teacher, "post", `/api/courses/teacher/materials/${fileId}/uploaded`)).body.details.code).toBe("UPLOAD_MISSING");
    storage.putForTests(`materials/${fileId}/file.pdf`, 1000);
    expect((await call(teacher, "post", `/api/courses/teacher/materials/${fileId}/uploaded`)).body.details.code).toBe("UPLOAD_MISSING");
    storage.putForTests(`materials/${fileId}/file.pdf`, 1234);
    const done = await call(teacher, "post", `/api/courses/teacher/materials/${fileId}/uploaded`);
    expect(done.body.data).toMatchObject({ kind: "pdf", title: "Keyboard guide", filename: "Keyboard guide.pdf", lectureId: null });
    expect(JSON.stringify(done.body.data)).not.toContain("materials/");

    const open = await call(student, "get", `/api/courses/student/materials/${fileId}/open`);
    expect(open.body.data.url).toContain(`materials/${fileId}/file.pdf`);
    expect((await call(outsider, "get", `/api/courses/student/materials/${fileId}/open`)).status).toBe(404);
    expect((await call(other, "get", `/api/courses/teacher/materials/${fileId}/open`)).status).toBe(404);
  });

  it("a cancelled upload leaves nothing behind", async () => {
    const start = await call(teacher, "post", `/api/courses/teacher/courses/${courseId}/files`, { title: "Half sent", filename: "x.png", size: 50, mime: "image/png" });
    const id = start.body.data.materialId;
    storage.putForTests(`materials/${id}/file.png`, 20);
    expect((await call(teacher, "post", `/api/courses/teacher/materials/${id}/cancel`)).body.data.cancelled).toBe(true);
    expect(storage.has(`materials/${id}/file.png`)).toBe(false);
    expect((await call(teacher, "get", `/api/courses/teacher/courses/${courseId}`)).body.data.materials).toHaveLength(1);
  });

  it("replace keeps the old file until the new one arrives, then deletes it", async () => {
    const start = await call(teacher, "post", `/api/courses/teacher/materials/${fileId}/replace`, { filename: "Keyboard v2.docx", size: 77, mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
    const key = new URL(start.body.data.upload.url).pathname.slice(1);
    expect((await call(teacher, "post", `/api/courses/teacher/materials/${fileId}/replaced`)).body.details.code).toBe("UPLOAD_MISSING");
    expect(storage.has(`materials/${fileId}/file.pdf`)).toBe(true);
    storage.putForTests(key, 77);
    const done = await call(teacher, "post", `/api/courses/teacher/materials/${fileId}/replaced`);
    expect(done.body.data).toMatchObject({ kind: "word", filename: "Keyboard v2.docx" });
    expect(storage.has(`materials/${fileId}/file.pdf`)).toBe(false);
  });

  it("links and notes; unknown lessons refused; edit and delete", async () => {
    expect((await call(teacher, "post", `/api/courses/teacher/courses/${courseId}/links`, { title: "Typing game", url: "javascript:alert(1)" })).status).toBe(400);
    expect((await call(teacher, "post", `/api/courses/teacher/courses/${courseId}/links`, { title: "Typing game", url: "https://example.com", lectureId: "0123456789abcdef01234567" })).body.details.code).toBe("LESSON_NOT_FOUND");
    const link = await call(teacher, "post", `/api/courses/teacher/courses/${courseId}/links`, { title: "Typing game", url: "https://example.com/typing" });
    expect(link.body.data).toMatchObject({ kind: "link", url: "https://example.com/typing" });
    const note = await call(teacher, "post", `/api/courses/teacher/courses/${courseId}/notes`, { title: "Week one", body: "Practise ten minutes a day." });
    expect(note.body.data).toMatchObject({ kind: "notes", body: "Practise ten minutes a day." });

    const edited = await call(teacher, "patch", `/api/courses/teacher/materials/${note.body.data.id}`, { body: "Practise every day." });
    expect(edited.body.data.body).toBe("Practise every day.");
    expect((await call(student, "get", `/api/courses/student/materials/${link.body.data.id}/open`)).body.data.url).toBe("https://example.com/typing");

    const page = await call(student, "get", `/api/courses/student/courses/${courseId}`);
    expect(page.body.data).toMatchObject({ teacher: "Bilal Teacher" });
    expect(page.body.data.materials).toHaveLength(3);
    expect((await call(teacher, "delete", `/api/courses/teacher/materials/${link.body.data.id}`)).status).toBe(200);
  });
});

describe("admin", () => {
  it("lists and searches every course, shows one with files and students", async () => {
    const list = await call(admin, "get", "/api/courses/admin?q=bilal");
    expect(list.body.data).toMatchObject({ total: 1, page: 1 });
    expect(list.body.data.items[0]).toMatchObject({ id: courseId, studentCount: 1, materialCount: 2, teacher: { name: "Bilal Teacher" } });
    const detail = await call(admin, "get", `/api/courses/admin/${courseId}`);
    expect(detail.body.data.students[0].name).toBe("Ayesha Student");
    expect(detail.body.data.materials).toHaveLength(2);
    expect((await call(teacher, "get", "/api/courses/admin")).status).toBe(403);
  });

  it("deleting a teacher removes their courses, files and enrolments", async () => {
    const teacherId = String((await UserModel.findOne({ email: people.teacher.email }).lean())!._id);
    const detail = await call(admin, "get", `/api/identity/admin/users/${teacherId}`);
    expect(detail.body.data.owns).toEqual({ courses: 1, enrolments: 0 });

    expect((await call(admin, "post", `/api/identity/admin/users/${teacherId}/delete`, { reason: "Left the school", confirmEmail: "wrong@x.com" })).status).toBe(400);
    const res = await call(admin, "post", `/api/identity/admin/users/${teacherId}/delete`, { reason: "Left the school", confirmEmail: people.teacher.email });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ courses: 1, emailed: true });
    expect(sent.some((e) => e.type === "account_deleted" && e.to === people.teacher.email)).toBe(true);

    const db = mongoose.connection.db!;
    expect(await db.collection("courses").countDocuments({ _id: new mongoose.Types.ObjectId(courseId) })).toBe(0);
    expect(await db.collection("materials").countDocuments({ courseId: new mongoose.Types.ObjectId(courseId) })).toBe(0);
    expect(await db.collection("enrollments").countDocuments({ courseId: new mongoose.Types.ObjectId(courseId) })).toBe(0);
    expect([...(await storage.listKeys("materials/"))].length).toBe(0);
    expect((await call(student, "get", "/api/courses/student/learning")).body.data).toEqual([]);
    // Their session is gone: the token no longer works
    expect((await call(teacher, "get", "/api/courses/teacher/courses")).status).toBe(401);
  });
});
