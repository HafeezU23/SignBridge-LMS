"use client";

/**
 * Accessible document reader (port of HunarHubApp `DocumentReader.tsx`):
 * reads extracted PDF, Word, text or note sentences aloud with sentence-group highlighting,
 * Space to play/pause, Left/Right arrows for back/next, and click-any-sentence.
 */
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Alert } from "@/components/common/ui";
import { Dialog } from "@/components/common/kit";
import { errorMessage } from "@/lib/api";
import { speak, stopSpeaking } from "@/lib/speech";
import { learningService } from "@/services/learningService";
import type { ReadableDocument } from "@/types/student";

const GROUP_CHARS = 550;

function groupsOf(sentences: string[]): { first: number; last: number }[] {
  const groups: { first: number; last: number }[] = [];
  let first = 0;
  let length = 0;
  sentences.forEach((sentence, i) => {
    if (length > 0 && length + sentence.length + 1 > GROUP_CHARS) {
      groups.push({ first, last: i - 1 });
      first = i;
      length = 0;
    }
    length += sentence.length + 1;
  });
  if (sentences.length) groups.push({ first, last: sentences.length - 1 });
  return groups;
}

const NOT_READY: Record<string, string> = {
  queued: "This document is still being prepared for reading. Try again in a minute.",
  generating: "This document is still being prepared for reading. Try again in a minute.",
  needs_ocr: "This document has scanned pages and the text could not be read from them. Ask your teacher for a typed copy.",
  failed: "The text of this document could not be read. Ask your teacher to upload it again.",
  none: "This kind of file cannot be read aloud. Open it instead.",
};

export default function DocumentReader({ materialId, onClose }: { materialId: string | null; onClose: () => void }) {
  const [doc, setDoc] = useState<ReadableDocument | null>(null);
  const [error, setError] = useState("");
  const [group, setGroup] = useState(0);
  const [playing, setPlaying] = useState(false);
  const playingRef = useRef(false);
  const list = useRef<HTMLOListElement>(null);

  useEffect(() => {
    setDoc(null);
    setError("");
    setGroup(0);
    setPlaying(false);
    playingRef.current = false;
    stopSpeaking();
    if (!materialId) return;
    let alive = true;
    void learningService
      .readMaterial(materialId)
      .then((res) => {
        if (alive) setDoc(res);
      })
      .catch((e) => {
        if (alive) setError(errorMessage(e));
      });
    return () => {
      alive = false;
      playingRef.current = false;
      stopSpeaking();
    };
  }, [materialId]);

  const groups = doc ? groupsOf(doc.sentences) : [];
  const current = groups[group];

  const stop = useCallback(() => {
    playingRef.current = false;
    setPlaying(false);
    stopSpeaking();
  }, []);

  const play = useCallback(
    async (from: number) => {
      if (!doc) return;
      const all = groupsOf(doc.sentences);
      stopSpeaking();
      playingRef.current = true;
      setPlaying(true);
      for (let g = from; g < all.length && playingRef.current; g++) {
        setGroup(g);
        const { first, last } = all[g]!;
        await speak(doc.sentences.slice(first, last + 1).join(" "));
      }
      if (playingRef.current) {
        playingRef.current = false;
        setPlaying(false);
        setGroup(0);
      }
    },
    [doc]
  );

  useEffect(() => {
    if (!current) return;
    list.current?.querySelector(`[data-sentence="${current.first}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [current]);

  const jump = (step: number) => {
    const next = Math.max(0, Math.min(groups.length - 1, group + step));
    if (playing) void play(next);
    else setGroup(next);
  };

  const onKey = (event: KeyboardEvent) => {
    if ((event.target as HTMLElement).tagName === "BUTTON" && event.key === " ") return;
    if (event.key === " ") {
      event.preventDefault();
      if (playing) stop();
      else void play(group);
    } else if (event.key === "ArrowRight") jump(1);
    else if (event.key === "ArrowLeft") jump(-1);
  };

  const ready = Boolean(doc && doc.sentences.length > 0);
  const btn = "flex h-10 items-center gap-2 rounded-md border border-line px-4 text-sm font-medium text-ink hover:border-brand hover:text-brand disabled:opacity-50";

  return (
    <Dialog open={Boolean(materialId)} onClose={onClose} title={doc ? doc.title : "Read aloud"} wide>
      <div onKeyDown={onKey}>
        {error && <Alert tone="error">{error}</Alert>}
        {!doc && !error && <p className="text-sm text-muted">Opening the document…</p>}
        {doc && (
          <>
            <p className="text-sm text-muted">
              {doc.courseTitle}
              {doc.pageCount ? ` · ${doc.pageCount} ${doc.pageCount === 1 ? "page" : "pages"}` : ""}
            </p>
            {!ready ? (
              <p className="mt-4 rounded-lg bg-panel px-4 py-3 text-sm text-ink">{NOT_READY[doc.status] ?? NOT_READY.none}</p>
            ) : (
              <>
                <div className="mt-4 flex flex-wrap items-center gap-2" role="toolbar" aria-label="Reading controls">
                  <button type="button" className={btn} onClick={() => jump(-1)} disabled={group === 0}>
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" /> Back
                  </button>
                  <button type="button" className={`${btn} border-brand bg-brand text-white hover:text-white`} onClick={() => (playing ? stop() : void play(group))} autoFocus>
                    {playing ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
                    {playing ? "Pause" : group > 0 ? "Continue reading" : "Read aloud"}
                  </button>
                  <button type="button" className={btn} onClick={() => jump(1)} disabled={group >= groups.length - 1}>
                    Next <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <span className="ml-auto text-xs text-muted" aria-live="polite">
                    Part {group + 1} of {groups.length}
                  </span>
                </div>
                <p className="mt-2 text-xs text-subtle">Keys: Space to read or pause, arrow keys for back and next. Choose any sentence to read from there.</p>
                <ol ref={list} className="mt-4 max-h-[55vh] overflow-y-auto rounded-lg border border-line-soft bg-white p-4 text-[15px] leading-relaxed text-ink">
                  {doc.sentences.map((sentence, i) => {
                    const active = Boolean(current && i >= current.first && i <= current.last);
                    return (
                      <li key={i} data-sentence={i} className="inline">
                        <button
                          type="button"
                          onClick={() => void play(groups.findIndex((g) => i >= g.first && i <= g.last))}
                          className={`inline rounded px-0.5 text-left ${active ? "bg-[#fff3c4] text-ink" : "hover:bg-panel"}`}
                          aria-current={active ? "true" : undefined}
                        >
                          {sentence}
                        </button>{" "}
                      </li>
                    );
                  })}
                </ol>
              </>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}
