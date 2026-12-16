"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Spinner } from "@/components/common/kit";
import { Alert } from "@/components/common/ui";
import { TemplateEditor } from "@/components/Email/TemplateEditor";
import { useApi } from "@/lib/useApi";
import { adminService } from "@/services/adminService";

function NewTemplate() {
  const typeKey = useSearchParams().get("type") ?? "";
  const { data, error } = useApi(adminService.templates);
  if (error) return <Alert tone="error">{error}</Alert>;
  if (!data) return <Spinner />;
  const type = data.types.find((t) => t.key === typeKey);
  if (!type) return <Alert tone="error">Choose an email type from the Templates page.</Alert>;
  return <TemplateEditor type={type} list={data} />;
}

export default function NewTemplatePage() {
  return (
    <Suspense fallback={<Spinner />}>
      <NewTemplate />
    </Suspense>
  );
}
