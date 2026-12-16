/**
 * Rule-based matcher and structured JSON fallback for EduPercept's assistant.
 */
import { config, logger } from "../../../../shared/index.js";
import { ASSISTANT_PAGES, clockTime, type AssistantPlace, type AssistantReply, type CourseInfo, type LectureInfo, type StudentContext } from "../constants/assistant.js";
import { PAGE_LABEL, appCommand } from "./commands.js";

const spokenTime = (sec: number) => {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return m ? `${m} minute${m === 1 ? "" : "s"}${s ? ` ${s} seconds` : ""}` : `${s} seconds`;
};

const lastTouched = (lectures: LectureInfo[]) => [...lectures].filter((l) => l.lastSeen).sort((a, b) => b.lastSeen - a.lastSeen)[0];
const nextLecture = (course: CourseInfo) => {
  const last = lastTouched(course.lectures);
  if (last && !last.completed) return last;
  return course.lectures.find((l) => !l.completed);
};

export function courseSummary(course: CourseInfo): string {
  const total = course.lectures.length;
  if (!total) return `${course.title} has no published lessons yet.`;
  const done = course.lectures.filter((l) => l.completed).length;
  const last = lastTouched(course.lectures);
  const next = nextLecture(course);
  let text = `${course.title}. You have completed ${done} of ${total} lessons, ${total - done} remaining.`;
  if (last && !last.completed && last.positionSec > 5) {
    text += ` Last time you stopped at lesson ${last.number}, ${last.title}, at ${spokenTime(last.positionSec)}. Say resume to continue from there.`;
  } else if (next) {
    text += ` Next is lesson ${next.number}, ${next.title}. Say play to start it.`;
  } else {
    text += " You have finished every lesson in this course.";
  }
  return text;
}

function lectureIntro(course: CourseInfo, lecture: LectureInfo, resume: boolean): string {
  if (!lecture.available) {
    return `Opening lesson ${lecture.number} of ${lecture.total} in ${course.title}: ${lecture.title}. The video for this lesson is not uploaded yet, so it cannot play.`;
  }
  const where = resume && lecture.positionSec > 5 && !lecture.completed ? ` Resuming from ${spokenTime(lecture.positionSec)}.` : "";
  const left = lecture.total - lecture.number;
  return `Playing lesson ${lecture.number} of ${lecture.total} in ${course.title}: ${lecture.title}.${where} ${left ? `${left} more after this one.` : "This is the last lesson."}`;
}

function openLecture(course: CourseInfo, lecture: LectureInfo, via: AssistantReply["via"]): AssistantReply {
  return { say: lectureIntro(course, lecture, true), action: { type: "play_lecture", courseId: course.id, lectureId: lecture.id }, via };
}

function resumeAnywhere(ctx: StudentContext, via: AssistantReply["via"]): AssistantReply {
  const all = ctx.courses.flatMap((c) => c.lectures.map((l) => ({ c, l })));
  const recent = all.filter((x) => x.l.lastSeen && !x.l.completed).sort((a, b) => b.l.lastSeen - a.l.lastSeen)[0];
  const pick = recent ?? all.find((x) => !x.l.completed);
  if (!pick) {
    return {
      say: ctx.courses.length ? "You have finished all your lessons. Well done!" : "You are not enrolled in any course yet. Ask your teacher to add you.",
      via,
    };
  }
  return openLecture(pick.c, pick.l, via);
}

const STOP = new Set(
  "a an the to of in on my me please open start play watch go course courses class lecture lectures lesson video document documents read for and with i want can you".split(" ")
);
const words = (text: string) =>
  text.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w && !STOP.has(w));

function nameScore(spoken: string[], title: string): number {
  const target = words(title);
  if (!target.length || !spoken.length) return 0;
  let hits = 0;
  for (const t of target) if (spoken.some((s) => s === t || (s.length >= 4 && (t.startsWith(s) || s.startsWith(t))))) hits++;
  return hits / target.length;
}

function bestMatch<T extends { title: string }>(spoken: string[], list: T[], threshold = 0.5): T | undefined {
  const scored = list.map((item) => ({ item, score: nameScore(spoken, item.title) })).sort((a, b) => b.score - a.score);
  const [first, second] = scored;
  if (!first || first.score < threshold) return undefined;
  if (second && second.score === first.score) return undefined;
  return first.item;
}

const matchCourse = (spoken: string[], courses: CourseInfo[]) => bestMatch(spoken, courses, 0.3);

const NUMBER_WORDS: Record<string, number> = {
  one: 1, first: 1, two: 2, second: 2, three: 3, third: 3, four: 4, fourth: 4, five: 5, fifth: 5,
  six: 6, sixth: 6, seven: 7, seventh: 7, eight: 8, eighth: 8, nine: 9, ninth: 9, ten: 10, tenth: 10,
};

function lectureNumber(text: string): number | undefined {
  const m =
    /\b(?:lecture|lesson|video|number)\s+(\d{1,3}|[a-z]+)\b/.exec(text) ??
    /\b(\d{1,3}|first|second|third|fourth|fifth|last)\s+(?:lecture|lesson|video)\b/.exec(text);
  if (!m) return undefined;
  if (m[1] === "last") return -1;
  return /^\d+$/.test(m[1]!) ? Number(m[1]) : NUMBER_WORDS[m[1]!];
}

function currentCourse(ctx: StudentContext, place: AssistantPlace): { course?: CourseInfo; lecture?: LectureInfo } {
  const course = ctx.courses.find((c) => c.id === place.courseId);
  const lecture = course?.lectures.find((l) => l.id === place.lectureId);
  return { course, lecture };
}

export function answerByRules(text: string, ctx: StudentContext, place: AssistantPlace): AssistantReply | null {
  const t = text.toLowerCase().replace(/[.,!?]/g, " ").replace(/\s+/g, " ").trim();
  const spoken = words(t);
  const here = currentCourse(ctx, place);
  const command = appCommand(t, here);
  if (command) return command;

  const wantsPlay = /\b(play|start|watch|begin|resume|continue|carry on|chalao|chala do|chalayen|shuru|dikhao)\b/.test(t);
  const wantsResume = /\b(resume|continue|carry on|where i (left|stopped|was)|left off|last time|pick up|stopped|kal|pichla|wahin)\b/.test(t);
  const isQuestion = /^(which|what|where|when|how|did|am|kitne|kya|kahan)\b/.test(t) || /\?\s*$/.test(text);

  if (/\b(how many|how much|progress|remaining|left to|is left|how far|what is left|which (lecture|lesson)|was i on|kitne)\b/.test(t) || (isQuestion && !wantsPlay)) {
    const course = matchCourse(spoken, ctx.courses) ?? here.course;
    if (course) return { say: courseSummary(course), via: "rules" };
    if (!ctx.courses.length) return { say: "You are not enrolled in any course yet.", via: "rules" };
    return { say: ctx.courses.map(courseSummary).join(" "), via: "rules" };
  }

  if (here.course && here.lecture && /\b(next|previous|last one before|go back one)\b.*\b(lecture|lesson|video|one)\b/.test(t)) {
    const step = /\bprevious|before|back\b/.test(t) ? -1 : 1;
    const target = here.course.lectures[here.lecture.number - 1 + step];
    if (!target) return { say: step > 0 ? "This is the last lesson in the course." : "This is the first lesson in the course.", via: "rules" };
    return openLecture(here.course, target, "rules");
  }

  const n = lectureNumber(t);
  if (n !== undefined) {
    const course = matchCourse(spoken.filter((w) => !/^\d+$/.test(w) && !(w in NUMBER_WORDS)), ctx.courses) ?? here.course;
    if (course) {
      const lecture = n === -1 ? course.lectures.at(-1) : course.lectures[n - 1];
      if (!lecture) return { say: `${course.title} has ${course.lectures.length} lessons. There is no lesson ${n === -1 ? "" : n}.`, via: "rules" };
      return openLecture(course, lecture, "rules");
    }
  }

  const course = matchCourse(spoken, ctx.courses);
  if (course) {
    if (wantsPlay || /\b(lectures?|lessons?)\b/.test(t)) {
      const next = nextLecture(course);
      if (!next) {
        return {
          say: course.lectures.length ? `You have finished all lessons in ${course.title}. ${courseSummary(course)}` : `${course.title} has no published lessons yet.`,
          action: { type: "open_course", courseId: course.id },
          via: "rules",
        };
      }
      return openLecture(course, next, "rules");
    }
    return { say: `Opening ${courseSummary(course)}`, action: { type: "open_course", courseId: course.id }, via: "rules" };
  }

  const lectures = ctx.courses.flatMap((c) => c.lectures.map((l) => ({ ...l, course: c })));
  const lecture = spoken.length ? bestMatch(spoken, lectures) : undefined;
  if (lecture && nameScore(spoken, lecture.title) >= 0.6) return openLecture(lecture.course, lecture, "rules");

  const doc = spoken.length ? bestMatch(spoken, ctx.documents) : undefined;
  if (doc && nameScore(spoken, doc.title) >= 0.6) {
    return { say: `Opening the document ${doc.title} from ${doc.courseTitle}. Say read to hear it.`, action: { type: "open_document", documentId: doc.id }, via: "rules" };
  }

  if (wantsResume) {
    if (here.course && !here.lecture) {
      const next = nextLecture(here.course);
      if (next) return openLecture(here.course, next, "rules");
    }
    return resumeAnywhere(ctx, "rules");
  }

  if (/\b(my courses|list (my )?courses|which courses|what courses)\b/.test(t)) {
    if (!ctx.courses.length) return { say: "You are not enrolled in any course yet.", action: { type: "go", page: "my-courses" }, via: "rules" };
    const names = ctx.courses.map((c, i) => `${i + 1}: ${c.title}, ${c.lectures.filter((l) => l.completed).length} of ${c.lectures.length} done`).join(". ");
    return { say: `You have ${ctx.courses.length} courses. ${names}. Say the course name to open it.`, action: { type: "go", page: "my-courses" }, via: "rules" };
  }
  return null;
}

const ACTIONS = `Allowed actions (choose exactly one):
- {"action":"open_course","courseId":"..."}
- {"action":"play_lecture","lectureId":"..."}
- {"action":"resume"}
- {"action":"open_document","documentId":"..."}
- {"action":"progress","courseId":"..." or null}
- {"action":"navigate","page":"dashboard"|"my-courses"|"report"|"certificates"|"manage-courses"|"students"|"calendar"|"help"|"settings"}
- {"action":"answer","say":"..."}
- {"action":"unknown"}`;

const GUIDANCE = `How to decide:
- "where was I", "which lesson was I on", "what did I watch yesterday" -> {"action":"answer","say":"..."} naming the lesson number, title and stoppedAt time, then suggest saying resume.
- "carry on", "continue", "from where I stopped" -> play_lecture.
- Notes, sheet, PDF, document, read -> open_document.
- Roman Urdu: chalao = play, kholo = open, kal = yesterday, wala = the one, pichla = previous, kitne = how many.`;

export interface ModelChoice {
  action?: string;
  courseId?: string | null;
  lectureId?: string;
  documentId?: string;
  page?: string;
  say?: string;
}

export async function answerByModel(text: string, ctx: StudentContext, place: AssistantPlace): Promise<AssistantReply | null> {
  if (!config.ai.groqApiKey) return null;
  const here = currentCourse(ctx, place);
  const data = {
    currentPage: place.page,
    currentCourseId: here.course?.id ?? null,
    currentLectureId: here.lecture?.id ?? null,
    courses: ctx.courses.map((c) => ({
      id: c.id,
      title: c.title,
      lectures: c.lectures.map((l) => ({
        id: l.id,
        number: l.number,
        title: l.title,
        done: l.completed,
        stoppedAt: l.positionSec > 5 && !l.completed ? clockTime(l.positionSec) : null,
        lastWatched: l.lastSeen ? new Date(l.lastSeen).toISOString().slice(0, 16) : null,
        videoUploaded: l.available,
      })),
    })),
    documents: ctx.documents.map((d) => ({ id: d.id, title: d.title, course: d.courseTitle })),
  };
  const system = `You are the assistant of EduPercept, an accessible learning app for deaf, blind and speech-impaired learners. Work out what they want using ONLY the student data below. Never invent courses, lessons or documents; use only the ids given. Reply with JSON only.\n${ACTIONS}\n${GUIDANCE}\nStudent data: ${JSON.stringify(data)}`;
  try {
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${config.ai.groqApiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: config.ai.groqChatModel,
        temperature: 0,
        max_tokens: 400,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: system },
          { role: "user", content: text },
        ],
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(`model ${response.status}`);
    const json = (await response.json()) as { choices?: { message?: { content?: string } }[] };
    const choice = JSON.parse(json.choices?.[0]?.message?.content ?? "{}") as ModelChoice;
    return applyChoice(choice, ctx);
  } catch (error) {
    logger.warn({ err: error }, "assistant model fallback failed");
    return null;
  }
}

export function applyChoice(choice: ModelChoice, ctx: StudentContext): AssistantReply | null {
  const findCourse = (id?: string | null) => ctx.courses.find((c) => c.id === id);
  switch (choice.action) {
    case "open_course": {
      const course = findCourse(choice.courseId);
      return course ? { say: `Opening ${courseSummary(course)}`, action: { type: "open_course", courseId: course.id }, via: "ai" } : null;
    }
    case "play_lecture": {
      for (const course of ctx.courses) {
        const lecture = course.lectures.find((l) => l.id === choice.lectureId);
        if (lecture) return openLecture(course, lecture, "ai");
      }
      return null;
    }
    case "resume":
      return resumeAnywhere(ctx, "ai");
    case "open_document": {
      const doc = ctx.documents.find((d) => d.id === choice.documentId);
      return doc ? { say: `Opening the document ${doc.title}. Say read to hear it.`, action: { type: "open_document", documentId: doc.id }, via: "ai" } : null;
    }
    case "progress": {
      const course = findCourse(choice.courseId);
      if (course) return { say: courseSummary(course), via: "ai" };
      return { say: ctx.courses.length ? ctx.courses.map(courseSummary).join(" ") : "You are not enrolled in any course yet.", via: "ai" };
    }
    case "navigate": {
      const page = ASSISTANT_PAGES.find((p) => p === choice.page);
      return page ? { say: `Opening ${PAGE_LABEL[page]}.`, action: { type: "go", page }, via: "ai" } : null;
    }
    case "answer":
      return choice.say ? { say: String(choice.say).slice(0, 400), via: "ai" } : null;
    default:
      return null;
  }
}

export async function answerAssistant(text: string, ctx: StudentContext, place: AssistantPlace): Promise<AssistantReply> {
  const reply = answerByRules(text, ctx, place) ?? (await answerByModel(text, ctx, place));
  return (
    reply ?? {
      say: `Sorry, I got "${text}" but I am not sure what you want. You can say a course name, continue learning, my progress, or help.`,
      via: "none",
    }
  );
}
