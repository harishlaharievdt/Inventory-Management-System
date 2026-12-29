import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';
import {
  authRepository as defaultAuthRepository,
  type IAuthRepository,
  type PublicUserEntity,
} from './auth.repository.js';
import type { LoginInput } from './auth.schema.js';

export interface AuthTokenPayload {
  sub: string;
  username: string;
}

export interface LoginResult {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: string;
  user: {
    id: string;
    username: string;
    createdAt: string;
  };
}

let cachedDummyHash: string | null = null;
async function getTimingEqualizerHash(): Promise<string> {
  if (!cachedDummyHash) {
    cachedDummyHash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10);
  }
  return cachedDummyHash;
}

export class AuthService {
  constructor(private readonly repo: IAuthRepository = defaultAuthRepository) {}

  async login(input: LoginInput): Promise<LoginResult> {
    const user = await this.repo.findByUsername(input.username);

    if (!user) {
      const dummyHash = await getTimingEqualizerHash();
      await bcrypt.compare(input.password, dummyHash);
      throw ApiError.unauthorized('Invalid username or password', [
        {
          field: 'credentials',
          message: 'Invalid username or password',
          code: 'INVALID_CREDENTIALS',
        },
      ]);
    }

    const passwordMatches = await bcrypt.compare(input.password, user.password_hash);
    if (!passwordMatches) {
      throw ApiError.unauthorized('Invalid username or password', [
        {
          field: 'credentials',
          message: 'Invalid username or password',
          code: 'INVALID_CREDENTIALS',
        },
      ]);
    }

    const payload: AuthTokenPayload = {
      sub: user.id,
      username: user.username,
    };

    const signOptions: SignOptions = {
      algorithm: 'HS256',
      expiresIn: env.JWT_EXPIRES_IN as Exclude<SignOptions['expiresIn'], undefined>,
      issuer: 'inventory-management-api',
    };

    const accessToken = jwt.sign(payload, env.JWT_SECRET, signOptions);

    return {
      accessToken,
      tokenType: 'Bearer',
      expiresIn: env.JWT_EXPIRES_IN,
      user: {
        id: user.id,
        username: user.username,
        createdAt:
          user.created_at instanceof Date
            ? user.created_at.toISOString()
            : new Date(user.created_at).toISOString(),
      },
    };
  }

  async getCurrentUser(
    userId: string
  ): Promise<{ id: string; username: string; createdAt: string }> {
    const user: PublicUserEntity | null = await this.repo.findPublicById(userId);
    if (!user) {
      throw ApiError.unauthorized('User session is no longer valid', [
        { field: 'token', message: 'User not found for access token', code: 'INVALID_TOKEN' },
      ]);
    }

    return {
      id: user.id,
      username: user.username,
      createdAt:
        user.created_at instanceof Date
          ? user.created_at.toISOString()
          : new Date(user.created_at).toISOString(),
    };
  }
}

export const authService = new AuthService();
