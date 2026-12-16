/**
 * Lessons for teachers: draft lessons from chosen videos, resumable uploads of the ORIGINAL straight to
 * R2 (multipart; `incoming/<id>/`), then one job that makes the encrypted version (events/videoJob.ts).
 * Rename, describe, publish, order, delete (soft, restorable), restore, retry, and the daily purge.
 * Same records and R2 layout as HunarHubApp `lms/lessonUploads.ts` + `lms/secureVideo.ts`.
 */
import mongoose from "mongoose";
import { badRequest, config, conflict, getStorage, logger, notFound, queue, tooManyRequests, type StoredPart } from "../../../../shared/index.js";
import { ABANDONED_DAYS, JOB_PROCESS_LESSON, MAX_WAITING_LESSONS, MiB, PART_LINK_SECONDS, VIDEO_EXTENSIONS, WAITING_STATUSES } from "../constants/lessons.js";
import { LessonModel, type ILesson, type IVideoSource, type LessonDoc } from "../models/lecture.model.js";
import { TranscriptModel } from "../models/transcript.model.js";
import { spreadWords } from "../utils/captions.js";
import { isVideoKeyConfigured } from "../utils/videoKey.js";
import type { CaptionsUpdateInput, LessonBatchInput, LessonSourceInput, LessonUpdateInput } from "../validator/lessons.validator.js";
import type { LessonsDeps } from "./ports.js";

const str = (v: unknown) => String(v);
const iso = (d?: Date | null) => (d ? new Date(d).toISOString() : null);
const missing = () => notFound("This lesson does not exist or is not yours.", { code: "NOT_FOUND" });

/** R2: same size for every part but the last, at least 5 MiB, at most 10,000 parts. */
export const partSizeFor = (size: number): number => Math.max(32 * MiB, Math.ceil(size / 10_000 / MiB) * MiB);
const partCount = (size: number, partSize: number) => Math.max(1, Math.ceil(size / partSize));
const expectedPartSize = (n: number, size: number, partSize: number) => (n < partCount(size, partSize) ? partSize : size - partSize * (partCount(size, partSize) - 1));
const sourceKey = (lessonId: string, mime: string) => `incoming/${lessonId}/original.${VIDEO_EXTENSIONS[mime as keyof typeof VIDEO_EXTENSIONS] ?? "mp4"}`;

/** A lesson that never got a video (upload cancelled or abandoned): nothing to keep. */
export const isDraftLesson = (l: Pick<ILesson, "currentVersion" | "videoKey">) => !l.currentVersion && !l.videoKey;
export const hasReadyVideo = (l: Pick<ILesson, "currentVersion" | "videoVersions">) => l.videoVersions.some((v) => v.version === l.currentVersion && v.status === "ready");

/** What a teacher sees for one lesson. */
export const teacherLessonView = (l: ILesson) => ({
  id: str(l._id),
  courseId: str(l.courseId),
  title: l.title,
  description: l.description ?? "",
  order: l.order ?? 0,
  published: Boolean(l.published),
  status: l.status,
  progress: l.progress ?? 0,
  error: l.error ?? null,
  durationSec: l.durationSec ?? null,
  sizeBytes: l.sizeBytes ?? null,
  playable: hasReadyVideo(l),
  captionsReviewed: Boolean(l.captionsReviewed),
  hasCaptions: Boolean(l.transcriptId),
  hasSigns: Boolean(l.timelineId),
  upload: l.source && (l.source.status === "uploading" || l.source.status === "uploaded") ? { status: l.source.status, filename: l.source.filename ?? "", sizeBytes: l.source.sizeBytes ?? 0, replacing: !isDraftLesson(l) } : null,
  createdAt: iso(l.createdAt),
});

export const makeLessonsService = (deps: LessonsDeps) => {
  const log = (actorId: string | null, action: string, targetId: string, meta: Record<string, unknown> = {}) =>
    void deps.activity?.log({ actorId, action, targetType: "lecture", targetId, meta }).catch(() => undefined);

  const ownCourse = async (teacherId: string, courseId: string) => {
    const course = await deps.courses.ownedCourse(teacherId, courseId);
    if (!course) throw notFound("This course does not exist or is not yours.", { code: "NOT_FOUND" });
    return course;
  };

  /** The teacher's own lesson (deleted ones only when asked). */
  const ownLesson = async (teacherId: string, lessonId: string, includeDeleted = false): Promise<LessonDoc> => {
    const lesson = await LessonModel.findOne({ _id: lessonId, teacherId: new mongoose.Types.ObjectId(teacherId), ...(includeDeleted ? {} : { deletedAt: null }) });
    if (!lesson) throw missing();
    return lesson;
  };

  const assertVideoReady = () => {
    if (!isVideoKeyConfigured()) throw conflict("Lesson videos are not set up on the server yet (VIDEO_KEY_MASTER_KEY).", { code: "VIDEO_NOT_SET_UP" });
  };

  const assertSizes = async (sizes: number[]) => {
    const maxMB = await deps.settings.maxUploadMB();
    const index = sizes.findIndex((s) => s > maxMB * MiB);
    if (index >= 0) throw badRequest(`A lesson video can be at most ${maxMB} MB.`, { code: "FILE_TOO_LARGE", maxMB, index });
  };

  /** Removes an original (unfinished upload or waiting file). Safe when there is none. */
  const dropSource = async (lesson: LessonDoc) => {
    const source = lesson.source;
    if (!source) return;
    const storage = getStorage();
    if (source.uploadId) await storage.abortMultipart(source.key, source.uploadId).catch(() => undefined);
    await storage.deleteObject(source.key).catch(() => undefined);
    lesson.source = null;
    lesson.markModified("source");
  };

  // ---------------- lists ----------------

  const deletedCutoff = () => new Date(Date.now() - config.video.purgeAfterDays * 86_400_000);

  const courseLessons = async (teacherId: string, courseId: string) => {
    await ownCourse(teacherId, courseId);
    const cid = new mongoose.Types.ObjectId(courseId);
    const [lessons, deleted] = await Promise.all([
      LessonModel.find({ courseId: cid, deletedAt: null }).sort({ order: 1, createdAt: 1 }).select("-videoVersions.keyCipher -videoVersions.keyIv -videoVersions.keyTag").lean<ILesson[]>().exec(),
      LessonModel.find({ courseId: cid, deletedAt: { $ne: null, $gt: deletedCutoff() } }).sort({ deletedAt: -1 }).select("title deletedAt").lean<ILesson[]>().exec(),
    ]);
    return {
      lessons: lessons.map(teacherLessonView),
      deleted: deleted.map((l) => ({ id: str(l._id), title: l.title, deletedAt: iso(l.deletedAt), purgeAt: iso(new Date(+l.deletedAt! + config.video.purgeAfterDays * 86_400_000)) })),
      videoReady: isVideoKeyConfigured(),
    };
  };

  // ---------------- uploads ----------------

  /** Draft lessons for the chosen videos, in the order given, after the course's last lesson. */
  const createBatch = async (teacherId: string, courseId: string, input: LessonBatchInput) => {
    assertVideoReady();
    await ownCourse(teacherId, courseId);
    await assertSizes(input.videos.map((v) => v.size));
    const tid = new mongoose.Types.ObjectId(teacherId);
    const cid = new mongoose.Types.ObjectId(courseId);
    const [waiting, first] = await Promise.all([
      LessonModel.countDocuments({ teacherId: tid, deletedAt: null, status: { $in: WAITING_STATUSES } }),
      LessonModel.countDocuments({ courseId: cid, deletedAt: null }),
    ]);
    if (waiting + input.videos.length > MAX_WAITING_LESSONS) throw tooManyRequests(`You have ${waiting} videos uploading or waiting. Let some finish first (at most ${MAX_WAITING_LESSONS}).`, { code: "TOO_MANY_WAITING" });
    const docs = input.videos.map((v, i) => {
      const lesson = new LessonModel({ courseId: cid, teacherId: tid, title: v.title, description: v.description, order: first + i, status: "uploading", uploaded: false, sizeBytes: v.size });
      lesson.source = { key: sourceKey(str(lesson._id), v.mime), filename: v.filename, mime: v.mime, sizeBytes: v.size, partSize: partSizeFor(v.size), status: "uploading" };
      return lesson;
    });
    await LessonModel.insertMany(docs);
    return { lessons: docs.map((l) => ({ lessonId: str(l._id), title: l.title })) };
  };

  /** Replace a lesson's video: a new original to upload. The current video keeps playing meanwhile. */
  const startReplace = async (teacherId: string, lessonId: string, input: LessonSourceInput) => {
    assertVideoReady();
    const lesson = await ownLesson(teacherId, lessonId);
    if (lesson.status === "encoding") throw conflict("This lesson's video is being prepared. Try again when it is ready.", { code: "NOT_READY" });
    await assertSizes([input.size]);
    await dropSource(lesson);
    lesson.source = { key: sourceKey(lessonId, input.mime), filename: input.filename, mime: input.mime, sizeBytes: input.size, partSize: partSizeFor(input.size), status: "uploading" };
    if (!hasReadyVideo(lesson)) lesson.status = "uploading";
    await lesson.save();
    return { lessonId };
  };

  /** The parts still to send (with 6-hour links) and the ones already stored, so an upload resumes. */
  const uploadParts = async (teacherId: string, lessonId: string) => {
    const lesson = await ownLesson(teacherId, lessonId);
    const source = lesson.source as IVideoSource | null | undefined;
    if (!source || source.status !== "uploading" || !source.sizeBytes || !source.partSize) throw notFound("Nothing to upload for this lesson.", { code: "NOT_FOUND" });
    const storage = getStorage();
    const { sizeBytes, partSize } = source;
    let done: number[] = [];
    if (source.uploadId) {
      try {
        done = (await storage.listParts(source.key, source.uploadId)).filter((p) => p.size === expectedPartSize(p.partNumber, sizeBytes, partSize)).map((p) => p.partNumber);
      } catch {
        source.uploadId = null; // expired or aborted: start again
      }
    }
    if (!source.uploadId) {
      source.uploadId = await storage.startMultipart(source.key, source.mime ?? "video/mp4");
      lesson.markModified("source");
      await lesson.save();
    }
    const uploadId = source.uploadId;
    const left = Array.from({ length: partCount(sizeBytes, partSize) }, (_, i) => i + 1).filter((n) => !done.includes(n));
    const parts = await Promise.all(left.map(async (partNumber) => ({ partNumber, url: await storage.presignPart(source.key, uploadId, partNumber, PART_LINK_SECONDS) })));
    return { sizeBytes, partSize, parts, done };
  };

  /** Every part arrived: join them, check the size, and queue the encrypting. */
  const completeUpload = async (teacherId: string, lessonId: string) => {
    const lesson = await ownLesson(teacherId, lessonId);
    const source = lesson.source as IVideoSource | null | undefined;
    if (!source) throw missing();
    if (source.status === "uploaded") return teacherLessonView(lesson.toObject());
    const notAll = () => badRequest("Some of the video has not arrived yet. The app sends the rest when it can.", { code: "UPLOAD_MISSING" });
    if (!source.uploadId || !source.sizeBytes || !source.partSize) throw notAll();
    const storage = getStorage();
    const { sizeBytes, partSize } = source;
    const parts: StoredPart[] = (await storage.listParts(source.key, source.uploadId).catch(() => [])).filter((p) => p.size === expectedPartSize(p.partNumber, sizeBytes, partSize));
    if (parts.length !== partCount(sizeBytes, partSize)) {
      logger.warn({ lessonId, parts: parts.length, expected: partCount(sizeBytes, partSize) }, "lesson upload incomplete");
      throw notAll();
    }
    await storage.completeMultipart(source.key, source.uploadId, parts);
    if ((await storage.sizeOf(source.key)) !== sizeBytes) throw notAll();
    const replacing = !isDraftLesson(lesson);
    Object.assign(source, { status: "uploaded", uploadId: null });
    lesson.markModified("source");
    lesson.set({ uploaded: true, progress: 0, error: null, ...(hasReadyVideo(lesson) ? {} : { status: "uploaded" }) });
    await lesson.save();
    await queue.enqueue(JOB_PROCESS_LESSON, { lessonId, teacherId }, { maxAttempts: 3 });
    log(teacherId, replacing ? "lecture.replace" : "lecture.upload", lessonId, { title: lesson.title });
    return teacherLessonView(lesson.toObject());
  };

  /**
   * "Stop upload": a new lesson that never got its video is removed; a lesson whose video was being
   * replaced keeps the video it has. Only while the original is still uploading.
   */
  const cancelUpload = async (teacherId: string, lessonId: string) => {
    const lesson = await ownLesson(teacherId, lessonId);
    if (lesson.source?.status !== "uploading") throw notFound("Nothing is uploading for this lesson.", { code: "NOT_FOUND" });
    await dropSource(lesson);
    const removed = isDraftLesson(lesson);
    if (removed) await lesson.deleteOne();
    else await lesson.save();
    log(teacherId, "lecture.upload_cancel", lessonId, { title: lesson.title });
    return { removed };
  };

  // ---------------- details, order, publish ----------------

  const update = async (teacherId: string, lessonId: string, input: LessonUpdateInput) => {
    const lesson = await ownLesson(teacherId, lessonId);
    if (input.title !== undefined) lesson.title = input.title;
    if (input.description !== undefined) lesson.description = input.description;
    if (input.published === true && !lesson.published) {
      if (!hasReadyVideo(lesson)) throw conflict("This lesson's video is not ready yet, so students cannot watch it.", { code: "NOT_READY" });
      if (lesson.transcriptId && !lesson.captionsReviewed && !input.skipReview) {
        throw conflict("Check the captions first, or choose 'Publish without checking the captions'.", { code: "CAPTIONS_NOT_REVIEWED" });
      }
      lesson.published = true;
      if (lesson.status === "needs_review") {
        lesson.status = "ready";
        lesson.progress = 100;
      }
      log(teacherId, "lecture.publish", lessonId, { title: lesson.title });
    } else if (input.published === false && lesson.published) {
      lesson.published = false;
      log(teacherId, "lecture.unpublish", lessonId, { title: lesson.title });
    }
    await lesson.save();
    return teacherLessonView(lesson.toObject());
  };

  /** New order for a course's lessons (ids not in the course are ignored). */
  const reorder = async (teacherId: string, courseId: string, ids: string[]) => {
    await ownCourse(teacherId, courseId);
    const cid = new mongoose.Types.ObjectId(courseId);
    await LessonModel.bulkWrite(ids.map((id, order) => ({ updateOne: { filter: { _id: new mongoose.Types.ObjectId(id), courseId: cid }, update: { $set: { order } } } })));
    return courseLessons(teacherId, courseId);
  };

  /** A failed lesson goes back in the queue (original waiting, or encoded video ready for captions). */
  const retry = async (teacherId: string, lessonId: string) => {
    const lesson = await ownLesson(teacherId, lessonId);
    if (lesson.status !== "failed" || (lesson.source?.status !== "uploaded" && !hasReadyVideo(lesson))) {
      throw conflict("Only a lesson that failed while waiting can be tried again. Otherwise replace the video.", { code: "NOT_READY" });
    }
    lesson.set({ status: lesson.source?.status === "uploaded" ? "uploaded" : "extracting", progress: 0, error: null });
    await lesson.save();
    await queue.enqueue(JOB_PROCESS_LESSON, { lessonId, teacherId }, { maxAttempts: 3 });
    return teacherLessonView(lesson.toObject());
  };

  // ---------------- captions & lesson detail ----------------

  const teacherLessonDetail = async (teacherId: string, lessonId: string) => {
    const lesson = await ownLesson(teacherId, lessonId);
    const course = await deps.courses.ownedCourse(teacherId, str(lesson.courseId));
    const transcript = lesson.transcriptId ? await TranscriptModel.findById(lesson.transcriptId).lean() : null;
    const captions = (transcript?.segments ?? []).map((s) => ({
      start: Number(s.start ?? 0),
      end: Number(s.end ?? 0),
      text: String(s.text ?? ""),
    }));
    return {
      lesson: teacherLessonView(lesson.toObject()),
      courseTitle: course?.title ?? "",
      captions,
      captionsVersion: transcript?.version ?? null,
      captionsSource: transcript?.source ?? null,
      captionsReviewed: Boolean(lesson.captionsReviewed),
    };
  };

  const saveCaptions = async (teacherId: string, lessonId: string, input: CaptionsUpdateInput) => {
    const lesson = await ownLesson(teacherId, lessonId);
    if (!lesson.transcriptId && !hasReadyVideo(lesson)) {
      throw conflict("Wait until this lesson's video is ready before saving captions.", { code: "NOT_READY" });
    }
    for (const seg of input.segments) {
      if (seg.end < seg.start) throw badRequest("A caption line cannot end before it starts.", { code: "VALIDATION_ERROR" });
    }
    const previous = lesson.transcriptId ? await TranscriptModel.findById(lesson.transcriptId).select("version language").lean() : null;
    const segments = input.segments.map((s) => ({
      start: s.start,
      end: s.end,
      text: s.text,
      words: spreadWords(s.text, s.start, s.end),
    }));
    const created = await TranscriptModel.create({
      lectureId: lesson._id,
      language: previous?.language ?? "en",
      segments,
      source: "teacher_edited",
      version: (previous?.version ?? 0) + 1,
    });
    lesson.set({
      transcriptId: created._id,
      captionsReviewed: true,
      ...(lesson.status === "needs_review" ? { status: "ready", progress: 100 } : {}),
    });
    await lesson.save();
    await deps.signs?.buildTimeline(lessonId);
    await deps.assistant?.indexLesson(lessonId).catch(() => undefined);
    log(teacherId, "lecture.captions_edit", lessonId, { title: lesson.title, version: created.version });
    return teacherLessonDetail(teacherId, lessonId);
  };

  const approveCaptions = async (teacherId: string, lessonId: string) => {
    const lesson = await ownLesson(teacherId, lessonId);
    if (!lesson.transcriptId) throw conflict("This lesson has no captions to check yet.", { code: "NOT_READY" });
    lesson.set({
      captionsReviewed: true,
      ...(lesson.status === "needs_review" ? { status: "ready", progress: 100 } : {}),
    });
    await lesson.save();
    log(teacherId, "lecture.captions_approve", lessonId, { title: lesson.title });
    return teacherLessonDetail(teacherId, lessonId);
  };

  // ---------------- delete, restore, purge ----------------

  const remove = async (teacherId: string, lessonId: string) => {
    const lesson = await ownLesson(teacherId, lessonId);
    if (lesson.status === "encoding") throw conflict("This lesson's video is being prepared. Delete it when that is done.", { code: "NOT_READY" });
    await dropSource(lesson); // an original still uploading or waiting is never kept
    if (isDraftLesson(lesson)) {
      await lesson.deleteOne();
      log(teacherId, "lecture.upload_cancel", lessonId, { title: lesson.title });
      return { deleted: true, restorable: false };
    }
    lesson.set({ deletedAt: new Date(), published: false });
    await lesson.save();
    await deps.assistant?.indexLesson(lessonId).catch(() => undefined);
    log(teacherId, "lecture.delete", lessonId, { title: lesson.title });
    return { deleted: true, restorable: true };
  };

  const restore = async (teacherId: string, lessonId: string) => {
    const lesson = await ownLesson(teacherId, lessonId, true);
    if (!lesson.deletedAt || lesson.deletedAt < deletedCutoff()) throw missing();
    lesson.deletedAt = null;
    await lesson.save();
    await deps.assistant?.indexLesson(lessonId).catch(() => undefined);
    log(teacherId, "lecture.restore", lessonId, { title: lesson.title });
    return teacherLessonView(lesson.toObject());
  };

  /**
   * Daily (and safe to run again): lessons deleted more than PURGE_AFTER_DAYS ago lose every stored
   * file and their sealed keys (the record goes); replaced versions that old lose files and keys;
   * uploads not finished in ABANDONED_DAYS are dropped. One failure does not stop the rest.
   */
  const purge = async (now = new Date()) => {
    const cutoff = new Date(+now - config.video.purgeAfterDays * 86_400_000);
    const storage = getStorage();
    const db = mongoose.connection.db!;
    const result = { lessons: 0, versions: 0, abandoned: 0, failed: 0 };
    for (const lesson of await LessonModel.find({ deletedAt: { $ne: null, $lte: cutoff } })) {
      try {
        const id = str(lesson._id);
        const keys = [...(await storage.listKeys(`lectures/${id}/`)), ...(await storage.listKeys(`incoming/${id}/`))];
        for (const legacy of [lesson.videoKey, lesson.audioKey]) if (legacy && !keys.includes(legacy)) keys.push(legacy);
        await storage.deleteMany(keys);
        await Promise.all([
          db.collection("transcripts").deleteMany({ lectureId: lesson._id }),
          db.collection("sign_timelines").deleteMany({ lectureId: lesson._id }),
          db.collection("enrollments").updateMany({ courseId: lesson.courseId }, { $pull: { progress: { lectureId: lesson._id } } } as never),
          db.collection("materials").updateMany({ lectureId: lesson._id }, { $set: { lectureId: null } }), // its files stay with the course
        ]);
        await lesson.deleteOne(); // the sealed keys go with the record
        log(null, "lecture.purge", id, { title: lesson.title, files: keys.length });
        result.lessons += 1;
      } catch (err) {
        result.failed += 1;
        logger.error({ err, lessonId: str(lesson._id) }, "lesson purge failed");
      }
    }
    for (const lesson of await LessonModel.find({ deletedAt: null, videoVersions: { $elemMatch: { status: "deleted", deletedAt: { $lte: cutoff } } } })) {
      for (const version of lesson.videoVersions) {
        if (version.status !== "deleted" || !version.deletedAt || version.deletedAt > cutoff) continue;
        try {
          await storage.deleteMany(await storage.listKeys(version.prefix));
          Object.assign(version, { status: "purged", keyCipher: null, keyIv: null, keyTag: null, files: [] });
          await lesson.save();
          result.versions += 1;
        } catch (err) {
          result.failed += 1;
          logger.error({ err, lessonId: str(lesson._id), version: version.version }, "version purge failed");
        }
      }
    }
    const abandonedBefore = new Date(+now - ABANDONED_DAYS * 86_400_000);
    for (const lesson of await LessonModel.find({ "source.status": "uploading", "source.createdAt": { $lte: abandonedBefore } })) {
      try {
        await dropSource(lesson);
        if (isDraftLesson(lesson)) await lesson.deleteOne();
        else await lesson.save();
        result.abandoned += 1;
      } catch (err) {
        result.failed += 1;
        logger.error({ err, lessonId: str(lesson._id) }, "abandoned upload clean-up failed");
      }
    }
    if (result.lessons || result.versions || result.abandoned || result.failed) logger.info(result, "lesson purge finished");
    return result;
  };

  const onJobRetry = async (job: { type: string; payload: Record<string, unknown> }) => {
    if (job.type !== JOB_PROCESS_LESSON || typeof job.payload.lessonId !== "string") return;
    const lesson = await LessonModel.findOne({ _id: job.payload.lessonId, status: "failed" });
    if (!lesson) return;
    lesson.set({ status: lesson.source?.status === "uploaded" ? "uploaded" : "extracting", error: null, progress: 0 });
    await lesson.save();
  };

  const assistantCourseLessons = async (courseId: string) => {
    if (!mongoose.isValidObjectId(courseId)) return [];
    const rows = await LessonModel.find({ courseId: new mongoose.Types.ObjectId(courseId), deletedAt: null })
      .sort({ order: 1, createdAt: 1 })
      .select("title status published durationSec")
      .lean<Pick<ILesson, "_id" | "title" | "status" | "published" | "durationSec">[]>()
      .exec();
    return rows.map((l) => ({
      id: str(l._id),
      title: l.title,
      published: Boolean(l.published),
      status: l.status,
      durationSec: l.durationSec ?? null,
    }));
  };

  const assistantLessonForIndex = async (lessonId: string) => {
    if (!mongoose.isValidObjectId(lessonId)) return null;
    const lesson = await LessonModel.findById(lessonId).select("courseId title transcriptId deletedAt").lean<Pick<ILesson, "_id" | "courseId" | "title" | "transcriptId" | "deletedAt">>().exec();
    if (!lesson || lesson.deletedAt || !lesson.transcriptId) return null;
    const transcript = await TranscriptModel.findById(lesson.transcriptId).select("segments").lean();
    if (!transcript) return null;
    return {
      courseId: str(lesson.courseId),
      lessonId: str(lesson._id),
      title: lesson.title,
      segments: (transcript.segments ?? []).map((s) => ({ start: Number(s.start ?? 0), text: String(s.text ?? "") })),
    };
  };

  const assistantLessonMeta = async (ids: string[], publishedOnly: boolean) => {
    const valid = ids.filter((id) => mongoose.isValidObjectId(id)).map((id) => new mongoose.Types.ObjectId(id));
    if (!valid.length) return [];
    const rows = await LessonModel.find({ _id: { $in: valid }, deletedAt: null, ...(publishedOnly ? { published: true } : {}) })
      .select("title courseId")
      .lean<Pick<ILesson, "_id" | "title" | "courseId">[]>()
      .exec();
    return rows.map((l) => ({ id: str(l._id), title: l.title, courseId: str(l.courseId) }));
  };

  const assistantLessonCourseId = async (lessonId: string): Promise<string | null> => {
    if (!mongoose.isValidObjectId(lessonId)) return null;
    const lesson = await LessonModel.findById(lessonId).select("courseId").lean<Pick<ILesson, "courseId">>().exec();
    return lesson ? str(lesson.courseId) : null;
  };

  const assistantTeacherPending = async (teacherId: string) => {
    if (!mongoose.isValidObjectId(teacherId)) return { needsReview: [], processing: 0 };
    const tid = new mongoose.Types.ObjectId(teacherId);
    const [reviewRows, processing] = await Promise.all([
      LessonModel.find({ teacherId: tid, deletedAt: null, status: "needs_review" }).select("title courseId").lean<Pick<ILesson, "title" | "courseId">[]>().exec(),
      LessonModel.countDocuments({ teacherId: tid, deletedAt: null, status: { $in: WAITING_STATUSES } }),
    ]);
    return {
      needsReview: reviewRows.map((l) => ({ title: l.title, courseId: str(l.courseId) })),
      processing,
    };
  };

  return Object.freeze({
    onJobRetry,
    courseLessons,
    createBatch,
    startReplace,
    uploadParts,
    completeUpload,
    cancelUpload,
    update,
    reorder,
    retry,
    teacherLessonDetail,
    saveCaptions,
    approveCaptions,
    remove,
    restore,
    purge,
    ownLesson,
    assistantCourseLessons,
    assistantLessonForIndex,
    assistantLessonMeta,
    assistantLessonCourseId,
    assistantTeacherPending,
  });
};

export type LessonsService = ReturnType<typeof makeLessonsService>;
