/**
 * Watching a lesson (security guide, HunarHubApp `lms/secureVideo.ts`):
 * play session (who may watch is checked, logged, watermark text made HERE) → the playlist, rewritten
 * so every part is a 5-minute R2 link and the key URI points at our key route → the key route answers
 * the 16 raw bytes to an allowed, signed-in person only. The desktop app fetches all three in its main
 * process (epmedia://), so the page never holds a token.
 */
import mongoose from "mongoose";
import { getStorage, logger, notFound } from "../../../../shared/index.js";
import { HLS_FILE_NAME, KEY_ANOMALY, SEGMENT_LINK_SECONDS } from "../constants/lessons.js";
import { LessonModel, type ILesson, type IVideoVersion } from "../models/lecture.model.js";
import { TranscriptModel } from "../models/transcript.model.js";
import { buildVtt, toCues, type CaptionSegment } from "../utils/captions.js";
import { openVideoKey } from "../utils/videoKey.js";
import type { LessonsDeps, Viewer } from "./ports.js";

const str = (v: unknown) => String(v);
const gone = () => notFound("This lesson does not exist or you cannot watch it.", { code: "NOT_FOUND" });
const currentOf = (l: Pick<ILesson, "currentVersion" | "videoVersions">) => l.videoVersions.find((v) => v.version === l.currentVersion && v.status === "ready");
const pktStamp = (at: Date) => at.toLocaleString("en-GB", { timeZone: "Asia/Karachi", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

export const makePlaybackService = (deps: LessonsDeps) => {
  const log = (actorId: string, action: string, targetId: string, meta: Record<string, unknown> = {}) =>
    void deps.activity?.log({ actorId, action, targetType: "lecture", targetId, meta }).catch(() => undefined);

  /**
   * May this person watch? Students: published, not deleted, and ENROLLED. Teachers: their own lesson.
   * The same "not found" whether it exists or not.
   */
  const watchable = async (viewer: Viewer, lessonId: string): Promise<ILesson> => {
    if (viewer.role === "student") {
      const lesson = await LessonModel.findOne({ _id: lessonId, published: true, deletedAt: null }).lean<ILesson>().exec();
      if (!lesson || !(await deps.courses.isEnrolled(viewer.id, str(lesson.courseId)))) throw gone();
      return lesson;
    }
    const lesson = await LessonModel.findOne({ _id: lessonId, teacherId: new mongoose.Types.ObjectId(viewer.id), deletedAt: null }).lean<ILesson>().exec();
    if (!lesson) throw gone();
    return lesson;
  };

  /** Start watching: the playlist path (for the desktop main process) and the server-made watermark. */
  const playSession = async (viewer: Viewer, lessonId: string) => {
    const lesson = await watchable(viewer, lessonId);
    if (!currentOf(lesson)) throw notFound("This lesson's video is not ready yet.", { code: "VIDEO_NOT_READY" });
    const name = await deps.people.nameOf(viewer.id);
    log(viewer.id, "lesson.play", lessonId, { title: lesson.title });
    return {
      playlistPath: `/api/lessons/${viewer.role}/lessons/${lessonId}/playlist.m3u8`,
      watermarkText: `${name ?? "EduPercept"} • ID ${viewer.id.slice(-8).toUpperCase()} • ${pktStamp(new Date())} PKT`,
      expiresInSec: SEGMENT_LINK_SECONDS,
    };
  };

  /** The current version's playlist with 5-minute part links and our key route as the key URI. */
  const playlist = async (viewer: Viewer, lessonId: string): Promise<string> => {
    const lesson = await watchable(viewer, lessonId);
    const version = currentOf(lesson);
    if (!version) throw gone();
    const storage = getStorage();
    const text = (await storage.getObject(`${version.prefix}index.m3u8`)).toString("utf8");
    const keyUri = `/api/lessons/${viewer.role}/lessons/${lessonId}/key?v=${version.version}`;
    const lines = await Promise.all(
      text.split(/\r?\n/).map(async (line) => {
        const trimmed = line.trim();
        if (trimmed.startsWith("#EXT-X-KEY")) return trimmed.replace(/URI="[^"]*"/, `URI="${keyUri}"`);
        if (!trimmed || trimmed.startsWith("#")) return trimmed;
        const name = trimmed.split("/").pop() ?? "";
        // Only parts stored for this version; anything else is dropped, never fetched
        if (!HLS_FILE_NAME.test(name) || !version.files.includes(name) || name === "index.m3u8") return null;
        return (await storage.presignGet(`${version.prefix}${name}`, SEGMENT_LINK_SECONDS)).url;
      })
    );
    return lines.filter((l): l is string => l !== null).join("\n");
  };

  /** The 16 raw key bytes of one version (the current one, or one replaced a few minutes ago). */
  const key = async (viewer: Viewer, lessonId: string, versionNumber: number): Promise<Buffer> => {
    const lesson = await watchable(viewer, lessonId);
    const version = lesson.videoVersions.find((v: IVideoVersion) => v.version === versionNumber && (v.status === "ready" || v.status === "deleted"));
    if (!version?.keyCipher) throw gone();
    log(viewer.id, "lesson.key", lessonId, { version: versionNumber });
    void checkKeyAnomaly(viewer.id);
    return openVideoKey(version);
  };

  /** Keys of many different lessons in a short time: logged for the admins as a warning sign. */
  const checkKeyAnomaly = async (userId: string) => {
    if (!deps.activity) return;
    const since = new Date(Date.now() - KEY_ANOMALY.minutes * 60_000);
    const lessons = await deps.activity.distinctTargets(userId, "lesson.key", since).catch(() => 0);
    if (lessons < KEY_ANOMALY.lessons) return;
    if ((await deps.activity.distinctTargets(userId, "security.key_anomaly", since).catch(() => 1)) > 0) return;
    logger.warn({ userId, lessons }, "video key anomaly");
    void deps.activity.log({ actorId: userId, action: "security.key_anomaly", targetType: "user", targetId: userId, meta: { lessons } });
  };

  /** The lesson page for a student: the lesson, the course's other lessons and their saved place. */
  const studentLesson = async (studentId: string, lessonId: string) => {
    const lesson = await watchable({ id: studentId, role: "student" }, lessonId);
    const [siblings, place] = await Promise.all([
      LessonModel.find({ courseId: lesson.courseId, published: true, deletedAt: null }).sort({ order: 1, createdAt: 1 }).select("title durationSec").lean<ILesson[]>().exec(),
      deps.courses.progressOf(studentId, str(lesson.courseId), lessonId),
    ]);
    const index = siblings.findIndex((s) => str(s._id) === lessonId);
    return {
      id: lessonId,
      courseId: str(lesson.courseId),
      title: lesson.title,
      description: lesson.description ?? "",
      durationSec: lesson.durationSec ?? null,
      playable: Boolean(currentOf(lesson)),
      hasCaptions: Boolean(lesson.transcriptId),
      hasSigns: Boolean(lesson.timelineId),
      positionSec: place?.positionSec ?? 0,
      completed: place?.completed ?? false,
      previousId: index > 0 ? str(siblings[index - 1]!._id) : null,
      nextId: index >= 0 && index < siblings.length - 1 ? str(siblings[index + 1]!._id) : null,
    };
  };

  const saveProgress = async (studentId: string, lessonId: string, input: { positionSec: number; completed?: boolean; watchedSec?: number }) => {
    const lesson = await watchable({ id: studentId, role: "student" }, lessonId);
    const result = await deps.courses.saveProgress(studentId, str(lesson.courseId), lessonId, input);
    if (!result) throw gone();
    return result;
  };

  /** Captions (cues + WebVTT) for a lesson the viewer can watch. */
  const captions = async (viewer: Viewer, lessonId: string) => {
    const lesson = await watchable(viewer, lessonId);
    if (!lesson.transcriptId) return { cues: [], vtt: "WEBVTT\n\n", language: "en" };
    const transcript = await TranscriptModel.findById(lesson.transcriptId).lean();
    const segments: CaptionSegment[] = (transcript?.segments ?? []).map((s) => ({
      start: Number(s.start ?? 0),
      end: Number(s.end ?? 0),
      text: String(s.text ?? ""),
      words: (s.words ?? []).map((w) => ({ w: String(w.w ?? ""), start: Number(w.start ?? 0), end: Number(w.end ?? 0) })),
    }));
    const cues = toCues(segments).map((c) => ({ start: c.start, end: c.end, text: c.lines.join(" ") }));
    return { cues, vtt: buildVtt(segments), language: transcript?.language ?? "en" };
  };

  /** Port for `modules/signs`: checks watch permission and returns the active timeline id. */
  const canWatch = async (viewer: Viewer, lessonId: string) => {
    const lesson = await watchable(viewer, lessonId);
    return { id: str(lesson._id), timelineId: lesson.timelineId ? str(lesson.timelineId) : null };
  };

  /** Port for `modules/signs`: reads transcript word timings for timeline generation. */
  const transcriptForSigns = async (lessonId: string) => {
    const lesson = await LessonModel.findById(lessonId).select("transcriptId published status teacherId").lean<ILesson>().exec();
    if (!lesson?.transcriptId) return null;
    const transcript = await TranscriptModel.findById(lesson.transcriptId).select("version segments").lean();
    if (!transcript) return null;
    const words = (transcript.segments ?? []).flatMap((s) =>
      (s.words ?? []).map((w) => ({ w: String(w.w ?? ""), start: Number(w.start ?? 0), end: Number(w.end ?? 0) }))
    );
    return { teacherId: str(lesson.teacherId), version: transcript.version ?? 1, published: Boolean(lesson.published), status: lesson.status, words };
  };

  /** Port for `modules/signs`: stores the newly built timeline on the lesson and finishes `generating_signs`. */
  const onTimelineBuilt = async (lessonId: string, timelineId: string) => {
    const lesson = await LessonModel.findById(lessonId).select("published status").lean<ILesson>().exec();
    if (!lesson) return;
    const ready = Boolean(lesson.published) || lesson.status === "generating_signs";
    await LessonModel.updateOne(
      { _id: lessonId },
      { $set: { timelineId: new mongoose.Types.ObjectId(timelineId), ...(ready ? { status: "ready", progress: 100 } : {}) } }
    );
  };

  const lessonsWithTranscript = async () => {
    const ids = await LessonModel.find({ transcriptId: { $ne: null }, deletedAt: null }).distinct("_id");
    return ids.map((v) => str(v));
  };

  /** Port for `modules/signs`: marks captions/gestures reviewed when teacher completes gesture editing. */
  const markGesturesCompleted = async (teacherId: string, lessonId: string) => {
    const lesson = await watchable({ id: teacherId, role: "teacher" }, lessonId);
    if (lesson.transcriptId) {
      await LessonModel.updateOne(
        { _id: lessonId },
        {
          $set: {
            captionsReviewed: true,
            ...(lesson.status === "needs_review" ? { status: "ready", progress: 100 } : {}),
          },
        }
      );
    }
    return { id: str(lesson._id), title: lesson.title, hasTranscript: Boolean(lesson.transcriptId) };
  };

  /** Port for `modules/signs`: active transcript-backed lessons owned by a teacher. */
  const teacherLessonIds = async (teacherId: string) => {
    const ids = await LessonModel.find({ teacherId: new mongoose.Types.ObjectId(teacherId), transcriptId: { $ne: null }, deletedAt: null }).distinct("_id");
    return ids.map((v) => str(v));
  };

  /** Port for `modules/signs`: looks up lesson titles for a set of ids. */
  const lessonTitles = async (ids: string[]) => {
    const valid = ids.filter((id) => mongoose.isValidObjectId(id));
    if (!valid.length) return new Map<string, string>();
    const rows = await LessonModel.find({ _id: { $in: valid } }).select("title").lean<ILesson[]>().exec();
    return new Map(rows.map((r) => [str(r._id), r.title]));
  };

  const assistantLessonCaptions = async (viewer: Viewer, lessonId: string) => {
    try {
      const lesson = await watchable(viewer, lessonId);
      const transcript = lesson.transcriptId ? await TranscriptModel.findById(lesson.transcriptId).select("segments").lean() : null;
      const text = (transcript?.segments ?? []).map((s) => s.text?.trim()).filter(Boolean).join(" ");
      return { title: lesson.title, captions: text || null };
    } catch {
      return null;
    }
  };

  return Object.freeze({
    playSession,
    playlist,
    key,
    studentLesson,
    saveProgress,
    captions,
    canWatch,
    transcriptForSigns,
    onTimelineBuilt,
    lessonsWithTranscript,
    markGesturesCompleted,
    teacherLessonIds,
    lessonTitles,
    assistantLessonCaptions,
  });
};

export type PlaybackService = ReturnType<typeof makePlaybackService>;
