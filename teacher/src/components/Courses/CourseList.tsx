"use client";

import { BookOpen, FileText, Plus, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, Button } from "@/components/common/ui";
import { Badge, Dialog, Empty, PageHeader, Spinner } from "@/components/common/kit";
import { useApi } from "@/lib/useApi";
import { CATEGORY_LABEL, plural } from "@/lib/courses";
import { teachingService } from "@/services/teachingService";
import CourseForm from "./CourseForm";

export default function CourseList() {
  const router = useRouter();
  const { data, error, loading } = useApi(teachingService.courses);
  const [creating, setCreating] = useState(false);

  return (
    <div className="max-w-6xl">
      <PageHeader
        title="Courses"
        description="Only your own courses are here. Students see a course only after you add them to it."
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" /> New course
          </Button>
        }
      />
      {error && <Alert tone="error">{error}</Alert>}
      {loading && !data ? (
        <Spinner />
      ) : !data?.length ? (
        <Empty>You have no courses yet. Choose “New course” to make your first one.</Empty>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.map((c) => (
            <li key={c.id}>
              <Link href={`/courses/${c.id}`} className="flex h-full flex-col rounded-xl border border-line-soft bg-white p-5 transition-shadow hover:shadow-md">
                <div className="mb-3 flex items-center gap-2">
                  <Badge tone="blue">{CATEGORY_LABEL[c.category]}</Badge>
                  <Badge>{c.level}</Badge>
                </div>
                <h2 className="text-base font-semibold text-ink">{c.title}</h2>
                <p className="mt-1 line-clamp-2 flex-1 text-sm text-muted">{c.summary || "No description yet."}</p>
                <dl className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                  <div className="flex items-center gap-1">
                    <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                    <dt className="sr-only">Lessons</dt>
                    <dd>{plural(c.lessonCount, "lesson")}</dd>
                  </div>
                  <div className="flex items-center gap-1">
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    <dt className="sr-only">Files</dt>
                    <dd>{plural(c.materialCount, "file")}</dd>
                  </div>
                  <div className="flex items-center gap-1">
                    <Users className="h-3.5 w-3.5" aria-hidden="true" />
                    <dt className="sr-only">Students</dt>
                    <dd>{plural(c.studentCount, "student")}</dd>
                  </div>
                </dl>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={creating} onClose={() => setCreating(false)} title="New course">
        <CourseForm
          submitLabel="Create course"
          onCancel={() => setCreating(false)}
          onSubmit={async (input) => {
            const course = await teachingService.create(input);
            router.push(`/courses/${course.id}`);
          }}
        />
      </Dialog>
    </div>
  );
}
