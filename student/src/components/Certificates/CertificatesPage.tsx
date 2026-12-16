"use client";

import { Award, Printer } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Alert, Button, Card } from "@/components/common/ui";
import { Badge, Dialog, Empty, PageHeader, Spinner, pkt } from "@/components/common/kit";
import { useApi } from "@/lib/useApi";
import { portalService } from "@/services/portalService";
import type { CertificateItem } from "@/types/student";

export default function CertificatesPage() {
  const { data, error } = useApi(() => portalService.certificates());
  const [selected, setSelected] = useState<CertificateItem | null>(null);

  if (error && !data) return <Alert tone="error">{error}</Alert>;
  if (!data) return <Spinner />;

  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader title="Certificates" description="Earned automatically when you finish every published lesson in a course." />

      <section aria-labelledby="earned-title" className="space-y-3">
        <h2 id="earned-title" className="text-base font-semibold text-ink">
          Earned certificates ({data.earned.length})
        </h2>
        {data.earned.length === 0 ? (
          <Card>
            <Empty>Finish all lessons in a course to earn your first certificate.</Empty>
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {data.earned.map((c) => (
              <Card key={c.code}>
                <div className="flex items-start justify-between gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-soft text-brand">
                    <Award className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <Badge tone="green">{c.code}</Badge>
                </div>
                <h3 className="mt-3 text-lg font-semibold text-ink">{c.course}</h3>
                <p className="mt-1 text-xs text-muted">
                  Awarded to {c.learner} · Completed {pkt(c.completedAt, false)}
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-subtle">{c.lessons} lessons finished</span>
                  <Button variant="outline" className="h-9 px-3" onClick={() => setSelected(c)}>
                    View &amp; print
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      {data.inProgress.length > 0 && (
        <Card title="Still to earn">
          <ul className="divide-y divide-line-soft">
            {data.inProgress.map((p) => (
              <li key={p.courseId} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div>
                  <Link href={`/courses/${p.courseId}`} className="font-medium text-brand hover:underline">
                    {p.courseTitle}
                  </Link>
                  <p className="text-xs text-subtle">
                    {p.lessonsDone} of {p.lessons} published lessons finished
                  </p>
                </div>
                <Badge>{p.lessons > 0 ? `${Math.max(0, p.lessons - p.lessonsDone)} left` : "No lessons yet"}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Dialog open={Boolean(selected)} onClose={() => setSelected(null)} title="Certificate of completion" wide>
        {selected && (
          <div className="space-y-4">
            <div className="print-area rounded-xl border-4 border-brand/25 bg-white p-8 text-center">
              <p className="text-xs font-semibold tracking-widest text-brand uppercase">EduPercept · Certificate of Completion</p>
              <h3 className="mt-4 text-3xl font-semibold text-ink">{selected.learner}</h3>
              <p className="mt-2 text-sm text-muted">has successfully completed the course</p>
              <p className="mt-2 text-xl font-semibold text-brand">{selected.course}</p>
              <p className="mt-3 text-xs text-subtle">
                {selected.lessons} lessons · Instructor: {selected.teacher || "EduPercept"} · Completed {pkt(selected.completedAt, false)}
              </p>
              <p className="mt-6 font-mono text-xs text-muted">
                Certificate ID: {selected.code} · Verify at {selected.verifyUrl}
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setSelected(null)}>
                Close
              </Button>
              <Button onClick={() => window.print()}>
                <Printer className="h-4 w-4" aria-hidden="true" /> Print / Save PDF
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
