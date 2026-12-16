const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Fills {{name}} placeholders; values are HTML-escaped in the HTML part. */
export const renderTemplate = (template: string, vars: Record<string, string | number>, html: boolean): string =>
  template.replace(/\{\{(\w+)\}\}/g, (_, name: string) => {
    const value = String(vars[name] ?? "");
    return html ? escapeHtml(value) : value;
  });

/** The EduPercept frame around every email (same as HunarHubApp). Inline styles only. */
export const emailLayout = (bodyHtml: string): string => `<!doctype html><html><body style="margin:0;padding:0;background:#f3f4f6">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f6;padding:24px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;font-family:Lexend,Segoe UI,Arial,sans-serif;color:#111827;font-size:16px;line-height:1.6">
<tr><td style="background:#0a46a8;padding:18px 28px;color:#ffffff;font-size:20px;font-weight:700">EduPercept</td></tr>
<tr><td style="padding:28px">${bodyHtml}</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid #e5e7eb;color:#6b7280;font-size:13px">EduPercept: learning for everyone, with captions, sign language and a voice guide.</td></tr>
</table>
</td></tr>
</table>
</body></html>`;
