import { createAppError, type AppError } from "./appError.js";

/** `details.code` is the machine-readable reason the portals and the desktop app switch on. */
export const badRequest = (message = "Bad request", details?: unknown): AppError => createAppError(message, 400, true, details);
export const validationError = (message = "Validation failed", details?: unknown): AppError => createAppError(message, 400, true, details);
export const unauthorized = (message = "Unauthorized", details?: unknown): AppError => createAppError(message, 401, true, details);
export const forbidden = (message = "Forbidden", details?: unknown): AppError => createAppError(message, 403, true, details);
export const notFound = (message = "Not found", details?: unknown): AppError => createAppError(message, 404, true, details);
export const conflict = (message = "Conflict", details?: unknown): AppError => createAppError(message, 409, true, details);
export const tooManyRequests = (message = "Too many requests", details?: unknown): AppError => createAppError(message, 429, true, details);
export const internalServerError = (message = "Internal server error", details?: unknown): AppError => createAppError(message, 500, false, details);
export const serviceUnavailable = (message = "Service unavailable", details?: unknown): AppError => createAppError(message, 503, true, details);
