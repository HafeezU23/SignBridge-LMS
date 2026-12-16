export interface AppError extends Error {
  statusCode: number;
  isOperational: boolean;
  details?: unknown;
}

export const createAppError = (
  message: string,
  statusCode: number = 500,
  isOperational: boolean = true,
  details?: unknown
): AppError => {
  const error = new Error(message) as AppError;
  error.statusCode = statusCode;
  error.isOperational = isOperational;
  error.details = details;
  Error.captureStackTrace(error, createAppError);
  return error;
};

export const isAppError = (error: unknown): error is AppError =>
  typeof error === "object" &&
  error !== null &&
  "statusCode" in error &&
  "isOperational" in error &&
  error instanceof Error;
