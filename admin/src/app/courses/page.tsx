"use client";

import Link from "next/link";
import { Suspense } from "react";
import { Badge, Empty, PageHeader, Pagination, SearchBox, Spinner, pkt } from "@/components/common/kit";
import { Alert } from "@/components/common/ui";
import { useApi } from "@/lib/useApi";
import { useQueryState } from "@/lib/useQueryState";
import { adminService } from "@/services/adminService";

const CATEGORY: Record<string, string> = { design: "Design", code: "Code", business: "Business", data: "Data" };

function CoursesList() {
  const query = useQueryState();
  const q = query.get("q");
  const page = Number(query.get("page", "1")) || 1;
  const { data, error, loading } = useApi(() => adminService.courses({ q, page }), query.key);

  return (
    <>
      <PageHeader title="Courses" description="Every course teachers have made. Teachers manage their own courses in the desktop app; here you can look inside any of them." />
      <div className="mb-4 flex justify-end">
        <SearchBox value={q} onSearch={(text) => query.set({ q: text || undefined })} placeholder="Search by course, teacher name or email" />
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {loading && !data ? (
        <Spinner />
      ) : data && data.items.length === 0 ? (
        <Empty>{q ? "No courses match." : "No courses yet."}</Empty>
      ) : data ? (
        <div className="overflow-x-auto rounded-xl border border-line-soft bg-white">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-line-soft bg-panel/60 text-xs uppercase tracking-wide text-subtle">
              <tr>
                <th className="px-4 py-3 font-medium">Course</th>
                <th className="px-4 py-3 font-medium">Teacher</th>
                <th className="px-4 py-3 font-medium">Lessons</th>
                <th className="px-4 py-3 font-medium">Files</th>
                <th className="px-4 py-3 font-medium">Students</th>
                <th className="px-4 py-3 font-medium">Made</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {data.items.map((c) => (
                <tr key={c.id} className="hover:bg-panel/50">
                  <td className="px-4 py-3">
                    <Link href={`/courses/${c.id}`} className="font-medium text-brand hover:underline">
                      {c.title}
                    </Link>
                    <p className="mt-0.5 flex gap-1.5">
                      <Badge tone="blue">{CATEGORY[c.category] ?? c.category}</Badge>
                      <Badge>{c.level}</Badge>
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    {c.teacher ? (
                      <>
                        <p className="text-ink">{c.teacher.name}</p>
                        <p className="text-xs text-subtle">{c.teacher.email}</p>
                      </>
                    ) : (
                      <span className="text-subtle">Deleted account</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-muted">{c.lessonCount}</td>
                  <td className="px-4 py-3 text-muted">{c.materialCount}</td>
                  <td className="px-4 py-3 text-muted">{c.studentCount}</td>
                  <td className="px-4 py-3 text-muted">{pkt(c.createdAt, false)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {data && <Pagination {...data} hrefFor={(p) => query.hrefWith({ page: p })} />}
    </>
  );
}

export default function CoursesPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <CoursesList />
    </Suspense>
  );
}
