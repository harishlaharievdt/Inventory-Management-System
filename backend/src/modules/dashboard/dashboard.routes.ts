import { Router } from 'express';
import { authMiddleware } from '../../middlewares/authMiddleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { DashboardController } from './dashboard.controller.js';
import {
  inventoryValuationQuerySchema,
  recentTransactionsQuerySchema,
  stockOverviewQuerySchema,
} from './dashboard.schema.js';
import {
  dashboardService as defaultDashboardService,
  type DashboardService,
} from './dashboard.service.js';

export function createDashboardRouter(service: DashboardService = defaultDashboardService): Router {
  const router = Router();
  const controller = new DashboardController(service);

  router.use(authMiddleware);

  router.get(
    '/summary',
    asyncHandler((req, res) => controller.getSummary(req, res))
  );

  router.get(
    '/stock-overview',
    validateRequest({ query: stockOverviewQuerySchema }),
    asyncHandler((req, res) => controller.getStockOverview(req, res))
  );

  router.get(
    '/recent-transactions',
    validateRequest({ query: recentTransactionsQuerySchema }),
    asyncHandler((req, res) => controller.getRecentTransactions(req, res))
  );

  router.get(
    '/inventory-valuation',
    validateRequest({ query: inventoryValuationQuerySchema }),
    asyncHandler((req, res) => controller.getInventoryValuation(req, res))
  );

  return router;
}

export const dashboardRouter = createDashboardRouter();
