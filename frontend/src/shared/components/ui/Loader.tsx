import { Loader2 } from 'lucide-react';

export function Loader({
  label = 'Loading...',
  fullHeight = false,
}: {
  label?: string;
  fullHeight?: boolean;
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center gap-2.5 text-slate-500 ${
        fullHeight ? 'min-h-[320px]' : 'py-10'
      }`}
    >
      <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
      <span className="text-sm font-medium">{label}</span>
    </div>
  );
}
