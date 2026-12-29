import { Router } from 'express';
import { authMiddleware } from '../../middlewares/authMiddleware.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { SimulatorController } from './simulator.controller.js';
import {
  simulatorService as defaultSimulatorService,
  type SimulatorService,
} from './simulator.service.js';

export function createSimulatorRouter(service: SimulatorService = defaultSimulatorService): Router {
  const router = Router();
  const controller = new SimulatorController(service);

  router.use(authMiddleware);

  router.post(
    '/run',
    asyncHandler((req, res) => controller.run(req, res))
  );

  router.get('/status', (req, res) => {
    controller.getStatus(req, res);
  });

  return router;
}

export const simulatorRouter = createSimulatorRouter();
