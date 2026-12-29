import { ApiError } from '../../utils/ApiError.js';
import {
  productsRepository as defaultProductsRepository,
  type IProductsRepository,
  type ProductEntity,
} from './products.repository.js';
import type {
  CreateProductInput,
  ListProductsQuery,
  UpdateProductInput,
} from './products.schema.js';

export interface PaginatedProductsResponse {
  items: ProductEntity[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface DeleteProductResponse {
  action: 'deleted' | 'deactivated';
  product: ProductEntity;
}

function isPgUniqueViolation(err: unknown): err is { code: string; constraint?: string } {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === '23505';
}

export class ProductsService {
  constructor(private readonly repo: IProductsRepository = defaultProductsRepository) {}

  async createProduct(input: CreateProductInput): Promise<ProductEntity> {
    const existingByProductId = await this.repo.findByProductId(input.product_id);
    if (existingByProductId) {
      throw ApiError.conflict(`Product with product_id "${input.product_id}" already exists`, [
        {
          field: 'product_id',
          message: 'Duplicate product_id is not allowed',
          code: 'DUPLICATE_PRODUCT_ID',
        },
      ]);
    }

    const existingBySku = await this.repo.findBySku(input.sku);
    if (existingBySku) {
      throw ApiError.conflict(`Product with SKU "${input.sku}" already exists`, [
        {
          field: 'sku',
          message: 'Duplicate SKU is not allowed',
          code: 'DUPLICATE_SKU',
        },
      ]);
    }

    try {
      return await this.repo.create(input);
    } catch (err) {
      if (isPgUniqueViolation(err)) {
        throw ApiError.conflict('Product ID or SKU already exists', [
          {
            field: 'product_id',
            message: 'Unique constraint violated',
            code: 'DUPLICATE_PRODUCT',
          },
        ]);
      }
      throw err;
    }
  }

  async listProducts(query: ListProductsQuery): Promise<PaginatedProductsResponse> {
    const { items, total } = await this.repo.list({
      search: query.search,
      isActive: query.is_active,
      page: query.page,
      limit: query.limit,
    });

    const totalPages = Math.max(1, Math.ceil(total / query.limit));

    return {
      items,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages,
      },
    };
  }

  async getProductById(id: string): Promise<ProductEntity> {
    const product = await this.repo.findById(id);
    if (!product) {
      throw ApiError.notFound('Product not found', [
        { field: 'id', message: `No product found with id ${id}`, code: 'PRODUCT_NOT_FOUND' },
      ]);
    }
    return product;
  }

  async updateProduct(id: string, input: UpdateProductInput): Promise<ProductEntity> {
    const existing = await this.repo.findById(id);
    if (!existing) {
      throw ApiError.notFound('Product not found', [
        { field: 'id', message: `No product found with id ${id}`, code: 'PRODUCT_NOT_FOUND' },
      ]);
    }

    if (input.product_id && input.product_id !== existing.product_id) {
      const conflictProductId = await this.repo.findByProductId(input.product_id);
      if (conflictProductId) {
        throw ApiError.conflict(`Product with product_id "${input.product_id}" already exists`, [
          {
            field: 'product_id',
            message: 'Duplicate product_id is not allowed',
            code: 'DUPLICATE_PRODUCT_ID',
          },
        ]);
      }
    }

    if (input.sku && input.sku !== existing.sku) {
      const conflictSku = await this.repo.findBySku(input.sku);
      if (conflictSku) {
        throw ApiError.conflict(`Product with SKU "${input.sku}" already exists`, [
          {
            field: 'sku',
            message: 'Duplicate SKU is not allowed',
            code: 'DUPLICATE_SKU',
          },
        ]);
      }
    }

    try {
      const updated = await this.repo.update(id, input);
      if (!updated) {
        throw ApiError.notFound('Product not found');
      }
      return updated;
    } catch (err) {
      if (isPgUniqueViolation(err)) {
        throw ApiError.conflict('Product ID or SKU already exists', [
          {
            field: 'product_id',
            message: 'Unique constraint violated',
            code: 'DUPLICATE_PRODUCT',
          },
        ]);
      }
      throw err;
    }
  }

  async deleteProduct(id: string): Promise<DeleteProductResponse> {
    const result = await this.repo.deleteOrSoftDeactivate(id);
    if (!result) {
      throw ApiError.notFound('Product not found', [
        { field: 'id', message: `No product found with id ${id}`, code: 'PRODUCT_NOT_FOUND' },
      ]);
    }
    return result;
  }
}

export const productsService = new ProductsService();
