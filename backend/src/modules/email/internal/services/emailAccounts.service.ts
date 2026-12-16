/**
 * Email accounts (admin "Emails", same rules as HunarHubApp `email/accounts.ts`): passwords encrypted and
 * never sent back; exactly one main account while any exist; an address is added once; deleting an
 * account removes it from every template's senders.
 */
import mongoose from "mongoose";
import nodemailer from "nodemailer";
import { aggregatePage, cleanSearch, config, conflict, decryptSecret, encryptSecret, notFound, searchStage } from "../../../../shared/index.js";
import { EMAIL_PROVIDER_PRESETS, type EmailProvider } from "../constants/emailTypes.js";
import { EmailTemplateModel, SmtpProfileModel, type ISmtpProfile } from "../models/emailConfig.model.js";
import type { AccountCreateInput, AccountUpdateInput } from "../validator/emailAdmin.validator.js";
import { logEmailEvent } from "./ports.js";

type TemplateRef = { _id: unknown; name: string; type: string; senderIds?: unknown[] | null };

const view = (a: ISmtpProfile, templates: TemplateRef[]) => {
  const id = String(a._id);
  const provider = (a.provider ?? "custom") as EmailProvider;
  return {
    id,
    provider,
    providerLabel: EMAIL_PROVIDER_PRESETS[provider]?.label ?? "Custom",
    host: a.host,
    port: a.port,
    security: a.security ?? "TLS",
    username: a.user === a.fromEmail ? "" : a.user,
    fromEmail: a.fromEmail,
    fromName: a.fromName,
    isDefault: Boolean(a.isDefault),
    isActive: a.isActive !== false,
    sentCount: a.sentCount ?? 0,
    lastSentAt: a.lastSentAt ?? null,
    lastError: a.lastError ?? null,
    lastErrorAt: a.lastErrorAt ?? null,
    createdAt: a.createdAt ?? null,
    templates: templates.filter((t) => (t.senderIds ?? []).some((s) => String(s) === id)).map((t) => ({ id: String(t._id), name: t.name, type: t.type })),
  };
};
export type AccountView = ReturnType<typeof view>;

const templatesInUse = () => EmailTemplateModel.find({ inUse: true }).select("name type senderIds").sort({ type: 1 }).lean<TemplateRef[]>().exec();
const missing = () => notFound("This email account does not exist.", { code: "NOT_FOUND" });
const taken = () => conflict("This email address is already added.", { code: "EMAIL_TAKEN" });

const ensureOneMain = async () => {
  if (await SmtpProfileModel.exists({ isDefault: true })) return;
  const next = (await SmtpProfileModel.findOne({ isActive: true }).sort({ createdAt: 1 })) ?? (await SmtpProfileModel.findOne().sort({ createdAt: 1 }));
  if (next) await SmtpProfileModel.updateOne({ _id: next._id }, { $set: { isDefault: true } });
};

const setSenderOf = async (accountId: mongoose.Types.ObjectId, templateIds: string[]) => {
  const ids = templateIds.map((t) => new mongoose.Types.ObjectId(t));
  await EmailTemplateModel.updateMany({ _id: { $nin: ids }, senderIds: accountId }, { $pull: { senderIds: accountId } });
  if (ids.length) await EmailTemplateModel.updateMany({ _id: { $in: ids } }, { $addToSet: { senderIds: accountId } });
};

export const makeEmailAccountsService = () => {
  const get = async (id: string) => {
    const [account, templates] = await Promise.all([SmtpProfileModel.findById(id).lean<ISmtpProfile>().exec(), templatesInUse()]);
    if (!account) throw missing();
    return view(account, templates);
  };

  const list = async (q: string, page: number) => {
    const match = searchStage(q, ["fromEmail", "fromName", "host", "provider"]);
    const [result, templates, total] = await Promise.all([
      aggregatePage<ISmtpProfile>(SmtpProfileModel, { filter: match ? [match] : [], sort: { isDefault: -1, createdAt: 1, _id: 1 }, page, perRow: [{ $unset: "passEncrypted" }] }),
      templatesInUse(),
      SmtpProfileModel.countDocuments(),
    ]);
    const { items, total: matching, ...paging } = result;
    return {
      ...paging,
      q: cleanSearch(q),
      accounts: items.map((a) => view(a, templates)),
      total,
      matching,
      /** Used only when no account here can send: SMTP_* in backend/.env. */
      envFallback: config.smtp.host && config.smtp.user ? { fromEmail: config.smtp.fromEmail || config.smtp.user } : null,
      presets: EMAIL_PROVIDER_PRESETS,
    };
  };

  const create = async (actorId: string, input: AccountCreateInput) => {
    if (await SmtpProfileModel.exists({ fromEmail: input.fromEmail })) throw taken();
    const isDefault = (await SmtpProfileModel.countDocuments()) === 0 || input.isDefault;
    if (isDefault) await SmtpProfileModel.updateMany({ isDefault: true }, { $set: { isDefault: false } });
    const doc = await SmtpProfileModel.create({
      provider: input.provider,
      host: input.host,
      port: input.port,
      security: input.security,
      user: input.username || input.fromEmail,
      passEncrypted: encryptSecret(input.password),
      fromName: input.fromName,
      fromEmail: input.fromEmail,
      isDefault,
      isActive: input.isActive,
    });
    await setSenderOf(doc._id, input.templateIds);
    logEmailEvent(actorId, "email_account.create", "email_account", String(doc._id), { label: doc.fromEmail });
    return get(String(doc._id));
  };

  const update = async (actorId: string, id: string, input: AccountUpdateInput) => {
    const current = await SmtpProfileModel.findById(id).lean<ISmtpProfile>().exec();
    if (!current) throw missing();
    if (input.fromEmail && input.fromEmail !== current.fromEmail && (await SmtpProfileModel.exists({ fromEmail: input.fromEmail, _id: { $ne: id } }))) throw taken();
    const { password, username, ...rest } = input;
    const set: Record<string, unknown> = { ...rest };
    const fromEmail = input.fromEmail ?? current.fromEmail;
    if (username !== undefined) set.user = username || fromEmail;
    else if (input.fromEmail && current.user === current.fromEmail) set.user = fromEmail;
    if (password) set.passEncrypted = encryptSecret(password);
    if (password || input.host || input.port || input.security || username !== undefined) set.lastError = null;
    await SmtpProfileModel.updateOne({ _id: id }, { $set: set });
    if (input.isActive === false && current.isDefault) {
      const other = await SmtpProfileModel.findOne({ _id: { $ne: id }, isActive: true }).sort({ createdAt: 1 });
      if (other) {
        await SmtpProfileModel.updateOne({ _id: id }, { $set: { isDefault: false } });
        await SmtpProfileModel.updateOne({ _id: other._id }, { $set: { isDefault: true } });
      }
    }
    const onlyToggle = input.isActive !== undefined && Object.keys(input).length === 1;
    logEmailEvent(actorId, onlyToggle ? (input.isActive ? "email_account.enable" : "email_account.disable") : "email_account.update", "email_account", id, { label: fromEmail });
    return get(id);
  };

  const makeMain = async (actorId: string, id: string) => {
    const account = await SmtpProfileModel.findById(id).lean<ISmtpProfile>().exec();
    if (!account) throw missing();
    await SmtpProfileModel.updateMany({ _id: { $ne: id }, isDefault: true }, { $set: { isDefault: false } });
    await SmtpProfileModel.updateOne({ _id: id }, { $set: { isDefault: true, isActive: true } });
    logEmailEvent(actorId, "email_account.make_main", "email_account", id, { label: account.fromEmail });
    return get(id);
  };

  const setTemplates = async (actorId: string, id: string, templateIds: string[]) => {
    const account = await SmtpProfileModel.findById(id).lean<ISmtpProfile>().exec();
    if (!account) throw missing();
    await setSenderOf(account._id, templateIds);
    logEmailEvent(actorId, "email_account.templates", "email_account", id, { label: account.fromEmail });
    return get(id);
  };

  const remove = async (actorId: string, id: string) => {
    const account = await SmtpProfileModel.findByIdAndDelete(id).lean<ISmtpProfile>().exec();
    if (!account) throw missing();
    await EmailTemplateModel.updateMany({ senderIds: account._id }, { $pull: { senderIds: account._id } });
    await ensureOneMain();
    logEmailEvent(actorId, "email_account.delete", "email_account", id, { label: account.fromEmail });
    return { deleted: true };
  };

  /** Sends one email with exactly this account and returns the mail server's answer. */
  const test = async (actorId: string, id: string, to: string) => {
    const account = await SmtpProfileModel.findById(id).select("+passEncrypted").lean<ISmtpProfile>().exec();
    if (!account) throw missing();
    const security = account.security ?? "TLS";
    const transport = nodemailer.createTransport({
      host: account.host,
      port: account.port,
      secure: security === "SSL",
      requireTLS: security === "STARTTLS",
      auth: { user: account.user, pass: decryptSecret(account.passEncrypted) },
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 30_000,
    });
    try {
      await transport.sendMail({
        from: { name: account.fromName, address: account.fromEmail },
        to,
        subject: "EduPercept test email",
        text: `This is a test from the EduPercept admin website, sent with ${account.fromEmail}. If you can read this, the account works.`,
      });
      await SmtpProfileModel.updateOne({ _id: id }, { $set: { lastSentAt: new Date(), lastError: null }, $inc: { sentCount: 1 } });
      logEmailEvent(actorId, "email_account.test", "email_account", id, { label: account.fromEmail, to });
      return { sent: true as const };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await SmtpProfileModel.updateOne({ _id: id }, { $set: { lastError: message.slice(0, 500), lastErrorAt: new Date() } });
      return { sent: false as const, message };
    } finally {
      transport.close();
    }
  };

  return Object.freeze({ list, get, create, update, makeMain, setTemplates, remove, test });
};

export const emailAccountsService = makeEmailAccountsService();
