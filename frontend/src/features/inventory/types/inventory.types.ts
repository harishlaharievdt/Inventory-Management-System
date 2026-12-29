import type { PaginationMeta } from '../../products/types/product.types';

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

export interface InventoryBatch {
  id: string;
  product_id: string;
  purchase_transaction_id: string;
  purchased_quantity: number;
  remaining_quantity: number;
  unit_cost: string;
  purchased_at: string;
  created_at: string;
}

export interface PaginatedInventory {
  items: InventoryOverviewItem[];
  pagination: PaginationMeta;
}

export interface PaginatedBatches {
  product: InventoryOverviewItem;
  items: InventoryBatch[];
  pagination: PaginationMeta;
}

export interface InventoryQueryParams {
  search?: string | undefined;
  in_stock_only?: boolean | undefined;
  sort_by:
    | 'product_id'
    | 'product_name'
    | 'current_quantity'
    | 'total_inventory_cost'
    | 'average_cost_per_unit';
  sort_order: 'asc' | 'desc';
  page: number;
  limit: number;
}

export interface RecordPurchasePayload {
  product_id: string;
  quantity: number;
  unit_price: string;
}

export interface RecordSalePayload {
  product_id: string;
  quantity: number;
}
