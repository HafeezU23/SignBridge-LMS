import dns from "node:dns";
import mongoose from "mongoose";
import { config } from "../config/config.js";
import { logger } from "../logger/logger.js";

// Reliable SRV lookups for Atlas on every ISP
try {
  dns.setServers(["8.8.8.8", "1.1.1.1", "8.8.4.4"]);
} catch {
  // some environments do not allow custom DNS servers
}

/** MongoDB Atlas only (owner rule): a local or self-hosted URI is refused. */
export const assertAtlasUri = (uri: string): void => {
  if (!/^mongodb\+srv:\/\/[^/]+\.mongodb\.net/i.test(uri)) {
    throw new Error("MONGODB_URI must be a MongoDB Atlas address (mongodb+srv://...mongodb.net). Local databases are not used.");
  }
};

let listenersAdded = false;

export const connectDB = async (dbName: string = config.db.name): Promise<typeof mongoose> => {
  assertAtlasUri(config.db.url);
  if (!listenersAdded) {
    listenersAdded = true;
    mongoose.connection.on("connected", () => logger.info({ dbName }, "MongoDB connected"));
    mongoose.connection.on("error", (err) => logger.error({ err }, "MongoDB connection error"));
    mongoose.connection.on("disconnected", () => logger.warn("MongoDB disconnected"));
  }
  return mongoose.connect(config.db.url, {
    dbName,
    maxPoolSize: 20,
    minPoolSize: 2,
    serverSelectionTimeoutMS: 15_000,
  });
};

export const disconnectDB = async (): Promise<void> => {
  await mongoose.disconnect();
};
