import type { ReactNode } from 'react';

export interface KpiCardProps {
  title: string;
  value: string;
  subtitle?: string;
  icon: ReactNode;
  accentClass?: string;
}

export function KpiCard({
  title,
  value,
  subtitle,
  icon,
  accentClass = 'bg-indigo-50 text-indigo-600',
}: KpiCardProps) {
  return (
    <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs hover:shadow-sm transition-shadow">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">{title}</p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
            {value}
          </p>
          {subtitle && <p className="mt-1 text-xs text-slate-500 truncate">{subtitle}</p>}
        </div>
        <div className={`rounded-xl p-2.5 shrink-0 ${accentClass}`}>{icon}</div>
      </div>
    </div>
  );
}
