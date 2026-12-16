/**
 * Local webcam landmark capture and `holistic-147-v1` normalisation matching
 * GestureTrainer/backend/landmarks.py and backend `signTrack.ts`.
 * Raw video never leaves the browser: only the normalised 147-float skeleton leaves.
 */
import { FilesetResolver, HandLandmarker, PoseLandmarker, type NormalizedLandmark } from "@mediapipe/tasks-vision";
import { FRAME_SIZE } from "@/lib/signs";

export const TRACK_SCALE = 1000;
const POSE_INDICES = [0, 11, 12, 13, 14, 15, 16] as const;
const HAND_DIM = 63;
const RIGHT_START = 63;
const POSE_START = 126;
const MIN_SHOULDER_DISTANCE = 1e-4;

export interface ShoulderNorm {
  origin: [number, number, number];
  scale: number;
}

export interface CapturedLandmarks {
  pose: HandLandmarker;
  poseTracker: PoseLandmarker;
}

let cachedPromise: Promise<{ pose: PoseLandmarker; hand: HandLandmarker }> | null = null;

/** Loads MediaPipe WASM and models from `/mediapipe/` (100% local, zero external CDN requests). */
export async function loadLandmarkers(): Promise<{ pose: PoseLandmarker; hand: HandLandmarker }> {
  if (!cachedPromise) {
    cachedPromise = (async () => {
      const vision = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
      const [pose, hand] = await Promise.all([
        PoseLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: "/mediapipe/models/pose_landmarker_lite.task", delegate: "CPU" },
          runningMode: "VIDEO",
          numPoses: 1,
          minPoseDetectionConfidence: 0.5,
          minTrackingConfidence: 0.5,
        }),
        HandLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: "/mediapipe/models/hand_landmarker.task", delegate: "CPU" },
          runningMode: "VIDEO",
          numHands: 2,
          minHandDetectionConfidence: 0.5,
          minTrackingConfidence: 0.5,
        }),
      ]);
      return { pose, hand };
    })().catch((err) => {
      cachedPromise = null;
      throw err;
    });
  }
  return cachedPromise;
}

export interface FrameExtraction {
  frame: Float32Array | null;
  norm: ShoulderNorm | null;
  hasShoulders: boolean;
  hasHands: boolean;
}

function writeGroup(
  out: Float32Array,
  offset: number,
  points: NormalizedLandmark[],
  origin: [number, number, number],
  scale: number
) {
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    out[offset + i * 3] = (p.x - origin[0]) / scale;
    out[offset + i * 3 + 1] = (p.y - origin[1]) / scale;
    out[offset + i * 3 + 2] = (p.z - origin[2]) / scale;
  }
}

/**
 * Extracts one normalised `holistic-147-v1` frame from the current webcam video frame.
 * Matches Pose wrists (15 = left, 16 = right) to assign hands accurately regardless of mirror flips.
 */
export function extractNormalizedFrame(
  poseDetector: PoseLandmarker,
  handDetector: HandLandmarker,
  video: HTMLVideoElement,
  timestampMs: number,
  prevNorm: ShoulderNorm | null
): FrameExtraction {
  const poseRes = poseDetector.detectForVideo(video, timestampMs);
  const handRes = handDetector.detectForVideo(video, timestampMs);

  const poseRaw = poseRes.landmarks?.[0];
  let norm = prevNorm;
  let hasShoulders = false;

  if (poseRaw && poseRaw.length >= 17) {
    const ls = poseRaw[11]!;
    const rs = poseRaw[12]!;
    const distance = Math.hypot(ls.x - rs.x, ls.y - rs.y, ls.z - rs.z);
    if (distance > MIN_SHOULDER_DISTANCE) {
      hasShoulders = true;
      norm = {
        origin: [(ls.x + rs.x) / 2, (ls.y + rs.y) / 2, (ls.z + rs.z) / 2],
        scale: distance,
      };
    }
  }

  if (!norm) {
    return { frame: null, norm: null, hasShoulders: false, hasHands: false };
  }

  let leftHand: NormalizedLandmark[] | null = null;
  let rightHand: NormalizedLandmark[] | null = null;

  const detectedHands = handRes.landmarks ?? [];
  if (detectedHands.length > 0 && poseRaw && poseRaw.length >= 17) {
    const lw = poseRaw[15]!;
    const rw = poseRaw[16]!;
    const candidates = detectedHands.slice(0, 2).map((lm) => {
      const w = lm[0]!;
      return {
        lm,
        dLeft: Math.hypot(w.x - lw.x, w.y - lw.y),
        dRight: Math.hypot(w.x - rw.x, w.y - rw.y),
      };
    });
    if (candidates.length === 1) {
      const c = candidates[0]!;
      if (c.dLeft <= c.dRight) leftHand = c.lm;
      else rightHand = c.lm;
    } else if (candidates.length >= 2) {
      const [a, b] = [candidates[0]!, candidates[1]!];
      if (a.dLeft + b.dRight <= a.dRight + b.dLeft) {
        leftHand = a.lm;
        rightHand = b.lm;
      } else {
        rightHand = a.lm;
        leftHand = b.lm;
      }
    }
  } else {
    detectedHands.forEach((lm, idx) => {
      const label = handRes.handednesses?.[idx]?.[0]?.categoryName;
      // Tasks-vision HandLandmarker reports "Right" for the person's left hand on un-mirrored camera frames.
      if (label === "Right" && !leftHand) leftHand = lm;
      else if (label === "Left" && !rightHand) rightHand = lm;
    });
  }

  const frame = new Float32Array(FRAME_SIZE);
  if (leftHand) writeGroup(frame, 0, leftHand.slice(0, 21), norm.origin, norm.scale);
  if (rightHand) writeGroup(frame, RIGHT_START, rightHand.slice(0, 21), norm.origin, norm.scale);
  if (poseRaw) {
    const chosen = POSE_INDICES.map((i) => poseRaw[i]!);
    writeGroup(frame, POSE_START, chosen, norm.origin, norm.scale);
  }

  return {
    frame,
    norm,
    hasShoulders,
    hasHands: Boolean(leftHand || rightHand),
  };
}

const handPresent = (frame: Float32Array, start: number) => {
  for (let i = start; i < start + HAND_DIM; i++) if (frame[i] !== 0) return true;
  return false;
};

export const anyHand = (frame: Float32Array) => handPresent(frame, 0) || handPresent(frame, RIGHT_START);

/** Cuts leading/trailing handless frames and resamples to `count` frames for crisp avatar preview. */
export function trimAndResample(frames: Float32Array[], count = 32): Float32Array[] | null {
  const first = frames.findIndex(anyHand);
  let last = -1;
  for (let i = frames.length - 1; i >= 0; i--) {
    if (anyHand(frames[i]!)) {
      last = i;
      break;
    }
  }
  if (first < 0 || last < first) return null;
  const data = frames.slice(first, last + 1);
  if (data.length === count) return data.map((f) => new Float32Array(f));
  if (data.length === 1) return Array.from({ length: count }, () => new Float32Array(data[0]!));

  const out: Float32Array[] = [];
  for (let k = 0; k < count; k++) {
    const pos = (k * (data.length - 1)) / (count - 1);
    const low = Math.floor(pos);
    const high = Math.min(low + 1, data.length - 1);
    const w = pos - low;
    const a = data[low]!;
    const b = data[high]!;
    const frame = new Float32Array(FRAME_SIZE);
    for (let i = 0; i < FRAME_SIZE; i++) frame[i] = a[i]! * (1 - w) + b[i]! * w;
    for (const [start, end] of [
      [0, RIGHT_START],
      [RIGHT_START, POSE_START],
    ] as const) {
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

/** Local validation mirroring backend `trackProblem` so teachers see clear feedback immediately. */
export function trackProblem(frames: Float32Array[], minHandShare = 0.3): string | null {
  if (frames.length < 10) return "The recording is too short. Hold the sign briefly for at least half a second.";
  const handShare = frames.filter(anyHand).length / frames.length;
  if (handShare < minHandShare) return "Your hands were not visible in most of the recording.";
  let shoulders = 0;
  let measured = 0;
  for (const f of frames) {
    const lx = f[POSE_START + 3]!;
    const ly = f[POSE_START + 4]!;
    const rx = f[POSE_START + 6]!;
    const ry = f[POSE_START + 7]!;
    if (lx === 0 && ly === 0 && rx === 0 && ry === 0) continue;
    measured += 1;
    const width = Math.hypot(lx - rx, ly - ry);
    if (width > 0.5 && width < 1.5 && Math.abs((lx + rx) / 2) < 0.2 && Math.abs((ly + ry) / 2) < 0.2) shoulders += 1;
  }
  if (measured === 0 || shoulders / measured < 0.6) return "Your shoulders were not clear enough: sit so your upper body fits in the frame.";
  return null;
}

/** Encodes `[frames, 147]` normalised floats into int16 little-endian base64 (`TRACK_SCALE`). */
export function encodeTrack(frames: Float32Array[], scale = TRACK_SCALE): string {
  const bytes = new Uint8Array(frames.length * FRAME_SIZE * 2);
  const view = new DataView(bytes.buffer);
  frames.forEach((frame, f) => {
    for (let i = 0; i < FRAME_SIZE; i++) {
      const v = Math.max(-32768, Math.min(32767, Math.round((frame[i] ?? 0) * scale)));
      view.setInt16((f * FRAME_SIZE + i) * 2, v, true);
    }
  });
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
