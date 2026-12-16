import nodemailer, { type Transporter } from "nodemailer";
import { config } from "../../../../shared/config/index.js";
import { decryptSecret } from "../../../../shared/utils/index.js";
import type { Sender } from "../repository/emailRepository.js";

const TIMEOUTS = { connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000 };

/** Pooled transports, one per account, reused between emails (faster than a new TLS handshake each time). */
const pool = new Map<string, Transporter>();

export const transportFor = (sender: Sender): Transporter => {
  const key = `${sender._id}:${sender.host}:${sender.port}:${sender.user}`;
  let transport = pool.get(key);
  if (!transport) {
    const security = sender.security ?? "TLS";
    transport = nodemailer.createTransport({
      pool: true,
      maxConnections: 2,
      host: sender.host,
      port: sender.port,
      secure: security === "SSL",
      requireTLS: security === "STARTTLS",
      auth: { user: sender.user, pass: decryptSecret(sender.passEncrypted) },
      ...TIMEOUTS,
    });
    pool.set(key, transport);
  }
  return transport;
};

/** The .env account, used only when no admin email account exists. Null when not set up. */
let envTransport: Transporter | null | undefined;
export const envSmtpTransport = (): Transporter | null => {
  if (envTransport !== undefined) return envTransport;
  const { host, port, secure, user, pass } = config.smtp;
  envTransport = host && user && pass ? nodemailer.createTransport({ host, port, secure, auth: { user, pass }, ...TIMEOUTS }) : null;
  return envTransport;
};
