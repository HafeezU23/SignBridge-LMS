"use client";

import { CheckCircle2, CheckSquare, PowerOff, RefreshCw, Trash2, Upload } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Badge, Empty, PageHeader, Spinner, pkt } from "@/components/common/kit";
import { Alert, Button, Card } from "@/components/common/ui";
import { errorMessage } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { adminService } from "@/services/adminService";
import type { SignPack } from "@/types";

const STATUS_BADGE: Record<SignPack["status"], { tone: "green" | "amber" | "red"; label: string }> = {
  checking: { tone: "amber", label: "Checking" },
  ready: { tone: "green", label: "Ready" },
  failed: { tone: "red", label: "Failed" },
};

const formatSize = (bytes: number | null) => {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export default function SignPacksPage() {
  const [round, setRound] = useState(0);
  const { data, error, loading } = useApi(() => adminService.signPacks(), String(round));
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const checking = Boolean(data?.packs.some((p) => p.status === "checking"));
  useEffect(() => {
    if (!checking) return;
    const timer = window.setInterval(() => setRound((r) => r + 1), 3000);
    return () => window.clearInterval(timer);
  }, [checking]);

  async function onUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy("upload");
    setNotice(null);
    try {
      const pack = await adminService.uploadSignPack(file);
      setNotice({ tone: "success", text: `Uploaded "${pack.name}". Signs are being checked in the background.` });
      setRound((r) => r + 1);
    } catch (err) {
      setNotice({ tone: "error", text: errorMessage(err) });
    } finally {
      setBusy("");
    }
  }

  async function run(key: string, work: () => Promise<unknown>, done: string) {
    setBusy(key);
    setNotice(null);
    try {
      await work();
      setNotice({ tone: "success", text: done });
      setRound((r) => r + 1);
    } catch (err) {
      setNotice({ tone: "error", text: errorMessage(err) });
    } finally {
      setBusy("");
    }
  }

  return (
    <>
      <PageHeader
        title="Sign library"
        description="Upload .signpack.gz files exported from the Gesture Trainer and choose which pack lessons use."
        actions={
          <div className="flex flex-wrap gap-2">
            <input ref={fileInput} type="file" accept=".gz,.signpack.gz,application/gzip" className="hidden" onChange={onUpload} />
            <Link
              href="/signs/review"
              className="inline-flex h-10 items-center gap-2 rounded-md border border-line bg-white px-3.5 text-sm font-medium text-ink hover:bg-panel"
            >
              <CheckSquare className="h-4 w-4" aria-hidden="true" /> Review teacher signs
            </Link>
            <Button variant="outline" onClick={() => setRound((r) => r + 1)} disabled={loading}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" /> Refresh
            </Button>
            {data?.activePackId && (
              <Button
                variant="outline"
                busy={busy === "off"}
                onClick={() => void run("off", () => adminService.deactivateSignPack(), "Active sign pack switched off. Lesson timelines are rebuilding.")}
              >
                <PowerOff className="h-4 w-4" aria-hidden="true" /> Turn off active pack
              </Button>
            )}
            <Button busy={busy === "upload"} busyLabel="Uploading..." onClick={() => fileInput.current?.click()}>
              <Upload className="h-4 w-4" aria-hidden="true" /> Upload sign pack
            </Button>
          </div>
        }
      />

      <div className="space-y-4">
        {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
        {error && !data && <Alert tone="error">{error}</Alert>}
        {!data ? (
          <Spinner />
        ) : data.packs.length === 0 ? (
          <Card>
            <Empty>No sign packs uploaded yet. Upload a .signpack.gz exported by the Gesture Trainer.</Empty>
          </Card>
        ) : (
          <Card>
            <ul className="divide-y divide-line-soft">
              {data.packs.map((pack) => {
                const st = STATUS_BADGE[pack.status];
                return (
                  <li key={pack.id} className="flex flex-wrap items-center justify-between gap-4 py-4">
                    <div className="min-w-[240px] flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-ink">{pack.name}</span>
                        <span className="font-mono text-xs text-muted">{pack.version}</span>
                        <Badge tone={st.tone}>{st.label}</Badge>
                        {pack.active && <Badge tone="blue">Active</Badge>}
                      </div>
                      <p className="text-xs text-subtle">
                        {pack.language ? `${pack.language.toUpperCase()} · ` : ""}
                        {formatSize(pack.sizeBytes) ? `${formatSize(pack.sizeBytes)} · ` : ""}
                        Added {pkt(pack.createdAt)}
                      </p>
                      {pack.stats && (
                        <p className="text-xs text-muted">
                          {pack.stats.signs.toLocaleString()} signs · {pack.stats.letters} alphabet letters
                          {pack.stats.refused > 0 ? ` · ${pack.stats.refused} skipped` : ""}
                        </p>
                      )}
                      {pack.error && <p className="text-xs text-danger">{pack.error}</p>}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {pack.status === "ready" && !pack.active && (
                        <Button
                          variant="outline"
                          className="h-9 px-3"
                          busy={busy === `act-${pack.id}`}
                          onClick={() => void run(`act-${pack.id}`, () => adminService.activateSignPack(pack.id), `"${pack.name}" is now active. Lesson timelines are rebuilding.`)}
                        >
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Use this pack
                        </Button>
                      )}
                      {!pack.active && (
                        <Button
                          variant="outline"
                          className="h-9 px-3 text-danger hover:border-danger hover:bg-danger-soft"
                          busy={busy === `del-${pack.id}`}
                          onClick={() => void run(`del-${pack.id}`, () => adminService.deleteSignPack(pack.id), `Deleted "${pack.name}".`)}
                          aria-label={`Delete ${pack.name}`}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>
        )}
      </div>
    </>
  );
}
