"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { AuthCard } from "@/components/Auth/AuthCard";
import { TextField } from "@/components/common/kit";
import { Alert, Button, PasswordField } from "@/components/common/ui";
import { errorMessage, fieldErrors } from "@/lib/api";
import { signedIn } from "@/redux/features/userSlice";
import { useAppDispatch } from "@/redux/hook";
import { authService } from "@/services/authService";

function LoginForm() {
  const dispatch = useAppDispatch();
  const router = useRouter();
  const next = useSearchParams().get("next");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});

  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        setFields({});
        try {
          const user = await authService.signIn(email.trim(), password);
          dispatch(signedIn(user));
          // only our own pages
          router.replace(next && next.startsWith("/") && !next.startsWith("//") ? next : "/");
        } catch (err) {
          setFields(fieldErrors(err));
          setError(errorMessage(err));
          setBusy(false);
        }
      }}
    >
      {error && <Alert tone="error">{error}</Alert>}
      <TextField label="Email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} error={fields.email} />
      <PasswordField label="Password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} error={fields.password} />
      <div className="flex justify-end">
        <Link href="/forgot-password" className="text-sm font-medium text-brand hover:underline">
          Forgot password?
        </Link>
      </div>
      <Button type="submit" busy={busy} busyLabel="Signing in..." className="w-full">
        Sign in
      </Button>
    </form>
  );
}

export default function LoginPage() {
  return (
    <AuthCard title="Sign in" intro="For EduPercept admins. Students and teachers sign in in the desktop app.">
      <Suspense>
        <LoginForm />
      </Suspense>
    </AuthCard>
  );
}
