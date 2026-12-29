import { ArrowDownLeft, ArrowUpRight, Bell, X } from 'lucide-react';
import { Badge } from '../../../shared/components/ui/Badge';
import { formatCurrency, formatDateTime, formatNumber } from '../../../shared/utils/formatters';
import { useRealtime } from '../hooks/useRealtime';

export function LiveNotificationsStrip() {
  const { notifications, dismissNotification, clearNotifications } = useRealtime();

  if (notifications.length === 0) {
    return null;
  }

  return (
    <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 space-y-2.5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-indigo-900">
          <Bell className="w-4 h-4 text-indigo-600" />
          <span>Live Transaction Feed ({notifications.length})</span>
        </div>
        <button
          type="button"
          onClick={() => {
            clearNotifications();
          }}
          className="text-xs font-medium text-indigo-700 hover:text-indigo-900 cursor-pointer"
        >
          Clear all
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {notifications.slice(0, 3).map((item) => {
          const isPurchase = item.transaction_type === 'purchase';
          return (
            <div
              key={item.id}
              className="flex items-start justify-between gap-2 rounded-xl border border-indigo-100 bg-white px-3.5 py-2.5 shadow-2xs"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <span
                  className={`mt-0.5 rounded-lg p-1.5 shrink-0 ${
                    isPurchase ? 'bg-emerald-50 text-emerald-600' : 'bg-indigo-50 text-indigo-600'
                  }`}
                >
                  {isPurchase ? (
                    <ArrowDownLeft className="w-3.5 h-3.5" />
                  ) : (
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  )}
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-semibold text-slate-900 truncate">
                      {item.product_id}
                    </span>
                    <Badge variant={isPurchase ? 'success' : 'info'}>{item.transaction_type}</Badge>
                  </div>
                  <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
                    Qty {formatNumber(item.quantity)} • {formatCurrency(item.fifo_total_cost)}
                  </p>
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    {formatDateTime(item.occurred_at)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  dismissNotification(item.id);
                }}
                aria-label="Dismiss notification"
                className="text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
