/**
 * Web Speech synthesis (read aloud / assistant replies) & microphone VAD capture (assistant voice).
 */
import { errorMessage } from "@/lib/api";
import { portalService } from "@/services/portalService";

let speakToken = 0;

export function stopSpeaking(): void {
  speakToken += 1;
  if (typeof window !== "undefined") window.speechSynthesis?.cancel();
}

export function speak(text: string, rate = 1): Promise<void> {
  stopSpeaking();
  const token = speakToken;
  return new Promise((resolve) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window) || token !== speakToken) return resolve();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = Math.min(2, Math.max(0.5, rate));
    utterance.lang = "en";
    utterance.onend = () => resolve();
    utterance.onerror = () => resolve();
    window.speechSynthesis.speak(utterance);
  });
}

export class MicrophoneError extends Error {}

export interface ListenOptions {
  waitMs?: number;
  silenceMs?: number;
  maxMs?: number;
  onSpeechStart?: () => void;
  signal?: AbortSignal;
}

export type Heard = { ok: true; text: string; mock?: boolean } | { ok: false; message: string };

/** Records one spoken utterance with silence detection and sends it to `/api/assistant/transcribe`. */
export async function listen(options: ListenOptions = {}): Promise<Heard> {
  const { waitMs = 7000, silenceMs = 1200, maxMs = 15000 } = options;
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch {
    throw new MicrophoneError("The microphone could not be opened. Check that one is connected and allowed in Windows.");
  }

  const context = new AudioContext();
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  context.createMediaStreamSource(stream).connect(analyser);
  const samples = new Uint8Array(analyser.fftSize);

  const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "audio/webm";
  const recorder = new MediaRecorder(stream, MediaRecorder.isTypeSupported(mimeType) ? { mimeType } : undefined);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data);
  };

  const heardSpeech = await new Promise<boolean>((resolve) => {
    const started = Date.now();
    let speechAt = 0;
    let lastLoud = 0;
    recorder.start(250);
    const timer = window.setInterval(() => {
      analyser.getByteTimeDomainData(samples);
      let sum = 0;
      for (const v of samples) sum += ((v - 128) / 128) ** 2;
      const loud = Math.sqrt(sum / samples.length) > 0.04;
      const now = Date.now();
      if (loud) {
        lastLoud = now;
        if (!speechAt) {
          speechAt = now;
          options.onSpeechStart?.();
        }
      }
      const done =
        options.signal?.aborted ||
        (!speechAt && now - started > waitMs) ||
        (speechAt > 0 && now - lastLoud > silenceMs) ||
        now - started > maxMs;
      if (done) {
        window.clearInterval(timer);
        resolve(speechAt > 0 && !options.signal?.aborted);
      }
    }, 100);
  });

  await new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
    recorder.stop();
  });
  stream.getTracks().forEach((track) => track.stop());
  void context.close();
  if (!heardSpeech) return { ok: true, text: "" };

  try {
    const actualMime = recorder.mimeType || "audio/webm";
    const bytes = new Uint8Array(await new Blob(chunks, { type: actualMime }).arrayBuffer());
    const result = await portalService.transcribeAudio(bytes, actualMime.split(";")[0] || "audio/webm");
    return { ok: true, text: result.text.trim(), mock: result.mock };
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
}
