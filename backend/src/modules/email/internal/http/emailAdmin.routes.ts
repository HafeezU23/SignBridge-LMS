import { Router, type Request, type Response } from "express";
import { asyncHandler, authRateLimiter, docRoute, requirePermission, validateBody, validateParams, validateQuery } from "../../../../shared/index.js";
import { emailAccountsService as accounts } from "../services/emailAccounts.service.js";
import { emailSenderService } from "../services/emailSender.service.js";
import { emailTemplatesService as templates } from "../services/emailTemplates.service.js";
import {
  accountCreateSchema,
  accountTemplatesSchema,
  accountUpdateSchema,
  draftPreviewSchema,
  draftSchema,
  idParamsSchema,
  listQuerySchema,
  templateCreateSchema,
  templateTestSchema,
  templateUpdateSchema,
  testSchema,
} from "../validator/emailAdmin.validator.js";

const ok = (res: Response, data: unknown, message = "Done.") => res.status(200).json({ status: "success", message, data });
const id = (req: Request) => String(req.params.id);
const actor = (req: Request) => req.auth!.userId;

/** /api/email/admin: email accounts and templates (section platform_settings, as in HunarHubApp). */
export const makeEmailAdminRoutes = (): Router => {
  const router = Router();
  router.use(requirePermission("platform_settings"));
  const params = validateParams(idParamsSchema);

  // ---- accounts ----
  router.get("/accounts", validateQuery(listQuerySchema), asyncHandler(async (req, res) => {
    const { q, page } = req.query as unknown as { q: string; page: number };
    ok(res, await accounts.list(q, page));
  }));
  router.post("/accounts", validateBody(accountCreateSchema), asyncHandler(async (req, res) => ok(res, await accounts.create(actor(req), req.body), "Email account added.")));
  router.get("/accounts/:id", params, asyncHandler(async (req, res) => ok(res, await accounts.get(id(req)))));
  router.patch("/accounts/:id", params, validateBody(accountUpdateSchema), asyncHandler(async (req, res) => ok(res, await accounts.update(actor(req), id(req), req.body), "Saved.")));
  router.delete("/accounts/:id", params, asyncHandler(async (req, res) => ok(res, await accounts.remove(actor(req), id(req)), "Email account deleted.")));
  router.post("/accounts/:id/main", params, asyncHandler(async (req, res) => ok(res, await accounts.makeMain(actor(req), id(req)), "This is now the main account.")));
  router.post("/accounts/:id/templates", params, validateBody(accountTemplatesSchema), asyncHandler(async (req, res) =>
    ok(res, await accounts.setTemplates(actor(req), id(req), req.body.templateIds), "Saved.")));
  router.post("/accounts/:id/test", authRateLimiter, params, validateBody(testSchema), asyncHandler(async (req, res) => {
    const result = await accounts.test(actor(req), id(req), req.body.to);
    ok(res, result, result.sent ? `Test email sent to ${req.body.to}.` : "The mail server refused the test email.");
  }));

  // ---- templates ----
  router.get("/templates", asyncHandler(async (_req, res) => ok(res, await templates.list())));
  router.post("/templates", validateBody(templateCreateSchema), asyncHandler(async (req, res) => ok(res, await templates.create(actor(req), req.body), "Template saved.")));
  router.post("/templates/preview", validateBody(draftPreviewSchema), asyncHandler(async (req, res) =>
    ok(res, templates.renderDraft(req.body.type, req.body.subject, req.body.bodyHtml))));
  router.get("/templates/:id", params, asyncHandler(async (req, res) => ok(res, await templates.get(id(req)))));
  router.patch("/templates/:id", params, validateBody(templateUpdateSchema), asyncHandler(async (req, res) => ok(res, await templates.update(actor(req), id(req), req.body), "Template saved.")));
  router.delete("/templates/:id", params, asyncHandler(async (req, res) => ok(res, await templates.remove(actor(req), id(req)), "Template deleted.")));
  router.post("/templates/:id/use", params, asyncHandler(async (req, res) => ok(res, await templates.use(actor(req), id(req)), "This template is now in use.")));
  router.post("/templates/:id/restore", params, asyncHandler(async (req, res) => ok(res, await templates.restore(actor(req), id(req)), "The original text is back.")));
  router.post("/templates/:id/preview", params, validateBody(draftSchema), asyncHandler(async (req, res) => ok(res, await templates.preview(id(req), req.body))));
  router.post("/templates/:id/test", authRateLimiter, params, validateBody(templateTestSchema), asyncHandler(async (req, res) => {
    const template = await templates.find(id(req));
    const rendered = await templates.preview(id(req), { subject: req.body.subject, bodyHtml: req.body.bodyHtml });
    try {
      await emailSenderService.sendRendered(template, { to: req.body.to, subject: `[Test] ${rendered.subject}`, text: rendered.text, html: rendered.html });
      ok(res, { sent: true }, `Test email sent to ${req.body.to}.`);
    } catch (error) {
      ok(res, { sent: false, message: error instanceof Error ? error.message : String(error) }, "The test email could not be sent.");
    }
  }));

  const tag = "Admin: emails";
  const doc = (method: "get" | "post" | "patch" | "delete", path: string, summary: string, opts = {}) => docRoute(method, `/api/email/admin${path}`, tag, summary, ["admin"], opts);
  doc("get", "/accounts", "Email accounts, 10 a page (main first)", { query: listQuerySchema });
  doc("post", "/accounts", "Add an email account (password encrypted)", { body: accountCreateSchema });
  doc("get", "/accounts/{id}", "One email account (never the password)");
  doc("patch", "/accounts/{id}", "Change an email account (blank password = keep)", { body: accountUpdateSchema });
  doc("delete", "/accounts/{id}", "Delete an email account");
  doc("post", "/accounts/{id}/main", "Make it the main account");
  doc("post", "/accounts/{id}/templates", "Choose the emails this account sends", { body: accountTemplatesSchema });
  doc("post", "/accounts/{id}/test", "Send a test email with this account", { body: testSchema });
  doc("get", "/templates", "Every email type with its templates, and the accounts");
  doc("post", "/templates", "Create a custom template", { body: templateCreateSchema });
  doc("post", "/templates/preview", "Preview an unsaved template", { body: draftPreviewSchema });
  doc("get", "/templates/{id}", "One template with its text and example values");
  doc("patch", "/templates/{id}", "Edit a template (HTML cleaned, unknown {{values}} refused)", { body: templateUpdateSchema });
  doc("delete", "/templates/{id}", "Delete a custom template");
  doc("post", "/templates/{id}/use", "Use this template for its email type");
  doc("post", "/templates/{id}/restore", "Restore a built-in template's original text");
  doc("post", "/templates/{id}/preview", "Preview a saved template, optionally with draft changes", { body: draftSchema });
  doc("post", "/templates/{id}/test", "Send a test of a template (draft changes allowed)", { body: templateTestSchema });
  return router;
};
