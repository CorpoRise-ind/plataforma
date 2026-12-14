import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center p-6 text-center">
      <div>
        <p className="text-6xl font-bold text-brand-600">404</p>
        <h1 className="mt-3 text-xl font-semibold">No encontramos esta página</h1>
        <p className="mt-2 text-sm text-slate-500">Puede que el curso ya no exista o que no lo tengas asignado.</p>
        <Link href="/" className="mt-6 inline-flex rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">
          Volver al inicio
        </Link>
      </div>
    </main>
  );
}
