"use client";

/**
 * Watermark on lesson videos (security guide; HunarHubApp `WatermarkTicker`).
 * - The text comes from the server's play session (name, short account id, time): never made here.
 * - A thin strip above the controls, half see-through, no mouse events, hidden from screen readers.
 * - The time moves on every minute; the strip shifts and a faint second mark drifts to a new corner
 *   every ~20 s, in case the strip is cropped out of a recording.
 * - Tamper check: if the strip is removed, hidden or squashed (developer tools), the video pauses and
 *   the strip is drawn again. Nothing here stops a phone camera; the marks deter and trace leaks.
 */
import { useEffect, useRef, useState, type RefObject } from "react";

const SPOTS = [
  { top: 6, left: 4 },
  { top: 6, left: 62 },
  { top: 58, left: 4 },
  { top: 58, left: 62 },
  { top: 32, left: 33 },
];

export default function WatermarkTicker({ text, video, container }: { text: string; video: RefObject<HTMLVideoElement | null>; container: RefObject<HTMLDivElement | null> }) {
  const strip = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => new Date());
  const [shift, setShift] = useState(0);
  const [spot, setSpot] = useState(0);
  const [generation, setGeneration] = useState(0);

  const clock = now.toLocaleString("en-GB", { timeZone: "Asia/Karachi", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
  const shown = text.replace(/•[^•]*PKT$/, `• ${clock} PKT`);

  useEffect(() => {
    const minute = window.setInterval(() => setNow(new Date()), 60_000);
    const move = window.setInterval(() => {
      setShift(Math.round(Math.random() * 10));
      setSpot((s) => (s + 1 + Math.floor(Math.random() * (SPOTS.length - 1))) % SPOTS.length);
    }, 20_000);
    return () => {
      window.clearInterval(minute);
      window.clearInterval(move);
    };
  }, []);

  useEffect(() => {
    const box = container.current;
    if (!box) return;
    const intact = () => {
      const el = strip.current;
      if (!el || !box.contains(el)) return false;
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity) > 0.2 && rect.height >= 10 && rect.width >= 50;
    };
    const check = () => {
      if (intact()) return;
      video.current?.pause();
      setGeneration((g) => g + 1);
    };
    const observer = new MutationObserver(check);
    observer.observe(box, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class", "hidden"] });
    const timer = window.setInterval(check, 2000);
    return () => {
      observer.disconnect();
      window.clearInterval(timer);
    };
  }, [container, video, generation]);

  const at = SPOTS[spot]!;
  return (
    <>
      <div
        key={`strip-${generation}`}
        ref={strip}
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 z-10 h-7 overflow-hidden bg-black/25 text-sm leading-7 text-white select-none"
        style={{ bottom: 56 + shift }}
      >
        <span className="ep-watermark inline-block whitespace-nowrap pl-[100%]">{shown}</span>
      </div>
      <span
        key={`mark-${generation}`}
        aria-hidden="true"
        className="pointer-events-none absolute z-10 whitespace-nowrap text-xs text-white/20 transition-all duration-[3000ms] select-none motion-reduce:transition-none"
        style={{ top: `${at.top}%`, left: `${at.left}%` }}
      >
        {shown}
      </span>
    </>
  );
}
