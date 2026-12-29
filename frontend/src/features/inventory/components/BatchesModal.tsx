import { useState } from 'react';
import { Layers } from 'lucide-react';
import { Badge } from '../../../shared/components/ui/Badge';
import { Button } from '../../../shared/components/ui/Button';
import { EmptyState } from '../../../shared/components/ui/EmptyState';
import { Loader } from '../../../shared/components/ui/Loader';
import { Modal } from '../../../shared/components/ui/Modal';
import { PaginationBar, Table, type TableColumn } from '../../../shared/components/ui/Table';
import { formatCurrency, formatDateTime, formatNumber } from '../../../shared/utils/formatters';
import { useProductBatchesQuery } from '../hooks/useInventory';
import type { InventoryBatch, InventoryOverviewItem } from '../types/inventory.types';

export function BatchesModal({
  item,
  onClose,
}: {
  item: InventoryOverviewItem | null;
  onClose: () => void;
}) {
  const [includeExhausted, setIncludeExhausted] = useState(false);
  const [page, setPage] = useState(1);

  const { data, isLoading, isError } = useProductBatchesQuery(
    item?.id ?? null,
    includeExhausted,
    page
  );

  const columns: TableColumn<InventoryBatch>[] = [
    {
      key: 'purchased_at',
      header: 'Purchased At (FIFO Order)',
      render: (batch) => (
        <span className="text-xs font-medium text-slate-700">
          {formatDateTime(batch.purchased_at)}
        </span>
      ),
    },
    {
      key: 'purchased_quantity',
      header: 'Initial Qty',
      align: 'right',
      render: (batch) => (
        <span className="tabular-nums text-slate-600">
          {formatNumber(batch.purchased_quantity)}
        </span>
      ),
    },
    {
      key: 'remaining_quantity',
      header: 'Remaining Qty',
      align: 'right',
      render: (batch) => (
        <Badge variant={batch.remaining_quantity > 0 ? 'success' : 'neutral'}>
          {formatNumber(batch.remaining_quantity)}
        </Badge>
      ),
    },
    {
      key: 'unit_cost',
      header: 'Unit Cost',
      align: 'right',
      render: (batch) => (
        <span className="font-semibold text-slate-900 tabular-nums">
          {formatCurrency(batch.unit_cost)}
        </span>
      ),
    },
  ];

  return (
    <Modal
      isOpen={Boolean(item)}
      onClose={onClose}
      title={`FIFO Inventory Batches — ${item?.product_id ?? ''}`}
      subtitle={item ? `${item.product_name} (${item.unit})` : undefined}
      maxWidthClass="max-w-3xl"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Layers className="w-4 h-4 text-indigo-500" />
            <span>Oldest batches are consumed first on every sale</span>
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={includeExhausted}
              onChange={(e) => {
                setIncludeExhausted(e.target.checked);
                setPage(1);
              }}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600"
            />
            Show exhausted batches
          </label>
        </div>

        {isError ? (
          <p className="text-sm text-rose-600">Failed to load batches.</p>
        ) : isLoading ? (
          <Loader label="Loading FIFO batches..." />
        ) : (
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <Table
              columns={columns}
              data={data?.items ?? []}
              getRowKey={(b) => b.id}
              emptyState={
                <EmptyState
                  title="No batches found"
                  description="No matching inventory batches exist for this product."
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
          </div>
        )}
      </div>
    </Modal>
  );
}
