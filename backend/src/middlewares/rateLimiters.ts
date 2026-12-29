import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';
import { ApiResponse } from '../utils/ApiResponse.js';

export function createLoginRateLimiter(
  maxRequests = env.LOGIN_RATE_LIMIT_MAX,
  windowMs = env.LOGIN_RATE_LIMIT_WINDOW_MS
) {
  return rateLimit({
    windowMs,
    limit: maxRequests,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, res) => {
      ApiResponse.error(res, 429, 'Too many login attempts. Please try again later.', [
        {
          field: 'rate_limit',
          message: 'Login rate limit exceeded',
          code: 'RATE_LIMIT_EXCEEDED',
        },
      ]);
    },
  });
}
