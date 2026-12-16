"use client";

/**
 * Lessons of one course (HunarHubApp `CourseLessons` + `LessonEditor`, captions come in phase 6):
 * add many videos at once (each becomes a draft lesson; the desktop app uploads 2 at a time and
 * resumes after a restart), watch the processing, preview, publish or hide, rename, reorder, replace
 * the video, delete (restorable for a few days) and restore.
 */
import { ArrowDown, ArrowUp, Captions, Eye, EyeOff, Pencil, Play, Plus, RefreshCw, RotateCcw, Trash2, Upload, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Button, Card } from "@/components/common/ui";
import { Badge, Dialog, Empty, Spinner, TextArea, TextField, pkt } from "@/components/common/kit";
import LessonPlayer from "@/components/Video/LessonPlayer";
import { errorCode, errorMessage, fieldErrors } from "@/lib/api";
import { fileSize, plural } from "@/lib/courses";
import { useApi } from "@/lib/useApi";
import { lessonsService } from "@/services/lessonsService";
import type { LessonUpload, PickedFile } from "@/types";
import type { TeacherLesson } from "@/types/lessons";

type Notice = { tone: "success" | "error" | "info"; text: string } | null;
const WAITING = ["uploaded", "encoding", "extracting", "transcribing", "generating_signs"];
const titleFrom = (name: string) => name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 200) || "New lesson";
const minutes = (sec: number | null) => (sec ? `${Math.max(1, Math.round(sec / 60))} min` : "");

/** Plain words for where a lesson stands. */
function statusOf(l: TeacherLesson, upload?: LessonUpload): { label: string; tone: "green" | "blue" | "amber" | "red" | "grey" } {
  if (upload && upload.state !== "done") {
    if (upload.state === "failed") return { label: "Upload stopped", tone: "red" };
    if (upload.state === "paused") return { label: "Upload paused", tone: "amber" };
    return { label: upload.replace ? "New video uploading" : "Uploading", tone: "blue" };
  }
  if (l.status === "failed") return { label: "Could not be prepared", tone: "red" };
  if (l.upload?.status === "uploading") return { label: l.playable ? "New video not sent yet" : "Video not sent yet", tone: "amber" };
  if (l.status === "uploaded" || (l.upload?.status === "uploaded" && !l.playable)) return { label: "Waiting to be prepared", tone: "blue" };
  if (l.status === "encoding") return { label: `Preparing the video (${l.progress}%)`, tone: "blue" };
  if (l.status === "extracting") return { label: "Extracting sound", tone: "blue" };
  if (l.status === "transcribing") return { label: "Making captions", tone: "blue" };
  if (l.status === "generating_signs") return { label: "Building signs", tone: "blue" };
  if (l.status === "needs_review") return { label: "Check captions", tone: "amber" };
  if (l.upload?.status === "uploaded") return { label: "New video being prepared", tone: "blue" };
  if (l.published) return { label: "Published", tone: "green" };
  return l.playable ? { label: "Ready, not published", tone: "grey" } : { label: "No video", tone: "amber" };
}

const UPLOAD_ERRORS: Record<string, string> = {
  offline: "The connection dropped. Try again when you are online; the parts already sent are kept.",
  server: "The server did not accept the video. Try again.",
  file_moved: "The video file was moved or changed on this computer. Replace the video to choose it again.",
  gone: "This lesson no longer exists.",
};

export default function CourseLessons({ courseId, onChanged }: { courseId: string; onChanged: () => void }) {
  const { data, error, reload, setData } = useApi(() => lessonsService.list(courseId), courseId);
  const [uploads, setUploads] = useState<LessonUpload[]>([]);
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState("");
  const [adding, setAdding] = useState<PickedFile[] | null>(null);
  const [editing, setEditing] = useState<TeacherLesson | null>(null);
  const [watching, setWatching] = useState<TeacherLesson | null>(null);
  const [deleting, setDeleting] = useState<TeacherLesson | null>(null);

  // Uploads run in the desktop app; it tells us as bytes go out
  useEffect(() => {
    void lessonsService.uploads().then(setUploads);
    return lessonsService.onUploads(setUploads);
  }, []);
  const mine = useMemo(() => uploads.filter((u) => u.courseId === courseId || data?.lessons.some((l) => l.id === u.lessonId)), [uploads, courseId, data]);
  const uploadOf = useCallback((id: string) => mine.find((u) => u.lessonId === id), [mine]);

  // A finished upload or a lesson being prepared: look again every few seconds
  const doneCount = mine.filter((u) => u.state === "done").length;
  useEffect(() => {
    if (doneCount) reload();
  }, [doneCount, reload]);
  const working = Boolean(data?.lessons.some((l) => WAITING.includes(l.status) || l.upload?.status === "uploaded"));
  useEffect(() => {
    if (!working) return;
    const timer = window.setInterval(reload, 4000);
    return () => window.clearInterval(timer);
  }, [working, reload]);

  const act = async (name: string, run: () => Promise<unknown>, done?: string) => {
    setBusy(name);
    setNotice(null);
    try {
      await run();
      if (done) setNotice({ tone: "success", text: done });
      reload();
      onChanged();
    } catch (e) {
      setNotice({ tone: "error", text: errorMessage(e) });
    } finally {
      setBusy("");
    }
  };

  const choose = async () => {
    setNotice(null);
    const files = await lessonsService.pickVideos(true);
    if (files.length) setAdding(files);
  };

  const move = (index: number, by: -1 | 1) => {
    if (!data) return;
    const ids = data.lessons.map((l) => l.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(index + by, 0, moved!);
    setData((d) => ({ ...d, lessons: ids.map((id, order) => ({ ...d.lessons.find((l) => l.id === id)!, order })) }));
    void lessonsService.reorder(courseId, ids).catch((e) => {
      setNotice({ tone: "error", text: errorMessage(e) });
      reload();
    });
  };

  const replace = async (lesson: TeacherLesson) => {
    const [file] = await lessonsService.pickVideos(false);
    if (!file) return;
    await act(`replace-${lesson.id}`, () => lessonsService.replaceVideo({ lessonId: lesson.id, courseId, title: lesson.title, token: file.token }), "The new video is uploading. Students keep seeing the old one until it is ready.");
  };

  if (error && !data) return <Alert tone="error">{error}</Alert>;
  if (!data) return <Spinner />;

  const paused = mine.filter((u) => u.state === "paused").length;

  return (
    <div className="space-y-6">
      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
      {!data.videoReady && <Alert tone="info">Lesson videos are not set up on the server yet, so videos cannot be added. Ask the EduPercept admins.</Alert>}
      {paused > 0 && (
        <Alert tone="info">
          <span className="flex flex-wrap items-center gap-3">
            {plural(paused, "video")} stopped uploading when the app closed.
            <Button variant="outline" className="h-8 px-3" onClick={() => void lessonsService.retryUpload().then(setUploads)}>
              <Upload className="h-4 w-4" aria-hidden="true" /> Resume uploads
            </Button>
          </span>
        </Alert>
      )}

      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-ink">Lessons</h2>
            <p className="text-sm text-muted">One video per lesson. Students see a lesson after you publish it.</p>
          </div>
          <Button onClick={choose} disabled={!data.videoReady}>
            <Plus className="h-4 w-4" aria-hidden="true" /> Add lessons
          </Button>
        </div>

        {data.lessons.length === 0 ? (
          <Empty>No lessons yet. Choose one or more videos with “Add lessons”; each video becomes a lesson.</Empty>
        ) : (
          <ol className="divide-y divide-line-soft">
            {data.lessons.map((l, i) => {
              const upload = uploadOf(l.id);
              const status = statusOf(l, upload);
              const sending = upload && ["queued", "uploading", "finishing"].includes(upload.state);
              const percent = upload ? Math.min(100, Math.floor((upload.sentBytes / Math.max(1, upload.sizeBytes)) * 100)) : l.progress;
              return (
                <li key={l.id} className="flex flex-wrap items-center gap-3 py-3">
                  <div className="flex flex-col">
                    <button type="button" className="rounded p-1 text-subtle hover:bg-panel hover:text-ink disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${l.title} up`}>
                      <ArrowUp className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button type="button" className="rounded p-1 text-subtle hover:bg-panel hover:text-ink disabled:opacity-30" disabled={i === data.lessons.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${l.title} down`}>
                      <ArrowDown className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="min-w-[220px] flex-1">
                    <p className="font-medium text-ink">
                      {i + 1}. {l.title}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-subtle">
                      <Badge tone={status.tone}>{status.label}</Badge>
                      {minutes(l.durationSec) && <span>{minutes(l.durationSec)}</span>}
                      {upload && <span>{fileSize(upload.sentBytes)} of {fileSize(upload.sizeBytes)}</span>}
                    </div>
                    {(sending || ["encoding", "extracting", "transcribing", "generating_signs"].includes(l.status)) && (
                      <div className="mt-2 h-1.5 max-w-sm overflow-hidden rounded-full bg-panel" role="progressbar" aria-label={`${l.title}: ${status.label}`} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
                        <div className="h-full rounded-full bg-brand transition-[width]" style={{ width: `${percent}%` }} />
                      </div>
                    )}
                    {upload?.state === "failed" && <p className="mt-1 text-xs text-danger">{UPLOAD_ERRORS[upload.error ?? ""] ?? UPLOAD_ERRORS.server}</p>}
                    {l.status === "failed" && l.error && <p className="mt-1 text-xs text-danger">{l.error}</p>}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {sending && (
                      <Button variant="outline" className="h-9 px-3" busy={busy === `stop-${l.id}`} onClick={() => act(`stop-${l.id}`, () => lessonsService.cancelUpload(l.id), l.playable ? "Upload stopped. The lesson keeps its video." : "Upload stopped. The lesson was removed.")}>
                        <X className="h-4 w-4" aria-hidden="true" /> Stop
                      </Button>
                    )}
                    {upload?.state === "failed" && upload.error !== "file_moved" && upload.error !== "gone" && (
                      <Button variant="outline" className="h-9 px-3" onClick={() => void lessonsService.retryUpload(l.id).then(setUploads)}>
                        <RefreshCw className="h-4 w-4" aria-hidden="true" /> Try again
                      </Button>
                    )}
                    {l.status === "failed" && (l.upload?.status === "uploaded" || l.playable) && (
                      <Button variant="outline" className="h-9 px-3" busy={busy === `retry-${l.id}`} onClick={() => act(`retry-${l.id}`, () => lessonsService.retry(l.id), "Trying again.")}>
                        <RefreshCw className="h-4 w-4" aria-hidden="true" /> Try again
                      </Button>
                    )}
                    <Link href={`/lessons/${l.id}`} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line bg-white px-3 text-sm font-medium text-ink hover:bg-panel">
                      <Captions className="h-4 w-4" aria-hidden="true" /> Captions &amp; details
                    </Link>
                    {l.playable && (
                      <Button variant="outline" className="h-9 px-3" onClick={() => setWatching(l)}>
                        <Play className="h-4 w-4" aria-hidden="true" /> Watch
                      </Button>
                    )}
                    {l.playable && (
                      <Button
                        variant="outline"
                        className="h-9 px-3"
                        busy={busy === `pub-${l.id}`}
                        onClick={() => act(`pub-${l.id}`, () => lessonsService.update(l.id, { published: !l.published }), l.published ? `${l.title} is hidden from students.` : `${l.title} is published.`)}
                      >
                        {l.published ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                        {l.published ? "Hide" : "Publish"}
                      </Button>
                    )}
                    <Button variant="outline" className="h-9 px-3" onClick={() => setEditing(l)} aria-label={`Edit ${l.title}`}>
                      <Pencil className="h-4 w-4" aria-hidden="true" /> Edit
                    </Button>
                    {!sending && l.status !== "encoding" && (
                      <Button variant="outline" className="h-9 px-3" busy={busy === `replace-${l.id}`} onClick={() => replace(l)} disabled={!data.videoReady}>
                        <Upload className="h-4 w-4" aria-hidden="true" /> {l.playable ? "Replace video" : "Choose video"}
                      </Button>
                    )}
                    {l.status !== "encoding" && (
                      <button type="button" onClick={() => setDeleting(l)} className="rounded-md p-2 text-subtle hover:bg-danger-soft hover:text-danger" aria-label={`Delete ${l.title}`}>
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </Card>

      {data.deleted.length > 0 && (
        <Card title="Deleted lessons">
          <p className="mb-3 text-sm text-muted">You can bring these back until they are removed for good.</p>
          <ul className="divide-y divide-line-soft">
            {data.deleted.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
                <span>
                  <span className="font-medium text-ink">{d.title}</span>
                  <span className="block text-xs text-subtle">Removed for good on {pkt(d.purgeAt, false)}</span>
                </span>
                <Button variant="outline" className="h-9 px-3" busy={busy === `restore-${d.id}`} onClick={() => act(`restore-${d.id}`, () => lessonsService.restore(d.id), `${d.title} is back. Publish it again when you are ready.`)}>
                  <RotateCcw className="h-4 w-4" aria-hidden="true" /> Bring back
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {adding && (
        <AddLessons
          files={adding}
          onClose={() => setAdding(null)}
          onStart={async (videos) => {
            const made = await lessonsService.startUploads(courseId, videos);
            setAdding(null);
            setNotice({ tone: "success", text: made.lessons.length === 1 ? "Lesson added. Its video is uploading; you can keep working." : `${made.lessons.length} lessons added. Their videos are uploading; you can keep working.` });
            reload();
            onChanged();
          }}
        />
      )}
      <EditLesson lesson={editing} onClose={() => setEditing(null)} onSaved={() => (setEditing(null), setNotice({ tone: "success", text: "Saved." }), reload())} />
      <Dialog open={Boolean(watching)} onClose={() => setWatching(null)} title={watching ? `Preview: ${watching.title}` : "Preview"} wide>
        {watching && <LessonPlayer title={watching.title} start={() => lessonsService.playSession(watching.id)} />}
        <p className="mt-3 text-xs text-subtle">This is what students see, with your name in the moving mark.</p>
      </Dialog>
      <Dialog open={Boolean(deleting)} onClose={() => setDeleting(null)} title="Delete this lesson?">
        <p className="text-sm text-muted">
          {deleting?.playable
            ? "Students stop seeing it at once. You can bring it back for a few days; after that the video is removed for good."
            : "This lesson has no video yet, so it is removed at once."}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" onClick={() => setDeleting(null)}>
            Cancel
          </Button>
          <button
            type="button"
            className="flex h-11 items-center rounded-md bg-danger px-5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-60"
            disabled={busy === "delete"}
            onClick={() => {
              const l = deleting!;
              setDeleting(null);
              void act("delete", () => lessonsService.remove(l.id), l.playable ? `${l.title} deleted. You can bring it back below.` : `${l.title} removed.`);
            }}
          >
            Delete lesson
          </button>
        </div>
      </Dialog>
    </div>
  );
}

/** Name the chosen videos before they upload (one lesson each). */
function AddLessons({ files, onClose, onStart }: { files: PickedFile[]; onClose: () => void; onStart: (videos: { token: string; title: string }[]) => Promise<void> }) {
  const [rows, setRows] = useState(() => files.map((f) => ({ ...f, title: titleFrom(f.name) })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});

  const submit = async () => {
    setBusy(true);
    setError("");
    setFields({});
    try {
      await onStart(rows.map((r) => ({ token: r.token, title: r.title.trim() })));
    } catch (e) {
      setFields(fieldErrors(e));
      setError(errorCode(e) === "FILE_NOT_CHOSEN" ? "Choose the videos again." : errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={onClose} title={rows.length === 1 ? "Add a lesson" : `Add ${rows.length} lessons`} wide>
      <p className="mb-4 text-sm text-muted">Each video becomes a lesson in this order. Give each a clear name; you can change it later.</p>
      {error && (
        <div className="mb-3">
          <Alert tone="error">{error}</Alert>
        </div>
      )}
      <ol className="space-y-3">
        {rows.map((r, i) => (
          <li key={r.token} className="flex items-end gap-2">
            <div className="flex-1">
              <TextField
                label={`Lesson ${i + 1} name`}
                hint={`${r.name} · ${fileSize(r.size)}`}
                value={r.title}
                maxLength={200}
                error={fields[`videos.${i}.title`]}
                onChange={(e) => setRows((list) => list.map((x) => (x.token === r.token ? { ...x, title: e.target.value } : x)))}
              />
            </div>
            {rows.length > 1 && (
              <button type="button" className="mb-6 rounded p-2 text-subtle hover:bg-panel hover:text-ink" onClick={() => setRows((list) => list.filter((x) => x.token !== r.token))} aria-label={`Leave out ${r.name}`}>
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </li>
        ))}
      </ol>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={submit} busy={busy} busyLabel="Adding..." disabled={rows.some((r) => r.title.trim().length < 3)}>
          <Upload className="h-4 w-4" aria-hidden="true" /> Start uploading
        </Button>
      </div>
    </Dialog>
  );
}

function EditLesson({ lesson, onClose, onSaved }: { lesson: TeacherLesson | null; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  useEffect(() => {
    setTitle(lesson?.title ?? "");
    setDescription(lesson?.description ?? "");
    setError("");
    setFields({});
  }, [lesson]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lesson) return;
    setBusy(true);
    try {
      await lessonsService.update(lesson.id, { title: title.trim(), description: description.trim() });
      onSaved();
    } catch (err) {
      setFields(fieldErrors(err));
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={Boolean(lesson)} onClose={onClose} title="Edit lesson">
      <form onSubmit={save} className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        <TextField label="Name" value={title} maxLength={200} required onChange={(e) => setTitle(e.target.value)} error={fields.title} />
        <TextArea label="What this lesson covers (optional)" value={description} maxLength={2000} onChange={(e) => setDescription(e.target.value)} error={fields.description} className="min-h-24" />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" busy={busy} busyLabel="Saving...">
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
