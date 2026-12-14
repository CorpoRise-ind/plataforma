import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { NextResponse } from 'next/server';
import { createClient } from './supabase/server';

/** Usuario autenticado (validado contra Supabase Auth) + su perfil. */
export const getSessionProfile = cache(async () => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { supabase, user: null, profile: null };

  const { data: profile } = await supabase
    .from('profiles')
    .select('id, email, full_name, role, created_at')
    .eq('id', user.id)
    .maybeSingle();

  return { supabase, user, profile };
});

/** Para páginas: exige sesión; si no, manda al login. */
export async function requireUser() {
  const ctx = await getSessionProfile();
  if (!ctx.user || !ctx.profile) redirect('/login');
  return ctx;
}

/** Para páginas: exige rol admin; un estudiante vuelve a su panel. */
export async function requireAdmin() {
  const ctx = await requireUser();
  if (ctx.profile.role !== 'admin') redirect('/dashboard');
  return ctx;
}

/**
 * Para Route Handlers: devuelve { user, profile } o una respuesta 401/403
 * lista para retornar.
 */
export async function requireAdminApi() {
  const ctx = await getSessionProfile();
  if (!ctx.user) {
    return { error: NextResponse.json({ error: 'No autenticado' }, { status: 401 }) };
  }
  if (ctx.profile?.role !== 'admin') {
    return { error: NextResponse.json({ error: 'Solo el administrador puede hacer esto' }, { status: 403 }) };
  }
  return ctx;
}
