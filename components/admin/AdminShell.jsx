'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChartColumn, LayoutDashboard, Library, Users } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import { Logo } from '@/components/Logo';
import { SignOutButton } from '@/components/SignOutButton';
import { ThemeToggle } from '@/components/ThemeToggle';
import { cn } from '@/lib/format';

const NAV = [
  { href: '/admin', label: 'Resumen', Icon: LayoutDashboard, exact: true },
  { href: '/admin/users', label: 'Usuarios', Icon: Users },
  { href: '/admin/courses', label: 'Cursos', Icon: Library },
  { href: '/admin/analytics', label: 'Analíticas', Icon: ChartColumn },
];

export function AdminShell({ profile, children }) {
  const pathname = usePathname();
  const isActive = (item) => (item.exact ? pathname === item.href : pathname.startsWith(item.href));

  return (
    <div className="min-h-dvh lg:pl-64">
      {/* Sidebar (escritorio) */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-slate-200 bg-white lg:flex dark:border-slate-800 dark:bg-slate-900">
        <div className="flex h-16 items-center px-5">
          <Logo subtitle="Panel de administración" />
        </div>
        <nav className="flex-1 space-y-1 px-3 py-4">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition',
                isActive(item)
                  ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-300'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100',
              )}
            >
              <item.Icon className="h-[18px] w-[18px]" />
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-2 border-t border-slate-200 p-3 dark:border-slate-800">
          <Avatar name={profile.full_name || profile.email} className="h-8 w-8" />
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-sm font-semibold">{profile.full_name || 'Administrador'}</p>
            <p className="truncate text-xs text-slate-500">{profile.email}</p>
          </div>
          <ThemeToggle />
          <SignOutButton compact />
        </div>
      </aside>

      {/* Barra superior (móvil/tablet) */}
      <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-slate-200 bg-white/85 px-4 backdrop-blur-md lg:hidden dark:border-slate-800 dark:bg-slate-950/85">
        <Logo className="mr-auto" />
        <ThemeToggle />
        <SignOutButton compact />
      </header>

      <main className="mx-auto max-w-7xl px-4 pt-6 pb-28 sm:px-6 lg:px-8 lg:pt-8 lg:pb-12">{children}</main>

      {/* Navegación inferior (móvil/tablet) */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden dark:border-slate-800 dark:bg-slate-900/95">
        {NAV.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              'flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium',
              isActive(item) ? 'text-brand-600 dark:text-brand-400' : 'text-slate-500 dark:text-slate-400',
            )}
          >
            <item.Icon className="h-5 w-5" />
            {item.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
