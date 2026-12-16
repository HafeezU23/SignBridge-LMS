"use client";

/**
 * Sign language panel beside the video (port of HunarHubApp `SignWindow.tsx`).
 */
import { Hand } from "lucide-react";
import type { DecodedSigns } from "@/lib/signs";
import { SignFigure } from "./SignFigure";

export function SignStage({ currentTime, signs }: { currentTime: number; signs?: DecodedSigns | null }) {
  const items = signs?.items ?? [];
  const drawable = Boolean(signs && signs.tracks.size > 0);
  const ready = items.length > 0;
  const index = ready ? items.findIndex((item) => currentTime >= item.start && currentTime < item.end) : -1;
  const current = index >= 0 ? items[index] : undefined;
  const nearby = ready && index >= 0 ? items.slice(Math.max(0, index - 2), index + 3) : [];

  return (
    <div className="flex h-full flex-col">
      <div className="relative mx-3 flex flex-1 flex-col items-center justify-center rounded-lg bg-[#0f1b33] px-5 text-center text-white">
        {!ready ? (
          <>
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/10" aria-hidden="true">
              <Hand className="h-7 w-7" />
            </span>
            <p className="mt-4 text-sm font-semibold">Signs for this lesson are not ready yet</p>
            <p className="mt-1.5 text-xs leading-relaxed text-white/70">
              When PSL signs are added, they will play here word by word, in time with the video.
            </p>
          </>
        ) : drawable ? (
          <>
            <div className="absolute inset-0">
              <SignFigure signs={signs!} currentTime={currentTime} />
            </div>
            <p className="pointer-events-none absolute inset-x-3 bottom-3 truncate text-center text-lg font-semibold">
              {current?.word ?? ""}
              {current && !current.signId && <span className="ml-2 align-middle text-xs font-normal text-white/70">(no sign yet)</span>}
            </p>
          </>
        ) : current ? (
          <>
            <p className="text-[28px] leading-tight font-semibold break-words">{current.word}</p>
            {!current.signId && <p className="mt-2 text-xs text-white/70">No sign for this word yet: shown as text</p>}
          </>
        ) : currentTime < items[0]!.start ? (
          <p className="text-sm text-white/70">Signs follow the video. Press play to start.</p>
        ) : null}
      </div>

      <div className="px-4 py-3" aria-hidden={!ready}>
        <p className="text-[11px] font-medium tracking-wide text-subtle uppercase">Now signing</p>
        <p className="mt-1 min-h-6 truncate text-sm text-muted">
          {nearby.length
            ? nearby.map((item, i) => (
                <span key={`${item.start}-${i}`} className={item === current ? "rounded bg-brand-soft px-1 font-semibold text-brand" : "px-1"}>
                  {item.word}
                </span>
              ))
            : "—"}
        </p>
      </div>
    </div>
  );
}

export function SignWindow({ currentTime, signs }: { currentTime: number; signs?: DecodedSigns | null }) {
  return (
    <section aria-labelledby="sign-window-title" className="flex h-full min-h-90 flex-col overflow-hidden rounded-xl border border-line-soft bg-white">
      <div className="flex items-center justify-between px-4 py-3">
        <h2 id="sign-window-title" className="text-[15px] font-semibold text-ink">
          Sign language
        </h2>
        <span className="rounded-full bg-brand-soft px-2.5 py-0.5 text-[11px] font-semibold text-brand" title="Pakistan Sign Language">
          PSL
        </span>
      </div>
      <div className="flex-1">
        <SignStage currentTime={currentTime} signs={signs} />
      </div>
    </section>
  );
}
