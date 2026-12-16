/**
 * Pure caption helpers (port of HunarHubApp `packages/shared/src/captions.ts`):
 * chunk merging, WebVTT cue wrapping (2 lines x 42 chars, 7 s max), and word timing spread.
 */

export interface CaptionWord {
  w: string;
  start: number;
  end: number;
}

export interface CaptionSegment {
  start: number;
  end: number;
  text: string;
  words: CaptionWord[];
}

const MAX_LINE = 42;
const MAX_CUE_SECONDS = 7;
const round = (n: number): number => Math.round(n * 100) / 100;

/** Joins transcripts of overlapping audio chunks, dropping duplicate lines in the overlap window. */
export function mergeChunks(chunks: { offset: number; segments: CaptionSegment[] }[]): CaptionSegment[] {
  const merged: CaptionSegment[] = [];
  let coveredUntil = -1;
  for (const chunk of chunks) {
    for (const segment of chunk.segments) {
      const start = round(segment.start + chunk.offset);
      if (start < coveredUntil - 0.05) continue;
      const shifted: CaptionSegment = {
        start,
        end: round(segment.end + chunk.offset),
        text: segment.text.trim(),
        words: segment.words.map((w) => ({ w: w.w, start: round(w.start + chunk.offset), end: round(w.end + chunk.offset) })),
      };
      if (!shifted.text) continue;
      merged.push(shifted);
    }
    coveredUntil = merged.at(-1)?.end ?? coveredUntil;
  }
  return merged;
}

function wrap(text: string): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    if (!word) continue;
    if (line && (line + " " + word).length > MAX_LINE) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}

/** Shares a segment's time evenly across its words when word-level timestamps are missing or edited. */
export function spreadWords(text: string, start: number, end: number): CaptionWord[] {
  const words = text.split(/\s+/).filter(Boolean);
  const step = words.length ? Math.max(0, end - start) / words.length : 0;
  return words.map((w, i) => ({ w, start: round(start + i * step), end: round(start + (i + 1) * step) }));
}

/** Splits long segments into cues of at most two 42-character lines and 7 seconds. */
export function toCues(segments: CaptionSegment[]): { start: number; end: number; lines: string[] }[] {
  const cues: { start: number; end: number; lines: string[] }[] = [];
  for (const segment of segments) {
    const words = segment.words.length ? segment.words : spreadWords(segment.text, segment.start, segment.end);
    let current: CaptionWord[] = [];
    const flush = () => {
      if (!current.length) return;
      cues.push({
        start: current[0]!.start,
        end: Math.max(current.at(-1)!.end, current[0]!.start + 1),
        lines: wrap(current.map((w) => w.w).join(" ")),
      });
      current = [];
    };
    for (const word of words) {
      const text = [...current, word].map((w) => w.w).join(" ");
      const tooLong = wrap(text).length > 2 || (current.length > 0 && word.end - current[0]!.start > MAX_CUE_SECONDS);
      if (tooLong) flush();
      current.push(word);
    }
    flush();
  }
  return cues;
}

export function vttTime(seconds: number): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const pad = (n: number, size = 2) => String(n).padStart(size, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)}.${pad(ms % 1000, 3)}`;
}

/** WebVTT file text. */
export function buildVtt(segments: CaptionSegment[]): string {
  const body = toCues(segments)
    .map((cue, i) => `${i + 1}\n${vttTime(cue.start)} --> ${vttTime(cue.end)}\n${cue.lines.join("\n")}`)
    .join("\n\n");
  return `WEBVTT\n\n${body}\n`;
}

export function clockTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}
