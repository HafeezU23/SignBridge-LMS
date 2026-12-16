/**
 * Certificates of completion & public verification (port of HunarHubApp `lms/certificates.ts`).
 */
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { config } from "../../../../shared/index.js";
import { CertificateModel, type ICertificate } from "../models/certificate.model.js";
import type { CertificatesDeps } from "./ports.js";

const oid = (id: string) => new mongoose.Types.ObjectId(id);
const str = (v: unknown) => String(v);
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export const CERTIFICATE_CODE = /^EP-[A-Z2-9]{4}-[A-Z2-9]{4}$/;

const newCode = () => {
  const part = () => [...randomBytes(4)].map((b) => LETTERS[b % LETTERS.length]).join("");
  return `EP-${part()}-${part()}`;
};

const verifyBaseUrl = () => `${config.publicOrigin.replace(/\/+$/, "")}/verify`;

const view = (c: ICertificate) => ({
  code: c.code,
  courseId: str(c.courseId),
  learner: c.learnerName,
  course: c.courseTitle,
  teacher: c.teacherName,
  lessons: c.lessons,
  completedAt: new Date(c.completedAt).toISOString(),
  verifyUrl: `${verifyBaseUrl()}/${c.code}`,
});

export const makeCertificatesService = (deps: CertificatesDeps) => {
  const log = (actorId: string, action: string, targetId: string, meta: Record<string, unknown> = {}) =>
    void deps.activity?.log({ actorId, action, targetType: "course", targetId, meta }).catch(() => undefined);

  /** Auto-issues newly earned certificates and returns earned + still-to-earn courses. */
  const studentCertificates = async (studentId: string) => {
    const [summaries, existing] = await Promise.all([
      deps.courses.studentCompletionSummary(studentId),
      CertificateModel.find({ studentId: oid(studentId) }).select("courseId").lean<Pick<ICertificate, "courseId">[]>().exec(),
    ]);
    const have = new Set(existing.map((c) => str(c.courseId)));
    const ready = summaries.filter((s) => s.completedAt !== null && s.publishedCount > 0 && !have.has(s.courseId));

    if (ready.length) {
      const peopleIds = [studentId, ...new Set(ready.map((r) => r.teacherId))];
      const people = new Map((await deps.people.byIds(peopleIds)).map((p) => [p.id, p.name]));
      const learnerName = people.get(studentId);
      if (learnerName) {
        for (const r of ready) {
          try {
            await CertificateModel.create({
              code: newCode(),
              studentId: oid(studentId),
              courseId: oid(r.courseId),
              learnerName,
              courseTitle: r.courseTitle,
              teacherName: people.get(r.teacherId) ?? "",
              lessons: r.publishedCount,
              completedAt: r.completedAt!,
            });
            log(studentId, "certificate.issue", r.courseId, { title: r.courseTitle });
          } catch (err: unknown) {
            if ((err as { code?: number }).code !== 11000) throw err;
          }
        }
      }
    }

    const earned = await CertificateModel.find({ studentId: oid(studentId), revokedAt: null })
      .sort({ completedAt: -1 })
      .lean<ICertificate[]>()
      .exec();
    const earnedIds = new Set(earned.map((e) => str(e.courseId)));
    const inProgress = summaries
      .filter((s) => !earnedIds.has(s.courseId))
      .map((s) => ({
        courseId: s.courseId,
        courseTitle: s.courseTitle,
        lessonsDone: s.completedCount,
        lessons: s.publishedCount,
      }));

    return { earned: earned.map(view), inProgress };
  };

  const verifyCertificate = async (code: string) => {
    const clean = code.trim().toUpperCase();
    if (!CERTIFICATE_CODE.test(clean)) return null;
    const row = await CertificateModel.findOne({ code: clean }).lean<ICertificate>().exec();
    if (!row) return null;
    const { verifyUrl: _url, courseId: _course, ...shown } = view(row);
    return { ...shown, valid: !row.revokedAt, issuedAt: new Date(row.createdAt).toISOString() };
  };

  return Object.freeze({ studentCertificates, verifyCertificate });
};

export type CertificatesService = ReturnType<typeof makeCertificatesService>;
