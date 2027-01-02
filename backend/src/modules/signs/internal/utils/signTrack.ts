/**
 * Sign pack v2 & track utilities (port of HunarHubApp `packages/shared/src/sign/signLibrary.ts`).
 * Tracks are [frames, 147] floats in normalised space (holistic-147-v1: left hand 21x3,
 * right hand 21x3, 7 pose points x3), encoded as int16 little-endian * TRACK_SCALE in base64.
 */
import { z } from "zod";
import { FRAME_SIZE, SIGN_PACK_FORMAT_V2, TRACK_SCALE } from "../constants/signs.js";

const HANDS_END = 126;
const POSE_START = 126;
const L_SHOULDER = 1;
const R_SHOULDER = 2;

export function normaliseSignWord(word: string): string {
  return word.toLowerCase().normalize("NFKC").replace(/\s+/g, " ").trim();
}

export const signPackManifestV2Schema = z.object({
  type: z.literal("manifest"),
  formatVersion: z.literal(SIGN_PACK_FORMAT_V2),
  name: z.string().min(1).max(120),
  version: z.string().min(1).max(60),
  language: z.string().min(2).max(10),
  featureLayout: z.literal("holistic-147-v1"),
  frames: z.number().int().positive().max(1000),
  encoding: z.literal("int16-le-base64"),
  scale: z.number().positive().max(100_000),
  aspect: z.number().min(0.3).max(4).default(1.333),
  normalization: z.string().max(500).optional(),
  sourceModel: z.object({ name: z.string().max(80), version: z.number().int() }).optional(),
  recogniser: z.object({ top1: z.number().nullable().optional() }).partial().optional(),
  generator: z.object({ check: z.number().nullable().optional(), used: z.boolean().optional(), minCheck: z.number().optional() }).partial().optional(),
  words: z.number().int().min(0).max(50_000),
  createdAt: z.string().max(60),
});
export type SignPackManifestV2 = z.output<typeof signPackManifestV2Schema>;

export const signPackSignV2Schema = z.object({
  type: z.literal("sign"),
  word: z.string().min(1).max(80).transform(normaliseSignWord),
  gloss: z.string().max(120).optional(),
  source: z.enum(["real_clip", "generated"]),
  quality: z.enum(["good", "rough"]),
  signer: z.string().max(80).nullable().optional(),
  frames: z.number().int().min(1).max(1000),
  fps: z.number().positive().max(120),
  data: z.string().min(4).max(2_000_000),
});
export type SignPackSignV2 = z.output<typeof signPackSignV2Schema>;

export function decodeTrack(data: string, frames: number, scale = TRACK_SCALE): number[][] {
  const bytes = Buffer.from(data, "base64");
  if (bytes.length !== frames * FRAME_SIZE * 2) {
    throw new Error(`Track has ${bytes.length} bytes; ${frames} frames need ${frames * FRAME_SIZE * 2}`);
  }
  const out: number[][] = [];
  for (let f = 0; f < frames; f++) {
    const frame = new Array<number>(FRAME_SIZE);
    for (let i = 0; i < FRAME_SIZE; i++) frame[i] = bytes.readInt16LE((f * FRAME_SIZE + i) * 2) / scale;
    out.push(frame);
  }
  return out;
}

export function encodeTrack(frames: number[][], scale = TRACK_SCALE): string {
  const bytes = Buffer.alloc(frames.length * FRAME_SIZE * 2);
  frames.forEach((frame, f) => {
    for (let i = 0; i < FRAME_SIZE; i++) {
      const v = Math.max(-32768, Math.min(32767, Math.round((frame[i] ?? 0) * scale)));
      bytes.writeInt16LE(v, (f * FRAME_SIZE + i) * 2);
    }
  });
  return bytes.toString("base64");
}

const handPresent = (frame: number[], start: number) => {
  for (let i = start; i < start + 63; i++) if (frame[i] !== 0) return true;
  return false;
};
export const anyHand = (frame: number[]) => handPresent(frame, 0) || handPresent(frame, 63);

/** Cuts leading/trailing handless frames and resamples to `count` frames without ghost interpolation. */
export function trimAndResample(frames: number[][], count = 32): number[][] | null {
  const visible = frames.map(anyHand);
  const first = visible.indexOf(true);
  const last = visible.lastIndexOf(true);
  if (first < 0) return null;
  const data = frames.slice(first, last + 1);
  if (data.length === count) return data.map((f) => [...f]);
  if (data.length === 1) return Array.from({ length: count }, () => [...data[0]!]);
  const out: number[][] = [];
  for (let k = 0; k < count; k++) {
    const pos = (k * (data.length - 1)) / (count - 1);
    const low = Math.floor(pos);
    const high = Math.min(low + 1, data.length - 1);
    const w = pos - low;
    const a = data[low]!;
    const b = data[high]!;
    const frame = a.map((v, i) => v * (1 - w) + b[i]! * w);
    for (const [start, end] of [[0, 63], [63, HANDS_END]] as const) {
      const aOk = handPresent(a, start);
      const bOk = handPresent(b, start);
      if (aOk && bOk) continue;
      const from = aOk ? a : b;
      for (let i = start; i < end; i++) frame[i] = from[i]!;
    }
    out.push(frame);
  }
  return out;
}

/** Frame rate that keeps a recording's real length after `trimAndResample` changed its frame count. */
export function resampledFps(frames: number[][], count: number, fps: number): number {
  const visible = frames.map(anyHand);
  const kept = visible.lastIndexOf(true) - visible.indexOf(true) + 1;
  return Math.round(((count * fps) / Math.max(1, kept)) * 100) / 100;
}

/** Validates normalised shoulder space and hand visibility; returns reason or null. */
export function trackProblem(frames: number[][], minHandShare = 0.3): string | null {
  if (!frames.length) return "The recording is empty.";
  if (frames.some((f) => f.length !== FRAME_SIZE || f.some((v) => !Number.isFinite(v)))) return "The recording has broken frames.";
  const handShare = frames.filter(anyHand).length / frames.length;
  if (handShare < minHandShare) return "Your hands were not visible in most of the recording.";
  let shoulders = 0;
  let measured = 0;
  for (const f of frames) {
    const lx = f[POSE_START + L_SHOULDER * 3]!;
    const ly = f[POSE_START + L_SHOULDER * 3 + 1]!;
    const rx = f[POSE_START + R_SHOULDER * 3]!;
    const ry = f[POSE_START + R_SHOULDER * 3 + 1]!;
    if (lx === 0 && ly === 0 && rx === 0 && ry === 0) continue;
    measured += 1;
    const width = Math.hypot(lx - rx, ly - ry);
    if (width > 0.5 && width < 1.5 && Math.abs((lx + rx) / 2) < 0.2 && Math.abs((ly + ry) / 2) < 0.2) shoulders += 1;
  }
  if (measured === 0 || shoulders / measured < 0.6) return "Your shoulders were not visible: sit so your upper body is in the guide box.";
  if (frames.flat().some((v) => Math.abs(v) > 30)) return "The recording has impossible positions.";
  return null;
}
