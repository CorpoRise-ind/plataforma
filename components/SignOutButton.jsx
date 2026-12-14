'use client';

import { useState } from 'react';
import { LogOut } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/format';

export function SignOutButton({ className, compact = false }) {
  const [loading, setLoading] = useState(false);

  const signOut = async () => {
    setLoading(true);
    await createClient().auth.signOut();
    window.location.href = '/login';
  };

  return (
    <button
      type="button"
      onClick={signOut}
      disabled={loading}
      className={cn(
        'inline-flex h-9 items-center gap-2 rounded-xl px-2.5 text-sm font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-60 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200',
        className,
      )}
      aria-label="Cerrar sesión"
      title="Cerrar sesión"
    >
      <LogOut className="h-[18px] w-[18px]" />
      {!compact && <span className="hidden sm:inline">Salir</span>}
    </button>
  );
}
