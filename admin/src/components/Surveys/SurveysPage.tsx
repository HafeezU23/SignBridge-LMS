"use client";

import { BarChart3, Download, Lock, Plus, Send, Trash2 } from "lucide-react";
import { Suspense, useState } from "react";
import { Alert, Button, Card } from "@/components/common/ui";
import { Badge, Checkbox, Dialog, Empty, PageHeader, Pagination, SearchBox, SelectField, Spinner, Tabs, TextArea, TextField, pkt } from "@/components/common/kit";
import { errorMessage, saveFile } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { useQueryState } from "@/lib/useQueryState";
import { adminService } from "@/services/adminService";
import type { SurveyItem, SurveyQuestion, SurveyQuestionType, SurveyResults } from "@/types";

const STATUS = [
  { value: "all", label: "All" },
  { value: "draft", label: "Drafts" },
  { value: "published", label: "Published" },
  { value: "closed", label: "Closed" },
] as const;

const BADGE: Record<SurveyItem["status"], { tone: "amber" | "green" | "grey"; label: string }> = {
  draft: { tone: "amber", label: "Draft" },
  published: { tone: "green", label: "Published" },
  closed: { tone: "grey", label: "Closed" },
};

const makeQ = (): SurveyQuestion => ({
  id: `q${Math.random().toString(36).slice(2, 10)}`,
  type: "short_text",
  label: "",
  help: "",
  required: true,
  options: ["Yes", "No"],
  min: null,
  max: null,
});

function SurveysContent() {
  const query = useQueryState();
  const status = query.get("status", "all");
  const q = query.get("q");
  const page = Number(query.get("page", "1")) || 1;
  const [round, setRound] = useState(0);
  const { data, error, loading } = useApi(() => adminService.surveys({ status, q, page }), `${query.key}:${round}`);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [creating, setCreating] = useState(false);
  const [results, setResults] = useState<SurveyResults | null>(null);

  async function act(key: string, work: () => Promise<unknown>, done: string) {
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

  async function openResults(id: string) {
    setBusy(`res-${id}`);
    setNotice(null);
    try {
      setResults(await adminService.surveyResults(id));
    } catch (err) {
      setNotice({ tone: "error", text: errorMessage(err) });
    } finally {
      setBusy("");
    }
  }

  async function downloadCsv(s: SurveyItem) {
    try {
      const blob = await adminService.exportSurveyCsv(s.id);
      saveFile(blob, `edupercept-survey-${s.id}.csv`);
    } catch (err) {
      setNotice({ tone: "error", text: errorMessage(err) });
    }
  }

  return (
    <>
      <PageHeader
        title="Surveys"
        description="Build teacher feedback surveys, publish required or optional forms, and view or export results."
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" /> New survey
          </Button>
        }
      />

      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Tabs
            label="Survey status"
            value={status as (typeof STATUS)[number]["value"]}
            options={[...STATUS]}
            onChange={(v) => query.set({ status: v === "all" ? undefined : v, page: undefined })}
          />
          <SearchBox value={q} onSearch={(next) => query.set({ q: next || undefined, page: undefined })} placeholder="Search surveys..." />
        </div>

        {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
        {error && !data && <Alert tone="error">{error}</Alert>}

        {loading && !data ? (
          <Spinner />
        ) : data && data.items.length === 0 ? (
          <Card>
            <Empty>No surveys match this view.</Empty>
          </Card>
        ) : (
          <Card>
            <ul className="divide-y divide-line-soft">
              {data?.items.map((s) => {
                const st = BADGE[s.status];
                return (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-4 py-4 text-sm">
                    <div className="min-w-[240px] flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-ink">{s.title}</span>
                        <Badge tone={st.tone}>{st.label}</Badge>
                        {s.required && <Badge tone="blue">Required</Badge>}
                      </div>
                      <p className="text-xs text-subtle">
                        {s.questionCount} questions · {s.responses} of {data.teachers} teachers answered · Created {pkt(s.createdAt, false)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {s.status !== "published" && (
                        <Button variant="outline" className="h-9 px-3" busy={busy === `pub-${s.id}`} onClick={() => void act(`pub-${s.id}`, () => adminService.publishSurvey(s.id), `"${s.title}" published to teachers.`)}>
                          <Send className="h-4 w-4" aria-hidden="true" /> Publish
                        </Button>
                      )}
                      {s.status === "published" && (
                        <Button variant="outline" className="h-9 px-3" busy={busy === `cls-${s.id}`} onClick={() => void act(`cls-${s.id}`, () => adminService.closeSurvey(s.id), `"${s.title}" closed.`)}>
                          <Lock className="h-4 w-4" aria-hidden="true" /> Close
                        </Button>
                      )}
                      <Button variant="outline" className="h-9 px-3" busy={busy === `res-${s.id}`} onClick={() => void openResults(s.id)}>
                        <BarChart3 className="h-4 w-4" aria-hidden="true" /> Results
                      </Button>
                      <Button variant="outline" className="h-9 px-3" onClick={() => void downloadCsv(s)}>
                        <Download className="h-4 w-4" aria-hidden="true" /> CSV
                      </Button>
                      <button
                        type="button"
                        onClick={() => void act(`del-${s.id}`, () => adminService.deleteSurvey(s.id), `Deleted "${s.title}".`)}
                        aria-label={`Delete ${s.title}`}
                        className="rounded p-2 text-subtle hover:bg-danger-soft hover:text-danger"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
            {data && <Pagination {...data} hrefFor={(p) => query.hrefWith({ page: p })} />}
          </Card>
        )}
      </div>

      {creating && (
        <NewSurveyDialog
          onClose={() => setCreating(false)}
          onCreated={() => {
            setCreating(false);
            setNotice({ tone: "success", text: "Draft survey created." });
            setRound((r) => r + 1);
          }}
        />
      )}

      <Dialog open={Boolean(results)} onClose={() => setResults(null)} title={results ? `Results: ${results.survey.title}` : "Results"} wide>
        {results && (
          <div className="space-y-4">
            <p className="text-xs text-subtle">{results.survey.responses} responses</p>
            {results.questions.map((qItem, i) => (
              <div key={qItem.id} className="rounded-lg border border-line-soft p-4">
                <p className="text-sm font-semibold text-ink">
                  {i + 1}. {qItem.label}
                </p>
                <p className="text-xs text-subtle">
                  {qItem.typeLabel} · {qItem.answers} answers
                </p>
                {qItem.counts && (
                  <ul className="mt-2 space-y-1 text-xs">
                    {qItem.counts.map((c) => (
                      <li key={c.option} className="flex justify-between">
                        <span className="text-ink">{c.option}</span>
                        <span className="font-semibold text-brand">{c.count}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {qItem.stats && (
                  <p className="mt-2 text-xs text-ink">
                    Average {qItem.stats.average} · Min {qItem.stats.min} · Max {qItem.stats.max}
                  </p>
                )}
                {qItem.latest && qItem.latest.length > 0 && (
                  <ul className="mt-2 space-y-1 text-xs text-muted">
                    {qItem.latest.map((l, idx) => (
                      <li key={idx} className="rounded bg-panel px-2.5 py-1.5">
                        {l.value}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}
      </Dialog>
    </>
  );
}

function NewSurveyDialog({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [required, setRequired] = useState(true);
  const [questions, setQuestions] = useState<SurveyQuestion[]>([makeQ()]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const updateQ = (idx: number, patch: Partial<SurveyQuestion>) =>
    setQuestions((list) => list.map((item, i) => (i === idx ? { ...item, ...patch } : item)));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await adminService.createSurvey({
        title: title.trim(),
        description: description.trim(),
        required,
        questions: questions.map((q) => ({
          ...q,
          label: q.label.trim(),
          options: q.type === "single_choice" || q.type === "multiple_choice" ? q.options.map((o) => o.trim()).filter(Boolean) : [],
        })),
      });
      onCreated();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} title="New teacher survey" wide>
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        <TextField label="Title" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
        <TextArea label="Description (optional)" maxLength={3000} value={description} onChange={(e) => setDescription(e.target.value)} />
        <Checkbox label="Required before teachers can use the desktop portal" checked={required} onChange={setRequired} />

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-ink">Questions ({questions.length})</p>
            <Button type="button" variant="outline" className="h-8 px-3" onClick={() => setQuestions((l) => [...l, makeQ()])}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add question
            </Button>
          </div>
          {questions.map((q, idx) => (
            <div key={q.id} className="space-y-2 rounded-lg border border-line-soft p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-subtle">Question {idx + 1}</span>
                {questions.length > 1 && (
                  <button type="button" onClick={() => setQuestions((l) => l.filter((_, i) => i !== idx))} className="text-xs text-danger hover:underline">
                    Remove
                  </button>
                )}
              </div>
              <TextField label="Question" required maxLength={300} value={q.label} onChange={(e) => updateQ(idx, { label: e.target.value })} />
              <div className="grid gap-3 sm:grid-cols-2">
                <SelectField label="Answer type" value={q.type} onChange={(e) => updateQ(idx, { type: e.target.value as SurveyQuestionType })}>
                  <option value="short_text">Short answer</option>
                  <option value="long_text">Paragraph</option>
                  <option value="number">Number</option>
                  <option value="single_choice">Multiple choice (one)</option>
                  <option value="multiple_choice">Checkboxes (several)</option>
                </SelectField>
                <div className="flex items-end pb-2">
                  <Checkbox label="Required" checked={q.required} onChange={(v) => updateQ(idx, { required: v })} />
                </div>
              </div>
              {(q.type === "single_choice" || q.type === "multiple_choice") && (
                <TextField
                  label="Options (comma-separated)"
                  value={q.options.join(", ")}
                  onChange={(e) => updateQ(idx, { options: e.target.value.split(",").map((s) => s.trim()) })}
                />
              )}
            </div>
          ))}
        </div>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" busy={busy} busyLabel="Creating...">
            Save draft
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export default function SurveysPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <SurveysContent />
    </Suspense>
  );
}
