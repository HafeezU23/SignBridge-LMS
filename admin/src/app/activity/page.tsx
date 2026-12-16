"use client";

import { Download, RefreshCw } from "lucide-react";
import { Suspense, useState } from "react";
import { Badge, Empty, PageHeader, Pagination, SearchBox, Spinner, Tabs, TextField, timeAgo } from "@/components/common/kit";
import { Alert, Button } from "@/components/common/ui";
import { errorMessage, saveFile } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { useQueryState } from "@/lib/useQueryState";
import { adminService } from "@/services/adminService";
import type { ActivityRow } from "@/types";

const WHO = [
  { value: "all", label: "All" },
  { value: "student", label: "Students" },
  { value: "teacher", label: "Teachers" },
  { value: "admin", label: "Admins" },
] as const;
const RANGES = [
  { value: "all", label: "Any time" },
  { value: "today", label: "Today" },
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
] as const;

const pktDay = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Karachi", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date(iso));
const pktTime = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Karachi", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso));

function Row({ r }: { r: ActivityRow }) {
  return (
    <li className="flex gap-3 px-4 py-3.5">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-semibold text-brand" aria-hidden="true">
        {r.actor?.initials ?? "?"}
      </span>
      <div className="min-w-0 flex-1 text-sm">
        <p>
          <strong className="font-medium">{r.actor?.name ?? "Someone (account deleted)"}</strong>{" "}
          {r.actor && <Badge tone="grey">{r.actor.role === "admin" ? "Admin" : r.actor.role === "teacher" ? "Teacher" : "Student"}</Badge>}{" "}
          <span className="text-xs text-subtle">{timeAgo(r.createdAt)}</span>
        </p>
        <p className="mt-0.5 text-muted">
          {r.text}
          {r.target && <span className="font-medium text-brand"> {r.target}</span>} <span className="text-subtle">at {pktTime(r.createdAt)}</span>
        </p>
        {(r.device || r.ip) && <p className="mt-0.5 text-xs text-subtle">{[r.device, r.ip].filter(Boolean).join(" · ")}</p>}
      </div>
    </li>
  );
}

function ActivityList() {
  const query = useQueryState();
  const filters = { who: query.get("who", "all"), range: query.get("range", "all"), from: query.get("from") || undefined, to: query.get("to") || undefined, q: query.get("q") || undefined };
  const page = Number(query.get("page", "1")) || 1;
  const [reload, setReload] = useState(0);
  const { data, error, loading } = useApi(() => adminService.activity({ ...filters, page }), `${query.key}:${reload}`);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");

  const groups: { day: string; rows: ActivityRow[] }[] = [];
  for (const r of data?.items ?? []) {
    const day = pktDay(r.createdAt);
    if (groups.at(-1)?.day === day) groups.at(-1)!.rows.push(r);
    else groups.push({ day, rows: [r] });
  }

  return (
    <>
      <PageHeader
        title="Activity logs"
        description={`Who did what, and from which device. Kept for ${data?.keepDays ?? 90} days. Times are Pakistan time.`}
        actions={
          <>
            <Button variant="outline" onClick={() => setReload((n) => n + 1)}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Refresh
            </Button>
            <Button
              variant="outline"
              busy={exporting}
              onClick={async () => {
                setExporting(true);
                setExportError("");
                try {
                  saveFile(await adminService.activityCsv(filters), `edupercept-activity-${new Date().toISOString().slice(0, 10)}.csv`);
                } catch (e) {
                  setExportError(errorMessage(e));
                } finally {
                  setExporting(false);
                }
              }}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Download CSV
            </Button>
          </>
        }
      />
      <div className="mb-4 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <Tabs label="Who" value={filters.who as (typeof WHO)[number]["value"]} options={[...WHO]} onChange={(v) => query.set({ who: v === "all" ? undefined : v })} />
          <Tabs
            label="When"
            value={(filters.from || filters.to ? "" : filters.range) as (typeof RANGES)[number]["value"]}
            options={[...RANGES]}
            onChange={(v) => query.set({ range: v === "all" ? undefined : v, from: undefined, to: undefined })}
          />
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-40">
            <TextField label="From" type="date" value={filters.from ?? ""} onChange={(e) => query.set({ from: e.target.value || undefined, range: undefined })} />
          </div>
          <div className="w-40">
            <TextField label="To" type="date" value={filters.to ?? ""} onChange={(e) => query.set({ to: e.target.value || undefined, range: undefined })} />
          </div>
          <SearchBox value={filters.q ?? ""} onSearch={(t) => query.set({ q: t || undefined })} placeholder="Search by name or email" />
        </div>
      </div>
      {(error || exportError) && <Alert tone="error">{error || exportError}</Alert>}
      {loading && !data ? (
        <Spinner />
      ) : data && !data.items.length ? (
        <Empty>Nothing matches these filters.</Empty>
      ) : (
        <div className="space-y-5">
          {groups.map((g) => (
            <section key={g.day}>
              <h2 className="mb-2 text-sm font-semibold text-muted">{g.day}</h2>
              <ul className="divide-y divide-line-soft rounded-xl border border-line-soft bg-white">
                {g.rows.map((r) => (
                  <Row key={r.id} r={r} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      {data && <Pagination {...data} hrefFor={(p) => query.hrefWith({ page: p })} />}
    </>
  );
}

export default function ActivityPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <ActivityList />
    </Suspense>
  );
}
