import pino from 'pino';
import { env } from './env.js';

export const logger = pino({
  level: env.LOG_LEVEL,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.body.password',
      'req.body.password_hash',
      'res.headers["set-cookie"]',
      '*.password',
      '*.password_hash',
      '*.accessToken',
      '*.ticket',
    ],
    censor: '[REDACTED]',
  },
  base: {
    service: 'inventory-backend',
    env: env.NODE_ENV,
  },
  timestamp: pino.stdTimeFunctions.isoTime,
});
