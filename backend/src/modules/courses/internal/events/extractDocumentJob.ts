/**
 * Job `courses.extract_document` (port of HunarHubApp `pipeline/jobs.ts` extractDocument):
 * extracts plain text from PDF (unpdf + magic check, with Gemini OCR fallback for scanned PDFs),
 * Word .docx (mammoth + PK magic check), and text/plain files, then stores `materials/<id>/text.txt` in R2.
 */
import { getStorage, logger, PermanentJobError, queue, registerJobHandler, type IJob } from "../../../../shared/index.js";
import { JOB_EXTRACT_DOCUMENT } from "../constants/courses.js";
import { MaterialModel } from "../models/course.model.js";
import { isOcrConfigured, MAX_OCR_BYTES, ocrPdf } from "../utils/ocr.js";
import { cleanExtractedText } from "../utils/reading.js";

export async function extractDocument(
  job: IJob,
  saveProgress: (p: Record<string, unknown>) => Promise<void> = async () => undefined,
  onExtracted?: (materialId: string) => Promise<void>
): Promise<void> {
  const materialId = String(job.payload.materialId ?? "");
  const material = await MaterialModel.findById(materialId);
  if (!material) throw new PermanentJobError("Document not found.");
  if (!material.fileKey) throw new PermanentJobError("This material has no file.");

  const storage = getStorage();
  await MaterialModel.updateOne({ _id: material._id }, { $set: { audioStatus: "generating", error: null } });
  const bytes = await storage.getObject(material.fileKey);
  await saveProgress({ percent: 30 });

  let text = "";
  let pages: number | undefined;
  if (material.mime === "application/pdf") {
    if (bytes.subarray(0, 5).toString() !== "%PDF-") throw new PermanentJobError("This file is not a real PDF.");
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    const result = await extractText(pdf, { mergePages: false });
    pages = result.totalPages;
    text = Array.isArray(result.text) ? result.text.join("\n\n") : String(result.text ?? "");
  } else if ((material.mime ?? "").includes("wordprocessingml")) {
    if (bytes.subarray(0, 2).toString() !== "PK") throw new PermanentJobError("This file is not a real Word (.docx) file.");
    const mammoth = await import("mammoth");
    text = (await mammoth.extractRawText({ buffer: bytes })).value;
  } else {
    text = bytes.toString("utf8");
  }

  text = cleanExtractedText(text);
  let ocr = false;
  if (text.replace(/\s/g, "").length < 20 && material.mime === "application/pdf") {
    await saveProgress({ percent: 50 });
    if (bytes.length > MAX_OCR_BYTES) {
      throw new PermanentJobError("This scanned PDF is too large to read (more than 14 MB). Split it into smaller files.");
    }
    const read = await ocrPdf(bytes);
    if (read !== null) {
      text = cleanExtractedText(read);
      ocr = true;
      material.ocrTried = true;
    }
  }

  if (text.replace(/\s/g, "").length < 20) {
    material.set({ audioStatus: "needs_ocr", pageCount: pages, charCount: 0, error: null });
    await material.save();
    return;
  }

  if (ocr) logger.info({ materialId, chars: text.length }, "scanned PDF read with OCR");
  const key = `materials/${material._id}/text.txt`;
  await storage.putObject(key, Buffer.from(text, "utf8"), "text/plain; charset=utf-8");
  material.set({
    extractedTextKey: key,
    audioStatus: "ready",
    pageCount: pages,
    charCount: text.length,
    error: null,
  });
  await material.save();
  await onExtracted?.(materialId).catch(() => undefined);
  await saveProgress({ percent: 100 });
}

const onFinalFailure = async (job: IJob, message: string) => {
  const materialId = String(job.payload.materialId ?? "");
  if (!materialId) return;
  await MaterialModel.updateOne({ _id: materialId }, { $set: { audioStatus: "failed", error: message.slice(0, 500) } });
};

/** Re-queues scanned PDFs that arrived before Gemini OCR was configured. */
export async function requeueScannedDocuments(): Promise<number> {
  if (!isOcrConfigured()) return 0;
  const scanned = await MaterialModel.find({
    audioStatus: "needs_ocr",
    mime: "application/pdf",
    uploaded: true,
    ocrTried: { $ne: true },
  })
    .select("_id")
    .lean();
  for (const m of scanned) {
    await MaterialModel.updateOne({ _id: m._id }, { $set: { audioStatus: "queued" } });
    await queue.enqueue(JOB_EXTRACT_DOCUMENT, { materialId: String(m._id) });
  }
  return scanned.length;
}

export const registerCourseJobs = (onExtracted?: (materialId: string) => Promise<void>): void => {
  const handler = Object.assign(
    (job: IJob, ctx: { saveProgress: (p: Record<string, unknown>) => Promise<void> }) => extractDocument(job, ctx.saveProgress, onExtracted),
    { onFinalFailure }
  );
  registerJobHandler(JOB_EXTRACT_DOCUMENT, handler);
};
