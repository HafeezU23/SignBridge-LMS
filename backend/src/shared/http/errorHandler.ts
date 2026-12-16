import type { Request, Response, NextFunction } from "express";
import { ZodError } from "zod";
import { isAppError } from "../errors/appError.js";
import { logger } from "../logger/logger.js";
import { formatZodValidation } from "./validate.middleware.js";

const INTERNAL = /([a-zA-Z]:\\|\/(?:Users|home|var|app|src|dist|node_modules)\/|Error:|MongooseError|MongoServerError)/i;

/**
 * One JSON shape for every error: { status: "fail" | "error", message, details? }.
 * `details.code` is what clients switch on. Internals (paths, driver errors, stacks) never leave the server.
 */
export const errorHandler = (err: Error, _req: Request, res: Response, _next: NextFunction): void => {
  if (err instanceof ZodError) {
    const { message, issues } = formatZodValidation(err);
    res.status(400).json({ status: "fail", message, details: { code: "VALIDATION", issues } });
    return;
  }
  if (err instanceof SyntaxError && "body" in err) {
    res.status(400).json({ status: "fail", message: "Invalid request payload format.", details: { code: "BAD_JSON" } });
    return;
  }
  if ((err as { type?: string }).type === "entity.too.large") {
    res.status(413).json({ status: "fail", message: "The request is too large.", details: { code: "TOO_LARGE" } });
    return;
  }
  if (err.name === "CastError") {
    res.status(400).json({ status: "fail", message: "Invalid identifier provided.", details: { code: "BAD_ID" } });
    return;
  }
  if ((err as { code?: number }).code === 11000) {
    res.status(409).json({ status: "fail", message: "A record with this value already exists.", details: { code: "DUPLICATE" } });
    return;
  }
  if (isAppError(err) && err.isOperational && err.statusCode < 500) {
    const message = !err.message || INTERNAL.test(err.message) ? "Request could not be completed." : err.message;
    res.status(err.statusCode).json({ status: "fail", message, ...(err.details ? { details: err.details } : {}) });
    return;
  }
  logger.error({ err }, "Unexpected server error");
  res.status(500).json({ status: "error", message: "Something went wrong. Please try again later." });
};
