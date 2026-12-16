"use client";

import { Activity, GraduationCap, KeyRound, ShieldCheck, UserMinus, UserPlus, Users } from "lucide-react";
import Link from "next/link";
import { Empty, PageHeader, Spinner, timeAgo } from "@/components/common/kit";
import { Alert, Card } from "@/components/common/ui";
import { NEED_LABELS, canUse } from "@/config/site";
import { useApi } from "@/lib/useApi";
import { useAppSelector } from "@/redux/hook";
import { adminService } from "@/services/adminService";
import type { Overview } from "@/types";

function Stat({ label, value, icon: Icon, href }: { label: string; value: number; icon: typeof Users; href?: string }) {
  const body = (
    <div className="flex items-center gap-4 rounded-xl border border-line-soft bg-white p-5 transition-colors hover:border-brand/30">
      <span className="flex h-11 w-11 items-center justify-center rounded-lg bg-brand-soft text-brand" aria-hidden="true">
        <Icon className="h-5 w-5" />
      </span>
      <div>
        <p className="text-2xl font-semibold text-ink">{value.toLocaleString()}</p>
        <p className="text-sm text-muted">{label}</p>
      </div>
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

/** Bars drawn with CSS; the same numbers are in a table for screen readers. */
function SignInChart({ days }: { days: Overview["signIns"] }) {
  const max = Math.max(1, ...days.map((d) => d.signIns));
  const label = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  return (
    <>
      <div className="flex h-48 items-end gap-1.5" aria-hidden="true">
        {days.map((d) => (
          <div key={d.day} className="group relative flex h-full flex-1 flex-col justify-end">
            <div className="rounded-t bg-brand/85 transition-colors group-hover:bg-brand" style={{ height: `${Math.max(2, (d.signIns / max) * 100)}%` }} />
            <span className="pointer-events-none absolute -top-8 left-1/2 z-10 hidden -translate-x-1/2 whitespace-nowrap rounded bg-ink px-2 py-1 text-xs text-white group-hover:block">
              {label(d.day)}: {d.signIns}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between text-xs text-subtle" aria-hidden="true">
        <span>{label(days[0]!.day)}</span>
        <span>{label(days.at(-1)!.day)}</span>
      </div>
      <table className="sr-only">
        <caption>Sign-ins per day, last 14 days (Pakistan time)</caption>
        <tbody>
          {days.map((d) => (
            <tr key={d.day}>
              <th scope="row">{label(d.day)}</th>
              <td>{d.signIns} sign-ins</td>
              <td>{d.people} people</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

export default function OverviewPage() {
  const user = useAppSelector((s) => s.user.user)!;
  const { data, error, loading } = useApi(adminService.overview);
  const users = canUse(user, "user_management");

  return (
    <>
      <PageHeader title={`Hello, ${user.name.split(" ")[0]}`} description="How EduPercept is doing today." />
      {error && <Alert tone="error">{error}</Alert>}
      {loading && !data ? (
        <Spinner />
      ) : data ? (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Students" value={data.accounts.students} icon={GraduationCap} href={users ? "/users?role=student" : undefined} />
            <Stat label="Teachers" value={data.accounts.teachers} icon={Users} href={users ? "/users?role=teacher" : undefined} />
            <Stat label="New this week" value={data.accounts.newThisWeek} icon={UserPlus} />
            <Stat label="Not signed in yet" value={data.accounts.notSignedInYet} icon={KeyRound} />
            <Stat label="Suspended" value={data.accounts.suspended} icon={UserMinus} href={users ? "/users?role=student&status=suspended" : undefined} />
            <Stat label="Admins" value={data.accounts.admins} icon={ShieldCheck} href={user.adminRole === "super" ? "/admins" : undefined} />
          </div>
          <div className="grid gap-6 xl:grid-cols-3">
            <Card title="Sign-ins, last 14 days" className="xl:col-span-2">
              <SignInChart days={data.signIns} />
            </Card>
            <Card title="Learners' needs">
              {data.learningNeeds.length ? (
                <ul className="space-y-3">
                  {data.learningNeeds.map((n) => {
                    const total = data.learningNeeds.reduce((s, x) => s + x.students, 0);
                    return (
                      <li key={n.need}>
                        <div className="mb-1 flex justify-between text-sm">
                          <span>{NEED_LABELS[n.need] ?? n.need}</span>
                          <span className="font-medium">{n.students}</span>
                        </div>
                        <div className="h-2 rounded-full bg-panel" aria-hidden="true">
                          <div className="h-2 rounded-full bg-brand" style={{ width: `${(n.students / total) * 100}%` }} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-sm text-muted">No students yet.</p>
              )}
            </Card>
          </div>
          <Card title="Recent activity">
            {data.recent.length ? (
              <ul className="divide-y divide-line-soft">
                {data.recent.map((r) => (
                  <li key={r.id} className="flex items-center gap-3 py-3 text-sm">
                    <Activity className="h-4 w-4 shrink-0 text-subtle" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <strong className="font-medium">{r.actor?.name ?? "Someone"}</strong> {r.text.toLowerCase()}
                      {r.target && <span className="text-brand"> {r.target}</span>}
                    </span>
                    <span className="shrink-0 text-xs text-subtle">{timeAgo(r.createdAt)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>Nothing yet.</Empty>
            )}
            {canUse(user, "activity_logs") && (
              <Link href="/activity" className="mt-3 inline-block text-sm font-medium text-brand hover:underline">
                View more
              </Link>
            )}
          </Card>
        </div>
      ) : null}
    </>
  );
}
