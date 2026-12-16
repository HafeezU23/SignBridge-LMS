"use client";

import { Copy, RefreshCw } from "lucide-react";
import { useState } from "react";
import { Checkbox, Dialog, TextField, makePassword } from "@/components/common/kit";
import { Alert, Button } from "@/components/common/ui";
import { NEED_LABELS } from "@/config/site";
import { errorMessage, fieldErrors } from "@/lib/api";
import { adminService } from "@/services/adminService";
import type { ManagedRole } from "@/types";

const NEEDS = ["deaf", "hard_of_hearing", "blind", "speech_impaired"] as const;

/** Moodle style: the admin makes a ready account with a default password and hands it over; the person picks their own at first sign-in. */
export function CreateUserDialog({ role, open, onClose, onCreated }: { role: ManagedRole; open: boolean; onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState(() => makePassword());
  const [needs, setNeeds] = useState<string[]>([]);
  const [institution, setInstitution] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [done, setDone] = useState<{ name: string; email: string; password: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const close = () => {
    setName("");
    setEmail("");
    setPassword(makePassword());
    setNeeds([]);
    setInstitution("");
    setError("");
    setFields({});
    setDone(null);
    setCopied(false);
    onClose();
  };
  const word = role === "student" ? "student" : "teacher";

  return (
    <Dialog open={open} onClose={close} title={done ? "Account ready" : `Add a ${word}`}>
      {done ? (
        <div className="space-y-4">
          <Alert tone="success">
            The account is ready. Give these details to {done.name} yourself; they are not emailed. At the first sign-in in the desktop app, they confirm their computer with an emailed code and choose their own password.
          </Alert>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-lg bg-panel p-4 text-sm">
            <dt className="text-muted">Email</dt>
            <dd className="font-medium">{done.email}</dd>
            <dt className="text-muted">Password</dt>
            <dd className="font-mono font-medium">{done.password}</dd>
          </dl>
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={async () => {
                await navigator.clipboard.writeText(`Email: ${done.email}\nPassword: ${done.password}`);
                setCopied(true);
              }}
            >
              <Copy className="h-4 w-4" aria-hidden="true" />
              {copied ? "Copied" : "Copy both"}
            </Button>
            <Button onClick={close}>Done</Button>
          </div>
        </div>
      ) : (
        <form
          noValidate
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError("");
            setFields({});
            try {
              await adminService.createUser({
                role,
                name: name.trim(),
                email: email.trim(),
                password,
                ...(role === "student" ? { disability: needs.length ? needs : ["none"] } : { institution: institution.trim() }),
              });
              setDone({ name: name.trim(), email: email.trim().toLowerCase(), password });
              onCreated();
            } catch (err) {
              setFields(fieldErrors(err));
              setError(errorMessage(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          {error && <Alert tone="error">{error}</Alert>}
          <TextField label="Full name" required value={name} onChange={(e) => setName(e.target.value)} error={fields.name} />
          <TextField label="Email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} error={fields.email} />
          <div>
            <TextField
              label="Default password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              error={fields.password}
              className="font-mono"
              hint="At least 10 characters. They must change it at the first sign-in."
            />
            <button type="button" onClick={() => setPassword(makePassword())} className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline">
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Make a new password
            </button>
          </div>
          {role === "student" ? (
            <fieldset className="space-y-2">
              <legend className="mb-1.5 text-[13px] font-medium">Learning needs</legend>
              <p className="text-xs text-subtle">These switch on the right tools (captions, signs, text size, voice). Leave all empty for none.</p>
              {NEEDS.map((n) => (
                <Checkbox key={n} label={NEED_LABELS[n]!} checked={needs.includes(n)} onChange={(on) => setNeeds((s) => (on ? [...s, n] : s.filter((x) => x !== n)))} />
              ))}
              {fields.disability && <p className="text-[13px] text-danger">{fields.disability}</p>}
            </fieldset>
          ) : (
            <TextField label="School, college or organisation" required value={institution} onChange={(e) => setInstitution(e.target.value)} error={fields.institution} />
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" busy={busy} busyLabel="Adding...">
              Add {word}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
