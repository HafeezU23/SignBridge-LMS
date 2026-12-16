"use client";

import { BookOpen, GraduationCap, PlayCircle, UserPlus } from "lucide-react";
import Link from "next/link";
import { Alert, Card } from "@/components/common/ui";
import { Spinner } from "@/components/common/kit";
import { useApi } from "@/lib/useApi";
import { useAppSelector } from "@/redux/hook";
import { teachingService } from "@/services/teachingService";

export default function Welcome() {
  const user = useAppSelector((s) => s.user.user);
  const { data, error } = useApi(teachingService.dashboard);
  if (!user) return null;
  const firstName = user.name.split(/\s+/)[0];
  const max = Math.max(1, ...(data?.studentsPerCourse.map((c) => c.students) ?? []));

  const stats = data
    ? [
        { label: "Courses", value: data.courses, icon: BookOpen },
        { label: "Students", value: data.students, icon: GraduationCap },
        { label: "New students this week", value: data.newThisWeek, icon: UserPlus },
        { label: "Published lessons", value: data.publishedLessons, icon: PlayCircle },
      ]
    : [];

  return (
    <div className="max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-ink">Welcome, {firstName}</h1>
        <p className="mt-1 text-sm text-muted">Here is how your courses are doing.</p>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {!data ? (
        <Spinner />
      ) : (
        <>
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {stats.map(({ label, value, icon: Icon }) => (
              <li key={label} className="flex items-center gap-4 rounded-xl border border-line-soft bg-white p-5">
                <span className="flex h-11 w-11 items-center justify-center rounded-lg bg-brand-soft text-brand">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-2xl font-semibold text-ink">{value}</p>
                  <p className="text-sm text-muted">{label}</p>
                </div>
              </li>
            ))}
          </ul>
          <Card title="Students per course">
            {data.studentsPerCourse.length === 0 ? (
              <p className="text-sm text-muted">
                You have no courses yet.{" "}
                <Link href="/courses" className="font-medium text-brand hover:underline">
                  Make your first course
                </Link>
                .
              </p>
            ) : (
              <ul className="space-y-3">
                {data.studentsPerCourse.map((c) => (
                  <li key={c.id} className="grid grid-cols-[minmax(0,220px)_1fr_auto] items-center gap-3 text-sm">
                    <Link href={`/courses/${c.id}`} className="truncate font-medium text-ink hover:text-brand hover:underline">
                      {c.title}
                    </Link>
                    <div className="h-2.5 overflow-hidden rounded-full bg-panel" aria-hidden="true">
                      <div className="h-full rounded-full bg-brand" style={{ width: `${(c.students / max) * 100}%` }} />
                    </div>
                    <span className="w-24 text-right text-muted">
                      {c.students} student{c.students === 1 ? "" : "s"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
