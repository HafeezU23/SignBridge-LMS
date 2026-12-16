/**
 * OCR for scanned PDFs via Gemini (port of HunarHubApp `pipeline/ocr.ts`).
 * When GEMINI_API_KEY is unset, scanned PDFs stay `needs_ocr`.
 */
import { config, logger } from "../../../../shared/index.js";

/** Gemini inline requests allow up to 20 MB; base64 adds ~33% overhead. */
export const MAX_OCR_BYTES = 14 * 1024 * 1024;

const PROMPT = [
  "This PDF is a scanned course document for students. Write out ALL of its text exactly as printed, in reading order, page by page.",
  "Keep the original language (English, Urdu in Urdu script, Roman Urdu). Keep headings and list items on their own lines.",
  "Describe a picture or diagram only in one short line in square brackets, e.g. [Diagram: parts of a computer].",
  "Do not add, explain, summarise or translate anything. Output only the text. Separate pages with a blank line.",
].join(" ");

export class OcrError extends Error {}

export type OcrFn = (bytes: Buffer) => Promise<string | null>;

let testOverride: OcrFn | null = null;

export const setOcrForTests = (fn: OcrFn | null): void => {
  testOverride = fn;
};

export const isOcrConfigured = (): boolean => Boolean(testOverride || config.ai.geminiApiKey);

export async function ocrPdf(bytes: Buffer): Promise<string | null> {
  if (testOverride) return testOverride(bytes);
  if (!config.ai.geminiApiKey) return null;
  const models = [...new Set([config.ai.geminiModel, config.ai.geminiFallbackModel])];
  let last = "";
  for (const model of models) {
    try {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "x-goog-api-key": config.ai.geminiApiKey, "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ inlineData: { mimeType: "application/pdf", data: bytes.toString("base64") } }, { text: PROMPT }] }],
          generationConfig: { temperature: 0, maxOutputTokens: 65_536 },
        }),
        signal: AbortSignal.timeout(180_000),
      });
      if (!response.ok) {
        last = `HTTP ${response.status}`;
        continue;
      }
      const json = (await response.json()) as {
        candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
      };
      const candidate = json.candidates?.[0];
      const text = (candidate?.content?.parts ?? [])
        .filter((p) => p.text && !p.thought)
        .map((p) => p.text)
        .join("")
        .trim();
      if (candidate?.finishReason === "MAX_TOKENS") {
        logger.warn({ model }, "OCR stopped at the length limit; the end of the document may be missing");
      }
      return text;
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
  }
  throw new OcrError(`Reading the scanned pages failed (${last}). It will be tried again.`);
}
