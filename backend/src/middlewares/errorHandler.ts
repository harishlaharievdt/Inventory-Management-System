import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import type { ErrorDetail } from '../types/api.types.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';

function isJsonSyntaxError(err: unknown): err is SyntaxError & { status?: number } {
  return err instanceof SyntaxError && 'status' in err && err.status === 400;
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof ApiError) {
    if (err.statusCode >= 500) {
      logger.error({ err, method: req.method, path: req.originalUrl }, err.message);
    } else {
      logger.warn({ err, method: req.method, path: req.originalUrl }, err.message);
    }

    ApiResponse.error(res, err.statusCode, err.message, err.errors);
    return;
  }

  if (err instanceof ZodError) {
    const errors: ErrorDetail[] = err.issues.map((issue) => ({
      field: issue.path.join('.') || 'payload',
      message: issue.message,
      code: issue.code,
    }));

    logger.warn({ err, method: req.method, path: req.originalUrl }, 'Validation error');
    ApiResponse.error(res, 400, 'Request validation failed', errors);
    return;
  }

  if (isJsonSyntaxError(err)) {
    logger.warn({ err, method: req.method, path: req.originalUrl }, 'Malformed JSON payload');
    ApiResponse.error(res, 400, 'Malformed JSON request body', [
      { field: 'body', message: 'Request body contains invalid JSON', code: 'INVALID_JSON' },
    ]);
    return;
  }

  logger.error({ err, method: req.method, path: req.originalUrl }, 'Unhandled application error');

  const safeMessage =
    env.NODE_ENV === 'production'
      ? 'Internal server error'
      : err instanceof Error
        ? err.message
        : 'Internal server error';

  ApiResponse.error(res, 500, safeMessage, []);
}
