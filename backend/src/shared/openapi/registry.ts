import { z } from "zod";
import { OpenAPIRegistry, OpenApiGeneratorV3, extendZodWithOpenApi, type RouteConfig } from "@asteasolutions/zod-to-openapi";

extendZodWithOpenApi(z);

/** Which portal spec a route appears in ("app" = student + teacher, both in the desktop app). */
export type OpenApiPortal = "admin" | "student" | "teacher" | "app" | "public";
export type OpenApiScope = "all" | "admin" | "student" | "teacher";

const META: Record<OpenApiScope, { title: string; description: string }> = {
  all: { title: "EduPercept API: all modules", description: "Every endpoint of the modular monolith." },
  admin: { title: "EduPercept API: admin portal", description: "Endpoints for the admin website." },
  student: { title: "EduPercept API: student portal", description: "Endpoints the desktop app uses for students." },
  teacher: { title: "EduPercept API: teacher portal", description: "Endpoints the desktop app uses for teachers." },
};

const newRegistry = (): OpenAPIRegistry => {
  const registry = new OpenAPIRegistry();
  registry.registerComponent("securitySchemes", "DPoP", {
    type: "apiKey",
    in: "header",
    name: "Authorization",
    description: "`Authorization: DPoP <access token>` plus a `DPoP` proof header signed with the device / browser key (RFC 9449).",
  });
  return registry;
};

export const createOpenApiManager = () => {
  const registries: Record<OpenApiScope, OpenAPIRegistry> = {
    all: newRegistry(),
    admin: newRegistry(),
    student: newRegistry(),
    teacher: newRegistry(),
  };

  const seen: Record<OpenApiScope, Set<string>> = {
    all: new Set(),
    admin: new Set(),
    student: new Set(),
    teacher: new Set(),
  };

  const registerRoute = (route: RouteConfig, portals: OpenApiPortal[] = []): void => {
    const key = `${route.method}:${route.path}`;
    if (!seen.all.has(key)) {
      seen.all.add(key);
      registries.all.registerPath(route);
    }
    const scopes = new Set<OpenApiScope>();
    for (const portal of portals) {
      if (portal === "public") ["admin", "student", "teacher"].forEach((s) => scopes.add(s as OpenApiScope));
      else if (portal === "app") ["student", "teacher"].forEach((s) => scopes.add(s as OpenApiScope));
      else scopes.add(portal);
    }
    for (const scope of scopes) {
      if (seen[scope].has(key)) continue;
      seen[scope].add(key);
      registries[scope].registerPath(route);
    }
  };

  const buildDocument = (scope: OpenApiScope = "all") =>
    new OpenApiGeneratorV3(registries[scope].definitions).generateDocument({
      openapi: "3.0.3",
      info: { title: META[scope].title, version: "1.0.0", description: META[scope].description },
      servers: [{ url: "/" }],
      security: [{ DPoP: [] }],
    });

  return Object.freeze({ registerRoute, buildDocument });
};

export const openApiManager = createOpenApiManager();
