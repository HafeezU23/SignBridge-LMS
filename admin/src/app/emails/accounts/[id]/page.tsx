"use client";

import { useParams } from "next/navigation";
import { Spinner } from "@/components/common/kit";
import { Alert } from "@/components/common/ui";
import { AccountEditor } from "@/components/Email/AccountEditor";
import { useApi } from "@/lib/useApi";
import { adminService } from "@/services/adminService";

export default function EditAccountPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error } = useApi(() => adminService.emailAccount(id), id);
  if (error) return <Alert tone="error">{error}</Alert>;
  return data ? <AccountEditor key={data.id} account={data} /> : <Spinner />;
}
