import type { ChunkSource } from "../constants/assistant.js";

export interface AssistantCoursesPort {
  teacherCourseIds(teacherId: string): Promise<string[]>;
  studentCourseIds(studentId: string): Promise<string[]>;
  courseTitles(courseIds: string[]): Promise<{ id: string; title: string }[]>;
  teacherDashboard(teacherId: string): Promise<{
    courses: number;
    students: number;
    newThisWeek: number;
    publishedLessons: number;
    unpublishedLessons: number;
    studentsPerCourse: { id: string; title: string; students: number }[];
  }>;
  teacherCourses(teacherId: string): Promise<{ id: string; title: string; lessonCount: number; materialCount: number; studentCount: number }[]>;
  studentReport(studentId: string): Promise<{
    days: string[];
    minutesPerDay: number[];
    lessonsPerWeek: number[];
    totalMinutes7d: number;
    totalLessonsDone: number;
    totalLessons: number;
    courses: { id: string; title: string; lessonsDone: number; lessons: number; percent: number; minutes7d: number }[];
  }>;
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
    source: Exclude<ChunkSource, "captions">;
    title: string;
    text: string;
  } | null>;
  existingUploadedMaterialIds(ids: string[]): Promise<string[]>;
}

export interface AssistantLessonsPort {
  assistantCourseLessons(courseId: string): Promise<{ id: string; title: string; published: boolean; status: string; durationSec: number | null }[]>;
  assistantLessonCaptions(viewer: { id: string; role: "student" | "teacher" }, lessonId: string): Promise<{ title: string; captions: string | null } | null>;
  assistantLessonForIndex(lessonId: string): Promise<{
    courseId: string;
    lessonId: string;
    title: string;
    segments: { start: number; text: string }[];
  } | null>;
  assistantLessonMeta(ids: string[], publishedOnly: boolean): Promise<{ id: string; title: string; courseId: string }[]>;
  assistantLessonCourseId(lessonId: string): Promise<string | null>;
  assistantTeacherPending(teacherId: string): Promise<{ needsReview: { title: string; courseId: string }[]; processing: number }>;
}

export interface AssistantCalendarPort {
  listForUser(
    actor: { id: string; role: "student" | "teacher" },
    range: { from: Date; to: Date }
  ): Promise<{
    events: {
      title: string;
      type: string;
      allDay: boolean;
      startsAt: string;
      courseTitle: string | null;
      description: string;
      source: "admin" | "mine" | "teacher";
    }[];
  }>;
}

export interface AssistantSurveysPort {
  pendingForTeacher(teacherId: string): Promise<{ id: string; title: string; required: boolean }[]>;
}

export interface AssistantActivityPort {
  log(entry: { actorId?: string | null; action: string; targetType?: string; targetId?: string; meta?: Record<string, unknown> }): Promise<void>;
  recentForActor(actorId: string, days?: number): Promise<{ createdAt: string; text: string; target: string | null }[]>;
}

export interface AssistantDeps {
  courses: AssistantCoursesPort;
  lessons: AssistantLessonsPort;
  calendar: AssistantCalendarPort;
  surveys: AssistantSurveysPort;
  activity?: AssistantActivityPort;
}
