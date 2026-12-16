"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Checkbox, PageHeader, SelectField, Spinner, TextField } from "@/components/common/kit";
import { Alert, Button, Card, PasswordField } from "@/components/common/ui";
import { errorMessage, fieldErrors } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { adminService } from "@/services/adminService";
import type { EmailAccount, ProviderPreset } from "@/types";

const SECURITY_HELP: Record<string, string> = {
  TLS: "TLS: upgrades to encryption when the server offers it (usual for port 587).",
  SSL: "SSL: encrypted from the first byte (port 465).",
  STARTTLS: "STARTTLS: encryption is required (Office365).",
};

/** Add or edit an email account. Passwords are never shown again; leave it empty to keep the saved one. */
export function AccountEditor({ account }: { account?: EmailAccount }) {
  const router = useRouter();
  const { data: list } = useApi(() => adminService.emailAccounts({ page: 1 }));
  const { data: templates } = useApi(adminService.templates);
  const presets: Record<string, ProviderPreset> = list?.presets ?? {};

  const [provider, setProvider] = useState(account?.provider ?? "gmail");
  const [host, setHost] = useState(account?.host ?? "smtp.gmail.com");
  const [port, setPort] = useState(String(account?.port ?? 587));
  const [security, setSecurity] = useState<string>(account?.security ?? "TLS");
  const [fromEmail, setFromEmail] = useState(account?.fromEmail ?? "");
  const [fromName, setFromName] = useState(account?.fromName ?? "EduPercept");
  const [username, setUsername] = useState(account?.username ?? "");
  const [password, setPassword] = useState("");
  const [isActive, setIsActive] = useState(account?.isActive ?? true);
  const [isDefault, setIsDefault] = useState(false);
  const [templateIds, setTemplateIds] = useState<string[] | null>(account ? account.templates.map((t) => t.id) : []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});

  const preset = presets[provider];
  const choose = (p: string) => {
    setProvider(p);
    const next = presets[p];
    if (!next) return;
    if (next.host || next.fixedHost) setHost(next.host);
    setPort(String(next.port));
    setSecurity(next.security);
    setUsername(next.username ?? "");
  };

  const inUse = templates?.types.flatMap((t) => t.templates.filter((x) => x.inUse).map((x) => ({ ...x, group: t.group }))) ?? [];

  const save = async () => {
    setBusy(true);
    setError("");
    setFields({});
    const body: Record<string, unknown> = {
      provider,
      host: host.trim(),
      port: Number(port),
      security,
      fromEmail: fromEmail.trim(),
      fromName: fromName.trim(),
      username: username.trim(),
      isActive,
    };
    try {
      if (account) {
        if (password) body.password = password;
        await adminService.updateEmailAccount(account.id, body);
        if (templateIds) await adminService.setAccountTemplates(account.id, templateIds);
      } else {
        await adminService.createEmailAccount({ ...body, password, isDefault, templateIds: templateIds ?? [] });
      }
      router.push("/emails");
    } catch (err) {
      setFields(fieldErrors(err));
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  if (!list) return <Spinner />;

  return (
    <>
      <PageHeader title={account ? `Edit ${account.fromEmail}` : "Add an email account"} description="EduPercept sends codes and notices from this address." />
      <form
        noValidate
        className="max-w-3xl space-y-6"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {error && <Alert tone="error">{error}</Alert>}
        <Card title="1. Provider">
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField label="Provider" value={provider} onChange={(e) => choose(e.target.value)}>
              {Object.entries(presets).map(([key, p]) => (
                <option key={key} value={key}>
                  {p.label}
                </option>
              ))}
            </SelectField>
            <TextField label="Mail server" required value={host} disabled={preset?.fixedHost} onChange={(e) => setHost(e.target.value)} error={fields.host} />
            <TextField label="Port" required inputMode="numeric" value={port} onChange={(e) => setPort(e.target.value.replace(/\D/g, ""))} error={fields.port} />
            <SelectField label="Security" value={security} onChange={(e) => setSecurity(e.target.value)} hint={SECURITY_HELP[security]}>
              <option value="TLS">TLS</option>
              <option value="SSL">SSL</option>
              <option value="STARTTLS">STARTTLS</option>
            </SelectField>
          </div>
        </Card>
        <Card title="2. Sender">
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label="Email address" type="email" required value={fromEmail} onChange={(e) => setFromEmail(e.target.value)} error={fields.fromEmail} />
            <TextField label="Name people see" required value={fromName} onChange={(e) => setFromName(e.target.value)} error={fields.fromName} />
          </div>
        </Card>
        <Card title="3. Sign-in to the mail server">
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              error={fields.username}
              hint={provider === "sendgrid" ? 'SendGrid uses "apikey".' : "Leave empty to use the email address."}
            />
            <PasswordField
              label={provider === "gmail" ? "App password" : provider === "sendgrid" ? "API key" : "Password"}
              autoComplete="new-password"
              required={!account}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              error={fields.password}
              placeholder={account ? "Leave empty to keep the saved one" : ""}
            />
          </div>
          {provider === "gmail" && <p className="mt-3 text-xs text-subtle">Gmail needs an app password (Google account, Security, 2-Step Verification, App passwords), not the normal password.</p>}
          <p className="mt-3 text-xs text-subtle">The password is stored encrypted and never shown again.</p>
        </Card>
        <Card title="4. Emails to send">
          <p className="mb-3 text-sm text-muted">Choose the emails this account sends. Emails with no account chosen go from the main account.</p>
          {!templates ? (
            <Spinner />
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {inUse.map((t) => (
                <Checkbox
                  key={t.id}
                  label={t.typeName}
                  hint={t.builtIn ? undefined : t.name}
                  checked={templateIds?.includes(t.id) ?? false}
                  onChange={(on) => setTemplateIds((ids) => (on ? [...(ids ?? []), t.id] : (ids ?? []).filter((x) => x !== t.id)))}
                />
              ))}
            </div>
          )}
          <div className="mt-5 space-y-2 border-t border-line-soft pt-4">
            <Checkbox label="Switched on" hint="Switched-off accounts send nothing." checked={isActive} onChange={setIsActive} />
            {!account && <Checkbox label="Make this the main account" hint="The first account is always main." checked={isDefault} onChange={setIsDefault} />}
          </div>
        </Card>
        <div className="flex gap-2">
          <Button type="submit" busy={busy} busyLabel="Saving...">
            {account ? "Save" : "Add account"}
          </Button>
          <Link href="/emails" className="flex h-11 items-center rounded-md border border-line bg-white px-5 text-sm font-medium hover:bg-panel">
            Cancel
          </Link>
        </div>
      </form>
    </>
  );
}
