/**
 * Email templates (same rules as HunarHubApp `email/templates.ts`): every type has a built-in
 * template (editable, restorable, never deleted) plus any number of custom ones; one per type is
 * "in use"; a template may only use the {{values}} its type fills in; HTML is cleaned before saving.
 */
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { badRequest, config, forbidden, logger, notFound } from "../../../../shared/index.js";
import { EMAIL_TYPES, emailTypeInfo } from "../constants/emailTypes.js";
import { EmailTemplateModel, SmtpProfileModel, type IEmailTemplate, type ISmtpProfile } from "../models/emailConfig.model.js";
import { BUILT_IN, defaultTemplate } from "../templates/defaults.js";
import { cleanEmailHtml, htmlToText, placeholdersIn } from "../templates/html.js";
import { emailLayout, renderTemplate } from "../templates/layout.js";
import type { TemplateCreateInput, TemplateUpdateInput } from "../validator/emailAdmin.validator.js";
import { logEmailEvent } from "./ports.js";

const ALWAYS = ["appUrl"];
type SenderRow = Pick<ISmtpProfile, "_id" | "fromEmail" | "fromName" | "isActive" | "isDefault">;

let prepared: Promise<void> | null = null;

/**
 * Once per process: every built-in template exists (a fresh database gets them) and each type has one
 * in use. Never overwrites what an admin changed (HunarHubApp's seed did the same in Atlas).
 */
export const prepareEmailTemplates = (): Promise<void> => {
  // Three round trips in all (Atlas is far away: one query per template took seconds).
  prepared ??= (async () => {
    const builtIns = BUILT_IN.filter((t) => emailTypeInfo(t.key));
    await EmailTemplateModel.bulkWrite(
      builtIns.map((template) => ({
        updateOne: {
          filter: { key: template.key },
          update: { $setOnInsert: { ...template, type: template.key, name: emailTypeInfo(template.key)!.name, builtIn: true, inUse: false, senderIds: [], rrCursor: 0 } },
          upsert: true,
        },
      })),
      { ordered: false }
    );
    const withOneInUse = new Set((await EmailTemplateModel.distinct("type", { inUse: true })).map(String));
    const missing = builtIns.map((t) => t.key).filter((key) => !withOneInUse.has(key));
    if (missing.length) await EmailTemplateModel.updateMany({ key: { $in: missing } }, { $set: { inUse: true } });
  })().catch((err) => {
    prepared = null;
    logger.error({ err }, "email template preparation failed");
    throw err;
  });
  return prepared;
};

const view = (t: IEmailTemplate, senders: SenderRow[], withBody: boolean) => {
  const info = emailTypeInfo(t.type)!;
  const original = t.builtIn ? defaultTemplate(t.type) : undefined;
  return {
    id: String(t._id),
    type: t.type,
    typeName: info.name,
    group: info.group,
    name: t.name,
    builtIn: Boolean(t.builtIn),
    inUse: Boolean(t.inUse),
    subject: t.subject,
    changed: original ? original.subject !== t.subject || original.bodyHtml !== t.bodyHtml : false,
    senders: (t.senderIds ?? [])
      .map((id) => senders.find((s) => String(s._id) === String(id)))
      .filter((s): s is SenderRow => Boolean(s))
      .map((s) => ({ id: String(s._id), fromEmail: s.fromEmail, fromName: s.fromName, isActive: s.isActive !== false })),
    updatedAt: t.updatedAt ?? null,
    ...(withBody ? { bodyHtml: t.bodyHtml, variables: { ...info.variables, appUrl: config.frontendUrls.student } } : {}),
  };
};
export type TemplateView = ReturnType<typeof view>;

const senderList = () => SmtpProfileModel.find().select("fromEmail fromName isActive isDefault").sort({ isDefault: -1, createdAt: 1 }).lean<SenderRow[]>().exec();
const missing = () => notFound("This template does not exist.", { code: "NOT_FOUND" });

/** Cleans the HTML and checks every {{value}} is one this email type fills in. */
const checkContent = (type: string, subject: string, bodyHtml: string) => {
  const info = emailTypeInfo(type)!;
  const clean = cleanEmailHtml(bodyHtml);
  const text = htmlToText(clean);
  if (!text) throw badRequest("Write the email.", { code: "VALIDATION", issues: [{ field: "bodyHtml", message: "Write the email." }] });
  const known = [...Object.keys(info.variables), ...ALWAYS];
  const unknownIn = (value: string) => placeholdersIn(value).filter((p) => !known.includes(p));
  const issues = [
    ...unknownIn(subject).map(() => ({ field: "subject", message: `This email cannot fill in ${unknownIn(subject).map((p) => `{{${p}}}`).join(", ")}.` })).slice(0, 1),
    ...unknownIn(clean).map(() => ({ field: "bodyHtml", message: `This email cannot fill in ${unknownIn(clean).map((p) => `{{${p}}}`).join(", ")}.` })).slice(0, 1),
  ];
  if (issues.length) throw badRequest(issues.map((i) => i.message).join(" "), { code: "VALIDATION", issues });
  return { bodyHtml: clean, bodyText: text, variables: placeholdersIn(subject, clean) };
};

const knownSenders = async (ids: string[]) => {
  const unique = [...new Set(ids)];
  const found = await SmtpProfileModel.find({ _id: { $in: unique } }).distinct("_id");
  return unique.filter((id) => found.some((f) => String(f) === id)).map((id) => new mongoose.Types.ObjectId(id));
};

const meta = (name: string, type: string) => ({ label: name, type });

export const makeEmailTemplatesService = () => {
  const find = async (id: string) => {
    const t = await EmailTemplateModel.findById(id).lean<IEmailTemplate>().exec();
    if (!t || !emailTypeInfo(t.type)) throw missing();
    return t;
  };

  const get = async (id: string) => {
    await prepareEmailTemplates();
    const [t, senders] = await Promise.all([find(id), senderList()]);
    return view(t, senders, true);
  };

  const list = async () => {
    await prepareEmailTemplates();
    const [templates, senders] = await Promise.all([
      EmailTemplateModel.find({ type: { $in: EMAIL_TYPES.map((t) => t.key) } }).sort({ builtIn: -1, createdAt: 1 }).lean<IEmailTemplate[]>().exec(),
      senderList(),
    ]);
    return {
      types: EMAIL_TYPES.map((info) => ({ ...info, templates: templates.filter((t) => t.type === info.key).map((t) => view(t, senders, false)) })),
      accounts: senders.map((s) => ({ id: String(s._id), fromEmail: s.fromEmail, fromName: s.fromName, isActive: s.isActive !== false, isDefault: Boolean(s.isDefault) })),
    };
  };

  const create = async (actorId: string, input: TemplateCreateInput) => {
    await prepareEmailTemplates();
    const content = checkContent(input.type, input.subject, input.bodyHtml);
    const doc = await EmailTemplateModel.create({
      key: `${input.type}.${randomBytes(4).toString("hex")}`,
      type: input.type,
      name: input.name,
      builtIn: false,
      inUse: false,
      subject: input.subject,
      ...content,
      senderIds: await knownSenders(input.senderIds),
    });
    logEmailEvent(actorId, "email_template.create", "email_template", String(doc._id), meta(doc.name, doc.type));
    return get(String(doc._id));
  };

  const update = async (actorId: string, id: string, input: TemplateUpdateInput) => {
    const current = await find(id);
    const set: Record<string, unknown> = {};
    if (input.name !== undefined) set.name = input.name;
    if (input.subject !== undefined || input.bodyHtml !== undefined) {
      const subject = input.subject ?? current.subject;
      Object.assign(set, { subject }, checkContent(current.type, subject, input.bodyHtml ?? current.bodyHtml));
    }
    if (input.senderIds !== undefined) set.senderIds = await knownSenders(input.senderIds);
    await EmailTemplateModel.updateOne({ _id: id }, { $set: set });
    logEmailEvent(actorId, "email_template.update", "email_template", id, meta((set.name as string) ?? current.name, current.type));
    return get(id);
  };

  const use = async (actorId: string, id: string) => {
    const t = await find(id);
    await EmailTemplateModel.updateMany({ type: t.type, _id: { $ne: t._id } }, { $set: { inUse: false } });
    await EmailTemplateModel.updateOne({ _id: id }, { $set: { inUse: true } });
    logEmailEvent(actorId, "email_template.use", "email_template", id, meta(t.name, t.type));
    return get(id);
  };

  const restore = async (actorId: string, id: string) => {
    const t = await find(id);
    const original = t.builtIn ? defaultTemplate(t.type) : undefined;
    if (!original) throw forbidden("Only built-in templates have an original text.", { code: "NOT_BUILT_IN" });
    await EmailTemplateModel.updateOne(
      { _id: id },
      { $set: { subject: original.subject, bodyHtml: original.bodyHtml, bodyText: original.bodyText, variables: original.variables } }
    );
    logEmailEvent(actorId, "email_template.restore", "email_template", id, meta(t.name, t.type));
    return get(id);
  };

  const remove = async (actorId: string, id: string) => {
    const t = await find(id);
    if (t.builtIn) throw forbidden("Built-in templates cannot be deleted. You can restore their original text instead.", { code: "BUILT_IN" });
    await EmailTemplateModel.deleteOne({ _id: id });
    if (t.inUse) await EmailTemplateModel.updateOne({ type: t.type, builtIn: true }, { $set: { inUse: true } });
    logEmailEvent(actorId, "email_template.delete", "email_template", id, meta(t.name, t.type));
    return { deleted: true };
  };

  /** The finished email (frame + example values) for a draft of any type. */
  const renderDraft = (type: string, subject: string, bodyHtml: string) => {
    const info = emailTypeInfo(type);
    if (!info) throw missing();
    const content = checkContent(type, subject, bodyHtml);
    const vars = { ...info.variables, appUrl: config.frontendUrls.student };
    return {
      subject: renderTemplate(subject, vars, false),
      html: emailLayout(renderTemplate(content.bodyHtml, vars, true)),
      text: renderTemplate(content.bodyText, vars, false),
    };
  };

  const preview = async (id: string, draft: { subject?: string; bodyHtml?: string }) => {
    const t = await find(id);
    return renderDraft(t.type, draft.subject ?? t.subject, draft.bodyHtml ?? t.bodyHtml);
  };

  return Object.freeze({ list, get, create, update, use, restore, remove, renderDraft, preview, find });
};

export const emailTemplatesService = makeEmailTemplatesService();
