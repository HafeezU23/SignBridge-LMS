import type { NextFunction, Request, Response } from "express";
import sanitize from "mongo-sanitize";

/** Strips `$`-prefixed keys from body, query and params (NoSQL injection). In place for Express 5's getters. */
export const mongoSanitizeMiddleware = (req: Request, _res: Response, next: NextFunction): void => {
  if (req.body) req.body = sanitize(req.body);
  if (req.query) sanitize(req.query);
  if (req.params) sanitize(req.params);
  next();
};
