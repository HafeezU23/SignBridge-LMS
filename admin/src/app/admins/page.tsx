"use client";

import { Plus, RefreshCw } from "lucide-react";
import { Suspense, useState } from "react";
import { Badge, Checkbox, Dialog, Empty, PageHeader, Pagination, SearchBox, Spinner, TextArea, TextField, makePassword, pkt, statusBadge } from "@/components/common/kit";
import { Alert, Button } from "@/components/common/ui";
import { ADMIN_SECTIONS } from "@/config/site";
import { errorMessage, fieldErrors } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { useQueryState } from "@/lib/useQueryState";
import { useAppSelector } from "@/redux/hook";
import { adminService } from "@/services/adminService";
import type { AdminRow } from "@/types";

function SectionPicker({ value, onChange, error }: { value: string[]; onChange: (v: string[]) => void; error?: string }) {
  const full = value.includes("full_access");
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1.5 text-[13px] font-medium">Sections this admin can open</legend>
      {ADMIN_SECTIONS.map((s) => (
        <Checkbox
          key={s.key}
          label={s.label}
          disabled={full && s.key !== "full_access"}
          checked={value.includes(s.key) || (full && s.key !== "full_access")}
          onChange={(on) => onChange(on ? (s.key === "full_access" ? ["full_access"] : [...value, s.key]) : value.filter((x) => x !== s.key))}
        />
      ))}
      {error && <p className="text-[13px] text-danger">{error}</p>}
    </fieldset>
  );
}

function AddAdmin({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState(() => makePassword());
  const [sections, setSections] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [done, setDone] = useState<string>("");
  const close = () => {
    setName("");
    setEmail("");
    setPassword(makePassword());
    setSections([]);
    setError("");
    setFields({});
    setDone("");
    onClose();
  };
  return (
    <Dialog open={open} onClose={close} title={done ? "Admin added" : "Add an admin"}>
      {done ? (
        <div className="space-y-4">
          <Alert tone="success">{done}</Alert>
          <p className="text-sm">
            Password to give them: <span className="font-mono font-medium">{password}</span>
          </p>
          <Button onClick={close}>Done</Button>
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
              const res = await adminService.createAdmin({ name: name.trim(), email: email.trim(), password, permissions: sections });
              setDone(`${res.message} They can sign in on this website; the password is not emailed.`);
              onDone();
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
            <TextField label="Password" required value={password} onChange={(e) => setPassword(e.target.value)} error={fields.password} className="font-mono" />
            <button type="button" onClick={() => setPassword(makePassword())} className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline">
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Make a new password
            </button>
          </div>
          <SectionPicker value={sections} onChange={setSections} error={fields.permissions} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" busy={busy}>
              Add admin
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

function EditAdmin({ admin, onClose, onDone }: { admin: AdminRow | null; onClose: () => void; onDone: () => void }) {
  const [sections, setSections] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  if (admin && loadedFor !== admin.id) {
    setLoadedFor(admin.id);
    setSections(admin.permissions);
    setReason("");
    setError("");
  }
  const run = async (body: Parameters<typeof adminService.updateAdmin>[1]) => {
    setBusy(true);
    setError("");
    try {
      await adminService.updateAdmin(admin!.id, body);
      onDone();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const suspended = admin?.status === "suspended";
  return (
    <Dialog open={Boolean(admin)} onClose={onClose} title={admin?.name ?? "Admin"}>
      {admin && (
        <div className="space-y-5">
          {error && <Alert tone="error">{error}</Alert>}
          <SectionPicker value={sections} onChange={setSections} />
          <Button busy={busy} onClick={() => run({ action: "permissions", permissions: sections })}>
            Save sections
          </Button>
          <div className="space-y-3 border-t border-line-soft pt-5">
            <h3 className="text-sm font-semibold">{suspended ? "Make this admin active again" : "Suspend this admin"}</h3>
            <p className="text-sm text-muted">{suspended ? "They can sign in again." : "They are signed out at once and cannot sign in."} They get an email with your reason.</p>
            <TextArea label="Reason" required value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} />
            <Button variant="outline" busy={busy} disabled={reason.trim().length < 3} onClick={() => run({ action: suspended ? "restore" : "suspend", reason: reason.trim() })}>
              {suspended ? "Restore" : "Suspend"}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

function AdminsList() {
  const me = useAppSelector((s) => s.user.user)!;
  const query = useQueryState();
  const q = query.get("q");
  const page = Number(query.get("page", "1")) || 1;
  const [reload, setReload] = useState(0);
  const { data, error, loading } = useApi(() => adminService.admins({ q, page }), `${query.key}:${reload}`);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<AdminRow | null>(null);
  const label = (p: string) => ADMIN_SECTIONS.find((s) => s.key === p)?.label ?? p;

  return (
    <>
      <PageHeader
        title="Admins"
        description="Only the super admin sees this page. Each admin opens only the sections given here."
        actions={
          <Button onClick={() => setAdding(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add admin
          </Button>
        }
      />
      <div className="mb-4">
        <SearchBox value={q} onSearch={(t) => query.set({ q: t || undefined })} placeholder="Search admins by name or email" />
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {loading && !data ? (
        <Spinner />
      ) : data && !data.items.length ? (
        <Empty>No admins match.</Empty>
      ) : data ? (
        <ul className="grid gap-4 md:grid-cols-2">
          {data.items.map((a) => (
            <li key={a.id} className="rounded-xl border border-line-soft bg-white p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold">{a.name}</p>
                  <p className="text-sm text-subtle">{a.email}</p>
                </div>
                <span className="flex gap-1.5">
                  {a.adminRole === "super" ? <Badge tone="blue">Super admin</Badge> : statusBadge(a.status)}
                </span>
              </div>
              <p className="mt-3 text-sm text-muted">
                {a.adminRole === "super" ? "Every section" : a.permissions.length ? a.permissions.map(label).join(", ") : "No sections yet"}
              </p>
              <p className="mt-2 text-xs text-subtle">Signed in last: {pkt(a.lastLoginAt)}</p>
              {a.adminRole !== "super" && a.id !== me.id && (
                <Button variant="outline" className="mt-4 h-9" onClick={() => setEditing(a)}>
                  Change
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {data && <Pagination {...data} hrefFor={(p) => query.hrefWith({ page: p })} />}
      <AddAdmin open={adding} onClose={() => setAdding(false)} onDone={() => setReload((n) => n + 1)} />
      <EditAdmin admin={editing} onClose={() => setEditing(null)} onDone={() => setReload((n) => n + 1)} />
    </>
  );
}

export default function AdminsPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <AdminsList />
    </Suspense>
  );
}
