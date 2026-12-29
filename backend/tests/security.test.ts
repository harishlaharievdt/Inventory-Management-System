import crypto from 'node:crypto';
import http from 'node:http';
import bcrypt from 'bcrypt';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type {
  IAuthRepository,
  PublicUserEntity,
  UserEntity,
} from '../src/modules/auth/auth.repository.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import type { ApiErrorResponse } from '../src/types/api.types.js';

class SecurityAuthRepo implements IAuthRepository {
  private readonly users = new Map<string, UserEntity>();
  addUser(user: UserEntity): void {
    this.users.set(user.id, user);
  }
  findByUsername(username: string): Promise<UserEntity | null> {
    for (const u of this.users.values()) {
      if (u.username === username) return Promise.resolve(u);
    }
    return Promise.resolve(null);
  }
  findPublicById(id: string): Promise<PublicUserEntity | null> {
    const u = this.users.get(id);
    return Promise.resolve(
      u ? { id: u.id, username: u.username, created_at: u.created_at } : null
    );
  }
}

describe('Security Controls (Helmet, CORS, JWT Alg, Login Rate Limit)', () => {
  let server: http.Server;
  let baseUrl: string;
  const authRepo = new SecurityAuthRepo();
  const username = 'sec_user';
  const password = crypto.randomBytes(10).toString('hex');

  beforeAll(async () => {
    authRepo.addUser({
      id: crypto.randomUUID(),
      username,
      password_hash: await bcrypt.hash(password, 10),
      created_at: new Date(),
    });

    const app = createApp({
      authService: new AuthService(authRepo),
      authRouterOptions: {
        loginRateLimitMax: 3,
        loginRateLimitWindowMs: 60_000,
      },
    });

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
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

  it('sets Helmet security headers on responses', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN');
    expect(res.headers.get('x-powered-by')).toBeNull();
  });

  it('enforces strict CORS origin allowlist', async () => {
    const allowedRes = await fetch(`${baseUrl}/api/health`, {
      headers: { origin: 'http://localhost:5173' },
    });
    expect(allowedRes.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');

    const blockedRes = await fetch(`${baseUrl}/api/health`, {
      headers: { origin: 'https://untrusted.example.com' },
    });
    expect(blockedRes.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('rejects unsigned alg:none JWT tokens', async () => {
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({ sub: crypto.randomUUID(), username: 'hacker' })
    ).toString('base64url');
    const unsignedToken = `${header}.${payload}.`;

    const res = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { authorization: `Bearer ${unsignedToken}` },
    });
    expect(res.status).toBe(401);
  });

  it('enforces login rate limiting and returns 429 RATE_LIMIT_EXCEEDED', async () => {
    for (let i = 0; i < 3; i++) {
      const attempt = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username, password: 'wrong' }),
      });
      expect(attempt.status).toBe(401);
    }

    const blocked = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    expect(blocked.status).toBe(429);
    const body = (await blocked.json()) as ApiErrorResponse;
    expect(body.success).toBe(false);
    expect(body.errors[0]?.code).toBe('RATE_LIMIT_EXCEEDED');
  });
});
