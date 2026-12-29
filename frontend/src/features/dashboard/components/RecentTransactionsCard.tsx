import { ArrowDownLeft, ArrowUpRight, ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge } from '../../../shared/components/ui/Badge';
import { Card, CardContent, CardHeader } from '../../../shared/components/ui/Card';
import { EmptyState } from '../../../shared/components/ui/EmptyState';
import { formatCurrency, formatDateTime, formatNumber } from '../../../shared/utils/formatters';
import type { RecentTransactionItem } from '../types/dashboard.types';

export function RecentTransactionsCard({ items }: { items: RecentTransactionItem[] }) {
  return (
    <Card className="lg:col-span-2">
      <CardHeader
        title="Recent Transactions"
        description="Latest purchase receipts and FIFO sale deductions"
        action={
          <Link
            to="/transactions"
            className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700"
          >
            View all
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        }
      />
      <CardContent className="p-0">
        {items.length === 0 ? (
          <EmptyState
            title="No transactions recorded yet"
            description="Purchases and FIFO sales will show up here chronologically."
          />
        ) : (
          <ul className="divide-y divide-slate-100">
            {items.map((tx) => {
              const isPurchase = tx.transaction_type === 'purchase';
              return (
                <li
                  key={tx.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`rounded-xl p-2 shrink-0 ${
                        isPurchase
                          ? 'bg-emerald-50 text-emerald-600'
                          : 'bg-indigo-50 text-indigo-600'
                      }`}
                    >
                      {isPurchase ? (
                        <ArrowDownLeft className="w-4 h-4" />
                      ) : (
                        <ArrowUpRight className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900 truncate">
                          {tx.product.name}
                        </span>
                        <Badge variant={isPurchase ? 'success' : 'info'}>
                          {tx.transaction_type}
                        </Badge>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {tx.product.product_id} • {formatDateTime(tx.occurred_at)}
                      </p>
                    </div>
                  </div>

                  <div className="text-right">
                    <p className="text-sm font-semibold text-slate-900 tabular-nums">
                      {isPurchase ? '+' : '-'}
                      {formatNumber(tx.quantity)} {tx.product.unit}
                    </p>
                    <p className="text-xs text-slate-500 tabular-nums">
                      Cost: {formatCurrency(tx.fifo_total_cost)}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
