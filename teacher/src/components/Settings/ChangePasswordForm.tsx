"use client";

import { useState, type FormEvent } from "react";
import { Alert, Button, Card, PasswordField } from "@/components/common/ui";
import { errorMessage, fieldErrors } from "@/lib/api";
import { authService } from "@/services/authService";

const MIN = 10;

export default function ChangePasswordForm() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{ current?: string; next?: string; confirm?: string }>({});
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found = {
      current: current ? undefined : "Enter your current password.",
      next: next.length < MIN ? `Use at least ${MIN} characters.` : next === current ? "The new password must be different." : undefined,
      confirm: next === confirm ? undefined : "The two passwords are not the same.",
    };
    setErrors(found);
    setMessage(null);
    if (found.current || found.next || found.confirm) return;
    setBusy(true);
    try {
      await authService.changePassword(current, next);
      setCurrent("");
      setNext("");
      setConfirm("");
      setMessage({ tone: "success", text: "Your password is changed." });
    } catch (e) {
      const fields = fieldErrors(e);
      setErrors({ current: fields.currentPassword, next: fields.newPassword });
      setMessage({ tone: "error", text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Change password">
      <form onSubmit={submit} noValidate className="max-w-md space-y-4">
        {message && <Alert tone={message.tone}>{message.text}</Alert>}
        <PasswordField label="Current password" required autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} error={errors.current} />
        <PasswordField
          label="New password"
          required
          autoComplete="new-password"
          placeholder={`At least ${MIN} characters`}
          value={next}
          onChange={(e) => setNext(e.target.value)}
          error={errors.next}
        />
        <PasswordField label="Type it again" required autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} error={errors.confirm} />
        <Button type="submit" busy={busy} busyLabel="Saving...">
          Change password
        </Button>
      </form>
    </Card>
  );
}
