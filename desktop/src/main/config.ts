/**
 * Addresses of the API and the two portals. In development they come from desktop/.env;
 * a packaged app uses the production addresses below (set when hosting is decided).
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";

const fromDotEnv = (): Record<string, string> => {
  const file = join(app.getAppPath(), ".env");
  if (app.isPackaged || !existsSync(file)) return {};
  return Object.fromEntries(
    readFileSync(file, "utf8")
      .split(/\r?\n/)
      .map((line) => /^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(line))
      .filter((m): m is RegExpExecArray => Boolean(m))
      .map((m) => [m[1]!, m[2]!.replace(/^["']|["']$/g, "")])
  );
};

const env = { ...fromDotEnv(), ...process.env } as Record<string, string | undefined>;
const trim = (url: string) => url.replace(/\/+$/, "");

export const CONFIG = Object.freeze({
  apiUrl: trim(env.EDUPERCEPT_API_URL ?? "http://localhost:5000"),
  portals: Object.freeze({
    student: trim(env.STUDENT_PORTAL_URL ?? "http://localhost:3002"),
    teacher: trim(env.TEACHER_PORTAL_URL ?? "http://localhost:3003"),
  }),
});

/** Only http(s) on localhost in development; https everywhere else. */
export const assertSafeUrls = (): void => {
  for (const url of [CONFIG.apiUrl, CONFIG.portals.student, CONFIG.portals.teacher]) {
    const u = new URL(url);
    const local = ["localhost", "127.0.0.1"].includes(u.hostname);
    if (u.protocol !== "https:" && !(local && !app.isPackaged)) throw new Error(`Refusing insecure address ${url}`);
  }
};
