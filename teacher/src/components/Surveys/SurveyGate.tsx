"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Alert, Button, Card } from "@/components/common/ui";
import { Badge, Dialog, TextArea, TextField } from "@/components/common/kit";
import { errorMessage, fieldErrors } from "@/lib/api";
import { portalService } from "@/services/portalService";
import type { PendingSurvey, SurveyQuestion } from "@/types/teacher";

function SurveyForm({ survey, onDone }: { survey: PendingSurvey; onDone: () => void }) {
  const [answers, setAnswers] = useState<Record<string, string | number | string[]>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});

  const setVal = (id: string, val: string | number | string[]) => setAnswers((a) => ({ ...a, [id]: val }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setFields({});
    const payload = survey.questions
      .map((q) => {
        const val = answers[q.id];
        if (val === undefined || val === "" || (Array.isArray(val) && !val.length)) return null;
        return { questionId: q.id, value: q.type === "number" ? Number(val) : val };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    try {
      await portalService.submitSurvey(survey.id, payload);
      onDone();
    } catch (err) {
      setFields(fieldErrors(err));
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      {error && <Alert tone="error">{error}</Alert>}
      {survey.questions.map((q: SurveyQuestion, idx) => (
        <div key={q.id} className="space-y-1.5">
          <p className="text-sm font-semibold text-ink">
            {idx + 1}. {q.label} {q.required && <span className="text-danger">*</span>}
          </p>
          {q.help && <p className="text-xs text-subtle">{q.help}</p>}
          {q.type === "short_text" && (
            <TextField
              label="Your answer"
              value={String(answers[q.id] ?? "")}
              maxLength={300}
              required={q.required}
              onChange={(e) => setVal(q.id, e.target.value)}
              error={fields[q.id]}
            />
          )}
          {q.type === "long_text" && (
            <TextArea
              label="Your answer"
              value={String(answers[q.id] ?? "")}
              maxLength={5000}
              required={q.required}
              onChange={(e) => setVal(q.id, e.target.value)}
              error={fields[q.id]}
            />
          )}
          {q.type === "number" && (
            <TextField
              label="Number"
              type="number"
              min={q.min ?? undefined}
              max={q.max ?? undefined}
              value={answers[q.id] === undefined ? "" : String(answers[q.id])}
              required={q.required}
              onChange={(e) => setVal(q.id, e.target.value)}
              error={fields[q.id]}
            />
          )}
          {q.type === "single_choice" && (
            <div className="space-y-1.5 pt-1">
              {q.options.map((opt) => (
                <label key={opt} className="flex items-center gap-2 text-sm text-ink">
                  <input
                    type="radio"
                    name={`q-${q.id}`}
                    checked={answers[q.id] === opt}
                    onChange={() => setVal(q.id, opt)}
                    className="h-4 w-4 accent-brand"
                  />
                  {opt}
                </label>
              ))}
              {fields[q.id] && <p className="text-xs text-danger">{fields[q.id]}</p>}
            </div>
          )}
          {q.type === "multiple_choice" && (
            <div className="space-y-1.5 pt-1">
              {q.options.map((opt) => {
                const picked = Array.isArray(answers[q.id]) ? (answers[q.id] as string[]) : [];
                const has = picked.includes(opt);
                return (
                  <label key={opt} className="flex items-center gap-2 text-sm text-ink">
                    <input
                      type="checkbox"
                      checked={has}
                      onChange={(e) => setVal(q.id, e.target.checked ? [...picked, opt] : picked.filter((x) => x !== opt))}
                      className="h-4 w-4 accent-brand"
                    />
                    {opt}
                  </label>
                );
              })}
              {fields[q.id] && <p className="text-xs text-danger">{fields[q.id]}</p>}
            </div>
          )}
        </div>
      ))}
      <Button type="submit" busy={busy} busyLabel="Submitting...">
        Submit feedback
      </Button>
    </form>
  );
}

export default function SurveyGate({ children }: { children: ReactNode }) {
  const [surveys, setSurveys] = useState<PendingSurvey[]>([]);
  const [answering, setAnswering] = useState<PendingSurvey | null>(null);

  const load = useCallback(async () => {
    try {
      setSurveys(await portalService.pendingSurveys());
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const blocking = surveys.find((s) => s.required);
  if (blocking) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 py-6">
        <Card>
          <div className="mb-4 flex items-center gap-2">
            <Badge tone="amber">Required survey</Badge>
            <h1 className="text-xl font-semibold text-ink">{blocking.title}</h1>
          </div>
          {blocking.description && <p className="mb-5 text-sm text-muted">{blocking.description}</p>}
          <SurveyForm survey={blocking} onDone={() => void load()} />
        </Card>
      </div>
    );
  }

  const optional = surveys[0];
  return (
    <div className="space-y-6">
      {optional && (
        <Alert tone="info">
          <span className="flex flex-wrap items-center justify-between gap-3">
            <span>
              Optional feedback survey: <strong>{optional.title}</strong>
            </span>
            <Button variant="outline" className="h-8 px-3" onClick={() => setAnswering(optional)}>
              Answer survey
            </Button>
          </span>
        </Alert>
      )}
      {children}
      <Dialog open={Boolean(answering)} onClose={() => setAnswering(null)} title={answering?.title ?? "Survey"} wide>
        {answering && (
          <div className="space-y-4">
            {answering.description && <p className="text-sm text-muted">{answering.description}</p>}
            <SurveyForm
              survey={answering}
              onDone={() => {
                setAnswering(null);
                void load();
              }}
            />
          </div>
        )}
      </Dialog>
    </div>
  );
}
