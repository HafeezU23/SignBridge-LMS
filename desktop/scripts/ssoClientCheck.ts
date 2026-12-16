/**
 * Checks the desktop app's REAL SSO client (src/main/authClient.ts + http.ts + deviceKey.ts) against
 * the REAL backend (edupercept/backend, started in this process) on a throwaway Atlas database
 * (hunarhub_test_<time>, dropped at the end). Emails are captured instead of sent.
 *
 *   npm run test:sso        (runs from ../backend so the backend reads its own .env)
 *
 * Electron itself is not started: safeStorage is replaced by memory files, and the window/IPC code is
 * not exercised here (that is checked by running the app).
 */
import type { AddressInfo } from "node:net";
import { makeAuthClient, type EndReason } from "../src/main/authClient";
import { loadDeviceKey, type SecretFile } from "../src/main/deviceKey";
import { makeHttpClient } from "../src/main/http";
import { checkPortalRequest } from "../src/main/portalGuard";

process.env.NODE_ENV = "test";
process.env.LOG_LEVEL ??= "warn";

// Backend modules, loaded by path so the desktop typecheck does not pull the backend in.
const backend = (p: string) => import(new URL(`../../backend/src/${p}`, import.meta.url).href) as Promise<any>;

const memoryFile = (): SecretFile & { value: string | null } => {
  const f = {
    value: null as string | null,
    load: async () => f.value,
    save: async (v: string) => void (f.value = v),
    clear: async () => void (f.value = null),
  };
  return f;
};

const sent: { to: string; type: string; vars: Record<string, string | number> }[] = [];
const mailer = {
  sendTemplate: async (e: (typeof sent)[number]) => void sent.push(e),
  trySendTemplate: async (e: (typeof sent)[number]) => (sent.push(e), true),
};
const lastCode = (to: string) => String([...sent].reverse().find((e) => e.to === to && e.type === "otp")?.vars.code ?? "");

let passed = 0;
const failures: string[] = [];
const check = (name: string, ok: boolean, extra?: unknown) => {
  if (ok) {
    passed++;
    console.log(`  ok   ${name}`);
  } else {
    failures.push(name);
    console.log(`  FAIL ${name}`, extra ?? "");
  }
};

const STUDENT = { email: "desktop.client@test.edupercept", password: "Default-Pass-123", newPassword: "My-Own-Pass-2026" };
const ADMIN = { email: "desktop.admin@test.edupercept", password: "Admin-Pass-789!" };

async function main() {
  const { createApp } = await backend("app.ts");
  const { connectDB } = await backend("shared/db/index.ts");
  const { UserModel } = await backend("modules/identity/internal/models/user.model.ts");
  const { hashPassword } = await backend("modules/identity/internal/utils/password.ts");
  const mongoose = (await import(new URL("../../backend/node_modules/mongoose/index.js", import.meta.url).href)).default;

  const dbName = `hunarhub_test_${Date.now()}`;
  await connectDB(dbName);
  const server = createApp({ mailer }).listen(0);
  const apiUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  try {
    await UserModel.syncIndexes();
    await UserModel.create([
      { name: "Desktop Student", email: STUDENT.email, passwordHash: await hashPassword(STUDENT.password), role: "student", mustChangePassword: true },
      { name: "Desktop Admin", email: ADMIN.email, passwordHash: await hashPassword(ADMIN.password), role: "admin", adminRole: "super" },
    ]);

    const makeDevice = async (name: string) => {
      const keyFile = memoryFile();
      const refreshFile = memoryFile();
      const ended: EndReason[] = [];
      const key = await loadDeviceKey(keyFile);
      const client = makeAuthClient({
        http: makeHttpClient(apiUrl, key, "EduPercept-Desktop/1.0.0 (win32)"),
        refreshFile,
        deviceName: name,
        onEnded: (r) => ended.push(r),
      });
      return { client, keyFile, refreshFile, ended, key };
    };

    console.log("First sign-in (new computer, default password)");
    const a = await makeDevice("PC A");
    let step = await a.client.signIn(STUDENT.email, STUDENT.password);
    check("asks for the emailed device code", step.ok && step.data.next === "device_code", step);
    check("wrong code is refused", !(await a.client.verifyCode("000000")).ok);
    step = await a.client.verifyCode(lastCode(STUDENT.email));
    check("then asks for a new password", step.ok && step.data.next === "set_password", step);
    const same = await a.client.newPassword(STUDENT.password);
    check("same password as the default is refused", !same.ok && same.code === "SAME_PASSWORD", same);
    step = await a.client.newPassword(STUDENT.newPassword);
    check("new password -> signed in (code swapped for tokens)", step.ok && step.data.next === "done" && step.data.user.email === STUDENT.email, step);
    check("refresh token saved in the (encrypted) file", Boolean(a.refreshFile.value));
    check("device key saved", Boolean(a.keyFile.value));

    const me = await a.client.authed<{ user: { mustChangePassword: boolean } }>("GET", "/api/identity/auth/me");
    check("signed-in call works, mustChangePassword is now false", me.ok && me.data.user.mustChangePassword === false, me);

    const parallel = await Promise.all(Array.from({ length: 6 }, () => a.client.authed("GET", "/api/identity/auth/me")));
    check("6 calls at once all succeed", parallel.every((r) => r.ok));

    console.log("App restart (saved sign-in)");
    const aRestart = makeAuthClient({
      http: makeHttpClient(apiUrl, await loadDeviceKey(a.keyFile), "EduPercept-Desktop/1.0.0 (win32)"),
      refreshFile: a.refreshFile,
      deviceName: "PC A",
      onEnded: (r) => a.ended.push(r),
    });
    const restored = await aRestart.restore();
    check("restart opens signed in without the sign-in screen", restored?.email === STUDENT.email, restored);

    console.log("Copied refresh token on another computer");
    const thief = await makeDevice("Thief PC");
    await thief.refreshFile.save(a.refreshFile.value!);
    check("refused (bound to PC A's device key)", (await thief.client.restore()) === null);

    console.log("Same computer signs in again: no email code");
    await aRestart.signOut();
    check("sign out clears the saved token", a.refreshFile.value === null);
    const again = await aRestart.signIn(STUDENT.email, STUDENT.newPassword);
    check("trusted computer goes straight in", again.ok && again.data.next === "done", again);

    console.log("Sign-in on a second computer (one device at a time)");
    const b = await makeDevice("PC B");
    step = await b.client.signIn(STUDENT.email, STUDENT.newPassword);
    check("second computer needs the email code", step.ok && step.data.next === "device_code", step);
    step = await b.client.verifyCode(lastCode(STUDENT.email));
    check("second computer signed in", step.ok && step.data.next === "done", step);
    const old = await aRestart.authed("GET", "/api/identity/auth/me");
    check("first computer is signed out", !old.ok && old.status === 401, old);
    check("first computer was told why (signed_out_elsewhere)", a.ended.includes("signed_out_elsewhere"), a.ended);
    check("first computer's saved token removed", a.refreshFile.value === null);
    check("second computer still works", (await b.client.authed("GET", "/api/identity/auth/me")).ok);

    console.log("Forgot password");
    const forgot = await b.client.forgotPassword(STUDENT.email);
    check("code sent", forgot.ok, forgot);
    const reset = await b.client.resetPassword({ email: STUDENT.email, code: lastCode(STUDENT.email), newPassword: "Reset-Pass-2026!" });
    check("reset works", reset.ok, reset);
    const afterReset = await b.client.authed("GET", "/api/identity/auth/me");
    check("reset signs out every computer", !afterReset.ok, afterReset);

    console.log("Admin account in the app");
    const c = await makeDevice("PC C");
    const admin = await c.client.signIn(ADMIN.email, ADMIN.password);
    check("refused with USE_ADMIN_WEBSITE", !admin.ok && admin.code === "USE_ADMIN_WEBSITE", admin);

    console.log("Sign-in steps without a sign-in");
    const d = await makeDevice("PC D");
    const noTicket = await d.client.verifyCode("123456");
    check("verify without sign-in -> SIGN_IN_EXPIRED", !noTicket.ok && noTicket.code === "SIGN_IN_EXPIRED", noTicket);

    console.log("What the web portal may ask the app to call");
    check("allows /api/identity/auth/me", checkPortalRequest("GET", "/api/identity/auth/me", undefined) === null);
    check("allows password change", checkPortalRequest("POST", "/api/identity/auth/password/change", { a: 1 }) === null);
    check("allows course calls", checkPortalRequest("GET", "/api/courses/teacher/courses", undefined) === null);
    check("blocks module admin paths", checkPortalRequest("GET", "/api/courses/admin", undefined) !== null && checkPortalRequest("GET", "/api/email/admin/templates", undefined) !== null);
    for (const p of ["/api/identity/auth/refresh", "/api/identity/auth/token", "/api/identity/auth/sign-in", "/api/identity/admin/auth/me", "/api/admin/users"]) {
      check(`blocks ${p}`, checkPortalRequest("POST", p, {}) !== null);
    }
    check("blocks ../ paths", checkPortalRequest("GET", "/api/x/../identity/auth/refresh", undefined) !== null);
    check("blocks other hosts", checkPortalRequest("GET", "https://evil.example/api/x", undefined) !== null);
    check("blocks odd methods", checkPortalRequest("PUT", "/api/x", undefined) !== null);
  } finally {
    server.close();
    await mongoose.connection.db?.dropDatabase();
    await mongoose.disconnect();
  }

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
