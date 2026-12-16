/** What identity needs from other modules. Injected by src/app.ts (modules never import each other). */
export interface IdentityMailer {
  sendTemplate(email: { type: string; to: string; vars: Record<string, string | number> }): Promise<void>;
  trySendTemplate(email: { type: string; to: string; vars: Record<string, string | number> }): Promise<boolean>;
}

let mailer: IdentityMailer | null = null;

export const setIdentityMailer = (m: IdentityMailer): void => {
  mailer = m;
};

export const getIdentityMailer = (): IdentityMailer => {
  if (!mailer) throw new Error("Identity mailer is not wired (src/app.ts).");
  return mailer;
};

/** Activity log (activity module). Optional: without it nothing is logged (unit tests). */
export interface IdentityActivity {
  log(entry: { actorId?: string | null; action: string; targetType?: string; targetId?: string; meta?: Record<string, unknown> }): Promise<void>;
}

let activity: IdentityActivity | null = null;

export const setIdentityActivity = (a: IdentityActivity): void => {
  activity = a;
};

/** Fire and forget: logging never slows down or breaks the action. */
export const logEvent = (
  actorId: unknown,
  action: string,
  extra: { targetType?: string; targetId?: string; meta?: Record<string, unknown> } = {}
): void => {
  if (!activity) return;
  void activity.log({ actorId: actorId ? String(actorId) : null, action, ...extra }).catch(() => undefined);
};

/** The person's data in other modules (courses: a teacher's courses, a student's enrolments). */
export interface IdentityUserData {
  footprint(userId: string, role: string): Promise<{ courses: number; enrolments: number }>;
  removeUserData(userId: string, role: string): Promise<{ courses: number }>;
}

let userData: IdentityUserData | null = null;

export const setIdentityUserData = (d: IdentityUserData): void => {
  userData = d;
};

export const getIdentityUserData = (): IdentityUserData => {
  if (!userData) throw new Error("Identity user-data port is not wired (src/app.ts).");
  return userData;
};
