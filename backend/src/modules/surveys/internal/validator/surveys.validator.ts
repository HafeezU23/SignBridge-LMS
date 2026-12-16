import { z } from "zod";
import { SURVEY_AUDIENCES, SURVEY_LIMITS, SURVEY_QUESTION_TYPES, type SurveyQuestionType } from "../constants/surveys.js";

const objectId = z.string().regex(/^[a-f0-9]{24}$/i, { error: "Not found." });
const isChoice = (type: SurveyQuestionType) => type === "single_choice" || type === "multiple_choice";

export const idParamsSchema = z.object({ id: objectId }).strict();

export const surveyQuestionSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9]{6,24}$/, { error: "Bad question id." }),
    type: z.enum(SURVEY_QUESTION_TYPES),
    label: z.string().trim().min(1, { error: "Write the question." }).max(300, { error: "Use up to 300 characters." }),
    help: z.string().trim().max(500).default(""),
    required: z.boolean().default(true),
    options: z.array(z.string().trim().min(1, { error: "Options cannot be empty." }).max(200)).max(SURVEY_LIMITS.options).default([]),
    min: z.number().finite().nullable().default(null),
    max: z.number().finite().nullable().default(null),
  })
  .strict()
  .check((ctx) => {
    const q = ctx.value;
    if (isChoice(q.type)) {
      if (q.options.length < 2) ctx.issues.push({ code: "custom", input: q.options, path: ["options"], message: "Give at least two options." });
      if (new Set(q.options.map((o) => o.toLowerCase())).size !== q.options.length) {
        ctx.issues.push({ code: "custom", input: q.options, path: ["options"], message: "Each option must be different." });
      }
    }
    if (q.type === "number" && q.min !== null && q.max !== null && q.min > q.max) {
      ctx.issues.push({ code: "custom", input: q.max, path: ["max"], message: "The largest number must be at least the smallest." });
    }
  });
export type SurveyQuestion = z.output<typeof surveyQuestionSchema>;

export const surveyInputSchema = z
  .object({
    title: z.string().trim().min(1, { error: "Give the survey a title." }).max(200, { error: "Use up to 200 characters." }),
    description: z.string().trim().max(3000).default(""),
    audience: z.enum(SURVEY_AUDIENCES).default("teacher"),
    required: z.boolean().default(true),
    questions: z
      .array(surveyQuestionSchema)
      .min(1, { error: "Add at least one question." })
      .max(SURVEY_LIMITS.questions, { error: `Use up to ${SURVEY_LIMITS.questions} questions.` }),
  })
  .strict()
  .check((ctx) => {
    const ids = ctx.value.questions.map((q) => q.id);
    if (new Set(ids).size !== ids.length) ctx.issues.push({ code: "custom", input: ids, path: ["questions"], message: "Two questions have the same id." });
  });
export type SurveyInput = z.output<typeof surveyInputSchema>;

export const surveyAnswerSchema = z
  .object({
    questionId: z.string().max(24),
    value: z.union([z.string().max(SURVEY_LIMITS.textAnswer), z.number().finite(), z.array(z.string().max(200)).max(SURVEY_LIMITS.options)]),
  })
  .strict();
export type SurveyAnswer = z.output<typeof surveyAnswerSchema>;

export const surveySubmitSchema = z.object({ answers: z.array(surveyAnswerSchema).max(SURVEY_LIMITS.questions) }).strict();

export const surveyListQuerySchema = z.object({
  status: z.enum(["all", "draft", "published", "closed"]).catch("all"),
  q: z.string().max(100).catch(""),
  page: z.coerce.number().int().min(1).max(100_000).catch(1),
});

export const responsesQuerySchema = z.object({
  q: z.string().max(100).catch(""),
  page: z.coerce.number().int().min(1).max(100_000).catch(1),
});

/** Checks submitted answers against survey questions; returns problems keyed by questionId. */
export function checkSurveyAnswers(questions: readonly SurveyQuestion[], answers: readonly SurveyAnswer[]): Record<string, string> {
  const problems: Record<string, string> = {};
  for (const q of questions) {
    const value = answers.find((a) => a.questionId === q.id)?.value;
    const empty = value === undefined || value === "" || (Array.isArray(value) && value.length === 0) || (typeof value === "string" && !value.trim());
    if (empty) {
      if (q.required) problems[q.id] = "Please answer this question.";
      continue;
    }
    if (q.type === "short_text" || q.type === "long_text") {
      if (typeof value !== "string") problems[q.id] = "Write an answer.";
      else if (q.type === "short_text" && value.length > SURVEY_LIMITS.shortAnswer) problems[q.id] = `Use up to ${SURVEY_LIMITS.shortAnswer} characters.`;
    } else if (q.type === "number") {
      const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
      if (!Number.isFinite(n)) problems[q.id] = "Enter a number.";
      else if (q.min !== null && n < q.min) problems[q.id] = `Enter ${q.min} or more.`;
      else if (q.max !== null && n > q.max) problems[q.id] = `Enter ${q.max} or less.`;
    } else if (q.type === "single_choice") {
      if (typeof value !== "string" || !q.options.includes(value)) problems[q.id] = "Choose one of the options.";
    } else {
      const list = Array.isArray(value) ? value : [];
      if (!list.length || list.some((v) => !q.options.includes(v)) || new Set(list).size !== list.length) {
        problems[q.id] = "Choose from the options.";
      }
    }
  }
  return problems;
}
