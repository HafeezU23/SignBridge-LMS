import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import mongoose from "mongoose";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { connectDB } from "../../src/shared/db/index.js";
import { UserModel } from "../../src/modules/identity/internal/models/user.model.js";
import { hashPassword } from "../../src/modules/identity/internal/utils/password.js";
import { makeDevice } from "../helpers/dpopClient.js";

/**
 * Admin portal API against a throwaway Atlas database (hunarhub_test_<time>, dropped after):
 * students/teachers (default password, warn/suspend/restore, sign-in details), admins (super only),
 * activity logs + CSV, overview, email accounts and templates.
 */
const sent: { to: string; type: string; vars: Record<string, string | number> }[] = [];
const mailer = {
  sendTemplate: async (e: (typeof sent)[number]) => void sent.push(e),
  trySendTemplate: async (e: (typeof sent)[number]) => (sent.push(e), true),
};

let server: Server;
let base: string;
const dbName = `hunarhub_test_${Date.now()}`;
const SUPER = { email: "super.admin@test.edupercept", password: "Super-Pass-789!" };

type Device = Awaited<ReturnType<typeof makeDevice>>;
type Who = { device: Device; token: string };

const call = async (who: Who, method: "get" | "post" | "patch" | "delete", path: string, body?: unknown) => {
  const req = request(server)
    [method](path)
    .set("DPoP", await who.device.proof(method.toUpperCase(), `${base}${path.split("?")[0]}`, who.token))
    .set("Authorization", `DPoP ${who.token}`);
  return body === undefined ? req : req.send(body as object);
};

const adminSignIn = async (email: string, password: string): Promise<Who> => {
  const device = await makeDevice();
  const path = "/api/identity/admin/auth/sign-in";
  const res = await request(server).post(path).set("DPoP", await device.proof("POST", `${base}${path}`)).send({ email, password });
  expect(res.status).toBe(200);
  return { device, token: res.body.data.accessToken };
};

let boss: Who;

beforeAll(async () => {
  await connectDB(dbName);
  await UserModel.syncIndexes();
  await UserModel.create({ name: "Sara Super", email: SUPER.email, passwordHash: await hashPassword(SUPER.password), role: "admin", adminRole: "super" });
  server = createApp({ mailer }).listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  boss = await adminSignIn(SUPER.email, SUPER.password);
});

afterAll(async () => {
  server?.close();
  await mongoose.connection.db?.dropDatabase();
  await mongoose.disconnect();
});

describe("students and teachers", () => {
  let studentId = "";

  it("creates ready accounts that must choose their own password at first sign-in", async () => {
    const res = await call(boss, "post", "/api/identity/admin/users", {
      role: "student",
      name: "Ayesha Khan",
      email: "Ayesha.Khan@test.edupercept",
      password: "Default-Pass-123",
      disability: ["deaf", "none"],
    });
    expect(res.status).toBe(201);
    studentId = res.body.data.id;
    const saved = await UserModel.findById(studentId).lean();
    expect(saved?.email).toBe("ayesha.khan@test.edupercept");
    expect(saved?.mustChangePassword).toBe(true);
    expect(saved?.disability).toEqual(["deaf"]);

    const teacherNoSchool = await call(boss, "post", "/api/identity/admin/users", { role: "teacher", name: "Bilal Ahmed", email: "bilal@test.edupercept", password: "Default-Pass-123" });
    expect(teacherNoSchool.status).toBe(400);
    const teacher = await call(boss, "post", "/api/identity/admin/users", {
      role: "teacher",
      name: "Bilal Ahmed",
      email: "bilal@test.edupercept",
      password: "Default-Pass-123",
      institution: "Superior College",
    });
    expect(teacher.status).toBe(201);

    const dup = await call(boss, "post", "/api/identity/admin/users", { role: "student", name: "Copy", email: "ayesha.khan@test.edupercept", password: "Default-Pass-123" });
    expect(dup.status).toBe(409);
    const extra = await call(boss, "post", "/api/identity/admin/users", { role: "student", name: "Extra", email: "x@test.edupercept", password: "Default-Pass-123", role2: 1 });
    expect(extra.status).toBe(400);
  });

  it("lists by role with word search, and shows the detail", async () => {
    const list = await call(boss, "get", "/api/identity/admin/users?role=student&q=ayesha%20khan");
    expect(list.status).toBe(200);
    expect(list.body.data.total).toBe(1);
    expect(list.body.data.items[0].firstSignInPending).toBe(true);
    const teachers = await call(boss, "get", "/api/identity/admin/users?role=teacher");
    expect(teachers.body.data.items.map((i: { email: string }) => i.email)).toEqual(["bilal@test.edupercept"]);
    const none = await call(boss, "get", "/api/identity/admin/users?role=student&q=nobody");
    expect(none.body.data.total).toBe(0);

    const detail = await call(boss, "get", `/api/identity/admin/users/${studentId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.role).toBe("student");
    expect(JSON.stringify(detail.body.data)).not.toMatch(/passwordHash/);
  });

  it("warns, suspends and restores with an email each time", async () => {
    for (const action of ["warn", "suspend", "restore"] as const) {
      const res = await call(boss, "post", `/api/identity/admin/users/${studentId}/moderate`, { action, reason: `Reason for ${action}` });
      expect(res.status).toBe(200);
    }
    const types = sent.filter((e) => e.to === "ayesha.khan@test.edupercept").map((e) => e.type);
    expect(types).toEqual(expect.arrayContaining(["account_warned", "account_suspended", "account_restored"]));
    const saved = await UserModel.findById(studentId).lean();
    expect(saved?.status).toBe("active");
    expect(saved?.warnings?.length).toBe(1);
  });

  it("changes sign-in details: new default password, email confirmed again", async () => {
    const res = await call(boss, "post", `/api/identity/admin/users/${studentId}/credentials`, {
      email: "ayesha.new@test.edupercept",
      password: "Another-Default-456",
      reason: "Asked the Help Center",
    });
    expect(res.status).toBe(200);
    const saved = await UserModel.findById(studentId).lean();
    expect(saved?.email).toBe("ayesha.new@test.edupercept");
    expect(saved?.mustChangePassword).toBe(true);
    expect(saved?.emailVerifiedAt ?? null).toBeNull();
    expect(sent.some((e) => e.type === "credentials_changed")).toBe(true);
  });
});

describe("admins and sections", () => {
  let helper: Who;
  let helperId = "";

  it("only the super admin adds admins; a section-limited admin is refused elsewhere", async () => {
    const res = await call(boss, "post", "/api/identity/admin/admins", {
      name: "Hina Helper",
      email: "hina@test.edupercept",
      password: "Helper-Pass-123",
      permissions: ["user_management"],
    });
    expect(res.status).toBe(201);
    helperId = res.body.data.id;
    expect(sent.some((e) => e.type === "admin_added" && e.to === "hina@test.edupercept")).toBe(true);

    helper = await adminSignIn("hina@test.edupercept", "Helper-Pass-123");
    expect((await call(helper, "get", "/api/identity/admin/users?role=student")).status).toBe(200);
    const admins = await call(helper, "get", "/api/identity/admin/admins");
    expect(admins.status).toBe(403);
    expect(admins.body.details.code).toBe("SUPER_ADMIN_ONLY");
    const logs = await call(helper, "get", "/api/activity/admin");
    expect(logs.body.details.code).toBe("MISSING_PERMISSION");
    expect((await call(helper, "get", "/api/email/admin/accounts")).status).toBe(403);
  });

  it("suspending an admin ends their sessions", async () => {
    const res = await call(boss, "post", `/api/identity/admin/admins/${helperId}`, { action: "suspend", reason: "Left the team" });
    expect(res.status).toBe(200);
    const after = await call(helper, "get", "/api/identity/admin/users?role=student");
    expect(after.status).toBe(401);
    const list = await call(boss, "get", "/api/identity/admin/admins");
    expect(list.body.data.items.length).toBe(2);
  });
});

describe("activity and overview", () => {
  it("lists logs with names and sentences, filters by who, exports CSV", async () => {
    // log writes are fire-and-forget
    await new Promise((r) => setTimeout(r, 500));
    const all = await call(boss, "get", "/api/activity/admin?range=today");
    expect(all.status).toBe(200);
    expect(all.body.data.total).toBeGreaterThan(0);
    const admins = await call(boss, "get", "/api/activity/admin?who=admin&q=sara");
    expect(admins.body.data.items.every((i: { actor: { name: string } | null }) => i.actor?.name === "Sara Super")).toBe(true);
    const students = await call(boss, "get", "/api/activity/admin?who=student");
    expect(students.status).toBe(200);

    const csv = await call(boss, "get", "/api/activity/admin/export?range=today");
    expect(csv.status).toBe(200);
    expect(csv.headers["content-type"]).toMatch(/text\/csv/);
    expect(csv.text.split("\n").length).toBeGreaterThan(1);
  });

  it("overview counts accounts and needs", async () => {
    const res = await call(boss, "get", "/api/reports/admin/overview");
    expect(res.status).toBe(200);
    expect(res.body.data.accounts.students).toBe(1);
    expect(res.body.data.accounts.teachers).toBe(1);
    expect(res.body.data.signIns.length).toBe(14);
  });
});

describe("emails", () => {
  let mainId = "";
  let secondId = "";
  let customId = "";
  const account = { provider: "custom", host: "127.0.0.1", port: 1, security: "TLS", fromEmail: "noreply@test.edupercept", fromName: "EduPercept", password: "smtp-secret" };

  it("adds accounts: the first is main, passwords never come back, an address is added once", async () => {
    const first = await call(boss, "post", "/api/email/admin/accounts", account);
    expect(first.status).toBe(200);
    expect(first.body.data.isDefault).toBe(true);
    expect(JSON.stringify(first.body.data)).not.toMatch(/smtp-secret|passEncrypted/);
    mainId = first.body.data.id;

    expect((await call(boss, "post", "/api/email/admin/accounts", account)).status).toBe(409);
    const second = await call(boss, "post", "/api/email/admin/accounts", { ...account, fromEmail: "help@test.edupercept", isDefault: true });
    secondId = second.body.data.id;
    expect(second.body.data.isDefault).toBe(true);

    const list = await call(boss, "get", "/api/email/admin/accounts");
    expect(list.body.data.total).toBe(2);
    expect(list.body.data.accounts.filter((a: { isDefault: boolean }) => a.isDefault).length).toBe(1);
    expect(JSON.stringify(list.body.data)).not.toMatch(/passEncrypted/);
  });

  it("a failing test send reports the mail server's error and records it", async () => {
    const res = await call(boss, "post", `/api/email/admin/accounts/${mainId}/test`, { to: "someone@test.edupercept" });
    expect(res.status).toBe(200);
    expect(res.body.data.sent).toBe(false);
    const detail = await call(boss, "get", `/api/email/admin/accounts/${mainId}`);
    expect(detail.body.data.lastError).toBeTruthy();
  });

  it("templates: built-ins exist, unknown values and scripts are refused or cleaned", async () => {
    const list = await call(boss, "get", "/api/email/admin/templates");
    expect(list.status).toBe(200);
    const otp = list.body.data.types.find((t: { key: string }) => t.key === "otp");
    expect(otp.templates[0].builtIn).toBe(true);
    expect(otp.templates[0].inUse).toBe(true);

    const bad = await call(boss, "post", "/api/email/admin/templates", { type: "otp", name: "Mine", subject: "Code {{secret}}", bodyHtml: "<p>{{code}}</p>" });
    expect(bad.status).toBe(400);
    expect(bad.body.message).toMatch(/\{\{secret\}\}/);

    const ok = await call(boss, "post", "/api/email/admin/templates", {
      type: "otp",
      name: "Short code email",
      subject: "Your code {{code}}",
      bodyHtml: '<p onclick="x()">Code: <strong>{{code}}</strong></p><script>alert(1)</script><a href="javascript:alert(1)">bad</a>',
      senderIds: [secondId],
    });
    expect(ok.status).toBe(200);
    customId = ok.body.data.id;
    expect(ok.body.data.bodyHtml).not.toMatch(/script|onclick|javascript/);
    expect(ok.body.data.senders.map((s: { id: string }) => s.id)).toEqual([secondId]);

    const preview = await call(boss, "post", `/api/email/admin/templates/${customId}/preview`, {});
    expect(preview.body.data.subject).toBe("Your code 482913");
    expect(preview.body.data.html).toMatch(/EduPercept/);
  });

  it("use, delete (falls back to built-in), restore; built-ins cannot be deleted", async () => {
    expect((await call(boss, "post", `/api/email/admin/templates/${customId}/use`)).body.data.inUse).toBe(true);
    const list = await call(boss, "get", "/api/email/admin/templates");
    const builtIn = list.body.data.types.find((t: { key: string }) => t.key === "otp").templates.find((t: { builtIn: boolean }) => t.builtIn);
    expect(builtIn.inUse).toBe(false);

    expect((await call(boss, "delete", `/api/email/admin/templates/${builtIn.id}`)).status).toBe(403);
    const edited = await call(boss, "patch", `/api/email/admin/templates/${builtIn.id}`, { subject: "Changed {{code}}" });
    expect(edited.body.data.changed).toBe(true);
    const restored = await call(boss, "post", `/api/email/admin/templates/${builtIn.id}/restore`);
    expect(restored.body.data.changed).toBe(false);

    expect((await call(boss, "delete", `/api/email/admin/templates/${customId}`)).status).toBe(200);
    expect((await call(boss, "get", `/api/email/admin/templates/${builtIn.id}`)).body.data.inUse).toBe(true);
  });

  it("deleting the main account makes another main and removes it from templates", async () => {
    expect((await call(boss, "delete", `/api/email/admin/accounts/${secondId}`)).status).toBe(200);
    const left = await call(boss, "get", `/api/email/admin/accounts/${mainId}`);
    expect(left.body.data.isDefault).toBe(true);
  });
});
