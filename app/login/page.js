import { CircleCheck } from 'lucide-react';
import { LoginForm } from '@/components/LoginForm';
import { Logo } from '@/components/Logo';
import { ThemeToggle } from '@/components/ThemeToggle';
import { APP_NAME } from '@/lib/format';

export const metadata = { title: 'Iniciar sesión' };

const PERKS = [
  'Retoma tus cursos justo donde te quedaste, en cualquier dispositivo.',
  'Tu avance se guarda automáticamente en la nube.',
  'Consulta tu progreso y calificaciones en un solo lugar.',
];

export default async function LoginPage({ searchParams }) {
  const { next } = await searchParams;
  const safeNext = typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') ? next : '/';

  return (
    <main className="grid min-h-dvh lg:grid-cols-2">
      <section className="relative hidden overflow-hidden bg-gradient-to-br from-brand-600 via-brand-700 to-brand-950 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -top-24 -right-24 h-96 w-96 rounded-full bg-white/10 blur-3xl" aria-hidden />
        <div className="absolute -bottom-32 -left-16 h-96 w-96 rounded-full bg-brand-400/20 blur-3xl" aria-hidden />
        <Logo className="relative [&_span]:text-white" />
        <div className="relative max-w-md">
          <h1 className="text-4xl leading-tight font-bold tracking-tight">Aprende a tu ritmo, desde cualquier lugar.</h1>
          <ul className="mt-8 space-y-4">
            {PERKS.map((perk) => (
              <li key={perk} className="flex gap-3 text-brand-50">
                <CircleCheck className="mt-0.5 h-5 w-5 shrink-0 text-brand-200" />
                <span>{perk}</span>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-sm text-brand-200">© {new Date().getFullYear()} {APP_NAME}</p>
      </section>

      <section className="flex flex-col px-5 py-6 sm:px-10">
        <div className="flex items-center justify-between">
          <Logo className="lg:invisible" />
          <ThemeToggle />
        </div>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          <h2 className="text-2xl font-bold tracking-tight">Bienvenido de nuevo</h2>
          <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">Ingresa con el correo y la contraseña que te dio tu administrador.</p>
          <LoginForm next={safeNext} />
          <p className="mt-8 text-center text-xs text-slate-400">
            ¿No tienes cuenta u olvidaste tu contraseña? Contacta a tu administrador.
          </p>
        </div>
      </section>
    </main>
  );
}
