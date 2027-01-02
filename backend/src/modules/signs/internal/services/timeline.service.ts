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
import { naturalSeconds, paceSlots } from "../utils/pacing.js";
import { normaliseSignWord } from "../utils/signTrack.js";
import type { SignsDeps } from "./ports.js";

type VocabEntry = { signId: string; provider: string; natural: number };

export async function signVocabulary(activePackId: string | null, teacherId?: string | null): Promise<Map<string, VocabEntry>> {
  const vocab = new Map<string, VocabEntry>();
  const tPack = teacherId ? teacherPack(teacherId) : null;
  const packVersions = [...(activePackId ? [activePackId] : []), CONTRIBUTION_PACK, ...(tPack ? [tPack] : [])];
  const rows = await SignModel.find({ packVersion: { $in: packVersions } }).select("word packVersion frames fps").lean();
  if (activePackId) {
    for (const row of rows) if (row.packVersion === activePackId) vocab.set(row.word, { signId: String(row._id), provider: "library", natural: naturalSeconds(row.frames, row.fps) });
  }
  for (const row of rows) if (row.packVersion === CONTRIBUTION_PACK) vocab.set(row.word, { signId: String(row._id), provider: "contributed", natural: naturalSeconds(row.frames, row.fps) });
  if (tPack) {
    for (const row of rows) if (row.packVersion === tPack) vocab.set(row.word, { signId: String(row._id), provider: "teacher", natural: naturalSeconds(row.frames, row.fps) });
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

const MIN_LETTER_SEC = 0.2;
const COMFORTABLE_LETTER_SEC = 0.4;
/** A spelled word may run this far past its own time, into the next pause. */
const SPELL_BORROW_SEC = 0.5;
const MIN_TEXT_SEC = 0.3;
const MAX_TEXT_SEC = 0.8;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** English grammar helper words: left out when the library has no sign for them, or when there is no time to sign them. */
const FILLER_WORDS = new Set([
  "a", "an", "the", "is", "am", "are", "was", "were", "be", "been", "being",
  "to", "of", "in", "on", "at", "by", "for", "as", "or", "so", "than", "that",
  "this", "these", "those", "it", "its", "it's", "into", "from", "with",
]);

type WordSlot =
  | { kind: "sign"; word: string; start: number; end: number; signId: string; provider: string; natural: number }
  | { kind: "unmatched"; word: string; start: number; end: number };

/** Letter signs for a word, or null when a letter is missing or `window` seconds are too short to read them. */
function spell(word: string, window: number, vocab: Map<string, VocabEntry>): string[] | null {
  const letters = word.replace(/['\s-]/g, "");
  if (!letters || !/^[a-z]+$/.test(letters) || window / letters.length < MIN_LETTER_SEC) return null;
  const signs = [...letters].map((c) => vocab.get(`letter ${c}`)?.signId);
  return signs.every((id): id is string => Boolean(id)) ? signs : null;
}

/** Turns word slots into timeline items, paced by `paceSlots`. */
export function buildDynamicTimeline(slots: WordSlot[], vocab: Map<string, VocabEntry>): ITimelineItem[] {
  const plan = slots.map((slot, i) => {
    if (slot.kind === "sign") {
      return { start: slot.start, natural: slot.natural, optional: FILLER_WORDS.has(slot.word), letters: null };
    }
    const next = slots[i + 1];
    const window = next ? next.start - slot.start : Infinity;
    const letters = spell(slot.word, window, vocab);
    const natural = letters
      ? Math.min(window + SPELL_BORROW_SEC, letters.length * COMFORTABLE_LETTER_SEC)
      : Math.min(MAX_TEXT_SEC, Math.max(MIN_TEXT_SEC, slot.end - slot.start));
    return { start: slot.start, natural, letters };
  });

  return paceSlots(plan).flatMap(({ index, start, end }): ITimelineItem[] => {
    const slot = slots[index]!;
    if (slot.kind === "sign") return [{ word: slot.word, start, end, signId: slot.signId, provider: slot.provider }];
    const letters = plan[index]!.letters;
    if (!letters) return [{ word: slot.word, start, end, signId: null, provider: null }];
    const step = (end - start) / letters.length;
    return letters.map((signId, i) => ({
      word: slot.word,
      start: round2(start + i * step),
      end: round2(start + (i + 1) * step),
      signId,
      provider: "fingerspell",
    }));
  });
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
        slots.push({ kind: "sign", word: phrase, start: clean[i]!.start, end: clean[i + size - 1]!.end, signId: entry.signId, provider: entry.provider, natural: entry.natural });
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
