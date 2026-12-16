import type { Router } from "express";
import { worker } from "../../shared/index.js";
import { makeLessonsRoutes } from "./internal/http/lessons.routes.js";
import { makeLessonsService } from "./internal/services/lessons.service.js";
import { makePlaybackService } from "./internal/services/playback.service.js";
import { registerLessonJobs } from "./internal/events/videoJob.js";
import type { LessonsActivityPort, LessonsCoursesPort, LessonsDeps, LessonsPeoplePort, LessonsSettingsPort, LessonsSignsPort, Viewer } from "./internal/services/ports.js";

export type { LessonsActivityPort, LessonsCoursesPort, LessonsDeps, LessonsPeoplePort, LessonsSettingsPort, LessonsSignsPort, Viewer };
export { processLessonVideo } from "./internal/events/videoJob.js";
export { makeTestVideo } from "./internal/utils/ffmpeg.js";
export { setSttForTests, type SttProvider, type SttResult } from "./internal/utils/stt.js";

export interface LessonsPublicApi {
  /** Lessons deleted long enough ago, replaced versions and abandoned uploads (daily). */
  purge(now?: Date): Promise<{ lessons: number; versions: number; abandoned: number; failed: number }>;
  /** An admin retried a failed job: its lesson shows as waiting again. */
  onJobRetry(job: { type: string; payload: Record<string, unknown> }): Promise<void>;
  /** Ports for `modules/signs` and `modules/assistant`. */
  canWatch(viewer: Viewer, lessonId: string): Promise<{ id: string; timelineId: string | null }>;
  transcriptForSigns(
    lessonId: string
  ): Promise<{ teacherId: string; version: number; published: boolean; status: string; words: { w: string; start: number; end: number }[] } | null>;
  onTimelineBuilt(lessonId: string, timelineId: string): Promise<void>;
  lessonsWithTranscript(): Promise<string[]>;
  markGesturesCompleted(teacherId: string, lessonId: string): Promise<{ id: string; title: string; hasTranscript: boolean }>;
  teacherLessonIds(teacherId: string): Promise<string[]>;
  lessonTitles(ids: string[]): Promise<Map<string, string>>;
  assistantCourseLessons(courseId: string): Promise<{ id: string; title: string; published: boolean; status: string; durationSec: number | null }[]>;
  assistantLessonCaptions(viewer: Viewer, lessonId: string): Promise<{ title: string; captions: string | null } | null>;
  assistantLessonForIndex(lessonId: string): Promise<{ courseId: string; lessonId: string; title: string; segments: { start: number; text: string }[] } | null>;
  assistantLessonMeta(ids: string[], publishedOnly: boolean): Promise<{ id: string; title: string; courseId: string }[]>;
  assistantLessonCourseId(lessonId: string): Promise<string | null>;
  assistantTeacherPending(teacherId: string): Promise<{ needsReview: { title: string; courseId: string }[]; processing: number }>;
}

export interface LessonsModule {
  name: "lessons";
  router: Router;
  api: LessonsPublicApi;
}

/**
 * Lesson videos: upload (originals straight to R2, resumable), the worker job that encrypts them,
 * protected playback and progress. Shared `lectures` collection with HunarHubApp. Only src/app.ts imports this.
 */
export const createLessonsModule = (deps: LessonsDeps): LessonsModule => {
  const lessons = makeLessonsService(deps);
  const playback = makePlaybackService(deps);
  registerLessonJobs(deps);
  worker.addDailyTask("lessons.purge", () => lessons.purge());
  return Object.freeze({
    name: "lessons" as const,
    router: makeLessonsRoutes(lessons, playback),
    api: Object.freeze({
      purge: lessons.purge,
      onJobRetry: lessons.onJobRetry,
      canWatch: playback.canWatch,
      transcriptForSigns: playback.transcriptForSigns,
      onTimelineBuilt: playback.onTimelineBuilt,
      lessonsWithTranscript: playback.lessonsWithTranscript,
      markGesturesCompleted: playback.markGesturesCompleted,
      teacherLessonIds: playback.teacherLessonIds,
      lessonTitles: playback.lessonTitles,
      assistantCourseLessons: lessons.assistantCourseLessons,
      assistantLessonCaptions: playback.assistantLessonCaptions,
      assistantLessonForIndex: lessons.assistantLessonForIndex,
      assistantLessonMeta: lessons.assistantLessonMeta,
      assistantLessonCourseId: lessons.assistantLessonCourseId,
      assistantTeacherPending: lessons.assistantTeacherPending,
    }),
  });
};

export default createLessonsModule;
