import { Router } from 'express';
import { authMiddleware } from '../../middlewares/authMiddleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { ProductsController } from './products.controller.js';
import {
  createProductBodySchema,
  listProductsQuerySchema,
  productIdParamSchema,
  updateProductBodySchema,
} from './products.schema.js';
import {
  productsService as defaultProductsService,
  type ProductsService,
} from './products.service.js';

export function createProductsRouter(service: ProductsService = defaultProductsService): Router {
  const router = Router();
  const controller = new ProductsController(service);

  router.use(authMiddleware);

  router.post(
    '/',
    validateRequest({ body: createProductBodySchema }),
    asyncHandler((req, res) => controller.create(req, res))
  );

  router.get(
    '/',
    validateRequest({ query: listProductsQuerySchema }),
    asyncHandler((req, res) => controller.list(req, res))
  );

  router.get(
    '/:id',
    validateRequest({ params: productIdParamSchema }),
    asyncHandler((req, res) => controller.getById(req, res))
  );

  router.patch(
    '/:id',
    validateRequest({ params: productIdParamSchema, body: updateProductBodySchema }),
    asyncHandler((req, res) => controller.update(req, res))
  );

  router.delete(
    '/:id',
    validateRequest({ params: productIdParamSchema }),
    asyncHandler((req, res) => controller.remove(req, res))
  );

  return router;
}

export const productsRouter = createProductsRouter();
