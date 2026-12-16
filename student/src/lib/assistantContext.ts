"use client";

import type { AssistantContext, MyCourse, StudentCourse } from "@/types/student";

let activeCourse: StudentCourse | null = null;
let activeLessonCourseId: string | undefined;

export function setActiveCourseContext(course: StudentCourse | null): void {
  activeCourse = course;
}

export function setActiveLessonCourseId(courseId: string | undefined): void {
  activeLessonCourseId = courseId;
}

export function getActiveLessonCourseId(): string | undefined {
  return activeLessonCourseId;
}

const mapCourseDetail = (course: StudentCourse) => ({
  id: course.id,
  title: course.title,
  lectures: course.lessons.map((l) => ({
    id: l.id,
    title: l.title,
    completed: l.completed,
    positionSec: 0,
    lastSeen: 0,
    available: true,
  })),
});

/** Builds assistant screen context from enrolled courses + any currently open course details. */
export function buildAssistantContext(learningCourses: MyCourse[] = []): AssistantContext {
  const courses = learningCourses.map((c) => {
    const detail = activeCourse?.id === c.id ? activeCourse : null;
    if (detail) return mapCourseDetail(detail);
    return {
      id: c.id,
      title: c.title,
      lectures: c.resumeLessonId
        ? [
            {
              id: c.resumeLessonId,
              title: "Next lesson",
              completed: false,
              positionSec: 0,
              lastSeen: c.lastActiveAt ? new Date(c.lastActiveAt).getTime() : 0,
              available: true,
            },
          ]
        : [],
    };
  });

  if (activeCourse && !courses.some((c) => c.id === activeCourse!.id)) {
    courses.push(mapCourseDetail(activeCourse));
  }

  const documents = activeCourse
    ? activeCourse.materials
        .filter((m) => m.source !== "link")
        .map((m) => ({
          id: m.id,
          title: m.title,
          courseTitle: activeCourse!.title,
        }))
    : [];

  return { courses, documents };
}
