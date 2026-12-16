/**
 * Role-gated read-only data tools & app action tools for EduPercept's assistant.
 * All data queries go through injected module ports, never directly importing other modules' models.
 */
import mongoose from "mongoose";
import { ASSISTANT_PAGES, MEDIA_COMMANDS, clockTime, type AssistantPlace, type AssistantReply, type LectureInfo, type MediaCommand, type StudentContext } from "../constants/assistant.js";
import { applyChoice } from "../utils/brain.js";
import type { ToolDeclaration, ToolOutcome } from "../utils/llm.js";
import type { MaterialIndexService } from "./materialIndex.service.js";
import type { AssistantDeps } from "./ports.js";

export type AssistantActor = { id: string; role: "student" | "teacher" };

export interface ToolCallContext {
  user: AssistantActor;
  ctx: StudentContext;
  place: AssistantPlace;
}

interface Tool extends ToolDeclaration {
  roles: AssistantActor["role"][];
  run(args: Record<string, unknown>, call: ToolCallContext): Promise<ToolOutcome>;
}

const MAX_TEXT = 15_000;
const NOT_YOURS = { error: "That is not one of this person's courses, lessons or documents." };
const isId = (v: unknown): v is string => typeof v === "string" && mongoose.isValidObjectId(v);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const num = (v: unknown, fallback: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
};
const data = (value: unknown): ToolOutcome => ({ data: value });
const cut = (text: string, max = MAX_TEXT) => (text.length > max ? `${text.slice(0, max)} [cut short]` : text);
const pkt = (at: Date | number | string) =>
  new Date(at).toLocaleString("en-GB", { timeZone: "Asia/Karachi", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });
const whenText = (iso: string, allDay: boolean) =>
  new Date(iso).toLocaleString("en-GB", {
    timeZone: "Asia/Karachi",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(allDay ? {} : { hour: "numeric", minute: "2-digit", hour12: true }),
  });

const lessonFacts = (l: LectureInfo) => ({
  number: l.number,
  title: l.title,
  lessonId: l.id,
  finished: l.completed,
  stoppedAt: l.positionSec > 5 && !l.completed ? clockTime(l.positionSec) : null,
  lengthMinutes: l.durationSec ? Math.round(l.durationSec / 60) : null,
  lastWatched: l.lastSeen ? pkt(l.lastSeen) : null,
});

const final = (reply: AssistantReply | null, problem: string): ToolOutcome => (reply ? { final: reply } : data({ error: problem }));

export const makeToolsService = (deps: AssistantDeps, index: MaterialIndexService) => {
  const myCourseIds = (user: AssistantActor) =>
    user.role === "teacher" ? deps.courses.teacherCourseIds(user.id) : deps.courses.studentCourseIds(user.id);

  const tools: Tool[] = [
    {
      name: "get_my_courses",
      description: "The person's courses: for a student courses they are enrolled in with finished/total lessons and next lesson; for a teacher courses they teach.",
      parameters: { type: "object", properties: {} },
      roles: ["student", "teacher"],
      async run(_args, { user }) {
        if (user.role === "teacher") {
          const list = await deps.courses.teacherCourses(user.id);
          return data({
            courses: list.map((c) => ({
              courseId: c.id,
              title: c.title,
              students: c.studentCount,
              lessons: c.lessonCount,
              materials: c.materialCount,
            })),
          });
        }
        const ctx = await deps.courses.assistantStudentContext(user.id);
        return data({
          joinedCourses: ctx.courses.map((c) => {
            const next = c.lectures.find((l) => !l.completed);
            return {
              courseId: c.id,
              title: c.title,
              lessonsFinished: c.lectures.filter((l) => l.completed).length,
              lessonsPublished: c.lectures.length,
              nextLesson: next ? { number: next.number, title: next.title } : null,
            };
          }),
        });
      },
    },
    {
      name: "get_resume_point",
      description: "Where the student stopped last time: most recently watched unfinished lesson and timestamp (or next unfinished lesson).",
      parameters: { type: "object", properties: { courseId: { type: "string", description: "Only this course (optional)." } } },
      roles: ["student"],
      async run(args, { user }) {
        const ctx = await deps.courses.assistantStudentContext(user.id);
        const courses = args.courseId ? ctx.courses.filter((c) => c.id === args.courseId) : ctx.courses;
        if (args.courseId && !courses.length) return data(NOT_YOURS);
        const all = courses.flatMap((c) => c.lectures.map((l) => ({ c, l })));
        const recent = all.filter((x) => x.l.lastSeen && !x.l.completed).sort((a, b) => b.l.lastSeen - a.l.lastSeen)[0];
        const pick = recent ?? all.find((x) => !x.l.completed);
        if (!pick) return data({ result: courses.length ? "Every published lesson is finished." : "The student is not enrolled in any course." });
        return data({ course: pick.c.title, courseId: pick.c.id, lessonsInCourse: pick.c.lectures.length, startedBefore: Boolean(recent), ...lessonFacts(pick.l) });
      },
    },
    {
      name: "get_course_lessons",
      description: "Every lesson of one course in order plus its materials.",
      parameters: { type: "object", properties: { courseId: { type: "string" } }, required: ["courseId"] },
      roles: ["student", "teacher"],
      async run(args, { user }) {
        const courseId = str(args.courseId);
        if (!isId(courseId) || !(await myCourseIds(user)).includes(courseId)) return data(NOT_YOURS);
        const materials = await deps.courses.assistantCourseMaterials(courseId);
        const materialsOf = (lessonId: string | null) =>
          materials.filter((m) => (m.lectureId ?? "") === (lessonId ?? "")).map((m) => ({ documentId: m.id, title: m.title, kind: m.source }));
        if (user.role === "teacher") {
          const lessons = await deps.lessons.assistantCourseLessons(courseId);
          return data({
            lessons: lessons.map((l, i) => ({ number: i + 1, lessonId: l.id, title: l.title, published: l.published, status: l.status, materials: materialsOf(l.id) })),
            courseMaterials: materialsOf(null),
          });
        }
        const course = (await deps.courses.assistantStudentContext(user.id)).courses.find((c) => c.id === courseId);
        if (!course) return data(NOT_YOURS);
        return data({ course: course.title, lessons: course.lectures.map((l) => ({ ...lessonFacts(l), materials: materialsOf(l.id) })), courseMaterials: materialsOf(null) });
      },
    },
    {
      name: "get_upcoming_events",
      description: "Calendar events coming up for this person: own reminders, course events, and admin announcements.",
      parameters: { type: "object", properties: { days: { type: "number", description: "How many days ahead (default 30, max 120)." } } },
      roles: ["student", "teacher"],
      async run(args, { user }) {
        const now = new Date();
        const { events } = await deps.calendar.listForUser(user, { from: now, to: new Date(+now + num(args.days, 30, 1, 120) * 86_400_000) });
        return data({
          now: pkt(now),
          events: events.slice(0, 25).map((e) => ({
            title: e.title,
            kind: e.type,
            when: whenText(e.startsAt, e.allDay),
            course: e.courseTitle,
            details: e.description.slice(0, 300) || null,
            addedBy: e.source === "admin" ? "EduPercept" : e.source === "mine" ? "you" : "teacher",
          })),
        });
      },
    },
    {
      name: "get_pending_work",
      description: "What is left to do: unfinished lessons + upcoming events (students); captions needing review, processing videos, pending surveys, and upcoming events (teachers).",
      parameters: { type: "object", properties: {} },
      roles: ["student", "teacher"],
      async run(_args, { user }) {
        const now = new Date();
        const { events } = await deps.calendar.listForUser(user, { from: now, to: new Date(+now + 14 * 86_400_000) });
        const soon = events.slice(0, 15).map((e) => ({ title: e.title, kind: e.type, when: whenText(e.startsAt, e.allDay), course: e.courseTitle }));
        const note = "EduPercept has no assignments or quizzes feature (courses use lessons, materials and certificates).";
        if (user.role === "teacher") {
          const [pending, surveys, courseList] = await Promise.all([
            deps.lessons.assistantTeacherPending(user.id),
            deps.surveys.pendingForTeacher(user.id),
            deps.courses.teacherCourses(user.id),
          ]);
          const titles = new Map(courseList.map((c) => [c.id, c.title]));
          return data({
            lessonsToCheckCaptions: pending.needsReview.map((l) => ({ title: l.title, course: titles.get(l.courseId) ?? "" })),
            videosProcessing: pending.processing,
            surveysToAnswer: surveys.map((s) => ({ title: s.title, required: s.required })),
            eventsNext14Days: soon,
            note,
          });
        }
        const ctx = await deps.courses.assistantStudentContext(user.id);
        return data({
          courses: ctx.courses.map((c) => {
            const left = c.lectures.filter((l) => !l.completed);
            return { course: c.title, lessonsLeft: left.length, of: c.lectures.length, next: left[0] ? { number: left[0].number, title: left[0].title } : null };
          }),
          eventsNext14Days: soon,
          note,
        });
      },
    },
    {
      name: "get_my_activity",
      description: "What this person did recently in EduPercept (signed in, finished lessons, uploaded, changed settings).",
      parameters: { type: "object", properties: { days: { type: "number", description: "How many days back (default 7, max 90)." } } },
      roles: ["student", "teacher"],
      async run(args, { user }) {
        const rows = (await deps.activity?.recentForActor(user.id, num(args.days, 7, 1, 90))) ?? [];
        return data({ activity: rows.map((r) => ({ when: pkt(r.createdAt), what: r.text, about: r.target })) });
      },
    },
    {
      name: "get_my_report",
      description: "The student's study report: study minutes per day for 7 days and finished lessons for 6 weeks.",
      parameters: { type: "object", properties: {} },
      roles: ["student"],
      async run(_args, { user }) {
        const report = await deps.courses.studentReport(user.id);
        return data({
          minutesPerDay: report.days.map((day, i) => ({ day, minutes: report.minutesPerDay[i] })),
          minutesThisWeek: report.totalMinutes7d,
          lessonsFinishedPerWeek: report.lessonsPerWeek.map((count, i) => ({ weeksAgo: 5 - i, lessons: count })),
        });
      },
    },
    {
      name: "search_course_material",
      description: "Searches course files, notes, links, and lesson captions in the person's own courses for passages relevant to a query.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "What to search for." },
          courseId: { type: "string", description: "Optional courseId filter." },
          lessonId: { type: "string", description: "Optional lessonId filter." },
        },
        required: ["query"],
      },
      roles: ["student", "teacher"],
      async run(args, { user }) {
        const mine = await myCourseIds(user);
        const courseId = str(args.courseId);
        const lessonId = str(args.lessonId);
        if (courseId && !mine.includes(courseId)) return data(NOT_YOURS);
        if (lessonId) {
          const ownerCourse = await deps.lessons.assistantLessonCourseId(lessonId);
          if (!ownerCourse || !mine.includes(ownerCourse)) return data(NOT_YOURS);
        }
        const hits = await index.searchMaterial(str(args.query).slice(0, 300), {
          courseIds: courseId ? [courseId] : mine,
          lessonId: lessonId || null,
          publishedOnly: user.role !== "teacher",
        });
        if (!hits.length) return data({ passages: [], note: "Nothing in this person's course material matched." });
        const [courses, lessons] = await Promise.all([
          deps.courses.courseTitles([...new Set(hits.map((h) => h.courseId))]),
          deps.lessons.assistantLessonMeta([...new Set(hits.map((h) => h.lessonId).filter((x): x is string => Boolean(x)))], user.role !== "teacher"),
        ]);
        const courseMap = new Map(courses.map((c) => [c.id, c.title]));
        const lessonMap = new Map(lessons.map((l) => [l.id, l.title]));
        return data({
          passages: hits.map((h) => ({
            from: h.source === "captions" ? "what the teacher said in the lesson" : h.source === "note" ? "teacher's note" : h.source === "link" ? "link" : "document",
            title: h.title,
            course: courseMap.get(h.courseId) ?? "",
            lesson: h.lessonId ? (lessonMap.get(h.lessonId) ?? null) : null,
            lessonId: h.lessonId,
            documentId: h.materialId,
            atTime: h.startSec !== null ? clockTime(h.startSec) : null,
            text: h.text.slice(0, 1500),
          })),
        });
      },
    },
    {
      name: "read_lesson_captions",
      description: "Reads the full caption transcript of one lesson.",
      parameters: { type: "object", properties: { lessonId: { type: "string" } }, required: ["lessonId"] },
      roles: ["student", "teacher"],
      async run(args, { user }) {
        const lessonId = str(args.lessonId);
        const found = isId(lessonId) ? await deps.lessons.assistantLessonCaptions(user, lessonId) : null;
        if (!found) return data(NOT_YOURS);
        return data(found.captions ? { lesson: found.title, captions: cut(found.captions) } : { lesson: found.title, note: "This lesson has no captions yet." });
      },
    },
    {
      name: "read_document",
      description: "Reads the text of one course document, note, or link.",
      parameters: { type: "object", properties: { documentId: { type: "string" } }, required: ["documentId"] },
      roles: ["student", "teacher"],
      async run(args, { user }) {
        const doc = await deps.courses.assistantReadDocument(user, str(args.documentId));
        if (!doc) return data(NOT_YOURS);
        if (doc.kind === "note") return data({ title: doc.title, kind: "note", text: cut(doc.text) });
        if (doc.kind === "link") return data({ title: doc.title, kind: "link", url: doc.url });
        if ("note" in doc) return data({ title: doc.title, kind: "file", note: doc.note });
        return data({ title: doc.title, kind: "file", pages: doc.pages, text: cut(doc.text) });
      },
    },
    {
      name: "get_teaching_overview",
      description: "A teacher's overview: counts of courses, students, new students this week, published/unpublished lessons.",
      parameters: { type: "object", properties: {} },
      roles: ["teacher"],
      async run(_args, { user }) {
        const overview = await deps.courses.teacherDashboard(user.id);
        return data({ stats: overview });
      },
    },
  ];

  const actions: Tool[] = [
    {
      name: "open_course",
      description: "ACTION: open one of the student's courses on screen.",
      parameters: { type: "object", properties: { courseId: { type: "string" } }, required: ["courseId"] },
      roles: ["student"],
      run: async (args, { ctx }) => final(applyChoice({ action: "open_course", courseId: str(args.courseId) }, ctx), "No such course in the app."),
    },
    {
      name: "play_lesson",
      description: "ACTION: open and play one lesson (resumes where the student stopped).",
      parameters: { type: "object", properties: { lessonId: { type: "string" } }, required: ["lessonId"] },
      roles: ["student"],
      run: async (args, { ctx }) => final(applyChoice({ action: "play_lecture", lectureId: str(args.lessonId) }, ctx), "No such lesson in the app."),
    },
    {
      name: "resume_learning",
      description: "ACTION: continue learning from where the student stopped last time.",
      parameters: { type: "object", properties: {} },
      roles: ["student"],
      run: async (_args, { ctx }) => final(applyChoice({ action: "resume" }, ctx), "Nothing to resume."),
    },
    {
      name: "open_document",
      description: "ACTION: open a readable course document in the document reader.",
      parameters: { type: "object", properties: { documentId: { type: "string" } }, required: ["documentId"] },
      roles: ["student"],
      async run(args, { user }) {
        const documentId = str(args.documentId);
        const doc = await deps.courses.assistantReadDocument(user, documentId);
        if (!doc) return data(NOT_YOURS);
        if (doc.kind === "link") return data({ error: "That is a web link, not a document: open it from the course page." });
        return {
          final: {
            say: `Opening ${doc.title} in the reader. Press Space to start reading, and the arrow keys to go back or forward.`,
            action: { type: "open_document", documentId },
            via: "ai",
          },
        };
      },
    },
    {
      name: "go_to_page",
      description: "ACTION: open a section of the app.",
      parameters: { type: "object", properties: { page: { type: "string", enum: [...ASSISTANT_PAGES] } }, required: ["page"] },
      roles: ["student", "teacher"],
      run: async (args, { ctx }) => final(applyChoice({ action: "navigate", page: str(args.page) }, ctx), "No such page."),
    },
    {
      name: "control_video",
      description: "ACTION: control the open lesson video (play, pause, rewind, forward, faster, slower, captions_on, captions_off, restart, fullscreen).",
      parameters: { type: "object", properties: { command: { type: "string", enum: [...MEDIA_COMMANDS] } }, required: ["command"] },
      roles: ["student", "teacher"],
      async run(args, { place }) {
        const command = MEDIA_COMMANDS.find((c) => c === args.command) as MediaCommand | undefined;
        if (!command) return data({ error: "Unknown video command." });
        if (!place.lectureId) return data({ error: "No lesson is open right now." });
        return { final: { say: "Okay.", action: { type: "media", command }, via: "ai" } };
      },
    },
  ];

  const ALL = [...tools, ...actions];
  const toolsFor = (role: AssistantActor["role"]): ToolDeclaration[] =>
    ALL.filter((t) => t.roles.includes(role)).map(({ name, description, parameters }) => ({ name, description, parameters }));

  const runTool = async (name: string, args: Record<string, unknown>, call: ToolCallContext): Promise<ToolOutcome> => {
    const tool = ALL.find((t) => t.name === name && t.roles.includes(call.user.role));
    if (!tool) return data({ error: `No tool called ${name}.` });
    return tool.run(args && typeof args === "object" ? args : {}, call);
  };

  return Object.freeze({ toolsFor, runTool });
};

export type ToolsService = ReturnType<typeof makeToolsService>;
