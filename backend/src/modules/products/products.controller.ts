import type { Request, Response } from 'express';
import { ApiResponse } from '../../utils/ApiResponse.js';
import type {
  CreateProductInput,
  ListProductsQuery,
  ProductIdParam,
  UpdateProductInput,
} from './products.schema.js';
import {
  productsService as defaultProductsService,
  type ProductsService,
} from './products.service.js';

export class ProductsController {
  constructor(private readonly service: ProductsService = defaultProductsService) {}

  async create(req: Request, res: Response): Promise<void> {
    const product = await this.service.createProduct(req.body as CreateProductInput);
    ApiResponse.success(res, { product }, 'Product created successfully', 201);
  }

  async list(req: Request, res: Response): Promise<void> {
    const result = await this.service.listProducts(req.query as unknown as ListProductsQuery);
    ApiResponse.success(res, result, 'Products retrieved successfully');
  }

  async getById(req: Request, res: Response): Promise<void> {
    const { id } = req.params as ProductIdParam;
    const product = await this.service.getProductById(id);
    ApiResponse.success(res, { product }, 'Product retrieved successfully');
  }

  async update(req: Request, res: Response): Promise<void> {
    const { id } = req.params as ProductIdParam;
    const product = await this.service.updateProduct(id, req.body as UpdateProductInput);
    ApiResponse.success(res, { product }, 'Product updated successfully');
  }

  async remove(req: Request, res: Response): Promise<void> {
    const { id } = req.params as ProductIdParam;
    const result = await this.service.deleteProduct(id);
    const message =
      result.action === 'deactivated'
        ? 'Product has transaction/inventory history and was soft-deactivated'
        : 'Product deleted successfully';
    ApiResponse.success(res, result, message);
  }
}

export const productsController = new ProductsController();
