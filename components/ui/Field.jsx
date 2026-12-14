import { cn } from '@/lib/format';

export function Field({ label, htmlFor, hint, error, className, children }) {
  return (
    <div className={className}>
      {label && (
        <label htmlFor={htmlFor} className="label">
          {label}
        </label>
      )}
      {children}
      {error ? (
        <p className="mt-1.5 text-xs text-rose-600 dark:text-rose-400">{error}</p>
      ) : (
        hint && <p className={cn('mt-1.5 text-xs text-slate-500 dark:text-slate-400')}>{hint}</p>
      )}
    </div>
  );
}
