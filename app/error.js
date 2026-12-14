'use client';

export default function GlobalError({ error, reset }) {
  return (
    <main className="grid min-h-dvh place-items-center p-6 text-center">
      <div className="max-w-md">
        <h1 className="text-xl font-semibold">Algo salió mal</h1>
        <p className="mt-2 text-sm text-slate-500">{error?.message || 'Error inesperado.'}</p>
        <button
          type="button"
          onClick={reset}
          className="mt-6 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700"
        >
          Reintentar
        </button>
      </div>
    </main>
  );
}
