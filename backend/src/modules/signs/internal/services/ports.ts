export interface SignsViewer {
  id: string;
  role: "student" | "teacher";
}

export interface SignsSettingsPort {
  activeSignPack(): Promise<string | null>;
  setActiveSignPack(packId: string | null): Promise<void>;
}

export interface SignsLessonsPort {
  canWatch(viewer: SignsViewer, lessonId: string): Promise<{ id: string; timelineId: string | null }>;
  transcriptForSigns(
    lessonId: string
  ): Promise<{ teacherId: string; version: number; published: boolean; status: string; words: { w: string; start: number; end: number }[] } | null>;
  onTimelineBuilt(lessonId: string, timelineId: string): Promise<void>;
  lessonsWithTranscript(): Promise<string[]>;
  markGesturesCompleted(teacherId: string, lessonId: string): Promise<{ id: string; title: string; hasTranscript: boolean }>;
  teacherLessonIds(teacherId: string): Promise<string[]>;
  lessonTitles(ids: string[]): Promise<Map<string, string>>;
}

export interface SignsPeoplePort {
  byIds(ids: string[]): Promise<{ id: string; name: string; email: string }[]>;
}

export interface SignsNotificationsPort {
  notify(userId: string, kind: "info" | "warning", title: string, body?: string): Promise<void>;
}

export interface SignsActivityPort {
  log(entry: { actorId?: string | null; action: string; targetType?: string; targetId?: string; meta?: Record<string, unknown> }): Promise<void>;
}

export interface SignsDeps {
  settings: SignsSettingsPort;
  lessons: SignsLessonsPort;
  people?: SignsPeoplePort;
  notifications?: SignsNotificationsPort;
  activity?: SignsActivityPort;
}
