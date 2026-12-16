/** What the email module needs from others (injected by src/app.ts). */
export interface EmailActivity {
  log(entry: { actorId?: string | null; action: string; targetType?: string; targetId?: string; meta?: Record<string, unknown> }): Promise<void>;
}

let activity: EmailActivity | null = null;

export const setEmailActivity = (a: EmailActivity): void => {
  activity = a;
};

/** Fire and forget. */
export const logEmailEvent = (actorId: string, action: string, targetType: string, targetId: string, meta: Record<string, unknown>): void => {
  if (activity) void activity.log({ actorId, action, targetType, targetId, meta }).catch(() => undefined);
};
