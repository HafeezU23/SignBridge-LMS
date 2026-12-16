"use client";

/** Admin building blocks: page header, fields, dialog, badges, search and numbered pages. */
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

const fieldBox = (error?: string) =>
  `w-full rounded-md border bg-white px-3 text-sm text-ink outline-none transition-colors placeholder:text-[#9ca3af] focus:border-brand focus:ring-2 focus:ring-brand/15 disabled:bg-panel ${
    error ? "border-danger" : "border-line"
  }`;

function FieldShell({ id, label, hint, error, required, children }: { id: string; label: string; hint?: ReactNode; error?: string; required?: boolean; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-medium text-ink">
        {label}
        {required && <span aria-hidden="true"> *</span>}
      </label>
      {children}
      {hint && !error && (
        <p id={`${id}-hint`} className="mt-1.5 text-xs text-subtle">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="mt-1.5 text-[13px] text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

type Extra = { label: string; hint?: ReactNode; error?: string };

export function TextField({ label, hint, error, className = "", ...input }: InputHTMLAttributes<HTMLInputElement> & Extra) {
  const id = useId();
  return (
    <FieldShell id={id} label={label} hint={hint} error={error} required={input.required}>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        className={`${fieldBox(error)} h-11 ${className}`}
        {...input}
      />
    </FieldShell>
  );
}

export function TextArea({ label, hint, error, className = "", ...input }: TextareaHTMLAttributes<HTMLTextAreaElement> & Extra) {
  const id = useId();
  return (
    <FieldShell id={id} label={label} hint={hint} error={error} required={input.required}>
      <textarea id={id} aria-invalid={error ? true : undefined} className={`${fieldBox(error)} min-h-24 py-2.5 ${className}`} {...input} />
    </FieldShell>
  );
}

export function SelectField({ label, hint, error, children, ...input }: SelectHTMLAttributes<HTMLSelectElement> & Extra) {
  const id = useId();
  return (
    <FieldShell id={id} label={label} hint={hint} error={error} required={input.required}>
      <select id={id} aria-invalid={error ? true : undefined} className={`${fieldBox(error)} h-11`} {...input}>
        {children}
      </select>
    </FieldShell>
  );
}

export function Checkbox({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="flex items-start gap-2.5">
      <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 accent-brand" />
      <label htmlFor={id} className="text-sm text-ink">
        {label}
        {hint && <span className="block text-xs text-subtle">{hint}</span>}
      </label>
    </div>
  );
}

/** Native <dialog>: focus trap, Escape and screen-reader modal semantics come from the browser. */
export function Dialog({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby={`${title}-title`}
      className={`m-auto w-[calc(100%-2rem)] rounded-xl bg-white p-0 text-ink shadow-xl backdrop:bg-black/40 ${wide ? "max-w-3xl" : "max-w-lg"}`}
    >
      {open && (
        <div className="max-h-[85vh] overflow-y-auto p-6">
          <div className="mb-4 flex items-start justify-between gap-4">
            <h2 id={`${title}-title`} className="text-lg font-semibold">
              {title}
            </h2>
            <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 -mt-1 rounded p-1.5 text-subtle hover:bg-panel hover:text-ink">
              <X className="h-5 w-5" />
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}

const BADGE = {
  green: "bg-[#ecfdf3] text-[#067647]",
  red: "bg-danger-soft text-danger",
  amber: "bg-[#fffaeb] text-[#b54708]",
  blue: "bg-brand-soft text-brand",
  grey: "bg-panel text-muted",
};
export function Badge({ tone = "grey", children }: { tone?: keyof typeof BADGE; children: ReactNode }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${BADGE[tone]}`}>{children}</span>;
}

export const statusBadge = (status: string) =>
  status === "active" ? <Badge tone="green">Active</Badge> : status === "suspended" ? <Badge tone="red">Suspended</Badge> : <Badge tone="amber">Waiting</Badge>;

/** Search box that keeps the text in the URL (`?q=`) so the list can be shared and reloaded. */
export function SearchBox({ value, onSearch, placeholder }: { value: string; onSearch: (q: string) => void; placeholder: string }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        onSearch(text.trim());
      }}
      className="flex h-10 w-full max-w-sm items-center rounded-md border border-line bg-white focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/15"
    >
      <Search className="ml-3 h-4 w-4 text-subtle" aria-hidden="true" />
      <input
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        maxLength={100}
        className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-sm outline-none"
      />
      <button type="submit" className="mr-1 rounded px-2.5 py-1 text-xs font-medium text-brand hover:bg-brand-soft">
        Search
      </button>
    </form>
  );
}

/** "Showing x to y of N" + numbered pages (HunarHubApp admin Pagination). */
export function Pagination({ page, totalPages, total, pageSize, hrefFor }: { page: number; totalPages: number; total: number; pageSize: number; hrefFor: (p: number) => string }) {
  if (total === 0) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const pages = Array.from({ length: totalPages }, (_, i) => i + 1).filter((p) => p === 1 || p === totalPages || Math.abs(p - page) <= 1);
  const link = "flex h-9 min-w-9 items-center justify-center rounded-md border px-2 text-sm";
  return (
    <nav aria-label="Pages" className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
      <p>
        Showing {from} to {to} of {total}
      </p>
      <div className="flex items-center gap-1">
        {page > 1 && (
          <Link href={hrefFor(page - 1)} className={`${link} border-line bg-white hover:bg-panel`} aria-label="Previous page">
            <ChevronLeft className="h-4 w-4" />
          </Link>
        )}
        {pages.map((p, i) => (
          <span key={p} className="flex items-center gap-1">
            {i > 0 && p - pages[i - 1]! > 1 && <span aria-hidden="true">…</span>}
            <Link
              href={hrefFor(p)}
              aria-current={p === page ? "page" : undefined}
              className={`${link} ${p === page ? "border-brand bg-brand text-white" : "border-line bg-white hover:bg-panel"}`}
            >
              {p}
            </Link>
          </span>
        ))}
        {page < totalPages && (
          <Link href={hrefFor(page + 1)} className={`${link} border-line bg-white hover:bg-panel`} aria-label="Next page">
            <ChevronRight className="h-4 w-4" />
          </Link>
        )}
      </div>
    </nav>
  );
}

export function Tabs<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex rounded-lg border border-line bg-white p-1">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          type="button"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors ${value === o.value ? "bg-brand text-white" : "text-muted hover:text-ink"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center py-16" role="status">
      <span className="h-6 w-6 animate-spin rounded-full border-2 border-brand border-t-transparent" aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-lg border border-dashed border-line bg-white px-4 py-10 text-center text-sm text-muted">{children}</p>;
}

/** Pakistan time, as every admin page shows it. */
export const pkt = (iso: string | null | undefined, withTime = true) =>
  iso
    ? new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Karachi", day: "numeric", month: "short", year: "numeric", ...(withTime ? { hour: "numeric", minute: "2-digit", hour12: true } : {}) }).format(
        new Date(iso)
      )
    : "Never";

export function timeAgo(iso: string) {
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} minute${m === 1 ? "" : "s"} ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}

/** A strong random default password (sentence-case words would be guessable). */
export function makePassword(length = 14) {
  const sets = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnopqrstuvwxyz", "23456789", "!@#$%*?-"];
  const all = sets.join("");
  const pick = (s: string) => s[crypto.getRandomValues(new Uint32Array(1))[0]! % s.length]!;
  const chars = [...sets.map(pick), ...Array.from({ length: length - sets.length }, () => pick(all))];
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0]! % (i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join("");
}
