import { Router, type Request, type Response } from "express";
import { asyncHandler, docRoute, notFound, requireRole } from "../../../../shared/index.js";
import type { CertificatesService } from "../services/certificates.service.js";

const ok = (res: Response, data: unknown, message = "Done.") => res.status(200).json({ status: "success", message, data });
const me = (req: Request) => req.auth!.userId;

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Karachi" });

function htmlPage(title: string, body: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${escapeHtml(title)} · EduPercept</title>
<style>
:root{color-scheme:light dark;--bg:#f6f7fb;--card:#fff;--ink:#111827;--muted:#4b5563;--brand:#0a46a8;--ok:#15803d;--bad:#b42318;--line:#d6dae3}
@media (prefers-color-scheme:dark){:root{--bg:#0f1729;--card:#18223a;--ink:#f3f4f6;--muted:#c3c8d4;--brand:#8db4ff;--ok:#4ade80;--bad:#fca5a5;--line:#2c3a58}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.6 system-ui,"Segoe UI",sans-serif}
main{max-width:640px;margin:0 auto;padding:40px 16px}h1{font-size:26px;margin:0 0 4px}.brand{color:var(--brand);font-weight:700;letter-spacing:.02em}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:24px;margin-top:20px}
.status{font-size:20px;font-weight:700;margin:0 0 12px}.ok{color:var(--ok)}.bad{color:var(--bad)}
dl{display:grid;grid-template-columns:auto 1fr;gap:8px 16px;margin:0}dt{font-weight:700}dd{margin:0;overflow-wrap:anywhere}
label{display:block;font-weight:700;margin-bottom:6px}input{width:100%;font:inherit;padding:10px 12px;border:2px solid var(--line);border-radius:10px;background:var(--card);color:var(--ink);text-transform:uppercase}
button{margin-top:12px;font:inherit;font-weight:700;padding:10px 18px;border:0;border-radius:10px;background:var(--brand);color:#fff;cursor:pointer}
input:focus,button:focus{outline:3px solid var(--brand);outline-offset:2px}p.muted{color:var(--muted)}
</style></head><body><main><p class="brand">EduPercept</p>${body}</main></body></html>`;
}

const verifyForm = (value = "") => `<form method="get" action="/verify" class="card"><label for="code">Certificate ID</label>
<input id="code" name="code" value="${escapeHtml(value)}" placeholder="EP-XXXX-XXXX" autocomplete="off" required maxlength="20"><button type="submit">Check</button></form>`;

export const makeCertificatesRouters = (certificates: CertificatesService): { router: Router; publicRouter: Router } => {
  const router = Router();
  router.get("/student", requireRole("student"), asyncHandler(async (req, res) => ok(res, await certificates.studentCertificates(me(req)))));

  const publicRouter = Router();
  publicRouter.get("/api/certificates/verify/:code", asyncHandler(async (req, res) => {
    const found = await certificates.verifyCertificate(String(req.params.code ?? ""));
    if (!found) throw notFound("No certificate has this ID.", { code: "NOT_FOUND" });
    res.set("Cache-Control", "no-store");
    ok(res, found);
  }));

  const renderVerify = asyncHandler(async (req, res) => {
    const code = String(req.params.code ?? req.query.code ?? "").trim().toUpperCase().slice(0, 20);
    res.set({ "Cache-Control": "no-store", "Content-Type": "text/html; charset=utf-8" });
    if (!code) {
      res.send(htmlPage("Check a certificate", `<h1>Check a certificate</h1><p class="muted">Type the ID printed at the bottom of an EduPercept certificate.</p>${verifyForm()}`));
      return;
    }
    const found = await certificates.verifyCertificate(code);
    if (!found) {
      res.status(404).send(htmlPage("Certificate not found", `<h1>Check a certificate</h1><div class="card" role="status"><p class="status bad">No certificate has the ID ${escapeHtml(code)}.</p><p class="muted">Check the ID for typing mistakes. A real EduPercept certificate ID looks like EP-7K2Q-9XMD.</p></div>${verifyForm(code)}`));
      return;
    }
    const status = found.valid
      ? `<p class="status ok">This certificate is real.</p>`
      : `<p class="status bad">This certificate was withdrawn and is no longer valid.</p>`;
    res.send(
      htmlPage(
        `Certificate ${found.code}`,
        `<h1>Certificate of completion</h1><div class="card" role="status">${status}<dl>
<dt>Learner</dt><dd>${escapeHtml(found.learner)}</dd>
<dt>Course</dt><dd>${escapeHtml(found.course)}</dd>
<dt>Teacher</dt><dd>${escapeHtml(found.teacher || "-")}</dd>
<dt>Lessons</dt><dd>${found.lessons}</dd>
<dt>Completed</dt><dd>${formatDate(found.completedAt)}</dd>
<dt>Certificate ID</dt><dd>${escapeHtml(found.code)}</dd></dl></div>${verifyForm()}`
      )
    );
  });

  publicRouter.get("/verify", renderVerify);
  publicRouter.get("/verify/:code", renderVerify);

  docRoute("get", "/api/certificates/student", "Certificates (student)", "Auto-issue completed course certificates and list earned/in-progress", ["student"]);
  docRoute("get", "/api/certificates/verify/{code}", "Certificates (public)", "Verify a certificate code (public)", ["public"], { secured: false });
  return { router, publicRouter };
};
