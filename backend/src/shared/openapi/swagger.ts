import type { Application, Request, Response } from "express";
import swaggerUi from "swagger-ui-express";
import { config } from "../config/index.js";
import { openApiManager, type OpenApiScope } from "./registry.js";

const SCOPES: OpenApiScope[] = ["admin", "student", "teacher"];

/**
 * Swagger (not in production): UI at /api/docs, specs at /api/docs.json (all) and /api/docs/<portal>.json.
 * Specs are built on first request, after every module has registered its routes.
 */
export const mountSwaggerDocs = (app: Application): void => {
  if (config.isProduction) return;
  app.get("/api/docs.json", (_req: Request, res: Response) => {
    res.json(openApiManager.buildDocument("all"));
  });
  for (const scope of SCOPES) {
    app.get(`/api/docs/${scope}.json`, (_req: Request, res: Response) => {
      res.json(openApiManager.buildDocument(scope));
    });
  }
  app.use(
    "/api/docs",
    swaggerUi.serve,
    swaggerUi.setup(undefined, {
      explorer: true,
      swaggerOptions: {
        urls: [
          { url: "/api/docs/admin.json", name: "Admin portal" },
          { url: "/api/docs/student.json", name: "Student portal" },
          { url: "/api/docs/teacher.json", name: "Teacher portal" },
          { url: "/api/docs.json", name: "All" },
        ],
      },
    })
  );
};
