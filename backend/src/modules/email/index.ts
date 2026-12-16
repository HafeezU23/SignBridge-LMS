import type { Router } from "express";
import { makeEmailAdminRoutes } from "./internal/http/emailAdmin.routes.js";
import { emailSenderService, type TemplateEmail } from "./internal/services/emailSender.service.js";
import { setEmailActivity, type EmailActivity } from "./internal/services/ports.js";

export type { TemplateEmail, EmailActivity };

export interface EmailPublicApi {
  /** Sends now; throws if no account could send (used for codes, where the user must know). */
  sendTemplate(email: TemplateEmail): Promise<void>;
  /** Sends; logs and returns false on failure (notices after an action). */
  trySendTemplate(email: TemplateEmail): Promise<boolean>;
}

export interface EmailModule {
  name: "email";
  /** /api/email/admin/*: email accounts and templates (admin section platform_settings). */
  router: Router;
  api: EmailPublicApi;
}

/**
 * Email module: sending (HunarHubApp's `smtp_profiles` + `email_templates`, shared database) and the
 * admin "Emails" screens. Only src/app.ts imports this file.
 */
export const createEmailModule = (deps: { activity?: EmailActivity } = {}): EmailModule => {
  if (deps.activity) setEmailActivity(deps.activity);
  const router = makeEmailAdminRoutes();
  return Object.freeze({
    name: "email" as const,
    router,
    api: Object.freeze({
      sendTemplate: (email: TemplateEmail) => emailSenderService.sendTemplate(email),
      trySendTemplate: (email: TemplateEmail) => emailSenderService.trySendTemplate(email),
    }),
  });
};

export default createEmailModule;
