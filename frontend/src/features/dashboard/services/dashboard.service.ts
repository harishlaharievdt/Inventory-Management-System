import { axiosClient } from '../../../shared/api/axiosClient';
import type { ApiSuccessResponse } from '../../../shared/types/api.types';
import type {
  DashboardSummary,
  InventoryValuationData,
  RecentTransactionItem,
  StockOverviewItem,
  SystemHealthData,
} from '../types/dashboard.types';

export async function fetchDashboardSummary(): Promise<DashboardSummary> {
  const response =
    await axiosClient.get<ApiSuccessResponse<{ summary: DashboardSummary }>>('/dashboard/summary');
  return response.data.data.summary;
}

export async function fetchStockOverview(limit = 8): Promise<StockOverviewItem[]> {
  const response = await axiosClient.get<ApiSuccessResponse<{ items: StockOverviewItem[] }>>(
    '/dashboard/stock-overview',
    { params: { limit, sort_by: 'total_inventory_cost', sort_order: 'desc' } }
  );
  return response.data.data.items;
}

export async function fetchRecentTransactions(limit = 6): Promise<RecentTransactionItem[]> {
  const response = await axiosClient.get<ApiSuccessResponse<{ items: RecentTransactionItem[] }>>(
    '/dashboard/recent-transactions',
    { params: { limit } }
  );
  return response.data.data.items;
}

export async function fetchInventoryValuation(): Promise<InventoryValuationData> {
  const response = await axiosClient.get<ApiSuccessResponse<InventoryValuationData>>(
    '/dashboard/inventory-valuation'
  );
  return response.data.data;
}

export async function fetchSystemHealth(): Promise<SystemHealthData> {
  const response = await axiosClient.get<ApiSuccessResponse<SystemHealthData>>('/health');
  return response.data.data;
}
