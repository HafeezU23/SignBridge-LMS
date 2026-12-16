/**
 * The sign-up / sign-in frame from the owner's design: a blue showcase card on the left
 * (slides change every 6 s, pause on hover or focus, dots to pick one) and the form on a
 * light grey panel on the right with the logo bar on top.
 */
import { ChevronLeft } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { CaptionsScene, ListenScene, TeacherScene } from "./Illustrations";
import { Logo } from "./ui";

const SLIDES = [
  { top: "LEARN", big: "YOUR WAY", bottom: "WITH EDUPERCEPT", Scene: TeacherScene },
  { top: "EVERY", big: "LECTURE", bottom: "WITH CAPTIONS & SIGNS", Scene: CaptionsScene },
  { top: "HEAR", big: "YOUR NOTES", bottom: "READ ALOUD TO YOU", Scene: ListenScene },
] as const;

function Showcase() {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const timer = window.setInterval(() => setIndex((i) => (i + 1) % SLIDES.length), 6000);
    return () => window.clearInterval(timer);
  }, [paused]);

  const slide = SLIDES[index]!;
  return (
    <section
      aria-roledescription="carousel"
      aria-label="What EduPercept offers"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="relative flex aspect-[2/3] h-[min(86vh,680px)] max-w-full flex-col items-center overflow-hidden rounded-[40px] bg-brand px-8 pt-[9%] pb-8 text-white shadow-[0_24px_60px_-28px_rgba(10,70,168,0.55)]"
    >
      <div key={index} className="animate-fade-in flex w-full flex-1 flex-col items-center" aria-live={paused ? "polite" : "off"}>
        <p className="flex items-center gap-3 text-[clamp(20px,2.4vw,30px)] font-light tracking-wide">
          <span className="text-[0.55em]" aria-hidden="true">★ ★</span>
          {slide.top}
          <span className="text-[0.55em]" aria-hidden="true">★ ★</span>
        </p>
        <div className="mt-3 w-[78%] border-y border-white/70 py-2 text-center">
          <p className="text-[clamp(26px,3.2vw,40px)] leading-tight font-bold tracking-wide">{slide.big}</p>
        </div>
        <p className="mt-3 text-center text-[clamp(16px,2vw,26px)] font-light tracking-wide">{slide.bottom}</p>
        <div className="mt-auto mb-6 w-full">
          <slide.Scene />
        </div>
      </div>
      <div className="flex items-center gap-2.5" role="group" aria-label="Choose a slide">
        {SLIDES.map((s, i) => (
          <button
            key={s.big}
            type="button"
            onClick={() => setIndex(i)}
            aria-label={`Slide ${i + 1}: ${s.top.toLowerCase()} ${s.big.toLowerCase()}`}
            aria-current={i === index}
            className={`h-2.5 rounded-full bg-white transition-all ${i === index ? "w-9" : "w-2.5 opacity-90 hover:opacity-100"}`}
          />
        ))}
      </div>
    </section>
  );
}

export function AuthLayout({
  children,
  back,
}: {
  children: ReactNode;
  /** The link at the top right ("‹ Back to sign in"). */
  back?: { label: string; onClick: () => void };
}) {
  return (
    <div className="grid h-full min-h-0 grid-cols-2">
      <div className="flex min-h-0 items-center justify-center bg-white p-8">
        <Showcase />
      </div>
      <div className="flex min-h-0 flex-col bg-panel">
        <header className="flex h-[72px] shrink-0 items-center justify-between border-b border-line-soft px-8">
          <div className="flex items-center gap-2.5">
            <Logo size={34} />
            <span className="text-[22px] font-semibold tracking-tight text-ink">EduPercept</span>
          </div>
          {back && (
            <button type="button" onClick={back.onClick} className="flex items-center gap-1 rounded text-sm text-ink hover:text-brand">
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              {back.label}
            </button>
          )}
        </header>
        <main className="flex min-h-0 flex-1 justify-center overflow-y-auto px-8 py-6">
          <div className="my-auto w-full max-w-[420px]">{children}</div>
        </main>
      </div>
    </div>
  );
}
