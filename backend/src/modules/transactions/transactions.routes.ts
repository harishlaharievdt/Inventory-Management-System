import { Router } from 'express';
import { authMiddleware } from '../../middlewares/authMiddleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { TransactionsController } from './transactions.controller.js';
import {
  listTransactionsLedgerQuerySchema,
  transactionIdParamSchema,
} from './transactions.schema.js';
import {
  transactionsService as defaultTransactionsService,
  type TransactionsService,
} from './transactions.service.js';

export function createTransactionsRouter(
  service: TransactionsService = defaultTransactionsService
): Router {
  const router = Router();
  const controller = new TransactionsController(service);

  router.use(authMiddleware);

  router.get(
    '/',
    validateRequest({ query: listTransactionsLedgerQuerySchema }),
    asyncHandler((req, res) => controller.list(req, res))
  );

  router.get(
    '/:id/allocations',
    validateRequest({ params: transactionIdParamSchema }),
    asyncHandler((req, res) => controller.getAllocations(req, res))
  );

  router.get(
    '/:id',
    validateRequest({ params: transactionIdParamSchema }),
    asyncHandler((req, res) => controller.getById(req, res))
  );

  return router;
}

export const transactionsRouter = createTransactionsRouter();
