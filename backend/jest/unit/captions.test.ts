import { buildVtt, clockTime, mergeChunks, spreadWords, toCues, vttTime } from "../../src/modules/lessons/internal/utils/captions.js";

describe("captions utils", () => {
  it("merges overlapping audio chunks without duplicating words inside the overlap", () => {
    const merged = mergeChunks([
      {
        offset: 0,
        segments: [
          { start: 0, end: 5, text: "Hello world.", words: spreadWords("Hello world.", 0, 5) },
          { start: 5.1, end: 10, text: "Welcome to class.", words: spreadWords("Welcome to class.", 5.1, 10) },
        ],
      },
      {
        offset: 9,
        segments: [
          { start: 0, end: 0.9, text: "class.", words: spreadWords("class.", 0, 0.9) }, // inside overlap (< 10 - 0.05)
          { start: 1.2, end: 4.5, text: "Let us begin.", words: spreadWords("Let us begin.", 1.2, 4.5) },
        ],
      },
    ]);
    expect(merged.map((s) => s.text)).toEqual(["Hello world.", "Welcome to class.", "Let us begin."]);
    expect(merged[2]).toMatchObject({ start: 10.2, end: 13.5 });
  });

  it("wraps long segments into readable 2-line WebVTT cues", () => {
    const longText = "This is a much longer sentence that needs to wrap across multiple cues so students can read comfortably without clutter.";
    const vtt = buildVtt([{ start: 0, end: 12, text: longText, words: spreadWords(longText, 0, 12) }]);
    expect(vtt.startsWith("WEBVTT\n\n")).toBe(true);
    const cues = toCues([{ start: 0, end: 12, text: longText, words: spreadWords(longText, 0, 12) }]);
    expect(cues.length).toBeGreaterThan(1);
    for (const cue of cues) {
      expect(cue.lines.length).toBeLessThanOrEqual(2);
      expect(cue.lines.every((l) => l.length <= 42)).toBe(true);
    }
  });

  it("formats VTT and display timestamps accurately", () => {
    expect(vttTime(3661.25)).toBe("01:01:01.250");
    expect(clockTime(75.9)).toBe("1:15");
    expect(clockTime(3665)).toBe("1:01:05");
  });
});
