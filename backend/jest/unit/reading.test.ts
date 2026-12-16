import { chunkSentences, cleanExtractedText, splitSentences } from "../../src/modules/courses/internal/utils/reading.js";

describe("reading utils", () => {
  it("cleans PDF extraction line breaks, hyphenations and extra blank lines", () => {
    const raw = "Intro-\r\nduction\r\n\r\n\r\n   Hello   world.\t  Next line.  ";
    expect(cleanExtractedText(raw)).toBe("Introduction\n\nHello world. Next line.");
  });

  it("splits sentences and cuts run-on lines without punctuation at word boundaries", () => {
    const long = Array.from({ length: 45 }, () => "computer").join(" ");
    const sentences = splitSentences(`First sentence. Second one? ${long}`);
    expect(sentences[0]?.text).toBe("First sentence.");
    expect(sentences[1]?.text).toBe("Second one?");
    expect(sentences.length).toBeGreaterThan(3);
    expect(sentences.slice(2).every((s) => s.text.length <= 300)).toBe(true);
  });

  it("groups sentences into chunks up to maxChars without splitting mid-sentence", () => {
    const sentences = splitSentences("One. Two. Three. Four.");
    const chunks = chunkSentences(sentences, 12);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[0]?.firstSentence).toBe(0);
    expect(chunks.at(-1)?.lastSentence).toBe(sentences.length - 1);
  });
});
