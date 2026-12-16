"use client";

/** Small UI kit, same look as the desktop app's sign-in screens (brand #0a46a8, Lexend). */
import { CheckCircle2, Eye, EyeOff, Info, Lock, TriangleAlert } from "lucide-react";
import { useId, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";

export function Logo({ size = 36 }: { size?: number }) {
  // An open book whose right page is a raised hand: learning + sign language.
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" focusable="false">
      <rect width="40" height="40" rx="10" fill="#0a46a8" />
      <path d="M9 13c3.5-1.5 7-1.5 10.5.5V30c-3.5-2-7-2-10.5-.5V13Z" fill="#fff" opacity="0.92" />
      <path
        d="M22 14.5v-3a1.3 1.3 0 0 1 2.6 0V18m0-7.5a1.3 1.3 0 0 1 2.6 0V18m0-6a1.3 1.3 0 0 1 2.6 0v7.5c0 4.7-2.6 8.5-7.8 10.5V14.5Z"
        fill="none"
        stroke="#fff"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Button({
  children,
  busy,
  busyLabel,
  variant = "primary",
  className = "",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean; busyLabel?: string; variant?: "primary" | "outline" }) {
  const styles =
    variant === "primary" ? "bg-brand text-white hover:bg-brand-hover disabled:bg-brand/60" : "border border-line bg-white text-ink hover:bg-panel disabled:opacity-60";
  return (
    <button
      {...rest}
      disabled={busy || rest.disabled}
      aria-busy={busy || undefined}
      className={`flex h-11 items-center justify-center gap-2 rounded-md px-5 text-sm font-medium transition-colors ${styles} ${className}`}
    >
      {busy && <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />}
      {busy ? (busyLabel ?? children) : children}
    </button>
  );
}

export function Alert({ tone, children }: { tone: "error" | "info" | "success"; children: ReactNode }) {
  const styles = {
    error: "border-danger/30 bg-danger-soft text-danger",
    info: "border-brand/20 bg-info-soft text-brand",
    success: "border-ok/30 bg-[#f0fdf4] text-[#166534]",
  }[tone];
  const Icon = tone === "error" ? TriangleAlert : tone === "success" ? CheckCircle2 : Info;
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`flex gap-2.5 rounded-md border px-3.5 py-3 text-[13px] leading-relaxed ${styles}`}>
      <Icon className="mt-px h-4 w-4 shrink-0" aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

export function PasswordField({ label, error, required, ...input }: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { label: string; error?: string }) {
  const [shown, setShown] = useState(false);
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-medium text-ink">
        {label}
        {required && <span aria-hidden="true">*</span>}
      </label>
      <div
        className={`flex h-11 items-center rounded-md border bg-white transition-colors focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/15 ${
          error ? "border-danger" : "border-line"
        }`}
      >
        <Lock className="ml-3 h-[18px] w-[18px] shrink-0 text-subtle" strokeWidth={1.75} aria-hidden="true" />
        <span className="mx-2.5 h-5 w-px shrink-0 bg-line" aria-hidden="true" />
        <input
          id={id}
          type={shown ? "text" : "password"}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className="h-full min-w-0 flex-1 bg-transparent pr-3 text-sm text-ink outline-none placeholder:text-[#9ca3af]"
          {...input}
        />
        <button
          type="button"
          onClick={() => setShown((s) => !s)}
          className="mr-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded text-subtle hover:text-ink"
          aria-label={shown ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
          aria-pressed={shown}
        >
          {shown ? <Eye className="h-[18px] w-[18px]" strokeWidth={1.75} /> : <EyeOff className="h-[18px] w-[18px]" strokeWidth={1.75} />}
        </button>
      </div>
      {error && (
        <p id={errorId} className="mt-1.5 text-[13px] text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export function Card({ title, children, className = "" }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-xl border border-line-soft bg-white p-6 ${className}`}>
      {title && <h2 className="mb-4 text-base font-semibold text-ink">{title}</h2>}
      {children}
    </section>
  );
}
