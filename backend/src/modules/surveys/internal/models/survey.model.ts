import mongoose, { Schema, type Model, type Types } from "mongoose";
import { SURVEY_AUDIENCES, SURVEY_QUESTION_TYPES, SURVEY_STATUSES, type SurveyAudience, type SurveyQuestionType, type SurveyStatus } from "../constants/surveys.js";

export interface ISurveyQuestion {
  id: string;
  type: SurveyQuestionType;
  label: string;
  help: string;
  required: boolean;
  options: string[];
  min: number | null;
  max: number | null;
}

export interface ISurvey {
  _id: Types.ObjectId;
  title: string;
  description: string;
  audience: SurveyAudience;
  required: boolean;
  status: SurveyStatus;
  questions: ISurveyQuestion[];
  createdBy?: Types.ObjectId;
  publishedAt?: Date | null;
  closedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const questionSchema = new Schema<ISurveyQuestion>(
  {
    id: { type: String, required: true },
    type: { type: String, enum: SURVEY_QUESTION_TYPES, required: true },
    label: { type: String, required: true },
    help: { type: String, default: "" },
    required: { type: Boolean, default: true },
    options: { type: [String], default: [] },
    min: { type: Number, default: null },
    max: { type: Number, default: null },
  },
  { _id: false }
);

/** `surveys` (SHARED with HunarHubApp). */
const surveySchema = new Schema<ISurvey>(
  {
    title: { type: String, required: true },
    description: { type: String, default: "" },
    audience: { type: String, enum: SURVEY_AUDIENCES, default: "teacher" },
    required: { type: Boolean, default: true },
    status: { type: String, enum: SURVEY_STATUSES, default: "draft" },
    questions: { type: [questionSchema], default: [] },
    createdBy: Schema.Types.ObjectId,
    publishedAt: { type: Date, default: null },
    closedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "surveys", strict: false }
);
surveySchema.index({ status: 1, audience: 1, required: 1 });
surveySchema.index({ createdAt: -1 });

export interface ISurveyAnswer {
  questionId: string;
  value: string | number | string[];
}

export interface ISurveyResponse {
  _id: Types.ObjectId;
  surveyId: Types.ObjectId;
  userId: Types.ObjectId;
  answers: ISurveyAnswer[];
  submittedAt: Date;
}

/** `survey_responses` (SHARED with HunarHubApp): one response per user per survey. */
const surveyResponseSchema = new Schema<ISurveyResponse>(
  {
    surveyId: { type: Schema.Types.ObjectId, required: true },
    userId: { type: Schema.Types.ObjectId, required: true },
    answers: { type: [{ _id: false, questionId: String, value: Schema.Types.Mixed }], default: [] },
    submittedAt: { type: Date, default: Date.now },
  },
  { timestamps: false, collection: "survey_responses", strict: false }
);
surveyResponseSchema.index({ surveyId: 1, userId: 1 }, { unique: true });
surveyResponseSchema.index({ userId: 1 });

const model = <T>(name: string, schema: Schema<T>): Model<T> => (mongoose.models[name] as Model<T>) || mongoose.model<T>(name, schema);

export const SurveyModel = model("surveys_Survey", surveySchema);
export const SurveyResponseModel = model("surveys_SurveyResponse", surveyResponseSchema);
