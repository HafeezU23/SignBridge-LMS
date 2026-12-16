import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import mongoose from "mongoose";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { connectDB } from "../../src/shared/db/index.js";
import { UserModel } from "../../src/modules/identity/internal/models/user.model.js";
import { hashPassword } from "../../src/modules/identity/internal/utils/password.js";
import { makeDevice, makePkce } from "../helpers/dpopClient.js";

/**
 * End to end against a throwaway Atlas database (hunarhub_test_<time>, dropped after):
 * desktop SSO (device code, first password, one-time code, PKCE, one device at a time),
 * DPoP binding, refresh rotation, password reset, admin website sign-in.
 */
const sent: { to: string; type: string; vars: Record<string, string | number> }[] = [];
const mailer = {
  sendTemplate: async (e: { to: string; type: string; vars: Record<string, string | number> }) => void sent.push(e),
  trySendTemplate: async (e: { to: string; type: string; vars: Record<string, string | number> }) => (sent.push(e), true),
};
const lastCode = (to: string) => String([...sent].reverse().find((e) => e.to === to && e.type === "otp")!.vars.code);

let server: Server;
let base: string;
const dbName = `hunarhub_test_${Date.now()}`;

const STUDENT = { email: "student.sso@test.edupercept", password: "Default-Pass-123" };
const TEACHER = { email: "teacher.sso@test.edupercept", password: "Teacher-Pass-456" };
const ADMIN = { email: "admin.sso@test.edupercept", password: "Admin-Pass-789!" };

type Device = Awaited<ReturnType<typeof makeDevice>>;

const post = async (device: Device, path: string, body: unknown, accessToken?: string) => {
  const req = request(server)
    .post(path)
    .set("DPoP", await device.proof("POST", `${base}${path}`, accessToken))
    .send(body as object);
  return accessToken ? req.set("Authorization", `DPoP ${accessToken}`) : req;
};
const get = async (device: Device, path: string, accessToken: string) =>
  request(server)
    .get(path)
    .set("DPoP", await device.proof("GET", `${base}${path}`, accessToken))
    .set("Authorization", `DPoP ${accessToken}`);

/** Full sign-in on a device; answers whatever steps the server asks for. */
const signIn = async (device: Device, who: { email: string; password: string }, newPassword?: string) => {
  const pkce = makePkce();
  let res = await post(device, "/api/identity/auth/sign-in", {
    email: who.email,
    password: who.password,
    codeChallenge: pkce.challenge,
    codeChallengeMethod: "S256",
    deviceName: "Test PC",
  });
  expect(res.status).toBe(200);
  const steps: string[] = [res.body.data.next];
  if (res.body.data.next === "device_code") {
    res = await post(device, "/api/identity/auth/sign-in/verify-code", { ticket: res.body.data.ticket, code: lastCode(who.email) });
    expect(res.status).toBe(200);
    steps.push(res.body.data.next);
  }
  if (res.body.data.next === "set_password") {
    res = await post(device, "/api/identity/auth/sign-in/new-password", { ticket: res.body.data.ticket, newPassword });
    expect(res.status).toBe(200);
    steps.push(res.body.data.next);
  }
  expect(res.body.data.next).toBe("code");
  const tokenRes = await post(device, "/api/identity/auth/token", { code: res.body.data.code, codeVerifier: pkce.verifier });
  expect(tokenRes.status).toBe(200);
  return { steps, code: res.body.data.code as string, verifier: pkce.verifier, ...tokenRes.body.data };
};

beforeAll(async () => {
  await connectDB(dbName);
  await UserModel.syncIndexes();
  await UserModel.create([
    { name: "Ayesha Student", email: STUDENT.email, passwordHash: await hashPassword(STUDENT.password), role: "student", mustChangePassword: true },
    { name: "Bilal Teacher", email: TEACHER.email, passwordHash: await hashPassword(TEACHER.password), role: "teacher", emailVerifiedAt: new Date() },
    { name: "Sara Admin", email: ADMIN.email, passwordHash: await hashPassword(ADMIN.password), role: "admin", adminRole: "super" },
  ]);
  server = createApp({ mailer }).listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server?.close();
  await mongoose.connection.db?.dropDatabase();
  await mongoose.disconnect();
});

describe("desktop SSO", () => {
  const laptop = { device: null as Device | null, tokens: null as any };
  const NEW_PASSWORD = "My-Own-Strong-Pass-1";

  it("first sign-in: device code, then the person's own password, then the one-time code", async () => {
    laptop.device = await makeDevice();
    const result = await signIn(laptop.device, STUDENT, NEW_PASSWORD);
    expect(result.steps).toEqual(["device_code", "set_password", "code"]);
    expect(result.user.email).toBe(STUDENT.email);
    expect(result.user.mustChangePassword).toBe(false);
    expect(result.refreshToken).toBeTruthy();
    laptop.tokens = result;

    const me = await get(laptop.device, "/api/identity/auth/me", result.accessToken);
    expect(me.status).toBe(200);
    expect(me.body.data.user.role).toBe("student");
  });

  it("the default password no longer works; the new one does, and the same device needs no code", async () => {
    const pkce = makePkce();
    const old = await post(laptop.device!, "/api/identity/auth/sign-in", {
      email: STUDENT.email,
      password: STUDENT.password,
      codeChallenge: pkce.challenge,
      codeChallengeMethod: "S256",
    });
    expect(old.status).toBe(400);
    expect(old.body.details.code).toBe("WRONG_CREDENTIALS");

    const again = await signIn(laptop.device!, { email: STUDENT.email, password: NEW_PASSWORD });
    expect(again.steps).toEqual(["code"]);
    laptop.tokens = again;
  });

  it("the one-time code works once; a second use fails and ends the sign-in it made", async () => {
    const reuse = await post(laptop.device!, "/api/identity/auth/token", { code: laptop.tokens.code, codeVerifier: laptop.tokens.verifier });
    expect(reuse.status).toBe(401);
    expect(reuse.body.details.code).toBe("CODE_USED_OR_EXPIRED");
    const me = await get(laptop.device!, "/api/identity/auth/me", laptop.tokens.accessToken);
    expect(me.status).toBe(401);
    expect(me.body.details.code).toBe("SESSION_REVOKED");
    laptop.tokens = await signIn(laptop.device!, { email: STUDENT.email, password: NEW_PASSWORD });
  });

  it("tokens are useless without the device key: Bearer, another key, replayed proofs", async () => {
    const plain = await request(server).get("/api/identity/auth/me").set("Authorization", `Bearer ${laptop.tokens.accessToken}`);
    expect(plain.status).toBe(401);
    expect(plain.body.details.code).toBe("DPOP_MISSING");

    const thief = await makeDevice();
    const stolen = await get(thief, "/api/identity/auth/me", laptop.tokens.accessToken);
    expect(stolen.status).toBe(401);
    expect(stolen.body.details.code).toBe("DPOP_KEY_MISMATCH");

    const proof = await laptop.device!.proof("GET", `${base}/api/identity/auth/me`, laptop.tokens.accessToken);
    const first = await request(server).get("/api/identity/auth/me").set("DPoP", proof).set("Authorization", `DPoP ${laptop.tokens.accessToken}`);
    const replay = await request(server).get("/api/identity/auth/me").set("DPoP", proof).set("Authorization", `DPoP ${laptop.tokens.accessToken}`);
    expect(first.status).toBe(200);
    expect(replay.status).toBe(401);
    expect(replay.body.details.code).toBe("DPOP_REPLAY");

    const stolenRefresh = await post(thief, "/api/identity/auth/refresh", { refreshToken: laptop.tokens.refreshToken });
    expect(stolenRefresh.status).toBe(401);
  });

  it("refresh rotates; using an old refresh token again ends the sign-in", async () => {
    const r1 = await post(laptop.device!, "/api/identity/auth/refresh", { refreshToken: laptop.tokens.refreshToken });
    expect(r1.status).toBe(200);
    expect(r1.body.data.refreshToken).not.toBe(laptop.tokens.refreshToken);

    const reuse = await post(laptop.device!, "/api/identity/auth/refresh", { refreshToken: laptop.tokens.refreshToken });
    expect(reuse.status).toBe(401);
    const afterTheft = await post(laptop.device!, "/api/identity/auth/refresh", { refreshToken: r1.body.data.refreshToken });
    expect(afterTheft.status).toBe(401);
    laptop.tokens = await signIn(laptop.device!, { email: STUDENT.email, password: NEW_PASSWORD });
  });

  it("one device at a time: a new computer needs the email code and signs the old one out", async () => {
    const office = await makeDevice();
    const result = await signIn(office, { email: STUDENT.email, password: NEW_PASSWORD });
    expect(result.steps).toEqual(["device_code", "code"]);

    const oldMe = await get(laptop.device!, "/api/identity/auth/me", laptop.tokens.accessToken);
    expect(oldMe.status).toBe(401);
    expect(oldMe.body.details.code).toBe("SESSION_REVOKED");
    const oldRefresh = await post(laptop.device!, "/api/identity/auth/refresh", { refreshToken: laptop.tokens.refreshToken });
    expect(oldRefresh.status).toBe(401);

    const newMe = await get(office, "/api/identity/auth/me", result.accessToken);
    expect(newMe.status).toBe(200);

    // Back on the laptop: it is a "new" device again, so the code is asked again
    const back = await signIn(laptop.device!, { email: STUDENT.email, password: NEW_PASSWORD });
    expect(back.steps).toEqual(["device_code", "code"]);
  });

  it("a sign-in started on one device cannot be finished on another", async () => {
    const a = await makeDevice();
    const b = await makeDevice();
    const pkce = makePkce();
    const start = await post(a, "/api/identity/auth/sign-in", {
      email: TEACHER.email,
      password: TEACHER.password,
      codeChallenge: pkce.challenge,
      codeChallengeMethod: "S256",
    });
    expect(start.body.data.next).toBe("device_code");
    const hijack = await post(b, "/api/identity/auth/sign-in/verify-code", { ticket: start.body.data.ticket, code: lastCode(TEACHER.email) });
    expect(hijack.status).toBe(401);
    expect(hijack.body.details.code).toBe("DEVICE_MISMATCH");
  });

  it("refuses unknown fields and admins in the app", async () => {
    const d = await makeDevice();
    const pkce = makePkce();
    const extra = await post(d, "/api/identity/auth/sign-in", {
      email: STUDENT.email,
      password: NEW_PASSWORD,
      codeChallenge: pkce.challenge,
      codeChallengeMethod: "S256",
      role: "admin",
    });
    expect(extra.status).toBe(400);

    const admin = await post(d, "/api/identity/auth/sign-in", {
      email: ADMIN.email,
      password: ADMIN.password,
      codeChallenge: pkce.challenge,
      codeChallengeMethod: "S256",
    });
    expect(admin.status).toBe(403);
    expect(admin.body.details.code).toBe("USE_ADMIN_WEBSITE");

    const noProof = await request(server).post("/api/identity/auth/sign-in").send({
      email: STUDENT.email,
      password: NEW_PASSWORD,
      codeChallenge: pkce.challenge,
      codeChallengeMethod: "S256",
    });
    expect(noProof.status).toBe(401);
    expect(noProof.body.details.code).toBe("DPOP_MISSING");
  });

  it("forgot password: code by email, new password, every device signed out", async () => {
    const d = await makeDevice();
    const session = await signIn(d, { email: TEACHER.email, password: TEACHER.password });

    const forgot = await request(server).post("/api/identity/auth/password/forgot").send({ email: TEACHER.email });
    expect(forgot.status).toBe(200);
    const unknown = await request(server).post("/api/identity/auth/password/forgot").send({ email: "nobody@test.edupercept" });
    expect(unknown.status).toBe(200);
    expect(unknown.body.message).toBe(forgot.body.message);

    const reset = await request(server)
      .post("/api/identity/auth/password/reset")
      .send({ email: TEACHER.email, code: lastCode(TEACHER.email), newPassword: "Teacher-New-Pass-2" });
    expect(reset.status).toBe(200);

    const me = await get(d, "/api/identity/auth/me", session.accessToken);
    expect(me.status).toBe(401);
    const back = await signIn(d, { email: TEACHER.email, password: "Teacher-New-Pass-2" });
    expect(back.steps).toEqual(["code"]);
  });

  it("locks the account after 5 wrong passwords", async () => {
    const d = await makeDevice();
    let last;
    for (let i = 0; i < 5; i++) {
      const pkce = makePkce();
      last = await post(d, "/api/identity/auth/sign-in", {
        email: TEACHER.email,
        password: `wrong-password-${i}`,
        codeChallenge: pkce.challenge,
        codeChallengeMethod: "S256",
      });
    }
    expect(last!.status).toBe(429);
    expect(last!.body.details.code).toBe("ACCOUNT_LOCKED");
  });
});

describe("admin website", () => {
  it("signs in with a browser key, refresh cookie is HttpOnly, students are sent to the app", async () => {
    const browser = await makeDevice();
    const res = await post(browser, "/api/identity/admin/auth/sign-in", ADMIN);
    expect(res.status).toBe(200);
    expect(res.body.data.refreshToken).toBeUndefined();
    const cookie = String(res.headers["set-cookie"]);
    expect(cookie).toMatch(/ep_admin_refresh=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(res.body.data.user.permissions).toEqual(["*"]);

    const me = await get(browser, "/api/identity/admin/auth/me", res.body.data.accessToken);
    expect(me.status).toBe(200);

    const refreshPath = "/api/identity/admin/auth/refresh";
    const refreshed = await request(server)
      .post(refreshPath)
      .set("Cookie", cookie.split(";")[0]!)
      .set("DPoP", await browser.proof("POST", `${base}${refreshPath}`));
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.data.accessToken).toBeTruthy();

    // An admin token cannot open app routes, and the reverse
    const appRoute = await get(browser, "/api/identity/auth/me", res.body.data.accessToken);
    expect(appRoute.status).toBe(403);

    const student = await post(await makeDevice(), "/api/identity/admin/auth/sign-in", {
      email: STUDENT.email,
      password: "My-Own-Strong-Pass-1",
    });
    expect(student.status).toBe(403);
    expect(student.body.details.code).toBe("USE_DESKTOP_APP");
  });
});
