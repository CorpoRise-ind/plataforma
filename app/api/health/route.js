import { NextResponse } from 'next/server';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '@/lib/supabase/env';

export const dynamic = 'force-dynamic';

/**
 * GET /api/health
 *
 * Latido diario: Vercel Cron llama a esta ruta (ver vercel.json) para que
 * Supabase registre actividad en la base de datos. Así un proyecto del plan
 * gratis no se pausa aunque nadie entre durante una semana (por ejemplo, en
 * vacaciones).
 *
 * También sirve como comprobación de salud para un monitor externo: responde
 * 200 si Supabase contesta y 503 si no.
 */
export async function GET() {
  const started = Date.now();
  let ok = false;
  let detail = '';

  try {
    // Consulta mínima a Postgres: public.heartbeat() solo devuelve la hora.
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/heartbeat`, {
      method: 'POST',
      headers: { apikey: SUPABASE_ANON_KEY, 'content-type': 'application/json' },
      body: '{}',
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
    ok = res.ok;
    if (!ok) detail = `Supabase respondió ${res.status}`;
    await res.arrayBuffer().catch(() => null);
  } catch (error) {
    detail = error?.name === 'TimeoutError' ? 'Supabase no respondió a tiempo' : 'No se pudo conectar con Supabase';
  }

  return NextResponse.json(
    { ok, database: ok ? 'ok' : 'error', ...(detail && { detail }), ms: Date.now() - started },
    { status: ok ? 200 : 503, headers: { 'cache-control': 'no-store' } },
  );
}
