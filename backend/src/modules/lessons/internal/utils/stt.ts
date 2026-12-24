/**
 * Speech-to-text providers for lesson captions (port of HunarHubApp `providers/stt/groq.ts` + `mock.ts`).
 * Only audio (mono 16 kHz mp3) is sent to Groq Whisper, never video.
 * When GROQ_API_KEY is unset (dev / tests), MockSttProvider produces sample word-timed segments.
 */
import { config } from "../../../../shared/index.js";
import type { CaptionSegment } from "./captions.js";

export interface SttResult {
  language: string;
  durationSec: number;
  segments: CaptionSegment[];
}

export interface SttProvider {
  readonly name: string;
  transcribe(audio: Buffer, options: { filename: string; language?: string; model?: string }): Promise<SttResult>;
}

export class SttRateLimitError extends Error {
  constructor(public readonly retryAfterSec: number) {
    super(`Speech service is busy; retry in ${retryAfterSec} s`);
  }
}

interface GroqVerbose {
  language?: string;
  duration?: number;
  text?: string;
  segments?: { start: number; end: number; text: string }[];
  words?: { word: string; start: number; end: number }[];
}

const GROQ_ENDPOINT = "https://api.groq.com/openai/v1/audio/transcriptions";

const mimeFor = (filename: string): string => {
  if (filename.endsWith(".mp3")) return "audio/mpeg";
  if (filename.endsWith(".webm")) return "audio/webm";
  if (filename.endsWith(".ogg")) return "audio/ogg";
  if (filename.endsWith(".wav")) return "audio/wav";
  return "application/octet-stream";
};

export const toGroqResult = (data: GroqVerbose): SttResult => {
  const words = (data.words ?? []).map((w) => ({ w: w.word.trim(), start: w.start, end: w.end }));
  const segments: CaptionSegment[] = (data.segments ?? []).map((s) => {
    const segWords = words.filter((w) => w.start >= s.start - 0.05 && w.start <= s.end + 0.05);
    return {
      start: segWords[0]?.start ?? s.start,
      end: segWords.at(-1)?.end ?? s.end,
      text: s.text.trim(),
      words: segWords,
    };
  });
  if (segments.length === 0 && data.text?.trim()) {
    segments.push({ start: 0, end: data.duration ?? 0, text: data.text.trim(), words });
  }
  return { language: data.language ?? "en", durationSec: data.duration ?? segments.at(-1)?.end ?? 0, segments };
};

export class GroqSttProvider implements SttProvider {
  readonly name = "groq-whisper";

  constructor(
    private readonly apiKey: string,
    private readonly defaultModel: string
  ) {}

  async transcribe(audio: Buffer, options: { filename: string; language?: string; model?: string }): Promise<SttResult> {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(audio)], { type: mimeFor(options.filename) }), options.filename);
    form.append("model", options.model ?? this.defaultModel);
    form.append("response_format", "verbose_json");
    form.append("timestamp_granularities[]", "word");
    form.append("timestamp_granularities[]", "segment");
    if (options.language) form.append("language", options.language);

    const response = await fetch(GROQ_ENDPOINT, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.apiKey}` },
      body: form,
      signal: AbortSignal.timeout(180_000),
    });
    if (response.status === 429) {
      throw new SttRateLimitError(Number(response.headers.get("retry-after")) || 60);
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`Groq transcription failed (${response.status}): ${detail.slice(0, 300)}`);
    }
    return toGroqResult((await response.json()) as GroqVerbose);
  }
}

const SAMPLE_SENTENCES = [
  "Hello student, welcome to the computer class.",
  "Today we learn how to save a file.",
  "If you need help, ask the teacher. Thank you.",
];

const round = (n: number): number => Math.round(n * 100) / 100;

export function buildSampleTranscript(sentences: readonly string[] = SAMPLE_SENTENCES): SttResult {
  const segments: CaptionSegment[] = [];
  let clock = 0.5;
  for (const text of sentences) {
    const start = clock;
    const words = text.split(/\s+/).map((w) => {
      const word = { w, start: round(clock), end: round(clock + 0.4) };
      clock += 0.45;
      return word;
    });
    segments.push({ start: round(start), end: round(clock), text, words });
    clock += 0.8;
  }
  return { language: "en", durationSec: round(clock), segments };
}

export class MockSttProvider implements SttProvider {
  readonly name = "mock-stt";
  async transcribe(): Promise<SttResult> {
    return buildSampleTranscript();
  }
}

let testOverride: SttProvider | null = null;

export const setSttForTests = (provider: SttProvider | null): void => {
  testOverride = provider;
};

export const getStt = (): SttProvider => {
  if (testOverride) return testOverride;
  if (config.ai.groqApiKey) return new GroqSttProvider(config.ai.groqApiKey, config.ai.groqSttModel);
  return new MockSttProvider();
};
