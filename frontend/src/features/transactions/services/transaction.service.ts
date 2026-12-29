import { axiosClient } from '../../../shared/api/axiosClient';
import type { ApiSuccessResponse } from '../../../shared/types/api.types';
import type {
  LedgerBatchAllocationItem,
  PaginatedTransactions,
  TransactionLedgerItem,
  TransactionsQueryParams,
} from '../types/transaction.types';

export async function fetchTransactions(
  params: TransactionsQueryParams
): Promise<PaginatedTransactions> {
  const response = await axiosClient.get<ApiSuccessResponse<PaginatedTransactions>>(
    '/transactions',
    {
      params: {
        page: params.page,
        limit: params.limit,
        sort_by: params.sort_by,
        sort_order: params.sort_order,
        ...(params.search ? { search: params.search } : {}),
        ...(params.product_id ? { product_id: params.product_id } : {}),
        ...(params.transaction_type ? { transaction_type: params.transaction_type } : {}),
        ...(params.start_date ? { start_date: params.start_date } : {}),
        ...(params.end_date ? { end_date: params.end_date } : {}),
      },
    }
  );
  return response.data.data;
}

export async function fetchTransactionById(id: string): Promise<TransactionLedgerItem> {
  const response = await axiosClient.get<
    ApiSuccessResponse<{ transaction: TransactionLedgerItem }>
  >(`/transactions/${id}`);
  return response.data.data.transaction;
}

export async function fetchTransactionAllocations(id: string): Promise<{
  transaction_id: string;
  transaction_type: 'purchase' | 'sale';
  fifo_total_cost: string;
  allocations: LedgerBatchAllocationItem[];
}> {
  const response = await axiosClient.get<
    ApiSuccessResponse<{
      transaction_id: string;
      transaction_type: 'purchase' | 'sale';
      fifo_total_cost: string;
      allocations: LedgerBatchAllocationItem[];
    }>
  >(`/transactions/${id}/allocations`);
  return response.data.data;
}
