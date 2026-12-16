/** What the lessons module needs from other modules (injected by src/app.ts; modules never import each other). */
export interface LessonsCoursesPort {
  /** The course if this teacher owns it, else null. */
  ownedCourse(teacherId: string, courseId: string): Promise<{ id: string; title: string } | null>;
  isEnrolled(studentId: string, courseId: string): Promise<boolean>;
  /** Saves a student's place in a lesson (enrolment progress, shared with HunarHubApp). */
  saveProgress(studentId: string, courseId: string, lessonId: string, input: { positionSec: number; completed?: boolean; watchedSec?: number }): Promise<{ completed: boolean } | null>;
  progressOf(studentId: string, courseId: string, lessonId: string): Promise<{ positionSec: number; completed: boolean } | null>;
}

export interface LessonsPeoplePort {
  nameOf(userId: string): Promise<string | null>;
}

export interface LessonsSettingsPort {
  /** Largest lesson video in MB (platform setting `maxUploadMB`). */
  maxUploadMB(): Promise<number>;
}

export interface LessonsActivityPort {
  log(entry: { actorId?: string | null; action: string; targetType?: string; targetId?: string; meta?: Record<string, unknown> }): Promise<void>;
  /** Distinct lessons this person asked keys for since `since` (key anomaly check). */
  distinctTargets(actorId: string, action: string, since: Date): Promise<number>;
}

export interface LessonsSignsPort {
  buildTimeline(lessonId: string): Promise<boolean>;
}

export interface LessonsDeps {
  courses: LessonsCoursesPort;
  people: LessonsPeoplePort;
  settings: LessonsSettingsPort;
  activity?: LessonsActivityPort;
  signs?: LessonsSignsPort;
  assistant?: { indexLesson(lessonId: string): Promise<void> };
}

export interface Viewer {
  id: string;
  role: "student" | "teacher";
}
