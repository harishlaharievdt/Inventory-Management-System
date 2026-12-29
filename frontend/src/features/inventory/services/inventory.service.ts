import { axiosClient } from '../../../shared/api/axiosClient';
import type { ApiSuccessResponse } from '../../../shared/types/api.types';
import type {
  InventoryQueryParams,
  PaginatedBatches,
  PaginatedInventory,
  RecordPurchasePayload,
  RecordSalePayload,
} from '../types/inventory.types';

export async function fetchInventoryOverview(
  params: InventoryQueryParams
): Promise<PaginatedInventory> {
  const response = await axiosClient.get<ApiSuccessResponse<PaginatedInventory>>('/inventory', {
    params: {
      page: params.page,
      limit: params.limit,
      sort_by: params.sort_by,
      sort_order: params.sort_order,
      ...(params.search ? { search: params.search } : {}),
      ...(params.in_stock_only !== undefined
        ? { in_stock_only: String(params.in_stock_only) }
        : {}),
    },
  });
  return response.data.data;
}

export async function fetchProductBatches(
  productId: string,
  includeExhausted: boolean,
  page = 1
): Promise<PaginatedBatches> {
  const response = await axiosClient.get<ApiSuccessResponse<PaginatedBatches>>(
    `/inventory/${productId}/batches`,
    {
      params: {
        include_exhausted: String(includeExhausted),
        page,
        limit: 10,
      },
    }
  );
  return response.data.data;
}

export async function recordPurchase(payload: RecordPurchasePayload): Promise<unknown> {
  const response = await axiosClient.post<ApiSuccessResponse<unknown>>(
    '/inventory/purchases',
    payload
  );
  return response.data.data;
}

export async function recordSale(payload: RecordSalePayload): Promise<unknown> {
  const response = await axiosClient.post<ApiSuccessResponse<unknown>>('/inventory/sales', payload);
  return response.data.data;
}
