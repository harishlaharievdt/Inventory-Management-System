import type { NextFunction, Request, Response } from 'express';
import type { ZodError, ZodType } from 'zod';
import type { ErrorDetail } from '../types/api.types.js';
import { ApiError } from '../utils/ApiError.js';

export interface RequestValidationSchemas {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
}

function mapZodIssues(error: ZodError, source: 'body' | 'query' | 'params'): ErrorDetail[] {
  return error.issues.map((issue) => {
    const pathPart = issue.path.length > 0 ? issue.path.join('.') : source;
    return {
      field: `${source}.${pathPart}`,
      message: issue.message,
      code: issue.code,
    };
  });
}

export function validateRequest(schemas: RequestValidationSchemas) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const collectedErrors: ErrorDetail[] = [];

    if (schemas.params) {
      const parsedParams = schemas.params.safeParse(req.params);
      if (!parsedParams.success) {
        collectedErrors.push(...mapZodIssues(parsedParams.error, 'params'));
      } else {
        req.params = parsedParams.data as Request['params'];
      }
    }

    if (schemas.query) {
      const parsedQuery = schemas.query.safeParse(req.query);
      if (!parsedQuery.success) {
        collectedErrors.push(...mapZodIssues(parsedQuery.error, 'query'));
      } else {
        Object.defineProperty(req, 'query', {
          value: parsedQuery.data,
          writable: true,
          configurable: true,
          enumerable: true,
        });
      }
    }

    if (schemas.body) {
      const parsedBody = schemas.body.safeParse(req.body);
      if (!parsedBody.success) {
        collectedErrors.push(...mapZodIssues(parsedBody.error, 'body'));
      } else {
        req.body = parsedBody.data;
      }
    }

    if (collectedErrors.length > 0) {
      next(ApiError.badRequest('Request validation failed', collectedErrors));
      return;
    }

    next();
  };
}
