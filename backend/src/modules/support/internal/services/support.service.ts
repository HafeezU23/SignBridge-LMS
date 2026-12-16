/**
 * Help Center contact & admin replies service (port of HunarHubApp `support/requests.ts`).
 * Messages are saved before sending emails so a mail failure never loses a student/teacher request.
 */
import { randomBytes } from "node:crypto";
import mongoose, { type PipelineStage } from "mongoose";
import { aggregatePage, cleanSearch, config, logger, notFound, searchStage } from "../../../../shared/index.js";
import { SUPPORT_TOPIC_LABELS } from "../constants/support.js";
import { SupportRequestModel, type ISupportRequest } from "../models/supportRequest.model.js";
import type { SupportContactInput, SupportReplyInput } from "../validator/support.validator.js";
import type { SupportDeps } from "./ports.js";

const oid = (id: string) => new mongoose.Types.ObjectId(id);
const str = (v: unknown) => String(v);
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function newReference(): string {
  return `EP-H-${[...randomBytes(6)].map((b) => LETTERS[b % LETTERS.length]).join("")}`;
}

function view(r: ISupportRequest) {
  return {
    id: str(r._id),
    reference: r.reference,
    userId: str(r.userId),
    name: r.name,
    email: r.email,
    role: r.role,
    topic: r.topic,
    topicLabel: SUPPORT_TOPIC_LABELS[r.topic] ?? r.topic,
    subject: r.subject,
    message: r.message,
    status: r.status,
    teamNotified: Boolean(r.teamNotified),
    replies: (r.replies ?? []).map((x) => ({
      adminName: x.adminName ?? "",
      message: x.message,
      emailed: Boolean(x.emailed),
      sentAt: new Date(x.sentAt).toISOString(),
    })),
    closedAt: r.closedAt ? new Date(r.closedAt).toISOString() : null,
    createdAt: new Date(r.createdAt).toISOString(),
  };
}

export const makeSupportService = (deps: SupportDeps) => {
  const log = (actorId: string, action: string, targetId: string, meta: Record<string, unknown> = {}) =>
    void deps.activity?.log({ actorId, action, targetType: "support_request", targetId, meta }).catch(() => undefined);

  const createRequest = async (userId: string, input: SupportContactInput) => {
    const person = await deps.people.personById(userId);
    if (!person) throw notFound("Account not found.", { code: "NOT_FOUND" });

    const created = await SupportRequestModel.create({
      reference: newReference(),
      userId: oid(userId),
      name: person.name,
      email: person.email,
      role: person.role,
      topic: input.topic,
      subject: input.subject,
      message: input.message,
    });

    const vars = {
      reference: created.reference,
      name: person.name,
      email: person.email,
      role: person.role,
      topic: SUPPORT_TOPIC_LABELS[input.topic],
      subject: input.subject,
      message: input.message,
    };

    let teamNotified = false;
    const inbox = config.supportEmail;
    if (inbox) {
      try {
        await deps.mailer.sendTemplate({ to: inbox, type: "support_request", vars });
        teamNotified = true;
        await SupportRequestModel.updateOne({ _id: created._id }, { $set: { teamNotified } });
      } catch (err) {
        logger.error({ err, reference: created.reference }, "support email to team not sent");
      }
    } else {
      logger.warn({ reference: created.reference }, "SUPPORT_EMAIL is not configured; Help Center message saved without team email");
    }

    const confirmationSent = teamNotified
      ? await deps.mailer.trySendTemplate({ to: person.email, type: "support_received", vars })
      : false;

    log(userId, "support.contact", str(created._id), { topic: input.topic, reference: created.reference, teamNotified });
    return { reference: created.reference, teamNotified, confirmationSent };
  };

  const myRequests = async (userId: string) => {
    const rows = await SupportRequestModel.find({ userId: oid(userId) }).sort({ createdAt: -1 }).limit(30).lean<ISupportRequest[]>().exec();
    return rows.map(view);
  };

  const adminList = async (query: { status: string; q: string; page: number }) => {
    const filter: PipelineStage[] = [];
    if (query.status !== "all") filter.push({ $match: { status: query.status } });
    const search = searchStage(query.q, ["reference", "name", "email", "subject"]);
    if (search) filter.push(search);
    const [page, open, closed] = await Promise.all([
      aggregatePage<ISupportRequest>(SupportRequestModel, { filter, sort: { createdAt: -1, _id: -1 }, page: query.page }),
      SupportRequestModel.countDocuments({ status: "open" }),
      SupportRequestModel.countDocuments({ status: "closed" }),
    ]);
    return { ...page, items: page.items.map(view), status: query.status, q: cleanSearch(query.q), counts: { open, closed } };
  };

  const adminGet = async (id: string) => {
    const row = await SupportRequestModel.findById(id).lean<ISupportRequest>().exec();
    if (!row) throw notFound("This Help Center message does not exist.", { code: "NOT_FOUND" });
    return view(row);
  };

  const adminReply = async (id: string, input: SupportReplyInput, adminId: string) => {
    const request = await SupportRequestModel.findById(id);
    if (!request) throw notFound("This Help Center message does not exist.", { code: "NOT_FOUND" });
    const admin = await deps.people.personById(adminId);
    const emailed = await deps.mailer.trySendTemplate({
      to: request.email,
      type: "support_reply",
      vars: { name: request.name, reference: request.reference, subject: request.subject, reply: input.message },
    });
    request.replies.push({
      adminId: oid(adminId),
      adminName: admin?.name ?? "EduPercept team",
      message: input.message,
      emailed,
      sentAt: new Date(),
    });
    if (input.close) request.set({ status: "closed", closedAt: new Date() });
    await request.save();
    await deps.notifications.notify(
      str(request.userId),
      "info",
      `Answer to your Help Center message (${request.reference})`,
      input.message.slice(0, 2000)
    );
    log(adminId, "support.reply", id, { label: request.reference, emailed });
    return { item: view(request.toObject() as ISupportRequest), emailed };
  };

  const adminSetStatus = async (id: string, status: "open" | "closed", adminId: string) => {
    const row = await SupportRequestModel.findByIdAndUpdate(
      id,
      { $set: { status, closedAt: status === "closed" ? new Date() : null } },
      { returnDocument: "after" }
    )
      .lean<ISupportRequest>()
      .exec();
    if (!row) throw notFound("This Help Center message does not exist.", { code: "NOT_FOUND" });
    log(adminId, status === "closed" ? "support.close" : "support.reopen", id, { label: row.reference });
    return view(row);
  };

  return Object.freeze({ createRequest, myRequests, adminList, adminGet, adminReply, adminSetStatus });
};

export type SupportService = ReturnType<typeof makeSupportService>;
