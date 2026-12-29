import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Card, CardContent, CardHeader } from '../../../shared/components/ui/Card';
import { EmptyState } from '../../../shared/components/ui/EmptyState';
import { formatCurrency, formatShortDate } from '../../../shared/utils/formatters';
import type { DateValuationPoint, StockOverviewItem } from '../types/dashboard.types';

export function InventoryValuationChart({
  byDate,
  byProduct,
}: {
  byDate: DateValuationPoint[];
  byProduct: StockOverviewItem[];
}) {
  const dateSeries = byDate.map((point) => ({
    label: formatShortDate(point.date),
    value: Number(point.remaining_value),
    quantity: point.remaining_quantity,
  }));

  const productSeries = byProduct.map((item) => ({
    name: item.product_id,
    value: Number(item.total_inventory_cost),
    quantity: item.current_quantity,
  }));

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
      <Card>
        <CardHeader
          title="Inventory Valuation by Purchase Date"
          description="Remaining FIFO batch value grouped by batch purchase date"
        />
        <CardContent>
          {dateSeries.length === 0 ? (
            <EmptyState
              title="No active batch valuation yet"
              description="Record a purchase or ingest Kafka events to view batch valuation trends."
            />
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={dateSeries} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="valuationFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#4f46e5" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#64748b' }} />
                  <YAxis
                    tick={{ fontSize: 12, fill: '#64748b' }}
                    tickFormatter={(val: number) => `₹${String(val)}`}
                  />
                  <Tooltip
                    formatter={(value) => [formatCurrency(Number(value ?? 0)), 'Remaining Value']}
                    contentStyle={{
                      borderRadius: '12px',
                      borderColor: '#e2e8f0',
                      fontSize: '12px',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="value"
                    stroke="#4f46e5"
                    strokeWidth={2.5}
                    fill="url(#valuationFill)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader
          title="Stock Valuation by Product"
          description="Remaining inventory cost across top products"
        />
        <CardContent>
          {productSeries.length === 0 ? (
            <EmptyState
              title="No product stock data available"
              description="Products with remaining stock batches will appear in this chart."
            />
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={productSeries} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#64748b' }} />
                  <YAxis
                    tick={{ fontSize: 12, fill: '#64748b' }}
                    tickFormatter={(val: number) => `₹${String(val)}`}
                  />
                  <Tooltip
                    formatter={(value) => [formatCurrency(Number(value ?? 0)), 'Inventory Value']}
                    contentStyle={{
                      borderRadius: '12px',
                      borderColor: '#e2e8f0',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="value" fill="#6366f1" radius={[8, 8, 0, 0]} maxBarSize={48} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
