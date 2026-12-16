"use client";

import { Send } from "lucide-react";
import { Suspense, useState } from "react";
import { Alert, Button, Card } from "@/components/common/ui";
import { Badge, Checkbox, Dialog, Empty, PageHeader, Pagination, SearchBox, Spinner, Tabs, TextArea, pkt } from "@/components/common/kit";
import { errorMessage } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { useQueryState } from "@/lib/useQueryState";
import { adminService } from "@/services/adminService";
import type { SupportRequestItem } from "@/types";

const STATUS = [
  { value: "open", label: "Open" },
  { value: "closed", label: "Closed" },
  { value: "all", label: "All" },
] as const;

function SupportContent() {
  const query = useQueryState();
  const status = query.get("status", "open");
  const q = query.get("q");
  const page = Number(query.get("page", "1")) || 1;
  const [round, setRound] = useState(0);
  const { data, error, loading } = useApi(() => adminService.supportRequests({ status, q, page }), `${query.key}:${round}`);
  const [selected, setSelected] = useState<SupportRequestItem | null>(null);
  const [reply, setReply] = useState("");
  const [closeAfter, setCloseAfter] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  async function sendReply(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await adminService.replySupport(selected.id, { message: reply.trim(), close: closeAfter });
      if (res.data) setSelected(res.data.item);
      setReply("");
      setNotice({
        tone: "success",
        text: res.data?.emailed ? "Reply emailed and sent to the person's notification bell." : "Reply saved and sent to the notification bell (email could not be sent).",
      });
      setRound((r) => r + 1);
    } catch (err) {
      setNotice({ tone: "error", text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  async function toggleStatus(item: SupportRequestItem) {
    setBusy(true);
    setNotice(null);
    try {
      const next = item.status === "open" ? "closed" : "open";
      const updated = await adminService.setSupportStatus(item.id, next);
      setSelected(updated);
      setRound((r) => r + 1);
    } catch (err) {
      setNotice({ tone: "error", text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Help Center messages"
        description="Questions and issue reports from students and teachers. Replies are emailed and shown in their notification bell."
      />

      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Tabs
            label="Message status"
            value={status as (typeof STATUS)[number]["value"]}
            options={[
              { value: "open", label: `Open${data ? ` (${data.counts.open})` : ""}` },
              { value: "closed", label: `Closed${data ? ` (${data.counts.closed})` : ""}` },
              { value: "all", label: "All" },
            ]}
            onChange={(v) => query.set({ status: v, page: undefined })}
          />
          <SearchBox value={q} onSearch={(next) => query.set({ q: next || undefined, page: undefined })} placeholder="Search reference, name or subject..." />
        </div>

        {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
        {error && !data && <Alert tone="error">{error}</Alert>}

        {loading && !data ? (
          <Spinner />
        ) : data && data.items.length === 0 ? (
          <Card>
            <Empty>No Help Center messages here.</Empty>
          </Card>
        ) : (
          <Card>
            <ul className="divide-y divide-line-soft">
              {data?.items.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-4 text-sm">
                  <div className="min-w-[240px] flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-brand">{m.reference}</span>
                      <span className="font-semibold text-ink">{m.subject}</span>
                      <Badge tone={m.status === "open" ? "amber" : "green"}>{m.status === "open" ? "Open" : "Closed"}</Badge>
                    </div>
                    <p className="text-xs text-muted">
                      {m.name} ({m.role}) · {m.email} · {m.topicLabel} · {pkt(m.createdAt)}
                    </p>
                  </div>
                  <Button variant="outline" className="h-9 px-3" onClick={() => setSelected(m)}>
                    Open ({m.replies.length})
                  </Button>
                </li>
              ))}
            </ul>
            {data && <Pagination {...data} hrefFor={(p) => query.hrefWith({ page: p })} />}
          </Card>
        )}
      </div>

      <Dialog open={Boolean(selected)} onClose={() => setSelected(null)} title={selected ? `${selected.reference}: ${selected.subject}` : "Message"} wide>
        {selected && (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
              <span>
                From <strong>{selected.name}</strong> ({selected.role}) · {selected.email} · {selected.topicLabel}
              </span>
              <Button variant="outline" className="h-8 px-3" busy={busy} onClick={() => void toggleStatus(selected)}>
                {selected.status === "open" ? "Close message" : "Reopen message"}
              </Button>
            </div>
            <div className="rounded-lg bg-panel p-4 whitespace-pre-line text-ink">{selected.message}</div>

            {selected.replies.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-subtle uppercase">Replies</p>
                {selected.replies.map((r, i) => (
                  <div key={i} className="rounded-lg border border-line-soft p-3">
                    <p className="text-xs font-semibold text-brand">
                      {r.adminName || "EduPercept team"} · {pkt(r.sentAt)}
                    </p>
                    <p className="mt-1 whitespace-pre-line text-ink">{r.message}</p>
                  </div>
                ))}
              </div>
            )}

            <form onSubmit={sendReply} className="space-y-3 border-t border-line-soft pt-4">
              <TextArea label="Write a reply" required minLength={2} maxLength={5000} value={reply} onChange={(e) => setReply(e.target.value)} />
              <Checkbox label="Close message after sending reply" checked={closeAfter} onChange={setCloseAfter} />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setSelected(null)}>
                  Done
                </Button>
                <Button type="submit" busy={busy} busyLabel="Sending...">
                  <Send className="h-4 w-4" aria-hidden="true" /> Send reply
                </Button>
              </div>
            </form>
          </div>
        )}
      </Dialog>
    </>
  );
}

export default function SupportPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <SupportContent />
    </Suspense>
  );
}
