import rateLimit, { type RateLimitRequestHandler } from "express-rate-limit";
import type { Request, Response } from "express";
import { config } from "../../config/index.js";
import { logger } from "../../logger/index.js";
import { getRateLimitKey } from "./rateLimitKey.js";

const make = (max: number, code: string, message: string, failuresOnly = false): RateLimitRequestHandler =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: max,
    skipSuccessfulRequests: failuresOnly,
    keyGenerator: getRateLimitKey,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    skip: () => (config.isTest && process.env.RATE_LIMIT_IN_TESTS !== "1") || config.env === "development",
    handler: (req: Request, res: Response) => {
      logger.warn({ ip: req.ip, url: req.originalUrl, code }, "rate limit reached");
      res.status(429).json({ status: "fail", message, details: { code } });
    },
  });

/** Whole API: 600 requests / 15 min by default. */
export const apiRateLimiter = make(config.rateLimit.apiMax, "TOO_MANY_REQUESTS", "Too many requests. Please wait a few minutes.");

/** Codes, resets, refresh: 20 / 15 min by default. */
export const authRateLimiter = make(config.rateLimit.authMax, "TOO_MANY_AUTH_ATTEMPTS", "Too many attempts. Please wait 15 minutes and try again.");

/** Password checks count only failures (OWASP), so people who type it right never run out. */
export const loginRateLimiter = make(config.rateLimit.authMax, "TOO_MANY_FAILED_SIGN_INS", "Too many failed sign-ins. Please wait 15 minutes and try again.", true);
