import { GraduationCap } from 'lucide-react';
import { APP_NAME, cn } from '@/lib/format';

export function Logo({ className, subtitle }) {
  return (
    <span className={cn('flex items-center gap-2.5', className)}>
      <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-sm shadow-brand-600/30">
        <GraduationCap className="h-5 w-5" />
      </span>
      <span className="leading-tight">
        <span className="block text-[15px] font-bold tracking-tight">{APP_NAME}</span>
        {subtitle && <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">{subtitle}</span>}
      </span>
    </span>
  );
}
