import type { PoolClient } from 'pg';
import { pool, withTransaction } from '../../database/pool.js';
import type { ListTransactionsQuery } from './inventory.validation.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

export interface LockedProductRecord {
  id: string;
  product_id: string;
  name: string;
  sku: string;
  unit: string;
  is_active: boolean;
}

export interface TransactionEntity {
  id: string;
  event_id: string;
  product_id: string;
  transaction_type: 'purchase' | 'sale';
  quantity: number;
  total_cost: string;
  occurred_at: Date;
  processed_at: Date;
}

export interface InventoryBatchEntity {
  id: string;
  product_id: string;
  purchase_transaction_id: string;
  purchased_quantity: number;
  remaining_quantity: number;
  unit_cost: string;
  purchased_at: Date;
  created_at: Date;
}

export interface SaleBatchAllocationEntity {
  id: string;
  sale_transaction_id: string;
  inventory_batch_id: string;
  quantity_consumed: number;
  unit_cost: string;
  total_cost: string;
  created_at: Date;
}

interface RawTransactionRow {
  id: string;
  event_id: string;
  product_id: string;
  transaction_type: 'purchase' | 'sale';
  quantity: string | number;
  total_cost: string;
  occurred_at: Date;
  processed_at: Date;
}

interface RawBatchRow {
  id: string;
  product_id: string;
  purchase_transaction_id: string;
  purchased_quantity: string | number;
  remaining_quantity: string | number;
  unit_cost: string;
  purchased_at: Date;
  created_at: Date;
}

interface RawAllocationRow {
  id: string;
  sale_transaction_id: string;
  inventory_batch_id: string;
  quantity_consumed: string | number;
  unit_cost: string;
  total_cost: string;
  created_at: Date;
}

function mapTransactionRow(row: RawTransactionRow): TransactionEntity {
  return {
    id: row.id,
    event_id: row.event_id,
    product_id: row.product_id,
    transaction_type: row.transaction_type,
    quantity: Number(row.quantity),
    total_cost: row.total_cost,
    occurred_at: row.occurred_at,
    processed_at: row.processed_at,
  };
}

function mapBatchRow(row: RawBatchRow): InventoryBatchEntity {
  return {
    id: row.id,
    product_id: row.product_id,
    purchase_transaction_id: row.purchase_transaction_id,
    purchased_quantity: Number(row.purchased_quantity),
    remaining_quantity: Number(row.remaining_quantity),
    unit_cost: row.unit_cost,
    purchased_at: row.purchased_at,
    created_at: row.created_at,
  };
}

function mapAllocationRow(row: RawAllocationRow): SaleBatchAllocationEntity {
  return {
    id: row.id,
    sale_transaction_id: row.sale_transaction_id,
    inventory_batch_id: row.inventory_batch_id,
    quantity_consumed: Number(row.quantity_consumed),
    unit_cost: row.unit_cost,
    total_cost: row.total_cost,
    created_at: row.created_at,
  };
}

export interface IInventoryTxRepository {
  claimEvent(eventId: string, eventType: 'purchase' | 'sale'): Promise<boolean>;
  markEventProcessed(eventId: string): Promise<void>;
  findTransactionByEventId(eventId: string): Promise<TransactionEntity | null>;
  lockProductByIdentifier(identifier: string): Promise<LockedProductRecord | null>;
  insertTransaction(params: {
    event_id: string;
    product_id: string;
    transaction_type: 'purchase' | 'sale';
    quantity: number;
    total_cost: string;
    occurred_at: Date;
  }): Promise<TransactionEntity>;
  insertBatch(params: {
    product_id: string;
    purchase_transaction_id: string;
    purchased_quantity: number;
    remaining_quantity: number;
    unit_cost: string;
    purchased_at: Date;
  }): Promise<InventoryBatchEntity>;
  lockAvailableBatchesForProduct(productUuid: string): Promise<InventoryBatchEntity[]>;
  updateBatchRemainingQuantity(
    batchId: string,
    newRemainingQuantity: number,
    consumedQuantity: number
  ): Promise<void>;
  insertSaleAllocations(
    allocations: Array<{
      sale_transaction_id: string;
      inventory_batch_id: string;
      quantity_consumed: number;
      unit_cost: string;
      total_cost: string;
    }>
  ): Promise<SaleBatchAllocationEntity[]>;
  getSaleAllocationsByTransactionId(
    saleTransactionId: string
  ): Promise<SaleBatchAllocationEntity[]>;
}

export interface IInventoryUnitOfWork {
  runInTransaction<T>(fn: (txRepo: IInventoryTxRepository) => Promise<T>): Promise<T>;
  findProductByIdentifier(identifier: string): Promise<LockedProductRecord | null>;
  getActiveBatchesForProduct(productUuid: string): Promise<InventoryBatchEntity[]>;
  listTransactions(query: ListTransactionsQuery): Promise<{
    items: TransactionEntity[];
    total: number;
  }>;
  getSaleAllocations(saleTransactionId: string): Promise<SaleBatchAllocationEntity[]>;
}

class PgInventoryTxRepository implements IInventoryTxRepository {
  constructor(private readonly client: PoolClient) {}

  async claimEvent(eventId: string, eventType: 'purchase' | 'sale'): Promise<boolean> {
    const result = await this.client.query<{ event_id: string }>(
      `
      INSERT INTO processed_events (event_id, event_type, status)
      VALUES ($1, $2, 'PROCESSING')
      ON CONFLICT (event_id) DO NOTHING
      RETURNING event_id
      `,
      [eventId, eventType]
    );
    return (result.rowCount ?? 0) > 0;
  }

  async markEventProcessed(eventId: string): Promise<void> {
    await this.client.query(
      `
      UPDATE processed_events
      SET status = 'PROCESSED', processed_at = CURRENT_TIMESTAMP, error_message = NULL
      WHERE event_id = $1
      `,
      [eventId]
    );
  }

  async findTransactionByEventId(eventId: string): Promise<TransactionEntity | null> {
    const result = await this.client.query<RawTransactionRow>(
      `
      SELECT id, event_id, product_id, transaction_type, quantity, total_cost::text, occurred_at, processed_at
      FROM transactions
      WHERE event_id = $1
      LIMIT 1
      `,
      [eventId]
    );
    const row = result.rows[0];
    return row ? mapTransactionRow(row) : null;
  }

  async lockProductByIdentifier(identifier: string): Promise<LockedProductRecord | null> {
    const query = isUuid(identifier)
      ? `
        SELECT id, product_id, name, sku, unit, is_active
        FROM products
        WHERE id = $1
        FOR UPDATE
        `
      : `
        SELECT id, product_id, name, sku, unit, is_active
        FROM products
        WHERE product_id = $1
        FOR UPDATE
        `;

    const result = await this.client.query<LockedProductRecord>(query, [identifier]);
    return result.rows[0] ?? null;
  }

  async insertTransaction(params: {
    event_id: string;
    product_id: string;
    transaction_type: 'purchase' | 'sale';
    quantity: number;
    total_cost: string;
    occurred_at: Date;
  }): Promise<TransactionEntity> {
    const result = await this.client.query<RawTransactionRow>(
      `
      INSERT INTO transactions (event_id, product_id, transaction_type, quantity, total_cost, occurred_at)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING id, event_id, product_id, transaction_type, quantity, total_cost::text, occurred_at, processed_at
      `,
      [
        params.event_id,
        params.product_id,
        params.transaction_type,
        params.quantity,
        params.total_cost,
        params.occurred_at,
      ]
    );
    const row = result.rows[0];
    if (!row) {
      throw new Error('Failed to insert inventory transaction');
    }
    return mapTransactionRow(row);
  }

  async insertBatch(params: {
    product_id: string;
    purchase_transaction_id: string;
    purchased_quantity: number;
    remaining_quantity: number;
    unit_cost: string;
    purchased_at: Date;
  }): Promise<InventoryBatchEntity> {
    const result = await this.client.query<RawBatchRow>(
      `
      INSERT INTO inventory_batches (
        product_id,
        purchase_transaction_id,
        purchased_quantity,
        remaining_quantity,
        unit_cost,
        purchased_at
      )
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING id, product_id, purchase_transaction_id, purchased_quantity, remaining_quantity, unit_cost::text, purchased_at, created_at
      `,
      [
        params.product_id,
        params.purchase_transaction_id,
        params.purchased_quantity,
        params.remaining_quantity,
        params.unit_cost,
        params.purchased_at,
      ]
    );
    const row = result.rows[0];
    if (!row) {
      throw new Error('Failed to insert inventory batch');
    }
    return mapBatchRow(row);
  }

  async lockAvailableBatchesForProduct(productUuid: string): Promise<InventoryBatchEntity[]> {
    const result = await this.client.query<RawBatchRow>(
      `
      SELECT id, product_id, purchase_transaction_id, purchased_quantity, remaining_quantity, unit_cost::text, purchased_at, created_at
      FROM inventory_batches
      WHERE product_id = $1 AND remaining_quantity > 0
      ORDER BY purchased_at ASC, created_at ASC, id ASC
      FOR UPDATE
      `,
      [productUuid]
    );
    return result.rows.map(mapBatchRow);
  }

  async updateBatchRemainingQuantity(
    batchId: string,
    newRemainingQuantity: number,
    consumedQuantity: number
  ): Promise<void> {
    const result = await this.client.query<{ id: string }>(
      `
      UPDATE inventory_batches
      SET remaining_quantity = $1
      WHERE id = $2 AND remaining_quantity >= $3
      RETURNING id
      `,
      [newRemainingQuantity, batchId, consumedQuantity]
    );

    if ((result.rowCount ?? 0) === 0) {
      throw new Error(
        `Concurrent modification or negative inventory prevented for batch ${batchId}`
      );
    }
  }

  async insertSaleAllocations(
    allocations: Array<{
      sale_transaction_id: string;
      inventory_batch_id: string;
      quantity_consumed: number;
      unit_cost: string;
      total_cost: string;
    }>
  ): Promise<SaleBatchAllocationEntity[]> {
    const inserted: SaleBatchAllocationEntity[] = [];

    for (const allocation of allocations) {
      const result = await this.client.query<RawAllocationRow>(
        `
        INSERT INTO sale_batch_allocations (
          sale_transaction_id,
          inventory_batch_id,
          quantity_consumed,
          unit_cost,
          total_cost
        )
        VALUES ($1, $2, $3, $4, $5)
        RETURNING id, sale_transaction_id, inventory_batch_id, quantity_consumed, unit_cost::text, total_cost::text, created_at
        `,
        [
          allocation.sale_transaction_id,
          allocation.inventory_batch_id,
          allocation.quantity_consumed,
          allocation.unit_cost,
          allocation.total_cost,
        ]
      );
      const row = result.rows[0];
      if (!row) {
        throw new Error('Failed to insert sale batch allocation');
      }
      inserted.push(mapAllocationRow(row));
    }

    return inserted;
  }

  async getSaleAllocationsByTransactionId(
    saleTransactionId: string
  ): Promise<SaleBatchAllocationEntity[]> {
    const result = await this.client.query<RawAllocationRow>(
      `
      SELECT id, sale_transaction_id, inventory_batch_id, quantity_consumed, unit_cost::text, total_cost::text, created_at
      FROM sale_batch_allocations
      WHERE sale_transaction_id = $1
      ORDER BY created_at ASC, id ASC
      `,
      [saleTransactionId]
    );
    return result.rows.map(mapAllocationRow);
  }
}

export class PgInventoryUnitOfWork implements IInventoryUnitOfWork {
  runInTransaction<T>(fn: (txRepo: IInventoryTxRepository) => Promise<T>): Promise<T> {
    return withTransaction((client) => {
      const txRepo = new PgInventoryTxRepository(client);
      return fn(txRepo);
    });
  }

  async findProductByIdentifier(identifier: string): Promise<LockedProductRecord | null> {
    const query = isUuid(identifier)
      ? 'SELECT id, product_id, name, sku, unit, is_active FROM products WHERE id = $1 LIMIT 1'
      : 'SELECT id, product_id, name, sku, unit, is_active FROM products WHERE product_id = $1 LIMIT 1';
    const result = await pool.query<LockedProductRecord>(query, [identifier]);
    return result.rows[0] ?? null;
  }

  async getActiveBatchesForProduct(productUuid: string): Promise<InventoryBatchEntity[]> {
    const result = await pool.query<RawBatchRow>(
      `
      SELECT id, product_id, purchase_transaction_id, purchased_quantity, remaining_quantity, unit_cost::text, purchased_at, created_at
      FROM inventory_batches
      WHERE product_id = $1 AND remaining_quantity > 0
      ORDER BY purchased_at ASC, created_at ASC, id ASC
      `,
      [productUuid]
    );
    return result.rows.map(mapBatchRow);
  }

  async listTransactions(query: ListTransactionsQuery): Promise<{
    items: TransactionEntity[];
    total: number;
  }> {
    const conditions: string[] = [];
    const values: unknown[] = [];

    if (query.product_id) {
      const product = await this.findProductByIdentifier(query.product_id);
      if (!product) {
        return { items: [], total: 0 };
      }
      values.push(product.id);
      conditions.push(`product_id = $${String(values.length)}`);
    }

    if (query.transaction_type) {
      values.push(query.transaction_type);
      conditions.push(`transaction_type = $${String(values.length)}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countResult = await pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM transactions ${whereClause}`,
      values
    );
    const total = countResult.rows[0]?.total ?? 0;

    const offset = (query.page - 1) * query.limit;
    const listValues = [...values, query.limit, offset];
    const limitParam = String(values.length + 1);
    const offsetParam = String(values.length + 2);

    const rowsResult = await pool.query<RawTransactionRow>(
      `
      SELECT id, event_id, product_id, transaction_type, quantity, total_cost::text, occurred_at, processed_at
      FROM transactions
      ${whereClause}
      ORDER BY occurred_at DESC, processed_at DESC, id DESC
      LIMIT $${limitParam} OFFSET $${offsetParam}
      `,
      listValues
    );

    return {
      items: rowsResult.rows.map(mapTransactionRow),
      total,
    };
  }

  async getSaleAllocations(saleTransactionId: string): Promise<SaleBatchAllocationEntity[]> {
    const result = await pool.query<RawAllocationRow>(
      `
      SELECT id, sale_transaction_id, inventory_batch_id, quantity_consumed, unit_cost::text, total_cost::text, created_at
      FROM sale_batch_allocations
      WHERE sale_transaction_id = $1
      ORDER BY created_at ASC, id ASC
      `,
      [saleTransactionId]
    );
    return result.rows.map(mapAllocationRow);
  }
}

export const pgInventoryUnitOfWork = new PgInventoryUnitOfWork();
