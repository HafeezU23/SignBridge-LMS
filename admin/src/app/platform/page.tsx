"use client";

/** Platform settings: upload limits, system checks, and the processing jobs (lesson videos) with retry. */
import { RefreshCw, RotateCcw } from "lucide-react";
import { Suspense, useEffect, useState } from "react";
import { Badge, Empty, PageHeader, Pagination, Spinner, Tabs, TextField, timeAgo } from "@/components/common/kit";
import { Alert, Button, Card } from "@/components/common/ui";
import { errorMessage, fieldErrors } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { useQueryState } from "@/lib/useQueryState";
import { adminService } from "@/services/adminService";
import type { PlatformJob } from "@/types";

const STATUS = [
  { value: "all", label: "All" },
  { value: "pending", label: "Waiting" },
  { value: "processing", label: "Running" },
  { value: "failed", label: "Failed" },
  { value: "done", label: "Done" },
] as const;
const STATUS_BADGE: Record<PlatformJob["status"], { tone: "green" | "blue" | "amber" | "red"; label: string }> = {
  pending: { tone: "amber", label: "Waiting" },
  processing: { tone: "blue", label: "Running" },
  done: { tone: "green", label: "Done" },
  failed: { tone: "red", label: "Failed" },
};
const JOB_NAMES: Record<string, string> = {
  "lessons.process_video": "Prepare lesson video & captions",
  "courses.extract_document": "Extract document text",
  "signs.import_pack": "Import sign pack",
  "signs.build_timeline": "Build lesson sign timeline",
};

function Check({ ok, label, okText, badText }: { ok: boolean; label: string; okText: string; badText: string }) {
  return (
    <li className="flex items-start justify-between gap-4 py-2.5 text-sm">
      <span>
        <span className="font-medium text-ink">{label}</span>
        <span className="block text-xs text-subtle">{ok ? okText : badText}</span>
      </span>
      <Badge tone={ok ? "green" : "red"}>{ok ? "Working" : "Not set up"}</Badge>
    </li>
  );
}

function SettingsCard() {
  const [round, setRound] = useState(0);
  const { data, error } = useApi(() => adminService.platform(), String(round));
  const [upload, setUpload] = useState("");
  const [material, setMaterial] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!data) return;
    setUpload(String(data.settings.maxUploadMB));
    setMaterial(String(data.settings.maxMaterialMB));
  }, [data]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    setFields({});
    try {
      await adminService.savePlatform({ maxUploadMB: Number(upload), maxMaterialMB: Number(material) });
      setNotice({ tone: "success", text: "Saved. New uploads use these limits." });
      setRound((r) => r + 1);
    } catch (err) {
      setFields(fieldErrors(err));
      setNotice({ tone: "error", text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  if (error && !data) return <Alert tone="error">{error}</Alert>;
  if (!data) return <Spinner />;
  const { system, jobs } = data;

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card title="Upload limits">
        <form onSubmit={save} className="space-y-4">
          {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
          <TextField label="Largest lesson video (MB)" hint="From 10 to 5000. 1024 MB is about one hour of HD video." type="number" min={10} max={5000} required value={upload} onChange={(e) => setUpload(e.target.value)} error={fields.maxUploadMB} />
          <TextField label="Largest course file (MB)" hint="From 1 to 500. PDFs, slides, documents and other course files." type="number" min={1} max={500} required value={material} onChange={(e) => setMaterial(e.target.value)} error={fields.maxMaterialMB} />
          <Button type="submit" busy={busy} busyLabel="Saving...">
            Save limits
          </Button>
        </form>
      </Card>
      <Card title="System checks">
        <ul className="divide-y divide-line-soft">
          <Check ok={system.storage} label="File storage" okText="Videos and course files are stored in the private bucket." badText="Storage keys are missing on the server." />
          <Check ok={system.videoKey} label="Video encryption key" okText="Lesson videos are encrypted before students can watch them." badText="VIDEO_KEY_MASTER_KEY is missing, so teachers cannot add videos." />
          <Check ok={system.workerRunning} label="Background worker" okText="The server prepares videos, captions, signs and documents." badText="The worker is off on this server (RUN_WORKER=false), so jobs wait." />
          <Check ok={system.groqStt} label="Speech-to-text (Groq Whisper)" okText="Captions are generated automatically from lesson audio." badText="GROQ_API_KEY is not set; sample captions are used in development." />
          <Check ok={system.geminiOcr} label="Scanned PDF OCR (Gemini)" okText="Scanned PDFs without text layers are read with OCR." badText="GEMINI_API_KEY is not set; scanned PDFs wait for OCR." />
        </ul>
        <p className="mt-3 text-sm text-muted">
          Waiting {jobs.waiting} · running {jobs.running} · failed {jobs.failed}. Deleted lessons can be brought back for {system.purgeAfterDays} days, then their videos are removed for good.
        </p>
      </Card>
    </div>
  );
}

function JobsCard() {
  const query = useQueryState();
  const status = query.get("status", "all");
  const page = Number(query.get("page", "1")) || 1;
  const [round, setRound] = useState(0);
  const { data, error, loading } = useApi(() => adminService.jobs({ status, page }), `${query.key}:${round}`);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const retry = async (id: string) => {
    setBusy(id);
    setNotice(null);
    try {
      await adminService.retryJob(id);
      setNotice({ tone: "success", text: "The job will run again shortly." });
      setRound((r) => r + 1);
    } catch (e) {
      setNotice({ tone: "error", text: errorMessage(e) });
    } finally {
      setBusy("");
    }
  };

  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-ink">Processing jobs</h2>
          <p className="text-sm text-muted">Work the server does in the background, such as preparing lesson videos.</p>
        </div>
        <Button variant="outline" onClick={() => setRound((r) => r + 1)}>
          <RefreshCw className="h-4 w-4" aria-hidden="true" /> Refresh
        </Button>
      </div>
      <div className="mb-4">
        <Tabs label="Status" value={status as (typeof STATUS)[number]["value"]} options={[...STATUS]} onChange={(v) => query.set({ status: v === "all" ? undefined : v, page: undefined })} />
      </div>
      {notice && (
        <div className="mb-3">
          <Alert tone={notice.tone}>{notice.text}</Alert>
        </div>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      {loading && !data ? (
        <Spinner />
      ) : data && !data.items.length ? (
        <Empty>No jobs here.</Empty>
      ) : (
        <ul className="divide-y divide-line-soft">
          {data?.items.map((j) => (
            <li key={j.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
              <div className="min-w-[220px] flex-1">
                <p className="font-medium text-ink">
                  {JOB_NAMES[j.type] ?? j.type} <Badge tone={STATUS_BADGE[j.status].tone}>{STATUS_BADGE[j.status].label}</Badge>
                </p>
                <p className="mt-0.5 text-xs text-subtle">
                  Tried {j.attempts} of {j.maxAttempts} · added {timeAgo(j.createdAt)} · changed {timeAgo(j.updatedAt)}
                  {j.status === "processing" && j.percent !== null && ` · ${j.percent}%`}
                </p>
                {j.error && <p className="mt-0.5 text-xs text-danger">{j.error}</p>}
              </div>
              {j.status === "failed" && (
                <Button variant="outline" className="h-9 px-3" busy={busy === j.id} onClick={() => retry(j.id)}>
                  <RotateCcw className="h-4 w-4" aria-hidden="true" /> Try again
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {data && <Pagination {...data} hrefFor={(p) => query.hrefWith({ page: p })} />}
    </Card>
  );
}

export default function PlatformPage() {
  return (
    <>
      <PageHeader title="Platform settings" description="Upload limits, system checks and background work." />
      <div className="space-y-6">
        <SettingsCard />
        <Suspense fallback={<Spinner />}>
          <JobsCard />
        </Suspense>
      </div>
    </>
  );
}
