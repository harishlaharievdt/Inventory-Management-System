import { pool } from '../../database/pool.js';
import { FifoDecimal } from '../inventory/fifo.service.js';
import {
  pgInventoryQueryRepository,
  type InventoryOverviewItem,
} from '../inventory/inventory.query.repository.js';
import { isUuid } from '../inventory/inventory.repository.js';
import {
  pgTransactionsRepository,
  type TransactionLedgerItem,
} from '../transactions/transactions.repository.js';
import type {
  InventoryValuationQuery,
  RecentTransactionsQuery,
  StockOverviewQuery,
} from './dashboard.schema.js';

export interface DashboardSummaryData {
  total_products: number;
  active_products: number;
  in_stock_products: number;
  out_of_stock_products: number;
  total_current_quantity: number;
  total_inventory_cost: string;
  average_cost_per_unit: string;
  active_batches_count: number;
  total_transactions_count: number;
  total_purchases_count: number;
  total_sales_count: number;
  total_purchase_cost: string;
  total_sale_fifo_cost: string;
}

export interface ProductValuationItem extends InventoryOverviewItem {
  share_percentage: string;
}

export interface DateValuationPoint {
  date: string;
  batch_count: number;
  remaining_quantity: number;
  remaining_value: string;
}

export interface InventoryValuationData {
  summary: {
    total_quantity: number;
    total_inventory_cost: string;
    average_cost_per_unit: string;
    active_batches_count: number;
  };
  by_product: ProductValuationItem[];
  by_purchase_date: DateValuationPoint[];
}

export interface IDashboardRepository {
  getSummary(): Promise<DashboardSummaryData>;
  getStockOverview(query: StockOverviewQuery): Promise<InventoryOverviewItem[]>;
  getRecentTransactions(query: RecentTransactionsQuery): Promise<TransactionLedgerItem[]>;
  getInventoryValuation(query: InventoryValuationQuery): Promise<InventoryValuationData>;
}

export class PgDashboardRepository implements IDashboardRepository {
  async getSummary(): Promise<DashboardSummaryData> {
    const [inventorySummary, txSummaryResult] = await Promise.all([
      pgInventoryQueryRepository.getGlobalSummary(),
      pool.query<{
        total_transactions_count: number;
        total_purchases_count: number;
        total_sales_count: number;
        total_purchase_cost: string;
        total_sale_fifo_cost: string;
      }>(
        `
        SELECT
          COUNT(*)::int AS total_transactions_count,
          COUNT(*) FILTER (WHERE transaction_type = 'purchase')::int AS total_purchases_count,
          COUNT(*) FILTER (WHERE transaction_type = 'sale')::int AS total_sales_count,
          COALESCE(SUM(total_cost) FILTER (WHERE transaction_type = 'purchase'), 0)::numeric(18, 4)::text AS total_purchase_cost,
          COALESCE(SUM(total_cost) FILTER (WHERE transaction_type = 'sale'), 0)::numeric(18, 4)::text AS total_sale_fifo_cost
        FROM transactions
        `
      ),
    ]);

    const txRow = txSummaryResult.rows[0];
    const outOfStockProducts = Math.max(
      0,
      inventorySummary.total_products - inventorySummary.in_stock_products
    );

    return {
      ...inventorySummary,
      out_of_stock_products: outOfStockProducts,
      total_transactions_count: txRow?.total_transactions_count ?? 0,
      total_purchases_count: txRow?.total_purchases_count ?? 0,
      total_sales_count: txRow?.total_sales_count ?? 0,
      total_purchase_cost: new FifoDecimal(txRow?.total_purchase_cost ?? '0').toFixed(4),
      total_sale_fifo_cost: new FifoDecimal(txRow?.total_sale_fifo_cost ?? '0').toFixed(4),
    };
  }

  async getStockOverview(query: StockOverviewQuery): Promise<InventoryOverviewItem[]> {
    const result = await pgInventoryQueryRepository.listInventoryOverview({
      search: query.search,
      in_stock_only: query.in_stock_only,
      sort_by: query.sort_by,
      sort_order: query.sort_order,
      page: 1,
      limit: query.limit,
    });
    return result.items;
  }

  async getRecentTransactions(query: RecentTransactionsQuery): Promise<TransactionLedgerItem[]> {
    const result = await pgTransactionsRepository.listTransactions({
      product_id: query.product_id,
      transaction_type: query.transaction_type,
      sort_by: 'occurred_at',
      sort_order: 'desc',
      page: 1,
      limit: query.limit,
    });
    return result.items;
  }

  async getInventoryValuation(query: InventoryValuationQuery): Promise<InventoryValuationData> {
    const conditions: string[] = ['b.remaining_quantity > 0'];
    const values: unknown[] = [];

    if (query.product_id) {
      values.push(query.product_id);
      const idx = String(values.length);
      conditions.push(isUuid(query.product_id) ? `p.id = $${idx}` : `p.product_id = $${idx}`);
    }

    if (query.start_date) {
      values.push(query.start_date);
      conditions.push(`b.purchased_at >= $${String(values.length)}::timestamptz`);
    }

    if (query.end_date) {
      values.push(query.end_date);
      conditions.push(`b.purchased_at <= $${String(values.length)}::timestamptz`);
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;

    const [byProductResult, byDateResult] = await Promise.all([
      pool.query<{
        id: string;
        product_id: string;
        product_name: string;
        sku: string;
        unit: string;
        is_active: boolean;
        current_quantity: string | number;
        total_inventory_cost: string;
        active_batches_count: number;
      }>(
        `
        SELECT
          p.id,
          p.product_id,
          p.name AS product_name,
          p.sku,
          p.unit,
          p.is_active,
          COALESCE(SUM(b.remaining_quantity), 0)::bigint AS current_quantity,
          COALESCE(SUM(b.remaining_quantity * b.unit_cost), 0)::numeric(18, 4)::text AS total_inventory_cost,
          COUNT(b.id)::int AS active_batches_count
        FROM inventory_batches b
        INNER JOIN products p ON p.id = b.product_id
        ${whereClause}
        GROUP BY p.id, p.product_id, p.name, p.sku, p.unit, p.is_active
        ORDER BY total_inventory_cost DESC, p.product_id ASC
        `,
        values
      ),
      pool.query<{
        date: string;
        batch_count: number;
        remaining_quantity: string | number;
        remaining_value: string;
      }>(
        `
        SELECT
          to_char(timezone('UTC', b.purchased_at), 'YYYY-MM-DD') AS date,
          COUNT(b.id)::int AS batch_count,
          COALESCE(SUM(b.remaining_quantity), 0)::bigint AS remaining_quantity,
          COALESCE(SUM(b.remaining_quantity * b.unit_cost), 0)::numeric(18, 4)::text AS remaining_value
        FROM inventory_batches b
        INNER JOIN products p ON p.id = b.product_id
        ${whereClause}
        GROUP BY to_char(timezone('UTC', b.purchased_at), 'YYYY-MM-DD')
        ORDER BY date ASC
        `,
        values
      ),
    ]);

    let totalQuantity = 0;
    let totalCostDec = new FifoDecimal(0);
    let activeBatchesCount = 0;

    for (const row of byProductResult.rows) {
      totalQuantity += Number(row.current_quantity);
      totalCostDec = totalCostDec.add(new FifoDecimal(row.total_inventory_cost));
      activeBatchesCount += row.active_batches_count;
    }

    const avgCostDec = totalQuantity > 0 ? totalCostDec.div(totalQuantity) : new FifoDecimal(0);

    const byProduct: ProductValuationItem[] = byProductResult.rows.map((row) => {
      const qty = Number(row.current_quantity);
      const costDec = new FifoDecimal(row.total_inventory_cost);
      const avgDec = qty > 0 ? costDec.div(qty) : new FifoDecimal(0);
      const shareDec = totalCostDec.gt(0) ? costDec.div(totalCostDec).mul(100) : new FifoDecimal(0);

      return {
        id: row.id,
        product_id: row.product_id,
        product_name: row.product_name,
        sku: row.sku,
        unit: row.unit,
        is_active: row.is_active,
        current_quantity: qty,
        total_inventory_cost: costDec.toFixed(4),
        average_cost_per_unit: avgDec.toFixed(4),
        active_batches_count: row.active_batches_count,
        share_percentage: shareDec.toFixed(2),
      };
    });

    const byPurchaseDate: DateValuationPoint[] = byDateResult.rows.map((row) => ({
      date: row.date,
      batch_count: row.batch_count,
      remaining_quantity: Number(row.remaining_quantity),
      remaining_value: new FifoDecimal(row.remaining_value).toFixed(4),
    }));

    return {
      summary: {
        total_quantity: totalQuantity,
        total_inventory_cost: totalCostDec.toFixed(4),
        average_cost_per_unit: avgCostDec.toFixed(4),
        active_batches_count: activeBatchesCount,
      },
      by_product: byProduct,
      by_purchase_date: byPurchaseDate,
    };
  }
}

export const pgDashboardRepository = new PgDashboardRepository();
