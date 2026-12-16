import http from "node:http";
import { createApp } from "./src/app.js";
import { config } from "./src/shared/config/index.js";
import { logger } from "./src/shared/logger/index.js";
import { connectDB, disconnectDB } from "./src/shared/db/index.js";
import { worker } from "./src/shared/worker/index.js";

const start = async (): Promise<void> => {
  try {
    await connectDB();
    const server = http.createServer(createApp());
    // Background jobs (lesson videos) and the daily purge; RUN_WORKER=false to run them elsewhere
    if (config.video.runWorker) worker.start();
    server.keepAliveTimeout = 65_000;

    server.on("error", (err: NodeJS.ErrnoException) => {
      logger.error(err.code === "EADDRINUSE" ? `Port ${config.port} is already in use.` : { err }, "server error");
      process.exit(1);
    });

    server.listen(config.port, () => logger.info(`EduPercept API (${config.env}) on http://localhost:${config.port}`));

    const shutdown = (signal: string) => {
      logger.info(`${signal}: shutting down`);
      worker.stop();
      server.close(async () => {
        await disconnectDB().catch(() => undefined);
        process.exit(0);
      });
      setTimeout(() => process.exit(1), 10_000).unref();
    };
    process.on("SIGINT", () => shutdown("SIGINT"));
    process.on("SIGTERM", () => shutdown("SIGTERM"));
  } catch (err) {
    logger.fatal({ err }, "startup failed");
    process.exit(1);
  }
};

void start();
