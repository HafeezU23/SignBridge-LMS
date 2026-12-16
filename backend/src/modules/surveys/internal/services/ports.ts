export interface SurveysPeoplePort {
  activeUserIdsByRoles(roles: ("student" | "teacher")[]): Promise<string[]>;
  byIds(ids: string[]): Promise<{ id: string; name: string; email: string; role: string }[]>;
}

export interface SurveysActivityPort {
  log(entry: { actorId?: string | null; action: string; targetType?: string; targetId?: string; meta?: Record<string, unknown> }): Promise<void>;
}

export interface SurveysDeps {
  people: SurveysPeoplePort;
  activity?: SurveysActivityPort;
}
