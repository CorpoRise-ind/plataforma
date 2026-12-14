'use client';

import { useSyncExternalStore } from 'react';
import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { cn } from '@/lib/format';

/* Mini sistema de notificaciones sin dependencias: toast.success('...') */
let toasts = [];
const listeners = new Set();
const emit = () => listeners.forEach((l) => l());
let nextId = 1;

function push(type, message, duration = 4500) {
  const id = nextId++;
  toasts = [...toasts, { id, type, message }];
  emit();
  if (duration) setTimeout(() => dismiss(id), duration);
  return id;
}

function dismiss(id) {
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

export const toast = {
  success: (m, d) => push('success', m, d),
  error: (m, d) => push('error', m, d ?? 7000),
  info: (m, d) => push('info', m, d),
  dismiss,
};

const subscribe = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const EMPTY = [];

const ICONS = { success: CircleCheck, error: CircleAlert, info: Info };
const COLORS = {
  success: 'text-emerald-600 dark:text-emerald-400',
  error: 'text-rose-600 dark:text-rose-400',
  info: 'text-brand-600 dark:text-brand-400',
};

export function Toaster() {
  const items = useSyncExternalStore(subscribe, () => toasts, () => EMPTY);
  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex flex-col items-center gap-2 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:items-end"
      aria-live="polite"
    >
      {items.map((t) => {
        const Icon = ICONS[t.type];
        return (
          <div
            key={t.id}
            className="pointer-events-auto flex w-full max-w-sm animate-pop-in items-start gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-lg dark:border-slate-800 dark:bg-slate-900"
          >
            <Icon className={cn('mt-0.5 h-5 w-5 shrink-0', COLORS[t.type])} />
            <p className="flex-1 text-sm text-slate-700 dark:text-slate-200">{t.message}</p>
            <button type="button" onClick={() => dismiss(t.id)} className="text-slate-400 hover:text-slate-600" aria-label="Cerrar">
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
