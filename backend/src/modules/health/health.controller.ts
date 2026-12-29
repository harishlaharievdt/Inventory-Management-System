import type { Request, Response } from 'express';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { healthService } from './health.service.js';

export class HealthController {
  async getSystemHealth(_req: Request, res: Response): Promise<void> {
    const health = await healthService.getSystemHealth();
    ApiResponse.success(res, health, 'System health status retrieved');
  }

  async getDatabaseHealth(_req: Request, res: Response): Promise<void> {
    const dbHealth = await healthService.getDatabaseHealth();
    ApiResponse.success(res, dbHealth, 'Database connection is healthy');
  }
}

export const healthController = new HealthController();
