"use client";

import { Plus } from "lucide-react";
import { Suspense, useState } from "react";
import { Badge, Empty, PageHeader, Pagination, SearchBox, SelectField, Spinner, Tabs, pkt, statusBadge } from "@/components/common/kit";
import { Alert, Button } from "@/components/common/ui";
import { CreateUserDialog } from "@/components/Users/CreateUserDialog";
import { UserDetailsDialog } from "@/components/Users/UserDetailsDialog";
import { NEED_LABELS } from "@/config/site";
import { useApi } from "@/lib/useApi";
import { useQueryState } from "@/lib/useQueryState";
import { adminService } from "@/services/adminService";
import type { ManagedRole } from "@/types";

function UsersList() {
  const query = useQueryState();
  const role = (query.get("role") === "teacher" ? "teacher" : "student") as ManagedRole;
  const status = query.get("status");
  const q = query.get("q");
  const page = Number(query.get("page", "1")) || 1;
  const [reload, setReload] = useState(0);
  const { data, error, loading } = useApi(() => adminService.users({ role, status: status || undefined, q, page }), `${query.key}:${reload}`);
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const word = role === "student" ? "students" : "teachers";

  return (
    <>
      <PageHeader
        title="Students and teachers"
        description="Accounts are made here (there is no sign-up). People get a default password from you and choose their own at the first sign-in."
        actions={
          <Button onClick={() => setAdding(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add {role}
          </Button>
        }
      />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs
          label="Account type"
          value={role}
          onChange={(r) => query.set({ role: r, q: undefined, status: undefined })}
          options={[
            { value: "student", label: "Students" },
            { value: "teacher", label: "Teachers" },
          ]}
        />
        <div className="flex flex-1 flex-wrap items-center justify-end gap-3">
          <div className="w-44">
            <SelectField label="Status" value={status} onChange={(e) => query.set({ status: e.target.value || undefined })}>
              <option value="">Any status</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
              {role === "teacher" && <option value="onboarding">Waiting</option>}
            </SelectField>
          </div>
          <div className="self-end">
            <SearchBox value={q} onSearch={(text) => query.set({ q: text || undefined })} placeholder={`Search ${word} by name or email`} />
          </div>
        </div>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {loading && !data ? (
        <Spinner />
      ) : data && data.items.length === 0 ? (
        <Empty>{q || status ? `No ${word} match.` : `No ${word} yet. Add the first one.`}</Empty>
      ) : data ? (
        <div className="overflow-x-auto rounded-xl border border-line-soft bg-white">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-line-soft bg-panel/60 text-xs uppercase tracking-wide text-subtle">
              <tr>
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-4 py-3 font-medium">{role === "student" ? "Learning needs" : "First sign-in"}</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Signed in last</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {data.items.map((u) => (
                <tr key={u.id} className="hover:bg-panel/50">
                  <td className="px-4 py-3">
                    <button onClick={() => setOpenId(u.id)} className="text-left font-medium text-brand hover:underline">
                      {u.name}
                    </button>
                    <p className="text-xs text-subtle">{u.email}</p>
                  </td>
                  <td className="px-4 py-3">
                    {role === "student" ? (
                      u.disability.map((d) => NEED_LABELS[d] ?? d).join(", ")
                    ) : u.firstSignInPending ? (
                      <Badge tone="amber">Not yet</Badge>
                    ) : (
                      <Badge tone="green">Done</Badge>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span className="flex flex-wrap items-center gap-1.5">
                      {statusBadge(u.status)}
                      {(u.warnings?.length ?? 0) > 0 && <Badge tone="amber">{u.warnings!.length} warning{u.warnings!.length === 1 ? "" : "s"}</Badge>}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-muted">{u.lastLoginAt ? pkt(u.lastLoginAt) : u.firstSignInPending ? "Not signed in yet" : "Never"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {data && <Pagination {...data} hrefFor={(p) => query.hrefWith({ page: p })} />}
      <CreateUserDialog role={role} open={adding} onClose={() => setAdding(false)} onCreated={() => setReload((n) => n + 1)} />
      <UserDetailsDialog id={openId} onClose={() => setOpenId(null)} onChanged={() => setReload((n) => n + 1)} />
    </>
  );
}

export default function UsersPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <UsersList />
    </Suspense>
  );
}
