import { config } from "../../../../shared/config/index.js";
import { logger } from "../../../../shared/logger/index.js";
import { emailRepository, type Sender } from "../repository/emailRepository.js";
import { envSmtpTransport, transportFor } from "../config/nodemailer.js";
import { emailLayout, renderTemplate } from "../templates/layout.js";
import { DEFAULT_TEMPLATES } from "../templates/defaults.js";

export interface TemplateEmail {
  /** Email type (HunarHubApp EMAIL_TYPES), e.g. "otp" */
  type: string;
  to: string;
  vars: Record<string, string | number>;
}

interface Message {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/**
 * Same rules as HunarHubApp's mailer:
 * 1. the template in use for the type; 2. its accounts taking turns (round robin) with fail-over;
 * 3. none chosen -> main account; 4. no account -> .env SMTP; 5. nothing -> log it (development only).
 */
export const makeEmailSenderService = (repo = emailRepository) => {
  const sendersFor = async (template: { _id: any; senderIds?: any[] } | null): Promise<Sender[]> => {
    const ids = template?.senderIds ?? [];
    if (template && ids.length) {
      const found = await repo.findActiveSenders(ids);
      const ordered = ids.map((id) => found.find((f) => String(f._id) === String(id))).filter((s): s is Sender => Boolean(s));
      if (ordered.length) {
        const turn = ordered.length > 1 ? (await repo.nextTurn(template._id)) % ordered.length : 0;
        return [...ordered.slice(turn), ...ordered.slice(0, turn)];
      }
    }
    const main = await repo.findMainSender();
    return main ? [main] : [];
  };

  const deliver = async (senders: Sender[], message: Message): Promise<void> => {
    let lastError: unknown;
    for (const sender of senders) {
      try {
        await transportFor(sender).sendMail({ from: { name: sender.fromName, address: sender.fromEmail }, ...message });
        repo.recordSend(sender._id, null).catch(() => {});
        return;
      } catch (error) {
        lastError = error;
        repo.recordSend(sender._id, error).catch(() => {});
        logger.warn({ from: sender.fromEmail, err: error }, "email account failed, trying the next one");
      }
    }
    if (senders.length) throw lastError;

    const env = envSmtpTransport();
    if (env) {
      await env.sendMail({ from: { name: config.smtp.fromName, address: config.smtp.fromEmail || config.smtp.user }, ...message });
      return;
    }
    if (config.isProduction) throw new Error("No email account is set up.");
    // Development without any account: the email goes to the log so codes can still be used.
    logger.info({ to: message.to, subject: message.subject, text: message.text }, "EMAIL (not sent: no email account set up)");
  };

  const sendTemplate = async ({ type, to, vars }: TemplateEmail): Promise<void> => {
    const template = (await repo.findTemplate(type)) ?? null;
    const source = template ?? DEFAULT_TEMPLATES[type];
    if (!source) throw new Error(`Email template "${type}" is missing.`);
    const values = { appUrl: config.frontendUrls.student, ...vars };
    await deliver(await sendersFor(template), {
      to,
      subject: renderTemplate(source.subject, values, false),
      text: renderTemplate(source.bodyText, values, false),
      html: emailLayout(renderTemplate(source.bodyHtml, values, true)),
    });
  };

  /** For notices after an action already happened: failures are logged, never thrown. */
  const trySendTemplate = async (email: TemplateEmail): Promise<boolean> => {
    try {
      await sendTemplate(email);
      return true;
    } catch (err) {
      logger.warn({ type: email.type, err }, "notice email not sent");
      return false;
    }
  };

  /** A finished message sent the way a template's emails go (its accounts, else the main one). Admin tests. */
  const sendRendered = async (template: { _id: any; senderIds?: any[] } | null, message: Message): Promise<void> =>
    deliver(await sendersFor(template), message);

  return Object.freeze({ sendTemplate, trySendTemplate, sendRendered });
};

export type EmailSenderService = ReturnType<typeof makeEmailSenderService>;
export const emailSenderService = makeEmailSenderService();
