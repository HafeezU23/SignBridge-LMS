import { CALENDAR_MAX_RANGE_DAYS } from "../../src/modules/calendar/internal/constants/calendar.js";
import { calendarEventInputSchema, parseCalendarRange } from "../../src/modules/calendar/internal/validator/calendar.validator.js";
import { CERTIFICATE_CODE } from "../../src/modules/certificates/index.js";
import { SURVEY_LIMITS } from "../../src/modules/surveys/internal/constants/surveys.js";
import { checkSurveyAnswers, surveyInputSchema, type SurveyQuestion } from "../../src/modules/surveys/internal/validator/surveys.validator.js";

describe("phase 7 validators and helpers", () => {
  describe("parseCalendarRange & calendarEventInputSchema", () => {
    it("parses valid ranges and defaults when omitted", () => {
      const def = parseCalendarRange();
      expect(def).not.toBeNull();
      expect(def!.to.getTime()).toBeGreaterThan(def!.from.getTime());

      const ok = parseCalendarRange("2026-06-01T00:00:00Z", "2026-07-01T00:00:00Z");
      expect(ok?.from.toISOString()).toBe("2026-06-01T00:00:00.000Z");
      expect(ok?.to.toISOString()).toBe("2026-07-01T00:00:00.000Z");
    });

    it("rejects reversed, malformed, or oversized date ranges", () => {
      expect(parseCalendarRange("not-a-date", "2026-07-01T00:00:00Z")).toBeNull();
      expect(parseCalendarRange("2026-07-01T00:00:00Z", "2026-07-01T00:00:00Z")).toBeNull();
      expect(parseCalendarRange("2026-07-02T00:00:00Z", "2026-07-01T00:00:00Z")).toBeNull();
      const start = new Date("2026-01-01T00:00:00Z");
      const tooFar = new Date(start.getTime() + (CALENDAR_MAX_RANGE_DAYS + 1) * 86_400_000);
      expect(parseCalendarRange(start.toISOString(), tooFar.toISOString())).toBeNull();
    });

    it("enforces calendar event rules", () => {
      const valid = calendarEventInputSchema.safeParse({
        title: "Exam prep session",
        type: "class",
        allDay: false,
        startsAt: "2026-06-10T10:00:00+05:00",
        endsAt: "2026-06-10T11:30:00+05:00",
        audience: "self",
      });
      expect(valid.success).toBe(true);

      const endBeforeStart = calendarEventInputSchema.safeParse({
        title: "Bad times",
        type: "reminder",
        allDay: false,
        startsAt: "2026-06-10T10:00:00Z",
        endsAt: "2026-06-10T09:00:00Z",
        audience: "self",
      });
      expect(endBeforeStart.success).toBe(false);

      const courseWithoutId = calendarEventInputSchema.safeParse({
        title: "Course quiz",
        type: "quiz",
        allDay: true,
        startsAt: "2026-06-10T00:00:00Z",
        audience: "course",
        courseId: null,
      });
      expect(courseWithoutId.success).toBe(false);

      const tooLong = calendarEventInputSchema.safeParse({
        title: "Too long event",
        type: "other",
        allDay: true,
        startsAt: "2026-06-01T00:00:00Z",
        endsAt: "2026-07-10T00:00:00Z",
        audience: "self",
      });
      expect(tooLong.success).toBe(false);
    });
  });

  describe("surveyInputSchema & checkSurveyAnswers", () => {
    const questions: SurveyQuestion[] = [
      { id: "qshort1", type: "short_text", label: "Topic", help: "", required: true, options: [], min: null, max: null },
      { id: "qlong01", type: "long_text", label: "Notes", help: "", required: false, options: [], min: null, max: null },
      { id: "qnum001", type: "number", label: "Rating", help: "", required: true, options: [], min: 1, max: 5 },
      { id: "qsing01", type: "single_choice", label: "Pace", help: "", required: true, options: ["Slow", "Just right", "Fast"], min: null, max: null },
      { id: "qmult01", type: "multiple_choice", label: "Tools", help: "", required: true, options: ["Captions", "Signs", "Reader"], min: null, max: null },
    ];

    it("validates survey definitions", () => {
      expect(surveyInputSchema.safeParse({ title: "Term feedback", description: "", audience: "teacher", required: true, questions }).success).toBe(true);

      const duplicateOpt = surveyInputSchema.safeParse({
        title: "Bad choice",
        questions: [{ id: "qbad001", type: "single_choice", label: "Pick", options: ["Yes", "yes"] }],
      });
      expect(duplicateOpt.success).toBe(false);

      const badBounds = surveyInputSchema.safeParse({
        title: "Bad bounds",
        questions: [{ id: "qbad002", type: "number", label: "Score", min: 10, max: 2 }],
      });
      expect(badBounds.success).toBe(false);
    });

    it("accepts complete valid answers and ignores empty optional answers", () => {
      const problems = checkSurveyAnswers(questions, [
        { questionId: "qshort1", value: "Accessibility tools" },
        { questionId: "qnum001", value: 4 },
        { questionId: "qsing01", value: "Just right" },
        { questionId: "qmult01", value: ["Captions", "Signs"] },
      ]);
      expect(problems).toEqual({});
    });

    it("reports per-question errors for missing, out-of-range, and invalid options", () => {
      const problems = checkSurveyAnswers(questions, [
        { questionId: "qshort1", value: "x".repeat(SURVEY_LIMITS.shortAnswer + 1) },
        { questionId: "qnum001", value: 9 },
        { questionId: "qsing01", value: "Unknown" },
        { questionId: "qmult01", value: ["Captions", "Captions"] },
      ]);
      expect(problems.qshort1).toContain("300");
      expect(problems.qnum001).toContain("5");
      expect(problems.qsing01).toBeTruthy();
      expect(problems.qmult01).toBeTruthy();

      const missingRequired = checkSurveyAnswers(questions, [{ questionId: "qshort1", value: "   " }]);
      expect(missingRequired.qshort1).toBeTruthy();
      expect(missingRequired.qlong01).toBeUndefined();
      expect(missingRequired.qnum001).toBeTruthy();
    });
  });

  describe("CERTIFICATE_CODE", () => {
    it("matches EduPercept EP-XXXX-XXXX verification codes", () => {
      expect(CERTIFICATE_CODE.test("EP-AB29-XY7Z")).toBe(true);
      expect(CERTIFICATE_CODE.test("ep-ab29-xy7z")).toBe(false);
      expect(CERTIFICATE_CODE.test("EP-01AB-XY7Z")).toBe(false);
      expect(CERTIFICATE_CODE.test("HH-AB29-XY7Z")).toBe(false);
      expect(CERTIFICATE_CODE.test("EP-AB2-XY7Z")).toBe(false);
    });
  });
});
