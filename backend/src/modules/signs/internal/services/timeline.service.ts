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

function spell(word: string, start: number, end: number, vocab: Map<string, VocabEntry>): ITimelineItem[] | null {
  const letters = word.replace(/['\s-]/g, "");
  if (!letters || !/^[a-z]+$/.test(letters)) return null;
  const signs = [...letters].map((c) => vocab.get(`letter ${c}`));
  if (signs.some((s) => !s)) return null;
  const step = (end - start) / letters.length;
  return signs.map((s, i) => ({
    word,
    start: start + i * step,
    end: start + (i + 1) * step,
    signId: s!.signId,
    provider: "fingerspell",
  }));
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

    const items: ITimelineItem[] = [];
    const missing = new Map<string, number>();
    for (let i = 0; i < clean.length; ) {
      let matched = false;
      for (let size = Math.min(longest, clean.length - i); size >= 1; size--) {
        const phrase = clean.slice(i, i + size).map((w) => w.n).join(" ");
        const entry = vocab.get(phrase);
        if (!entry || phrase.startsWith("letter ")) continue;
        items.push({ word: phrase, start: clean[i]!.start, end: clean[i + size - 1]!.end, signId: entry.signId, provider: entry.provider });
        i += size;
        matched = true;
        break;
      }
      if (!matched) {
        const w = clean[i]!;
        missing.set(w.n, (missing.get(w.n) ?? 0) + 1);
        items.push(...(spell(w.n, w.start, w.end, vocab) ?? [{ word: w.n, start: w.start, end: w.end, signId: null, provider: null }]));
        i += 1;
      }
    }

    const lid = new mongoose.Types.ObjectId(lessonId);
    await SignTimelineModel.deleteMany({ lectureId: lid });
    const timeline = await SignTimelineModel.create({
      lectureId: lid,
      transcriptVersion: transcript.version,
      signLibraryVersion: activePack ?? "none",
      items,
      missingWords: [...missing].sort((a, b) => b[1] - a[1]).map(([word, count]) => ({ word, count })),
    });
    await deps.lessons.onTimelineBuilt(lessonId, String(timeline._id));
    return true;
  };

  return Object.freeze({ buildTimeline });
};

export type TimelineService = ReturnType<typeof makeTimelineService>;
