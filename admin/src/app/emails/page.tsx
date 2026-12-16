"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { Suspense, useState } from "react";
import { Badge, Dialog, Empty, PageHeader, Pagination, SearchBox, Spinner, TextField, pkt } from "@/components/common/kit";
import { Alert, Button } from "@/components/common/ui";
import { EmailTabs } from "@/components/Email/EmailTabs";
import { errorMessage, fieldErrors } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { useQueryState } from "@/lib/useQueryState";
import { useAppSelector } from "@/redux/hook";
import { adminService } from "@/services/adminService";
import type { EmailAccount } from "@/types";

function TestDialog({ account, onClose, onDone }: { account: EmailAccount | null; onClose: () => void; onDone: () => void }) {
  const me = useAppSelector((s) => s.user.user)!;
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [field, setField] = useState("");
  const close = () => {
    setTo("");
    setResult(null);
    setField("");
    onClose();
  };
  return (
    <Dialog open={Boolean(account)} onClose={close} title="Send a test email">
      {account && (
        <form
          noValidate
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setResult(null);
            setField("");
            try {
              const res = await adminService.testAccount(account.id, (to || me.email).trim());
              setResult({ ok: Boolean(res.data?.sent), text: res.data?.sent ? res.message : `${res.message} ${res.data?.message ?? ""}` });
              onDone();
            } catch (err) {
              setField(fieldErrors(err).to ?? "");
              setResult({ ok: false, text: errorMessage(err) });
            } finally {
              setBusy(false);
            }
          }}
        >
          <p className="text-sm text-muted">Sends one short email with {account.fromEmail} and shows the mail server&apos;s answer.</p>
          {result && <Alert tone={result.ok ? "success" : "error"}>{result.text}</Alert>}
          <TextField label="Send to" type="email" placeholder={me.email} value={to} onChange={(e) => setTo(e.target.value)} error={field} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={close}>
              Close
            </Button>
            <Button type="submit" busy={busy} busyLabel="Sending...">
              Send test
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

function AccountCard({ a, onTest, onChanged }: { a: EmailAccount; onTest: () => void; onChanged: (message: string, error?: boolean) => void }) {
  const [busy, setBusy] = useState("");
  const [confirming, setConfirming] = useState(false);
  const run = async (name: string, fn: () => Promise<{ message: string }>) => {
    setBusy(name);
    try {
      onChanged((await fn()).message);
    } catch (err) {
      onChanged(errorMessage(err), true);
    } finally {
      setBusy("");
    }
  };
  return (
    <li className="flex flex-col rounded-xl border border-line-soft bg-white p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-semibold">{a.fromEmail}</p>
          <p className="text-sm text-subtle">
            {a.fromName} · {a.providerLabel}
          </p>
        </div>
        <span className="flex shrink-0 flex-wrap justify-end gap-1.5">
          {a.isDefault && <Badge tone="blue">Main</Badge>}
          {a.isActive ? <Badge tone="green">On</Badge> : <Badge tone="grey">Off</Badge>}
        </span>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-xs text-subtle">Server</dt>
          <dd className="truncate">
            {a.host}:{a.port} ({a.security})
          </dd>
        </div>
        <div>
          <dt className="text-xs text-subtle">Sent</dt>
          <dd>
            {a.sentCount.toLocaleString()} · last {pkt(a.lastSentAt)}
          </dd>
        </div>
      </dl>
      <p className="mt-3 text-sm text-muted">
        {a.templates.length ? `Sends: ${a.templates.map((t) => t.name).join(", ")}` : a.isDefault ? "Sends every email no other account was chosen for." : "Not chosen for any email yet."}
      </p>
      {a.lastError && (
        <div className="mt-3">
          <Alert tone="error">
            Last problem ({pkt(a.lastErrorAt)}): {a.lastError}
          </Alert>
        </div>
      )}
      <div className="mt-auto flex flex-wrap gap-2 pt-4">
        <Link href={`/emails/accounts/${a.id}`} className="flex h-9 items-center rounded-md border border-line px-3 text-sm font-medium hover:bg-panel">
          Edit
        </Link>
        <Button variant="outline" className="h-9 px-3" onClick={onTest}>
          Test
        </Button>
        {!a.isDefault && (
          <Button variant="outline" className="h-9 px-3" busy={busy === "main"} onClick={() => run("main", () => adminService.makeMainAccount(a.id))}>
            Make main
          </Button>
        )}
        <Button variant="outline" className="h-9 px-3" busy={busy === "toggle"} onClick={() => run("toggle", () => adminService.updateEmailAccount(a.id, { isActive: !a.isActive }))}>
          {a.isActive ? "Switch off" : "Switch on"}
        </Button>
        {confirming ? (
          <span className="flex items-center gap-2">
            <Button className="h-9 bg-danger px-3 hover:bg-danger/90" busy={busy === "delete"} onClick={() => run("delete", () => adminService.deleteEmailAccount(a.id))}>
              Yes, delete
            </Button>
            <Button variant="outline" className="h-9 px-3" onClick={() => setConfirming(false)}>
              Keep
            </Button>
          </span>
        ) : (
          <Button variant="outline" className="h-9 px-3 text-danger" onClick={() => setConfirming(true)}>
            Delete
          </Button>
        )}
      </div>
    </li>
  );
}

function Accounts() {
  const query = useQueryState();
  const q = query.get("q");
  const page = Number(query.get("page", "1")) || 1;
  const [reload, setReload] = useState(0);
  const { data, error, loading } = useApi(() => adminService.emailAccounts({ q, page }), `${query.key}:${reload}`);
  const [testing, setTesting] = useState<EmailAccount | null>(null);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);

  return (
    <>
      <PageHeader
        title="Emails"
        description="The accounts EduPercept sends email from, and the text of every email."
        actions={
          <Link href="/emails/accounts/new" className="flex h-11 items-center gap-2 rounded-md bg-brand px-5 text-sm font-medium text-white hover:bg-brand-hover">
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add email account
          </Link>
        }
      />
      <EmailTabs />
      {data && (
        <p className="mb-4 text-sm text-muted">
          {data.total === 0
            ? data.envFallback
              ? `No accounts yet: emails go from ${data.envFallback.fromEmail} (backend .env).`
              : "No accounts yet and none in the backend .env: emails cannot be sent. Add one."
            : `${data.total} account${data.total === 1 ? "" : "s"}. The main account sends every email no other account was chosen for; two or more accounts on one email take turns.`}
        </p>
      )}
      <div className="mb-4">
        <SearchBox value={q} onSearch={(t) => query.set({ q: t || undefined })} placeholder="Search by address, name or server" />
      </div>
      {notice && (
        <div className="mb-4">
          <Alert tone={notice.error ? "error" : "success"}>{notice.text}</Alert>
        </div>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      {loading && !data ? (
        <Spinner />
      ) : data && !data.accounts.length ? (
        <Empty>{q ? "No accounts match." : "No email accounts yet."}</Empty>
      ) : data ? (
        <ul className="grid gap-4 lg:grid-cols-2">
          {data.accounts.map((a) => (
            <AccountCard
              key={a.id}
              a={a}
              onTest={() => setTesting(a)}
              onChanged={(text, isError) => {
                setNotice({ text, error: isError });
                setReload((n) => n + 1);
              }}
            />
          ))}
        </ul>
      ) : null}
      {data && <Pagination page={data.page} pageSize={data.pageSize} totalPages={data.totalPages} total={data.matching} hrefFor={(p) => query.hrefWith({ page: p })} />}
      <TestDialog account={testing} onClose={() => setTesting(null)} onDone={() => setReload((n) => n + 1)} />
    </>
  );
}

export default function EmailsPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Accounts />
    </Suspense>
  );
}
