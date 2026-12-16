/**
 * Course materials (HunarHubApp `lms/materials.ts`, "like Moodle"): files of 18 types, web links and
 * notes, each for the whole course (lectureId null) or one lesson. Files go straight to R2 from the
 * desktop app with a presigned PUT, then the app confirms; the server checks the stored size.
 * Read aloud (text extraction) comes in phase 6: readable files are marked "queued" for it.
 */
import mongoose from "mongoose";
import { badRequest, config, getStorage, logger, notFound, queue } from "../../../../shared/index.js";
import { JOB_EXTRACT_DOCUMENT, LINK_SECONDS, MATERIAL_FILE_TYPES, READABLE_MIMES } from "../constants/courses.js";
import { CourseModel, LectureModel, MaterialModel, type IMaterial } from "../models/course.model.js";
import { splitSentences } from "../utils/reading.js";
import type { MaterialLinkInput, MaterialNoteInput, MaterialReplaceInput, MaterialUpdateInput, MaterialUploadInput } from "../validator/courses.validator.js";
import type { CoursesService } from "./courses.service.js";
import type { CoursesDeps } from "./ports.js";
import { materialView, type MaterialView } from "./materialView.js";

const str = (v: unknown) => String(v);

export { materialView, type MaterialView };

export const makeMaterialsService = (deps: CoursesDeps, courses: CoursesService) => {
  const log = (actorId: string, action: string, targetId: string, title: string) =>
    void deps.activity?.log({ actorId, action, targetType: "material", targetId, meta: { title } }).catch(() => undefined);
  const missing = () => notFound("This file does not exist.", { code: "NOT_FOUND" });
  /** Platform setting `maxMaterialMB` (admin website), else MAX_MATERIAL_MB. */
  const maxMB = async () => (deps.settings ? await deps.settings.maxMaterialMB() : config.uploads.maxMaterialMB);
  const assertSize = async (size: number) => {
    const mb = await maxMB();
    if (size > mb * 1024 * 1024) throw badRequest(`This file is too large. The largest file you can add is ${mb} MB.`, { code: "FILE_TOO_LARGE", maxMB: mb });
  };

  /** A lesson id must belong to the same course. */
  const checkLesson = async (courseId: mongoose.Types.ObjectId, lectureId: string | null | undefined) => {
    if (lectureId && !(await LectureModel.exists({ _id: lectureId, courseId, deletedAt: null }))) {
      throw notFound("This lesson is not part of the course.", { code: "LESSON_NOT_FOUND" });
    }
  };

  /** The material if this teacher owns its course. */
  const ownMaterial = async (teacherId: string, materialId: string) => {
    const material = await MaterialModel.findById(materialId);
    if (!material) throw missing();
    await courses.ownCourse(teacherId, str(material.courseId)).catch(() => {
      throw missing();
    });
    return material;
  };

  const startUpload = async (teacherId: string, courseId: string, input: MaterialUploadInput) => {
    const course = await courses.ownCourse(teacherId, courseId);
    await checkLesson(course._id, input.lectureId);
    await assertSize(input.size);
    const material = new MaterialModel({
      courseId: course._id,
      lectureId: input.lectureId,
      teacherId: course.teacherId,
      source: "file",
      title: input.title,
      mime: input.mime,
      filename: input.filename,
      sizeBytes: input.size,
      uploaded: false,
    });
    material.fileKey = `materials/${material._id}/file.${MATERIAL_FILE_TYPES[input.mime].ext}`;
    await material.save();
    const upload = await getStorage().presignPut(material.fileKey, input.mime, 3600);
    return { materialId: str(material._id), upload: { url: upload.url, method: upload.method, headers: upload.headers } };
  };

  /** The file arrived: the stored size must match what was announced. */
  const confirmUpload = async (teacherId: string, materialId: string) => {
    const material = await ownMaterial(teacherId, materialId);
    if (material.source !== "file" || !material.fileKey) throw missing();
    if (!material.uploaded) {
      const stored = await getStorage().sizeOf(material.fileKey);
      if (stored === null || (material.sizeBytes && stored !== material.sizeBytes)) {
        logger.warn({ materialId, expected: material.sizeBytes, stored }, "material upload incomplete");
        throw badRequest("The file did not arrive completely. Please try again.", { code: "UPLOAD_MISSING" });
      }
      const extractable = READABLE_MIMES.includes(material.mime ?? "");
      material.uploaded = true;
      material.audioStatus = extractable ? "queued" : "none";
      await material.save();
      if (extractable) await queue.enqueue(JOB_EXTRACT_DOCUMENT, { materialId });
      log(teacherId, "material.upload", materialId, material.title);
    }
    return materialView(material.toObject());
  };

  /** An upload that was given up (cancel or error in the app): the half-made record and object go. */
  const cancelUpload = async (teacherId: string, materialId: string) => {
    const material = await ownMaterial(teacherId, materialId);
    if (material.uploaded) return { cancelled: false };
    await MaterialModel.deleteOne({ _id: material._id });
    if (material.fileKey) await getStorage().deleteObject(material.fileKey).catch(() => undefined);
    return { cancelled: true };
  };

  const addWithoutFile = async (teacherId: string, courseId: string, input: { title: string; lectureId: string | null }, extra: { source: "link"; url: string } | { source: "note"; body: string }) => {
    const course = await courses.ownCourse(teacherId, courseId);
    await checkLesson(course._id, input.lectureId);
    const material = await MaterialModel.create({ courseId: course._id, lectureId: input.lectureId, teacherId: course.teacherId, title: input.title, uploaded: true, ...extra });
    log(teacherId, "material.upload", str(material._id), input.title);
    await deps.assistant?.indexMaterial(str(material._id)).catch(() => undefined);
    return materialView(material.toObject());
  };
  const addLink = (teacherId: string, courseId: string, input: MaterialLinkInput) => addWithoutFile(teacherId, courseId, input, { source: "link", url: input.url });
  const addNote = (teacherId: string, courseId: string, input: MaterialNoteInput) => addWithoutFile(teacherId, courseId, input, { source: "note", body: input.body });

  const update = async (teacherId: string, materialId: string, input: MaterialUpdateInput) => {
    const material = await ownMaterial(teacherId, materialId);
    if (input.lectureId !== undefined) {
      await checkLesson(material.courseId, input.lectureId);
      material.lectureId = input.lectureId ? new mongoose.Types.ObjectId(input.lectureId) : null;
    }
    if (input.title !== undefined) material.title = input.title;
    if (input.url !== undefined && material.source === "link") material.url = input.url;
    if (input.body !== undefined && material.source === "note") material.body = input.body;
    await material.save();
    await deps.assistant?.indexMaterial(materialId).catch(() => undefined);
    return materialView(material.toObject());
  };

  /** Replace a file: the new one goes to a NEW key; students keep the old file until it is confirmed. */
  const startReplace = async (teacherId: string, materialId: string, input: MaterialReplaceInput) => {
    const material = await ownMaterial(teacherId, materialId);
    if (material.source !== "file") throw missing();
    await assertSize(input.size);
    const fileKey = `materials/${material._id}/file-${Date.now()}.${MATERIAL_FILE_TYPES[input.mime].ext}`;
    material.set({ pending: { fileKey, mime: input.mime, filename: input.filename, sizeBytes: input.size } });
    await material.save();
    const upload = await getStorage().presignPut(fileKey, input.mime, 3600);
    return { materialId, upload: { url: upload.url, method: upload.method, headers: upload.headers } };
  };

  const confirmReplace = async (teacherId: string, materialId: string) => {
    const material = await ownMaterial(teacherId, materialId);
    const pending = material.pending;
    if (!pending?.fileKey) throw missing();
    const storage = getStorage();
    const stored = await storage.sizeOf(pending.fileKey);
    if (stored === null || (pending.sizeBytes && stored !== pending.sizeBytes)) throw badRequest("The file did not arrive completely. Please try again.", { code: "UPLOAD_MISSING" });
    const old = [material.fileKey, material.extractedTextKey].filter((k): k is string => Boolean(k));
    const extractable = READABLE_MIMES.includes(pending.mime);
    material.set({
      fileKey: pending.fileKey,
      mime: pending.mime,
      filename: pending.filename,
      sizeBytes: pending.sizeBytes,
      pending: null,
      extractedTextKey: undefined,
      pageCount: undefined,
      charCount: undefined,
      error: null,
      audioStatus: extractable ? "queued" : "none",
      ocrTried: false,
      audioChunks: [],
    });
    await material.save();
    if (extractable) await queue.enqueue(JOB_EXTRACT_DOCUMENT, { materialId });
    await Promise.all(old.map((key) => storage.deleteObject(key).catch((err) => logger.warn({ err, key }, "old file not deleted"))));
    log(teacherId, "material.replace", materialId, material.title);
    return materialView(material.toObject());
  };

  const remove = async (teacherId: string, materialId: string) => {
    const material = await ownMaterial(teacherId, materialId);
    const keys = [material.fileKey, material.extractedTextKey, material.pending?.fileKey].filter((k): k is string => Boolean(k));
    await MaterialModel.deleteOne({ _id: material._id });
    await mongoose.connection.db!.collection("material_chunks").deleteMany({ materialId: material._id });
    await Promise.all(keys.map((key) => getStorage().deleteObject(key).catch((err) => logger.warn({ err, key }, "file not deleted"))));
    log(teacherId, "material.delete", materialId, material.title);
    return { deleted: true };
  };

  /** A 15-minute download link (named after the original file), or the web address of a link. */
  const openUrl = async (material: IMaterial) => {
    if (material.source === "link") return { url: material.url! };
    if (material.source !== "file" || !material.fileKey) throw badRequest("Notes are read in the app.", { code: "NOT_A_FILE" });
    const link = await getStorage().presignGet(material.fileKey, LINK_SECONDS, material.filename ?? undefined);
    return { url: link.url, expiresAt: link.expiresAt };
  };

  const teacherOpen = async (teacherId: string, materialId: string) => {
    const material = await ownMaterial(teacherId, materialId);
    if (!material.uploaded) throw missing();
    return openUrl(material.toObject());
  };

  /** Students: only materials of courses they are enrolled in. */
  const studentOpen = async (studentId: string, materialId: string) => {
    const material = await MaterialModel.findOne({ _id: materialId, uploaded: true }).lean<IMaterial>().exec();
    if (!material) throw missing();
    await courses.enrolledCourse(studentId, str(material.courseId)).catch(() => {
      throw missing();
    });
    return openUrl(material);
  };

  /** Admins (user_management) may open any finished file, e.g. to check a report about it. */
  const adminOpen = async (materialId: string) => {
    const material = await MaterialModel.findOne({ _id: materialId, uploaded: true }).lean<IMaterial>().exec();
    if (!material) throw missing();
    return openUrl(material);
  };

  /** Extracted document sentences for the accessible "Read aloud" reader. */
  const readMaterial = async (viewer: { id: string; role: "student" | "teacher" }, materialId: string) => {
    const material = await MaterialModel.findOne({ _id: materialId, uploaded: true }).lean<IMaterial>().exec();
    if (!material) throw missing();
    if (viewer.role === "teacher") {
      await courses.ownCourse(viewer.id, str(material.courseId)).catch(() => {
        throw missing();
      });
    } else {
      await courses.enrolledCourse(viewer.id, str(material.courseId)).catch(() => {
        throw missing();
      });
    }
    const course = await CourseModel.findById(material.courseId).select("title").lean();
    const status = material.source === "note" ? "ready" : (material.audioStatus ?? "none");
    let text = "";
    if (material.source === "note") {
      text = material.body ?? "";
    } else if (status === "ready" && material.extractedTextKey) {
      text = (await getStorage().getObject(material.extractedTextKey).catch(() => Buffer.from(""))).toString("utf8");
    }
    const sentences = splitSentences(text).map((s) => s.text);
    return {
      id: str(material._id),
      title: material.title,
      courseTitle: course?.title ?? "",
      status,
      pageCount: material.pageCount ?? null,
      sentences,
    };
  };

  const assistantCourseMaterials = async (courseId: string) => {
    if (!mongoose.isValidObjectId(courseId)) return [];
    const rows = await MaterialModel.find({ courseId: new mongoose.Types.ObjectId(courseId), uploaded: true })
      .select("title lectureId source")
      .lean<Pick<IMaterial, "_id" | "title" | "lectureId" | "source">[]>()
      .exec();
    return rows.map((m) => ({
      id: str(m._id),
      title: m.title,
      lectureId: m.lectureId ? str(m.lectureId) : null,
      source: m.source,
    }));
  };

  const assistantReadDocument = async (viewer: { id: string; role: "student" | "teacher" }, documentId: string) => {
    if (!mongoose.isValidObjectId(documentId)) return null;
    const material = await MaterialModel.findOne({ _id: documentId, uploaded: true }).lean<IMaterial>().exec();
    if (!material) return null;
    const allowed =
      viewer.role === "teacher"
        ? await courses
            .ownCourse(viewer.id, str(material.courseId))
            .then(() => true)
            .catch(() => false)
        : await courses
            .enrolledCourse(viewer.id, str(material.courseId))
            .then(() => true)
            .catch(() => false);
    if (!allowed) return null;
    if (viewer.role !== "teacher" && material.lectureId && !(await LectureModel.exists({ _id: material.lectureId, published: true, deletedAt: null }))) {
      return null;
    }
    if (material.source === "note") return { id: str(material._id), title: material.title, kind: "note" as const, text: material.body ?? "" };
    if (material.source === "link") return { id: str(material._id), title: material.title, kind: "link" as const, url: material.url ?? "" };
    if (!material.extractedTextKey) {
      return {
        id: str(material._id),
        title: material.title,
        kind: "file" as const,
        note: "The text of this file cannot be read (not a PDF, Word or text file, a scanned PDF, or still being prepared).",
      };
    }
    const text = (await getStorage().getObject(material.extractedTextKey).catch(() => Buffer.from(""))).toString("utf8");
    return { id: str(material._id), title: material.title, kind: "file" as const, pages: material.pageCount ?? null, text };
  };

  const assistantMaterialForIndex = async (materialId: string) => {
    if (!mongoose.isValidObjectId(materialId)) return null;
    const material = await MaterialModel.findById(materialId).lean<IMaterial>().exec();
    if (!material || !material.uploaded) return null;
    let text = "";
    if (material.source === "note") text = material.body ?? "";
    else if (material.source === "link") text = `Link: ${material.url ?? ""}`;
    else if (material.extractedTextKey) text = (await getStorage().getObject(material.extractedTextKey).catch(() => Buffer.from(""))).toString("utf8");
    return {
      courseId: str(material.courseId),
      lessonId: material.lectureId ? str(material.lectureId) : null,
      materialId: str(material._id),
      source: material.source,
      title: material.title,
      text,
    };
  };

  const existingUploadedMaterialIds = async (ids: string[]): Promise<string[]> => {
    const valid = ids.filter((id) => mongoose.isValidObjectId(id)).map((id) => new mongoose.Types.ObjectId(id));
    if (!valid.length) return [];
    const found = await MaterialModel.find({ _id: { $in: valid }, uploaded: true }).distinct("_id");
    return found.map(str);
  };

  const onJobRetry = async (job: { type: string; payload: Record<string, unknown> }) => {
    if (job.type !== JOB_EXTRACT_DOCUMENT || typeof job.payload.materialId !== "string") return;
    await MaterialModel.updateOne({ _id: job.payload.materialId, audioStatus: "failed" }, { $set: { audioStatus: "queued", error: null } });
  };

  return Object.freeze({
    startUpload,
    confirmUpload,
    cancelUpload,
    addLink,
    addNote,
    update,
    startReplace,
    confirmReplace,
    remove,
    teacherOpen,
    studentOpen,
    adminOpen,
    readMaterial,
    assistantCourseMaterials,
    assistantReadDocument,
    assistantMaterialForIndex,
    existingUploadedMaterialIds,
    onJobRetry,
  });
};

export type MaterialsService = ReturnType<typeof makeMaterialsService>;
