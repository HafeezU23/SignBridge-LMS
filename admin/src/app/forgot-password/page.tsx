"use client";

import Link from "next/link";
import { useState } from "react";
import { AuthCard } from "@/components/Auth/AuthCard";
import { TextField } from "@/components/common/kit";
import { Alert, Button, PasswordField } from "@/components/common/ui";
import { errorMessage, fieldErrors } from "@/lib/api";
import { authService } from "@/services/authService";

export default function ForgotPasswordPage() {
  const [step, setStep] = useState<"email" | "code" | "done">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    setFields({});
    try {
      await fn();
    } catch (err) {
      setFields(fieldErrors(err));
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (step === "done") {
    return (
      <AuthCard title="Password changed" intro="Your new password is ready.">
        <Alert tone="success">Your password is changed. Other devices were signed out.</Alert>
        <Link href="/login" className="mt-5 flex h-11 items-center justify-center rounded-md bg-brand text-sm font-medium text-white hover:bg-brand-hover">
          Sign in
        </Link>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Reset your password" intro={step === "email" ? "We email a 6-digit code to your admin address." : `Enter the code we sent to ${email} and choose a new password.`}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (step === "email") {
            void run(async () => {
              const res = await authService.forgot(email.trim());
              setInfo(res.message);
              setStep("code");
            });
          } else {
            if (password !== confirm) {
              setFields({ confirm: "The two passwords are not the same." });
              return;
            }
            void run(async () => {
              await authService.reset(email.trim(), code.trim(), password);
              setStep("done");
            });
          }
        }}
      >
        {error && <Alert tone="error">{error}</Alert>}
        {info && !error && <Alert tone="info">{info}</Alert>}
        {step === "email" ? (
          <TextField label="Email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} error={fields.email} />
        ) : (
          <>
            <TextField
              label="6-digit code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              required
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              error={fields.code}
            />
            <PasswordField label="New password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} error={fields.newPassword} />
            <PasswordField label="New password again" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} error={fields.confirm} />
            <p className="text-xs text-subtle">At least 10 characters.</p>
          </>
        )}
        <Button type="submit" busy={busy} className="w-full">
          {step === "email" ? "Send the code" : "Change password"}
        </Button>
        <p className="text-center text-sm">
          <Link href="/login" className="font-medium text-brand hover:underline">
            Back to sign in
          </Link>
        </p>
      </form>
    </AuthCard>
  );
}
