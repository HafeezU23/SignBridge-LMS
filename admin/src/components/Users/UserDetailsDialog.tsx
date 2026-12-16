"use client";

import { RefreshCw } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Badge, Dialog, Spinner, TextArea, TextField, makePassword, pkt, statusBadge } from "@/components/common/kit";
import { Alert, Button } from "@/components/common/ui";
import { NEED_LABELS } from "@/config/site";
import { errorMessage, fieldErrors } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { adminService } from "@/services/adminService";

type Mode = "view" | "warn" | "suspend" | "restore" | "credentials" | "delete";

export function UserDetailsDialog({ id, onClose, onChanged }: { id: string | null; onClose: () => void; onChanged: () => void }) {
  const [version, setVersion] = useState(0);
  const { data: user, error: loadError } = useApi(() => (id ? adminService.user(id) : Promise.resolve(null)), `${id}:${version}`);
  const [mode, setMode] = useState<Mode>("view");
  const [reason, setReason] = useState("");
  const [email, setEmail] = useState("");
  const [deleted, setDeleted] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});

  const reset = (next: Mode = "view") => {
    setMode(next);
    setReason("");
    setEmail("");
    setPassword(next === "credentials" ? makePassword() : "");
    setError("");
    setFields({});
  };
  const close = () => {
    reset();
    setNotice("");
    setDeleted("");
    onClose();
  };

  const submit = async () => {
    if (!id) return;
    setBusy(true);
    setError("");
    setFields({});
    try {
      if (mode === "delete") {
        const res = await adminService.deleteUser(id, { reason: reason.trim(), confirmEmail: email.trim().toLowerCase() });
        reset();
        setDeleted(res.message);
        onChanged();
        return;
      }
      const res =
        mode === "credentials"
          ? await adminService.credentials(id, { email: email.trim() || undefined, password: password || undefined, reason: reason.trim() })
          : await adminService.moderate(id, mode as "warn" | "suspend" | "restore", reason.trim());
      setNotice(mode === "credentials" && password ? `${res.message} New password: ${password}` : res.message);
      reset();
      setVersion((v) => v + 1);
      onChanged();
    } catch (err) {
      setFields(fieldErrors(err));
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const ACTION_TEXT: Record<Exclude<Mode, "view">, { title: string; button: string; help: string }> = {
    warn: { title: "Add a warning", button: "Send warning", help: "They get an email with your reason. The account keeps working." },
    suspend: { title: "Suspend the account", button: "Suspend", help: "They are signed out at once and cannot sign in. They get an email with your reason." },
    restore: { title: "Make the account active again", button: "Restore", help: "They can sign in again. They get an email with your message." },
    credentials: {
      title: "Change sign-in details",
      button: "Change details",
      help: "Their courses and progress stay. They are signed out everywhere, confirm the email with a code, and choose their own password at the next sign-in. The new password is never emailed: give it to them yourself.",
    },
    delete: {
      title: "Delete the account",
      button: "Delete for good",
      help: "They are signed out at once and emailed your reason. This cannot be undone.",
    },
  };

  if (deleted) {
    return (
      <Dialog open={Boolean(id)} onClose={close} title="Account deleted">
        <div className="space-y-4">
          <Alert tone="success">{deleted}</Alert>
          <div className="flex justify-end">
            <Button onClick={close}>Close</Button>
          </div>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog open={Boolean(id)} onClose={close} title={user?.name ?? "Account"} wide>
      {loadError && <Alert tone="error">{loadError}</Alert>}
      {!user ? (
        !loadError && <Spinner />
      ) : (
        <div className="space-y-5">
          {notice && <Alert tone="success">{notice}</Alert>}
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            {[
              ["Email", user.email],
              ["Role", user.role === "student" ? "Student" : "Teacher"],
              ["Status", statusBadge(user.status)],
              ["Signed in last", pkt(user.lastLoginAt)],
              ["Account made", pkt(user.createdAt)],
              ["First sign-in", user.firstSignInPending ? <Badge tone="amber">Not yet (default password)</Badge> : <Badge tone="green">Done</Badge>],
              user.role === "student"
                ? ["Learning needs", user.disability.map((d) => NEED_LABELS[d] ?? d).join(", ")]
                : ["School or organisation", user.institution ?? "Not given"],
              ["Computer", user.device ? `${user.device.label} (last used ${pkt(user.device.lastUsedAt)})` : "None yet"],
            ].map(([k, v]) => (
              <div key={String(k)}>
                <dt className="text-xs text-subtle">{k}</dt>
                <dd className="mt-0.5 font-medium">{v}</dd>
              </div>
            ))}
          </dl>
          {user.suspensionReason && user.status === "suspended" && <Alert tone="error">Suspended: {user.suspensionReason}</Alert>}
          {user.warnings.length > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-semibold">Warnings</h3>
              <ul className="space-y-2 text-sm">
                {user.warnings.map((w) => (
                  <li key={w.at} className="rounded-md bg-[#fffaeb] px-3 py-2">
                    {w.reason} <span className="text-xs text-subtle">({pkt(w.at)})</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {mode === "view" ? (
            <div className="flex flex-wrap gap-2 border-t border-line-soft pt-5">
              <Button variant="outline" onClick={() => reset("warn")}>
                Add a warning
              </Button>
              {user.status === "suspended" ? (
                <Button variant="outline" onClick={() => reset("restore")}>
                  Restore
                </Button>
              ) : (
                <Button variant="outline" onClick={() => reset("suspend")}>
                  Suspend
                </Button>
              )}
              <Button variant="outline" onClick={() => reset("credentials")}>
                Change sign-in details
              </Button>
              {user.role === "teacher" && user.owns.courses > 0 && (
                <Link href={`/courses?q=${encodeURIComponent(user.email)}`} className="flex h-11 items-center rounded-md px-3 text-sm font-medium text-brand hover:underline">
                  See their courses
                </Link>
              )}
              <button
                type="button"
                onClick={() => reset("delete")}
                className="ml-auto flex h-11 items-center gap-2 rounded-md border border-danger/40 px-4 text-sm font-medium text-danger hover:bg-danger-soft"
              >
                Delete account
              </button>
            </div>
          ) : (
            <form
              noValidate
              className="space-y-4 border-t border-line-soft pt-5"
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
            >
              <h3 className="text-base font-semibold">{ACTION_TEXT[mode].title}</h3>
              <p className="text-sm text-muted">{ACTION_TEXT[mode].help}</p>
              {error && <Alert tone="error">{error}</Alert>}
              {mode === "delete" && (
                <>
                  <Alert tone="error">
                    {user.role === "teacher"
                      ? user.owns.courses
                        ? `Their ${user.owns.courses} course${user.owns.courses === 1 ? "" : "s"} go too, with every lesson, file and student place in them.`
                        : "They have no courses."
                      : user.owns.enrolments
                        ? `Their place and progress in ${user.owns.enrolments} course${user.owns.enrolments === 1 ? "" : "s"} go too, and their certificates stop being valid.`
                        : "They have not joined any course."}
                  </Alert>
                  <TextField
                    label={`Type ${user.email} to confirm`}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    error={fields.confirmEmail}
                    autoComplete="off"
                  />
                </>
              )}
              {mode === "credentials" && (
                <>
                  <TextField label="New email (leave empty to keep)" type="email" value={email} onChange={(e) => setEmail(e.target.value)} error={fields.email} />
                  <div>
                    <TextField label="New default password (leave empty to keep)" value={password} onChange={(e) => setPassword(e.target.value)} error={fields.password} className="font-mono" />
                    <button type="button" onClick={() => setPassword(makePassword())} className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline">
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      Make a new password
                    </button>
                  </div>
                </>
              )}
              <TextArea label={mode === "restore" ? "Message to them" : "Reason (they see it)"} required value={reason} onChange={(e) => setReason(e.target.value)} error={fields.reason} maxLength={1000} />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => reset()}>
                  Cancel
                </Button>
                {mode === "delete" ? (
                  <button
                    type="submit"
                    disabled={busy || email.trim().toLowerCase() !== user.email}
                    className="flex h-11 items-center rounded-md bg-danger px-5 text-sm font-medium text-white disabled:opacity-50"
                  >
                    {busy ? "Deleting..." : ACTION_TEXT.delete.button}
                  </button>
                ) : (
                  <Button type="submit" busy={busy}>
                    {ACTION_TEXT[mode].button}
                  </Button>
                )}
              </div>
            </form>
          )}
        </div>
      )}
    </Dialog>
  );
}
