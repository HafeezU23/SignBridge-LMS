"use client";

/**
 * Sentence-grouped captions under the video and in fullscreen (port of HunarHubApp `CaptionPanel.tsx`).
 */
import type { CaptionCue } from "@/types/student";

interface Sentence {
  start: number;
  end: number;
  cues: CaptionCue[];
}

const SENTENCE_END = /[.?!۔؟]["')\]]*$/;
const OVERLAY_LINGER = 1.5;

export function toSentences(cues: CaptionCue[]): Sentence[] {
  const sentences: Sentence[] = [];
  let open: CaptionCue[] = [];
  for (const cue of cues) {
    open.push(cue);
    if (SENTENCE_END.test(cue.text.trim())) {
      sentences.push({ start: open[0]!.start, end: cue.end, cues: open });
      open = [];
    }
  }
  if (open.length) sentences.push({ start: open[0]!.start, end: open.at(-1)!.end, cues: open });
  return sentences;
}

function currentSentence(sentences: Sentence[], time: number): number {
  let index = -1;
  for (const [i, s] of sentences.entries()) {
    if (s.start <= time) index = i;
    else break;
  }
  return index;
}

function SentenceText({ sentence, currentTime, spoken, rest }: { sentence: Sentence; currentTime: number; spoken: string; rest: string }) {
  const isSpoken = (c: CaptionCue) => currentTime >= c.start && currentTime < c.end;
  const inCue = sentence.cues.some(isSpoken);
  return sentence.cues.map((cue, i) => (
    <span key={`${cue.start}-${i}`} className={isSpoken(cue) || !inCue ? spoken : rest}>
      {cue.text}{" "}
    </span>
  ));
}

export function CaptionPanel({
  cues,
  currentTime,
  hasVideo,
  hasCaptions,
  on,
}: {
  cues: CaptionCue[];
  currentTime: number;
  hasVideo: boolean;
  hasCaptions: boolean;
  on: boolean;
}) {
  if (!on) return null;

  const sentences = toSentences(cues);
  const index = currentSentence(sentences, currentTime);
  const sentence = index >= 0 ? sentences[index] : undefined;
  const previous = index > 0 ? sentences[index - 1] : undefined;

  let message: string | null = null;
  if (!hasVideo) message = "Captions will appear here when the video for this lesson is ready.";
  else if (!hasCaptions) message = "This lesson has no captions yet.";
  else if (!sentence) message = "Captions follow the video. Press play to start.";

  return (
    <section aria-label="Captions" className="rounded-xl border border-line-soft bg-white px-5 py-4">
      {message ? (
        <p className="text-sm text-muted">{message}</p>
      ) : (
        <>
          <p className="min-h-5 truncate text-sm text-subtle">{previous?.cues.map((c) => c.text).join(" ")}</p>
          <p className="mt-1 text-[19px] leading-relaxed font-medium">
            <SentenceText sentence={sentence!} currentTime={currentTime} spoken="text-ink" rest="text-subtle" />
          </p>
        </>
      )}
    </section>
  );
}

export function CaptionOverlay({ cues, currentTime }: { cues: CaptionCue[]; currentTime: number }) {
  const sentences = toSentences(cues);
  const sentence = sentences[currentSentence(sentences, currentTime)];
  if (!sentence || currentTime > sentence.end + OVERLAY_LINGER) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-20 z-10 flex justify-center px-6">
      <p className="max-w-[min(65%,900px)] rounded-lg bg-black/75 px-5 py-3 text-center text-[clamp(18px,1.6vw,26px)] leading-snug font-medium">
        <SentenceText sentence={sentence} currentTime={currentTime} spoken="text-white" rest="text-white/60" />
      </p>
    </div>
  );
}
