/**
 * Fallback text per email type, used only when the database has no template for the type
 * (normally the `email_templates` rows edited by admins are used). Same text as HunarHubApp.
 */
import { DEFAULT_TEMPLATES as BUILT_IN } from "./builtIn.js";

export interface DefaultTemplate {
  subject: string;
  bodyText: string;
  bodyHtml: string;
}

export const DEFAULT_TEMPLATES: Record<string, DefaultTemplate> = Object.fromEntries(
  BUILT_IN.map((t) => [t.key, { subject: t.subject, bodyText: t.bodyText, bodyHtml: t.bodyHtml }])
);

export { BUILT_IN };
export { defaultTemplate } from "./builtIn.js";
