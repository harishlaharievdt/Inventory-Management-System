import type { Request, Response } from 'express';
import { ApiResponse } from '../../utils/ApiResponse.js';
import {
  simulatorService as defaultSimulatorService,
  type SimulatorService,
} from './simulator.service.js';

export class SimulatorController {
  constructor(private readonly service: SimulatorService = defaultSimulatorService) {}

  async run(_req: Request, res: Response): Promise<void> {
    const run = await this.service.startSimulation();
    ApiResponse.success(
      res,
      { run },
      'Demo simulation started and publishing events to Redpanda',
      202
    );
  }

  getStatus(_req: Request, res: Response): void {
    const status = this.service.getStatus();
    ApiResponse.success(res, status, 'Simulator status retrieved');
  }
}
