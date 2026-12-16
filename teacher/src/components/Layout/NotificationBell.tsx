"use client";

import { Bell, CheckCheck } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { portalService } from "@/services/portalService";
import type { NoticeItem } from "@/types/teacher";

const KIND_TONE: Record<NoticeItem["kind"], string> = {
  warning: "border-l-4 border-l-[#b54708]",
  suspended: "border-l-4 border-l-danger",
  restored: "border-l-4 border-l-ok",
  info: "border-l-4 border-l-brand",
};

export default function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [items, setItems] = useState<NoticeItem[]>([]);
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await portalService.notifications();
      setUnread(res.unread);
      setItems(res.items);
    } catch {
      // ignore transient failures
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 60_000);
    return () => window.clearInterval(timer);
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const markAll = async () => {
    await portalService.markNotificationsRead().catch(() => undefined);
    setUnread(0);
    setItems((list) => list.map((i) => ({ ...i, read: true })));
  };

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          if (!open) void load();
        }}
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        aria-expanded={open}
        className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-white text-muted hover:bg-panel hover:text-ink"
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        {unread > 0 && (
          <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-semibold text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 z-30 mt-2 w-80 overflow-hidden rounded-xl border border-line-soft bg-white shadow-lg">
          <div className="flex items-center justify-between border-b border-line-soft px-4 py-2.5">
            <h2 className="text-sm font-semibold text-ink">Notifications</h2>
            {unread > 0 && (
              <button type="button" onClick={() => void markAll()} className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline">
                <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" /> Mark all read
              </button>
            )}
          </div>
          {items.length === 0 ? (
            <p className="px-4 py-6 text-center text-xs text-muted">No notifications yet.</p>
          ) : (
            <ul className="max-h-80 divide-y divide-line-soft overflow-y-auto">
              {items.map((n) => (
                <li key={n.id} className={`px-4 py-3 text-xs ${KIND_TONE[n.kind]} ${n.read ? "bg-white" : "bg-brand-soft/40"}`}>
                  <p className="font-semibold text-ink">{n.title}</p>
                  {n.body && <p className="mt-0.5 text-muted">{n.body}</p>}
                  <p className="mt-1 text-[11px] text-subtle">
                    {new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Karachi", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(n.createdAt))}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
