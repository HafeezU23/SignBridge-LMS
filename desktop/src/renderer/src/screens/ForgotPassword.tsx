/** Forgot password: email → 6-digit code + new password. Every device is signed out after a reset. */
import { Mail } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { AuthLayout } from "../components/AuthLayout";
import { Alert, Button, CodeInput, Field, PasswordField } from "../components/ui";
import { friendly } from "../lib/messages";
import { MIN_PASSWORD, codeProblem, emailProblem, newPasswordProblem } from "../lib/validation";

export function ForgotPassword({
  initialEmail,
  onDone,
  onBack,
}: {
  initialEmail: string;
  onDone: (email: string, notice: string) => void;
  onBack: (email: string) => void;
}) {
  const [stage, setStage] = useState<"email" | "reset">("email");
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{ email?: string; code?: string; password?: string; confirm?: string }>({});
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => heading.current?.focus(), [stage]);
  const cleanEmail = email.trim().toLowerCase();

  async function sendCode(event?: FormEvent) {
    event?.preventDefault();
    const problem = emailProblem(email);
    setErrors({ email: problem });
    setMessage(null);
    if (problem) return;
    setBusy(true);
    const result = await window.epAuth.forgotPassword(cleanEmail);
    setBusy(false);
    if (!result.ok) return setMessage({ tone: "error", text: friendly(result) });
    setStage("reset");
    setMessage({ tone: "success", text: result.message ?? "If this email has an EduPercept account, a code is on its way." });
  }

  async function reset(event: FormEvent) {
    event.preventDefault();
    const found = { code: codeProblem(code), ...newPasswordProblem(password, confirm) };
    setErrors(found);
    setMessage(null);
    if (found.code || found.password || found.confirm) return;
    setBusy(true);
    const result = await window.epAuth.resetPassword({ email: cleanEmail, code, newPassword: password });
    setBusy(false);
    if (!result.ok) return setMessage({ tone: "error", text: result.fields?.newPassword ?? friendly(result) });
    onDone(cleanEmail, "Your password is changed. Sign in with the new one.");
  }

  return (
    <AuthLayout back={{ label: "Back to sign in", onClick: () => onBack(cleanEmail) }}>
      {stage === "email" ? (
        <form onSubmit={sendCode} noValidate className="space-y-5">
          <div>
            <h1 ref={heading} tabIndex={-1} className="text-[22px] font-semibold text-ink outline-none">
              Forgot your password?
            </h1>
            <p className="mt-2 text-sm text-muted">Enter your email and we will send you a code to choose a new one.</p>
          </div>
          {message && <Alert tone={message.tone}>{message.text}</Alert>}
          <Field
            label="Email"
            icon={Mail}
            type="email"
            required
            autoComplete="username"
            placeholder="Enter your email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            valid={!emailProblem(email)}
            error={errors.email}
          />
          <Button type="submit" busy={busy} busyLabel="Sending...">
            Send me a code
          </Button>
        </form>
      ) : (
        <form onSubmit={reset} noValidate className="space-y-5">
          <div>
            <h1 ref={heading} tabIndex={-1} className="text-[22px] font-semibold text-ink outline-none">
              Choose a new password
            </h1>
            <p className="mt-2 text-sm text-muted">
              Enter the code sent to <span className="font-semibold text-ink">{cleanEmail}</span> and your new password.
            </p>
          </div>
          {message && <Alert tone={message.tone}>{message.text}</Alert>}
          <CodeInput value={code} onChange={setCode} error={errors.code} />
          <PasswordField
            label="New password"
            required
            autoComplete="new-password"
            placeholder={`At least ${MIN_PASSWORD} characters`}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={errors.password}
          />
          <PasswordField
            label="Type it again"
            required
            autoComplete="new-password"
            placeholder="The same password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            error={errors.confirm}
          />
          <Button type="submit" busy={busy} busyLabel="Saving...">
            Save new password
          </Button>
          <p className="text-center text-[13px] text-muted">
            No code?{" "}
            <button type="button" onClick={() => void sendCode()} className="font-semibold text-brand hover:underline">
              Send it again
            </button>
          </p>
        </form>
      )}
    </AuthLayout>
  );
}
