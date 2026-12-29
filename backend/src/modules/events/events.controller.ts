import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { sseHub as defaultSseHub, type SseHub } from './sse.hub.js';

interface VerifiedJwtClaims {
  sub?: unknown;
  username?: unknown;
}

export class EventsController {
  constructor(private readonly hub: SseHub = defaultSseHub) {}

  issueSseToken(req: Request, res: Response): void {
    if (!req.user) {
      throw ApiError.unauthorized('Authentication required');
    }
    const issued = this.hub.createTicket(req.user.id, req.user.username);
    ApiResponse.success(res, issued, 'SSE connection ticket issued');
  }

  stream(req: Request, res: Response, next: NextFunction): void {
    const ticketParam = typeof req.query['ticket'] === 'string' ? req.query['ticket'].trim() : '';

    if (ticketParam) {
      const ticketUser = this.hub.consumeTicket(ticketParam);
      if (!ticketUser) {
        next(
          ApiError.unauthorized('Invalid or expired SSE ticket', [
            {
              field: 'ticket',
              message: 'SSE ticket is invalid or expired',
              code: 'INVALID_SSE_TICKET',
            },
          ])
        );
        return;
      }

      const clientId = this.hub.addClient(ticketUser.userId, res);
      req.on('close', () => {
        this.hub.removeClient(clientId);
      });
      return;
    }

    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice('Bearer '.length).trim();
      try {
        const decoded = jwt.verify(token, env.JWT_SECRET, {
          algorithms: ['HS256'],
          issuer: 'inventory-management-api',
        }) as VerifiedJwtClaims;

        if (typeof decoded.sub === 'string' && typeof decoded.username === 'string') {
          const clientId = this.hub.addClient(decoded.sub, res);
          req.on('close', () => {
            this.hub.removeClient(clientId);
          });
          return;
        }
      } catch {
        next(ApiError.unauthorized('Invalid or expired access token'));
        return;
      }
    }

    next(
      ApiError.unauthorized('Authentication required for SSE stream', [
        {
          field: 'ticket',
          message: 'Provide a valid SSE ticket or Bearer token',
          code: 'UNAUTHORIZED',
        },
      ])
    );
  }
}
