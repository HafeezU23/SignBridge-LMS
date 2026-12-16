/** First sign-in with the password the admin gave: the person chooses their own before going on. */
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { SignInStep } from "../../../shared/bridge";
import { AuthLayout } from "../components/AuthLayout";
import { Alert, Button, PasswordField } from "../components/ui";
import { friendly } from "../lib/messages";
import { MIN_PASSWORD, newPasswordProblem } from "../lib/validation";

export function NewPassword({ onStep, onBack }: { onStep: (step: SignInStep) => void; onBack: () => void }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => heading.current?.focus(), []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found = newPasswordProblem(password, confirm);
    setErrors(found);
    setMessage(null);
    if (found.password || found.confirm) return;
    setBusy(true);
    const result = await window.epAuth.newPassword(password);
    setBusy(false);
    if (!result.ok) return setMessage(result.fields?.newPassword ?? friendly(result));
    onStep(result.data);
  }

  return (
    <AuthLayout back={{ label: "Back to sign in", onClick: onBack }}>
      <form onSubmit={submit} noValidate className="space-y-5">
        <div>
          <h1 ref={heading} tabIndex={-1} className="text-[22px] font-semibold text-ink outline-none">
            Choose your own password
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            You signed in with the password your institution gave you. Choose a new one that only you know.
          </p>
        </div>
        {message && <Alert tone="error">{message}</Alert>}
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
          Save and continue
        </Button>
      </form>
    </AuthLayout>
  );
}
