import { useQuery } from '@tanstack/react-query';
import {
  fetchDashboardSummary,
  fetchInventoryValuation,
  fetchRecentTransactions,
  fetchStockOverview,
  fetchSystemHealth,
} from '../services/dashboard.service';

export const DASHBOARD_KEYS = {
  summary: ['dashboard', 'summary'] as const,
  stockOverview: ['dashboard', 'stock-overview'] as const,
  recentTransactions: ['dashboard', 'recent-transactions'] as const,
  valuation: ['dashboard', 'inventory-valuation'] as const,
  health: ['system-health'] as const,
};

export function useDashboardSummary() {
  return useQuery({
    queryKey: DASHBOARD_KEYS.summary,
    queryFn: fetchDashboardSummary,
  });
}

export function useStockOverview(limit = 8) {
  return useQuery({
    queryKey: [...DASHBOARD_KEYS.stockOverview, limit],
    queryFn: () => fetchStockOverview(limit),
  });
}

export function useRecentTransactions(limit = 6) {
  return useQuery({
    queryKey: [...DASHBOARD_KEYS.recentTransactions, limit],
    queryFn: () => fetchRecentTransactions(limit),
  });
}

export function useInventoryValuation() {
  return useQuery({
    queryKey: DASHBOARD_KEYS.valuation,
    queryFn: fetchInventoryValuation,
  });
}

export function useSystemHealth() {
  return useQuery({
    queryKey: DASHBOARD_KEYS.health,
    queryFn: fetchSystemHealth,
    refetchInterval: 15_000,
    retry: false,
  });
}
