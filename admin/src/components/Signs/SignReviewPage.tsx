"use client";

import { CheckCircle2, Download, RefreshCw, XCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Badge, Empty, PageHeader, SearchBox, Spinner, Tabs, TextField, pkt } from "@/components/common/kit";
import { Alert, Button, Card } from "@/components/common/ui";
import { SignPlayer } from "@/components/Signs/SignPlayer";
import { errorMessage, saveFile } from "@/lib/api";
import { adminService } from "@/services/adminService";
import type { AdminSignRecordingDetail, AdminSignRecordingsView } from "@/types";

type StatusFilter = "pending" | "approved" | "rejected";

const STATUS_BADGE: Record<StatusFilter, { tone: "amber" | "green" | "red"; label: string }> = {
  pending: { tone: "amber", label: "Pending" },
  approved: { tone: "green", label: "Approved" },
  rejected: { tone: "red", label: "Rejected" },
};

export default function SignReviewPage() {
  const [status, setStatus] = useState<StatusFilter>("pending");
  const [wordFilter, setWordFilter] = useState("");
  const [list, setList] = useState<AdminSignRecordingsView | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminSignRecordingDetail | null>(null);
  const [targetWord, setTargetWord] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadList = useCallback(async () => {
    try {
      const res = await adminService.signRecordings({ status, word: wordFilter || undefined });
      setList(res);
      setError("");
      setSelectedId((prev) => (prev && res.items.some((i) => i.id === prev) ? prev : (res.items[0]?.id ?? null)));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [status, wordFilter]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    let alive = true;
    void adminService
      .signRecording(selectedId)
      .then((res) => {
        if (!alive) return;
        setDetail(res);
        setTargetWord(res.item.approvedWord ?? res.item.word);
        setNote(res.item.reviewNote ?? "");
      })
      .catch((e) => {
        if (alive) setError(errorMessage(e));
      });
    return () => {
      alive = false;
    };
  }, [selectedId]);

  async function decide(decision: "approve" | "reject") {
    if (!detail) return;
    setBusy(decision);
    setError("");
    setNotice("");
    try {
      await adminService.reviewSignRecording(detail.item.id, {
        decision,
        ...(decision === "approve" && targetWord.trim() ? { word: targetWord.trim() } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      setNotice(
        decision === "approve"
          ? `Approved sign for "${targetWord.trim() || detail.item.word}". It is now live for learners and included in future training exports.`
          : `Rejected recording for "${detail.item.word}" and notified ${detail.item.teacherName}.`
      );
      await loadList();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy("");
    }
  }

  async function downloadExport(includePending: boolean) {
    setBusy(includePending ? "export-all" : "export");
    setError("");
    try {
      const blob = await adminService.exportSignRecordings(includePending);
      const date = new Date().toISOString().slice(0, 10);
      saveFile(blob, `edupercept-teacher-signs-${date}.signpack.gz`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy("");
    }
  }

  const counts = list?.counts ?? { pending: 0, approved: 0, rejected: 0 };

  return (
    <>
      <PageHeader
        title="Sign review"
        description="Inspect teacher-recorded avatar gestures, approve them into the shared PSL library, or export them to retrain your PSL model."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => void loadList()}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" /> Refresh
            </Button>
            <Button
              variant="outline"
              busy={busy === "export-all"}
              disabled={counts.approved + counts.pending === 0}
              onClick={() => void downloadExport(true)}
            >
              <Download className="h-4 w-4" aria-hidden="true" /> Export incl. pending
            </Button>
            <Button busy={busy === "export"} disabled={counts.approved === 0} onClick={() => void downloadExport(false)}>
              <Download className="h-4 w-4" aria-hidden="true" /> Export training pack ({counts.approved})
            </Button>
          </div>
        }
      />

      <div className="space-y-4">
        {notice && <Alert tone="success">{notice}</Alert>}
        {error && <Alert tone="error">{error}</Alert>}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <Tabs
            label="Recording status"
            value={status}
            onChange={setStatus}
            options={[
              { value: "pending", label: `Pending (${counts.pending})` },
              { value: "approved", label: `Approved (${counts.approved})` },
              { value: "rejected", label: `Rejected (${counts.rejected})` },
            ]}
          />
          <SearchBox value={wordFilter} onSearch={setWordFilter} placeholder="Filter by word..." />
        </div>

        {!list ? (
          <Spinner />
        ) : list.items.length === 0 ? (
          <Card>
            <Empty>No {status} teacher avatar recordings right now.</Empty>
          </Card>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[340px_minmax(0,1fr)]">
            <Card>
              <ul className="divide-y divide-line-soft">
                {list.items.map((item) => {
                  const st = STATUS_BADGE[item.status];
                  const active = item.id === selectedId;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(item.id)}
                        className={`flex w-full items-start justify-between gap-2 rounded-lg px-2.5 py-3 text-left transition-colors ${
                          active ? "bg-brand-soft" : "hover:bg-panel"
                        }`}
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="truncate font-semibold text-ink">{item.approvedWord ?? item.word}</p>
                          <p className="truncate text-xs text-muted">{item.teacherName}</p>
                          {item.lectureTitle && <p className="truncate text-xs text-subtle">Lesson: {item.lectureTitle}</p>}
                          <p className="text-[11px] text-subtle">
                            {item.frames} frames · {pkt(item.createdAt)}
                          </p>
                        </div>
                        <Badge tone={st.tone}>{st.label}</Badge>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </Card>

            <Card>
              {!detail ? (
                <Spinner />
              ) : (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line-soft pb-3">
                    <div>
                      <h2 className="text-lg font-semibold text-ink">Word: &ldquo;{detail.item.word}&rdquo;</h2>
                      <p className="text-xs text-muted">
                        Recorded by {detail.item.teacherName}
                        {detail.item.teacherEmail ? ` (${detail.item.teacherEmail})` : ""} · {detail.item.frames} whole frames at {detail.item.fps} fps
                      </p>
                      {detail.item.lectureTitle && <p className="text-xs text-subtle">Lesson: {detail.item.lectureTitle}</p>}
                    </div>
                    <Badge tone={STATUS_BADGE[detail.item.status].tone}>{STATUS_BADGE[detail.item.status].label}</Badge>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <SignPlayer track={detail.recording} label="Teacher's recorded avatar" />
                    <SignPlayer track={detail.existing} label="Current library avatar" />
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <TextField
                      label="Word or letter label"
                      value={targetWord}
                      onChange={(e) => setTargetWord(e.target.value)}
                      maxLength={80}
                      hint="Use lowercase words or 'letter a' ... 'letter z'."
                    />
                    <TextField
                      label="Note for teacher (optional)"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      maxLength={400}
                      placeholder="Shown in the teacher's notification bell"
                    />
                  </div>

                  <div className="flex flex-wrap justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      busy={busy === "reject"}
                      disabled={detail.item.status === "rejected"}
                      onClick={() => void decide("reject")}
                      className="text-danger hover:border-danger hover:bg-danger-soft"
                    >
                      <XCircle className="h-4 w-4" aria-hidden="true" /> Reject
                    </Button>
                    <Button type="button" busy={busy === "approve"} onClick={() => void decide("approve")}>
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Approve into library
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          </div>
        )}
      </div>
    </>
  );
}
