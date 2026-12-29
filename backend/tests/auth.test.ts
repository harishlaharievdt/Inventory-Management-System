import crypto from 'node:crypto';
import http from 'node:http';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import type {
  IAuthRepository,
  PublicUserEntity,
  UserEntity,
} from '../src/modules/auth/auth.repository.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import type { ApiErrorResponse, ApiSuccessResponse } from '../src/types/api.types.js';

class InMemoryAuthRepository implements IAuthRepository {
  private readonly users = new Map<string, UserEntity>();

  addUser(user: UserEntity): void {
    this.users.set(user.id, user);
  }

  findByUsername(username: string): Promise<UserEntity | null> {
    for (const user of this.users.values()) {
      if (user.username === username) return Promise.resolve(user);
    }
    return Promise.resolve(null);
  }

  findPublicById(id: string): Promise<PublicUserEntity | null> {
    const user = this.users.get(id);
    if (!user) return Promise.resolve(null);
    return Promise.resolve({
      id: user.id,
      username: user.username,
      created_at: user.created_at,
    });
  }
}

describe('Authentication API', () => {
  let server: http.Server;
  let baseUrl: string;
  const testUsername = `user_${crypto.randomBytes(4).toString('hex')}`;
  const testPassword = crypto.randomBytes(12).toString('base64');
  const testUserId = crypto.randomUUID();
  const repo = new InMemoryAuthRepository();

  beforeAll(async () => {
    const passwordHash = await bcrypt.hash(testPassword, 10);
    repo.addUser({
      id: testUserId,
      username: testUsername,
      password_hash: passwordHash,
      created_at: new Date(),
    });

    const app = createApp({
      authService: new AuthService(repo),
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

  it('POST /api/auth/login returns JWT token for valid credentials', async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: testUsername, password: testPassword }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as ApiSuccessResponse<{
      accessToken: string;
      tokenType: string;
      user: { id: string; username: string };
    }>;
    expect(body.success).toBe(true);
    expect(body.data.tokenType).toBe('Bearer');
    expect(body.data.user.username).toBe(testUsername);
    expect(body.data.accessToken.length).toBeGreaterThan(20);
  });

  it('POST /api/auth/login rejects wrong password with generic 401 error', async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: testUsername, password: 'wrong-password-123' }),
    });
    expect(res.status).toBe(401);
    const body = (await res.json()) as ApiErrorResponse;
    expect(body.message).toBe('Invalid username or password');
  });

  it('POST /api/auth/login rejects unknown username with identical 401 error', async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'nonexistent_user', password: testPassword }),
    });
    expect(res.status).toBe(401);
    const body = (await res.json()) as ApiErrorResponse;
    expect(body.message).toBe('Invalid username or password');
  });

  it('POST /api/auth/login validates input using Zod', async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'ab', password: '' }),
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as ApiErrorResponse;
    expect(body.errors.length).toBeGreaterThanOrEqual(2);
  });

  it('GET /api/auth/me returns 401 when token is missing or expired', async () => {
    const missingRes = await fetch(`${baseUrl}/api/auth/me`);
    expect(missingRes.status).toBe(401);

    const expiredToken = jwt.sign({ sub: testUserId, username: testUsername }, env.JWT_SECRET, {
      algorithm: 'HS256',
      expiresIn: -10,
      issuer: 'inventory-management-api',
    });
    const expiredRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { authorization: `Bearer ${expiredToken}` },
    });
    expect(expiredRes.status).toBe(401);
    const body = (await expiredRes.json()) as ApiErrorResponse;
    expect(body.errors[0]?.code).toBe('TOKEN_EXPIRED');
  });

  it('GET /api/auth/me returns current user with valid JWT', async () => {
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: testUsername, password: testPassword }),
    });
    const loginBody = (await loginRes.json()) as ApiSuccessResponse<{ accessToken: string }>;

    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { authorization: `Bearer ${loginBody.data.accessToken}` },
    });
    expect(meRes.status).toBe(200);
    const meBody = (await meRes.json()) as ApiSuccessResponse<{
      user: { id: string; username: string };
    }>;
    expect(meBody.data.user.id).toBe(testUserId);
    expect(meBody.data.user.username).toBe(testUsername);
  });
});
