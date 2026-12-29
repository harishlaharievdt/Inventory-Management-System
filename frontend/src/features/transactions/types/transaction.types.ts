import type { PaginationMeta } from '../../products/types/product.types';

export interface LedgerBatchAllocationItem {
  id: string;
  sale_transaction_id: string;
  inventory_batch_id: string;
  quantity_consumed: number;
  unit_cost: string;
  total_cost: string;
  purchased_at: string | null;
  created_at: string;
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
  occurred_at: string;
  processed_at: string;
  fifo_total_cost: string;
  allocations: LedgerBatchAllocationItem[];
}

export interface PaginatedTransactions {
  items: TransactionLedgerItem[];
  pagination: PaginationMeta;
}

export interface TransactionsQueryParams {
  search?: string | undefined;
  product_id?: string | undefined;
  transaction_type?: 'purchase' | 'sale' | undefined;
  start_date?: string | undefined;
  end_date?: string | undefined;
  sort_by: 'occurred_at' | 'processed_at' | 'quantity' | 'total_cost';
  sort_order: 'asc' | 'desc';
  page: number;
  limit: number;
}
