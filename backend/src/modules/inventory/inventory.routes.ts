import { Router } from 'express';
import { authMiddleware } from '../../middlewares/authMiddleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { InventoryController } from './inventory.controller.js';
import {
  inventoryService as defaultInventoryService,
  type InventoryService,
} from './inventory.service.js';
import {
  listBatchesQuerySchema,
  listInventoryQuerySchema,
  listTransactionsQuerySchema,
  productIdentifierParamSchema,
  purchaseInputSchema,
  saleInputSchema,
  transactionIdParamSchema,
} from './inventory.validation.js';

export function createInventoryRouter(service: InventoryService = defaultInventoryService): Router {
  const router = Router();
  const controller = new InventoryController(service);

  router.use(authMiddleware);

  router.post(
    '/purchases',
    validateRequest({ body: purchaseInputSchema }),
    asyncHandler((req, res) => controller.recordPurchase(req, res))
  );

  router.post(
    '/sales',
    validateRequest({ body: saleInputSchema }),
    asyncHandler((req, res) => controller.recordSale(req, res))
  );

  // Static routes MUST be registered before /:productId parameter routes
  router.get(
    '/summary',
    asyncHandler((req, res) => controller.getGlobalSummary(req, res))
  );

  router.get(
    '/',
    validateRequest({ query: listInventoryQuerySchema }),
    asyncHandler((req, res) => controller.listInventoryOverview(req, res))
  );

  router.get(
    '/products/:productId/summary',
    validateRequest({ params: productIdentifierParamSchema }),
    asyncHandler((req, res) => controller.getProductSummary(req, res))
  );

  router.get(
    '/transactions',
    validateRequest({ query: listTransactionsQuerySchema }),
    asyncHandler((req, res) => controller.listTransactions(req, res))
  );

  router.get(
    '/sales/:transactionId/allocations',
    validateRequest({ params: transactionIdParamSchema }),
    asyncHandler((req, res) => controller.getSaleAllocations(req, res))
  );

  router.get(
    '/:productId/batches',
    validateRequest({ params: productIdentifierParamSchema, query: listBatchesQuerySchema }),
    asyncHandler((req, res) => controller.listProductBatches(req, res))
  );

  router.get(
    '/:productId',
    validateRequest({ params: productIdentifierParamSchema }),
    asyncHandler((req, res) => controller.getProductInventory(req, res))
  );

  return router;
}

export const inventoryRouter = createInventoryRouter();
