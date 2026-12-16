import type { Router } from "express";
import { worker } from "../../shared/index.js";
import { registerCourseJobs, requeueScannedDocuments } from "./internal/events/extractDocumentJob.js";
import { makeCoursesRoutes } from "./internal/http/courses.routes.js";
import { makeCoursesService } from "./internal/services/courses.service.js";
import { makeMaterialsService } from "./internal/services/materials.service.js";
import type { CoursesDeps, CoursesActivityPort, CoursesPeoplePort, CoursePerson } from "./internal/services/ports.js";

export type { CoursesDeps, CoursesActivityPort, CoursesPeoplePort, CoursePerson };
export { setOcrForTests, type OcrFn } from "./internal/utils/ocr.js";

export interface CoursesPublicApi {
  /** Account delete: a teacher's courses go with everything in them; a student's enrolments go. */
  removeUserData(userId: string, role: string): Promise<{ courses: number }>;
  /** What deleting this account would remove (shown before the admin confirms). */
  userFootprint(userId: string, role: string): Promise<{ courses: number; enrolments: number }>;
  /** For the lessons module. */
  ownedCourse(teacherId: string, courseId: string): Promise<{ id: string; title: string } | null>;
  isEnrolled(studentId: string, courseId: string): Promise<boolean>;
  progressOf(studentId: string, courseId: string, lessonId: string): Promise<{ positionSec: number; completed: boolean } | null>;
  saveProgress(studentId: string, courseId: string, lessonId: string, input: { positionSec: number; completed?: boolean; watchedSec?: number }): Promise<{ completed: boolean } | null>;
  onJobRetry(job: { type: string; payload: Record<string, unknown> }): Promise<void>;
  /** Ports for calendar, certificates and assistant. */
  teacherCourseIds(teacherId: string): Promise<string[]>;
  studentCourseIds(studentId: string): Promise<string[]>;
  courseTitles(courseIds: string[]): Promise<{ id: string; title: string }[]>;
  enrolledStudentIds(courseId: string): Promise<string[]>;
  studentCompletionSummary(studentId: string): Promise<{ courseId: string; courseTitle: string; teacherId: string; publishedCount: number; completedCount: number; completedAt: Date | null }[]>;
  studentReport(studentId: string): Promise<{
    days: string[];
    minutesPerDay: number[];
    lessonsPerWeek: number[];
    totalMinutes7d: number;
    totalLessonsDone: number;
    totalLessons: number;
    courses: { id: string; title: string; lessonsDone: number; lessons: number; percent: number; minutes7d: number }[];
  }>;
  teacherDashboard(teacherId: string): Promise<{
    courses: number;
    students: number;
    newThisWeek: number;
    publishedLessons: number;
    unpublishedLessons: number;
    studentsPerCourse: { id: string; title: string; students: number }[];
  }>;
  teacherCourses(teacherId: string): Promise<{ id: string; title: string; lessonCount: number; materialCount: number; studentCount: number }[]>;
  assistantStudentContext(studentId: string): Promise<{
    courses: {
      id: string;
      title: string;
      lectures: { id: string; title: string; number: number; total: number; completed: boolean; positionSec: number; durationSec: number; lastSeen: number; available: boolean }[];
    }[];
    documents: { id: string; title: string; courseTitle: string }[];
  }>;
  assistantCourseMaterials(courseId: string): Promise<{ id: string; title: string; lectureId: string | null; source: string }[]>;
  assistantReadDocument(
    viewer: { id: string; role: "student" | "teacher" },
    documentId: string
  ): Promise<
    | { id: string; title: string; kind: "note"; text: string }
    | { id: string; title: string; kind: "link"; url: string }
    | { id: string; title: string; kind: "file"; pages: number | null; text: string }
    | { id: string; title: string; kind: "file"; note: string }
    | null
  >;
  assistantMaterialForIndex(materialId: string): Promise<{
    courseId: string;
    lessonId: string | null;
    materialId: string;
    source: "file" | "note" | "link";
    title: string;
    text: string;
  } | null>;
  existingUploadedMaterialIds(ids: string[]): Promise<string[]>;
}

export interface CoursesModule {
  name: "courses";
  router: Router;
  api: CoursesPublicApi;
}

/**
 * Courses, enrolments and course files (shared collections with HunarHubApp). Lesson videos live
 * in the lessons module, which uses this api. Only src/app.ts imports this file.
 */
export const createCoursesModule = (deps: CoursesDeps): CoursesModule => {
  const courses = makeCoursesService(deps);
  const materials = makeMaterialsService(deps, courses);
  registerCourseJobs(deps.assistant?.indexMaterial);
  worker.addDailyTask("courses.requeue_ocr", requeueScannedDocuments);
  return Object.freeze({
    name: "courses" as const,
    router: makeCoursesRoutes(courses, materials),
    api: Object.freeze({
      removeUserData: courses.removeUserData,
      userFootprint: courses.userFootprint,
      ownedCourse: courses.ownedCourse,
      isEnrolled: courses.isEnrolled,
      progressOf: courses.progressOf,
      saveProgress: courses.saveProgress,
      onJobRetry: materials.onJobRetry,
      teacherCourseIds: courses.teacherCourseIds,
      studentCourseIds: courses.studentCourseIds,
      courseTitles: courses.courseTitles,
      enrolledStudentIds: courses.enrolledStudentIds,
      studentCompletionSummary: courses.studentCompletionSummary,
      studentReport: courses.studentReport,
      teacherDashboard: courses.teacherDashboard,
      teacherCourses: courses.teacherCourses,
      assistantStudentContext: courses.assistantStudentContext,
      assistantCourseMaterials: materials.assistantCourseMaterials,
      assistantReadDocument: materials.assistantReadDocument,
      assistantMaterialForIndex: materials.assistantMaterialForIndex,
      existingUploadedMaterialIds: materials.existingUploadedMaterialIds,
    }),
  });
};

export default createCoursesModule;
