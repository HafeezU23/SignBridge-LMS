"use client";

/** One lesson: protected video alongside the PSL sign window, sentence captions below, previous / next. */
import { ArrowLeft, ArrowRight, Captions, CheckCircle2, Hand } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Alert, Card } from "@/components/common/ui";
import { Badge, Spinner } from "@/components/common/kit";
import { CaptionPanel } from "@/components/Video/CaptionPanel";
import LessonPlayer from "@/components/Video/LessonPlayer";
import { SignWindow } from "@/components/Video/SignWindow";
import { setActiveLessonCourseId } from "@/lib/assistantContext";
import { useLessonSigns } from "@/lib/signs";
import { useApi } from "@/lib/useApi";
import { learningService } from "@/services/learningService";
import type { CaptionCue } from "@/types/student";

export default function LessonPage({ id }: { id: string }) {
  const { data: lesson, error } = useApi(() => learningService.lesson(id), id);
  const signs = useLessonSigns(lesson?.playable ? id : null);
  const [cues, setCues] = useState<CaptionCue[]>([]);
  const [currentTime, setCurrentTime] = useState(0);
  const [showCaptions, setShowCaptions] = useState(true);
  const [showSigns, setShowSigns] = useState(true);
  const [finished, setFinished] = useState(false);
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    setActiveLessonCourseId(lesson?.courseId);
    return () => setActiveLessonCourseId(undefined);
  }, [lesson?.courseId]);

  useEffect(() => {
    setCues([]);
    setCurrentTime(0);
    if (!lesson?.playable) return;
    let alive = true;
    void learningService
      .captions(id)
      .then((res) => {
        if (alive) setCues(res.cues);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [id, lesson?.playable]);

  const start = useCallback(() => learningService.playSession(id), [id]);
  const onProgress = useCallback(
    (positionSec: number, watchedSec: number, ended: boolean) => {
      learningService
        .saveProgress(id, { positionSec, watchedSec: Math.min(600, watchedSec), ...(ended ? { completed: true } : {}) })
        .then((r) => {
          setSaveError("");
          if (r.completed) setFinished(true);
        })
        .catch(() => setSaveError("Your place in this lesson could not be saved. Check your internet connection."));
    },
    [id]
  );

  if (error && !lesson) return <Alert tone="error">{error}</Alert>;
  if (!lesson) return <Spinner />;
  const done = finished || lesson.completed;
  const hasCaptions = Boolean(lesson.hasCaptions || cues.length > 0);

  return (
    <div className="space-y-6">
      <Link href={`/courses/${lesson.courseId}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to the course
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold text-ink">{lesson.title}</h1>
          {done && (
            <Badge tone="green">
              <CheckCircle2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Finished
            </Badge>
          )}
        </div>
        {lesson.playable && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowCaptions((v) => !v)}
              aria-pressed={showCaptions}
              className={`inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-xs font-medium ${
                showCaptions ? "border-brand bg-brand-soft text-brand" : "border-line bg-white text-muted hover:text-ink"
              }`}
            >
              <Captions className="h-4 w-4" aria-hidden="true" />
              {showCaptions ? "Captions on" : "Captions off"}
            </button>
            <button
              type="button"
              onClick={() => setShowSigns((v) => !v)}
              aria-pressed={showSigns}
              className={`inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-xs font-medium ${
                showSigns ? "border-brand bg-brand-soft text-brand" : "border-line bg-white text-muted hover:text-ink"
              }`}
            >
              <Hand className="h-4 w-4" aria-hidden="true" />
              {showSigns ? "Signs on" : "Signs off"}
            </button>
          </div>
        )}
      </div>

      {lesson.playable ? (
        <div className={showSigns ? "grid gap-4 lg:grid-cols-[minmax(0,1fr)_clamp(300px,30%,420px)] lg:items-stretch" : ""}>
          <div className="min-w-0 space-y-3">
            <LessonPlayer
              title={lesson.title}
              start={start}
              startAt={lesson.completed ? 0 : lesson.positionSec}
              onProgress={onProgress}
              onTimeChange={setCurrentTime}
              cues={cues}
              signs={signs}
              showCaptions={showCaptions}
              showSigns={showSigns}
              onToggleCaptions={() => setShowCaptions((v) => !v)}
              onToggleSigns={() => setShowSigns((v) => !v)}
            />
            <CaptionPanel cues={cues} currentTime={currentTime} hasVideo={lesson.playable} hasCaptions={hasCaptions} on={showCaptions} />
          </div>
          {showSigns && <SignWindow currentTime={currentTime} signs={signs} />}
        </div>
      ) : (
        <Alert tone="info">The video of this lesson is being updated. Please come back a little later.</Alert>
      )}
      {saveError && <Alert tone="error">{saveError}</Alert>}

      {lesson.description && (
        <Card title="About this lesson">
          <p className="whitespace-pre-line text-sm text-muted">{lesson.description}</p>
        </Card>
      )}

      <nav aria-label="Other lessons" className="flex flex-wrap justify-between gap-3">
        {lesson.previousId ? (
          <Link href={`/lessons/${lesson.previousId}`} className="inline-flex h-11 items-center gap-2 rounded-md border border-line bg-white px-5 text-sm font-medium text-ink hover:bg-panel">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Previous lesson
          </Link>
        ) : (
          <span />
        )}
        {lesson.nextId && (
          <Link href={`/lessons/${lesson.nextId}`} className="inline-flex h-11 items-center gap-2 rounded-md bg-brand px-5 text-sm font-medium text-white hover:bg-brand-hover">
            Next lesson <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        )}
      </nav>
    </div>
  );
}
