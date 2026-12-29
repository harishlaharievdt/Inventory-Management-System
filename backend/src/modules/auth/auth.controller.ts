import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import type { LoginInput } from './auth.schema.js';
import { authService as defaultAuthService, type AuthService } from './auth.service.js';

export class AuthController {
  constructor(private readonly service: AuthService = defaultAuthService) {}

  async login(req: Request, res: Response): Promise<void> {
    const result = await this.service.login(req.body as LoginInput);
    ApiResponse.success(res, result, 'Login successful');
  }

  async getCurrentUser(req: Request, res: Response): Promise<void> {
    if (!req.user) {
      throw ApiError.unauthorized('Authentication required');
    }
    const user = await this.service.getCurrentUser(req.user.id);
    ApiResponse.success(res, { user }, 'Current user retrieved');
  }
}

export const authController = new AuthController();
