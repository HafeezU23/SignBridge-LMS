"use client";

/**
 * Canvas signer (port of HunarHubApp `SignFigure.tsx`): draws upper body + hands in time with the video.
 */
import { useEffect, useRef } from "react";
import { BONES, point, type DecodedSigns } from "@/lib/signs";

const HAND: Record<string, string> = { leftHand: "#4f9cf9", rightHand: "#ff8a3d" };
const BODY = "#c7d2e3";

const REST = (() => {
  const frame = new Float32Array(147);
  const pose: [number, number][] = [
    [0, -0.75],
    [0.5, 0],
    [-0.5, 0],
    [0.62, 0.7],
    [-0.62, 0.7],
    [0.55, 1.3],
    [-0.55, 1.3],
  ];
  pose.forEach(([x, y], i) => {
    frame[126 + i * 3] = x;
    frame[126 + i * 3 + 1] = y;
  });
  return frame;
})();

export function SignFigure({ signs, currentTime }: { signs: DecodedSigns; currentTime: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const reduce = useRef(typeof window !== "undefined" ? window.matchMedia("(prefers-reduced-motion: reduce)").matches : false);

  useEffect(() => {
    const el = canvas.current;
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

    const item = signs.items.find((i) => currentTime >= i.start && currentTime < i.end);
    const track = item?.signId ? signs.tracks.get(item.signId) : undefined;
    let frame: Float32Array = REST;
    let aspect = 1;
    if (item && track && track.frames.length) {
      const progress = reduce.current ? 0.5 : (currentTime - item.start) / Math.max(0.05, item.end - item.start);
      frame = track.frames[Math.min(track.frames.length - 1, Math.max(0, Math.floor(progress * track.frames.length)))]!;
      aspect = track.aspect;
    }

    const unit = Math.min(width / 3, height / 3.1);
    const cx = width / 2;
    const cy = height * 0.4;
    const at = (group: "leftHand" | "rightHand" | "pose", index: number) => {
      const p = point(frame, group, index);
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
  }, [signs, currentTime]);

  return <canvas ref={canvas} className="h-full w-full" aria-hidden="true" />;
}
