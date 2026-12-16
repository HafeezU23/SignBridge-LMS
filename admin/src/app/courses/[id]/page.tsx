"use client";

import { ArrowLeft, ExternalLink } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Badge, Empty, Spinner, Tabs, pkt, timeAgo } from "@/components/common/kit";
import { Alert, Card } from "@/components/common/ui";
import { errorMessage } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { adminService } from "@/services/adminService";

const KIND: Record<string, string> = { pdf: "PDF", word: "Word", slides: "Slides", spreadsheet: "Spreadsheet", audio: "Audio", video: "Video", image: "Picture", archive: "Zip file", notes: "Note", link: "Link" };
const size = (b: number | null) => (!b ? "" : b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1)} MB`);

type Tab = "lessons" | "files" | "students";

export default function CourseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { data: course, error } = useApi(() => adminService.course(id), id);
  const [tab, setTab] = useState<Tab>("files");
  const [openError, setOpenError] = useState("");

  if (error && !course) return <Alert tone="error">{error}</Alert>;
  if (!course) return <Spinner />;
  const lessonTitle = new Map(course.lessons.map((l) => [l.id, l.title]));

  async function open(materialId: string) {
    setOpenError("");
    // The window opens first (no pop-up block), then goes to the 15-minute link
    const win = window.open("about:blank", "_blank");
    try {
      const { url } = await adminService.openMaterial(materialId);
      if (win) {
        win.opener = null;
        win.location.href = url;
      }
    } catch (e) {
      win?.close();
      setOpenError(errorMessage(e));
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <Link href="/courses" className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All courses
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">{course.title}</h1>
        <p className="mt-1 text-sm text-muted">
          {course.teacher ? `${course.teacher.name} (${course.teacher.email})` : "Teacher account deleted"} · made {pkt(course.createdAt, false)} ·{" "}
          {course.level}
        </p>
      </div>
      {course.description && (
        <Card title="About">
          <p className="whitespace-pre-line text-sm text-ink">{course.description}</p>
        </Card>
      )}
      <Tabs<Tab>
        label="Course parts"
        value={tab}
        onChange={setTab}
        options={[
          { value: "files", label: `Files (${course.materials.length})` },
          { value: "lessons", label: `Lessons (${course.lessons.length})` },
          { value: "students", label: `Students (${course.students.length})` },
        ]}
      />
      {openError && <Alert tone="error">{openError}</Alert>}

      {tab === "files" &&
        (course.materials.length === 0 ? (
          <Empty>No files yet.</Empty>
        ) : (
          <Card className="p-0">
            <ul className="divide-y divide-line-soft">
              {course.materials.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 font-medium text-ink">
                      {m.title} <Badge>{KIND[m.kind] ?? m.kind}</Badge>
                    </p>
                    <p className="truncate text-xs text-subtle">
                      {m.lectureId ? `Lesson: ${lessonTitle.get(m.lectureId) ?? "removed"}` : "Course files"}
                      {m.filename && ` · ${m.filename}`}
                      {m.sizeBytes ? ` · ${size(m.sizeBytes)}` : ""}
                      {m.url && ` · ${m.url}`}
                    </p>
                    {m.body && <p className="mt-1 line-clamp-3 whitespace-pre-line text-sm text-muted">{m.body}</p>}
                  </div>
                  {m.source !== "note" && (
                    <button type="button" onClick={() => open(m.id)} className="inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-brand hover:bg-brand-soft">
                      Open <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        ))}

      {tab === "lessons" &&
        (course.lessons.length === 0 ? (
          <Empty>No lessons yet.</Empty>
        ) : (
          <Card className="p-0">
            <ol className="divide-y divide-line-soft">
              {course.lessons.map((l, i) => (
                <li key={l.id} className="flex items-center gap-3 px-5 py-3 text-sm">
                  <span className="text-subtle">{i + 1}.</span>
                  <span className="flex-1 text-ink">{l.title}</span>
                  <Badge tone={l.published ? "green" : "amber"}>{l.published ? "Published" : "Not published"}</Badge>
                </li>
              ))}
            </ol>
          </Card>
        ))}

      {tab === "students" &&
        (course.students.length === 0 ? (
          <Empty>No students yet.</Empty>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-line-soft bg-white">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line-soft bg-panel/60 text-xs uppercase tracking-wide text-subtle">
                <tr>
                  <th className="px-4 py-3 font-medium">Student</th>
                  <th className="px-4 py-3 font-medium">Joined</th>
                  <th className="px-4 py-3 font-medium">Lessons finished</th>
                  <th className="px-4 py-3 font-medium">Last active</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {course.students.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-3">
                      <p className="font-medium text-ink">{s.name}</p>
                      <p className="text-xs text-subtle">{s.email}</p>
                    </td>
                    <td className="px-4 py-3 text-muted">{pkt(s.enrolledAt, false)}</td>
                    <td className="px-4 py-3 text-muted">{s.completed}</td>
                    <td className="px-4 py-3 text-muted">{s.lastActive ? timeAgo(s.lastActive) : "Not started"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
    </div>
  );
}
