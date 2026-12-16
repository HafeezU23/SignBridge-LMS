"use client";

import { useState } from "react";
import { PageHeader, pkt } from "@/components/common/kit";
import { Alert, Button, Card, PasswordField } from "@/components/common/ui";
import { ADMIN_SECTIONS } from "@/config/site";
import { errorMessage, fieldErrors } from "@/lib/api";
import { useAppSelector } from "@/redux/hook";
import { authService } from "@/services/authService";

export default function ProfilePage() {
  const user = useAppSelector((s) => s.user.user)!;
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const sections = user.permissions.includes("*") ? "Every section" : user.permissions.map((p) => ADMIN_SECTIONS.find((s) => s.key === p)?.label ?? p).join(", ");

  return (
    <>
      <PageHeader title="My profile" />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Account">
          <dl className="space-y-3 text-sm">
            {[
              ["Name", user.name],
              ["Email", user.email],
              ["Role", user.adminRole === "super" ? "Super admin" : "Admin"],
              ["Sections", sections || "None yet"],
              ["Signed in last", pkt(user.lastLoginAt)],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-subtle">{k}</dt>
                <dd className="font-medium">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>
        <Card title="Change password">
          <form
            noValidate
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setError("");
              setDone("");
              setFields({});
              if (next !== again) {
                setFields({ again: "The two passwords are not the same." });
                return;
              }
              setBusy(true);
              try {
                const res = await authService.changePassword(current, next);
                setDone(res.message);
                setCurrent("");
                setNext("");
                setAgain("");
              } catch (err) {
                setFields(fieldErrors(err));
                setError(errorMessage(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            {error && <Alert tone="error">{error}</Alert>}
            {done && <Alert tone="success">{done}</Alert>}
            <PasswordField label="Current password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} error={fields.currentPassword} />
            <PasswordField label="New password" autoComplete="new-password" required value={next} onChange={(e) => setNext(e.target.value)} error={fields.newPassword} />
            <PasswordField label="New password again" autoComplete="new-password" required value={again} onChange={(e) => setAgain(e.target.value)} error={fields.again} />
            <p className="text-xs text-subtle">At least 10 characters. Other devices are signed out.</p>
            <Button type="submit" busy={busy}>
              Change password
            </Button>
          </form>
        </Card>
      </div>
    </>
  );
}
