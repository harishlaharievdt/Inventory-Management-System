import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../src/app.js';
import { validateRequest } from '../src/middlewares/validateRequest.js';
import type { ApiErrorResponse, ApiSuccessResponse } from '../src/types/api.types.js';
import { ApiError } from '../src/utils/ApiError.js';
import { ApiResponse } from '../src/utils/ApiResponse.js';
import { asyncHandler } from '../src/utils/asyncHandler.js';

describe('Backend Foundation & Health Checks', () => {
  let server: http.Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app = createApp({
      registerExtraRoutes: (expressApp) => {
        const bodySchema = z.object({
          name: z.string().min(2),
          quantity: z.number().int().positive(),
        });

        expressApp.post('/api/test/validate', validateRequest({ body: bodySchema }), (req, res) => {
          ApiResponse.success(res, req.body, 'Valid payload');
        });

        expressApp.get('/api/test/api-error', () => {
          throw ApiError.conflict('Duplicate SKU detected', [
            { field: 'sku', message: 'SKU already exists', code: 'DUPLICATE_SKU' },
          ]);
        });

        expressApp.get(
          '/api/test/unhandled-error',
          asyncHandler(() => Promise.reject(new Error('Unexpected database failure')))
        );
      },
    });

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const address = server.address();
        if (address && typeof address === 'object') {
          baseUrl = `http://127.0.0.1:${address.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  });

  it('GET /api/health returns standardized ApiResponse envelope', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as ApiSuccessResponse<{
      status: string;
      services: { postgres: { connected: boolean }; redpanda: string };
    }>;
    expect(body.success).toBe(true);
    expect(['ok', 'degraded']).toContain(body.data.status);
    expect(typeof body.data.services.postgres.connected).toBe('boolean');
    expect(res.headers.get('x-request-id')).toBeTruthy();
  });

  it('GET /api/health/database returns 200 if DB is up or 503 ApiError if unreachable', async () => {
    const res = await fetch(`${baseUrl}/api/health/database`);
    expect([200, 503]).toContain(res.status);
    if (res.status === 200) {
      const body = (await res.json()) as ApiSuccessResponse<{ connected: boolean }>;
      expect(body.success).toBe(true);
      expect(body.data.connected).toBe(true);
    } else {
      const body = (await res.json()) as ApiErrorResponse;
      expect(body.success).toBe(false);
      expect(body.message).toBe('PostgreSQL database is unreachable');
    }
  });

  it('returns standardized 404 ApiErrorResponse for unknown routes', async () => {
    const res = await fetch(`${baseUrl}/api/unknown-endpoint`);
    expect(res.status).toBe(404);
    const body = (await res.json()) as ApiErrorResponse;
    expect(body.success).toBe(false);
    expect(body.errors[0]?.code).toBe('ROUTE_NOT_FOUND');
  });

  it('returns 400 validation error for invalid Zod request payload', async () => {
    const res = await fetch(`${baseUrl}/api/test/validate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'A', quantity: -5 }),
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as ApiErrorResponse;
    expect(body.success).toBe(false);
    expect(body.errors.length).toBeGreaterThanOrEqual(2);
  });

  it('returns 200 for valid Zod request payload', async () => {
    const res = await fetch(`${baseUrl}/api/test/validate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Scanner', quantity: 5 }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as ApiSuccessResponse<{ name: string; quantity: number }>;
    expect(body.data).toEqual({ name: 'Scanner', quantity: 5 });
  });

  it('returns 400 for malformed JSON body', async () => {
    const res = await fetch(`${baseUrl}/api/test/validate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"badJson": ',
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as ApiErrorResponse;
    expect(body.errors[0]?.code).toBe('INVALID_JSON');
  });

  it('handles ApiError via global error middleware', async () => {
    const res = await fetch(`${baseUrl}/api/test/api-error`);
    expect(res.status).toBe(409);
    const body = (await res.json()) as ApiErrorResponse;
    expect(body.message).toBe('Duplicate SKU detected');
  });

  it('handles unexpected async errors via global error middleware', async () => {
    const res = await fetch(`${baseUrl}/api/test/unhandled-error`);
    expect(res.status).toBe(500);
    const body = (await res.json()) as ApiErrorResponse;
    expect(body.success).toBe(false);
  });
});
