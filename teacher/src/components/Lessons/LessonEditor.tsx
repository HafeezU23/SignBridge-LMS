"use client";

/**
 * One lesson for its teacher (port of HunarHubApp `LessonEditor.tsx`):
 * 4-step pipeline status, video preview + PSL sign preview side-by-side, line-by-line caption
 * editor (clicking a timestamp jumps the video), "Captions look right", "Save captions",
 * publish (or "Publish without checking the captions"), details, and retry.
 */
import { ArrowLeft, Camera, Check, CheckCircle2, Hand, RotateCcw, Save, Trash2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Button, Card } from "@/components/common/ui";
import { Badge, Checkbox, Spinner, TextArea, TextField } from "@/components/common/kit";
import SignRecorderDialog from "@/components/Lessons/SignRecorderDialog";
import LessonPlayer from "@/components/Video/LessonPlayer";
import { SignWindow } from "@/components/Video/SignWindow";
import { errorMessage, fieldErrors } from "@/lib/api";
import { fileSize } from "@/lib/courses";
import { useLessonSigns } from "@/lib/signs";
import { lessonsService } from "@/services/lessonsService";
import type { CaptionLine, SignContributionItem, TeacherLessonDetail } from "@/types/lessons";

const STEPS = ["Uploaded", "Captions made", "Captions checked", "Published"];
const BUSY_STATUSES = new Set(["uploading", "uploaded", "encoding", "extracting", "transcribing", "generating_signs"]);

function clock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

const STATUS_BADGE: Record<string, { label: string; tone: "green" | "blue" | "amber" | "red" | "grey" }> = {
  uploading: { label: "Uploading", tone: "blue" },
  uploaded: { label: "Waiting to be prepared", tone: "blue" },
  encoding: { label: "Preparing video", tone: "blue" },
  extracting: { label: "Extracting sound", tone: "blue" },
  transcribing: { label: "Making captions", tone: "blue" },
  generating_signs: { label: "Building signs", tone: "blue" },
  needs_review: { label: "Check captions", tone: "amber" },
  ready: { label: "Ready", tone: "green" },
  failed: { label: "Failed", tone: "red" },
};

export default function LessonEditor({ id }: { id: string }) {
  const [data, setData] = useState<TeacherLessonDetail | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [lines, setLines] = useState<CaptionLine[]>([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState("");
  const [skipReview, setSkipReview] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [currentTime, setCurrentTime] = useState(0);
  const [seekTo, setSeekTo] = useState<{ sec: number; seq: number } | null>(null);
  const [signsRefresh, setSignsRefresh] = useState(0);
  const [recordWord, setRecordWord] = useState<string | null>(null);
  const [customWord, setCustomWord] = useState("");
  const [letterChoice, setLetterChoice] = useState("a");
  const [recordings, setRecordings] = useState<SignContributionItem[]>([]);

  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;

  const apply = useCallback((detail: TeacherLessonDetail, keepEdits = false) => {
    setData(detail);
    if (!keepEdits) {
      setLines(detail.captions);
      setDirty(false);
      setTitle(detail.lesson.title);
      setDescription(detail.lesson.description);
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const detail = await lessonsService.detail(id);
      apply(detail, dirtyRef.current);
      setError("");
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [id, apply]);

  useEffect(() => {
    void load();
  }, [load]);

  const processing = Boolean(data && BUSY_STATUSES.has(data.lesson.status));
  useEffect(() => {
    if (!processing) return;
    const timer = window.setInterval(() => void load(), 4000);
    return () => window.clearInterval(timer);
  }, [processing, load]);

  const signs = useLessonSigns(data?.lesson.playable ? id : null, signsRefresh);
  const start = useCallback(() => lessonsService.playSession(id), [id]);

  const loadRecordings = useCallback(async () => {
    try {
      const res = await lessonsService.mySignRecordings();
      setRecordings(res.items);
    } catch {
      // Optional list for badge display
    }
  }, []);

  useEffect(() => {
    void loadRecordings();
  }, [loadRecordings, signsRefresh]);

  const gestureWords = useMemo(() => {
    if (!signs?.items.length) return [];
    const byWord = new Map<string, { word: string; start: number; provider: string | null; kind: "sign" | "spelled" | "text"; count: number }>();
    for (const item of signs.items) {
      const prev = byWord.get(item.word);
      if (!prev) {
        byWord.set(item.word, { word: item.word, start: item.start, provider: item.provider, kind: item.kind, count: 1 });
      } else {
        prev.count += 1;
      }
    }
    return [...byWord.values()];
  }, [signs]);

  const lessonRecordings = useMemo(() => recordings.filter((r) => r.lectureId === id), [recordings, id]);

  async function runAction(name: string, work: () => Promise<TeacherLessonDetail | void>, done: string, refreshSigns = false) {
    setBusy(name);
    setError("");
    setMessage("");
    setFields({});
    try {
      const result = await work();
      if (result) apply(result);
      else await load();
      if (refreshSigns) setSignsRefresh((k) => k + 1);
      setMessage(done);
    } catch (e) {
      setFields(fieldErrors(e));
      setError(errorMessage(e));
    } finally {
      setBusy("");
    }
  }

  if (error && !data) {
    return (
      <div className="space-y-4">
        <Link href="/courses" className="inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to my courses
        </Link>
        <Alert tone="error">{error}</Alert>
      </div>
    );
  }
  if (!data) return <Spinner />;

  const { lesson } = data;
  const status = STATUS_BADGE[lesson.status] ?? { label: lesson.status, tone: "grey" as const };
  const hasCaptions = data.captions.length > 0;
  const step = lesson.published ? 4 : data.captionsReviewed ? 3 : hasCaptions ? 2 : 1;

  return (
    <div className="mx-auto max-w-[1400px] space-y-6">
      <Link href={`/courses/${lesson.courseId}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> {data.courseTitle || "Back to the course"}
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-ink">{lesson.title}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
            <Badge tone={status.tone}>
              {status.label}
              {processing && lesson.progress > 0 ? ` · ${lesson.progress}%` : ""}
            </Badge>
            <Badge tone={lesson.published ? "green" : "grey"}>{lesson.published ? "Published" : "Not published"}</Badge>
            {lesson.sizeBytes ? <span className="text-muted">{fileSize(lesson.sizeBytes)}</span> : null}
          </div>
        </div>
      </div>

      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Lesson steps">
        {STEPS.map((label, i) => (
          <li key={label} className={`rounded-lg border px-3 py-2 text-[13px] ${i < step ? "border-brand bg-brand-soft font-semibold text-brand" : "border-line-soft bg-white text-muted"}`}>
            <span className="sr-only">{i < step ? "Done: " : "Not yet: "}</span>
            {i + 1}. {label}
          </li>
        ))}
      </ol>

      {error && <Alert tone="error">{error}</Alert>}
      {message && <Alert tone="success">{message}</Alert>}
      {lesson.status === "failed" && (
        <Alert tone="error">
          Processing failed{lesson.error ? `: ${lesson.error}` : "."} You can try again below.
        </Alert>
      )}

      <div className="grid gap-6 min-[1180px]:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6">
          {lesson.playable ? (
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px] lg:items-stretch">
              <LessonPlayer title={lesson.title} start={start} seekTo={seekTo} onTimeChange={setCurrentTime} />
              <SignWindow currentTime={currentTime} signs={signs} />
            </div>
          ) : (
            <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line bg-white px-6 text-center" role="status">
              <p className="text-sm font-semibold text-ink">{status.label}</p>
              <p className="max-w-md text-[13px] text-muted">
                The video appears here once it has uploaded and EduPercept has prepared it. You can change the lesson name and description meanwhile.
              </p>
            </div>
          )}

          <Card>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-ink">
                Captions{" "}
                {data.captionsVersion ? (
                  <span className="text-xs font-normal text-muted">
                    (version {data.captionsVersion}
                    {data.captionsSource === "teacher_edited" ? ", corrected by you" : ""})
                  </span>
                ) : null}
              </h2>
              {lines.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {!data.captionsReviewed && !dirty && (
                    <Button
                      type="button"
                      variant="outline"
                      busy={busy === "approve"}
                      onClick={() => void runAction("approve", () => lessonsService.approveCaptions(id), "Captions marked as checked.")}
                      className="h-9 px-3"
                    >
                      <Check className="h-4 w-4" aria-hidden="true" /> Captions look right
                    </Button>
                  )}
                  <Button
                    type="button"
                    disabled={!dirty}
                    busy={busy === "captions"}
                    onClick={() =>
                      void runAction(
                        "captions",
                        () => lessonsService.saveCaptions(id, lines),
                        "Captions saved and signs updated.",
                        true
                      )
                    }
                    className="h-9 px-3"
                  >
                    <Save className="h-4 w-4" aria-hidden="true" /> Save captions
                  </Button>
                </div>
              )}
            </div>
            {!lines.length ? (
              <p className="text-sm text-muted">
                {processing ? "Captions appear here once they are made. This page checks again automatically." : "No captions yet."}
              </p>
            ) : (
              <>
                <p className="mb-3 text-[13px] text-muted">Read each line and correct any wrong words. Click a time to play that part.</p>
                <ol className="max-h-[500px] space-y-2 overflow-y-auto pr-1">
                  {lines.map((line, i) => (
                    <li key={`${line.start}-${i}`} className="flex gap-3">
                      <button
                        type="button"
                        onClick={() => setSeekTo((prev) => ({ sec: line.start, seq: (prev?.seq ?? 0) + 1 }))}
                        className="mt-1 h-8 shrink-0 rounded-md bg-panel px-2 font-mono text-xs text-brand hover:bg-brand-soft"
                        aria-label={`Play from ${clock(line.start)}`}
                      >
                        {clock(line.start)}
                      </button>
                      <label className="sr-only" htmlFor={`line-${i}`}>
                        Caption line {i + 1}
                      </label>
                      <textarea
                        id={`line-${i}`}
                        rows={2}
                        value={line.text}
                        maxLength={1000}
                        onChange={(e) => {
                          const text = e.target.value;
                          setLines((all) => all.map((l, j) => (j === i ? { ...l, text } : l)));
                          setDirty(true);
                        }}
                        className="min-w-0 flex-1 rounded-md border border-line px-3 py-1.5 text-sm text-ink outline-none focus:border-brand"
                      />
                    </li>
                  ))}
                </ol>
              </>
            )}
          </Card>

          {(lines.length > 0 || (signs && signs.items.length > 0)) && (
            <Card>
              <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
                    <Hand className="h-4 w-4 text-brand" aria-hidden="true" /> Lesson gestures &amp; avatar signs
                  </h2>
                  <p className="mt-0.5 text-[13px] text-muted">
                    Review the generated PSL avatar gestures above. If any word or letter does not sign right, record your own avatar sign (raw
                    camera video stays private and is never saved).
                  </p>
                </div>
                <Button
                  type="button"
                  busy={busy === "complete-gestures"}
                  busyLabel="Applying gestures..."
                  onClick={() =>
                    void runAction(
                      "complete-gestures",
                      async () => {
                        await lessonsService.completeGestureEditing(id);
                      },
                      "Gesture editing completed. Updated avatar signs are active on this lesson and saved to help train future PSL models.",
                      true
                    )
                  }
                  className="h-9 px-3.5"
                >
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Complete gesture editing
                </Button>
              </div>

              <div className="mb-4 flex flex-wrap items-end gap-2 rounded-lg border border-line-soft bg-panel/60 p-3">
                <form
                  className="flex flex-1 flex-wrap items-end gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const trimmed = customWord.trim().toLowerCase();
                    if (!trimmed) return;
                    setRecordWord(trimmed);
                    setCustomWord("");
                  }}
                >
                  <div className="min-w-[180px] flex-1">
                    <label htmlFor="custom-sign-word" className="mb-1 block text-xs font-medium text-ink">
                      Record a word or phrase
                    </label>
                    <input
                      id="custom-sign-word"
                      type="text"
                      value={customWord}
                      onChange={(e) => setCustomWord(e.target.value)}
                      placeholder="Type any word..."
                      maxLength={80}
                      className="h-9 w-full rounded-md border border-line bg-white px-3 text-sm text-ink outline-none focus:border-brand"
                    />
                  </div>
                  <Button type="submit" variant="outline" disabled={!customWord.trim()} className="h-9 px-3">
                    <Camera className="h-4 w-4" aria-hidden="true" /> Record word
                  </Button>
                </form>

                <div className="flex items-end gap-2">
                  <div>
                    <label htmlFor="letter-sign-select" className="mb-1 block text-xs font-medium text-ink">
                      Or alphabet letter
                    </label>
                    <select
                      id="letter-sign-select"
                      value={letterChoice}
                      onChange={(e) => setLetterChoice(e.target.value)}
                      className="h-9 rounded-md border border-line bg-white px-2.5 text-sm text-ink outline-none focus:border-brand"
                    >
                      {"abcdefghijklmnopqrstuvwxyz".split("").map((ch) => (
                        <option key={ch} value={ch}>
                          Letter {ch.toUpperCase()}
                        </option>
                      ))}
                    </select>
                  </div>
                  <Button type="button" variant="outline" onClick={() => setRecordWord(`letter ${letterChoice}`)} className="h-9 px-3">
                    <Camera className="h-4 w-4" aria-hidden="true" /> Record letter
                  </Button>
                </div>
              </div>

              {gestureWords.length > 0 && (
                <div className="max-h-72 overflow-y-auto rounded-lg border border-line-soft">
                  <ul className="divide-y divide-line-soft">
                    {gestureWords.map((w) => {
                      const sourceBadge =
                        w.provider === "teacher"
                          ? { tone: "blue" as const, label: "Your avatar sign" }
                          : w.provider === "contributed"
                            ? { tone: "green" as const, label: "Approved teacher sign" }
                            : w.kind === "spelled"
                              ? { tone: "amber" as const, label: "Fingerspelled" }
                              : w.kind === "text"
                                ? { tone: "red" as const, label: "No sign yet" }
                                : { tone: "grey" as const, label: "PSL model" };
                      return (
                        <li key={w.word} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setSeekTo((prev) => ({ sec: w.start, seq: (prev?.seq ?? 0) + 1 }))}
                              className="font-mono text-xs text-brand hover:underline"
                              title="Jump video & avatar preview to this word"
                            >
                              {clock(w.start)}
                            </button>
                            <span className="font-medium text-ink">{w.word}</span>
                            {w.count > 1 && <span className="text-xs text-subtle">×{w.count}</span>}
                            <Badge tone={sourceBadge.tone}>{sourceBadge.label}</Badge>
                          </div>
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => setRecordWord(w.word)}
                            className="h-8 px-2.5 text-xs"
                          >
                            <Camera className="h-3.5 w-3.5" aria-hidden="true" />{" "}
                            {w.provider === "teacher" ? "Re-record" : "Record sign"}
                          </Button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {lessonRecordings.length > 0 && (
                <div className="mt-4 space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Your recorded signs for this lesson</h3>
                  <ul className="divide-y divide-line-soft rounded-lg border border-line-soft">
                    {lessonRecordings.map((r) => (
                      <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-ink">{r.word}</span>
                            <Badge tone={r.status === "approved" ? "green" : r.status === "rejected" ? "red" : "amber"}>
                              {r.status === "approved" ? "Approved globally" : r.status === "rejected" ? "Needs re-recording" : "Active on your lesson (pending review)"}
                            </Badge>
                            <span className="text-subtle">{r.frames} frames</span>
                          </div>
                          {r.reviewNote && <p className="text-subtle">Reviewer note: {r.reviewNote}</p>}
                        </div>
                        {r.status === "pending" && (
                          <Button
                            type="button"
                            variant="outline"
                            busy={busy === `withdraw-${r.id}`}
                            onClick={() =>
                              void runAction(
                                `withdraw-${r.id}`,
                                async () => {
                                  await lessonsService.withdrawSignRecording(r.id);
                                },
                                `Removed your recording for "${r.word}".`,
                                true
                              )
                            }
                            className="h-7 px-2 text-xs text-danger"
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" /> Withdraw
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>
          )}
        </div>

        <div className="space-y-6">
          <Card title="Students">
            {lesson.published ? (
              <>
                <p className="text-[13px] text-muted">Students enrolled in this course can watch this lesson with captions and sign language.</p>
                <Button
                  type="button"
                  variant="outline"
                  busy={busy === "unpublish"}
                  onClick={() => void runAction("unpublish", async () => { await lessonsService.update(id, { published: false }); }, "Hidden from students.")}
                  className="mt-3"
                >
                  Hide from students
                </Button>
              </>
            ) : lesson.playable ? (
              <>
                <p className="text-[13px] text-muted">
                  {data.captionsReviewed || !hasCaptions
                    ? "Ready to publish for enrolled students."
                    : "Check the captions first so Deaf learners get accurate words."}
                </p>
                {hasCaptions && !data.captionsReviewed && (
                  <div className="mt-3">
                    <Checkbox label="Publish without checking the captions" checked={skipReview} onChange={setSkipReview} />
                  </div>
                )}
                <Button
                  type="button"
                  disabled={dirty || (hasCaptions && !data.captionsReviewed && !skipReview)}
                  busy={busy === "publish"}
                  onClick={() =>
                    void runAction(
                      "publish",
                      async () => {
                        await lessonsService.update(id, { published: true, ...(skipReview ? { skipReview: true } : {}) });
                      },
                      "Published. Enrolled students can watch it now."
                    )
                  }
                  className="mt-3"
                >
                  Publish lesson
                </Button>
                {dirty && <p className="mt-2 text-xs text-subtle">Save your caption changes first.</p>}
              </>
            ) : lesson.status === "failed" ? (
              <Button
                type="button"
                variant="outline"
                busy={busy === "retry"}
                onClick={() => void runAction("retry", async () => { await lessonsService.retry(id); }, "Trying again.")}
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" /> Try again
              </Button>
            ) : (
              <p className="text-[13px] text-muted" role="status">
                {status.label}
                {lesson.progress > 0 ? ` (${lesson.progress}%)` : ""}. You can publish once the video is ready.
              </p>
            )}
          </Card>

          {lesson.status === "failed" && lesson.playable && (
            <Card title="Captions failed">
              <p className="text-[13px] text-muted">The video plays, but making captions failed. Try making captions again.</p>
              <Button
                type="button"
                variant="outline"
                busy={busy === "retry"}
                onClick={() => void runAction("retry", async () => { await lessonsService.retry(id); }, "Making captions again.")}
                className="mt-3"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" /> Retry captions
              </Button>
            </Card>
          )}

          <Card title="Details">
            <div className="space-y-3">
              <TextField label="Lesson name" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} error={fields.title} />
              <TextArea label="What this lesson covers" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} error={fields.description} />
              <Button
                type="button"
                variant="outline"
                disabled={title.trim() === lesson.title && description.trim() === lesson.description}
                busy={busy === "details"}
                onClick={() => {
                  if (title.trim().length < 3) return setError("A lesson name needs at least 3 characters.");
                  void runAction("details", async () => { await lessonsService.update(id, { title: title.trim(), description: description.trim() }); }, "Details saved.");
                }}
              >
                Save details
              </Button>
            </div>
          </Card>
        </div>
      </div>

      {recordWord && (
        <SignRecorderDialog
          open={Boolean(recordWord)}
          word={recordWord}
          lessonId={id}
          onClose={() => setRecordWord(null)}
          onSaved={(savedWord) => {
            setRecordWord(null);
            setSignsRefresh((k) => k + 1);
            setMessage(
              `Saved avatar sign for "${savedWord}". Preview it above, then click Complete gesture editing when finished.`
            );
          }}
        />
      )}
    </div>
  );
}
