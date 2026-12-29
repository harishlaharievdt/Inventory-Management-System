import express, { type Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { env } from './config/env.js';
import { errorHandler } from './middlewares/errorHandler.js';
import { notFoundHandler } from './middlewares/notFoundHandler.js';
import { requestLogger } from './middlewares/requestLogger.js';
import { createAuthRouter, type CreateAuthRouterOptions } from './modules/auth/auth.routes.js';
import type { AuthService } from './modules/auth/auth.service.js';
import { createDashboardRouter } from './modules/dashboard/dashboard.routes.js';
import type { DashboardService } from './modules/dashboard/dashboard.service.js';
import { createEventsRouter } from './modules/events/events.routes.js';
import type { SseHub } from './modules/events/sse.hub.js';
import { healthRouter } from './modules/health/health.routes.js';
import { createInventoryRouter } from './modules/inventory/inventory.routes.js';
import type { InventoryService } from './modules/inventory/inventory.service.js';
import { createProductsRouter } from './modules/products/products.routes.js';
import type { ProductsService } from './modules/products/products.service.js';
import { createSimulatorRouter } from './modules/simulator/simulator.routes.js';
import type { SimulatorService } from './modules/simulator/simulator.service.js';
import { createTransactionsRouter } from './modules/transactions/transactions.routes.js';
import type { TransactionsService } from './modules/transactions/transactions.service.js';

export interface CreateAppOptions {
  authService?: AuthService;
  authRouterOptions?: CreateAuthRouterOptions;
  productsService?: ProductsService;
  inventoryService?: InventoryService;
  transactionsService?: TransactionsService;
  dashboardService?: DashboardService;
  sseHub?: SseHub;
  simulatorService?: SimulatorService;
  registerExtraRoutes?: (app: Express) => void;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => {
        const allowedOrigins = env.CORS_ORIGIN.split(',').map((o) => o.trim());
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
    })
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(requestLogger);

  app.use('/api/health', healthRouter);
  app.use('/api/auth', createAuthRouter(options.authService, options.authRouterOptions));
  app.use('/api/products', createProductsRouter(options.productsService));
  app.use('/api/inventory', createInventoryRouter(options.inventoryService));
  app.use('/api/transactions', createTransactionsRouter(options.transactionsService));
  app.use('/api/dashboard', createDashboardRouter(options.dashboardService));
  app.use('/api/events', createEventsRouter(options.sseHub));
  app.use('/api/simulator', createSimulatorRouter(options.simulatorService));

  if (options.registerExtraRoutes) {
    options.registerExtraRoutes(app);
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
