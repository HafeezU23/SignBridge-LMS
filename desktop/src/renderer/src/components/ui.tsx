/**
 * Form building blocks for the auth screens, styled after the owner's sign-up design:
 * white inputs with a leading icon and a thin divider, a green tick when the email looks
 * right, an eye button on passwords, radio-style role cards and a stepped progress bar.
 * Every control has a visible label, keyboard focus ring and error text tied by aria.
 */
import { CheckCircle2, Eye, EyeOff, Info, Lock, TriangleAlert, type LucideIcon } from "lucide-react";
import { forwardRef, useId, useRef, useState, type InputHTMLAttributes, type ReactNode } from "react";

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

interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size"> {
  label: string;
  icon: LucideIcon;
  error?: string;
  /** Shows the green tick at the end (e.g. a valid email). */
  valid?: boolean;
  end?: ReactNode;
}

export const Field = forwardRef<HTMLInputElement, FieldProps>(function Field(
  { label, icon: Icon, error, valid, end, required, id, className = "", ...input },
  ref,
) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const errorId = `${inputId}-error`;
  return (
    <div className={className}>
      <label htmlFor={inputId} className="mb-1.5 block text-[13px] font-medium text-ink">
        {label}
        {required && <span aria-hidden="true">*</span>}
      </label>
      <div
        className={`flex h-11 items-center rounded-md border bg-white transition-colors focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/15 ${
          error ? "border-danger" : valid ? "border-[#9aa3b2]" : "border-line"
        }`}
      >
        <Icon className="ml-3 h-[18px] w-[18px] shrink-0 text-subtle" strokeWidth={1.75} aria-hidden="true" />
        <span className="mx-2.5 h-5 w-px shrink-0 bg-line" aria-hidden="true" />
        <input
          ref={ref}
          id={inputId}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className="h-full min-w-0 flex-1 bg-transparent pr-3 text-sm text-ink outline-none placeholder:text-[#9ca3af] focus-visible:outline-none"
          {...input}
        />
        {valid && !error && <CheckCircle2 className="mr-3 h-[18px] w-[18px] shrink-0 fill-ok text-white" aria-label="Looks right" />}
        {end}
      </div>
      {error && (
        <p id={errorId} className="mt-1.5 text-[13px] text-danger">
          {error}
        </p>
      )}
    </div>
  );
});

export const PasswordField = forwardRef<HTMLInputElement, Omit<FieldProps, "icon" | "type" | "end">>(function PasswordField(props, ref) {
  const [shown, setShown] = useState(false);
  return (
    <Field
      ref={ref}
      {...props}
      icon={Lock}
      type={shown ? "text" : "password"}
      end={
        <button
          type="button"
          onClick={() => setShown((s) => !s)}
          className="mr-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded text-subtle hover:text-ink"
          aria-label={shown ? `Hide ${props.label.toLowerCase()}` : `Show ${props.label.toLowerCase()}`}
          aria-pressed={shown}
        >
          {shown ? <Eye className="h-[18px] w-[18px]" strokeWidth={1.75} /> : <EyeOff className="h-[18px] w-[18px]" strokeWidth={1.75} />}
        </button>
      }
    />
  );
});

/** Radio-style cards ("Student ◉   Teacher ○"). Arrow keys move between them, like real radios. */
export function RoleCards<T extends string>({
  legend,
  options,
  value,
  onChange,
}: {
  legend: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const name = useId();
  return (
    <fieldset>
      <legend className="sr-only">{legend}</legend>
      <div className="grid grid-cols-2 gap-3">
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <label
              key={option.value}
              className={`flex h-11 cursor-pointer items-center justify-between rounded-md border px-3.5 text-sm transition-colors focus-within:ring-2 focus-within:ring-brand/30 ${
                selected ? "border-brand bg-brand-soft font-semibold text-brand" : "border-line-soft bg-white text-muted hover:border-line"
              }`}
            >
              {option.label}
              <input type="radio" name={name} value={option.value} checked={selected} onChange={() => onChange(option.value)} className="sr-only" />
              <span
                aria-hidden="true"
                className={`flex h-4 w-4 items-center justify-center rounded-full border ${selected ? "border-brand" : "border-line"}`}
              >
                {selected && <span className="h-2 w-2 rounded-full bg-brand" />}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export function Button({
  children,
  busy,
  busyLabel,
  variant = "primary",
  className = "",
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean; busyLabel?: string; variant?: "primary" | "outline" }) {
  const styles =
    variant === "primary"
      ? "bg-brand text-white hover:bg-brand-hover disabled:bg-brand/60"
      : "border border-line bg-white text-ink hover:bg-panel disabled:opacity-60";
  return (
    <button
      {...rest}
      disabled={busy || rest.disabled}
      aria-busy={busy || undefined}
      className={`flex h-11 w-full items-center justify-center gap-2 rounded-md text-sm font-medium transition-colors ${styles} ${className}`}
    >
      {busy && <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />}
      {busy ? busyLabel ?? children : children}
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
    // role="alert" makes screen readers read it out as soon as it appears.
    <div role={tone === "error" ? "alert" : "status"} className={`flex gap-2.5 rounded-md border px-3.5 py-3 text-[13px] leading-relaxed ${styles}`}>
      <Icon className="mt-px h-4 w-4 shrink-0" aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

export function Checkbox({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-2.5 text-[13px] text-muted">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-brand" />
      {label}
    </label>
  );
}

/** "Step 1 of 3" with the blue progress bar under it. */
export function StepHeader({ step, total }: { step: number; total: number }) {
  return (
    <div>
      <p className="text-[13px] font-semibold text-ink">
        Step {step} of {total}
      </p>
      <div
        className="mt-2.5 h-1 overflow-hidden rounded-full bg-[#dfe3ea]"
        role="progressbar"
        aria-label="Sign-up progress"
        aria-valuemin={1}
        aria-valuemax={total}
        aria-valuenow={step}
      >
        <div className="h-full rounded-full bg-brand transition-all duration-500" style={{ width: `${(step / total) * 100}%` }} />
      </div>
    </div>
  );
}

/** Six boxes for the emailed code; typing moves on, Backspace moves back, paste fills all. */
export function CodeInput({ value, onChange, error }: { value: string; onChange: (code: string) => void; error?: string }) {
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  const digits = Array.from({ length: 6 }, (_, i) => value[i] ?? "");
  const errorId = useId();

  function setAt(index: number, digit: string) {
    const next = digits.slice();
    next[index] = digit;
    onChange(next.join("").slice(0, 6));
  }

  return (
    <div>
      <div className="flex gap-2.5" role="group" aria-label="6-digit code">
        {digits.map((digit, i) => (
          <input
            key={i}
            ref={(el) => {
              boxes.current[i] = el;
            }}
            value={digit}
            inputMode="numeric"
            autoComplete={i === 0 ? "one-time-code" : "off"}
            maxLength={1}
            aria-label={`Digit ${i + 1}`}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            className={`h-13 w-full min-w-0 rounded-md border bg-white text-center text-xl font-semibold text-ink outline-none focus:border-brand focus:ring-2 focus:ring-brand/15 ${
              error ? "border-danger" : "border-line"
            }`}
            onChange={(e) => {
              const typed = e.target.value.replace(/\D/g, "").slice(-1);
              setAt(i, typed);
              if (typed && i < 5) boxes.current[i + 1]?.focus();
            }}
            onKeyDown={(e) => {
              if (e.key === "Backspace" && !digit && i > 0) boxes.current[i - 1]?.focus();
            }}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
              if (!pasted) return;
              e.preventDefault();
              onChange(pasted);
              boxes.current[Math.min(pasted.length, 5)]?.focus();
            }}
          />
        ))}
      </div>
      {error && (
        <p id={errorId} className="mt-1.5 text-[13px] text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
