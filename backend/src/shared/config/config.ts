import dotenv from "dotenv";

dotenv.config({ quiet: true });

/** JWT signing keys of one portal: "app" (students + teachers in the desktop app) or "admin" (admin website). */
export interface PortalJwtConfig {
  kid: string;
  privateKey: string;
  publicKey: string;
  previousKid?: string;
  previousPublicKey?: string;
  refreshExpiry: string;
}

export interface AppConfig {
  env: string;
  isProduction: boolean;
  isTest: boolean;
  port: number;
  publicOrigin: string;
  db: { url: string; name: string };
  encryptionKey: string;
  jwt: {
    issuer: string;
    audience: string;
    accessTokenExpiry: string;
    refreshReuseGraceSeconds: number;
    app: PortalJwtConfig;
    admin: PortalJwtConfig;
  };
  frontendUrls: { admin: string; student: string; teacher: string };
  smtp: { host: string; port: number; secure: boolean; user: string; pass: string; fromEmail: string; fromName: string };
  supportEmail: string;
  rateLimit: { apiMax: number; authMax: number };
  logger: { level: string };
  r2: { accountId: string; accessKeyId: string; secretAccessKey: string; bucket: string };
  uploads: { maxMaterialMB: number };
  video: { keyMasterKey: string; purgeAfterDays: number; runWorker: boolean };
  ai: { groqApiKey: string; groqSttModel: string; groqChatModel: string; geminiApiKey: string; geminiModel: string; geminiFallbackModel: string; geminiEmbedModel: string };
}

const required = (key: string): string => {
  const value = process.env[key]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${key}`);
  return value;
};

const optional = (key: string, fallback = ""): string => process.env[key]?.trim() || fallback;
const pem = (value: string): string => value.trim().replace(/\\n/g, "\n");
const url = (key: string, fallback: string): string => optional(key, fallback).replace(/\/+$/, "");

const portalJwt = (prefix: "APP" | "ADMIN", refreshDefault: string): PortalJwtConfig => {
  const previousKid = optional(`${prefix}_JWT_PREVIOUS_KID`);
  const previousPublicKey = optional(`${prefix}_JWT_PREVIOUS_PUBLIC_KEY`);
  return Object.freeze({
    kid: required(`${prefix}_JWT_KID`),
    privateKey: pem(required(`${prefix}_JWT_PRIVATE_KEY`)),
    publicKey: pem(required(`${prefix}_JWT_PUBLIC_KEY`)),
    ...(previousKid && previousPublicKey ? { previousKid, previousPublicKey: pem(previousPublicKey) } : {}),
    refreshExpiry: optional(`${prefix}_REFRESH_TOKEN_EXPIRY`, refreshDefault),
  });
};

const env = optional("NODE_ENV", "development");
const port = parseInt(optional("PORT", "5000"), 10);

export const config: AppConfig = Object.freeze({
  env,
  isProduction: env === "production",
  isTest: env === "test",
  port,
  publicOrigin: url("PUBLIC_ORIGIN", `http://localhost:${port}`),
  db: Object.freeze({ url: required("MONGODB_URI"), name: optional("MONGODB_DB", "hunarhub") }),
  encryptionKey: optional("APP_ENCRYPTION_KEY"),
  jwt: Object.freeze({
    issuer: optional("JWT_ISSUER", "edupercept-api"),
    audience: optional("JWT_AUDIENCE", "edupercept"),
    accessTokenExpiry: optional("ACCESS_TOKEN_EXPIRY", "10m"),
    refreshReuseGraceSeconds: parseInt(optional("REFRESH_REUSE_GRACE_SECONDS", "10"), 10),
    app: portalJwt("APP", "30d"),
    admin: portalJwt("ADMIN", "1d"),
  }),
  frontendUrls: Object.freeze({
    admin: url("ADMIN_FRONTEND_URL", "http://localhost:3001"),
    student: url("STUDENT_FRONTEND_URL", "http://localhost:3002"),
    teacher: url("TEACHER_FRONTEND_URL", "http://localhost:3003"),
  }),
  smtp: Object.freeze({
    host: optional("SMTP_HOST"),
    port: parseInt(optional("SMTP_PORT", "587"), 10),
    // "true"/"false"; empty = TLS from the start on port 465, STARTTLS otherwise (as HunarHubApp)
    secure: optional("SMTP_SECURE") ? optional("SMTP_SECURE") === "true" : optional("SMTP_PORT", "587") === "465",
    user: optional("SMTP_USER"),
    pass: optional("SMTP_PASS"),
    fromEmail: optional("SMTP_FROM_EMAIL"),
    fromName: optional("SMTP_FROM_NAME", "EduPercept"),
  }),
  supportEmail: optional("SUPPORT_EMAIL") || optional("ADMIN_EMAIL"),
  rateLimit: Object.freeze({
    apiMax: parseInt(optional("API_RATE_LIMIT", "600"), 10),
    authMax: parseInt(optional("AUTH_RATE_LIMIT", "20"), 10),
  }),
  logger: Object.freeze({ level: optional("LOG_LEVEL", env === "production" ? "info" : "debug") }),
  // Empty in tests (the in-memory storage double is used); storage refuses to start without it otherwise.
  r2: Object.freeze({
    accountId: optional("R2_ACCOUNT_ID"),
    accessKeyId: optional("R2_ACCESS_KEY_ID"),
    secretAccessKey: optional("R2_SECRET_ACCESS_KEY"),
    bucket: optional("R2_BUCKET", "hunarhub"),
  }),
  uploads: Object.freeze({ maxMaterialMB: parseInt(optional("MAX_MATERIAL_MB", "50"), 10) }),
  // Lesson videos: AES-128 HLS keys are sealed with this (base64, 32 bytes; SAME value as HunarHubApp so both
  // apps play the same lessons). Deleted lessons can be restored for purgeAfterDays, then files + keys go.
  video: Object.freeze({
    keyMasterKey: optional("VIDEO_KEY_MASTER_KEY"),
    purgeAfterDays: parseInt(optional("PURGE_AFTER_DAYS", "7"), 10),
    runWorker: optional("RUN_WORKER", "true") !== "false",
  }),
  // Speech-to-text (Groq Whisper), scanned-PDF OCR (Gemini), and assistant models/embeddings: optional in dev.
  ai: Object.freeze({
    groqApiKey: optional("GROQ_API_KEY"),
    groqSttModel: optional("GROQ_STT_MODEL", "whisper-large-v3-turbo"),
    groqChatModel: optional("GROQ_CHAT_MODEL", "openai/gpt-oss-120b"),
    geminiApiKey: optional("GEMINI_API_KEY"),
    geminiModel: optional("GEMINI_MODEL", "gemini-3.5-flash-lite"),
    geminiFallbackModel: optional("GEMINI_FALLBACK_MODEL", "gemini-3.1-flash-lite"),
    geminiEmbedModel: optional("GEMINI_EMBED_MODEL", "gemini-embedding-001"),
  }),
});

export default config;
