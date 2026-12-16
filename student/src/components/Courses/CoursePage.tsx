"use client";

import { ArrowLeft, CheckCircle2, Circle, ExternalLink, FileText, Link2, NotebookPen, Volume2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Alert, Card } from "@/components/common/ui";
import { Badge, Dialog, Empty, Spinner, Tabs } from "@/components/common/kit";
import DocumentReader from "@/components/Courses/DocumentReader";
import { errorMessage } from "@/lib/api";
import { setActiveCourseContext } from "@/lib/assistantContext";
import { CATEGORY_LABEL, KIND_LABEL, fileSize, plural } from "@/lib/courses";
import { useApi } from "@/lib/useApi";
import { learningService } from "@/services/learningService";
import type { Material } from "@/types/courses";
import type { StudentCourse } from "@/types/student";

type FilesTab = "course" | "lessons";

export default function CoursePage({ id }: { id: string }) {
  const { data: course, error } = useApi(() => learningService.course(id), id);
  useEffect(() => {
    setActiveCourseContext(course ?? null);
    return () => setActiveCourseContext(null);
  }, [course]);
  if (error && !course) {
    return (
      <div className="max-w-3xl space-y-4">
        <Alert tone="error">{error}</Alert>
        <Link href="/courses" className="text-sm font-medium text-brand hover:underline">
          Back to my courses
        </Link>
      </div>
    );
  }
  if (!course) return <Spinner />;

  const done = course.lessons.filter((l) => l.completed).length;

  return (
    <div className="max-w-6xl space-y-6">
      <div>
        <Link href="/courses" className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> My courses
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">{course.title}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted">
          <Badge tone="blue">{CATEGORY_LABEL[course.category]}</Badge>
          <Badge>{course.level}</Badge>
          <span>by {course.teacher || "your teacher"}</span>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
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
          </Card>
          <Materials course={course} />
        </div>

        <div className="space-y-6">
          <Card title="Lessons">
            {course.lessons.length > 0 && (
              <p className="mb-3 text-sm text-muted">
                {done} of {course.lessons.length} finished
              </p>
            )}
            {course.lessons.length === 0 ? (
              <p className="text-sm text-muted">Your teacher has not published any lessons yet.</p>
            ) : (
              <ol className="max-h-[420px] space-y-1 overflow-y-auto pr-1">
                {course.lessons.map((l, i) => (
                  <li key={l.id}>
                    <Link href={`/lessons/${l.id}`} className="flex items-center gap-2.5 rounded-md px-2 py-2 text-sm hover:bg-panel focus:outline-2 focus:outline-brand">
                    {l.completed ? <CheckCircle2 className="h-4 w-4 shrink-0 text-ok" aria-label="Finished" /> : <Circle className="h-4 w-4 shrink-0 text-subtle" aria-label="Not finished" />}
                    <span className="min-w-0 flex-1 truncate text-ink">
                      {i + 1}. {l.title}
                    </span>
                    {l.materials > 0 && <span className="text-xs text-subtle">{plural(l.materials, "file")}</span>}
                    </Link>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

const ICON = { file: FileText, link: Link2, note: NotebookPen };

/** Course files and lesson files (Moodle style); notes open in the app, files and links outside it. */
function Materials({ course }: { course: StudentCourse }) {
  const [tab, setTab] = useState<FilesTab>("course");
  const [reading, setReading] = useState<Material | null>(null);
  const [listeningId, setListeningId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const lessonTitle = new Map(course.lessons.map((l) => [l.id, l.title]));
  const courseFiles = course.materials.filter((m) => !m.lectureId);
  const lessonFiles = course.materials.filter((m) => m.lectureId && lessonTitle.has(m.lectureId));
  const list = tab === "course" ? courseFiles : lessonFiles;

  async function open(m: Material) {
    setError("");
    if (m.source === "note") return setReading(m);
    try {
      await learningService.openMaterial(m.id);
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-ink">Files and notes</h2>
        <Tabs<FilesTab>
          label="Which files"
          value={tab}
          onChange={setTab}
          options={[
            { value: "course", label: `Course files (${courseFiles.length})` },
            { value: "lessons", label: `Lesson files (${lessonFiles.length})` },
          ]}
        />
      </div>
      {error && (
        <div className="mb-3">
          <Alert tone="error">{error}</Alert>
        </div>
      )}
      {list.length === 0 ? (
        <Empty>{tab === "course" ? "No course files yet." : "No lesson files yet."}</Empty>
      ) : (
        <ul className="divide-y divide-line-soft">
          {list.map((m) => {
            const Icon = ICON[m.source];
            const canListen = m.source === "note" || (Boolean(m.readAloud) && m.readAloud !== "none");
            return (
              <li key={m.id} className="flex items-center gap-2 py-1">
                <button type="button" onClick={() => open(m)} className="flex min-w-0 flex-1 items-center gap-3 rounded-md px-2 py-2.5 text-left hover:bg-panel">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-ink">{m.title}</span>
                    <span className="block truncate text-xs text-subtle">
                      {KIND_LABEL[m.kind]}
                      {m.sizeBytes ? ` · ${fileSize(m.sizeBytes)}` : ""}
                      {m.lectureId && ` · ${lessonTitle.get(m.lectureId)}`}
                    </span>
                  </span>
                  <span className="flex items-center gap-1 text-xs font-medium text-brand">
                    {m.source === "note" ? "Read" : "Open"}
                    {m.source !== "note" && <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />}
                  </span>
                </button>
                {canListen && (
                  <button
                    type="button"
                    onClick={() => setListeningId(m.id)}
                    aria-label={`Listen to ${m.title}`}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-line px-3 text-xs font-medium text-ink hover:border-brand hover:text-brand"
                  >
                    <Volume2 className="h-3.5 w-3.5" aria-hidden="true" /> Listen
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <Dialog open={Boolean(reading)} onClose={() => setReading(null)} title={reading?.title ?? "Note"} wide>
        <p className="whitespace-pre-line text-[15px] leading-relaxed text-ink">{reading?.body}</p>
      </Dialog>
      <DocumentReader materialId={listeningId} onClose={() => setListeningId(null)} />
    </Card>
  );
}
