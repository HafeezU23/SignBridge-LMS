"use client";

/**
 * Lesson video player for encrypted lessons. The video comes from the desktop app's private scheme
 * (epmedia://, main process adds the token; the page never sees it) and plays with hls.js.
 * - Watermark made by the server, on top of the picture.
 * - Full screen is this box (not the browser's video full screen), so the watermark stays on.
 * - Leaving the window pauses and blurs the video; the desktop app also blocks screen capture.
 * - No download, no picture-in-picture, no casting.
 */
import { Maximize, Minimize } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Alert } from "@/components/common/ui";
import WatermarkTicker from "./WatermarkTicker";

export interface PlaySession {
  playlistPath: string;
  watermarkText: string;
}

type Props = {
  title: string;
  /** Asks the API for a play session (through the desktop app). */
  start: () => Promise<PlaySession>;
  /** Where to begin (saved place). */
  startAt?: number;
  /** Jump to a specific timestamp (when clicking a caption time). */
  seekTo?: { sec: number; seq: number } | null;
  /** About every 15 s while playing, on pause and at the end: place and seconds watched since last time. */
  onProgress?: (positionSec: number, watchedSec: number, ended: boolean) => void;
  /** Video clock updates for synced sign preview. */
  onTimeChange?: (seconds: number) => void;
};

export default function LessonPlayer({ title, start, startAt = 0, seekTo, onProgress, onTimeChange }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [session, setSession] = useState<PlaySession | null>(null);
  const [error, setError] = useState("");
  const [away, setAway] = useState(false);
  const [full, setFull] = useState(false);
  const report = useRef(onProgress);
  const timeCb = useRef(onTimeChange);
  report.current = onProgress;
  timeCb.current = onTimeChange;

  // Play session → hls.js on epmedia://
  useEffect(() => {
    let cancelled = false;
    let hls: import("hls.js").default | null = null;
    setSession(null);
    setError("");
    (async () => {
      try {
        const s = await start();
        if (cancelled) return;
        setSession(s);
        const { default: Hls } = await import("hls.js");
        const el = video.current;
        if (!el || cancelled) return;
        if (!Hls.isSupported()) throw new Error("This computer cannot play the lesson video.");
        hls = new Hls({ enableWorker: true, maxBufferLength: 30 });
        hls.on(Hls.Events.ERROR, (_e, data) => {
          if (!data.fatal) return;
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) setError("The video stopped loading. Check your internet connection, then play again.");
          else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) hls?.recoverMediaError();
          else setError("The video could not be played.");
        });
        hls.loadSource(`epmedia://api${s.playlistPath}`);
        hls.attachMedia(el);
        hls.once(Hls.Events.MANIFEST_PARSED, () => {
          if (startAt > 2) el.currentTime = startAt;
        });
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "The video could not be played.");
      }
    })();
    return () => {
      cancelled = true;
      hls?.destroy();
    };
  }, [start, startAt]);

  // Progress: place + seconds really watched
  useEffect(() => {
    const el = video.current;
    if (!el) return;
    let watched = 0;
    let last = el.currentTime;
    const tick = () => {
      const step = el.currentTime - last;
      if (step > 0 && step < 3) watched += step;
      last = el.currentTime;
    };
    const send = (ended = false) => {
      if (!report.current || (watched < 1 && !ended)) return;
      report.current(Math.floor(el.currentTime), Math.round(watched), ended);
      watched = 0;
    };
    const timer = window.setInterval(() => !el.paused && send(), 15_000);
    const onPause = () => {
      if (!el.ended) send();
    };
    const onEnded = () => send(true);
    const onSeek = () => (last = el.currentTime);
    el.addEventListener("timeupdate", tick);
    el.addEventListener("pause", onPause);
    el.addEventListener("ended", onEnded);
    el.addEventListener("seeking", onSeek);
    return () => {
      window.clearInterval(timer);
      send();
      el.removeEventListener("timeupdate", tick);
      el.removeEventListener("pause", onPause);
      el.removeEventListener("ended", onEnded);
      el.removeEventListener("seeking", onSeek);
    };
  }, [session]);

  // Leaving the window pauses and blurs
  useEffect(() => {
    const leave = () => {
      video.current?.pause();
      setAway(true);
    };
    const back = () => setAway(false);
    const onVisibility = () => (document.hidden ? leave() : back());
    window.addEventListener("blur", leave);
    window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("blur", leave);
      window.removeEventListener("focus", back);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  // Smooth clock updates & external seekTo
  useEffect(() => {
    const el = video.current;
    if (!el) return;
    let raf = 0;
    const sync = () => {
      timeCb.current?.(el.currentTime);
      if (!el.paused && !el.ended) raf = window.requestAnimationFrame(sync);
    };
    const onPlay = () => {
      cancelAnimationFrame(raf);
      raf = window.requestAnimationFrame(sync);
    };
    const onPauseOrSeek = () => {
      cancelAnimationFrame(raf);
      timeCb.current?.(el.currentTime);
    };
    el.addEventListener("play", onPlay);
    el.addEventListener("pause", onPauseOrSeek);
    el.addEventListener("seeked", onPauseOrSeek);
    el.addEventListener("timeupdate", onPauseOrSeek);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("play", onPlay);
      el.removeEventListener("pause", onPauseOrSeek);
      el.removeEventListener("seeked", onPauseOrSeek);
      el.removeEventListener("timeupdate", onPauseOrSeek);
    };
  }, [session]);

  useEffect(() => {
    if (!seekTo || !video.current) return;
    video.current.currentTime = seekTo.sec;
    void video.current.play().catch(() => undefined);
  }, [seekTo]);

  useEffect(() => {
    const onChange = () => setFull(document.fullscreenElement === box.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void box.current?.requestFullscreen();
  };

  useEffect(() => {
    const onMedia = (ev: Event) => {
      const cmd = (ev as CustomEvent<{ command?: string }>).detail?.command;
      const el = video.current;
      if (!cmd || !el) return;
      if (cmd === "play") void el.play().catch(() => undefined);
      else if (cmd === "pause") el.pause();
      else if (cmd === "rewind") el.currentTime = Math.max(0, el.currentTime - 10);
      else if (cmd === "forward") el.currentTime = Number.isFinite(el.duration) ? Math.min(el.duration, el.currentTime + 10) : el.currentTime + 10;
      else if (cmd === "faster") el.playbackRate = Math.min(2, Math.round((el.playbackRate + 0.25) * 100) / 100);
      else if (cmd === "slower") el.playbackRate = Math.max(0.5, Math.round((el.playbackRate - 0.25) * 100) / 100);
      else if (cmd === "restart") {
        el.currentTime = 0;
        void el.play().catch(() => undefined);
      } else if (cmd === "fullscreen") toggleFull();
    };
    window.addEventListener("edupercept:media", onMedia);
    return () => window.removeEventListener("edupercept:media", onMedia);
  }, []);

  return (
    <div className="space-y-2">
      <div ref={box} className={`relative overflow-hidden bg-black ${full ? "flex h-full w-full items-center" : "aspect-video rounded-xl"}`}>
        <video
          ref={video}
          className={`h-full w-full transition-[filter] ${away ? "blur-xl" : ""}`}
          controls
          controlsList="nodownload nofullscreen noremoteplayback noplaybackrate"
          disablePictureInPicture
          disableRemotePlayback
          playsInline
          aria-label={`Video: ${title}`}
          onContextMenu={(e) => e.preventDefault()}
        />
        {session && <WatermarkTicker text={session.watermarkText} video={video} container={box} />}
        {away && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/40 p-6 text-center text-sm font-medium text-white">
            Paused because you left the window. Press play to go on.
          </div>
        )}
        <button
          type="button"
          onClick={toggleFull}
          className="absolute top-3 right-3 z-30 rounded-md bg-black/50 p-2 text-white hover:bg-black/70 focus:outline-2 focus:outline-white"
          aria-label={full ? "Leave full screen" : "Full screen"}
        >
          {full ? <Minimize className="h-4 w-4" aria-hidden="true" /> : <Maximize className="h-4 w-4" aria-hidden="true" />}
        </button>
        {!session && !error && <p className="absolute inset-0 flex items-center justify-center text-sm text-white/80">Loading the video...</p>}
      </div>
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}
