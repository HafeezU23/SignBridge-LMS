"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge, Checkbox, Dialog, PageHeader, TextField } from "@/components/common/kit";
import { Alert, Button, Card } from "@/components/common/ui";
import { errorMessage, fieldErrors } from "@/lib/api";
import { adminService } from "@/services/adminService";
import type { EmailType, RenderedEmail, TemplateDetail, TemplateList } from "@/types";
import { RichEmailEditor } from "./RichEmailEditor";

/** New custom template (`template` missing) or edit of a saved one. Preview and test use the unsaved draft. */
export function TemplateEditor({ type, template, list }: { type: EmailType; template?: TemplateDetail; list: TemplateList }) {
  const router = useRouter();
  const builtIn = template?.builtIn ?? false;
  const original = type.templates.find((t) => t.builtIn);
  const [name, setName] = useState(template?.name ?? "");
  const [subject, setSubject] = useState(template?.subject ?? original?.subject ?? "");
  const [bodyHtml, setBodyHtml] = useState(template?.bodyHtml ?? "");
  const [senderIds, setSenderIds] = useState<string[]>(template?.senders.map((s) => s.id) ?? []);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<RenderedEmail | null>(null);
  const [testTo, setTestTo] = useState("");
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [current, setCurrent] = useState(template);

  const variables = [...Object.keys(type.variables).filter((v) => v !== "appUrl"), "appUrl"];

  const run = async (what: string, fn: () => Promise<void>) => {
    setBusy(what);
    setError("");
    setNotice("");
    setFields({});
    try {
      await fn();
    } catch (err) {
      setFields(fieldErrors(err));
      setError(errorMessage(err));
    } finally {
      setBusy("");
    }
  };

  const applySaved = (t: TemplateDetail, message: string) => {
    setCurrent(t);
    setSubject(t.subject);
    setBodyHtml(t.bodyHtml);
    setName(t.name);
    setNotice(message);
  };

  const save = () =>
    run("save", async () => {
      if (current) {
        const res = await adminService.updateTemplate(current.id, { ...(builtIn ? {} : { name: name.trim() }), subject: subject.trim(), bodyHtml, senderIds });
        applySaved(res.data!, res.message);
      } else {
        const res = await adminService.createTemplate({ type: type.key, name: name.trim(), subject: subject.trim(), bodyHtml, senderIds });
        router.replace(`/emails/templates/${res.data!.id}`);
      }
    });

  return (
    <>
      <PageHeader
        title={current ? (builtIn ? `${type.name} (built-in)` : current.name) : `New template: ${type.name}`}
        description={type.description}
        actions={
          current && (
            <span className="flex gap-1.5">
              {current.inUse ? <Badge tone="green">In use</Badge> : <Badge tone="grey">Not in use</Badge>}
              {builtIn && current.changed && <Badge tone="amber">Changed</Badge>}
            </span>
          )
        }
      />
      <form
        noValidate
        className="grid gap-6 xl:grid-cols-[1fr_320px]"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="space-y-6">
          {error && <Alert tone="error">{error}</Alert>}
          {notice && <Alert tone="success">{notice}</Alert>}
          <Card>
            <div className="space-y-4">
              {!builtIn && <TextField label="Template name (only admins see it)" required value={name} onChange={(e) => setName(e.target.value)} error={fields.name} maxLength={100} />}
              <TextField label="Subject" required value={subject} onChange={(e) => setSubject(e.target.value)} error={fields.subject} maxLength={300} />
              <div>
                <p className="mb-1.5 text-[13px] font-medium">Email text</p>
                <RichEmailEditor value={bodyHtml} onChange={setBodyHtml} variables={variables} error={fields.bodyHtml} />
              </div>
            </div>
          </Card>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" busy={busy === "save"} busyLabel="Saving...">
              {current ? "Save" : "Create template"}
            </Button>
            <Button
              type="button"
              variant="outline"
              busy={busy === "preview"}
              onClick={() =>
                run("preview", async () => {
                  setPreview(
                    current ? await adminService.previewTemplate(current.id, { subject: subject.trim(), bodyHtml }) : await adminService.previewDraft({ type: type.key, subject: subject.trim(), bodyHtml })
                  );
                })
              }
            >
              Preview
            </Button>
            <Link href="/emails/templates" className="flex h-11 items-center rounded-md border border-line bg-white px-5 text-sm font-medium hover:bg-panel">
              Back
            </Link>
          </div>
        </div>

        <div className="space-y-6">
          <Card title="Sent by">
            <p className="mb-3 text-sm text-muted">Two or more take turns and stand in for each other. None = the main account.</p>
            {list.accounts.length ? (
              <div className="space-y-2">
                {list.accounts.map((a) => (
                  <Checkbox
                    key={a.id}
                    label={a.fromEmail}
                    hint={[a.isDefault && "Main", !a.isActive && "Switched off"].filter(Boolean).join(" · ") || undefined}
                    checked={senderIds.includes(a.id)}
                    onChange={(on) => setSenderIds((ids) => (on ? [...ids, a.id] : ids.filter((x) => x !== a.id)))}
                  />
                ))}
              </div>
            ) : (
              <p className="text-sm text-subtle">No email accounts yet.</p>
            )}
          </Card>
          {current && (
            <Card title="Send a test">
              <div className="space-y-3">
                {testResult && <Alert tone={testResult.ok ? "success" : "error"}>{testResult.text}</Alert>}
                <TextField label="Send to" type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} />
                <p className="text-xs text-subtle">Uses the text on screen (saved or not) and the example values.</p>
                <Button
                  type="button"
                  variant="outline"
                  busy={busy === "test"}
                  disabled={!testTo.trim()}
                  onClick={() =>
                    run("test", async () => {
                      setTestResult(null);
                      const res = await adminService.testTemplate(current.id, { to: testTo.trim(), subject: subject.trim(), bodyHtml });
                      setTestResult({ ok: Boolean(res.data?.sent), text: res.data?.sent ? res.message : `${res.message} ${res.data?.message ?? ""}` });
                    })
                  }
                >
                  Send test
                </Button>
              </div>
            </Card>
          )}
          {current && (!current.inUse || !builtIn || current.changed) && (
            <Card title="More">
              <div className="flex flex-col items-start gap-2">
                {!current.inUse && (
                  <Button type="button" variant="outline" busy={busy === "use"} onClick={() => run("use", async () => {
                    const res = await adminService.useTemplate(current.id);
                    applySaved(res.data!, res.message);
                  })}>
                    Use this template
                  </Button>
                )}
                {builtIn && current.changed && (
                  <Button type="button" variant="outline" busy={busy === "restore"} onClick={() => run("restore", async () => {
                    const res = await adminService.restoreTemplate(current.id);
                    applySaved(res.data!, res.message);
                  })}>
                    Restore the original text
                  </Button>
                )}
                {!builtIn &&
                  (confirmDelete ? (
                    <span className="flex gap-2">
                      <Button
                        type="button"
                        className="bg-danger hover:bg-danger/90"
                        busy={busy === "delete"}
                        onClick={() =>
                          run("delete", async () => {
                            await adminService.deleteTemplate(current.id);
                            router.replace("/emails/templates");
                          })
                        }
                      >
                        Yes, delete
                      </Button>
                      <Button type="button" variant="outline" onClick={() => setConfirmDelete(false)}>
                        Keep
                      </Button>
                    </span>
                  ) : (
                    <Button type="button" variant="outline" className="text-danger" onClick={() => setConfirmDelete(true)}>
                      Delete template
                    </Button>
                  ))}
                {!builtIn && current.inUse && <p className="text-xs text-subtle">If you delete it, the built-in template is used again.</p>}
              </div>
            </Card>
          )}
        </div>
      </form>

      <Dialog open={Boolean(preview)} onClose={() => setPreview(null)} title="Preview (example values)" wide>
        {preview && (
          <div className="space-y-3">
            <p className="text-sm">
              <span className="text-subtle">Subject:</span> <strong>{preview.subject}</strong>
            </p>
            {/* sandbox without scripts: the email HTML can never run code here */}
            <iframe title="Email preview" sandbox="" srcDoc={preview.html} className="h-[60vh] w-full rounded-lg border border-line-soft" />
            <details className="text-sm">
              <summary className="cursor-pointer text-brand">Plain-text version</summary>
              <pre className="mt-2 whitespace-pre-wrap rounded-md bg-panel p-3 text-xs">{preview.text}</pre>
            </details>
          </div>
        )}
      </Dialog>
    </>
  );
}
