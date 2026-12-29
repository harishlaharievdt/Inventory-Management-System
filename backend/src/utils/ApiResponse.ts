import type { Response } from 'express';
import type { ApiErrorResponse, ApiSuccessResponse, ErrorDetail } from '../types/api.types.js';

export class ApiResponse<T = unknown> implements ApiSuccessResponse<T> {
  public readonly success = true as const;
  public readonly message: string;
  public readonly data: T;

  constructor(data: T, message = 'Operation successful') {
    this.message = message;
    this.data = data;
  }

  static success(
    res: Response,
    data: unknown,
    message = 'Operation successful',
    statusCode = 200
  ): Response {
    return res.status(statusCode).json(new ApiResponse(data, message));
  }

  static error(
    res: Response,
    statusCode: number,
    message: string,
    errors: ErrorDetail[] = []
  ): Response {
    const payload: ApiErrorResponse = {
      success: false,
      message,
      errors,
    };
    return res.status(statusCode).json(payload);
  }
}
