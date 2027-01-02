/**
 * Sign library & lesson signs service (port of HunarHubApp `signs/library.ts`):
 * - Students / teachers: fetch a lesson's sign timeline + base64 int16 motion tracks.
 * - Admins (`sign_library`): upload `.signpack.gz` packs (streamed gunzip + validation in worker),
 *   activate / deactivate (rebuilds lesson timelines), and delete inactive packs.
 */
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { createGunzip, gzipSync } from "node:zlib";
import mongoose from "mongoose";
import { badRequest, conflict, forbidden, getStorage, logger, notFound, queue } from "../../../../shared/index.js";
import { CONTRIBUTION_PACK, FEATURE_LAYOUT, JOB_BUILD_TIMELINE, JOB_IMPORT_SIGN_PACK, MAX_PACK_BYTES, RESAMPLE_FRAMES, TRACK_SCALE, teacherPack } from "../constants/signs.js";
import { SignContributionModel, SignModel, SignPackModel, SignTimelineModel, type ISign, type ISignContribution, type ISignPack } from "../models/sign.model.js";
import { decodeTrack, encodeTrack, normaliseSignWord, signPackManifestV2Schema, resampledFps, signPackSignV2Schema, trackProblem, trimAndResample } from "../utils/signTrack.js";
import type { ExportQuery, RecordingsQuery, SignContributionInput, SignReviewInput } from "../validator/signs.validator.js";
import type { SignsDeps, SignsViewer } from "./ports.js";
import { lessonsWithWord, type TimelineService } from "./timeline.service.js";

const LETTER = /^letter [a-z]$/;
const isId = (id: string) => mongoose.isValidObjectId(id);

function toBase64(value: unknown): string {
  if (Buffer.isBuffer(value)) return value.toString("base64");
  const binary = value as { buffer?: Uint8Array; position?: number };
  if (binary?.buffer) return Buffer.from(binary.buffer.subarray(0, binary.position ?? binary.buffer.length)).toString("base64");
  throw new Error("No movement stored");
}

async function firstLine(bytes: Buffer): Promise<string> {
  const lines = createInterface({ input: Readable.from(bytes).pipe(createGunzip()), crlfDelay: Infinity });
  try {
    for await (const line of lines) return line;
    return "";
  } finally {
    lines.close();
  }
}

async function* gzipLines(bytes: Buffer): AsyncGenerator<string> {
  const lines = createInterface({ input: Readable.from(bytes).pipe(createGunzip()), crlfDelay: Infinity });
  for await (const line of lines) if (line.trim()) yield line;
}

const packView = (p: ISignPack, active: string | null) => {
  const manifest = p.manifest as {
    sourceModel?: { name: string; version: number } | null;
    recogniser?: { top1?: number | null } | null;
    generator?: { check?: number | null; used?: boolean } | null;
  };
  return {
    id: String(p._id),
    name: p.name,
    version: p.version,
    language: p.language ?? null,
    status: p.status,
    error: p.error ?? null,
    active: String(p._id) === active,
    sizeBytes: p.sizeBytes ?? null,
    stats: p.stats ?? null,
    sourceModel: manifest?.sourceModel ?? null,
    recogniserTop1: manifest?.recogniser?.top1 ?? null,
    generator: manifest?.generator ?? null,
    createdAt: new Date(p.createdAt).toISOString(),
  };
};

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const contributionSummary = (
  c: ISignContribution,
  teachers: Map<string, { name: string; email: string }>,
  lessons: Map<string, string>
) => {
  const teacher = teachers.get(String(c.teacherId));
  return {
    id: String(c._id),
    word: c.word,
    approvedWord: c.approvedWord ?? null,
    status: c.status,
    reviewNote: c.reviewNote ?? null,
    teacherId: String(c.teacherId),
    teacherName: teacher?.name ?? "Teacher",
    teacherEmail: teacher?.email ?? null,
    lectureId: c.lectureId ? String(c.lectureId) : null,
    lectureTitle: c.lectureId ? (lessons.get(String(c.lectureId)) ?? null) : null,
    frames: c.frames,
    fps: c.fps,
    aspect: c.aspect ?? 1.333,
    createdAt: new Date(c.createdAt).toISOString(),
    reviewedAt: c.reviewedAt ? new Date(c.reviewedAt).toISOString() : null,
  };
};

export const makeSignsService = (deps: SignsDeps, timelines: TimelineService) => {
  const log = (actorId: string | null, action: string, targetId: string, meta: Record<string, unknown> = {}, targetType = "sign_pack") =>
    void deps.activity?.log({ actorId, action, targetType, targetId, meta }).catch(() => undefined);

  /** Lesson sign timeline + decoded-ready base64 motion tracks for the viewer's portal. */
  const lessonSigns = async (viewer: SignsViewer, lessonId: string) => {
    const watched = await deps.lessons.canWatch(viewer, lessonId);
    const timeline = watched.timelineId ? await SignTimelineModel.findById(watched.timelineId).lean() : null;
    const items = (timeline?.items ?? []).map((i) => ({
      word: i.word,
      start: i.start,
      end: i.end,
      signId: i.signId ?? null,
      provider: i.provider ?? null,
      kind: i.provider === "fingerspell" ? "spelled" : i.signId ? "sign" : "text",
    }));
    const ids = [...new Set(items.map((i) => i.signId).filter((sid): sid is string => typeof sid === "string" && isId(sid)))];
    const signs = ids.length ? await SignModel.find({ _id: { $in: ids } }).select("+data word frames fps aspect source placeholder").lean() : [];
    const tracks = Object.fromEntries(
      signs
        .filter((s) => s.data)
        .map((s) => [
          String(s._id),
          { word: s.word, frames: s.frames ?? 0, fps: s.fps ?? 20, aspect: s.aspect ?? 1.333, source: s.source, data: toBase64(s.data) },
        ])
    );
    return {
      scale: TRACK_SCALE,
      featureLayout: FEATURE_LAYOUT,
      items,
      tracks,
      library: (await deps.settings.activeSignPack()) ?? "none",
    };
  };

  const listPacks = async () => {
    const active = await deps.settings.activeSignPack();
    const packs = await SignPackModel.find().sort({ createdAt: -1 }).lean<ISignPack[]>().exec();
    return { packs: packs.map((p) => packView(p, active)), activePackId: active };
  };

  const uploadPack = async (actorId: string, bytes: Buffer) => {
    if (!Buffer.isBuffer(bytes) || bytes.length < 20 || bytes[0] !== 0x1f || bytes[1] !== 0x8b) {
      throw badRequest("This is not a sign pack (.signpack.gz from the Gesture Trainer).", { code: "VALIDATION_ERROR" });
    }
    if (bytes.length > MAX_PACK_BYTES) {
      throw badRequest("The sign pack is larger than 60 MB.", { code: "FILE_TOO_LARGE" });
    }
    let manifest;
    try {
      const parsed = signPackManifestV2Schema.safeParse(JSON.parse(await firstLine(bytes)));
      if (!parsed.success) {
        throw badRequest("The pack's manifest is not valid: export it again with the Gesture Trainer (export_lms.py).", { code: "VALIDATION_ERROR" });
      }
      manifest = parsed.data;
    } catch (err) {
      if (err instanceof Error && err.name === "AppError") throw err;
      throw badRequest("The pack could not be opened. Export it again with the Gesture Trainer.", { code: "VALIDATION_ERROR" });
    }
    if (await SignPackModel.exists({ version: manifest.version })) {
      throw conflict(`"${manifest.version}" was uploaded before. Delete it first, or export a new version.`, { code: "DUPLICATE_PACK" });
    }
    const pack = new SignPackModel({
      version: manifest.version,
      name: manifest.name,
      manifest,
      language: manifest.language,
      status: "checking",
      sizeBytes: bytes.length,
      importedBy: new mongoose.Types.ObjectId(actorId),
    });
    pack.fileKey = `sign-packs/${pack._id}.signpack.gz`;
    await getStorage().putObject(pack.fileKey, bytes, "application/gzip");
    await pack.save();
    await queue.enqueue(JOB_IMPORT_SIGN_PACK, { packId: String(pack._id) }, { maxAttempts: 2 });
    log(actorId, "signs.pack_upload", String(pack._id), { title: manifest.name });
    return packView(pack.toObject(), await deps.settings.activeSignPack());
  };

  const importPack = async (packId: string): Promise<void> => {
    const pack = await SignPackModel.findById(packId);
    if (!pack?.fileKey) return;
    try {
      const bytes = await getStorage().getObject(pack.fileKey);
      await SignModel.deleteMany({ packVersion: packId });
      let manifest: ReturnType<typeof signPackManifestV2Schema.parse> | null = null;
      let signs = 0;
      let refused = 0;
      const examples: string[] = [];
      const words = new Set<string>();
      let batch: Record<string, unknown>[] = [];
      const flush = async () => {
        if (batch.length) await SignModel.insertMany(batch as never[], { ordered: false });
        batch = [];
      };
      const refuse = (what: string) => {
        refused += 1;
        if (examples.length < 10) examples.push(what);
      };
      for await (const line of gzipLines(bytes)) {
        if (!manifest) {
          manifest = signPackManifestV2Schema.parse(JSON.parse(line));
          continue;
        }
        const parsed = signPackSignV2Schema.safeParse(JSON.parse(line));
        if (!parsed.success) {
          refuse("an entry with missing fields");
          continue;
        }
        const sign = parsed.data;
        if (words.has(sign.word)) {
          refuse(`"${sign.word}": listed twice`);
          continue;
        }
        let frames: number[][];
        try {
          frames = decodeTrack(sign.data, sign.frames, manifest.scale);
        } catch {
          refuse(`"${sign.word}": wrong size`);
          continue;
        }
        const problem = trackProblem(frames, 0.5);
        if (problem) {
          refuse(`"${sign.word}": ${problem}`);
          continue;
        }
        words.add(sign.word);
        batch.push({
          word: sign.word,
          displayWord: sign.word,
          gloss: sign.gloss,
          source: sign.source,
          quality: sign.quality,
          signer: sign.signer ?? undefined,
          packVersion: packId,
          featureLayout: manifest.featureLayout,
          frames: sign.frames,
          fps: sign.fps,
          aspect: manifest.aspect,
          data: Buffer.from(manifest.scale === TRACK_SCALE ? sign.data : encodeTrack(frames), "base64"),
        });
        signs += 1;
        if (batch.length >= 300) await flush();
      }
      await flush();
      if (!manifest) throw new Error("The pack is empty.");
      const letters = [...words].filter((w) => LETTER.test(w)).length;
      pack.set({
        status: signs > 0 ? "ready" : "failed",
        error: signs > 0 ? null : "No usable sign was found in this pack.",
        labelsCount: signs,
        stats: { signs, letters, refused, examples, generatorUsed: Boolean(manifest.generator?.used), generatorCheck: manifest.generator?.check ?? null },
      });
      await pack.save();
      logger.info({ packId, signs, letters, refused }, "sign pack imported");
    } catch (err) {
      await SignModel.deleteMany({ packVersion: packId });
      pack.set({ status: "failed", error: err instanceof Error ? err.message.slice(0, 300) : "The pack could not be read." });
      await pack.save();
      logger.error({ err, packId }, "sign pack import failed");
      throw err;
    }
  };

  const rebuildAllTimelines = async (): Promise<number> => {
    const ids = await deps.lessons.lessonsWithTranscript();
    for (const lessonId of ids) await queue.enqueue(JOB_BUILD_TIMELINE, { lessonId });
    return ids.length;
  };

  const activatePack = async (actorId: string, packId: string | null) => {
    if (packId !== null) {
      const pack = await SignPackModel.findById(packId).lean<ISignPack>().exec();
      if (!pack) throw notFound("This sign pack does not exist.", { code: "NOT_FOUND" });
      if (pack.status !== "ready") throw forbidden("Only a pack that passed the check can be switched on.", { code: "PACK_NOT_READY" });
    }
    await deps.settings.setActiveSignPack(packId);
    const lessons = await rebuildAllTimelines();
    log(actorId, "signs.pack_activate", packId ?? "none");
    return { lessons, activePackId: packId };
  };

  const deletePack = async (actorId: string, packId: string) => {
    const pack = await SignPackModel.findById(packId);
    if (!pack) throw notFound("This sign pack does not exist.", { code: "NOT_FOUND" });
    if ((await deps.settings.activeSignPack()) === packId) {
      throw conflict("This pack is switched on. Switch another one on or turn it off first.", { code: "PACK_ACTIVE" });
    }
    await SignModel.deleteMany({ packVersion: packId });
    if (pack.fileKey) await getStorage().deleteObject(pack.fileKey).catch(() => undefined);
    await pack.deleteOne();
    log(actorId, "signs.pack_delete", packId, { title: pack.name });
    return { deleted: true };
  };

  const onJobRetry = async (job: { type: string; payload: Record<string, unknown> }) => {
    if (job.type === JOB_IMPORT_SIGN_PACK && typeof job.payload.packId === "string") {
      await SignPackModel.updateOne({ _id: job.payload.packId, status: "failed" }, { $set: { status: "checking", error: null } });
    }
  };

  // ---------------- teacher recordings & gesture editing ----------------

  const enqueueTimelinesForWord = async (word: string, skipLessonId?: string | null) => {
    const ids = await lessonsWithWord(word);
    for (const lid of ids) {
      if (skipLessonId && lid === skipLessonId) continue;
      await queue.enqueue(JOB_BUILD_TIMELINE, { lessonId: lid });
    }
  };

  const createContribution = async (teacherId: string, input: SignContributionInput) => {
    const word = normaliseSignWord(input.word);
    if (input.lectureId) await deps.lessons.canWatch({ id: teacherId, role: "teacher" }, input.lectureId);
    let frames: number[][];
    try {
      frames = decodeTrack(input.data, input.frames, TRACK_SCALE);
    } catch {
      throw badRequest("The sign recording data did not match the frame count.", { code: "VALIDATION_ERROR" });
    }
    const problem = trackProblem(frames, 0.3);
    if (problem) throw badRequest(problem, { code: "VALIDATION_ERROR" });
    const trimmed = trimAndResample(frames, RESAMPLE_FRAMES);
    if (!trimmed) throw badRequest("Your hands were not visible in the recording.", { code: "VALIDATION_ERROR" });

    const aspect = input.aspect ?? 1.333;
    const rawData = Buffer.from(input.data, "base64");
    const trimmedB64 = encodeTrack(trimmed, TRACK_SCALE);

    const contrib = await SignContributionModel.create({
      word,
      teacherId: new mongoose.Types.ObjectId(teacherId),
      lectureId: input.lectureId ? new mongoose.Types.ObjectId(input.lectureId) : null,
      featureLayout: FEATURE_LAYOUT,
      frames: input.frames,
      fps: input.fps,
      aspect,
      data: rawData,
      status: "pending",
      consentAt: new Date(),
    });

    await SignModel.findOneAndUpdate(
      { word, packVersion: teacherPack(teacherId) },
      {
        $set: {
          word,
          displayWord: word,
          source: "contributed",
          quality: "good",
          signer: teacherPack(teacherId),
          packVersion: teacherPack(teacherId),
          featureLayout: FEATURE_LAYOUT,
          frames: trimmed.length,
          fps: resampledFps(frames, trimmed.length, input.fps),
          aspect,
          data: Buffer.from(trimmedB64, "base64"),
          placeholder: false,
          contributionId: contrib._id,
        },
      },
      { upsert: true, returnDocument: "after" }
    );

    if (input.lectureId) await timelines.buildTimeline(input.lectureId);
    log(teacherId, "signs.record", String(contrib._id), { title: word, lectureId: input.lectureId ?? null }, "sign_contribution");

    return {
      id: String(contrib._id),
      word,
      status: contrib.status,
      frames: contrib.frames,
      fps: contrib.fps,
      aspect,
      lectureId: input.lectureId ?? null,
      createdAt: contrib.createdAt.toISOString(),
      preview: { frames: trimmed.length, fps: resampledFps(frames, trimmed.length, input.fps), aspect, scale: TRACK_SCALE, data: trimmedB64 },
    };
  };

  const myContributions = async (teacherId: string) => {
    const rows = await SignContributionModel.find({ teacherId: new mongoose.Types.ObjectId(teacherId) })
      .sort({ createdAt: -1 })
      .limit(200)
      .lean<ISignContribution[]>()
      .exec();
    const lectureIds = [...new Set(rows.map((r) => (r.lectureId ? String(r.lectureId) : null)).filter((v): v is string => Boolean(v)))];
    const titles = await deps.lessons.lessonTitles(lectureIds);
    return {
      items: rows.map((r) => ({
        id: String(r._id),
        word: r.word,
        approvedWord: r.approvedWord ?? null,
        status: r.status,
        reviewNote: r.reviewNote ?? null,
        lectureId: r.lectureId ? String(r.lectureId) : null,
        lectureTitle: r.lectureId ? (titles.get(String(r.lectureId)) ?? null) : null,
        frames: r.frames,
        fps: r.fps,
        createdAt: new Date(r.createdAt).toISOString(),
        reviewedAt: r.reviewedAt ? new Date(r.reviewedAt).toISOString() : null,
      })),
    };
  };

  const withdrawContribution = async (teacherId: string, contributionId: string) => {
    const contrib = await SignContributionModel.findOne({ _id: contributionId, teacherId: new mongoose.Types.ObjectId(teacherId) });
    if (!contrib) throw notFound("This sign recording does not exist.", { code: "NOT_FOUND" });
    if (contrib.status !== "pending") {
      throw conflict("This recording has already been reviewed and cannot be withdrawn.", { code: "ALREADY_REVIEWED" });
    }
    const lectureId = contrib.lectureId ? String(contrib.lectureId) : null;
    const word = contrib.word;
    await SignModel.deleteMany({ contributionId: contrib._id });
    await contrib.deleteOne();
    if (lectureId) await timelines.buildTimeline(lectureId);
    await enqueueTimelinesForWord(word, lectureId);
    log(teacherId, "signs.withdraw", contributionId, { title: word }, "sign_contribution");
    return { withdrawn: true };
  };

  const neededWords = async (teacherId: string) => {
    const lessonIds = await deps.lessons.teacherLessonIds(teacherId);
    if (!lessonIds.length) return { items: [] };
    const [timelinesList, covered] = await Promise.all([
      SignTimelineModel.find({ lectureId: { $in: lessonIds.map((lid) => new mongoose.Types.ObjectId(lid)) } })
        .select("missingWords")
        .lean(),
      SignContributionModel.find({ teacherId: new mongoose.Types.ObjectId(teacherId), status: { $in: ["pending", "approved"] } })
        .select("word")
        .lean(),
    ]);
    const done = new Set(covered.map((c) => c.word));
    const counts = new Map<string, { word: string; count: number; lessons: number }>();
    for (const tl of timelinesList) {
      for (const m of tl.missingWords ?? []) {
        if (!m.word || done.has(m.word)) continue;
        const cur = counts.get(m.word) ?? { word: m.word, count: 0, lessons: 0 };
        cur.count += m.count;
        cur.lessons += 1;
        counts.set(m.word, cur);
      }
    }
    const items = [...counts.values()].sort((a, b) => b.count - a.count).slice(0, 40);
    return { items };
  };

  const completeGestureEditing = async (teacherId: string, lessonId: string) => {
    const lesson = await deps.lessons.markGesturesCompleted(teacherId, lessonId);
    if (lesson.hasTranscript) await timelines.buildTimeline(lessonId);
    const recordedForLesson = await SignContributionModel.countDocuments({
      teacherId: new mongoose.Types.ObjectId(teacherId),
      lectureId: new mongoose.Types.ObjectId(lessonId),
      status: { $in: ["pending", "approved"] },
    });
    log(teacherId, "signs.complete_editing", lessonId, { title: lesson.title, recordedForLesson }, "lecture");
    return {
      lessonId,
      completed: true,
      recordedForLesson,
      signs: await lessonSigns({ id: teacherId, role: "teacher" }, lessonId),
    };
  };

  // ---------------- admin sign review & model training export ----------------

  const enrichContributions = async (rows: ISignContribution[]) => {
    const teacherIds = [...new Set(rows.map((r) => String(r.teacherId)))];
    const lectureIds = [...new Set(rows.map((r) => (r.lectureId ? String(r.lectureId) : null)).filter((v): v is string => Boolean(v)))];
    const [peopleList, titles] = await Promise.all([
      deps.people ? deps.people.byIds(teacherIds) : Promise.resolve([]),
      deps.lessons.lessonTitles(lectureIds),
    ]);
    const teachers = new Map(peopleList.map((p) => [p.id, { name: p.name, email: p.email }]));
    return { teachers, titles };
  };

  const listContributions = async (query: RecordingsQuery) => {
    const filter: Record<string, unknown> = {};
    if (query.status && query.status !== "all") filter.status = query.status;
    else if (!query.status) filter.status = "pending";
    if (query.word?.trim()) filter.word = { $regex: escapeRegex(normaliseSignWord(query.word)), $options: "i" };

    const [rows, pending, approved, rejected] = await Promise.all([
      SignContributionModel.find(filter).sort({ createdAt: filter.status === "pending" ? 1 : -1 }).limit(200).lean<ISignContribution[]>().exec(),
      SignContributionModel.countDocuments({ status: "pending" }),
      SignContributionModel.countDocuments({ status: "approved" }),
      SignContributionModel.countDocuments({ status: "rejected" }),
    ]);
    const { teachers, titles } = await enrichContributions(rows);
    return {
      counts: { pending, approved, rejected },
      items: rows.map((r) => contributionSummary(r, teachers, titles)),
    };
  };

  const getContribution = async (contributionId: string) => {
    const row = await SignContributionModel.findById(contributionId).select("+data").lean<ISignContribution>().exec();
    if (!row) throw notFound("This sign recording does not exist.", { code: "NOT_FOUND" });
    const { teachers, titles } = await enrichContributions([row]);

    const frames = decodeTrack(toBase64(row.data), row.frames, TRACK_SCALE);
    const trimmed = trimAndResample(frames, RESAMPLE_FRAMES) ?? frames;
    const targetWord = row.approvedWord ?? row.word;
    const activePack = await deps.settings.activeSignPack();
    const candidates = await SignModel.find({
      word: targetWord,
      packVersion: { $in: activePack ? [CONTRIBUTION_PACK, activePack] : [CONTRIBUTION_PACK] },
    })
      .select("+data packVersion frames fps aspect source")
      .lean<ISign[]>()
      .exec();
    const existing = candidates.find((c) => c.packVersion === CONTRIBUTION_PACK) ?? candidates.find((c) => c.packVersion === activePack);

    return {
      item: contributionSummary(row, teachers, titles),
      recording: {
        word: row.word,
        frames: trimmed.length,
        fps: row.fps,
        aspect: row.aspect ?? 1.333,
        scale: TRACK_SCALE,
        data: encodeTrack(trimmed, TRACK_SCALE),
      },
      existing: existing?.data
        ? {
            word: existing.word,
            frames: existing.frames ?? 0,
            fps: existing.fps ?? 20,
            aspect: existing.aspect ?? 1.333,
            scale: TRACK_SCALE,
            source: existing.source,
            data: toBase64(existing.data),
          }
        : null,
    };
  };

  const reviewContribution = async (adminId: string, contributionId: string, input: SignReviewInput) => {
    const contrib = await SignContributionModel.findById(contributionId).select("+data");
    if (!contrib) throw notFound("This sign recording does not exist.", { code: "NOT_FOUND" });
    const teacherId = String(contrib.teacherId);
    const targetWord = normaliseSignWord(input.word ?? contrib.word);
    const note = input.note?.trim() || null;

    if (input.decision === "approve") {
      const frames = decodeTrack(toBase64(contrib.data), contrib.frames, TRACK_SCALE);
      const trimmed = trimAndResample(frames, RESAMPLE_FRAMES);
      if (!trimmed) throw badRequest("The sign recording has no visible hand frames.", { code: "VALIDATION_ERROR" });

      await SignModel.findOneAndUpdate(
        { word: targetWord, packVersion: CONTRIBUTION_PACK },
        {
          $set: {
            word: targetWord,
            displayWord: targetWord,
            source: "contributed",
            quality: "good",
            signer: teacherPack(teacherId),
            packVersion: CONTRIBUTION_PACK,
            featureLayout: FEATURE_LAYOUT,
            frames: trimmed.length,
            fps: resampledFps(frames, trimmed.length, contrib.fps),
            aspect: contrib.aspect ?? 1.333,
            data: Buffer.from(encodeTrack(trimmed, TRACK_SCALE), "base64"),
            placeholder: false,
            contributionId: contrib._id,
          },
        },
        { upsert: true, returnDocument: "after" }
      );
      await SignModel.deleteMany({ packVersion: teacherPack(teacherId), word: { $in: [contrib.word, targetWord] } });

      contrib.set({
        status: "approved",
        approvedWord: targetWord,
        reviewNote: note,
        reviewedBy: new mongoose.Types.ObjectId(adminId),
        reviewedAt: new Date(),
      });
      await contrib.save();

      if (contrib.lectureId) await timelines.buildTimeline(String(contrib.lectureId));
      await enqueueTimelinesForWord(targetWord, contrib.lectureId ? String(contrib.lectureId) : null);
      if (targetWord !== contrib.word) await enqueueTimelinesForWord(contrib.word);

      void deps.notifications
        ?.notify(
          teacherId,
          "info",
          `Sign approved: "${targetWord}"`,
          note ?? "Your recorded avatar sign is now live for learners and saved to help improve the PSL model."
        )
        .catch(() => undefined);
      log(adminId, "signs.approve", contributionId, { title: targetWord }, "sign_contribution");
    } else {
      await SignModel.deleteMany({ contributionId: contrib._id });
      await SignModel.deleteMany({ packVersion: teacherPack(teacherId), word: contrib.word });

      contrib.set({
        status: "rejected",
        reviewNote: note,
        reviewedBy: new mongoose.Types.ObjectId(adminId),
        reviewedAt: new Date(),
      });
      await contrib.save();

      if (contrib.lectureId) await timelines.buildTimeline(String(contrib.lectureId));
      await enqueueTimelinesForWord(contrib.word, contrib.lectureId ? String(contrib.lectureId) : null);

      void deps.notifications
        ?.notify(
          teacherId,
          "warning",
          `Sign needs another recording: "${contrib.word}"`,
          note ?? "Please record the sign again with your hands and shoulders clearly visible."
        )
        .catch(() => undefined);
      log(adminId, "signs.reject", contributionId, { title: contrib.word }, "sign_contribution");
    }

    const { teachers, titles } = await enrichContributions([contrib.toObject()]);
    return contributionSummary(contrib.toObject(), teachers, titles);
  };

  const exportContributions = async (query: ExportQuery) => {
    const includePending = query.includePending === "true";
    const rows = await SignContributionModel.find({ status: includePending ? { $in: ["approved", "pending"] } : "approved" })
      .select("+data")
      .sort({ createdAt: 1 })
      .lean<ISignContribution[]>()
      .exec();
    const date = new Date().toISOString().slice(0, 10);
    const manifest = {
      type: "manifest",
      formatVersion: 2,
      name: "EduPercept teacher signs",
      version: `edupercept-teacher-signs-${date}`,
      language: "psl",
      featureLayout: FEATURE_LAYOUT,
      frames: 0,
      encoding: "int16-le-base64",
      scale: TRACK_SCALE,
      aspect: 1.333,
      words: rows.length,
      createdAt: new Date().toISOString(),
    };
    const lines = [JSON.stringify(manifest)];
    for (const r of rows) {
      lines.push(
        JSON.stringify({
          type: "sign",
          word: r.approvedWord ?? r.word,
          source: "real_clip",
          quality: "good",
          signer: teacherPack(String(r.teacherId)),
          frames: r.frames,
          fps: r.fps,
          aspect: r.aspect ?? 1.333,
          data: toBase64(r.data),
        })
      );
    }
    const bytes = gzipSync(Buffer.from(`${lines.join("\n")}\n`, "utf8"));
    return { bytes, filename: `edupercept-teacher-signs-${date}.signpack.gz`, count: rows.length };
  };

  return Object.freeze({
    lessonSigns,
    listPacks,
    uploadPack,
    importPack,
    activatePack,
    deletePack,
    onJobRetry,
    createContribution,
    myContributions,
    withdrawContribution,
    neededWords,
    completeGestureEditing,
    listContributions,
    getContribution,
    reviewContribution,
    exportContributions,
  });
};

export type SignsService = ReturnType<typeof makeSignsService>;
