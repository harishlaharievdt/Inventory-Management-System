import { pool } from '../../database/pool.js';
import { FifoDecimal } from './fifo.service.js';
import { isUuid, type InventoryBatchEntity } from './inventory.repository.js';
import type { ListBatchesQuery, ListInventoryQuery } from './inventory.validation.js';

export interface InventoryOverviewItem {
  id: string;
  product_id: string;
  product_name: string;
  sku: string;
  unit: string;
  is_active: boolean;
  current_quantity: number;
  total_inventory_cost: string;
  average_cost_per_unit: string;
  active_batches_count: number;
}

export interface GlobalInventorySummary {
  total_products: number;
  active_products: number;
  in_stock_products: number;
  total_current_quantity: number;
  total_inventory_cost: string;
  average_cost_per_unit: string;
  active_batches_count: number;
}

export interface ProductInventoryDetail extends InventoryOverviewItem {
  description: string | null;
}

export interface IInventoryQueryRepository {
  listInventoryOverview(query: ListInventoryQuery): Promise<{
    items: InventoryOverviewItem[];
    total: number;
  }>;
  getGlobalSummary(): Promise<GlobalInventorySummary>;
  getProductInventory(productIdentifier: string): Promise<ProductInventoryDetail | null>;
  listProductBatches(
    productUuid: string,
    query: ListBatchesQuery
  ): Promise<{ items: InventoryBatchEntity[]; total: number }>;
}

interface RawOverviewRow {
  id: string;
  product_id: string;
  product_name: string;
  sku: string;
  unit: string;
  is_active: boolean;
  current_quantity: string | number;
  total_inventory_cost: string;
  active_batches_count: string | number;
  description?: string | null;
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

const OVERVIEW_SORT_COLUMNS: Record<ListInventoryQuery['sort_by'], string> = {
  product_id: 'product_id',
  product_name: 'product_name',
  current_quantity: 'current_quantity',
  total_inventory_cost: 'total_inventory_cost',
  average_cost_per_unit: 'average_cost_per_unit',
};

const BATCH_SORT_COLUMNS: Record<ListBatchesQuery['sort_by'], string> = {
  purchased_at: 'purchased_at',
  remaining_quantity: 'remaining_quantity',
  unit_cost: 'unit_cost',
  created_at: 'created_at',
};

function mapOverviewRow(row: RawOverviewRow): InventoryOverviewItem {
  const qty = Number(row.current_quantity);
  const totalCostDec = new FifoDecimal(row.total_inventory_cost);
  const avgCostDec = qty > 0 ? totalCostDec.div(qty) : new FifoDecimal(0);

  return {
    id: row.id,
    product_id: row.product_id,
    product_name: row.product_name,
    sku: row.sku,
    unit: row.unit,
    is_active: row.is_active,
    current_quantity: qty,
    total_inventory_cost: totalCostDec.toFixed(4),
    average_cost_per_unit: avgCostDec.toFixed(4),
    active_batches_count: Number(row.active_batches_count),
  };
}

export class PgInventoryQueryRepository implements IInventoryQueryRepository {
  async listInventoryOverview(query: ListInventoryQuery): Promise<{
    items: InventoryOverviewItem[];
    total: number;
  }> {
    const conditions: string[] = [];
    const values: unknown[] = [];

    if (query.search && query.search.trim() !== '') {
      values.push(`%${query.search.trim()}%`);
      const idx = String(values.length);
      conditions.push(
        `(product_id ILIKE $${idx} OR product_name ILIKE $${idx} OR sku ILIKE $${idx})`
      );
    }

    if (query.is_active !== undefined) {
      values.push(query.is_active);
      conditions.push(`is_active = $${String(values.length)}`);
    }

    if (query.in_stock_only) {
      conditions.push('current_quantity > 0');
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const sortColumn = OVERVIEW_SORT_COLUMNS[query.sort_by];
    const sortDir = query.sort_order === 'desc' ? 'DESC' : 'ASC';

    const cte = `
      WITH product_stock AS (
        SELECT
          p.id,
          p.product_id,
          p.name AS product_name,
          p.sku,
          p.unit,
          p.is_active,
          COALESCE(SUM(b.remaining_quantity), 0)::bigint AS current_quantity,
          COALESCE(SUM(b.remaining_quantity * b.unit_cost), 0)::numeric(18, 4) AS total_inventory_cost,
          CASE
            WHEN COALESCE(SUM(b.remaining_quantity), 0) > 0
              THEN (COALESCE(SUM(b.remaining_quantity * b.unit_cost), 0) / SUM(b.remaining_quantity))::numeric(18, 4)
            ELSE 0::numeric(18, 4)
          END AS average_cost_per_unit,
          COUNT(b.id) FILTER (WHERE b.remaining_quantity > 0)::int AS active_batches_count
        FROM products p
        LEFT JOIN inventory_batches b
          ON b.product_id = p.id AND b.remaining_quantity > 0
        GROUP BY p.id, p.product_id, p.name, p.sku, p.unit, p.is_active
      )
    `;

    const countResult = await pool.query<{ total: number }>(
      `${cte} SELECT COUNT(*)::int AS total FROM product_stock ${whereClause}`,
      values
    );
    const total = countResult.rows[0]?.total ?? 0;

    const offset = (query.page - 1) * query.limit;
    const listValues = [...values, query.limit, offset];
    const limitParam = String(values.length + 1);
    const offsetParam = String(values.length + 2);

    const rowsResult = await pool.query<RawOverviewRow>(
      `
      ${cte}
      SELECT
        id,
        product_id,
        product_name,
        sku,
        unit,
        is_active,
        current_quantity,
        total_inventory_cost::text,
        active_batches_count
      FROM product_stock
      ${whereClause}
      ORDER BY ${sortColumn} ${sortDir}, product_id ASC
      LIMIT $${limitParam} OFFSET $${offsetParam}
      `,
      listValues
    );

    return {
      items: rowsResult.rows.map(mapOverviewRow),
      total,
    };
  }

  async getGlobalSummary(): Promise<GlobalInventorySummary> {
    const result = await pool.query<{
      total_products: number;
      active_products: number;
      in_stock_products: number;
      total_current_quantity: string | number;
      total_inventory_cost: string;
      active_batches_count: number;
    }>(
      `
      WITH per_product AS (
        SELECT
          p.id,
          p.is_active,
          COALESCE(SUM(b.remaining_quantity), 0)::bigint AS qty,
          COALESCE(SUM(b.remaining_quantity * b.unit_cost), 0)::numeric(18, 4) AS cost,
          COUNT(b.id) FILTER (WHERE b.remaining_quantity > 0)::int AS batches
        FROM products p
        LEFT JOIN inventory_batches b
          ON b.product_id = p.id AND b.remaining_quantity > 0
        GROUP BY p.id, p.is_active
      )
      SELECT
        COUNT(*)::int AS total_products,
        COUNT(*) FILTER (WHERE is_active)::int AS active_products,
        COUNT(*) FILTER (WHERE qty > 0)::int AS in_stock_products,
        COALESCE(SUM(qty), 0)::bigint AS total_current_quantity,
        COALESCE(SUM(cost), 0)::numeric(18, 4)::text AS total_inventory_cost,
        COALESCE(SUM(batches), 0)::int AS active_batches_count
      FROM per_product
      `
    );

    const row = result.rows[0];
    const totalQty = Number(row?.total_current_quantity ?? 0);
    const totalCostDec = new FifoDecimal(row?.total_inventory_cost ?? '0');
    const avgCostDec = totalQty > 0 ? totalCostDec.div(totalQty) : new FifoDecimal(0);

    return {
      total_products: row?.total_products ?? 0,
      active_products: row?.active_products ?? 0,
      in_stock_products: row?.in_stock_products ?? 0,
      total_current_quantity: totalQty,
      total_inventory_cost: totalCostDec.toFixed(4),
      average_cost_per_unit: avgCostDec.toFixed(4),
      active_batches_count: row?.active_batches_count ?? 0,
    };
  }

  async getProductInventory(productIdentifier: string): Promise<ProductInventoryDetail | null> {
    const whereCondition = isUuid(productIdentifier) ? 'p.id = $1' : 'p.product_id = $1';
    const result = await pool.query<RawOverviewRow>(
      `
      SELECT
        p.id,
        p.product_id,
        p.name AS product_name,
        p.sku,
        p.description,
        p.unit,
        p.is_active,
        COALESCE(SUM(b.remaining_quantity), 0)::bigint AS current_quantity,
        COALESCE(SUM(b.remaining_quantity * b.unit_cost), 0)::numeric(18, 4)::text AS total_inventory_cost,
        COUNT(b.id) FILTER (WHERE b.remaining_quantity > 0)::int AS active_batches_count
      FROM products p
      LEFT JOIN inventory_batches b
        ON b.product_id = p.id AND b.remaining_quantity > 0
      WHERE ${whereCondition}
      GROUP BY p.id, p.product_id, p.name, p.sku, p.description, p.unit, p.is_active
      LIMIT 1
      `,
      [productIdentifier]
    );

    const row = result.rows[0];
    if (!row) return null;

    return {
      ...mapOverviewRow(row),
      description: row.description ?? null,
    };
  }

  async listProductBatches(
    productUuid: string,
    query: ListBatchesQuery
  ): Promise<{ items: InventoryBatchEntity[]; total: number }> {
    const conditions: string[] = ['product_id = $1'];
    const values: unknown[] = [productUuid];

    if (!query.include_exhausted) {
      conditions.push('remaining_quantity > 0');
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;
    const sortColumn = BATCH_SORT_COLUMNS[query.sort_by];
    const sortDir = query.sort_order === 'desc' ? 'DESC' : 'ASC';

    const countResult = await pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM inventory_batches ${whereClause}`,
      values
    );
    const total = countResult.rows[0]?.total ?? 0;

    const offset = (query.page - 1) * query.limit;
    const rowsResult = await pool.query<RawBatchRow>(
      `
      SELECT
        id,
        product_id,
        purchase_transaction_id,
        purchased_quantity,
        remaining_quantity,
        unit_cost::text,
        purchased_at,
        created_at
      FROM inventory_batches
      ${whereClause}
      ORDER BY ${sortColumn} ${sortDir}, created_at ASC, id ASC
      LIMIT $2 OFFSET $3
      `,
      [...values, query.limit, offset]
    );

    return {
      items: rowsResult.rows.map((row) => ({
        id: row.id,
        product_id: row.product_id,
        purchase_transaction_id: row.purchase_transaction_id,
        purchased_quantity: Number(row.purchased_quantity),
        remaining_quantity: Number(row.remaining_quantity),
        unit_cost: row.unit_cost,
        purchased_at: row.purchased_at,
        created_at: row.created_at,
      })),
      total,
    };
  }
}

export const pgInventoryQueryRepository = new PgInventoryQueryRepository();
