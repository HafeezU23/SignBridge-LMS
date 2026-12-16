"use client";

import { Send } from "lucide-react";
import { useState } from "react";
import { Alert, Button, Card } from "@/components/common/ui";
import { Badge, Empty, PageHeader, SearchBox, SelectField, Spinner, TextArea, TextField, pkt } from "@/components/common/kit";
import { errorMessage, fieldErrors } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { portalService } from "@/services/portalService";
import type { SupportTopic } from "@/types/student";

const TOPICS: { value: SupportTopic; label: string }[] = [
  { value: "getting_started", label: "Getting started" },
  { value: "courses", label: "Courses and lessons" },
  { value: "captions_signs", label: "Captions and sign language" },
  { value: "certificates", label: "Certificates" },
  { value: "account", label: "Account and sign in" },
  { value: "technical", label: "App problems" },
  { value: "other", label: "Something else" },
];

const FAQS = [
  { q: "How do I turn captions or sign language on?", a: "Open any lesson and use the Captions or Signs toggle buttons above the video." },
  { q: "How do I earn a certificate?", a: "Complete every published lesson in a course. Your certificate is issued automatically on the Certificates page." },
  { q: "How do I read course PDFs aloud?", a: "Open a course, go to Files and notes, and choose Listen next to any PDF, Word or text document." },
  { q: "Why can I only sign in on one computer?", a: "For account security, signing in on a new computer requires a 6-digit email code and signs out the previous device." },
];

export default function HelpPage() {
  const [round, setRound] = useState(0);
  const { data: messages, error: loadError } = useApi(() => portalService.mySupport(), String(round));
  const [q, setQ] = useState("");
  const [topic, setTopic] = useState<SupportTopic>("courses");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [sentRef, setSentRef] = useState("");

  const filteredFaqs = q ? FAQS.filter((f) => `${f.q} ${f.a}`.toLowerCase().includes(q.toLowerCase())) : FAQS;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setFields({});
    setSentRef("");
    try {
      const res = await portalService.sendSupport({ topic, subject: subject.trim(), message: message.trim() });
      setSentRef(res.reference);
      setSubject("");
      setMessage("");
      setRound((r) => r + 1);
    } catch (err) {
      setFields(fieldErrors(err));
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-5xl space-y-6">
      <PageHeader title="Help Center" description="Common answers and a direct way to message the EduPercept team." />

      <Card title="Common questions">
        <div className="mb-4">
          <SearchBox value={q} onSearch={setQ} placeholder="Search help topics..." />
        </div>
        {filteredFaqs.length === 0 ? (
          <Empty>No matching answers. Send us a message below.</Empty>
        ) : (
          <dl className="divide-y divide-line-soft">
            {filteredFaqs.map((f) => (
              <div key={f.q} className="py-3">
                <dt className="text-sm font-semibold text-ink">{f.q}</dt>
                <dd className="mt-1 text-sm text-muted">{f.a}</dd>
              </div>
            ))}
          </dl>
        )}
      </Card>

      <Card title="Message the EduPercept team">
        <form onSubmit={submit} className="space-y-4">
          {sentRef && <Alert tone="success">Message sent. Your reference is {sentRef}. You will also see replies in your notification bell.</Alert>}
          {error && <Alert tone="error">{error}</Alert>}
          <SelectField label="Topic" value={topic} onChange={(e) => setTopic(e.target.value as SupportTopic)} error={fields.topic}>
            {TOPICS.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </SelectField>
          <TextField label="Subject" required minLength={5} maxLength={120} value={subject} onChange={(e) => setSubject(e.target.value)} error={fields.subject} />
          <TextArea label="How can we help?" required minLength={20} maxLength={3000} value={message} onChange={(e) => setMessage(e.target.value)} error={fields.message} />
          <Button type="submit" busy={busy} busyLabel="Sending...">
            <Send className="h-4 w-4" aria-hidden="true" /> Send message
          </Button>
        </form>
      </Card>

      <Card title="My messages">
        {loadError && <Alert tone="error">{loadError}</Alert>}
        {!messages ? (
          <Spinner />
        ) : messages.length === 0 ? (
          <Empty>You have not sent any Help Center messages yet.</Empty>
        ) : (
          <ul className="divide-y divide-line-soft">
            {messages.map((m) => (
              <li key={m.id} className="space-y-2 py-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-ink">
                    {m.subject} <span className="font-mono text-xs text-subtle">({m.reference})</span>
                  </span>
                  <Badge tone={m.status === "open" ? "amber" : "green"}>{m.status === "open" ? "Open" : "Closed"}</Badge>
                </div>
                <p className="text-xs text-subtle">
                  {m.topicLabel} · {pkt(m.createdAt)}
                </p>
                <p className="whitespace-pre-line text-muted">{m.message}</p>
                {m.replies.map((r, i) => (
                  <div key={i} className="rounded-lg border border-line-soft bg-panel p-3">
                    <p className="text-xs font-semibold text-brand">
                      {r.adminName || "EduPercept team"} · {pkt(r.sentAt)}
                    </p>
                    <p className="mt-1 whitespace-pre-line text-sm text-ink">{r.message}</p>
                  </div>
                ))}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
