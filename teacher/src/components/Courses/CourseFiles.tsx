"use client";

import { ExternalLink, FileUp, Link2, NotebookPen, Pencil, RefreshCw, Trash2, X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Alert, Button, Card } from "@/components/common/ui";
import { Badge, Dialog, Empty, SelectField, TextArea, TextField, pkt } from "@/components/common/kit";
import { desktopBridge, errorMessage, fieldErrors } from "@/lib/api";
import { KIND_LABEL, fileSize } from "@/lib/courses";
import { teachingService } from "@/services/teachingService";
import type { Lesson, Material } from "@/types/courses";
import type { PickedFile } from "@/types";
import type { TeacherCourse } from "@/types/teacher";

type Adding = "file" | "link" | "note" | null;

/** Upload progress of one token (0-100), from the desktop app. */
function useProgress(token: string | null) {
  const [progress, setProgress] = useState<{ percent: number; phase: string } | null>(null);
  useEffect(() => {
    setProgress(null);
    if (!token) return;
    return desktopBridge()?.onUploadProgress((p) => p.token === token && setProgress({ percent: p.percent, phase: p.phase }));
  }, [token]);
  return progress;
}

/** "Course files" (lectureId null) or one lesson. */
function PlaceField({ lessons, value, onChange }: { lessons: Lesson[]; value: string; onChange: (v: string) => void }) {
  return (
    <SelectField label="Where it belongs" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Whole course (course files)</option>
      {lessons.map((l) => (
        <option key={l.id} value={l.id}>
          Lesson: {l.title}
        </option>
      ))}
    </SelectField>
  );
}

export default function CourseFiles({ course, onChanged }: { course: TeacherCourse; onChanged: () => void }) {
  const [adding, setAdding] = useState<Adding>(null);
  const [editing, setEditing] = useState<Material | null>(null);
  const [replacing, setReplacing] = useState<Material | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const lessonTitle = new Map(course.lessons.map((l) => [l.id, l.title]));

  const done = (text: string) => {
    setAdding(null);
    setEditing(null);
    setReplacing(null);
    setNotice({ tone: "success", text });
    onChanged();
  };

  async function open(m: Material) {
    setNotice(null);
    try {
      await teachingService.openMaterial(m.id);
    } catch (e) {
      setNotice({ tone: "error", text: errorMessage(e) });
    }
  }

  async function remove(m: Material) {
    if (!window.confirm(`Delete “${m.title}”? Students will no longer see it.`)) return;
    try {
      await teachingService.removeMaterial(m.id);
      done(`“${m.title}” deleted.`);
    } catch (e) {
      setNotice({ tone: "error", text: errorMessage(e) });
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setAdding("file")}>
          <FileUp className="h-4 w-4" aria-hidden="true" /> Upload a file
        </Button>
        <Button variant="outline" onClick={() => setAdding("link")}>
          <Link2 className="h-4 w-4" aria-hidden="true" /> Add a link
        </Button>
        <Button variant="outline" onClick={() => setAdding("note")}>
          <NotebookPen className="h-4 w-4" aria-hidden="true" /> Write a note
        </Button>
      </div>
      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}

      {course.materials.length === 0 ? (
        <Empty>No files yet. Add documents, slides, pictures, audio, links or notes for your students.</Empty>
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-line-soft">
            {course.materials.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-3 px-5 py-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-ink">{m.title}</span>
                    <Badge tone={m.source === "file" ? "blue" : m.source === "link" ? "amber" : "green"}>{KIND_LABEL[m.kind]}</Badge>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-subtle">
                    {m.lectureId ? `Lesson: ${lessonTitle.get(m.lectureId) ?? "removed lesson"}` : "Course files"}
                    {m.filename && ` · ${m.filename}`}
                    {m.sizeBytes ? ` · ${fileSize(m.sizeBytes)}` : ""}
                    {m.url && ` · ${m.url}`}
                    {m.createdAt && ` · added ${pkt(m.createdAt, false)}`}
                  </p>
                  {m.body && <p className="mt-1 line-clamp-2 text-sm text-muted">{m.body}</p>}
                </div>
                <div className="flex items-center gap-1">
                  {m.source !== "note" && (
                    <IconButton label={`Open ${m.title}`} onClick={() => open(m)}>
                      <ExternalLink className="h-4 w-4" />
                    </IconButton>
                  )}
                  {m.source === "file" && (
                    <IconButton label={`Replace the file of ${m.title}`} onClick={() => setReplacing(m)}>
                      <RefreshCw className="h-4 w-4" />
                    </IconButton>
                  )}
                  <IconButton label={`Edit ${m.title}`} onClick={() => setEditing(m)}>
                    <Pencil className="h-4 w-4" />
                  </IconButton>
                  <IconButton label={`Delete ${m.title}`} onClick={() => remove(m)} danger>
                    <Trash2 className="h-4 w-4" />
                  </IconButton>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Dialog open={adding === "file"} onClose={() => setAdding(null)} title="Upload a file">
        <UploadForm course={course} onDone={(m) => done(`“${m.title}” added.`)} onCancel={() => setAdding(null)} />
      </Dialog>
      <Dialog open={adding === "link" || adding === "note"} onClose={() => setAdding(null)} title={adding === "link" ? "Add a link" : "Write a note"}>
        {adding && adding !== "file" && <TextMaterialForm kind={adding} course={course} onDone={(m) => done(`“${m.title}” added.`)} onCancel={() => setAdding(null)} />}
      </Dialog>
      <Dialog open={Boolean(editing)} onClose={() => setEditing(null)} title="Edit">
        {editing && <TextMaterialForm kind={editing.source === "file" ? "file" : editing.source === "link" ? "link" : "note"} course={course} material={editing} onDone={() => done("Saved.")} onCancel={() => setEditing(null)} />}
      </Dialog>
      <Dialog open={Boolean(replacing)} onClose={() => setReplacing(null)} title="Replace the file">
        {replacing && <UploadForm course={course} material={replacing} onDone={(m) => done(`The file of “${m.title}” was replaced.`)} onCancel={() => setReplacing(null)} />}
      </Dialog>
    </div>
  );
}

function IconButton({ label, onClick, danger, children }: { label: string; onClick: () => void; danger?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`flex h-9 w-9 items-center justify-center rounded-md text-subtle hover:bg-panel ${danger ? "hover:text-danger" : "hover:text-ink"}`}
    >
      {children}
    </button>
  );
}

/** New file, or (with `material`) a new file for an existing one. The desktop app sends the bytes. */
function UploadForm({ course, material, onDone, onCancel }: { course: TeacherCourse; material?: Material; onDone: (m: Material) => void; onCancel: () => void }) {
  const [file, setFile] = useState<PickedFile | null>(null);
  const [title, setTitle] = useState(material?.title ?? "");
  const [place, setPlace] = useState(material?.lectureId ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const progress = useProgress(busy ? (file?.token ?? null) : null);

  async function choose() {
    setError("");
    try {
      const picked = await teachingService.pickFile();
      if (!picked) return;
      setFile(picked);
      if (!title) setTitle(picked.name.replace(/\.[^.]+$/, "").slice(0, 200));
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found: Record<string, string> = {};
    if (!file) found.file = "Choose a file.";
    if (!material && title.trim().length < 3) found.title = "Use at least 3 characters.";
    setErrors(found);
    setError("");
    if (Object.keys(found).length || !file) return;
    setBusy(true);
    try {
      const saved = material
        ? await teachingService.replaceFile({ token: file.token, materialId: material.id })
        : await teachingService.uploadFile({ token: file.token, courseId: course.id, title: title.trim(), lectureId: place || null });
      onDone(saved);
    } catch (e) {
      setErrors(fieldErrors(e));
      setError(errorMessage(e));
      // The token is used up whatever happened: the file must be chosen again
      setFile(null);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {error && <Alert tone="error">{error}</Alert>}
      <div>
        <p className="mb-1.5 text-[13px] font-medium text-ink">File *</p>
        <div className={`flex items-center gap-3 rounded-md border px-3 py-2.5 ${errors.file ? "border-danger" : "border-line"}`}>
          <p className="min-w-0 flex-1 truncate text-sm text-ink">{file ? `${file.name} (${fileSize(file.size)})` : "No file chosen"}</p>
          <Button type="button" variant="outline" onClick={choose} disabled={busy} className="h-9 px-3">
            Choose file
          </Button>
        </div>
        {errors.file ? (
          <p className="mt-1.5 text-[13px] text-danger">{errors.file}</p>
        ) : (
          <p className="mt-1.5 text-xs text-subtle">PDF, Word, text, slides, spreadsheets, audio, video, pictures or zip.</p>
        )}
      </div>
      {!material && (
        <>
          <TextField label="Name students see" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} error={errors.title} />
          {course.lessons.length > 0 && <PlaceField lessons={course.lessons} value={place} onChange={setPlace} />}
        </>
      )}
      {material && <p className="text-sm text-muted">Students keep the old file until the new one has finished uploading.</p>}
      {busy && (
        <div>
          <div className="mb-1 flex justify-between text-xs text-muted">
            <span>{progress?.phase === "checking" ? "Checking the file..." : "Uploading..."}</span>
            <span>{progress?.percent ?? 0}%</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-panel" role="progressbar" aria-label="Upload" aria-valuenow={progress?.percent ?? 0} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full bg-brand transition-[width]" style={{ width: `${progress?.percent ?? 0}%` }} />
          </div>
        </div>
      )}
      <div className="flex gap-2">
        <Button type="submit" busy={busy} busyLabel="Uploading...">
          {material ? "Replace file" : "Upload"}
        </Button>
        {busy ? (
          <Button type="button" variant="outline" onClick={() => file && teachingService.cancelUpload(file.token)}>
            <X className="h-4 w-4" aria-hidden="true" /> Stop upload
          </Button>
        ) : (
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

/** Add a link or a note, or edit any material's name, place, link or note text. */
function TextMaterialForm({ kind, course, material, onDone, onCancel }: { kind: "file" | "link" | "note"; course: TeacherCourse; material?: Material; onDone: (m: Material) => void; onCancel: () => void }) {
  const [title, setTitle] = useState(material?.title ?? "");
  const [url, setUrl] = useState(material?.url ?? "https://");
  const [body, setBody] = useState(material?.body ?? "");
  const [place, setPlace] = useState(material?.lectureId ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found: Record<string, string> = {};
    if (title.trim().length < 3) found.title = "Use at least 3 characters.";
    if (kind === "link" && !/^https?:\/\/\S+\.\S+/.test(url.trim())) found.url = "Use a web address that starts with https://";
    if (kind === "note" && !body.trim()) found.body = "Write the note.";
    setErrors(found);
    setError("");
    if (Object.keys(found).length) return;
    setBusy(true);
    const lectureId = place || null;
    try {
      const saved = material
        ? await teachingService.updateMaterial(material.id, { title: title.trim(), lectureId, ...(kind === "link" ? { url: url.trim() } : {}), ...(kind === "note" ? { body: body.trim() } : {}) })
        : kind === "link"
          ? await teachingService.addLink(course.id, { title: title.trim(), url: url.trim(), lectureId })
          : await teachingService.addNote(course.id, { title: title.trim(), body: body.trim(), lectureId });
      onDone(saved);
    } catch (e) {
      setErrors(fieldErrors(e));
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {error && <Alert tone="error">{error}</Alert>}
      <TextField label="Name students see" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} error={errors.title} />
      {kind === "link" && <TextField label="Web address" required type="url" maxLength={2000} value={url} onChange={(e) => setUrl(e.target.value)} error={errors.url} />}
      {kind === "note" && (
        <TextArea label="Note" required maxLength={20000} value={body} onChange={(e) => setBody(e.target.value)} error={errors.body} className="min-h-48" hint="Students can read it in the app." />
      )}
      {course.lessons.length > 0 && <PlaceField lessons={course.lessons} value={place} onChange={setPlace} />}
      <div className="flex gap-2">
        <Button type="submit" busy={busy} busyLabel="Saving...">
          {material ? "Save" : kind === "link" ? "Add link" : "Add note"}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
