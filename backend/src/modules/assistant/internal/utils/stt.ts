/**
 * Speech-to-text for the desktop microphone button (short WebM/OGG/WAV/MP4 clip -> Groq Whisper).
 * Returns `{ text: "", mock: true }` when GROQ_API_KEY is unset.
 */
import { config } from "../../../../shared/index.js";

export interface AssistantSttResult {
  text: string;
  mock?: boolean;
}

export type AssistantSttFn = (audio: Buffer, mime: string) => Promise<AssistantSttResult>;

let testOverride: AssistantSttFn | null = null;
export const setAssistantSttForTests = (fn: AssistantSttFn | null): void => {
  testOverride = fn;
};

const extForMime = (mime: string): string => {
  if (mime.includes("ogg")) return "ogg";
  if (mime.includes("wav")) return "wav";
  if (mime.includes("mp4")) return "m4a";
  return "webm";
};

export async function transcribeSpeech(audio: Buffer, mime = "audio/webm"): Promise<AssistantSttResult> {
  if (testOverride) return testOverride(audio, mime);
  if (!config.ai.groqApiKey) return { text: "", mock: true };

  const cleanMime = mime.split(";")[0]?.trim() || "audio/webm";
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(audio)], { type: cleanMime }), `speech.${extForMime(cleanMime)}`);
  form.append("model", config.ai.groqSttModel);
  form.append("response_format", "verbose_json");
  form.append("language", "en");

  const response = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${config.ai.groqApiKey}` },
    body: form,
    signal: AbortSignal.timeout(45_000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Groq speech transcription failed (${response.status}): ${detail.slice(0, 200)}`);
  }
  const json = (await response.json()) as { text?: string; segments?: { text?: string }[] };
  const text = (json.segments?.map((s) => s.text?.trim()).filter(Boolean).join(" ") || json.text || "").trim();
  return { text };
}
