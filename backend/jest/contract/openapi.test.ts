import request from "supertest";
import { createApp } from "../../src/app.js";

const mailer = { sendTemplate: async () => undefined, trySendTemplate: async () => true };

interface ExpressLayer {
  name?: string;
  rawPath?: string | string[] | RegExp;
  route?: { path: string | string[]; methods: Record<string, boolean> };
  handle?: { stack?: ExpressLayer[] };
}

const joinPaths = (base: string, tail: string): string => {
  const b = base === "/" ? "" : base.replace(/\/+$/, "");
  const t = tail === "/" ? "" : tail.startsWith("/") ? tail : `/${tail}`;
  return `${b}${t}` || "/";
};

const toOpenApiPath = (expressPath: string): string => expressPath.replace(/:([A-Za-z0-9_]+)/g, "{$1}");

function collectRoutes(stack: ExpressLayer[] = [], prefix = ""): Array<{ method: string; path: string }> {
  const out: Array<{ method: string; path: string }> = [];
  for (const layer of stack) {
    if (layer.route) {
      const paths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
      for (const p of paths) {
        const full = toOpenApiPath(joinPaths(prefix, String(p)));
        for (const [method, enabled] of Object.entries(layer.route.methods)) {
          if (enabled) out.push({ method: method.toLowerCase(), path: full });
        }
      }
      continue;
    }
    if (layer.handle?.stack) {
      const raw = typeof layer.rawPath === "string" ? layer.rawPath : "";
      const nextPrefix = raw && raw !== "/" ? joinPaths(prefix, raw) : prefix;
      out.push(...collectRoutes(layer.handle.stack, nextPrefix));
    }
  }
  return out;
}

describe("OpenAPI / Swagger contract", () => {
  const app = createApp({ mailer });

  it("serves Swagger UI and all portal JSON specs with valid OpenAPI 3.0.3 structure", async () => {
    const ui = await request(app).get("/api/docs/");
    expect(ui.status).toBe(200);
    expect(ui.text).toContain("swagger-ui");

    for (const p of ["/api/docs.json", "/api/docs/admin.json", "/api/docs/student.json", "/api/docs/teacher.json"]) {
      const res = await request(app).get(p);
      expect(res.status).toBe(200);
      expect(res.body.openapi).toBe("3.0.3");
      expect(res.body.components?.securitySchemes?.DPoP).toBeDefined();
      expect(Object.keys(res.body.paths ?? {}).length).toBeGreaterThan(5);
    }
  });

  it("documents every mounted /api/* and /health route and separates admin/student/teacher specs", async () => {
    const allSpec = (await request(app).get("/api/docs.json")).body as { paths: Record<string, Record<string, { security?: unknown[] }>> };
    const studentSpec = (await request(app).get("/api/docs/student.json")).body as { paths: Record<string, unknown> };
    const teacherSpec = (await request(app).get("/api/docs/teacher.json")).body as { paths: Record<string, unknown> };
    const adminSpec = (await request(app).get("/api/docs/admin.json")).body as { paths: Record<string, unknown> };

    const mounted = collectRoutes((app as unknown as { router: { stack: ExpressLayer[] } }).router.stack).filter(
      (r) => (r.path.startsWith("/api/") && !r.path.startsWith("/api/docs")) || r.path === "/health"
    );

    const missing: string[] = [];
    for (const { method, path } of mounted) {
      if (!allSpec.paths[path]?.[method]) missing.push(`${method.toUpperCase()} ${path}`);
    }
    expect(missing).toEqual([]);

    // Assistant routes exist in student & teacher specs, not admin
    expect(studentSpec.paths["/api/assistant/ask"]).toBeDefined();
    expect(teacherSpec.paths["/api/assistant/ask"]).toBeDefined();
    expect(adminSpec.paths["/api/assistant/ask"]).toBeUndefined();

    // Admin routes stay out of student & teacher specs
    for (const p of Object.keys(studentSpec.paths)) expect(p).not.toMatch(/\/admin(\/|$)/);
    for (const p of Object.keys(teacherSpec.paths)) expect(p).not.toMatch(/\/admin(\/|$)/);

    // Public endpoints explicitly declare empty security
    expect(allSpec.paths["/api/certificates/verify/{code}"]?.get?.security).toEqual([]);
    expect(allSpec.paths["/health"]?.get?.security).toEqual([]);
  });
});
