"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Badge, PageHeader, Spinner } from "@/components/common/kit";
import { Alert, Button } from "@/components/common/ui";
import { EmailTabs } from "@/components/Email/EmailTabs";
import { errorMessage } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { adminService } from "@/services/adminService";
import type { EmailType } from "@/types";

export default function TemplatesPage() {
  const [reload, setReload] = useState(0);
  const { data, error, loading } = useApi(adminService.templates, String(reload));
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState("");

  const use = async (id: string) => {
    setBusy(id);
    try {
      setNotice({ text: (await adminService.useTemplate(id)).message });
      setReload((n) => n + 1);
    } catch (e) {
      setNotice({ text: errorMessage(e), error: true });
    } finally {
      setBusy("");
    }
  };

  const groups = new Map<string, EmailType[]>();
  for (const t of data?.types ?? []) groups.set(t.group, [...(groups.get(t.group) ?? []), t]);

  return (
    <>
      <PageHeader title="Emails" description="Every email EduPercept sends. Each has a built-in text you can change or restore, and you can write your own and choose which one is used." />
      <EmailTabs />
      {notice && (
        <div className="mb-4">
          <Alert tone={notice.error ? "error" : "success"}>{notice.text}</Alert>
        </div>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      {loading && !data ? (
        <Spinner />
      ) : (
        <div className="space-y-8">
          {[...groups].map(([group, types]) => (
            <section key={group}>
              <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-subtle">{group}</h2>
              <ul className="space-y-4">
                {types.map((type) => (
                  <li key={type.key} className="rounded-xl border border-line-soft bg-white p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="max-w-2xl">
                        <h3 className="font-semibold">{type.name}</h3>
                        <p className="text-sm text-muted">{type.description}</p>
                      </div>
                      <Link
                        href={`/emails/templates/new?type=${type.key}`}
                        className="flex h-9 items-center gap-1.5 rounded-md border border-line px-3 text-sm font-medium hover:bg-panel"
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        New template
                      </Link>
                    </div>
                    <ul className="mt-4 divide-y divide-line-soft rounded-lg border border-line-soft">
                      {type.templates.map((t) => (
                        <li key={t.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                          <div className="min-w-0 flex-1">
                            <p className="flex flex-wrap items-center gap-2 font-medium">
                              <Link href={`/emails/templates/${t.id}`} className="text-brand hover:underline">
                                {t.builtIn ? "Built-in" : t.name}
                              </Link>
                              {t.inUse && <Badge tone="green">In use</Badge>}
                              {t.builtIn && t.changed && <Badge tone="amber">Changed</Badge>}
                            </p>
                            <p className="truncate text-xs text-subtle">Subject: {t.subject}</p>
                            <p className="text-xs text-subtle">
                              Sent by: {t.senders.length ? t.senders.map((s) => s.fromEmail).join(", ") + (t.senders.length > 1 ? " (taking turns)" : "") : "the main account"}
                            </p>
                          </div>
                          {!t.inUse && (
                            <Button variant="outline" className="h-9 px-3" busy={busy === t.id} onClick={() => use(t.id)}>
                              Use this
                            </Button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
