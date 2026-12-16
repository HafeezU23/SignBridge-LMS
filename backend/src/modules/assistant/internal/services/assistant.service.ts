/**
 * Assistant service: orchestrates rules, LLM agent with tools, audio transcription, and material indexing jobs.
 */
import { logger, queue } from "../../../../shared/index.js";
import { JOB_INDEX_CAPTIONS, JOB_INDEX_MATERIAL, type AssistantPlace, type StudentContext } from "../constants/assistant.js";
import { answerAssistant, answerByRules } from "../utils/brain.js";
import { appCommand } from "../utils/commands.js";
import { isLlmConfigured, runAgent } from "../utils/llm.js";
import { transcribeSpeech } from "../utils/stt.js";
import type { AssistantAskInput, AssistantSpeakInput } from "../validator/assistant.validator.js";
import type { MaterialIndexService } from "./materialIndex.service.js";
import type { AssistantDeps } from "./ports.js";
import type { AssistantActor, ToolsService } from "./tools.service.js";

const QUESTION = /^(which|what|where|when|how|why|who|did|do|does|am|is|are|can|kitne|kya|kahan|kab|kaun|kaise)\b|\?\s*$/;

function systemPrompt(ctx: StudentContext, place: AssistantPlace, user: AssistantActor, mode: "voice" | "chat"): string {
  const course = ctx.courses.find((c) => c.id === place.courseId);
  const lesson = course?.lectures.find((l) => l.id === place.lectureId);
  const now = new Date().toLocaleString("en-GB", { timeZone: "Asia/Karachi", weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true });
  const where = [`the ${place.page} section`, course && `course "${course.title}" (courseId ${course.id})`, lesson && `lesson ${lesson.number} "${lesson.title}" (lessonId ${lesson.id})`]
    .filter(Boolean)
    .join(", ");
  return [
    `You are the assistant inside EduPercept, a desktop learning app for Deaf, hard of hearing, blind and speech-impaired learners in Pakistan. You are talking to a signed-in ${user.role}.`,
    mode === "voice"
      ? "They SPOKE (words may be misheard) and your answer is read aloud: at most 3 short sentences, no lists."
      : "They TYPED (they may not hear): answer in short clear sentences; a short list is fine.",
    "Words may be informal, misspelt or mixed English / Urdu / Roman Urdu (chalao = play, kholo = open, kal = yesterday or tomorrow, pichla = previous, kitne = how many, baqi = left).",
    "Look facts up with tools before answering: never guess courses, lessons, numbers, dates or times. EduPercept has no assignments or quizzes (lessons, materials and certificates instead).",
    "When they want something DONE (open, play, resume, go to a section, pause, captions) call the matching ACTION tool. Plain text only, no markdown. Never show ids.",
    `Now in Pakistan: ${now}. They are on ${where}.`,
  ].join("\n");
}

export const makeAssistantService = (deps: AssistantDeps, index: MaterialIndexService, tools: ToolsService) => {
  const ask = async (user: AssistantActor, input: AssistantAskInput) => {
    const ctx: StudentContext = {
      courses: input.context.courses.map((course) => ({
        ...course,
        lectures: course.lectures.map((lecture, i) => ({ ...lecture, number: i + 1, total: course.lectures.length })),
      })),
      documents: input.context.documents,
    };

    const t = input.text.toLowerCase().replace(/[.,!?]/g, " ").replace(/\s+/g, " ").trim();
    const count = t.split(" ").filter(Boolean).length;
    const course = ctx.courses.find((c) => c.id === input.place.courseId);
    const lecture = course?.lectures.find((l) => l.id === input.place.lectureId);

    let reply = null;
    let provider: string | undefined;
    let usedTools: string[] = [];

    if (!isLlmConfigured()) {
      reply = await answerAssistant(input.text, ctx, input.place);
    } else {
      const command = count <= 5 ? appCommand(t, { course, lecture }) : null;
      if (command) {
        reply = command;
      } else if (count <= 3 && !QUESTION.test(t)) {
        reply = answerByRules(input.text, ctx, input.place);
      }
      if (!reply) {
        const agent = await runAgent({
          system: systemPrompt(ctx, input.place, user, input.mode),
          history: input.history.slice(-8),
          text: input.text,
          tools: tools.toolsFor(user.role),
          execute: (name, args) => tools.runTool(name, args, { user, ctx, place: input.place }),
        });
        if (agent) {
          reply = agent.reply;
          provider = agent.provider;
          usedTools = agent.tools;
        } else {
          reply = await answerAssistant(input.text, ctx, input.place);
        }
      }
    }

    // Privacy: log only kind & metadata, never what was spoken or typed
    void deps.activity
      ?.log({
        actorId: user.id,
        action: "assistant.ask",
        meta: { via: reply.via, action: reply.action?.type ?? null, provider: provider ?? null, tools: usedTools },
      })
      .catch(() => undefined);

    return { say: reply.say, action: reply.action ?? null };
  };

  const transcribe = (audio: Buffer, mime: string) => transcribeSpeech(audio, mime);

  const speak = async (_input: AssistantSpeakInput): Promise<{ url: string } | null> => {
    // Desktop portals fall back to Windows built-in speech synthesis when /speak returns 204.
    return null;
  };

  const enqueueMaterialIndex = async (materialId: string) => {
    await queue.enqueue(JOB_INDEX_MATERIAL, { materialId }, { dedupeKey: `${JOB_INDEX_MATERIAL}:${materialId}` });
  };

  const enqueueLessonIndex = async (lessonId: string) => {
    await queue.enqueue(JOB_INDEX_CAPTIONS, { lessonId }, { dedupeKey: `${JOB_INDEX_CAPTIONS}:${lessonId}` });
  };

  const indexMaterialNow = async (materialId: string) => {
    try {
      await index.indexMaterial(materialId);
    } catch (err) {
      logger.warn({ materialId, err: err instanceof Error ? err.message : String(err) }, "material indexing failed");
    }
  };

  const indexLessonNow = async (lessonId: string) => {
    try {
      await index.indexLessonCaptions(lessonId);
    } catch (err) {
      logger.warn({ lessonId, err: err instanceof Error ? err.message : String(err) }, "lesson caption indexing failed");
    }
  };

  const onJobRetry = async (job: { type: string; payload: Record<string, unknown> }) => {
    if (job.type === JOB_INDEX_MATERIAL && typeof job.payload.materialId === "string") {
      await index.indexMaterial(job.payload.materialId);
    } else if (job.type === JOB_INDEX_CAPTIONS && typeof job.payload.lessonId === "string") {
      await index.indexLessonCaptions(job.payload.lessonId);
    }
  };

  return Object.freeze({ ask, transcribe, speak, enqueueMaterialIndex, enqueueLessonIndex, indexMaterialNow, indexLessonNow, onJobRetry });
};

export type AssistantService = ReturnType<typeof makeAssistantService>;
