import { Router, type Response } from "express";
import { asyncHandler, docRoute, requireRole } from "../../shared/index.js";

/** What the overview needs from other modules (injected by src/app.ts). */
export interface ReportsDeps {
  accounts: {
    accountCounts(): Promise<{
      students: number;
      teachers: number;
      admins: number;
      suspended: number;
      waitingTeachers: number;
      newThisWeek: number;
      notSignedInYet: number;
    }>;
    learningNeeds(): Promise<{ need: string; students: number }[]>;
  };
  activity: {
    recent(limit?: number): Promise<unknown[]>;
    signInsPerDay(days?: number): Promise<{ day: string; signIns: number; people: number }[]>;
  };
}

export interface ReportsModule {
  name: "reports";
  router: Router;
}

const ok = (res: Response, data: unknown) => res.status(200).json({ status: "success", message: "Done.", data });

/**
 * Reports: read-only numbers built from other modules' public apis. Phase 3: the admin overview.
 * Course, lesson and processing numbers join when those modules exist. Only src/app.ts imports this file.
 */
export const createReportsModule = (deps: ReportsDeps): ReportsModule => {
  const router = Router();

  // Any signed-in admin sees the overview (as in HunarHubApp)
  router.get(
    "/admin/overview",
    requireRole("admin"),
    asyncHandler(async (_req, res) => {
      const [accounts, learningNeeds, signIns, recent] = await Promise.all([
        deps.accounts.accountCounts(),
        deps.accounts.learningNeeds(),
        deps.activity.signInsPerDay(14),
        deps.activity.recent(5),
      ]);
      ok(res, { accounts, learningNeeds, signIns, recent });
    })
  );

  docRoute("get", "/api/reports/admin/overview", "Admin: overview", "Account numbers, learners' needs, sign-ins per day (14), recent activity (5)", ["admin"]);
  return Object.freeze({ name: "reports" as const, router });
};

export default createReportsModule;
