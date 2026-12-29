import type { Request, Response } from 'express';
import { ApiResponse } from '../../utils/ApiResponse.js';
import type { RecentTransactionsQuery, StockOverviewQuery } from './dashboard.schema.js';
import {
  dashboardService as defaultDashboardService,
  type DashboardService,
} from './dashboard.service.js';

export class DashboardController {
  constructor(private readonly service: DashboardService = defaultDashboardService) {}

  async getSummary(_req: Request, res: Response): Promise<void> {
    const summary = await this.service.getSummary();
    ApiResponse.success(res, { summary }, 'Dashboard summary retrieved successfully');
  }

  async getStockOverview(req: Request, res: Response): Promise<void> {
    const items = await this.service.getStockOverview(req.query as unknown as StockOverviewQuery);
    ApiResponse.success(res, { items }, 'Dashboard stock overview retrieved successfully');
  }

  async getRecentTransactions(req: Request, res: Response): Promise<void> {
    const items = await this.service.getRecentTransactions(
      req.query as unknown as RecentTransactionsQuery
    );
    ApiResponse.success(res, { items }, 'Recent transactions retrieved successfully');
  }

  async getInventoryValuation(req: Request, res: Response): Promise<void> {
    const valuation = await this.service.getInventoryValuation(req.query);
    ApiResponse.success(res, valuation, 'Inventory valuation retrieved successfully');
  }
}
