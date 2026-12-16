/**
 * Job `lessons.process_video` (worker; HunarHubApp `pipeline/jobs.ts`):
 * 1. If there is an uploaded original (`source.status === "uploaded"`), encode AES-128 HLS in
 *    `lectures/<id>/v<N>/`, seal the key, switch `currentVersion`, and delete the original from R2.
 * 2. Extract mono 16 kHz mp3 audio, upload `lectures/<id>/audio.mp3`, transcribe via Groq Whisper
 *    (or MockSttProvider when GROQ_API_KEY is unset), save `TranscriptModel`, then build sign timeline.
 * One video encode runs at a time per worker process; captions & other jobs run concurrently.
 */
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { getStorage, logger, PermanentJobError, registerJobHandler, type IJob } from "../../../../shared/index.js";
import { JOB_PROCESS_LESSON, MAX_GROQ_BYTES } from "../constants/lessons.js";
import { LessonModel, type IVideoVersion, type LessonDoc } from "../models/lecture.model.js";
import { TranscriptModel } from "../models/transcript.model.js";
import type { LessonsDeps } from "../services/ports.js";
import { mergeChunks, spreadWords, type CaptionSegment } from "../utils/captions.js";
import {
  CHUNK_SECONDS,
  chunkStarts,
  cutAudio,
  DamagedVideoError,
  encodeEncryptedHls,
  extractAudio,
  inspectVideo,
  NoAudioError,
  playlistSeconds,
  probeDuration,
  type VideoInfo,
} from "../utils/ffmpeg.js";
import { getStt, SttRateLimitError } from "../utils/stt.js";
import { openVideoKey, sealVideoKey } from "../utils/videoKey.js";

let encoding: Promise<unknown> = Promise.resolve();
/** Encodes wait for each other; audio extraction and other jobs do not. */
const oneAtATime = <T>(run: () => Promise<T>): Promise<T> => {
  const next = encoding.then(run, run);
  encoding = next.catch(() => undefined);
  return next;
};

/** Overwrites then deletes (plain video keys must not linger on disk). */
const shred = async (file: string) => {
  await writeFile(file, randomBytes(32)).catch(() => undefined);
  await rm(file, { force: true }).catch(() => undefined);
};

async function encodeUploadedSource(
  lesson: LessonDoc,
  dir: string,
  playableBefore: boolean,
  setProgress: (progress: number) => Promise<void>
): Promise<{ original: string; info: VideoInfo }> {
  const source = lesson.source!;
  const lessonId = String(lesson._id);
  const storage = getStorage();
  if (!playableBefore) lesson.status = "encoding";
  lesson.set({ progress: 1, error: null });
  await lesson.save();

  // Clean up any half-finished pending version from an interrupted run
  const unfinished = lesson.videoVersions.filter((v) => v.status === "pending");
  for (const old of unfinished) await storage.deleteMany(await storage.listKeys(old.prefix));
  if (unfinished.length) lesson.videoVersions = lesson.videoVersions.filter((v) => v.status !== "pending") as never;

  const original = path.join(dir, `original${path.extname(source.key)}`);
  await storage.downloadToFile(source.key, original);
  await setProgress(8);
  const info = await inspectVideo(original);

  const out = path.join(dir, "hls");
  await mkdir(out, { recursive: true });
  const keyPath = path.join(dir, "video.key");
  const keyInfo = path.join(dir, "keyinfo.txt");
  const key = randomBytes(16);
  let copied = false;
  try {
    await writeFile(keyPath, key, { mode: 0o600 });
    await writeFile(keyInfo, `key://VIDEO_KEY\n${keyPath}\n${randomBytes(16).toString("hex")}\n`, { mode: 0o600 });
    let last = 8;
    ({ copied } = await oneAtATime(() =>
      encodeEncryptedHls(original, out, keyInfo, info, (percent) => {
        const progress = 8 + Math.round(percent * 0.42);
        if (progress >= last + 5) void setProgress((last = progress)).catch(() => undefined);
      })
    ));
  } finally {
    await shred(keyPath);
    await shred(keyInfo);
  }

  const files = (await readdir(out)).filter((f) => f === "index.m3u8" || /^seg_\d{3,5}\.ts$/.test(f)).sort();
  const seconds = playlistSeconds(await readFile(path.join(out, "index.m3u8"), "utf8").catch(() => ""));
  if (files.length < 2 || (info.durationSec > 0 && Math.abs(seconds - info.durationSec) > Math.max(2, info.durationSec * 0.01))) {
    throw new Error(`The encrypted video does not match the original (${seconds.toFixed(1)} s of ${info.durationSec.toFixed(1)} s).`);
  }

  const version = Math.max(0, ...lesson.videoVersions.map((v) => v.version)) + 1;
  const prefix = `lectures/${lessonId}/v${version}/`;
  lesson.videoVersions.push({ version, prefix, files, status: "pending", ...sealVideoKey(key) });
  key.fill(0);
  await lesson.save();
  await setProgress(52);

  let total = 0;
  const waiting = [...files];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let name = waiting.shift(); name; name = waiting.shift()) {
        const body = await readFile(path.join(out, name));
        await storage.putObject(`${prefix}${name}`, body, name.endsWith(".m3u8") ? "application/vnd.apple.mpegurl" : "video/mp2t");
        if ((await storage.sizeOf(`${prefix}${name}`)) !== body.length) throw new Error(`Part ${name} was not stored`);
        total += body.length;
      }
    })
  );

  const now = new Date();
  for (const old of lesson.videoVersions) if (old.version !== version && old.status === "ready") Object.assign(old, { status: "deleted", deletedAt: now });
  lesson.videoVersions.find((v) => v.version === version)!.status = "ready";
  lesson.set({
    currentVersion: version,
    uploaded: true,
    progress: 58,
    error: null,
    sizeBytes: total,
    durationSec: Math.round(info.durationSec) || lesson.durationSec,
    captionsReviewed: false,
    videoMime: "application/vnd.apple.mpegurl",
  });
  lesson.source = { ...source, status: "encoded" };
  lesson.markModified("source");
  await lesson.save();

  await storage.deleteObject(source.key);
  lesson.source = null;
  lesson.markModified("source");
  await lesson.save();
  logger.info({ lessonId, version, parts: files.length - 1, copied, bytes: total }, "lesson video encrypted");
  return { original, info };
}

async function extractFromCurrentHls(lesson: LessonDoc, dir: string, audioPath: string): Promise<void> {
  const version = lesson.videoVersions.find((v: IVideoVersion) => v.version === lesson.currentVersion && v.status === "ready");
  if (!version?.keyCipher) throw new PermanentJobError("The lesson video is missing.");
  const storage = getStorage();
  for (const name of version.files) await storage.downloadToFile(`${version.prefix}${name}`, path.join(dir, name));
  const keyPath = path.join(dir, "hls.key");
  try {
    await writeFile(keyPath, openVideoKey(version), { mode: 0o600 });
    const playlist = (await readFile(path.join(dir, "index.m3u8"), "utf8")).replace(/URI="[^"]*"/g, `URI="${keyPath.split(path.sep).join("/")}"`);
    await writeFile(path.join(dir, "index.m3u8"), playlist);
    await extractAudio(path.join(dir, "index.m3u8"), audioPath, ["-allowed_extensions", "ALL", "-protocol_whitelist", "file,crypto"]);
  } finally {
    await shred(keyPath);
  }
}

export const processLessonVideo = async (
  job: IJob,
  saveProgress: (p: Record<string, unknown>) => Promise<void> = async () => undefined,
  deps?: LessonsDeps
) => {
  const lessonId = String(job.payload.lessonId ?? "");
  const lesson = await LessonModel.findById(lessonId);
  const source = lesson?.source;
  const hasWaitingSource = source?.status === "uploaded";
  const hasCurrentHls = Boolean(lesson && lesson.currentVersion > 0 && lesson.videoVersions.some((v) => v.version === lesson.currentVersion && v.status === "ready"));
  if (!lesson || lesson.deletedAt || (!hasWaitingSource && !hasCurrentHls)) {
    throw new PermanentJobError("Nothing to process for this lesson.");
  }

  const storage = getStorage();
  const playableBefore = hasCurrentHls;
  const setProgress = async (progress: number, status?: string) => {
    await LessonModel.updateOne({ _id: lesson._id }, { $set: { progress, ...(status ? { status } : {}) } });
    await saveProgress({ percent: progress });
  };

  const dir = await mkdtemp(path.join(tmpdir(), "ep-lesson-"));
  try {
    const encoded = hasWaitingSource ? await encodeUploadedSource(lesson, dir, playableBefore, (p) => setProgress(p)) : null;
    if (encoded && !encoded.info.audioCodec) {
      // Silent video (no audio stream): playable without captions
      await LessonModel.updateOne({ _id: lesson._id }, { $set: { status: "ready", progress: 100, error: null } });
      await saveProgress({ percent: 100 });
      return;
    }

    await setProgress(encoded ? 62 : 10, "extracting");
    const audioPath = path.join(dir, "audio.mp3");
    try {
      if (encoded) await extractAudio(encoded.original, audioPath);
      else await extractFromCurrentHls(lesson, dir, audioPath);
    } catch (err) {
      if (err instanceof NoAudioError) {
        if (encoded) {
          await LessonModel.updateOne({ _id: lesson._id }, { $set: { status: "ready", progress: 100, error: null } });
          await saveProgress({ percent: 100 });
          return;
        }
        throw new PermanentJobError(err.message);
      }
      throw err;
    }

    const duration = await probeDuration(audioPath);
    const audioKey = `lectures/${lessonId}/audio.mp3`;
    await storage.putObject(audioKey, await readFile(audioPath), "audio/mpeg");
    lesson.audioKey = audioKey;
    if (!lesson.durationSec && duration > 0) lesson.durationSec = Math.round(duration);

    const from = encoded ? 70 : 25;
    await setProgress(from, "transcribing");
    const size = (await stat(audioPath)).size;
    const starts = size <= MAX_GROQ_BYTES && duration <= CHUNK_SECONDS * 1.5 ? [0] : chunkStarts(duration);
    const stt = getStt();
    const pieces: { offset: number; segments: CaptionSegment[] }[] = [];
    for (const [i, start] of starts.entries()) {
      let file = audioPath;
      if (starts.length > 1) {
        file = path.join(dir, `chunk-${i}.mp3`);
        await cutAudio(audioPath, file, start, CHUNK_SECONDS);
      }
      const bytes = await readFile(file);
      const result = await stt.transcribe(bytes, { filename: "audio.mp3", language: "en" });
      pieces.push({ offset: start, segments: result.segments });
      await setProgress(from + Math.round(((i + 1) / starts.length) * (92 - from)));
    }

    const segments = mergeChunks(pieces).map((s) => (s.words.length ? s : { ...s, words: spreadWords(s.text, s.start, s.end) }));
    if (!segments.length) {
      throw new PermanentJobError("No speech was found in this video, so there are no captions to make.");
    }

    const previous = lesson.transcriptId ? await TranscriptModel.findById(lesson.transcriptId).select("version").lean() : null;
    const transcript = await TranscriptModel.create({
      lectureId: lesson._id,
      language: "en",
      segments,
      source: stt.name === "mock-stt" ? "mock" : "groq",
      version: (previous?.version ?? 0) + 1,
    });

    const nextStatus = lesson.published ? "generating_signs" : "needs_review";
    lesson.set({
      transcriptId: transcript._id,
      captionsReviewed: false,
      status: nextStatus,
      progress: nextStatus === "needs_review" ? 100 : 95,
      error: null,
    });
    await lesson.save();
    await saveProgress({ percent: nextStatus === "needs_review" ? 100 : 95 });
    await deps?.assistant?.indexLesson(lessonId).catch(() => undefined);

    if (deps?.signs) {
      await deps.signs.buildTimeline(lessonId);
    } else if (lesson.published) {
      await LessonModel.updateOne({ _id: lesson._id }, { $set: { status: "ready", progress: 100 } });
    }
    logger.info({ lessonId, segments: segments.length, stt: stt.name }, "lesson captions generated");
  } catch (err) {
    if (err instanceof DamagedVideoError && source) {
      await storage.deleteObject(source.key).catch(() => undefined);
      await LessonModel.updateOne({ _id: lessonId }, { $set: { source: null, status: playableBefore ? "ready" : "failed", error: err.message, progress: 0 } });
      throw new PermanentJobError(err.message);
    }
    if (err instanceof SttRateLimitError) {
      throw err;
    }
    throw err;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
};

/** Last attempt failed: the teacher sees why (a replacement whose encode failed keeps the working video). */
const onFinalFailure = async (job: IJob, message: string) => {
  const lesson = await LessonModel.findById(String(job.payload.lessonId ?? ""));
  if (!lesson) return;
  const playable = lesson.videoVersions.some((v) => v.version === lesson.currentVersion && v.status === "ready");
  const keepReady = playable && lesson.status === "encoding";
  await LessonModel.updateOne({ _id: lesson._id }, { $set: { status: keepReady ? "ready" : "failed", error: message.slice(0, 500), progress: 0 } });
};

export const registerLessonJobs = (deps?: LessonsDeps): void => {
  const handler = Object.assign(
    (job: IJob, ctx: { saveProgress: (p: Record<string, unknown>) => Promise<void> }) => processLessonVideo(job, ctx.saveProgress, deps),
    { onFinalFailure }
  );
  registerJobHandler(JOB_PROCESS_LESSON, handler);
};
