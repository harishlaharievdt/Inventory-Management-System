import type { ErrorDetail } from '../types/api.types.js';

export class ApiError extends Error {
  public readonly statusCode: number;
  public readonly errors: ErrorDetail[];
  public readonly isOperational: boolean;

  constructor(
    statusCode: number,
    message: string,
    errors: ErrorDetail[] = [],
    isOperational = true
  ) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.errors = errors;
    this.isOperational = isOperational;
    Error.captureStackTrace(this, this.constructor);
  }

  static badRequest(message = 'Bad request', errors: ErrorDetail[] = []): ApiError {
    return new ApiError(400, message, errors);
  }

  static unauthorized(message = 'Unauthorized', errors: ErrorDetail[] = []): ApiError {
    return new ApiError(401, message, errors);
  }

  static forbidden(message = 'Forbidden', errors: ErrorDetail[] = []): ApiError {
    return new ApiError(403, message, errors);
  }

  static notFound(message = 'Resource not found', errors: ErrorDetail[] = []): ApiError {
    return new ApiError(404, message, errors);
  }

  static conflict(message = 'Resource conflict', errors: ErrorDetail[] = []): ApiError {
    return new ApiError(409, message, errors);
  }

  static unprocessable(message = 'Unprocessable entity', errors: ErrorDetail[] = []): ApiError {
    return new ApiError(422, message, errors);
  }

  static serviceUnavailable(
    message = 'Service temporarily unavailable',
    errors: ErrorDetail[] = []
  ): ApiError {
    return new ApiError(503, message, errors);
  }

  static internal(message = 'Internal server error', errors: ErrorDetail[] = []): ApiError {
    return new ApiError(500, message, errors, false);
  }
}
