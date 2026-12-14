import Link from 'next/link';
import { Avatar } from '@/components/ui/Avatar';
import { Logo } from '@/components/Logo';
import { SignOutButton } from '@/components/SignOutButton';
import { ThemeToggle } from '@/components/ThemeToggle';

export function AppHeader({ profile }) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/80 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-950/80">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4 sm:px-6">
        <Link href="/dashboard" className="mr-auto">
          <Logo />
        </Link>
        <ThemeToggle />
        <div className="hidden items-center gap-2.5 border-l border-slate-200 pl-3 sm:flex dark:border-slate-800">
          <Avatar name={profile.full_name || profile.email} className="h-8 w-8" />
          <div className="max-w-40 leading-tight">
            <p className="truncate text-sm font-semibold">{profile.full_name || 'Estudiante'}</p>
            <p className="truncate text-xs text-slate-500 dark:text-slate-400">{profile.email}</p>
          </div>
        </div>
        <SignOutButton />
      </div>
    </header>
  );
}
