/**
 * Document text cleaning and sentence splitting (port of HunarHubApp `packages/shared/src/reading.ts`).
 */

export interface Sentence {
  text: string;
  start: number;
  end: number;
}

export interface ReadingChunk {
  index: number;
  text: string;
  firstSentence: number;
  lastSentence: number;
}

export const MAX_CHUNK_CHARS = 2000;

export function cleanExtractedText(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/-\n(?=[a-z])/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function splitSentences(text: string): Sentence[] {
  const sentences: Sentence[] = [];
  const pattern = /[^.!?\n]+(?:[.!?]+["')\]]*|\n|$)/g;
  for (const match of text.matchAll(pattern)) {
    const raw = match[0];
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const start = match.index! + raw.indexOf(trimmed);
    if (trimmed.length <= 300) {
      sentences.push({ text: trimmed, start, end: start + trimmed.length });
      continue;
    }
    let offset = 0;
    while (offset < trimmed.length) {
      let cut = Math.min(trimmed.length, offset + 300);
      if (cut < trimmed.length) {
        const space = trimmed.lastIndexOf(" ", cut);
        if (space > offset) cut = space;
      }
      const piece = trimmed.slice(offset, cut).trim();
      if (piece) sentences.push({ text: piece, start: start + offset, end: start + cut });
      offset = cut + 1;
    }
  }
  return sentences;
}

export function chunkSentences(sentences: Sentence[], maxChars = MAX_CHUNK_CHARS): ReadingChunk[] {
  const chunks: ReadingChunk[] = [];
  let first = 0;
  let length = 0;
  sentences.forEach((sentence, i) => {
    if (length > 0 && length + sentence.text.length + 1 > maxChars) {
      chunks.push({ index: chunks.length, text: sentences.slice(first, i).map((s) => s.text).join(" "), firstSentence: first, lastSentence: i - 1 });
      first = i;
      length = 0;
    }
    length += sentence.text.length + 1;
  });
  if (sentences.length) {
    chunks.push({ index: chunks.length, text: sentences.slice(first).map((s) => s.text).join(" "), firstSentence: first, lastSentence: sentences.length - 1 });
  }
  return chunks;
}
