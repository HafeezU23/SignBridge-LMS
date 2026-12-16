"use client";

import { ArrowLeft, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, Button, Card } from "@/components/common/ui";
import { Badge, Dialog, Spinner, Tabs, TextField, pkt } from "@/components/common/kit";
import { errorMessage } from "@/lib/api";
import { CATEGORY_LABEL, plural } from "@/lib/courses";
import { useApi } from "@/lib/useApi";
import { teachingService } from "@/services/teachingService";
import CourseFiles from "./CourseFiles";
import CourseLessons from "./CourseLessons";
import CourseForm from "./CourseForm";
import CourseStudents from "./CourseStudents";

type Tab = "about" | "lessons" | "files" | "students";

export default function CourseDetail({ id }: { id: string }) {
  const router = useRouter();
  const { data: course, error, reload, setData } = useApi(() => teachingService.course(id), id);
  const [tab, setTab] = useState<Tab>("about");
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  if (error && !course) {
    return (
      <div className="max-w-3xl space-y-4">
        <Alert tone="error">{error}</Alert>
        <Link href="/courses" className="text-sm font-medium text-brand hover:underline">
          Back to courses
        </Link>
      </div>
    );
  }
  if (!course) return <Spinner />;

  return (
    <div className="max-w-6xl space-y-6">
      <div>
        <Link href="/courses" className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All courses
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-ink">{course.title}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted">
              <Badge tone="blue">{CATEGORY_LABEL[course.category]}</Badge>
              <Badge>{course.level}</Badge>
              <span>· {plural(course.studentCount, "student")}</span>
            </div>
          </div>
          <Tabs<Tab>
            label="Course parts"
            value={tab}
            onChange={setTab}
            options={[
              { value: "about", label: "About" },
              { value: "lessons", label: `Lessons (${course.lessons.length})` },
              { value: "files", label: `Files (${course.materials.length})` },
              { value: "students", label: `Students (${course.studentCount})` },
            ]}
          />
        </div>
      </div>

      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}

      {tab === "about" && (
        <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
          <Card title="About this course">
            <p className="whitespace-pre-line text-sm leading-relaxed text-ink">{course.description || "No description yet."}</p>
            {course.suitableFor.length > 0 && (
              <>
                <h3 className="mb-2 mt-5 text-sm font-semibold text-ink">This course suits</h3>
                <ul className="list-inside list-disc space-y-1 text-sm text-muted">
                  {course.suitableFor.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              </>
            )}
            <h3 className="mb-2 mt-5 text-sm font-semibold text-ink">Lessons</h3>
            <p className="text-sm text-muted">
              {course.lessons.length
                ? `${plural(course.lessons.length, "lesson")}, ${course.lessons.filter((l) => l.published).length} published.`
                : "No lessons yet."}
            </p>
            <p className="mt-5 text-xs text-subtle">Created {pkt(course.createdAt, false)}</p>
            <div className="mt-5 flex gap-2">
              <Button variant="outline" onClick={() => setEditing(true)}>
                Edit details
              </Button>
            </div>
          </Card>
          <div className="space-y-6">
            <Card title="Delete course">
              <p className="mb-3 text-sm text-muted">Removes the course with its lessons, files and every student&apos;s place in it. This cannot be undone.</p>
              <button
                type="button"
                onClick={() => setDeleting(true)}
                className="flex h-9 items-center gap-2 rounded-md border border-danger/40 px-3 text-sm font-medium text-danger hover:bg-danger-soft"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete course
              </button>
            </Card>
          </div>
        </div>
      )}

      {tab === "lessons" && <CourseLessons courseId={id} onChanged={reload} />}
      {tab === "files" && <CourseFiles course={course} onChanged={reload} />}
      {tab === "students" && <CourseStudents courseId={id} onChanged={reload} />}

      <Dialog open={editing} onClose={() => setEditing(false)} title="Edit course">
        <CourseForm
          initial={course}
          submitLabel="Save"
          onCancel={() => setEditing(false)}
          onSubmit={async (input) => {
            const saved = await teachingService.update(id, input);
            setData(() => saved);
            setEditing(false);
            setNotice({ tone: "success", text: "Saved." });
          }}
        />
      </Dialog>

      <DeleteCourse
        open={deleting}
        title={course.title}
        onClose={() => setDeleting(false)}
        onDelete={async () => {
          await teachingService.remove(id);
          router.replace("/courses");
        }}
      />
    </div>
  );
}

function DeleteCourse({ open, title, onClose, onDelete }: { open: boolean; title: string; onClose: () => void; onDelete: () => Promise<void> }) {
  const [typed, setTyped] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onClose={onClose} title="Delete this course?">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          try {
            await onDelete();
          } catch (err) {
            setError(errorMessage(err));
            setBusy(false);
          }
        }}
      >
        {error && <Alert tone="error">{error}</Alert>}
        <p className="text-sm text-muted">Its lessons, files and every student&apos;s progress are deleted for good. Type the course name to confirm.</p>
        <TextField label="Course name" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={title} autoComplete="off" />
        <div className="flex gap-2">
          <button
            type="submit"
            disabled={typed.trim() !== title || busy}
            className="flex h-11 items-center rounded-md bg-danger px-5 text-sm font-medium text-white disabled:opacity-50"
          >
            {busy ? "Deleting..." : "Delete course"}
          </button>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
