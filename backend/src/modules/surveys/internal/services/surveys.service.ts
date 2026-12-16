/**
 * Surveys service (port of HunarHubApp `surveys/surveys.ts`):
 * - Admins create (draft), edit questions while draft, publish, view aggregated results / paged responses / CSV, close, delete.
 * - Teachers see pending published surveys (required ones block portal via SurveyGate) and submit once.
 */
import mongoose, { type PipelineStage } from "mongoose";
import { aggregatePage, badRequest, cleanSearch, conflict, csvCell, forbidden, notFound, searchStage } from "../../../../shared/index.js";
import { SURVEY_QUESTION_LABELS, type SurveyStatus } from "../constants/surveys.js";
import { SurveyModel, SurveyResponseModel, type ISurvey } from "../models/survey.model.js";
import { checkSurveyAnswers, type SurveyAnswer, type SurveyInput } from "../validator/surveys.validator.js";
import type { SurveysDeps } from "./ports.js";

const oid = (id: string) => new mongoose.Types.ObjectId(id);
const str = (v: unknown) => String(v);
const iso = (d?: Date | null) => (d ? new Date(d).toISOString() : null);

const view = (s: ISurvey, responses = 0) => ({
  id: str(s._id),
  title: s.title,
  description: s.description ?? "",
  audience: s.audience,
  required: Boolean(s.required),
  status: s.status,
  questions: (s.questions ?? []).map((q) => ({
    id: q.id,
    type: q.type,
    label: q.label,
    help: q.help ?? "",
    required: q.required !== false,
    options: q.options ?? [],
    min: q.min ?? null,
    max: q.max ?? null,
  })),
  questionCount: (s.questions ?? []).length,
  responses,
  publishedAt: iso(s.publishedAt),
  closedAt: iso(s.closedAt),
  createdAt: iso(s.createdAt)!,
  updatedAt: iso(s.updatedAt)!,
});

export const makeSurveysService = (deps: SurveysDeps) => {
  const log = (actorId: string, action: string, targetId: string, meta: Record<string, unknown> = {}) =>
    void deps.activity?.log({ actorId, action, targetType: "survey", targetId, meta }).catch(() => undefined);

  const list = async (query: { status: string; q: string; page: number }) => {
    const filter: PipelineStage[] = [];
    if (query.status === "draft" || query.status === "published" || query.status === "closed") filter.push({ $match: { status: query.status } });
    const search = searchStage(query.q, ["title", "description"]);
    if (search) filter.push(search);
    type Row = ISurvey & { responseCount: { n: number }[] };
    const [result, teachers] = await Promise.all([
      aggregatePage<Row>(SurveyModel, {
        filter,
        sort: { createdAt: -1, _id: -1 },
        page: query.page,
        perRow: [{ $lookup: { from: "survey_responses", localField: "_id", foreignField: "surveyId", as: "responseCount", pipeline: [{ $count: "n" }] } }],
      }),
      deps.people.activeUserIdsByRoles(["teacher"]),
    ]);
    return {
      ...result,
      q: cleanSearch(query.q),
      teachers: teachers.length,
      items: result.items.map((s) => view(s, s.responseCount[0]?.n ?? 0)),
    };
  };

  const getOne = async (id: string) => {
    const [survey, responses] = await Promise.all([SurveyModel.findById(id).lean<ISurvey>().exec(), SurveyResponseModel.countDocuments({ surveyId: oid(id) })]);
    if (!survey) throw notFound("This survey does not exist.", { code: "NOT_FOUND" });
    return view(survey, responses);
  };

  const create = async (actorId: string, input: SurveyInput) => {
    const doc = await SurveyModel.create({ ...input, status: "draft", createdBy: oid(actorId) });
    log(actorId, "survey.create", str(doc._id), { label: doc.title });
    return getOne(str(doc._id));
  };

  const update = async (actorId: string, id: string, input: SurveyInput) => {
    const survey = await SurveyModel.findById(id).lean<ISurvey>().exec();
    if (!survey) throw notFound("This survey does not exist.", { code: "NOT_FOUND" });
    const set: Record<string, unknown> = { title: input.title, description: input.description, required: input.required };
    if (survey.status === "draft") Object.assign(set, { questions: input.questions, audience: input.audience });
    else if (JSON.stringify(input.questions) !== JSON.stringify(view(survey).questions)) {
      throw forbidden("Questions cannot change after the survey is published.", { code: "SURVEY_LOCKED" });
    }
    await SurveyModel.updateOne({ _id: oid(id) }, { $set: set });
    log(actorId, "survey.update", id, { label: input.title });
    return getOne(id);
  };

  const transition = async (actorId: string, id: string, allowedFrom: SurveyStatus[], to: SurveyStatus) => {
    const survey = await SurveyModel.findById(id).lean<ISurvey>().exec();
    if (!survey) throw notFound("This survey does not exist.", { code: "NOT_FOUND" });
    if (!allowedFrom.includes(survey.status)) throw conflict("This survey cannot move to that status right now.", { code: "BAD_STATUS" });
    const stamp = to === "published" ? { publishedAt: new Date(), closedAt: null } : to === "closed" ? { closedAt: new Date() } : {};
    await SurveyModel.updateOne({ _id: oid(id) }, { $set: { status: to, ...stamp } });
    log(actorId, `survey.${to === "published" ? "publish" : "close"}`, id, { label: survey.title });
    return getOne(id);
  };

  const publish = (actorId: string, id: string) => transition(actorId, id, ["draft", "closed"], "published");
  const close = (actorId: string, id: string) => transition(actorId, id, ["published"], "closed");

  const remove = async (actorId: string, id: string) => {
    const survey = await SurveyModel.findByIdAndDelete(id).lean<ISurvey>().exec();
    if (!survey) throw notFound("This survey does not exist.", { code: "NOT_FOUND" });
    const { deletedCount } = await SurveyResponseModel.deleteMany({ surveyId: survey._id });
    log(actorId, "survey.delete", id, { label: survey.title, responses: deletedCount });
    return { deleted: true, responses: deletedCount };
  };

  const results = async (id: string) => {
    const survey = await getOne(id);
    const surveyId = oid(id);
    const [rows, answeredBy, texts] = await Promise.all([
      SurveyResponseModel.aggregate<{ _id: { q: string; v: unknown }; n: number }>([
        { $match: { surveyId } },
        { $unwind: "$answers" },
        { $unwind: { path: "$answers.value", preserveNullAndEmptyArrays: false } },
        { $group: { _id: { q: "$answers.questionId", v: "$answers.value" }, n: { $sum: 1 } } },
      ]),
      SurveyResponseModel.aggregate<{ _id: string; n: number }>([
        { $match: { surveyId } },
        { $unwind: "$answers" },
        { $match: { "answers.value": { $nin: ["", null, []] } } },
        { $group: { _id: "$answers.questionId", n: { $sum: 1 } } },
      ]),
      SurveyResponseModel.aggregate<{ _id: string; latest: { value: string; at: Date }[] }>([
        { $match: { surveyId } },
        { $sort: { submittedAt: -1 } },
        { $unwind: "$answers" },
        { $match: { "answers.value": { $type: "string", $ne: "" } } },
        { $group: { _id: "$answers.questionId", latest: { $push: { value: "$answers.value", at: "$submittedAt" } } } },
        { $project: { latest: { $slice: ["$latest", 5] } } },
      ]),
    ]);

    return {
      survey,
      questions: survey.questions.map((q) => {
        const answers = answeredBy.find((a) => a._id === q.id)?.n ?? 0;
        const mine = rows.filter((r) => r._id.q === q.id);
        if (q.type === "single_choice" || q.type === "multiple_choice") {
          return {
            ...q,
            typeLabel: SURVEY_QUESTION_LABELS[q.type],
            answers,
            counts: q.options.map((o) => ({ option: o, count: mine.find((r) => r._id.v === o)?.n ?? 0 })),
          };
        }
        if (q.type === "number") {
          const values = mine.flatMap((r) => (typeof r._id.v === "number" ? Array<number>(r.n).fill(r._id.v) : []));
          const sum = values.reduce((a, b) => a + b, 0);
          return {
            ...q,
            typeLabel: SURVEY_QUESTION_LABELS[q.type],
            answers,
            stats: values.length ? { average: Math.round((sum / values.length) * 100) / 100, min: Math.min(...values), max: Math.max(...values) } : null,
          };
        }
        return {
          ...q,
          typeLabel: SURVEY_QUESTION_LABELS[q.type],
          answers,
          latest: (texts.find((t) => t._id === q.id)?.latest ?? []).map((l) => ({ value: l.value, at: new Date(l.at).toISOString() })),
        };
      }),
    };
  };

  const responses = async (id: string, query: { q: string; page: number }) => {
    const exists = await SurveyModel.exists({ _id: id });
    if (!exists) throw notFound("This survey does not exist.", { code: "NOT_FOUND" });
    const filter: PipelineStage[] = [
      { $match: { surveyId: oid(id) } },
      { $lookup: { from: "users", localField: "userId", foreignField: "_id", as: "person", pipeline: [{ $project: { name: 1, email: 1, role: 1 } }] } },
      { $set: { person: { $first: "$person" } } },
    ];
    const search = searchStage(query.q, ["person.name", "person.email"]);
    if (search) filter.push(search);
    type Row = { _id: unknown; submittedAt: Date; answers: SurveyAnswer[]; person?: { _id: unknown; name: string; email: string; role: string } };
    const result = await aggregatePage<Row>(SurveyResponseModel, { filter, sort: { submittedAt: -1, _id: -1 }, page: query.page });
    return {
      ...result,
      q: cleanSearch(query.q),
      items: result.items.map((r) => ({
        id: str(r._id),
        submittedAt: new Date(r.submittedAt).toISOString(),
        person: r.person ? { id: str(r.person._id), name: r.person.name, email: r.person.email, role: r.person.role } : null,
        answers: r.answers,
      })),
    };
  };

  const exportCsv = async (id: string) => {
    const survey = await getOne(id);
    const rows = await SurveyResponseModel.find({ surveyId: oid(id) }).sort({ submittedAt: 1 }).limit(50_000).lean().exec();
    const people = new Map((await deps.people.byIds([...new Set(rows.map((r) => str(r.userId)))])).map((p) => [p.id, p]));
    const header = ["submitted_at", "name", "email", ...survey.questions.map((q) => q.label)];
    const lines = rows.map((r) => {
      const person = people.get(str(r.userId));
      const ans = (r.answers ?? []) as SurveyAnswer[];
      return [
        new Date(r.submittedAt).toISOString(),
        person?.name ?? "(deleted account)",
        person?.email ?? "",
        ...survey.questions.map((q) => {
          const v = ans.find((a) => a.questionId === q.id)?.value;
          return Array.isArray(v) ? v.join("; ") : v;
        }),
      ]
        .map(csvCell)
        .join(",");
    });
    const slug = survey.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "survey";
    return { filename: `edupercept-survey-${slug}.csv`, csv: [header.map(csvCell).join(","), ...lines].join("\n") };
  };

  // ---------------- teacher ----------------

  const pendingForTeacher = async (teacherId: string) => {
    const answered = await SurveyResponseModel.find({ userId: oid(teacherId) }).distinct("surveyId");
    const rows = await SurveyModel.find({ status: "published", audience: "teacher", _id: { $nin: answered } })
      .sort({ required: -1, publishedAt: 1 })
      .limit(20)
      .lean<ISurvey[]>()
      .exec();
    return rows.map((s) => {
      const { responses: _r, ...rest } = view(s);
      return rest;
    });
  };

  const submit = async (teacherId: string, surveyId: string, answers: SurveyAnswer[]) => {
    const survey = await SurveyModel.findOne({ _id: surveyId, status: "published", audience: "teacher" }).lean<ISurvey>().exec();
    if (!survey) throw notFound("This survey is not available.", { code: "NOT_FOUND" });
    const problems = checkSurveyAnswers(survey.questions, answers);
    if (Object.keys(problems).length > 0) {
      throw badRequest("Please check your answers.", {
        code: "VALIDATION_ERROR",
        issues: Object.entries(problems).map(([field, message]) => ({ field, message })),
      });
    }
    const clean = survey.questions
      .map((q) => {
        const raw = answers.find((a) => a.questionId === q.id)?.value;
        if (raw === undefined || raw === "" || (Array.isArray(raw) && !raw.length)) return null;
        return {
          questionId: q.id,
          value: q.type === "number" ? Number(raw) : typeof raw === "string" ? raw.trim() : raw,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    try {
      await SurveyResponseModel.create({ surveyId: survey._id, userId: oid(teacherId), answers: clean, submittedAt: new Date() });
    } catch (err: unknown) {
      if ((err as { code?: number }).code === 11000) throw conflict("You already answered this survey.", { code: "ALREADY_ANSWERED" });
      throw err;
    }
    log(teacherId, "survey.submit", surveyId, { label: survey.title });
    return { submitted: true };
  };

  return Object.freeze({ list, getOne, create, update, publish, close, remove, results, responses, exportCsv, pendingForTeacher, submit });
};

export type SurveysService = ReturnType<typeof makeSurveysService>;
