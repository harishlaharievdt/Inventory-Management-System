import type { InventoryOverviewItem } from '../inventory/inventory.query.repository.js';
import type { TransactionLedgerItem } from '../transactions/transactions.repository.js';
import {
  pgDashboardRepository,
  type DashboardSummaryData,
  type IDashboardRepository,
  type InventoryValuationData,
} from './dashboard.repository.js';
import type {
  InventoryValuationQuery,
  RecentTransactionsQuery,
  StockOverviewQuery,
} from './dashboard.schema.js';

export class DashboardService {
  constructor(private readonly repo: IDashboardRepository = pgDashboardRepository) {}

  async getSummary(): Promise<DashboardSummaryData> {
    return this.repo.getSummary();
  }

  async getStockOverview(query: StockOverviewQuery): Promise<InventoryOverviewItem[]> {
    return this.repo.getStockOverview(query);
  }

  async getRecentTransactions(query: RecentTransactionsQuery): Promise<TransactionLedgerItem[]> {
    return this.repo.getRecentTransactions(query);
  }

  async getInventoryValuation(query: InventoryValuationQuery): Promise<InventoryValuationData> {
    return this.repo.getInventoryValuation(query);
  }
}

export const dashboardService = new DashboardService();
