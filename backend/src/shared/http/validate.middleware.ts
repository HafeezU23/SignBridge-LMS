import type { Request, Response, NextFunction } from "express";
import { ZodError, type ZodType } from "zod";
import { validationError } from "../errors/index.js";

export interface FormattedValidationIssue {
  field: string;
  message: string;
}

const humanize = (path: string): string => {
  const last = path.split(".").pop() || "Field";
  const spaced = last.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim();
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase() : "Field";
};

export const formatZodValidation = (err: ZodError): { message: string; issues: FormattedValidationIssue[] } => {
  const issues = err.issues.map((issue) => {
    const field = issue.path.join(".");
    const missing = /expected .+, received undefined$/i.test(issue.message);
    const unknownKeys = issue.code === "unrecognized_keys";
    return {
      field,
      message: missing ? `${humanize(field)} is required` : unknownKeys ? "Unknown fields are not allowed." : issue.message,
    };
  });
  const unique = [...new Set(issues.map((i) => i.message))];
  return { message: unique.join("; ") || "Invalid request data.", issues };
};

const run =
  (part: "body" | "query" | "params", schema: ZodType) =>
  async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = await schema.parseAsync(req[part] ?? {});
      // Express 5: req.query and req.params are getters, so they are redefined instead of assigned
      Object.defineProperty(req, part, { value: parsed, writable: true, configurable: true, enumerable: true });
      next();
    } catch (err) {
      if (err instanceof ZodError) {
        const { message, issues } = formatZodValidation(err);
        return next(validationError(message, { code: "VALIDATION", issues }));
      }
      next(err);
    }
  };

/** Every body schema is `.strict()`: unknown fields are refused (security guide). */
export const validateBody = (schema: ZodType) => run("body", schema);
export const validateQuery = (schema: ZodType) => run("query", schema);
export const validateParams = (schema: ZodType) => run("params", schema);
