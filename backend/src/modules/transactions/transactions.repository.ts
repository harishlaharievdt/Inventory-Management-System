import { pool } from '../../database/pool.js';
import { isUuid } from '../inventory/inventory.repository.js';
import type { ListTransactionsLedgerQuery } from './transactions.schema.js';

export interface LedgerBatchAllocationItem {
  id: string;
  sale_transaction_id: string;
  inventory_batch_id: string;
  quantity_consumed: number;
  unit_cost: string;
  total_cost: string;
  purchased_at: Date | null;
  created_at: Date;
}

export interface TransactionLedgerItem {
  id: string;
  event_id: string;
  product: {
    id: string;
    product_id: string;
    name: string;
    sku: string;
    unit: string;
  };
  transaction_type: 'purchase' | 'sale';
  quantity: number;
  occurred_at: Date;
  processed_at: Date;
  fifo_total_cost: string;
  allocations: LedgerBatchAllocationItem[];
}

export interface ITransactionsRepository {
  listTransactions(query: ListTransactionsLedgerQuery): Promise<{
    items: TransactionLedgerItem[];
    total: number;
  }>;
  findById(id: string): Promise<TransactionLedgerItem | null>;
  getAllocationsByTransactionId(id: string): Promise<{
    transaction: TransactionLedgerItem | null;
    allocations: LedgerBatchAllocationItem[];
  }>;
}

interface RawLedgerRow {
  id: string;
  event_id: string;
  product_uuid: string;
  product_code: string;
  product_name: string;
  product_sku: string;
  product_unit: string;
  transaction_type: 'purchase' | 'sale';
  quantity: string | number;
  total_cost: string;
  occurred_at: Date;
  processed_at: Date;
}

interface RawAllocationJoinedRow {
  id: string;
  sale_transaction_id: string;
  inventory_batch_id: string;
  quantity_consumed: string | number;
  unit_cost: string;
  total_cost: string;
  purchased_at: Date | null;
  created_at: Date;
}

const SORT_COLUMNS: Record<ListTransactionsLedgerQuery['sort_by'], string> = {
  occurred_at: 't.occurred_at',
  processed_at: 't.processed_at',
  quantity: 't.quantity',
  total_cost: 't.total_cost',
};

function mapLedgerRow(
  row: RawLedgerRow,
  allocationsMap: Map<string, LedgerBatchAllocationItem[]>
): TransactionLedgerItem {
  return {
    id: row.id,
    event_id: row.event_id,
    product: {
      id: row.product_uuid,
      product_id: row.product_code,
      name: row.product_name,
      sku: row.product_sku,
      unit: row.product_unit,
    },
    transaction_type: row.transaction_type,
    quantity: Number(row.quantity),
    occurred_at: row.occurred_at,
    processed_at: row.processed_at,
    fifo_total_cost: row.total_cost,
    allocations: allocationsMap.get(row.id) ?? [],
  };
}

function mapAllocationRow(row: RawAllocationJoinedRow): LedgerBatchAllocationItem {
  return {
    id: row.id,
    sale_transaction_id: row.sale_transaction_id,
    inventory_batch_id: row.inventory_batch_id,
    quantity_consumed: Number(row.quantity_consumed),
    unit_cost: row.unit_cost,
    total_cost: row.total_cost,
    purchased_at: row.purchased_at,
    created_at: row.created_at,
  };
}

export class PgTransactionsRepository implements ITransactionsRepository {
  private async fetchAllocationsForSales(
    saleTransactionIds: string[]
  ): Promise<Map<string, LedgerBatchAllocationItem[]>> {
    const map = new Map<string, LedgerBatchAllocationItem[]>();
    if (saleTransactionIds.length === 0) {
      return map;
    }

    const result = await pool.query<RawAllocationJoinedRow>(
      `
      SELECT
        a.id,
        a.sale_transaction_id,
        a.inventory_batch_id,
        a.quantity_consumed,
        a.unit_cost::text,
        a.total_cost::text,
        b.purchased_at,
        a.created_at
      FROM sale_batch_allocations a
      INNER JOIN inventory_batches b ON b.id = a.inventory_batch_id
      WHERE a.sale_transaction_id = ANY($1::uuid[])
      ORDER BY a.created_at ASC, a.id ASC
      `,
      [saleTransactionIds]
    );

    for (const row of result.rows) {
      const item = mapAllocationRow(row);
      const existing = map.get(item.sale_transaction_id);
      if (existing) {
        existing.push(item);
      } else {
        map.set(item.sale_transaction_id, [item]);
      }
    }

    return map;
  }

  async listTransactions(query: ListTransactionsLedgerQuery): Promise<{
    items: TransactionLedgerItem[];
    total: number;
  }> {
    const conditions: string[] = [];
    const values: unknown[] = [];

    if (query.search && query.search.trim() !== '') {
      values.push(`%${query.search.trim()}%`);
      const idx = String(values.length);
      conditions.push(
        `(p.product_id ILIKE $${idx} OR p.name ILIKE $${idx} OR t.event_id ILIKE $${idx} OR t.id::text ILIKE $${idx})`
      );
    }

    if (query.product_id) {
      values.push(query.product_id);
      const idx = String(values.length);
      if (isUuid(query.product_id)) {
        conditions.push(`p.id = $${idx}`);
      } else {
        conditions.push(`p.product_id = $${idx}`);
      }
    }

    if (query.transaction_type) {
      values.push(query.transaction_type);
      conditions.push(`t.transaction_type = $${String(values.length)}`);
    }

    if (query.start_date) {
      values.push(query.start_date);
      conditions.push(`t.occurred_at >= $${String(values.length)}::timestamptz`);
    }

    if (query.end_date) {
      values.push(query.end_date);
      conditions.push(`t.occurred_at <= $${String(values.length)}::timestamptz`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const sortColumn = SORT_COLUMNS[query.sort_by];
    const sortDir = query.sort_order === 'asc' ? 'ASC' : 'DESC';

    const countResult = await pool.query<{ total: number }>(
      `
      SELECT COUNT(*)::int AS total
      FROM transactions t
      INNER JOIN products p ON p.id = t.product_id
      ${whereClause}
      `,
      values
    );
    const total = countResult.rows[0]?.total ?? 0;

    const offset = (query.page - 1) * query.limit;
    const listValues = [...values, query.limit, offset];
    const limitParam = String(values.length + 1);
    const offsetParam = String(values.length + 2);

    const rowsResult = await pool.query<RawLedgerRow>(
      `
      SELECT
        t.id,
        t.event_id,
        p.id AS product_uuid,
        p.product_id AS product_code,
        p.name AS product_name,
        p.sku AS product_sku,
        p.unit AS product_unit,
        t.transaction_type,
        t.quantity,
        t.total_cost::text,
        t.occurred_at,
        t.processed_at
      FROM transactions t
      INNER JOIN products p ON p.id = t.product_id
      ${whereClause}
      ORDER BY ${sortColumn} ${sortDir}, t.processed_at DESC, t.id DESC
      LIMIT $${limitParam} OFFSET $${offsetParam}
      `,
      listValues
    );

    const saleIds = rowsResult.rows
      .filter((row) => row.transaction_type === 'sale')
      .map((row) => row.id);
    const allocationsMap = await this.fetchAllocationsForSales(saleIds);

    return {
      items: rowsResult.rows.map((row) => mapLedgerRow(row, allocationsMap)),
      total,
    };
  }

  async findById(id: string): Promise<TransactionLedgerItem | null> {
    const result = await pool.query<RawLedgerRow>(
      `
      SELECT
        t.id,
        t.event_id,
        p.id AS product_uuid,
        p.product_id AS product_code,
        p.name AS product_name,
        p.sku AS product_sku,
        p.unit AS product_unit,
        t.transaction_type,
        t.quantity,
        t.total_cost::text,
        t.occurred_at,
        t.processed_at
      FROM transactions t
      INNER JOIN products p ON p.id = t.product_id
      WHERE t.id = $1
      LIMIT 1
      `,
      [id]
    );

    const row = result.rows[0];
    if (!row) return null;

    const allocationsMap =
      row.transaction_type === 'sale'
        ? await this.fetchAllocationsForSales([row.id])
        : new Map<string, LedgerBatchAllocationItem[]>();

    return mapLedgerRow(row, allocationsMap);
  }

  async getAllocationsByTransactionId(id: string): Promise<{
    transaction: TransactionLedgerItem | null;
    allocations: LedgerBatchAllocationItem[];
  }> {
    const transaction = await this.findById(id);
    if (!transaction) {
      return { transaction: null, allocations: [] };
    }
    return { transaction, allocations: transaction.allocations };
  }
}

export const pgTransactionsRepository = new PgTransactionsRepository();
