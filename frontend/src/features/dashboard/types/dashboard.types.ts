import type { TransactionLedgerItem } from '../../transactions/types/transaction.types';

export interface DashboardSummary {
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

export interface StockOverviewItem {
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

export interface ProductValuationItem extends StockOverviewItem {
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

export interface SystemHealthData {
  status: 'ok' | 'degraded';
  uptimeSeconds: number;
  timestamp: string;
  services: {
    postgres: {
      connected: boolean;
      latencyMs: number;
      databaseName?: string;
      utcNow?: string;
    };
    redpanda: 'up' | 'down';
  };
}

export type RecentTransactionItem = TransactionLedgerItem;
