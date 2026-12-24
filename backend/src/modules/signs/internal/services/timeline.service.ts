/**
 * Sign timeline builder (port of HunarHubApp `lms/signTimeline.ts`):
 * For each caption word (longest phrase first):
 *   1. teacher's own recorded sign (`teacher:<teacherId>`),
 *   2. globally approved "contributed" teacher sign,
 *   3. "library" sign from active pack,
 *   4. "fingerspell" using `letter a` ... `letter z`,
 *   5. text-only (`signId: null`).
 */
import mongoose from "mongoose";
import { CONTRIBUTION_PACK, teacherPack } from "../constants/signs.js";
import { SignModel, SignTimelineModel, type ITimelineItem } from "../models/sign.model.js";
import { normaliseSignWord } from "../utils/signTrack.js";
import type { SignsDeps } from "./ports.js";

type VocabEntry = { signId: string; provider: string };

export async function signVocabulary(activePackId: string | null, teacherId?: string | null): Promise<Map<string, VocabEntry>> {
  const vocab = new Map<string, VocabEntry>();
  const tPack = teacherId ? teacherPack(teacherId) : null;
  const packVersions = [...(activePackId ? [activePackId] : []), CONTRIBUTION_PACK, ...(tPack ? [tPack] : [])];
  const rows = await SignModel.find({ packVersion: { $in: packVersions } }).select("word packVersion").lean();
  if (activePackId) {
    for (const row of rows) if (row.packVersion === activePackId) vocab.set(row.word, { signId: String(row._id), provider: "library" });
  }
  for (const row of rows) if (row.packVersion === CONTRIBUTION_PACK) vocab.set(row.word, { signId: String(row._id), provider: "contributed" });
  if (tPack) {
    for (const row of rows) if (row.packVersion === tPack) vocab.set(row.word, { signId: String(row._id), provider: "teacher" });
  }
  return vocab;
}

export async function lessonsWithWord(word: string): Promise<string[]> {
  const normalized = normaliseSignWord(word);
  const filters: Record<string, unknown>[] = [{ "items.word": normalized }, { "missingWords.word": normalized }];
  if (/^letter [a-z]$/.test(normalized)) filters.push({ "items.provider": "fingerspell" });
  const ids = await SignTimelineModel.find({ $or: filters }).distinct("lectureId");
  return ids.map((id) => String(id));
}

const MIN_SIGN_SEC = 0.85;
const MAX_SIGN_SEC = 3.0;
const MIN_DYNAMIC_LETTER_SEC = 0.22;
const MAX_DYNAMIC_LETTER_SEC = 0.7;
const BREATH_GAP_SEC = 0.06;
const LAST_WORD_TAIL_SEC = 2.0;
const MAX_PACE_DRIFT_SEC = 0.65;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** English grammar helper words omitted in PSL when no dedicated sign exists in the library. */
const FILLER_WORDS = new Set([
  "a", "an", "the", "is", "am", "are", "was", "were", "be", "been", "being",
  "to", "of", "in", "on", "at", "by", "for", "as", "or", "so", "than", "that",
  "this", "these", "those", "it", "its", "it's", "into", "from", "with",
]);

/**
 * Dynamically fingerspells a word across its full available window (including any pause gap
 * before the next word). Returns null if the available window is too short to spell legibly.
 */
function spellDynamic(word: string, start: number, availableEnd: number, vocab: Map<string, VocabEntry>): ITimelineItem[] | null {
  const letters = word.replace(/['\s-]/g, "");
  if (!letters || !/^[a-z]+$/.test(letters)) return null;
  const signs = [...letters].map((c) => vocab.get(`letter ${c}`));
  if (signs.some((s) => !s)) return null;

  const available = Math.max(0, availableEnd - start);
  if (available / letters.length < MIN_DYNAMIC_LETTER_SEC) return null;

  // Utilize the full pause gap, capped at MAX_DYNAMIC_LETTER_SEC per letter so long silences don't stall.
  const duration = Math.min(available, letters.length * MAX_DYNAMIC_LETTER_SEC);
  const step = duration / letters.length;
  return signs.map((s, i) => ({
    word,
    start: round2(start + i * step),
    end: round2(start + (i + 1) * step),
    signId: s!.signId,
    provider: "fingerspell",
  }));
}

type WordSlot =
  | { kind: "sign"; word: string; start: number; end: number; signId: string; provider: string }
  | { kind: "unmatched"; word: string; start: number; end: number };

/**
 * Expands word slots into timeline items using the actual dynamic gap between consecutive words:
 * every sign or fingerspelled word stretches across the silence/pause before the next word.
 */
function buildDynamicTimeline(slots: WordSlot[], vocab: Map<string, VocabEntry>): ITimelineItem[] {
  const items: ITimelineItem[] = [];
  let cursor = 0;

  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i]!;
    const next = slots[i + 1];

    // Keep start aligned with the spoken word without overlapping the previous sign.
    let start = slot.start;
    if (start < cursor) {
      const shifted = Math.min(cursor, slot.start + MAX_PACE_DRIFT_SEC);
      if (shifted < cursor - 0.01 && items.length > 0) {
        items.at(-1)!.end = round2(shifted);
      }
      start = shifted;
    }

    // Dynamic window extends through the full pause gap up to the next word's start (minus a tiny breath).
    const rawAvailableEnd = next ? Math.max(slot.end, next.start - BREATH_GAP_SEC) : slot.end + LAST_WORD_TAIL_SEC;

    if (slot.kind === "sign") {
      let end = Math.min(rawAvailableEnd, start + MAX_SIGN_SEC);
      // If the next word follows immediately with no gap, allow a tiny drift to keep the sign readable.
      if (end - start < MIN_SIGN_SEC) {
        const minTarget = start + MIN_SIGN_SEC;
        if (!next || minTarget - next.start <= MAX_PACE_DRIFT_SEC) {
          end = minTarget;
        }
      }
      end = round2(Math.max(end, start + 0.1));
      items.push({ word: slot.word, start: round2(start), end, signId: slot.signId, provider: slot.provider });
      cursor = end;
    } else {
      // Unmatched word: fingerspell dynamically across the full gap if every letter fits comfortably.
      const spelled = spellDynamic(slot.word, start, rawAvailableEnd, vocab);
      if (spelled && spelled.length > 0) {
        items.push(...spelled);
        cursor = spelled.at(-1)!.end;
      } else {
        const end = round2(Math.min(rawAvailableEnd, Math.max(slot.end, start + 0.5)));
        items.push({ word: slot.word, start: round2(start), end, signId: null, provider: null });
        cursor = end;
      }
    }
  }

  return items;
}

/** Matches exact word/phrase first, then common English singular/base forms (e.g. computers -> computer). */
function lookupVocab(phrase: string, vocab: Map<string, VocabEntry>): VocabEntry | undefined {
  const direct = vocab.get(phrase);
  if (direct) return direct;
  if (phrase.includes(" ") || phrase.length < 4) return undefined;
  const candidates: string[] = [];
  if (phrase.endsWith("ies") && phrase.length > 4) candidates.push(`${phrase.slice(0, -3)}y`);
  if (phrase.endsWith("es") && phrase.length > 4) candidates.push(phrase.slice(0, -2));
  if (phrase.endsWith("s") && !phrase.endsWith("ss")) candidates.push(phrase.slice(0, -1));
  if (phrase.endsWith("ing") && phrase.length > 5) {
    candidates.push(phrase.slice(0, -3), `${phrase.slice(0, -3)}e`);
  }
  if (phrase.endsWith("ed") && phrase.length > 4) {
    candidates.push(phrase.slice(0, -2), phrase.slice(0, -1));
  }
  for (const c of candidates) {
    const hit = vocab.get(c);
    if (hit) return hit;
  }
  return undefined;
}

export const makeTimelineService = (deps: SignsDeps) => {
  const buildTimeline = async (lessonId: string): Promise<boolean> => {
    const transcript = await deps.lessons.transcriptForSigns(lessonId);
    if (!transcript) return false;
    const activePack = await deps.settings.activeSignPack();
    const vocab = await signVocabulary(activePack, transcript.teacherId);
    const longest = Math.max(1, ...[...vocab.keys()].map((w) => w.split(" ").length));

    const clean = transcript.words
      .map((w) => ({ ...w, n: normaliseSignWord(w.w.replace(/[^\p{L}\p{N}' ]/gu, "")) }))
      .filter((w) => w.n);

    const slots: WordSlot[] = [];
    const missing = new Map<string, number>();
    for (let i = 0; i < clean.length; ) {
      let matched = false;
      for (let size = Math.min(longest, clean.length - i); size >= 1; size--) {
        const phrase = clean.slice(i, i + size).map((w) => w.n).join(" ");
        if (phrase.startsWith("letter ")) continue;
        const entry = lookupVocab(phrase, vocab);
        if (!entry) continue;
        slots.push({ kind: "sign", word: phrase, start: clean[i]!.start, end: clean[i + size - 1]!.end, signId: entry.signId, provider: entry.provider });
        i += size;
        matched = true;
        break;
      }
      if (!matched) {
        const w = clean[i]!;
        if (!FILLER_WORDS.has(w.n)) {
          missing.set(w.n, (missing.get(w.n) ?? 0) + 1);
          slots.push({ kind: "unmatched", word: w.n, start: w.start, end: w.end });
        }
        i += 1;
      }
    }

    const paced = buildDynamicTimeline(slots, vocab);
    const lid = new mongoose.Types.ObjectId(lessonId);
    await SignTimelineModel.deleteMany({ lectureId: lid });
    const timeline = await SignTimelineModel.create({
      lectureId: lid,
      transcriptVersion: transcript.version,
      signLibraryVersion: activePack ?? "none",
      items: paced,
      missingWords: [...missing].sort((a, b) => b[1] - a[1]).map(([word, count]) => ({ word, count })),
    });
    await deps.lessons.onTimelineBuilt(lessonId, String(timeline._id));
    return true;
  };

  return Object.freeze({ buildTimeline });
};

export type TimelineService = ReturnType<typeof makeTimelineService>;
