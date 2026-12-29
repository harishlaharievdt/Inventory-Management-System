import { useState } from 'react';
import { Eye, Search } from 'lucide-react';
import { Badge } from '../../../shared/components/ui/Badge';
import { Button } from '../../../shared/components/ui/Button';
import { Card } from '../../../shared/components/ui/Card';
import { EmptyState } from '../../../shared/components/ui/EmptyState';
import { Input } from '../../../shared/components/ui/Input';
import { Loader } from '../../../shared/components/ui/Loader';
import { PaginationBar, Table, type TableColumn } from '../../../shared/components/ui/Table';
import { formatCurrency, formatDateTime, formatNumber } from '../../../shared/utils/formatters';
import { useProductsQuery } from '../../products/hooks/useProducts';
import { TransactionDetailModal } from '../components/TransactionDetailModal';
import { useTransactionsQuery } from '../hooks/useTransactions';
import type { TransactionLedgerItem, TransactionsQueryParams } from '../types/transaction.types';

export function TransactionsPage() {
  const [search, setSearch] = useState('');
  const [productId, setProductId] = useState('');
  const [txType, setTxType] = useState<'all' | 'purchase' | 'sale'>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [selectedTx, setSelectedTx] = useState<TransactionLedgerItem | null>(null);

  const productsQuery = useProductsQuery({ page: 1, limit: 100 });

  const queryParams: TransactionsQueryParams = {
    search: search.trim() || undefined,
    product_id: productId || undefined,
    transaction_type: txType === 'all' ? undefined : txType,
    start_date: startDate || undefined,
    end_date: endDate || undefined,
    sort_by: 'occurred_at',
    sort_order: sortOrder,
    page,
    limit: 10,
  };

  const { data, isLoading, isError } = useTransactionsQuery(queryParams);

  const columns: TableColumn<TransactionLedgerItem>[] = [
    {
      key: 'id',
      header: 'Transaction ID',
      render: (row) => (
        <span className="font-mono text-xs text-slate-600">{row.id.slice(0, 8)}...</span>
      ),
    },
    {
      key: 'product',
      header: 'Product',
      render: (row) => (
        <div>
          <p className="font-semibold text-slate-900">{row.product.name}</p>
          <p className="text-xs text-slate-500">{row.product.product_id}</p>
        </div>
      ),
    },
    {
      key: 'transaction_type',
      header: 'Type',
      render: (row) => (
        <Badge variant={row.transaction_type === 'purchase' ? 'success' : 'info'}>
          {row.transaction_type}
        </Badge>
      ),
    },
    {
      key: 'quantity',
      header: 'Quantity',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-slate-900 tabular-nums">
          {formatNumber(row.quantity)} {row.product.unit}
        </span>
      ),
    },
    {
      key: 'fifo_total_cost',
      header: 'FIFO Total Cost',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-slate-900 tabular-nums">
          {formatCurrency(row.fifo_total_cost)}
        </span>
      ),
    },
    {
      key: 'allocations',
      header: 'Batch Allocations',
      render: (row) =>
        row.transaction_type === 'sale' ? (
          <Badge variant="neutral">{row.allocations.length} batches</Badge>
        ) : (
          <span className="text-xs text-slate-400">New batch</span>
        ),
    },
    {
      key: 'occurred_at',
      header: 'Timestamp',
      render: (row) => (
        <span className="text-xs text-slate-500 whitespace-nowrap">
          {formatDateTime(row.occurred_at)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Details',
      align: 'right',
      render: (row) => (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setSelectedTx(row);
          }}
          leftIcon={<Eye className="w-3.5 h-3.5" />}
        >
          Inspect
        </Button>
      ),
    },
  ];

  const dateRangeInvalid = Boolean(startDate && endDate && startDate > endDate);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Transactions Ledger</h1>
        <p className="mt-0.5 text-sm text-slate-500">
          Chronological purchase and sale audit log with exact FIFO batch allocations
        </p>
      </div>

      <Card>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 border-b border-slate-100 p-4 sm:px-6">
          <div className="lg:col-span-2">
            <Input
              placeholder="Search product, tx ID, event ID..."
              leftIcon={<Search className="w-4 h-4" />}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>

          <select
            aria-label="Filter by product"
            value={productId}
            onChange={(e) => {
              setProductId(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
          >
            <option value="">All Products</option>
            {(productsQuery.data?.items ?? []).map((p) => (
              <option key={p.id} value={p.product_id}>
                {p.product_id} — {p.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by transaction type"
            value={txType}
            onChange={(e) => {
              setTxType(e.target.value as 'all' | 'purchase' | 'sale');
              setPage(1);
            }}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
          >
            <option value="all">All Types</option>
            <option value="purchase">Purchase</option>
            <option value="sale">Sale (FIFO)</option>
          </select>

          <input
            type="date"
            aria-label="Start date"
            value={startDate}
            onChange={(e) => {
              setStartDate(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-700 focus:border-indigo-500 focus:outline-none"
          />

          <div className="flex gap-2">
            <input
              type="date"
              aria-label="End date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-700 focus:border-indigo-500 focus:outline-none"
            />
            <select
              aria-label="Sort order"
              value={sortOrder}
              onChange={(e) => {
                setSortOrder(e.target.value as 'asc' | 'desc');
                setPage(1);
              }}
              className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
            >
              <option value="desc">Newest</option>
              <option value="asc">Oldest</option>
            </select>
          </div>
        </div>

        {dateRangeInvalid ? (
          <div className="p-6 text-sm text-rose-600 font-medium">
            Start date must be less than or equal to End date.
          </div>
        ) : isError ? (
          <div className="p-6 text-sm text-rose-600 font-medium">
            Failed to load transaction ledger from the backend API.
          </div>
        ) : isLoading ? (
          <Loader label="Loading transaction ledger..." />
        ) : (
          <>
            <Table
              columns={columns}
              data={data?.items ?? []}
              getRowKey={(row) => row.id}
              onRowClick={(row) => {
                setSelectedTx(row);
              }}
              emptyState={
                <EmptyState
                  title="No transactions found"
                  description="Adjust your product, type, or date filters to view transactions."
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

      <TransactionDetailModal
        transaction={selectedTx}
        onClose={() => {
          setSelectedTx(null);
        }}
      />
    </div>
  );
}
