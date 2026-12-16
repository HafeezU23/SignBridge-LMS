import { ENDPOINTS } from "@/api/endpoints";
import { api, desktopBridge, unwrap } from "@/lib/api";
import type { LessonCaptions, LessonSigns, MyCourse, ReadableDocument, StudentCourse, StudentLesson } from "@/types/student";
import type { PlaySession } from "@/components/Video/LessonPlayer";

const S = ENDPOINTS.student;

/** Like Moodle: teachers enrol students, so the student only reads their courses. */
export const learningService = {
  learning: () => api<MyCourse[]>(S.learning),
  course: (id: string) => api<StudentCourse>(S.course(id)),
  /** Opens a course file or link in the computer's own program or browser. */
  openMaterial: (id: string) => unwrap(desktopBridge()?.openMaterial("student", id)),
  readMaterial: (id: string) => api<ReadableDocument>(S.readMaterial(id)),
  lesson: (id: string) => api<StudentLesson>(ENDPOINTS.lessons.lesson(id)),
  playSession: (id: string) => api<PlaySession>(ENDPOINTS.lessons.playSession(id)),
  captions: (id: string) => api<LessonCaptions>(ENDPOINTS.lessons.captions(id)),
  signs: (id: string) => api<LessonSigns>(ENDPOINTS.lessons.signs(id)),
  saveProgress: (id: string, input: { positionSec: number; watchedSec: number; completed?: boolean }) =>
    api<{ completed: boolean }>(ENDPOINTS.lessons.progress(id), { method: "POST", body: input }),
};
