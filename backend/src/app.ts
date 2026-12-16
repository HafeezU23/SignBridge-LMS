import express, { type Application, type Request, type Response } from "express";
import cors, { type CorsOptions } from "cors";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import hpp from "hpp";

import { config } from "./shared/config/index.js";
import { notFound } from "./shared/errors/index.js";
import { requestContextMiddleware } from "./shared/requestContext/index.js";
import { apiRateLimiter, errorHandler, mongoSanitizeMiddleware, verifyAuth } from "./shared/http/index.js";
import { docRoute, mountSwaggerDocs } from "./shared/openapi/index.js";
import { createEmailModule, type EmailPublicApi } from "./modules/email/index.js";
import { createIdentityModule } from "./modules/identity/index.js";
import { createActivityModule, type ActivityModule } from "./modules/activity/index.js";
import { createReportsModule } from "./modules/reports/index.js";
import { createCoursesModule, type CoursesModule } from "./modules/courses/index.js";
import { createLessonsModule, type LessonsModule } from "./modules/lessons/index.js";
import { createPlatformModule } from "./modules/platform/index.js";
import { createSignsModule, type SignsModule } from "./modules/signs/index.js";
import { createNotificationsModule } from "./modules/notifications/index.js";
import { createCalendarModule } from "./modules/calendar/index.js";
import { createSurveysModule } from "./modules/surveys/index.js";
import { createSupportModule } from "./modules/support/index.js";
import { createCertificatesModule } from "./modules/certificates/index.js";
import { createAssistantModule, type AssistantModule } from "./modules/assistant/index.js";

/**
 * CORS: only the three portals. The desktop app's requests come from its main process
 * (no Origin header), which CORS does not apply to.
 */
const allowedOrigins = new Set([config.frontendUrls.admin, config.frontendUrls.student, config.frontendUrls.teacher]);

const corsOptions: CorsOptions = {
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.has(origin.replace(/\/+$/, ""))) return callback(null, true);
    return callback(null, false);
  },
  credentials: true,
  methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "DPoP", "X-Request-Id"],
  exposedHeaders: ["WWW-Authenticate", "Date", "X-Request-Id"],
  maxAge: 600,
};

export interface AppOverrides {
  /** Tests replace email sending to read the codes */
  mailer?: EmailPublicApi;
}

/** Composition root: the ONLY place modules are created and wired to each other. */
export const createApp = (overrides: AppOverrides = {}): Application => {
  const app = express();
  app.set("trust proxy", 1);
  app.disable("x-powered-by");

  app.use(requestContextMiddleware);
  app.use(helmet());
  app.use(cors(corsOptions));
  app.use(express.json({ limit: "100kb" }));
  app.use(hpp());
  app.use(mongoSanitizeMiddleware);
  app.use(cookieParser());

  app.get("/health", (_req: Request, res: Response) => {
    res.status(200).json({ status: "ok", uptime: Math.round(process.uptime()), timestamp: new Date().toISOString() });
  });
  docRoute("get", "/health", "System", "API health check", ["public"], { secured: false });
  mountSwaggerDocs(app);

  app.use("/api", apiRateLimiter);

  // Modules
  // identity and email log to activity, activity reads names from identity: the port is resolved lazily
  let activity: ActivityModule | null = null;
  const lazyActivity = { log: (entry: Parameters<ActivityModule["api"]["log"]>[0]) => activity?.api.log(entry) ?? Promise.resolve() };
  const email = createEmailModule({ activity: lazyActivity });
  // identity deletes accounts, courses reads people from identity: the user-data port is resolved lazily too
  let courses: CoursesModule | null = null;
  const lazyUserData = {
    footprint: (userId: string, role: string) => courses!.api.userFootprint(userId, role),
    removeUserData: (userId: string, role: string) => courses!.api.removeUserData(userId, role),
  };
  const identity = createIdentityModule({
    mailer: overrides.mailer ?? email.api,
    activity: lazyActivity,
    userData: lazyUserData,
  });
  activity = createActivityModule({
    people: { byIds: identity.api.peopleByIds, idsMatching: identity.api.userIdsMatching },
  });
  const reports = createReportsModule({ accounts: identity.api, activity: activity.api });
  // platform retries jobs that belong to lessons, courses, signs or assistant: resolved lazily
  const retryHandlers: Array<(job: { type: string; payload: Record<string, unknown> }) => Promise<void>> = [];
  const platform = createPlatformModule({
    activity: activity.api,
    onJobRetry: async (job) => {
      for (const fn of retryHandlers) await fn(job);
    },
  });
  let assistant: AssistantModule | null = null;
  const lazyAssistant = {
    indexMaterial: (id: string) => assistant?.api.indexMaterial(id) ?? Promise.resolve(),
    indexLesson: (id: string) => assistant?.api.indexLesson(id) ?? Promise.resolve(),
  };
  courses = createCoursesModule({
    people: {
      byIds: identity.api.peopleByIds,
      activeStudentByEmail: identity.api.activeStudentByEmail,
      unsaveEverywhere: identity.api.unsaveEverywhere,
    },
    activity: activity.api,
    settings: { maxMaterialMB: async () => (await platform.api.settings()).maxMaterialMB },
    assistant: { indexMaterial: lazyAssistant.indexMaterial },
  });
  let signs: SignsModule | null = null;
  let lessons: LessonsModule | null = null;
  lessons = createLessonsModule({
    courses: courses.api,
    people: { nameOf: async (id) => (await identity.api.peopleByIds([id]))[0]?.name ?? null },
    settings: { maxUploadMB: async () => (await platform.api.settings()).maxUploadMB },
    activity: activity.api,
    signs: { buildTimeline: (lessonId) => signs!.api.buildTimeline(lessonId) },
    assistant: { indexLesson: lazyAssistant.indexLesson },
  });
  const notifications = createNotificationsModule();
  signs = createSignsModule({
    settings: {
      activeSignPack: platform.api.activeSignPack,
      setActiveSignPack: platform.api.setActiveSignPack,
    },
    lessons: {
      canWatch: (viewer, lessonId) => lessons!.api.canWatch(viewer, lessonId),
      transcriptForSigns: (lessonId) => lessons!.api.transcriptForSigns(lessonId),
      onTimelineBuilt: (lessonId, timelineId) => lessons!.api.onTimelineBuilt(lessonId, timelineId),
      lessonsWithTranscript: () => lessons!.api.lessonsWithTranscript(),
      markGesturesCompleted: (teacherId, lessonId) => lessons!.api.markGesturesCompleted(teacherId, lessonId),
      teacherLessonIds: (teacherId) => lessons!.api.teacherLessonIds(teacherId),
      lessonTitles: (ids) => lessons!.api.lessonTitles(ids),
    },
    people: { byIds: identity.api.peopleByIds },
    notifications: notifications.api,
    activity: activity.api,
  });
  retryHandlers.push(lessons.api.onJobRetry, courses.api.onJobRetry, signs.api.onJobRetry);

  const calendar = createCalendarModule({
    courses: courses.api,
    people: { byIds: identity.api.peopleByIds, activeUserIdsByRoles: identity.api.activeUserIdsByRoles },
    notifications: notifications.api,
    activity: activity.api,
  });
  const surveys = createSurveysModule({
    people: { activeUserIdsByRoles: identity.api.activeUserIdsByRoles, byIds: identity.api.peopleByIds },
    activity: activity.api,
  });
  const support = createSupportModule({
    people: { personById: identity.api.personById },
    mailer: overrides.mailer ?? email.api,
    notifications: notifications.api,
    activity: activity.api,
  });
  const certificates = createCertificatesModule({
    courses: courses.api,
    people: { byIds: identity.api.peopleByIds },
    activity: activity.api,
  });
  assistant = createAssistantModule({
    courses: courses.api,
    lessons: lessons.api,
    calendar: calendar.api,
    surveys: surveys.api,
    activity: activity.api,
  });
  retryHandlers.push(assistant.api.onJobRetry);

  // Public certificate verification (/verify, /verify/:code, /api/certificates/verify/:code)
  app.use(certificates.publicRouter);

  app.use(verifyAuth(identity.api));

  app.use("/api/identity", identity.router);
  app.use("/api/activity", activity.router);
  app.use("/api/reports", reports.router);
  app.use("/api/email/admin", email.router);
  app.use("/api/courses", courses.router);
  app.use("/api/lessons", lessons.router);
  app.use("/api/signs", signs.router);
  app.use("/api/platform", platform.router);
  app.use("/api/notifications", notifications.router);
  app.use("/api/calendar", calendar.router);
  app.use("/api/surveys", surveys.router);
  app.use("/api/support", support.router);
  app.use("/api/certificates", certificates.router);
  app.use("/api/assistant", assistant.router);

  app.use((req: Request) => {
    throw notFound(`Cannot ${req.method} ${req.originalUrl}`, { code: "NO_ROUTE" });
  });
  app.use(errorHandler);
  return app;
};

export default createApp;
