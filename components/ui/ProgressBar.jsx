import { cn } from '@/lib/format';

export function ProgressBar({ value = 0, size = 'md', className, showLabel = false, tone }) {
  const pct = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
  const color = tone || (pct >= 100 ? 'bg-emerald-500' : 'bg-brand-600 dark:bg-brand-500');
  const heights = { sm: 'h-1.5', md: 'h-2', lg: 'h-3' };
  return (
    <div className={cn('flex items-center gap-3', className)}>
      <div
        className={cn('w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800', heights[size])}
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className={cn('h-full rounded-full transition-[width] duration-500 ease-out', color)} style={{ width: `${pct}%` }} />
      </div>
      {showLabel && <span className="w-10 shrink-0 text-right text-xs font-semibold tabular-nums text-slate-600 dark:text-slate-300">{pct}%</span>}
    </div>
  );
}
