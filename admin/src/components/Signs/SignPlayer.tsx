"use client";

import { Pause, Play } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { SignTrackView } from "@/types";

const FRAME_SIZE = 147;
const GROUPS = { leftHand: 0, rightHand: 63, pose: 126 } as const;
type Group = keyof typeof GROUPS;

const BONES: { group: Group; from: number; to: number }[] = [
  ...[
    [0, 1, 2, 3, 4],
    [0, 5, 6, 7, 8],
    [9, 10, 11, 12],
    [13, 14, 15, 16],
    [0, 17, 18, 19, 20],
    [5, 9, 13, 17],
  ].flatMap((chain) => [
    ...chain.slice(1).map((to, i) => ({ group: "leftHand" as const, from: chain[i]!, to })),
    ...chain.slice(1).map((to, i) => ({ group: "rightHand" as const, from: chain[i]!, to })),
  ]),
  { group: "pose", from: 1, to: 2 },
  { group: "pose", from: 1, to: 3 },
  { group: "pose", from: 3, to: 5 },
  { group: "pose", from: 2, to: 4 },
  { group: "pose", from: 4, to: 6 },
];

const HAND: Record<string, string> = { leftHand: "#4f9cf9", rightHand: "#ff8a3d" };
const BODY = "#c7d2e3";

function decodeTrack(data: string, frames: number, scale: number): Float32Array[] {
  const binary = atob(data);
  if (binary.length !== frames * FRAME_SIZE * 2) return [];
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

function point(frame: Float32Array, group: Group, index: number): [number, number] | null {
  const at = GROUPS[group] + index * 3;
  const x = frame[at]!;
  const y = frame[at + 1]!;
  if (x === 0 && y === 0 && frame[at + 2] === 0) return null;
  return [x, y];
}

export function SignPlayer({ track, label }: { track: SignTrackView | null; label: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(true);
  const [index, setIndex] = useState(0);

  const decoded = useMemo(() => (track ? decodeTrack(track.data, track.frames, track.scale || 1000) : []), [track]);

  useEffect(() => {
    setIndex(0);
    setPlaying(true);
  }, [track]);

  useEffect(() => {
    if (!playing || decoded.length <= 1) return;
    const ms = Math.max(30, Math.round(1000 / Math.min(30, Math.max(8, track?.fps || 20))));
    const timer = window.setInterval(() => setIndex((i) => (i + 1) % decoded.length), ms);
    return () => window.clearInterval(timer);
  }, [playing, decoded.length, track?.fps]);

  useEffect(() => {
    const el = canvasRef.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const ratio = window.devicePixelRatio || 1;
    const width = el.clientWidth;
    const height = el.clientHeight;
    if (!width || !height) return;
    if (el.width !== Math.round(width * ratio) || el.height !== Math.round(height * ratio)) {
      el.width = Math.round(width * ratio);
      el.height = Math.round(height * ratio);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const frame = decoded[index];
    if (!frame) return;
    const aspect = track?.aspect || 1.333;
    const unit = Math.min(width / 3, height / 3.1);
    const cx = width / 2;
    const cy = height * 0.4;
    const at = (group: Group, i: number) => {
      const p = point(frame, group, i);
      return p ? ([cx + p[0] * aspect * unit, cy + p[1] * unit] as const) : null;
    };

    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const bone of BONES) {
      const a = at(bone.group, bone.from);
      const b = at(bone.group, bone.to);
      if (!a || !b) continue;
      ctx.strokeStyle = HAND[bone.group] ?? BODY;
      ctx.lineWidth = bone.group === "pose" ? Math.max(4, unit * 0.09) : Math.max(2, unit * 0.035);
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.stroke();
    }
    for (const group of ["leftHand", "rightHand"] as const) {
      ctx.fillStyle = HAND[group]!;
      for (let i = 0; i < 21; i++) {
        const p = at(group, i);
        if (!p) continue;
        ctx.beginPath();
        ctx.arc(p[0], p[1], Math.max(1.5, unit * 0.025), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const nose = at("pose", 0);
    const left = at("pose", 1);
    const right = at("pose", 2);
    if (nose && left && right) {
      const r = Math.hypot(left[0] - right[0], left[1] - right[1]) * 0.32;
      ctx.strokeStyle = BODY;
      ctx.lineWidth = Math.max(3, unit * 0.06);
      ctx.beginPath();
      ctx.arc(nose[0], nose[1], r, 0, Math.PI * 2);
      ctx.stroke();
    }
  }, [decoded, index, track?.aspect]);

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-[#0f172a] text-white">
      <div className="flex items-center justify-between border-b border-white/10 px-3 py-2 text-xs text-slate-300">
        <span className="font-medium">{label}</span>
        {track && (
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-slate-200 hover:bg-white/10"
          >
            {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {playing ? "Pause" : "Play"}
          </button>
        )}
      </div>
      <div className="relative aspect-[4/3]">
        {track ? (
          <canvas ref={canvasRef} className="h-full w-full" aria-label={label} />
        ) : (
          <div className="flex h-full items-center justify-center px-4 text-center text-xs text-slate-400">
            No existing sign in the active library for this word.
          </div>
        )}
      </div>
    </div>
  );
}
