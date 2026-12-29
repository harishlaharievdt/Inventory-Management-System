import { Boxes, DollarSign, Layers, Package, TrendingUp } from 'lucide-react';
import { Loader } from '../../../shared/components/ui/Loader';
import { formatCurrency, formatNumber } from '../../../shared/utils/formatters';
import { DemoSimulatorCard } from '../../realtime/components/DemoSimulatorCard';
import { LiveNotificationsStrip } from '../../realtime/components/LiveNotificationsStrip';
import { InventoryValuationChart } from '../components/InventoryValuationChart';
import { KpiCard } from '../components/KpiCard';
import { LiveEventStatusCard } from '../components/LiveEventStatusCard';
import { RecentTransactionsCard } from '../components/RecentTransactionsCard';
import {
  useDashboardSummary,
  useInventoryValuation,
  useRecentTransactions,
  useStockOverview,
  useSystemHealth,
} from '../hooks/useDashboard';

export function DashboardPage() {
  const summaryQuery = useDashboardSummary();
  const stockQuery = useStockOverview(8);
  const recentQuery = useRecentTransactions(6);
  const valuationQuery = useInventoryValuation();
  const healthQuery = useSystemHealth();

  const isLoading =
    summaryQuery.isLoading ||
    stockQuery.isLoading ||
    recentQuery.isLoading ||
    valuationQuery.isLoading;

  const hasError =
    summaryQuery.isError || stockQuery.isError || recentQuery.isError || valuationQuery.isError;

  const summary = summaryQuery.data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Executive Dashboard</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Live FIFO inventory valuation, stock levels, and recent ledger activity
          </p>
        </div>
      </div>

      {hasError && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-700 font-medium"
        >
          Unable to load live dashboard metrics from the backend API. Verify the backend server and
          PostgreSQL database are running.
        </div>
      )}

      <LiveNotificationsStrip />

      {isLoading ? (
        <Loader label="Loading dashboard metrics..." fullHeight />
      ) : (
        <>
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <KpiCard
              title="Total Products"
              value={formatNumber(summary?.total_products ?? 0)}
              subtitle={`${String(summary?.active_products ?? 0)} active • ${String(summary?.out_of_stock_products ?? 0)} out of stock`}
              icon={<Package className="w-5 h-5" />}
              accentClass="bg-indigo-50 text-indigo-600"
            />
            <KpiCard
              title="Total Stock Units"
              value={formatNumber(summary?.total_current_quantity ?? 0)}
              subtitle={`${String(summary?.active_batches_count ?? 0)} active FIFO batches`}
              icon={<Boxes className="w-5 h-5" />}
              accentClass="bg-emerald-50 text-emerald-600"
            />
            <KpiCard
              title="Total Inventory Value"
              value={formatCurrency(summary?.total_inventory_cost)}
              subtitle="Derived from remaining batches"
              icon={<DollarSign className="w-5 h-5" />}
              accentClass="bg-violet-50 text-violet-600"
            />
            <KpiCard
              title="Total Sales"
              value={formatNumber(summary?.total_sales_count ?? 0)}
              subtitle={`FIFO COGS: ${formatCurrency(summary?.total_sale_fifo_cost)}`}
              icon={<TrendingUp className="w-5 h-5" />}
              accentClass="bg-sky-50 text-sky-600"
            />
            <KpiCard
              title="Average Inventory Cost"
              value={formatCurrency(summary?.average_cost_per_unit)}
              subtitle="Weighted unit cost on hand"
              icon={<Layers className="w-5 h-5" />}
              accentClass="bg-amber-50 text-amber-600"
            />
          </section>

          <DemoSimulatorCard />

          <InventoryValuationChart
            byDate={valuationQuery.data?.by_purchase_date ?? []}
            byProduct={stockQuery.data ?? []}
          />

          <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <RecentTransactionsCard items={recentQuery.data ?? []} />
            <LiveEventStatusCard
              health={healthQuery.data}
              isLoading={healthQuery.isFetching}
              isError={healthQuery.isError}
              onRefresh={() => void healthQuery.refetch()}
            />
          </section>
        </>
      )}
    </div>
  );
}
