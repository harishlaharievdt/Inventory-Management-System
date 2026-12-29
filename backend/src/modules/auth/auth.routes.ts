import { Router } from 'express';
import { authMiddleware } from '../../middlewares/authMiddleware.js';
import { createLoginRateLimiter } from '../../middlewares/rateLimiters.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { AuthController } from './auth.controller.js';
import { loginBodySchema } from './auth.schema.js';
import { authService as defaultAuthService, type AuthService } from './auth.service.js';

export interface CreateAuthRouterOptions {
  loginRateLimitMax?: number;
  loginRateLimitWindowMs?: number;
}

export function createAuthRouter(
  service: AuthService = defaultAuthService,
  options: CreateAuthRouterOptions = {}
): Router {
  const router = Router();
  const controller = new AuthController(service);
  const loginLimiter = createLoginRateLimiter(
    options.loginRateLimitMax,
    options.loginRateLimitWindowMs
  );

  router.post(
    '/login',
    loginLimiter,
    validateRequest({ body: loginBodySchema }),
    asyncHandler((req, res) => controller.login(req, res))
  );

  router.get(
    '/me',
    authMiddleware,
    asyncHandler((req, res) => controller.getCurrentUser(req, res))
  );

  return router;
}

export const authRouter = createAuthRouter();
