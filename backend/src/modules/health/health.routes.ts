import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { healthController } from './health.controller.js';

const healthRouter = Router();

healthRouter.get(
  '/',
  asyncHandler((req, res) => healthController.getSystemHealth(req, res))
);

healthRouter.get(
  '/database',
  asyncHandler((req, res) => healthController.getDatabaseHealth(req, res))
);

export { healthRouter };
