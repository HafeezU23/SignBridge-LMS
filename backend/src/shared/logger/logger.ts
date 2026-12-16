import path from "node:path";
import pino from "pino";
import { getRequestContext } from "../requestContext/requestContext.js";
import { config } from "../config/config.js";

const logsDir = path.resolve(process.cwd(), "logs");

const targets: pino.TransportTargetOptions[] = config.isTest
  ? [{ target: "pino/file", options: { destination: path.join(logsDir, "test.log"), mkdir: true }, level: config.logger.level }]
  : [
      config.isProduction
        ? { target: "pino/file", options: { destination: 1 }, level: config.logger.level }
        : {
            target: "pino-pretty",
            options: { colorize: true, translateTime: "SYS:standard", ignore: "pid,hostname" },
            level: config.logger.level,
          },
      { target: "pino/file", options: { destination: path.join(logsDir, "app.log"), mkdir: true }, level: config.logger.level },
      { target: "pino/file", options: { destination: path.join(logsDir, "error.log"), mkdir: true }, level: "error" },
    ];

export const logger = pino(
  {
    level: config.logger.level,
    redact: {
      paths: [
        "req.headers.authorization",
        "req.headers.cookie",
        "req.headers.dpop",
        "*.password",
        "*.newPassword",
        "*.currentPassword",
        "*.token",
        "*.code",
        "*.secret",
        "password",
        "token",
        "accessToken",
        "refreshToken",
      ],
      remove: false,
    },
    mixin() {
      const ctx = getRequestContext();
      return ctx ? { requestId: ctx.requestId } : {};
    },
  },
  pino.transport({ targets })
);

export default logger;
