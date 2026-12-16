"use client";

import { BookOpen, Clock } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/common/kit";
import { CATEGORY_LABEL, plural } from "@/lib/courses";
import { percentDone } from "@/lib/learning";
import type { MyCourse } from "@/types/student";

/** One of the student's courses: subject, level, teacher, lessons and progress. */
export default function CourseCard({ course }: { course: MyCourse }) {
  const done = percentDone(course);
  return (
    <article className="relative flex h-full flex-col rounded-xl border border-line-soft bg-white p-5 transition-shadow focus-within:shadow-md hover:shadow-md">
      <div className="mb-3 flex items-center gap-2">
        <Badge tone="blue">{CATEGORY_LABEL[course.category]}</Badge>
        <Badge>{course.level}</Badge>
      </div>
      <h3 className="text-base font-semibold text-ink">
        <Link href={`/courses/${course.id}`} className="after:absolute after:inset-0 after:content-[''] focus:outline-none">
          {course.title}
        </Link>
      </h3>
      <p className="mt-0.5 text-sm text-subtle">{course.teacher || "Teacher"}</p>
      <p className="mt-2 line-clamp-2 flex-1 text-sm text-muted">{course.summary || "No description yet."}</p>
      <dl className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <div className="flex items-center gap-1">
          <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
          <dt className="sr-only">Lessons</dt>
          <dd>{plural(course.lessons, "lesson")}</dd>
        </div>
        {course.hours > 0 && (
          <div className="flex items-center gap-1">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            <dt className="sr-only">Length</dt>
            <dd>{course.hours} h</dd>
          </div>
        )}
      </dl>
      <div className="mt-4">
        <div className="mb-1 flex justify-between text-xs text-muted">
          <span>
            {course.lessonsDone} of {course.lessons} lessons
          </span>
          <span>{done}%</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-panel" role="progressbar" aria-label={`${course.title} progress`} aria-valuenow={done} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full bg-brand" style={{ width: `${done}%` }} />
        </div>
      </div>
    </article>
  );
}

export function CourseGrid({ children }: { children: React.ReactNode }) {
  return <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{children}</ul>;
}
