import { useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Layers, Search } from 'lucide-react';
import { Badge } from '../../../shared/components/ui/Badge';
import { Button } from '../../../shared/components/ui/Button';
import { Card } from '../../../shared/components/ui/Card';
import { EmptyState } from '../../../shared/components/ui/EmptyState';
import { Input } from '../../../shared/components/ui/Input';
import { Loader } from '../../../shared/components/ui/Loader';
import { PaginationBar, Table, type TableColumn } from '../../../shared/components/ui/Table';
import { formatCurrency, formatNumber } from '../../../shared/utils/formatters';
import { BatchesModal } from '../components/BatchesModal';
import { RecordInventoryActionModal } from '../components/RecordInventoryActionModal';
import { useInventoryOverviewQuery } from '../hooks/useInventory';
import type { InventoryOverviewItem, InventoryQueryParams } from '../types/inventory.types';

const LOW_STOCK_THRESHOLD = 10;

export function InventoryPage() {
  const [search, setSearch] = useState('');
  const [inStockOnly, setInStockOnly] = useState(false);
  const [sortBy, setSortBy] = useState<InventoryQueryParams['sort_by']>('product_id');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);

  const [selectedForBatches, setSelectedForBatches] = useState<InventoryOverviewItem | null>(null);
  const [actionMode, setActionMode] = useState<'purchase' | 'sale' | null>(null);

  const { data, isLoading, isError } = useInventoryOverviewQuery({
    search: search.trim() || undefined,
    in_stock_only: inStockOnly ? true : undefined,
    sort_by: sortBy,
    sort_order: sortOrder,
    page,
    limit: 10,
  });

  const columns: TableColumn<InventoryOverviewItem>[] = [
    {
      key: 'product_id',
      header: 'Product ID',
      render: (row) => (
        <span className="font-mono text-xs font-semibold text-indigo-700 bg-indigo-50 px-2 py-1 rounded-md">
          {row.product_id}
        </span>
      ),
    },
    {
      key: 'product_name',
      header: 'Product Name',
      render: (row) => (
        <div>
          <p className="font-semibold text-slate-900">{row.product_name}</p>
          <p className="text-xs text-slate-500">
            SKU: {row.sku} • Unit: {row.unit}
          </p>
        </div>
      ),
    },
    {
      key: 'current_quantity',
      header: 'Available Stock',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-slate-900 tabular-nums">
          {formatNumber(row.current_quantity)} {row.unit}
        </span>
      ),
    },
    {
      key: 'stock_status',
      header: 'Stock Status',
      render: (row) => {
        if (row.current_quantity === 0) {
          return <Badge variant="danger">Out of Stock</Badge>;
        }
        if (row.current_quantity <= LOW_STOCK_THRESHOLD) {
          return <Badge variant="danger">Low Stock</Badge>;
        }
        return <Badge variant="success">Healthy</Badge>;
      },
    },
    {
      key: 'total_inventory_cost',
      header: 'Inventory Value',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-slate-900 tabular-nums">
          {formatCurrency(row.total_inventory_cost)}
        </span>
      ),
    },
    {
      key: 'average_cost_per_unit',
      header: 'Average Cost',
      align: 'right',
      render: (row) => (
        <span className="text-slate-700 tabular-nums">
          {formatCurrency(row.average_cost_per_unit)}
        </span>
      ),
    },
    {
      key: 'batches',
      header: 'FIFO Batches',
      align: 'right',
      render: (row) => (
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            setSelectedForBatches(row);
          }}
          leftIcon={<Layers className="w-3.5 h-3.5" />}
        >
          {row.active_batches_count} Batches
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Inventory & FIFO Batches
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Live stock quantities, remaining batch valuation, and low-stock monitoring
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="secondary"
            onClick={() => {
              setActionMode('purchase');
            }}
            leftIcon={<ArrowDownLeft className="w-4 h-4 text-emerald-600" />}
          >
            Record Purchase
          </Button>
          <Button
            onClick={() => {
              setActionMode('sale');
            }}
            leftIcon={<ArrowUpRight className="w-4 h-4" />}
          >
            Record Sale
          </Button>
        </div>
      </div>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4 sm:px-6">
          <div className="w-full sm:max-w-xs">
            <Input
              placeholder="Search by product ID, name, or SKU..."
              leftIcon={<Search className="w-4 h-4" />}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={inStockOnly}
                onChange={(e) => {
                  setInStockOnly(e.target.checked);
                  setPage(1);
                }}
                className="h-4 w-4 rounded border-slate-300 text-indigo-600"
              />
              In stock only
            </label>

            <select
              aria-label="Sort inventory"
              value={`${sortBy}:${sortOrder}`}
              onChange={(e) => {
                const [field, order] = e.target.value.split(':') as [
                  InventoryQueryParams['sort_by'],
                  'asc' | 'desc',
                ];
                setSortBy(field);
                setSortOrder(order);
                setPage(1);
              }}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
            >
              <option value="product_id:asc">Product ID (A-Z)</option>
              <option value="total_inventory_cost:desc">Highest Inventory Value</option>
              <option value="current_quantity:desc">Highest Stock</option>
              <option value="current_quantity:asc">Lowest Stock</option>
            </select>
          </div>
        </div>

        {isError ? (
          <div className="p-6 text-sm text-rose-600 font-medium">
            Failed to load inventory valuation from the backend API.
          </div>
        ) : isLoading ? (
          <Loader label="Loading inventory valuation..." />
        ) : (
          <>
            <Table
              columns={columns}
              data={data?.items ?? []}
              getRowKey={(row) => row.id}
              emptyState={
                <EmptyState
                  title="No inventory records found"
                  description="Create products and record purchases to inspect FIFO stock batches."
                />
              }
            />
            {data && (
              <PaginationBar
                page={data.pagination.page}
                totalPages={data.pagination.totalPages}
                totalItems={data.pagination.total}
                onPageChange={setPage}
              />
            )}
          </>
        )}
      </Card>

      <BatchesModal
        item={selectedForBatches}
        onClose={() => {
          setSelectedForBatches(null);
        }}
      />

      <RecordInventoryActionModal
        mode={actionMode}
        products={data?.items ?? []}
        onClose={() => {
          setActionMode(null);
        }}
      />
    </div>
  );
}
