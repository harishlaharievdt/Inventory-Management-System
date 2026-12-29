import type { NextFunction, Request, Response } from 'express';
import { ApiError } from '../utils/ApiError.js';

export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(
    ApiError.notFound(`Route not found: ${req.method} ${req.originalUrl}`, [
      {
        field: 'route',
        message: `${req.method} ${req.originalUrl} does not exist`,
        code: 'ROUTE_NOT_FOUND',
      },
    ])
  );
}
