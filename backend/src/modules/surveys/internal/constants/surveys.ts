export const SURVEY_QUESTION_TYPES = ["short_text", "long_text", "number", "single_choice", "multiple_choice"] as const;
export type SurveyQuestionType = (typeof SURVEY_QUESTION_TYPES)[number];

export const SURVEY_QUESTION_LABELS: Record<SurveyQuestionType, string> = {
  short_text: "Short answer",
  long_text: "Paragraph",
  number: "Number",
  single_choice: "Multiple choice (one answer)",
  multiple_choice: "Checkboxes (several answers)",
};

export const SURVEY_STATUSES = ["draft", "published", "closed"] as const;
export type SurveyStatus = (typeof SURVEY_STATUSES)[number];

export const SURVEY_AUDIENCES = ["teacher"] as const;
export type SurveyAudience = (typeof SURVEY_AUDIENCES)[number];

export const SURVEY_LIMITS = { questions: 50, options: 20, textAnswer: 5000, shortAnswer: 300 } as const;
