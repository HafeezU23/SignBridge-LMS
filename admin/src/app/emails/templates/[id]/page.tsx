"use client";

import { useParams } from "next/navigation";
import { Spinner } from "@/components/common/kit";
import { Alert } from "@/components/common/ui";
import { TemplateEditor } from "@/components/Email/TemplateEditor";
import { useApi } from "@/lib/useApi";
import { adminService } from "@/services/adminService";

export default function EditTemplatePage() {
  const { id } = useParams<{ id: string }>();
  const { data, error } = useApi(() => Promise.all([adminService.template(id), adminService.templates()]), id);
  if (error) return <Alert tone="error">{error}</Alert>;
  if (!data) return <Spinner />;
  const [template, list] = data;
  const type = list.types.find((t) => t.key === template.type)!;
  return <TemplateEditor key={template.id} type={type} template={template} list={list} />;
}
