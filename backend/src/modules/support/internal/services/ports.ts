export interface SupportPeoplePort {
  personById(userId: string): Promise<{ id: string; name: string; email: string; role: string } | null>;
}

export interface SupportMailerPort {
  sendTemplate(input: { to: string; type: string; vars: Record<string, string | number> }): Promise<void>;
  trySendTemplate(input: { to: string; type: string; vars: Record<string, string | number> }): Promise<boolean>;
}

export interface SupportNotificationsPort {
  notify(userId: string, kind: "warning" | "suspended" | "restored" | "info", title: string, body?: string): Promise<void>;
}

export interface SupportActivityPort {
  log(entry: { actorId?: string | null; action: string; targetType?: string; targetId?: string; meta?: Record<string, unknown> }): Promise<void>;
}

export interface SupportDeps {
  people: SupportPeoplePort;
  mailer: SupportMailerPort;
  notifications: SupportNotificationsPort;
  activity?: SupportActivityPort;
}
