/** Sign in with the email and password the admin gave you. No sign-up: admins make every account. */
import { Mail } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { SignInStep } from "../../../shared/bridge";
import { AuthLayout } from "../components/AuthLayout";
import { Alert, Button, Field, PasswordField } from "../components/ui";
import { friendly } from "../lib/messages";
import { emailProblem } from "../lib/validation";

export function SignIn({
  initialEmail = "",
  notice,
  noticeTone = "success",
  onStep,
  onForgot,
}: {
  initialEmail?: string;
  notice?: string;
  noticeTone?: "success" | "info";
  onStep: (email: string, step: SignInStep) => void;
  onForgot: (email: string) => void;
}) {
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => heading.current?.focus(), []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found = { email: emailProblem(email), password: password ? undefined : "Enter your password." };
    setErrors(found);
    setMessage(null);
    if (found.email || found.password) return;
    setBusy(true);
    const cleanEmail = email.trim().toLowerCase();
    const result = await window.epAuth.signIn({ email: cleanEmail, password });
    setBusy(false);
    if (!result.ok) {
      setPassword("");
      return setMessage(friendly(result));
    }
    onStep(cleanEmail, result.data);
  }

  return (
    <AuthLayout>
      <form onSubmit={submit} noValidate className="space-y-5">
        <div>
          <h1 ref={heading} tabIndex={-1} className="text-[22px] font-semibold text-ink outline-none">
            Welcome back
          </h1>
          <p className="mt-2 text-sm text-muted">Sign in to continue on EduPercept.</p>
        </div>
        {notice && !message && <Alert tone={noticeTone}>{notice}</Alert>}
        {message && <Alert tone="error">{message}</Alert>}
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
        <PasswordField
          label="Password"
          required
          autoComplete="current-password"
          placeholder="Enter your password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={errors.password}
        />
        <div className="flex justify-end">
          <button type="button" onClick={() => onForgot(email)} className="text-[13px] font-semibold text-brand hover:underline">
            Forgot password?
          </button>
        </div>
        <Button type="submit" busy={busy} busyLabel="Signing in...">
          Sign in
        </Button>
        <p className="pt-1 text-center text-[13px] leading-relaxed text-muted">
          No account yet? Your school or institution makes it for you and gives you your email and first password.
        </p>
      </form>
    </AuthLayout>
  );
}
