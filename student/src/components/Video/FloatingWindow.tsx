"use client";

/**
 * Draggable floating window over the fullscreen video for the PSL signer (port of HunarHubApp `FloatingWindow.tsx`).
 */
import { GripHorizontal, X } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from "react";

const EDGE = 16;
const ABOVE_CONTROLS = 96;
const KEY_STEP = 32;

export function FloatingWindow({
  bounds,
  title,
  onHide,
  children,
}: {
  bounds: RefObject<HTMLElement | null>;
  title: string;
  onHide: () => void;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const drag = useRef<{ dx: number; dy: number } | null>(null);

  function place(x: number, y: number) {
    const box = bounds.current?.getBoundingClientRect();
    const own = panel.current?.getBoundingClientRect();
    if (!box || !own) return;
    setPos({
      x: Math.min(Math.max(EDGE, x), box.width - own.width - EDGE),
      y: Math.min(Math.max(EDGE, y), box.height - own.height - EDGE),
    });
  }

  function current() {
    const box = bounds.current!.getBoundingClientRect();
    const own = panel.current!.getBoundingClientRect();
    return { x: own.left - box.left, y: own.top - box.top, box };
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest("button") || e.button !== 0) return;
    const { x, y, box } = current();
    drag.current = { dx: e.clientX - box.left - x, dy: e.clientY - box.top - y };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    const box = bounds.current!.getBoundingClientRect();
    place(e.clientX - box.left - drag.current.dx, e.clientY - box.top - drag.current.dy);
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!move) return;
    e.preventDefault();
    const { x, y } = current();
    place(x + move[0]! * KEY_STEP, y + move[1]! * KEY_STEP);
  }

  return (
    <div
      ref={panel}
      role="group"
      aria-label={title}
      className="absolute z-20 flex aspect-[4/5] w-[clamp(240px,24vw,420px)] flex-col overflow-hidden rounded-xl bg-white shadow-[0_12px_40px_rgba(0,0,0,0.45)]"
      style={pos ? { left: pos.x, top: pos.y } : { right: EDGE, bottom: ABOVE_CONTROLS }}
    >
      <div
        tabIndex={0}
        aria-label={`${title}: drag to move, or use the arrow keys`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onKeyDown={onKeyDown}
        className="flex cursor-move touch-none items-center gap-2 px-3 py-2 select-none"
      >
        <GripHorizontal className="h-4 w-4 text-subtle" aria-hidden="true" />
        <span className="flex-1 text-[13px] font-semibold text-ink">{title}</span>
        <button
          type="button"
          onClick={onHide}
          aria-label={`Hide ${title.toLowerCase()}`}
          className="flex h-7 w-7 items-center justify-center rounded-md text-muted hover:bg-panel hover:text-ink"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  );
}
