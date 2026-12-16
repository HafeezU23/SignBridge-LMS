import { answerByRules, appCommand, applyChoice, chunkText, plainText, type StudentContext } from "../../src/modules/assistant/index.js";

const ctx: StudentContext = {
  courses: [
    {
      id: "c1",
      title: "Introduction to Computer",
      lectures: [
        { id: "l1", title: "Using the Mouse", number: 1, total: 3, completed: true, positionSec: 0, durationSec: 120, lastSeen: 1000, available: true },
        { id: "l2", title: "Saving a File", number: 2, total: 3, completed: false, positionSec: 45, durationSec: 180, lastSeen: 5000, available: true },
        { id: "l3", title: "Internet Basics", number: 3, total: 3, completed: false, positionSec: 0, durationSec: 200, lastSeen: 0, available: false },
      ],
    },
  ],
  documents: [{ id: "d1", title: "Course Syllabus", courseTitle: "Introduction to Computer" }],
};

describe("phase 8 assistant helpers", () => {
  it("handles greetings, help, navigation, media, and sign out via appCommand", () => {
    expect(appCommand("assalam", {})?.say).toContain("Hello");
    expect(appCommand("what can i say", {})?.say).toContain("You can say");
    expect(appCommand("sign me out", {})?.action).toEqual({ type: "sign_out" });
    expect(appCommand("open help center", {})?.action).toEqual({ type: "go", page: "help" });
    expect(appCommand("go to calendar", {})?.action).toEqual({ type: "go", page: "calendar" });

    // No lesson open -> media command refuses cleanly
    expect(appCommand("pause", {})?.action).toBeUndefined();
    // Lesson with unavailable video -> refuses media command
    expect(appCommand("play", { lecture: ctx.courses[0]!.lectures[2] })?.say).toContain("not uploaded yet");
    // Open playable lesson -> returns media command
    expect(appCommand("captions off", { lecture: ctx.courses[0]!.lectures[1] })?.action).toEqual({ type: "media", command: "captions_off" });
  });

  it("matches courses, lesson numbers, next/previous, documents, and Roman Urdu resume rules", () => {
    const prog = answerByRules("how much is left in computer?", ctx, { page: "dashboard" });
    expect(prog?.say).toContain("1 of 3 lessons");
    expect(prog?.action).toBeUndefined();

    const byNum = answerByRules("lesson 2", ctx, { page: "my-courses", courseId: "c1" });
    expect(byNum?.action).toEqual({ type: "play_lecture", courseId: "c1", lectureId: "l2" });

    const next = answerByRules("next lesson", ctx, { page: "my-courses", courseId: "c1", lectureId: "l1" });
    expect(next?.action).toEqual({ type: "play_lecture", courseId: "c1", lectureId: "l2" });

    const doc = answerByRules("open syllabus", ctx, { page: "my-courses", courseId: "c1" });
    expect(doc?.action).toEqual({ type: "open_document", documentId: "d1" });

    const urduResume = answerByRules("kal wahin se", ctx, { page: "dashboard" });
    expect(urduResume?.action).toEqual({ type: "play_lecture", courseId: "c1", lectureId: "l2" });

    const listCourses = answerByRules("my courses", ctx, { page: "dashboard" });
    expect(listCourses?.action).toEqual({ type: "go", page: "my-courses" });
  });

  it("validates AI actions strictly against student context ids", () => {
    expect(applyChoice({ action: "open_course", courseId: "fake" }, ctx)).toBeNull();
    expect(applyChoice({ action: "play_lecture", lectureId: "fake" }, ctx)).toBeNull();
    expect(applyChoice({ action: "open_document", documentId: "fake" }, ctx)).toBeNull();
    expect(applyChoice({ action: "navigate", page: "explore" }, ctx)).toBeNull();

    expect(applyChoice({ action: "open_course", courseId: "c1" }, ctx)?.action).toEqual({ type: "open_course", courseId: "c1" });
    expect(applyChoice({ action: "navigate", page: "settings" }, ctx)?.action).toEqual({ type: "go", page: "settings" });
  });

  it("strips markdown with plainText and splits long prose with overlap via chunkText", () => {
    const clean = plainText("## Heading\nSee **bold** `code` and [link](https://example.com).\n```js\n1+1\n```");
    expect(clean).toBe("Heading\nSee bold code and link.");

    const prose = Array.from({ length: 18 }, (_, i) => `Sentence number ${i + 1} explains inclusive accessibility tools carefully.`).join(" ");
    const chunks = chunkText(prose, 400, 80);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks.every((c) => c.length > 0)).toBe(true);
  });
});
