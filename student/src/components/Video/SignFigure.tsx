"use client";

/**
 * 3D VRM anime signer driven by the lesson's 147-float PSL landmark tracks at 60fps.
 * Falls back cleanly to a 2D skeleton canvas if WebGL or the VRM model is unavailable.
 */
import { useEffect, useRef, useState } from "react";
import { SignAvatar, type SolvedPose, type SolveState } from "@/lib/signAvatar";
import { BONES, point, type DecodedSigns } from "@/lib/signs";

const HAND: Record<string, string> = { leftHand: "#4f9cf9", rightHand: "#ff8a3d" };
const BODY = "#c7d2e3";

const MAX_GLIDE_SEC = 0.25;
const HOLD_BETWEEN_SIGNS_SEC = 0.4;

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

function FallbackSkeleton({ signs, currentTime }: { signs: DecodedSigns; currentTime: number }) {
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

export function SignFigure({ signs, currentTime }: { signs: DecodedSigns; currentTime: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const avatarRef = useRef<SignAvatar | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "fallback">("loading");
  const reduce = useRef(typeof window !== "undefined" ? window.matchMedia("(prefers-reduced-motion: reduce)").matches : false);

  // Latest props & smooth 60fps clock interpolation between `<video>` timeupdate ticks (~4Hz).
  const signsRef = useRef(signs);
  signsRef.current = signs;

  const clockRef = useRef({
    propTime: currentTime,
    displayTime: currentTime,
    lastUpdateAt: typeof performance !== "undefined" ? performance.now() : 0,
    playing: false,
    rate: 1,
  });

  useEffect(() => {
    const now = performance.now();
    const prev = clockRef.current;
    const diff = currentTime - prev.propTime;
    const dtWall = (now - prev.lastUpdateAt) / 1000;
    const isAdvancing = diff > 0.001 && diff < 1.2 && dtWall > 0 && dtWall < 1.5;

    // The video may play at 0.5x-2x: follow its measured speed, or the signer falls behind and then jumps.
    if (isAdvancing && dtWall > 0.1) {
      const measured = Math.min(2.2, Math.max(0.4, diff / dtWall));
      prev.rate = prev.playing ? prev.rate + (measured - prev.rate) * 0.5 : measured;
    }
    prev.propTime = currentTime;
    prev.lastUpdateAt = now;
    prev.playing = isAdvancing;

    // Seek, loop or pause: go there at once. Small differences are evened out in onTick.
    if (!isAdvancing || Math.abs(currentTime - prev.displayTime) > 0.6) prev.displayTime = currentTime;
    avatarRef.current?.wake(60);
  }, [currentTime]);

  // Cache solved quaternion sequences per track array so each word is solved once.
  const solvedCacheRef = useRef(new WeakMap<Float32Array[], SolvedPose[]>());
  const lastItemRef = useRef<DecodedSigns["items"][number] | null>(null);
  const glideFromRef = useRef<SolvedPose | null>(null);
  const glidedRef = useRef(0);
  const liveStateRef = useRef<SolveState>({});
  const lastLiveFrameRef = useRef<Float32Array | null>(null);
  const lastLivePoseRef = useRef<SolvedPose | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    let avatar: SignAvatar | null = null;
    let observer: ResizeObserver | null = null;

    try {
      avatar = new SignAvatar(canvas, "#0f1b33");
      avatarRef.current = avatar;
    } catch {
      setStatus("fallback");
      return;
    }

    avatar.onTick = (delta) => {
      if (!avatar || !avatar.ready) return;
      const s = signsRef.current;
      const clk = clockRef.current;

      // Advance displayTime smoothly at 60fps while the video is playing.
      if (clk.playing) {
        const sinceProp = (performance.now() - clk.lastUpdateAt) / 1000;
        if (sinceProp < 0.45) {
          const expected = clk.propTime + sinceProp * clk.rate;
          const correction = (expected - clk.displayTime) * (1 - Math.exp(-4 * delta));
          clk.displayTime += Math.max(0, delta * clk.rate + correction);
        } else {
          clk.playing = false;
        }
      }

      const t = clk.displayTime;
      const item = s.items.find((i) => t >= i.start && t < i.end);
      const track = item?.signId ? s.tracks.get(item.signId) : undefined;

      if (!item || !track || !track.frames.length) {
        lastItemRef.current = null;
        // A short gap between two signs: hold the hands still instead of dropping and lifting them again.
        if (!item && s.items.some((i) => i.signId && i.start > t && i.start - t < HOLD_BETWEEN_SIGNS_SEC)) return;
        // Ease smoothly back to the relaxed rest pose.
        const relaxSmooth = 1 - Math.exp(-10 * delta);
        avatar.showBlendedPose(avatar.restQuats, null, 0, relaxSmooth);
        return;
      }

      // Live single-frame mode (e.g. teacher webcam / clip extraction preview).
      if (s.library === "live" && track.frames.length === 1) {
        const frame = track.frames[0]!;
        if (frame !== lastLiveFrameRef.current) {
          lastLiveFrameRef.current = frame;
          lastLivePoseRef.current = avatar.solveFrame(frame, track.aspect || 1, liveStateRef.current);
        }
        if (lastLivePoseRef.current) {
          const liveSmooth = 1 - Math.exp(-20 * delta);
          avatar.showBlendedPose(lastLivePoseRef.current, null, 0, liveSmooth);
        }
        return;
      }

      // Solved sequence playback with smooth sub-frame slerp + smooth word-to-word damping.
      let solved = solvedCacheRef.current.get(track.frames);
      if (!solved) {
        solved = avatar.solveSequence(track.frames, track.aspect || 1);
        solvedCacheRef.current.set(track.frames, solved);
      }
      if (!solved.length) return;

      const progress = reduce.current ? 0.5 : Math.min(1, Math.max(0, (t - item.start) / Math.max(0.05, item.end - item.start)));
      const pos = progress * (solved.length - 1);
      const low = Math.floor(pos);
      const high = Math.min(low + 1, solved.length - 1);
      const frac = pos - low;
      // A new sign: glide from the previous hand shape into it instead of jumping.
      if (lastItemRef.current !== item) {
        lastItemRef.current = item;
        glideFromRef.current = avatar.shownPose();
        glidedRef.current = 0;
      }
      // Counted in real time, so pressing play or seeking into a sign glides as well.
      glidedRef.current += delta * clk.rate;
      const glide = Math.min(MAX_GLIDE_SEC, (item.end - item.start) * 0.25);
      const into = reduce.current ? 1 : Math.min(1, glidedRef.current / Math.max(0.01, glide));
      const smooth = reduce.current ? 1 : 1 - Math.exp(-20 * delta);
      avatar.showBlendedPose(solved[low]!, solved[high]!, frac, smooth, glideFromRef.current, into * into * (3 - 2 * into));
    };

    observer = new ResizeObserver(() => avatar?.resize());
    observer.observe(canvas);

    void avatar
      .load("/avatar/avatar.vrm")
      .then(() => {
        if (!cancelled) setStatus("ready");
      })
      .catch(() => {
        if (!cancelled) setStatus("fallback");
      });

    return () => {
      cancelled = true;
      observer?.disconnect();
      avatarRef.current = null;
      avatar?.dispose();
    };
  }, []);

  if (status === "fallback") {
    return <FallbackSkeleton signs={signs} currentTime={currentTime} />;
  }

  return (
    <div className="relative h-full w-full">
      <canvas ref={canvasRef} className="block h-full w-full" aria-hidden="true" />
      {status === "loading" && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#0f1b33]/80 text-xs text-slate-300">
          Loading 3D avatar…
        </div>
      )}
    </div>
  );
}
