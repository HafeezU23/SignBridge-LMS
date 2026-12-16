"use client";

import Link from "next/link";
import { useState } from "react";
import { Alert, Card } from "@/components/common/ui";
import { Empty, PageHeader, Spinner, Tabs } from "@/components/common/kit";
import { useApi } from "@/lib/useApi";
import { portalService } from "@/services/portalService";

function BarChart({ labels, values, unit }: { labels: string[]; values: number[]; unit: string }) {
  const max = Math.max(1, ...values);
  return (
    <div className="grid grid-cols-7 items-end gap-2 pt-6" style={{ gridTemplateColumns: `repeat(${values.length}, minmax(0, 1fr))` }}>
      {values.map((v, i) => (
        <div key={`${labels[i]}-${i}`} className="flex flex-col items-center gap-1.5">
          <span className="text-xs font-semibold text-ink">{v}</span>
          <div className="flex h-36 w-full items-end rounded-md bg-panel p-1">
            <div
              className="w-full rounded bg-brand transition-[height]"
              style={{ height: `${Math.max(4, Math.round((v / max) * 100))}%` }}
              title={`${labels[i]}: ${v} ${unit}`}
            />
          </div>
          <span className="text-[11px] text-subtle">{labels[i]}</span>
        </div>
      ))}
    </div>
  );
}

export default function ReportPage() {
  const { data, error } = useApi(() => portalService.report());
  const [view, setView] = useState<"chart" | "table">("chart");

  if (error && !data) return <Alert tone="error">{error}</Alert>;
  if (!data) return <Spinner />;

  const dayLabels = data.days.map((d) => new Date(`${d}T12:00:00+05:00`).toLocaleDateString("en-GB", { weekday: "short" }));
  const weekLabels = data.lessonsPerWeek.map((_, i) => (i === data.lessonsPerWeek.length - 1 ? "This wk" : `W-${data.lessonsPerWeek.length - 1 - i}`));

  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader
        title="My report"
        description="Your study time and completed lessons across your enrolled courses."
        actions={
          <Tabs<"chart" | "table">
            label="View mode"
            value={view}
            onChange={setView}
            options={[
              { value: "chart", label: "Charts" },
              { value: "table", label: "Table" },
            ]}
          />
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <p className="text-xs font-medium text-subtle">Studied in last 7 days</p>
          <p className="mt-1 text-2xl font-semibold text-ink">{data.totalMinutes7d} min</p>
        </Card>
        <Card>
          <p className="text-xs font-medium text-subtle">Lessons finished</p>
          <p className="mt-1 text-2xl font-semibold text-ink">
            {data.totalLessonsDone} / {data.totalLessons}
          </p>
        </Card>
        <Card>
          <p className="text-xs font-medium text-subtle">Courses enrolled</p>
          <p className="mt-1 text-2xl font-semibold text-ink">{data.courses.length}</p>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Minutes studied (last 7 days)">
          {view === "chart" ? (
            <BarChart labels={dayLabels} values={data.minutesPerDay} unit="min" />
          ) : (
            <table className="w-full text-sm">
              <tbody>
                {data.days.map((d, i) => (
                  <tr key={d} className="border-b border-line-soft last:border-0">
                    <td className="py-2 text-muted">{d}</td>
                    <td className="py-2 text-right font-semibold text-ink">{data.minutesPerDay[i]} min</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card title="Lessons finished (last 6 weeks)">
          {view === "chart" ? (
            <BarChart labels={weekLabels} values={data.lessonsPerWeek} unit="lessons" />
          ) : (
            <table className="w-full text-sm">
              <tbody>
                {weekLabels.map((w, i) => (
                  <tr key={w} className="border-b border-line-soft last:border-0">
                    <td className="py-2 text-muted">{w}</td>
                    <td className="py-2 text-right font-semibold text-ink">{data.lessonsPerWeek[i]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>

      <Card title="Progress by course">
        {data.courses.length === 0 ? (
          <Empty>You are not enrolled in any courses yet.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-line-soft text-xs text-subtle">
                  <th className="py-2 font-medium">Course</th>
                  <th className="py-2 font-medium">Lessons</th>
                  <th className="py-2 font-medium">Progress</th>
                  <th className="py-2 text-right font-medium">Last 7 days</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {data.courses.map((c) => (
                  <tr key={c.id}>
                    <td className="py-3 font-medium">
                      <Link href={`/courses/${c.id}`} className="text-brand hover:underline">
                        {c.title}
                      </Link>
                    </td>
                    <td className="py-3 text-muted">
                      {c.lessonsDone} of {c.lessons}
                    </td>
                    <td className="py-3">
                      <div className="flex items-center gap-2">
                        <div className="h-2 w-28 overflow-hidden rounded-full bg-panel">
                          <div className="h-full rounded-full bg-brand" style={{ width: `${c.percent}%` }} />
                        </div>
                        <span className="text-xs text-muted">{c.percent}%</span>
                      </div>
                    </td>
                    <td className="py-3 text-right text-muted">{c.minutes7d} min</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
