import { Badge } from '../../../shared/components/ui/Badge';
import { Button } from '../../../shared/components/ui/Button';
import { EmptyState } from '../../../shared/components/ui/EmptyState';
import { Loader } from '../../../shared/components/ui/Loader';
import { Modal } from '../../../shared/components/ui/Modal';
import { Table, type TableColumn } from '../../../shared/components/ui/Table';
import { formatCurrency, formatDateTime, formatNumber } from '../../../shared/utils/formatters';
import { useTransactionAllocationsQuery } from '../hooks/useTransactions';
import type { LedgerBatchAllocationItem, TransactionLedgerItem } from '../types/transaction.types';

export function TransactionDetailModal({
  transaction,
  onClose,
}: {
  transaction: TransactionLedgerItem | null;
  onClose: () => void;
}) {
  const { data, isLoading } = useTransactionAllocationsQuery(
    transaction?.transaction_type === 'sale' ? transaction.id : null
  );

  const allocations = data?.allocations ?? transaction?.allocations ?? [];

  const allocationColumns: TableColumn<LedgerBatchAllocationItem>[] = [
    {
      key: 'batch_id',
      header: 'Batch ID',
      render: (a) => (
        <span className="font-mono text-xs text-slate-600">
          {a.inventory_batch_id.slice(0, 8)}...
        </span>
      ),
    },
    {
      key: 'purchased_at',
      header: 'Batch Purchased',
      render: (a) => (
        <span className="text-xs text-slate-600">{formatDateTime(a.purchased_at)}</span>
      ),
    },
    {
      key: 'quantity_consumed',
      header: 'Qty Consumed',
      align: 'right',
      render: (a) => (
        <span className="font-semibold tabular-nums">{formatNumber(a.quantity_consumed)}</span>
      ),
    },
    {
      key: 'unit_cost',
      header: 'Batch Unit Cost',
      align: 'right',
      render: (a) => <span className="tabular-nums">{formatCurrency(a.unit_cost)}</span>,
    },
    {
      key: 'total_cost',
      header: 'Allocation Cost',
      align: 'right',
      render: (a) => (
        <span className="font-semibold text-slate-900 tabular-nums">
          {formatCurrency(a.total_cost)}
        </span>
      ),
    },
  ];

  return (
    <Modal
      isOpen={Boolean(transaction)}
      onClose={onClose}
      title="Transaction & FIFO Cost Breakdown"
      subtitle={transaction ? `Transaction ID: ${transaction.id}` : undefined}
      maxWidthClass="max-w-3xl"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      {transaction && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-4 text-xs">
            <div>
              <span className="text-slate-500 block">Product</span>
              <span className="font-semibold text-slate-900">
                {transaction.product.product_id} — {transaction.product.name}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Type & Quantity</span>
              <div className="flex items-center gap-2 mt-0.5">
                <Badge variant={transaction.transaction_type === 'purchase' ? 'success' : 'info'}>
                  {transaction.transaction_type}
                </Badge>
                <span className="font-semibold text-slate-900 tabular-nums">
                  {formatNumber(transaction.quantity)} {transaction.product.unit}
                </span>
              </div>
            </div>
            <div>
              <span className="text-slate-500 block">Occurred At (UTC/Local)</span>
              <span className="font-medium text-slate-800">
                {formatDateTime(transaction.occurred_at)}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">FIFO Total Cost</span>
              <span className="text-sm font-bold text-indigo-700 tabular-nums">
                {formatCurrency(transaction.fifo_total_cost)}
              </span>
            </div>
            <div className="sm:col-span-2">
              <span className="text-slate-500 block">Idempotency Event ID</span>
              <span className="font-mono text-slate-700 break-all">{transaction.event_id}</span>
            </div>
          </div>

          {transaction.transaction_type === 'sale' && (
            <div className="space-y-2.5">
              <h4 className="text-sm font-semibold text-slate-900">
                FIFO Batch Allocations ({allocations.length})
              </h4>
              {isLoading ? (
                <Loader label="Loading FIFO batch allocations..." />
              ) : (
                <div className="rounded-xl border border-slate-200 overflow-hidden">
                  <Table
                    columns={allocationColumns}
                    data={allocations}
                    getRowKey={(a) => a.id}
                    emptyState={
                      <EmptyState
                        title="No batch allocations recorded"
                        description="No FIFO allocations were found for this transaction."
                      />
                    }
                  />
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
