import { pool, withTransaction } from '../../database/pool.js';
import type { CreateProductInput, UpdateProductInput } from './products.schema.js';

export interface ProductEntity {
  id: string;
  product_id: string;
  name: string;
  sku: string;
  description: string | null;
  unit: string;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
}

export interface ListProductsRepoParams {
  search?: string | undefined;
  isActive?: boolean | undefined;
  page: number;
  limit: number;
}

export interface ListProductsRepoResult {
  items: ProductEntity[];
  total: number;
}

export interface DeleteProductRepoResult {
  product: ProductEntity;
  action: 'deleted' | 'deactivated';
}

export interface IProductsRepository {
  create(input: CreateProductInput): Promise<ProductEntity>;
  findById(id: string): Promise<ProductEntity | null>;
  findByProductId(productId: string): Promise<ProductEntity | null>;
  findBySku(sku: string): Promise<ProductEntity | null>;
  list(params: ListProductsRepoParams): Promise<ListProductsRepoResult>;
  update(id: string, input: UpdateProductInput): Promise<ProductEntity | null>;
  deleteOrSoftDeactivate(id: string): Promise<DeleteProductRepoResult | null>;
}

export class ProductsRepository implements IProductsRepository {
  async create(input: CreateProductInput): Promise<ProductEntity> {
    const result = await pool.query<ProductEntity>(
      `
      INSERT INTO products (product_id, name, sku, description, unit, is_active)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING id, product_id, name, sku, description, unit, is_active, created_at, updated_at
      `,
      [
        input.product_id,
        input.name,
        input.sku,
        input.description ?? null,
        input.unit,
        input.is_active,
      ]
    );

    const created = result.rows[0];
    if (!created) {
      throw new Error('Failed to create product record');
    }
    return created;
  }

  async findById(id: string): Promise<ProductEntity | null> {
    const result = await pool.query<ProductEntity>(
      `
      SELECT id, product_id, name, sku, description, unit, is_active, created_at, updated_at
      FROM products
      WHERE id = $1
      LIMIT 1
      `,
      [id]
    );
    return result.rows[0] ?? null;
  }

  async findByProductId(productId: string): Promise<ProductEntity | null> {
    const result = await pool.query<ProductEntity>(
      `
      SELECT id, product_id, name, sku, description, unit, is_active, created_at, updated_at
      FROM products
      WHERE product_id = $1
      LIMIT 1
      `,
      [productId]
    );
    return result.rows[0] ?? null;
  }

  async findBySku(sku: string): Promise<ProductEntity | null> {
    const result = await pool.query<ProductEntity>(
      `
      SELECT id, product_id, name, sku, description, unit, is_active, created_at, updated_at
      FROM products
      WHERE sku = $1
      LIMIT 1
      `,
      [sku]
    );
    return result.rows[0] ?? null;
  }

  async list(params: ListProductsRepoParams): Promise<ListProductsRepoResult> {
    const conditions: string[] = [];
    const values: unknown[] = [];

    if (params.search && params.search.trim() !== '') {
      values.push(`%${params.search.trim()}%`);
      const paramIndex = String(values.length);
      conditions.push(`(name ILIKE $${paramIndex} OR product_id ILIKE $${paramIndex})`);
    }

    if (params.isActive !== undefined) {
      values.push(params.isActive);
      const paramIndex = String(values.length);
      conditions.push(`is_active = $${paramIndex}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countQuery = `SELECT COUNT(*)::int AS total FROM products ${whereClause}`;
    const countResult = await pool.query<{ total: number }>(countQuery, values);
    const total = countResult.rows[0]?.total ?? 0;

    const offset = (params.page - 1) * params.limit;
    const listValues = [...values, params.limit, offset];
    const limitParam = String(values.length + 1);
    const offsetParam = String(values.length + 2);

    const listQuery = `
      SELECT id, product_id, name, sku, description, unit, is_active, created_at, updated_at
      FROM products
      ${whereClause}
      ORDER BY created_at DESC, product_id ASC
      LIMIT $${limitParam} OFFSET $${offsetParam}
    `;

    const itemsResult = await pool.query<ProductEntity>(listQuery, listValues);

    return {
      items: itemsResult.rows,
      total,
    };
  }

  async update(id: string, input: UpdateProductInput): Promise<ProductEntity | null> {
    const setClauses: string[] = [];
    const values: unknown[] = [];

    const addField = (column: string, value: unknown): void => {
      values.push(value);
      setClauses.push(`${column} = $${String(values.length)}`);
    };

    if (input.product_id !== undefined) addField('product_id', input.product_id);
    if (input.name !== undefined) addField('name', input.name);
    if (input.sku !== undefined) addField('sku', input.sku);
    if (input.description !== undefined) addField('description', input.description);
    if (input.unit !== undefined) addField('unit', input.unit);
    if (input.is_active !== undefined) addField('is_active', input.is_active);

    if (setClauses.length === 0) {
      return this.findById(id);
    }

    values.push(id);
    const idParam = String(values.length);

    const query = `
      UPDATE products
      SET ${setClauses.join(', ')}
      WHERE id = $${idParam}
      RETURNING id, product_id, name, sku, description, unit, is_active, created_at, updated_at
    `;

    const result = await pool.query<ProductEntity>(query, values);
    return result.rows[0] ?? null;
  }

  async deleteOrSoftDeactivate(id: string): Promise<DeleteProductRepoResult | null> {
    return withTransaction(async (client) => {
      const existingResult = await client.query<ProductEntity>(
        `
        SELECT id, product_id, name, sku, description, unit, is_active, created_at, updated_at
        FROM products
        WHERE id = $1
        FOR UPDATE
        `,
        [id]
      );

      const existing = existingResult.rows[0];
      if (!existing) {
        return null;
      }

      const historyResult = await client.query<{ has_history: boolean }>(
        `
        SELECT (
          EXISTS (SELECT 1 FROM transactions WHERE product_id = $1)
          OR EXISTS (SELECT 1 FROM inventory_batches WHERE product_id = $1)
        ) AS has_history
        `,
        [id]
      );

      const hasHistory = historyResult.rows[0]?.has_history ?? false;

      if (hasHistory) {
        const deactivatedResult = await client.query<ProductEntity>(
          `
          UPDATE products
          SET is_active = FALSE
          WHERE id = $1
          RETURNING id, product_id, name, sku, description, unit, is_active, created_at, updated_at
          `,
          [id]
        );
        const deactivated = deactivatedResult.rows[0];
        if (!deactivated) {
          throw new Error('Failed to soft-deactivate product');
        }
        return { product: deactivated, action: 'deactivated' };
      }

      const deletedResult = await client.query<ProductEntity>(
        `
        DELETE FROM products
        WHERE id = $1
        RETURNING id, product_id, name, sku, description, unit, is_active, created_at, updated_at
        `,
        [id]
      );
      const deleted = deletedResult.rows[0];
      if (!deleted) {
        throw new Error('Failed to delete product');
      }
      return { product: deleted, action: 'deleted' };
    });
  }
}

export const productsRepository = new ProductsRepository();
