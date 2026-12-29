import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

interface VerifiedJwtPayload {
  sub?: unknown;
  username?: unknown;
}

export function authMiddleware(req: Request, _res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next(
      ApiError.unauthorized('Authentication required', [
        {
          field: 'authorization',
          message: 'Missing or invalid Bearer token',
          code: 'UNAUTHORIZED',
        },
      ])
    );
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    next(
      ApiError.unauthorized('Authentication required', [
        { field: 'authorization', message: 'Bearer token is empty', code: 'UNAUTHORIZED' },
      ])
    );
    return;
  }

  try {
    const decoded = jwt.verify(token, env.JWT_SECRET, {
      algorithms: ['HS256'],
      issuer: 'inventory-management-api',
    }) as VerifiedJwtPayload;

    if (typeof decoded.sub !== 'string' || typeof decoded.username !== 'string') {
      next(
        ApiError.unauthorized('Invalid access token', [
          { field: 'authorization', message: 'Malformed token claims', code: 'INVALID_TOKEN' },
        ])
      );
      return;
    }

    req.user = {
      id: decoded.sub,
      username: decoded.username,
    };

    next();
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) {
      next(
        ApiError.unauthorized('Access token has expired', [
          { field: 'authorization', message: 'Access token has expired', code: 'TOKEN_EXPIRED' },
        ])
      );
      return;
    }

    next(
      ApiError.unauthorized('Invalid access token', [
        { field: 'authorization', message: 'Token verification failed', code: 'INVALID_TOKEN' },
      ])
    );
  }
}
