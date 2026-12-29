import crypto from 'node:crypto';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import type {
  DeleteProductRepoResult,
  IProductsRepository,
  ListProductsRepoParams,
  ListProductsRepoResult,
  ProductEntity,
} from '../src/modules/products/products.repository.js';
import type { CreateProductInput, UpdateProductInput } from '../src/modules/products/products.schema.js';
import { ProductsService } from '../src/modules/products/products.service.js';
import type { ApiErrorResponse, ApiSuccessResponse } from '../src/types/api.types.js';

class InMemoryProductsRepository implements IProductsRepository {
  private readonly store = new Map<string, ProductEntity>();
  private readonly productsWithHistory = new Set<string>();

  markProductHasHistory(id: string): void {
    this.productsWithHistory.add(id);
  }

  create(input: CreateProductInput): Promise<ProductEntity> {
    const now = new Date();
    const entity: ProductEntity = {
      id: crypto.randomUUID(),
      product_id: input.product_id,
      name: input.name,
      sku: input.sku,
      description: input.description ?? null,
      unit: input.unit,
      is_active: input.is_active,
      created_at: now,
      updated_at: now,
    };
    this.store.set(entity.id, entity);
    return Promise.resolve(entity);
  }

  findById(id: string): Promise<ProductEntity | null> {
    return Promise.resolve(this.store.get(id) ?? null);
  }

  findByProductId(productId: string): Promise<ProductEntity | null> {
    for (const product of this.store.values()) {
      if (product.product_id === productId) return Promise.resolve(product);
    }
    return Promise.resolve(null);
  }

  findBySku(sku: string): Promise<ProductEntity | null> {
    for (const product of this.store.values()) {
      if (product.sku === sku) return Promise.resolve(product);
    }
    return Promise.resolve(null);
  }

  list(params: ListProductsRepoParams): Promise<ListProductsRepoResult> {
    let items = Array.from(this.store.values());
    if (params.search && params.search.trim() !== '') {
      const term = params.search.trim().toLowerCase();
      items = items.filter(
        (p) => p.name.toLowerCase().includes(term) || p.product_id.toLowerCase().includes(term)
      );
    }
    if (params.isActive !== undefined) {
      items = items.filter((p) => p.is_active === params.isActive);
    }
    const total = items.length;
    const offset = (params.page - 1) * params.limit;
    return Promise.resolve({ items: items.slice(offset, offset + params.limit), total });
  }

  update(id: string, input: UpdateProductInput): Promise<ProductEntity | null> {
    const existing = this.store.get(id);
    if (!existing) return Promise.resolve(null);
    const updated: ProductEntity = {
      ...existing,
      ...(input.product_id !== undefined ? { product_id: input.product_id } : {}),
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.sku !== undefined ? { sku: input.sku } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.unit !== undefined ? { unit: input.unit } : {}),
      ...(input.is_active !== undefined ? { is_active: input.is_active } : {}),
      updated_at: new Date(),
    };
    this.store.set(id, updated);
    return Promise.resolve(updated);
  }

  deleteOrSoftDeactivate(id: string): Promise<DeleteProductRepoResult | null> {
    const existing = this.store.get(id);
    if (!existing) return Promise.resolve(null);
    if (this.productsWithHistory.has(id)) {
      const deactivated: ProductEntity = {
        ...existing,
        is_active: false,
        updated_at: new Date(),
      };
      this.store.set(id, deactivated);
      return Promise.resolve({ product: deactivated, action: 'deactivated' });
    }
    this.store.delete(id);
    return Promise.resolve({ product: existing, action: 'deleted' });
  }
}

describe('Product Management CRUD API', () => {
  let server: http.Server;
  let baseUrl: string;
  let authToken: string;
  const repo = new InMemoryProductsRepository();

  beforeAll(async () => {
    authToken = jwt.sign({ sub: crypto.randomUUID(), username: 'tester' }, env.JWT_SECRET, {
      algorithm: 'HS256',
      expiresIn: '1h',
      issuer: 'inventory-management-api',
    });

    const app = createApp({
      productsService: new ProductsService(repo),
    });

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const address = server.address();
        if (address && typeof address === 'object') {
          baseUrl = `http://127.0.0.1:${address.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  });

  it('rejects unauthenticated access to /api/products', async () => {
    const res = await fetch(`${baseUrl}/api/products`);
    expect(res.status).toBe(401);
  });

  it('POST /api/products creates products and prevents duplicate product_id', async () => {
    const createRes = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        product_id: 'PRD001',
        name: 'Wireless Scanner',
        sku: 'SKU-001',
        unit: 'pcs',
      }),
    });
    expect(createRes.status).toBe(201);

    const dupProductIdRes = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        product_id: 'PRD001',
        name: 'Duplicate ID Product',
        sku: 'SKU-999',
        unit: 'pcs',
      }),
    });
    expect(dupProductIdRes.status).toBe(409);
    const dupBody = (await dupProductIdRes.json()) as ApiErrorResponse;
    expect(dupBody.errors[0]?.code).toBe('DUPLICATE_PRODUCT_ID');
  });

  it('GET /api/products supports search by name/product_id and pagination', async () => {
    await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        product_id: 'PRD002',
        name: 'Thermal Label Roll',
        sku: 'SKU-002',
        unit: 'roll',
      }),
    });

    const searchRes = await fetch(`${baseUrl}/api/products?search=PRD002&page=1&limit=5`, {
      headers: { authorization: `Bearer ${authToken}` },
    });
    expect(searchRes.status).toBe(200);
    const searchBody = (await searchRes.json()) as ApiSuccessResponse<{
      items: ProductEntity[];
      pagination: { page: number; limit: number };
    }>;
    expect(searchBody.data.items).toHaveLength(1);
    expect(searchBody.data.items[0]?.product_id).toBe('PRD002');
    expect(searchBody.data.pagination.page).toBe(1);
  });

  it('GET / PATCH / DELETE work and soft-deactivate when history exists', async () => {
    const createNoHistory = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        product_id: 'PRD003',
        name: 'Packing Tape',
        sku: 'SKU-003',
        unit: 'roll',
      }),
    });
    const noHistoryData = (await createNoHistory.json()) as ApiSuccessResponse<{
      product: ProductEntity;
    }>;
    const tapeId = noHistoryData.data.product.id;

    const patchRes = await fetch(`${baseUrl}/api/products/${tapeId}`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ name: 'Heavy Packing Tape' }),
    });
    expect(patchRes.status).toBe(200);

    const deleteUnusedRes = await fetch(`${baseUrl}/api/products/${tapeId}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${authToken}` },
    });
    const deleteUnusedBody = (await deleteUnusedRes.json()) as ApiSuccessResponse<{ action: string }>;
    expect(deleteUnusedBody.data.action).toBe('deleted');

    const createWithHistory = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        product_id: 'PRD004',
        name: 'RFID Pallet Tag',
        sku: 'SKU-004',
        unit: 'pcs',
      }),
    });
    const withHistoryData = (await createWithHistory.json()) as ApiSuccessResponse<{
      product: ProductEntity;
    }>;
    const rfidId = withHistoryData.data.product.id;
    repo.markProductHasHistory(rfidId);

    const softDeleteRes = await fetch(`${baseUrl}/api/products/${rfidId}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${authToken}` },
    });
    const softDeleteBody = (await softDeleteRes.json()) as ApiSuccessResponse<{
      action: string;
      product: ProductEntity;
    }>;
    expect(softDeleteBody.data.action).toBe('deactivated');
    expect(softDeleteBody.data.product.is_active).toBe(false);
  });
});
