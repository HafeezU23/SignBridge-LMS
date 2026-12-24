"use client";

import { Hand } from "lucide-react";
import type { DecodedSigns } from "@/lib/signs";
import { SignFigure } from "./SignFigure";

export function SignWindow({ currentTime, signs }: { currentTime: number; signs?: DecodedSigns | null }) {
  const items = signs?.items ?? [];
  const drawable = Boolean(signs && signs.tracks.size > 0);
  const ready = items.length > 0;
  const index = ready ? items.findIndex((item) => currentTime >= item.start && currentTime < item.end) : -1;
  const current = index >= 0 ? items[index] : undefined;

  // Collapse consecutive fingerspelled letters of the same word into a single entry for "Now signing".
  const grouped: { word: string; start: number; end: number; active: boolean }[] = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i]!;
    const prev = grouped.at(-1);
    if (prev && it.provider === "fingerspell" && prev.word === it.word && Math.abs(it.start - prev.end) < 0.05) {
      prev.end = it.end;
      if (i === index) prev.active = true;
    } else {
      grouped.push({ word: it.word, start: it.start, end: it.end, active: i === index });
    }
  }
  const activeGroup = grouped.findIndex((g) => g.active);
  const nearby = activeGroup >= 0 ? grouped.slice(Math.max(0, activeGroup - 2), activeGroup + 3) : [];

  return (
    <section aria-labelledby="sign-window-title" className="flex h-full min-h-72 flex-col overflow-hidden rounded-xl border border-line-soft bg-white">
      <div className="flex items-center justify-between px-4 py-3">
        <h2 id="sign-window-title" className="text-[15px] font-semibold text-ink">
          Sign preview
        </h2>
        <span className="rounded-full bg-brand-soft px-2.5 py-0.5 text-[11px] font-semibold text-brand" title="Pakistan Sign Language">
          PSL
        </span>
      </div>
      <div className="flex flex-1 flex-col">
        <div className="relative mx-3 flex flex-1 flex-col items-center justify-center overflow-hidden rounded-lg bg-[#0f1b33] px-5 text-center text-white">
          {!ready ? (
            <>
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10" aria-hidden="true">
                <Hand className="h-6 w-6" />
              </span>
              <p className="mt-3 text-sm font-semibold">Signs not built yet</p>
              <p className="mt-1 text-xs text-white/70">Signs build automatically once captions are made.</p>
            </>
          ) : drawable ? (
            <>
              <div className="absolute inset-0">
                <SignFigure signs={signs!} currentTime={currentTime} />
              </div>
              {current?.word && (
                <p className="pointer-events-none absolute bottom-3 left-1/2 max-w-[90%] -translate-x-1/2 truncate rounded-full bg-black/65 px-3.5 py-1 text-center text-sm font-semibold text-white shadow-xs backdrop-blur-xs">
                  {current.word}
                  {!current.signId && <span className="ml-1.5 text-xs font-normal text-white/75">(no sign yet)</span>}
                </p>
              )}
            </>
          ) : current ? (
            <>
              <p className="text-2xl leading-tight font-semibold break-words">{current.word}</p>
              {!current.signId && <p className="mt-2 text-xs text-white/70">No sign for this word yet: shown as text</p>}
            </>
          ) : currentTime < items[0]!.start ? (
            <p className="text-xs text-white/70">Press play to preview signs with the video.</p>
          ) : null}
        </div>
        <div className="px-4 py-3" aria-hidden={!ready}>
          <p className="text-[11px] font-medium tracking-wide text-subtle uppercase">Now signing</p>
          <p className="mt-1 min-h-6 truncate text-sm text-muted">
            {nearby.length
              ? nearby.map((item, i) => (
                  <span key={`${item.start}-${i}`} className={item.active ? "rounded bg-brand-soft px-1.5 py-0.5 font-semibold text-brand" : "px-1"}>
                    {item.word}
                  </span>
                ))
              : "—"}
          </p>
        </div>
      </div>
    </section>
  );
}
