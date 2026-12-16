/**
 * Courses and enrolments (HunarHubApp `lms/courses.ts`, `lms/student.ts`, `lms/teacher.ts`).
 * Access rules live here: a teacher only touches their own courses and enrols students by email;
 * a student only sees courses they are enrolled in; admins read everything but teach nothing.
 */
import mongoose, { type PipelineStage, type Types } from "mongoose";
import { aggregatePage, cleanSearch, conflict, getStorage, logger, notFound, searchStage } from "../../../../shared/index.js";
import { CourseModel, EnrollmentModel, LectureModel, MaterialModel, type ICourse, type IEnrollment, type ILecture, type IMaterial, type IProgress } from "../models/course.model.js";
import type { CourseCreateInput, CourseUpdateInput } from "../validator/courses.validator.js";
import type { CoursesDeps } from "./ports.js";
import { materialView } from "./materialView.js";

const oid = (id: string) => new mongoose.Types.ObjectId(id);
const str = (v: unknown) => String(v);
const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);
const missing = () => notFound("This course does not exist or is not yours.", { code: "NOT_FOUND" });

/** Lessons that count: not deleted (teachers), and published (students). */
const LIVE = { deletedAt: null } as const;

const countBy = async (model: mongoose.Model<any>, match: Record<string, unknown>) =>
  new Map((await model.aggregate<{ _id: Types.ObjectId; n: number }>([{ $match: match }, { $group: { _id: "$courseId", n: { $sum: 1 } } }])).map((r) => [str(r._id), r.n]));

const courseCard = (c: ICourse) => ({
  id: str(c._id),
  title: c.title,
  description: c.description ?? "",
  summary: (c.description ?? "").split(/\n/)[0]!.slice(0, 200),
  category: c.category ?? "code",
  level: c.level ?? "Beginner",
  suitableFor: c.suitableFor ?? [],
  createdAt: iso(c.createdAt)!,
});

const lessonRow = (l: ILecture) => ({
  id: str(l._id),
  title: l.title,
  order: l.order ?? 0,
  published: Boolean(l.published),
  status: l.status ?? "uploaded",
  durationSec: l.durationSec ?? null,
});

export const makeCoursesService = (deps: CoursesDeps) => {
  const log = (actorId: string, action: string, targetId: string, meta: Record<string, unknown> = {}) =>
    void deps.activity?.log({ actorId, action, targetType: "course", targetId, meta }).catch(() => undefined);

  /** The course if this teacher owns it. */
  const ownCourse = async (teacherId: string, courseId: string) => {
    const course = await CourseModel.findOne({ _id: courseId, teacherId: oid(teacherId) });
    if (!course) throw missing();
    return course;
  };

  const lessonsOf = (courseIds: Types.ObjectId[], publishedOnly: boolean) =>
    LectureModel.find({ courseId: { $in: courseIds }, ...LIVE, ...(publishedOnly ? { published: true } : {}) })
      .sort({ order: 1, createdAt: 1 })
      .select("courseId title order published status durationSec")
      .lean<ILecture[]>()
      .exec();

  // ---------------- teacher ----------------

  const teacherCourses = async (teacherId: string) => {
    const courses = await CourseModel.find({ teacherId: oid(teacherId) }).sort({ createdAt: -1 }).lean<ICourse[]>().exec();
    const ids = courses.map((c) => c._id);
    const [lessons, materials, students] = await Promise.all([
      countBy(LectureModel, { courseId: { $in: ids }, ...LIVE }),
      countBy(MaterialModel, { courseId: { $in: ids }, uploaded: true }),
      countBy(EnrollmentModel, { courseId: { $in: ids } }),
    ]);
    return courses.map((c) => ({
      ...courseCard(c),
      lessonCount: lessons.get(str(c._id)) ?? 0,
      materialCount: materials.get(str(c._id)) ?? 0,
      studentCount: students.get(str(c._id)) ?? 0,
    }));
  };

  const teacherCourse = async (teacherId: string, courseId: string) => {
    const course = (await ownCourse(teacherId, courseId)).toObject() as ICourse;
    const [lessons, materials, studentCount] = await Promise.all([
      lessonsOf([course._id], false),
      MaterialModel.find({ courseId: course._id, uploaded: true }).sort({ createdAt: -1 }).lean().exec(),
      EnrollmentModel.countDocuments({ courseId: course._id }),
    ]);
    return { ...courseCard(course), studentCount, lessons: lessons.map(lessonRow), materials: materials.map(materialView) };
  };

  const create = async (teacherId: string, input: CourseCreateInput) => {
    const course = await CourseModel.create({ ...input, teacherId: oid(teacherId) });
    log(teacherId, "course.create", str(course._id), { title: course.title });
    return teacherCourse(teacherId, str(course._id));
  };

  const update = async (teacherId: string, courseId: string, input: CourseUpdateInput) => {
    const course = await ownCourse(teacherId, courseId);
    course.set(input);
    await course.save();
    log(teacherId, "course.update", courseId, { title: course.title });
    return teacherCourse(teacherId, courseId);
  };

  /** The course with its lessons, files, captions, sign timelines, enrolments and stored files. */
  const removeCourse = async (course: ICourse) => {
    const storage = getStorage();
    const [lectures, materials] = await Promise.all([
      LectureModel.find({ courseId: course._id }).select("_id videoKey audioKey").lean<(ILecture & { videoKey?: string; audioKey?: string })[]>().exec(),
      MaterialModel.find({ courseId: course._id }).select("fileKey extractedTextKey pending").lean().exec(),
    ]);
    const lectureIds = lectures.map((l) => l._id);
    const db = mongoose.connection.db!;
    // Lesson data is owned by the video module from phase 5; until then it is removed here with the course.
    const transcripts = await db.collection("transcripts").find({ lectureId: { $in: lectureIds } }, { projection: { vttKey: 1 } }).toArray();
    const keys = [
      ...lectures.flatMap((l) => [l.videoKey, l.audioKey]),
      ...materials.flatMap((m) => [m.fileKey, m.extractedTextKey, m.pending?.fileKey]),
      ...transcripts.map((t) => t.vttKey as string | undefined),
    ].filter((k): k is string => Boolean(k));
    await Promise.all([
      db.collection("transcripts").deleteMany({ lectureId: { $in: lectureIds } }),
      db.collection("sign_timelines").deleteMany({ lectureId: { $in: lectureIds } }),
      db.collection("material_chunks").deleteMany({ courseId: course._id }),
      LectureModel.deleteMany({ courseId: course._id }),
      MaterialModel.deleteMany({ courseId: course._id }),
      EnrollmentModel.deleteMany({ courseId: course._id }),
      deps.people.unsaveEverywhere(str(course._id)),
    ]);
    await CourseModel.deleteOne({ _id: course._id });
    // Storage last: a failure here leaves unreachable files, never a course pointing at missing ones
    for (const lecture of lectures) {
      const parts = [...(await storage.listKeys(`lectures/${lecture._id}/`).catch(() => [] as string[])), ...(await storage.listKeys(`incoming/${lecture._id}/`).catch(() => [] as string[]))];
      await storage.deleteMany(parts).catch((err) => logger.warn({ err, lectureId: str(lecture._id) }, "lesson files not deleted"));
    }
    await Promise.all(keys.map((key) => storage.deleteObject(key).catch((err) => logger.warn({ err, key }, "file not deleted"))));
  };

  const remove = async (teacherId: string, courseId: string) => {
    const course = (await ownCourse(teacherId, courseId)).toObject() as ICourse;
    await removeCourse(course);
    log(teacherId, "course.delete", courseId, { title: course.title });
    return { deleted: true };
  };

  const studentsOf = async (courseIds: Types.ObjectId[], titles: Map<string, string>) => {
    const enrolments = await EnrollmentModel.find({ courseId: { $in: courseIds } }).sort({ enrolledAt: -1 }).lean<IEnrollment[]>().exec();
    const people = new Map((await deps.people.byIds([...new Set(enrolments.map((e) => str(e.studentId)))])).map((p) => [p.id, p]));
    return enrolments.map((e) => {
      const person = people.get(str(e.studentId));
      const progress = e.progress ?? [];
      const last = progress.reduce<number>((max, p) => Math.max(max, p.updatedAt ? +new Date(p.updatedAt) : 0), 0);
      return {
        id: str(e.studentId),
        name: person?.name ?? "Deleted account",
        email: person?.email ?? "",
        courseId: str(e.courseId),
        courseTitle: titles.get(str(e.courseId)) ?? "",
        enrolledAt: iso(e.enrolledAt),
        completed: progress.filter((p) => p.completed).length,
        lastActive: last ? new Date(last).toISOString() : null,
      };
    });
  };

  const courseStudents = async (teacherId: string, courseId: string) => {
    const course = await ownCourse(teacherId, courseId);
    return studentsOf([course._id], new Map([[courseId, course.title]]));
  };

  const allStudents = async (teacherId: string) => {
    const courses = await CourseModel.find({ teacherId: oid(teacherId) }).select("title").lean<ICourse[]>().exec();
    return studentsOf(
      courses.map((c) => c._id),
      new Map(courses.map((c) => [str(c._id), c.title]))
    );
  };

  const enrol = async (teacherId: string, courseId: string, email: string) => {
    const course = await ownCourse(teacherId, courseId);
    const student = await deps.people.activeStudentByEmail(email);
    if (!student) throw notFound("No active student has this email. Ask an admin to make the account first.", { code: "STUDENT_NOT_FOUND" });
    const res = await EnrollmentModel.updateOne({ courseId: course._id, studentId: oid(student.id) }, { $setOnInsert: { enrolledAt: new Date(), progress: [] } }, { upsert: true });
    if (!res.upsertedCount) throw conflict(`${student.name} is already in this course.`, { code: "ALREADY_ENROLLED" });
    log(teacherId, "course.enrol", courseId, { studentId: student.id, label: student.name });
    return { name: student.name };
  };

  const unenrol = async (teacherId: string, courseId: string, studentId: string) => {
    const course = await ownCourse(teacherId, courseId);
    await EnrollmentModel.deleteOne({ courseId: course._id, studentId: oid(studentId) });
    log(teacherId, "course.unenrol", courseId, { studentId });
    return { removed: true };
  };

  const teacherDashboard = async (teacherId: string) => {
    const courses = await CourseModel.find({ teacherId: oid(teacherId) }).select("title").lean<ICourse[]>().exec();
    const ids = courses.map((c) => c._id);
    const weekAgo = new Date(Date.now() - 7 * 86_400_000);
    const [students, newThisWeek, published, waiting, perCourse] = await Promise.all([
      EnrollmentModel.distinct("studentId", { courseId: { $in: ids } }),
      EnrollmentModel.countDocuments({ courseId: { $in: ids }, enrolledAt: { $gte: weekAgo } }),
      LectureModel.countDocuments({ courseId: { $in: ids }, ...LIVE, published: true }),
      LectureModel.countDocuments({ courseId: { $in: ids }, ...LIVE, published: { $ne: true } }),
      countBy(EnrollmentModel, { courseId: { $in: ids } }),
    ]);
    return {
      courses: courses.length,
      students: students.length,
      newThisWeek,
      publishedLessons: published,
      unpublishedLessons: waiting,
      studentsPerCourse: courses.map((c) => ({ id: str(c._id), title: c.title, students: perCourse.get(str(c._id)) ?? 0 })),
    };
  };

  // ---------------- student ----------------
  // Like Moodle (owner 2026-12-10): a teacher enrols the student; there is no catalog, code or self-join.

  /** Everything the student's lists need in one call: their courses with progress. */
  const learning = async (studentId: string) => {
    const enrolments = await EnrollmentModel.find({ studentId: oid(studentId) }).lean<IEnrollment[]>().exec();
    const courses = await CourseModel.find({ _id: { $in: enrolments.map((e) => e.courseId) } })
      .lean<ICourse[]>()
      .exec();
    const ids = courses.map((c) => c._id);
    const [teachers, lessons] = await Promise.all([deps.people.byIds([...new Set(courses.map((c) => str(c.teacherId)))]), lessonsOf(ids, true)]);
    const teacherName = new Map(teachers.map((t) => [t.id, t.name]));
    const lessonsByCourse = new Map<string, ILecture[]>();
    for (const l of lessons) lessonsByCourse.set(str(l.courseId), [...(lessonsByCourse.get(str(l.courseId)) ?? []), l]);
    const byId = new Map(courses.map((c) => [str(c._id), c]));
    return enrolments
      .filter((e) => byId.has(str(e.courseId)))
      .map((e) => {
        const c = byId.get(str(e.courseId))!;
        const list = lessonsByCourse.get(str(c._id)) ?? [];
        const progress = e.progress ?? [];
        const done = new Set(progress.filter((p) => p.completed).map((p) => str(p.lectureId)));
        const latest = [...progress].sort((a, b) => +new Date(b.updatedAt ?? 0) - +new Date(a.updatedAt ?? 0))[0];
        const next = list.find((l) => !done.has(str(l._id)));
        const seconds = list.reduce((s, l) => s + (l.durationSec ?? 0), 0);
        return {
          ...courseCard(c),
          teacher: teacherName.get(str(c.teacherId)) ?? "",
          lessons: list.length,
          hours: Math.round((seconds / 3600) * 10) / 10,
          enrolledAt: iso(e.enrolledAt),
          lessonsDone: list.filter((l) => done.has(str(l._id))).length,
          lastActiveAt: iso(latest?.updatedAt ?? null),
          resumeLessonId: latest && !latest.completed ? str(latest.lectureId) : next ? str(next._id) : null,
        };
      })
      .sort((a, b) => +new Date(b.lastActiveAt ?? b.enrolledAt ?? 0) - +new Date(a.lastActiveAt ?? a.enrolledAt ?? 0));
  };

  /** The course and enrolment if this student is in it. */
  const enrolledCourse = async (studentId: string, courseId: string) => {
    const [course, enrolment] = await Promise.all([
      CourseModel.findById(courseId).lean<ICourse>().exec(),
      EnrollmentModel.findOne({ courseId: oid(courseId), studentId: oid(studentId) }).lean<IEnrollment>().exec(),
    ]);
    if (!course || !enrolment) throw notFound("This course does not exist or you are not in it.", { code: "NOT_FOUND" });
    return { course, enrolment };
  };

  const studentCourse = async (studentId: string, courseId: string) => {
    const { course, enrolment } = await enrolledCourse(studentId, courseId);
    const [lessons, materials, teacher] = await Promise.all([
      lessonsOf([course._id], true),
      MaterialModel.find({ courseId: course._id, uploaded: true }).sort({ createdAt: -1 }).lean().exec(),
      deps.people.byIds([str(course.teacherId)]),
    ]);
    const done = new Set((enrolment.progress ?? []).filter((p) => p.completed).map((p) => str(p.lectureId)));
    const materialList = materials.map(materialView);
    return {
      ...courseCard(course),
      teacher: teacher[0]?.name ?? "",
      enrolledAt: iso(enrolment.enrolledAt),
      lessons: lessons.map((l) => ({ ...lessonRow(l), completed: done.has(str(l._id)), materials: materialList.filter((m) => m.lectureId === str(l._id)).length })),
      materials: materialList,
    };
  };

  // ---------------- admin (read only) ----------------

  const adminList = async (q: string, page: number) => {
    const filter: PipelineStage[] = [
      { $lookup: { from: "users", localField: "teacherId", foreignField: "_id", as: "teacher", pipeline: [{ $project: { name: 1, email: 1 } }] } },
      { $set: { teacher: { $first: "$teacher" } } },
    ];
    const search = searchStage(q, ["title", "teacher.name", "teacher.email"]);
    if (search) filter.push(search);
    const count = (from: string, extra: Record<string, unknown> = {}) => ({
      $lookup: { from, let: { id: "$_id" }, as: `${from}Count`, pipeline: [{ $match: { $expr: { $eq: ["$courseId", "$$id"] }, ...extra } }, { $count: "n" }] },
    });
    type Row = ICourse & { teacher?: { name: string; email: string }; lecturesCount: { n: number }[]; materialsCount: { n: number }[]; enrollmentsCount: { n: number }[] };
    const result = await aggregatePage<Row>(CourseModel, {
      filter,
      sort: { createdAt: -1, _id: -1 },
      page,
      perRow: [count("lectures", { deletedAt: null }), count("materials", { uploaded: true }), count("enrollments")],
    });
    return {
      ...result,
      q: cleanSearch(q),
      items: result.items.map((r) => ({
        id: str(r._id),
        title: r.title,
        category: r.category ?? "code",
        level: r.level ?? "Beginner",
        createdAt: iso(r.createdAt),
        teacher: r.teacher ? { name: r.teacher.name, email: r.teacher.email } : null,
        lessonCount: r.lecturesCount[0]?.n ?? 0,
        materialCount: r.materialsCount[0]?.n ?? 0,
        studentCount: r.enrollmentsCount[0]?.n ?? 0,
      })),
    };
  };

  const adminDetail = async (courseId: string) => {
    const course = await CourseModel.findById(courseId).lean<ICourse>().exec();
    if (!course) throw notFound("This course does not exist.", { code: "NOT_FOUND" });
    const [lessons, materials, teacher, students] = await Promise.all([
      lessonsOf([course._id], false),
      MaterialModel.find({ courseId: course._id, uploaded: true }).sort({ createdAt: -1 }).lean().exec(),
      deps.people.byIds([str(course.teacherId)]),
      studentsOf([course._id], new Map([[courseId, course.title]])),
    ]);
    return {
      ...courseCard(course),
      teacher: teacher[0] ? { id: teacher[0].id, name: teacher[0].name, email: teacher[0].email } : null,
      lessons: lessons.map(lessonRow),
      materials: materials.map(materialView),
      students,
    };
  };

  /** Account delete (admin): a teacher's courses go with everything in them; a student's enrolments go. */
  const removeUserData = async (userId: string, role: string) => {
    if (role === "teacher") {
      const courses = await CourseModel.find({ teacherId: oid(userId) }).lean<ICourse[]>().exec();
      for (const c of courses) await removeCourse(c);
      return { courses: courses.length };
    }
    await Promise.all([
      EnrollmentModel.deleteMany({ studentId: oid(userId) }),
      // Their certificates no longer check as valid (HunarHubApp `revokeCertificates`)
      mongoose.connection.db!.collection("certificates").updateMany({ studentId: oid(userId), revokedAt: null }, { $set: { revokedAt: new Date() } }),
    ]);
    return { courses: 0 };
  };

  /** What deleting this account would remove (the admin confirm dialog). */
  const userFootprint = async (userId: string, role: string) =>
    role === "teacher"
      ? { courses: await CourseModel.countDocuments({ teacherId: oid(userId) }), enrolments: 0 }
      : { courses: 0, enrolments: await EnrollmentModel.countDocuments({ studentId: oid(userId) }) };

  // ---------------- for the lessons module (injected port) ----------------

  const ownedCourse = async (teacherId: string, courseId: string) => {
    if (!mongoose.isValidObjectId(courseId)) return null;
    const c = await CourseModel.findOne({ _id: courseId, teacherId: oid(teacherId) }).select("title").lean<ICourse>().exec();
    return c ? { id: str(c._id), title: c.title } : null;
  };

  const isEnrolled = async (studentId: string, courseId: string) => Boolean(await EnrollmentModel.exists({ courseId: oid(courseId), studentId: oid(studentId) }));

  const progressOf = async (studentId: string, courseId: string, lessonId: string) => {
    const e = await EnrollmentModel.findOne({ courseId: oid(courseId), studentId: oid(studentId) }).select("progress").lean<IEnrollment>().exec();
    const entry = (e?.progress ?? []).find((p) => str(p.lectureId) === lessonId);
    return entry ? { positionSec: entry.positionSec ?? 0, completed: Boolean(entry.completed) } : null;
  };

  /** Place in a lesson + study time per Pakistan day (same fields as HunarHubApp `saveStudentProgress`). */
  const saveProgress = async (studentId: string, courseId: string, lessonId: string, input: { positionSec: number; completed?: boolean; watchedSec?: number }) => {
    const enrolment = await EnrollmentModel.findOne({ courseId: oid(courseId), studentId: oid(studentId) });
    if (!enrolment) return null;
    const now = new Date();
    // Copies: the field is Mixed, so changing the stored objects in place would not be saved
    const progress = ((enrolment.progress ?? []) as IProgress[]).map((p) => ({ ...p }));
    const entry = progress.find((p) => str(p.lectureId) === lessonId);
    const finishing = Boolean(input.completed) && !entry?.completed;
    if (entry) {
      entry.positionSec = input.positionSec;
      entry.completed = Boolean(entry.completed) || Boolean(input.completed);
      if (finishing) entry.completedAt = now;
      entry.updatedAt = now;
    } else {
      progress.push({ lectureId: oid(lessonId), positionSec: input.positionSec, completed: Boolean(input.completed), completedAt: input.completed ? now : null, updatedAt: now });
    }
    enrolment.set("progress", progress);
    enrolment.markModified("progress");
    if (input.watchedSec) {
      const day = now.toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
      const studyLog = ((enrolment.get("studyLog") ?? []) as { day: string; seconds: number }[]).map((d) => ({ ...d }));
      const today = studyLog.find((d) => d.day === day);
      if (today) today.seconds = (today.seconds ?? 0) + Math.round(input.watchedSec);
      else studyLog.push({ day, seconds: Math.round(input.watchedSec) });
      enrolment.set("studyLog", studyLog.slice(-70)); // about two months
      enrolment.markModified("studyLog");
    }
    await enrolment.save();
    if (finishing) log(studentId, "lecture.complete", lessonId);
    return { completed: Boolean(entry?.completed ?? input.completed) };
  };

  // ---------------- student report & ports for calendar / certificates ----------------

  /** Last 7 PKT days study minutes, last 6 weeks lessons finished, and per-course breakdown. */
  const studentReport = async (studentId: string) => {
    const enrolments = await EnrollmentModel.find({ studentId: oid(studentId) }).lean<(IEnrollment & { studyLog?: { day: string; seconds: number }[] })[]>().exec();
    const courseIds = enrolments.map((e) => e.courseId);
    const [courses, lessons] = await Promise.all([
      CourseModel.find({ _id: { $in: courseIds } }).select("title").lean<ICourse[]>().exec(),
      lessonsOf(courseIds, true),
    ]);
    const pktDay = (at: number) => new Date(at).toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
    const now = Date.now();
    const days = Array.from({ length: 7 }, (_, i) => pktDay(now - (6 - i) * 86_400_000));
    const daySet = new Set(days);
    const minutesPerDay = days.map((day) =>
      Math.round(
        enrolments.reduce(
          (sum, e) => sum + (e.studyLog ?? []).filter((d) => d.day === day).reduce((s, d) => s + (d.seconds ?? 0), 0),
          0
        ) / 60
      )
    );
    const publishedIds = new Set(lessons.map((l) => str(l._id)));
    const finished = enrolments.flatMap((e) =>
      (e.progress ?? []).filter((p) => p.completed && publishedIds.has(str(p.lectureId))).map((p) => +new Date(p.completedAt ?? p.updatedAt ?? 0))
    );
    const lessonsPerWeek = Array.from({ length: 6 }, (_, i) => {
      const end = now - (5 - i) * 7 * 86_400_000;
      return finished.filter((t) => t > end - 7 * 86_400_000 && t <= end).length;
    });
    const byCourse = enrolments
      .map((e) => {
        const course = courses.find((c) => str(c._id) === str(e.courseId));
        if (!course) return null;
        const courseLessons = lessons.filter((l) => str(l.courseId) === str(e.courseId));
        const doneSet = new Set((e.progress ?? []).filter((p) => p.completed).map((p) => str(p.lectureId)));
        const lessonsDone = courseLessons.filter((l) => doneSet.has(str(l._id))).length;
        const minutes7d = Math.round(
          (e.studyLog ?? []).filter((d) => daySet.has(d.day)).reduce((s, d) => s + (d.seconds ?? 0), 0) / 60
        );
        return {
          id: str(course._id),
          title: course.title,
          lessonsDone,
          lessons: courseLessons.length,
          percent: courseLessons.length ? Math.round((lessonsDone / courseLessons.length) * 100) : 0,
          minutes7d,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    return {
      days,
      minutesPerDay,
      lessonsPerWeek,
      totalMinutes7d: minutesPerDay.reduce((a, b) => a + b, 0),
      totalLessonsDone: byCourse.reduce((a, c) => a + c.lessonsDone, 0),
      totalLessons: byCourse.reduce((a, c) => a + c.lessons, 0),
      courses: byCourse,
    };
  };

  const teacherCourseIds = async (teacherId: string): Promise<string[]> => {
    const rows = await CourseModel.find({ teacherId: oid(teacherId) }).select("_id").lean<Pick<ICourse, "_id">[]>().exec();
    return rows.map((r) => str(r._id));
  };

  const studentCourseIds = async (studentId: string): Promise<string[]> => {
    const ids = await EnrollmentModel.find({ studentId: oid(studentId) }).distinct("courseId");
    return ids.map((id) => str(id));
  };

  const courseTitles = async (courseIds: string[]): Promise<{ id: string; title: string }[]> => {
    const valid = courseIds.filter((id) => mongoose.isValidObjectId(id)).map(oid);
    if (!valid.length) return [];
    const rows = await CourseModel.find({ _id: { $in: valid } }).select("title").sort({ title: 1 }).lean<Pick<ICourse, "_id" | "title">[]>().exec();
    return rows.map((r) => ({ id: str(r._id), title: r.title }));
  };

  const enrolledStudentIds = async (courseId: string): Promise<string[]> => {
    if (!mongoose.isValidObjectId(courseId)) return [];
    const ids = await EnrollmentModel.find({ courseId: oid(courseId) }).distinct("studentId");
    return ids.map((id) => str(id));
  };

  const studentCompletionSummary = async (studentId: string) => {
    const enrolments = await EnrollmentModel.find({ studentId: oid(studentId) }).select("courseId progress").lean<IEnrollment[]>().exec();
    if (!enrolments.length) return [];
    const courseIds = enrolments.map((e) => e.courseId);
    const [courses, lessons] = await Promise.all([
      CourseModel.find({ _id: { $in: courseIds } }).select("title teacherId").lean<Pick<ICourse, "_id" | "title" | "teacherId">[]>().exec(),
      lessonsOf(courseIds, true),
    ]);
    return enrolments
      .map((e) => {
        const course = courses.find((c) => str(c._id) === str(e.courseId));
        if (!course) return null;
        const published = lessons.filter((l) => str(l.courseId) === str(e.courseId));
        const publishedIds = new Set(published.map((l) => str(l._id)));
        const done = (e.progress ?? []).filter((p) => p.completed && publishedIds.has(str(p.lectureId)));
        const completedAt =
          published.length > 0 && done.length >= published.length
            ? new Date(Math.max(...done.map((p) => +new Date(p.completedAt ?? p.updatedAt ?? Date.now()))))
            : null;
        return {
          courseId: str(course._id),
          courseTitle: course.title,
          teacherId: str(course.teacherId),
          publishedCount: published.length,
          completedCount: done.length,
          completedAt,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  };

  const assistantStudentContext = async (studentId: string) => {
    const enrolments = await EnrollmentModel.find({ studentId: oid(studentId) }).lean<IEnrollment[]>().exec();
    if (!enrolments.length) return { courses: [], documents: [] };
    const courseIds = enrolments.map((e) => e.courseId);
    const [courses, lessons, materials] = await Promise.all([
      CourseModel.find({ _id: { $in: courseIds } }).select("title").lean<Pick<ICourse, "_id" | "title">[]>().exec(),
      lessonsOf(courseIds, true),
      MaterialModel.find({ courseId: { $in: courseIds }, uploaded: true }).select("title courseId lectureId").lean<Pick<IMaterial, "_id" | "title" | "courseId" | "lectureId">[]>().exec(),
    ]);
    const publishedIds = new Set(lessons.map((l) => str(l._id)));
    const progress = enrolments.flatMap((e) => e.progress ?? []);
    const courseTitleById = new Map(courses.map((c) => [str(c._id), c.title]));
    return {
      courses: courses.map((c) => {
        const list = lessons.filter((l) => str(l.courseId) === str(c._id));
        return {
          id: str(c._id),
          title: c.title,
          lectures: list.map((l, i) => {
            const p = progress.find((x) => str(x.lectureId) === str(l._id));
            return {
              id: str(l._id),
              title: l.title,
              number: i + 1,
              total: list.length,
              completed: Boolean(p?.completed),
              positionSec: p?.positionSec ?? 0,
              durationSec: l.durationSec ?? 0,
              lastSeen: p?.updatedAt ? new Date(p.updatedAt).getTime() : 0,
              available: true,
            };
          }),
        };
      }),
      documents: materials
        .filter((m) => !m.lectureId || publishedIds.has(str(m.lectureId)))
        .map((m) => ({
          id: str(m._id),
          title: m.title,
          courseTitle: courseTitleById.get(str(m.courseId)) ?? "",
        })),
    };
  };

  return Object.freeze({
    ownedCourse,
    isEnrolled,
    progressOf,
    saveProgress,
    studentReport,
    assistantStudentContext,
    teacherCourseIds,
    studentCourseIds,
    courseTitles,
    enrolledStudentIds,
    studentCompletionSummary,
    teacherCourses,
    teacherCourse,
    create,
    update,
    remove,
    courseStudents,
    allStudents,
    enrol,
    unenrol,
    teacherDashboard,
    learning,
    studentCourse,
    enrolledCourse,
    adminList,
    adminDetail,
    removeUserData,
    userFootprint,
    ownCourse,
  });
};

export type CoursesService = ReturnType<typeof makeCoursesService>;
