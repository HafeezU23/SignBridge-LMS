/**
 * Sign movements for the signer beside the lesson video (port of HunarHubApp `lib/signs.ts`).
 * Decodes [frames x 147] int16 little-endian tracks (`holistic-147-v1`) into Float32Array frames.
 */
import { useEffect, useState } from "react";
import { learningService } from "@/services/learningService";
import type { LessonSignItem } from "@/types/student";

export const FRAME_SIZE = 147;
export const GROUPS = { leftHand: 0, rightHand: 63, pose: 126 } as const;
export type Group = keyof typeof GROUPS;

export interface Bone {
  group: Group;
  from: number;
  to: number;
}

function handBones(group: Group): Bone[] {
  const chains = [
    [0, 1, 2, 3, 4],
    [0, 5, 6, 7, 8],
    [9, 10, 11, 12],
    [13, 14, 15, 16],
    [0, 17, 18, 19, 20],
    [5, 9, 13, 17],
  ];
  return chains.flatMap((chain) => chain.slice(1).map((to, i) => ({ group, from: chain[i]!, to })));
}

/** Pose points: 0 nose, 1 L shoulder, 2 R shoulder, 3 L elbow, 4 R elbow, 5 L wrist, 6 R wrist. */
export const BONES: Bone[] = [
  ...handBones("leftHand"),
  ...handBones("rightHand"),
  { group: "pose", from: 1, to: 2 },
  { group: "pose", from: 1, to: 3 },
  { group: "pose", from: 3, to: 5 },
  { group: "pose", from: 2, to: 4 },
  { group: "pose", from: 4, to: 6 },
];

export function decodeTrack(data: string, frames: number, scale: number): Float32Array[] {
  const binary = atob(data);
  if (binary.length !== frames * FRAME_SIZE * 2) throw new Error("Broken sign track");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const view = new DataView(bytes.buffer);
  const out: Float32Array[] = [];
  for (let f = 0; f < frames; f++) {
    const frame = new Float32Array(FRAME_SIZE);
    for (let i = 0; i < FRAME_SIZE; i++) frame[i] = view.getInt16((f * FRAME_SIZE + i) * 2, true) / scale;
    out.push(frame);
  }
  return out;
}

export function point(frame: Float32Array, group: Group, index: number): [number, number] | null {
  const at = GROUPS[group] + index * 3;
  const x = frame[at]!;
  const y = frame[at + 1]!;
  if (x === 0 && y === 0 && frame[at + 2] === 0) return null;
  return [x, y];
}

export interface DecodedSigns {
  items: LessonSignItem[];
  tracks: Map<string, { frames: Float32Array[]; aspect: number }>;
  library: string;
}

export function useLessonSigns(lessonId: string | null | undefined): DecodedSigns | null {
  const [signs, setSigns] = useState<DecodedSigns | null>(null);
  useEffect(() => {
    setSigns(null);
    if (!lessonId) return;
    let alive = true;
    void learningService
      .signs(lessonId)
      .then((res) => {
        if (!alive) return;
        const tracks = new Map<string, { frames: Float32Array[]; aspect: number }>();
        for (const [id, track] of Object.entries(res.tracks)) {
          try {
            tracks.set(id, { frames: decodeTrack(track.data, track.frames, res.scale), aspect: track.aspect || 1.333 });
          } catch {
            // Skip broken track so the word shows as text
          }
        }
        setSigns({ items: res.items, tracks, library: res.library });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [lessonId]);
  return signs;
}
