"use client";

import { BookOpen, CheckCircle2, GraduationCap } from "lucide-react";
import Link from "next/link";
import { Alert, Card } from "@/components/common/ui";
import { Spinner } from "@/components/common/kit";
import { NO_COURSES } from "@/components/Courses/CourseLists";
import { percentDone, useLearning } from "@/lib/learning";
import { useAppSelector } from "@/redux/hook";

export default function Welcome() {
  const user = useAppSelector((s) => s.user.user);
  const { data, error } = useLearning();
  if (!user) return null;
  const firstName = user.name.split(/\s+/)[0];
  const courses = data ?? [];
  const finished = courses.filter((c) => c.lessons > 0 && c.lessonsDone >= c.lessons).length;
  const lessonsDone = courses.reduce((n, c) => n + c.lessonsDone, 0);

  const stats = [
    { label: "My courses", value: courses.length, icon: GraduationCap },
    { label: "Courses finished", value: finished, icon: CheckCircle2 },
    { label: "Lessons finished", value: lessonsDone, icon: BookOpen },
  ];

  return (
    <div className="max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-ink">Welcome, {firstName}</h1>
        <p className="mt-1 text-sm text-muted">Pick up where you left off.</p>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {!data ? (
        <Spinner />
      ) : (
        <>
          <ul className="grid gap-4 sm:grid-cols-3">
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

          <Card title="Continue learning">
            {courses.length === 0 ? (
              <p className="text-sm text-muted">{NO_COURSES}</p>
            ) : (
              <ul className="divide-y divide-line-soft">
                {courses.slice(0, 5).map((c) => (
                  <li key={c.id} className="grid grid-cols-[minmax(0,1fr)_160px_auto] items-center gap-4 py-3 text-sm">
                    <div className="min-w-0">
                      <Link href={`/courses/${c.id}`} className="block truncate font-medium text-ink hover:text-brand hover:underline">
                        {c.title}
                      </Link>
                      <p className="truncate text-xs text-subtle">{c.teacher}</p>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-panel" role="progressbar" aria-label={`${c.title} progress`} aria-valuenow={percentDone(c)} aria-valuemin={0} aria-valuemax={100}>
                      <div className="h-full rounded-full bg-brand" style={{ width: `${percentDone(c)}%` }} />
                    </div>
                    <span className="w-28 text-right text-xs text-muted">
                      {c.lessonsDone} of {c.lessons} lessons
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
