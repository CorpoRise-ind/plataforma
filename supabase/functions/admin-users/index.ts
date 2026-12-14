// =============================================================================
//  Edge Function: admin-users
// -----------------------------------------------------------------------------
//  Crea, edita y elimina cuentas con la clave SECRETA del proyecto, que solo
//  existe dentro de Supabase (variables SUPABASE_SECRET_KEYS /
//  SUPABASE_SERVICE_ROLE_KEY que Supabase inyecta en cada función).
//  Así la app en Vercel no necesita guardar ningún secreto.
//
//  Solo responde al administrador: valida la sesión de quien llama y su rol
//  en public.profiles con SUS propios permisos (RLS).
//
//  Despliegue: Supabase → Edge Functions → admin-users (verify_jwt = false,
//  porque la autorización se hace aquí mismo).
//
//  POST { action: 'create', attributes: { email, password, full_name } }
//  POST { action: 'update', id, attributes: { email?, password?, user_metadata?: { full_name } } }
//  POST { action: 'delete', id }
// =============================================================================
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const OPTIONS = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MIN_PASSWORD = 8;

function keysFrom(name: string): string[] {
  try {
    const dict = JSON.parse(Deno.env.get(name) ?? '{}') as Record<string, string>;
    return [dict.default, ...Object.values(dict)].filter(Boolean);
  } catch {
    return [];
  }
}

const PUBLIC_KEY = keysFrom('SUPABASE_PUBLISHABLE_KEYS')[0] ?? Deno.env.get('SUPABASE_ANON_KEY') ?? '';
// Claves nuevas (sb_secret_...) primero; la service_role heredada como respaldo.
const SECRET_KEYS = [...new Set([...keysFrom('SUPABASE_SECRET_KEYS'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''])].filter(Boolean);

type Result = { data: any; error: { message: string; status?: number } | null };

/** Ejecuta una operación de administración probando cada clave secreta disponible. */
async function withSecret(op: (client: SupabaseClient) => Promise<any>): Promise<Result> {
  let last: Result = { data: null, error: { message: 'La función no recibió la clave secreta de Supabase.', status: 500 } };
  for (const key of SECRET_KEYS) {
    last = await op(createClient(SUPABASE_URL, key, OPTIONS));
    const status = last.error?.status;
    if (!last.error || (status !== 401 && status !== 403)) return last;
  }
  return last;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function fail(error: { message: string; status?: number }) {
  const status = error.status && error.status >= 400 && error.status < 500 ? error.status : 400;
  return json({ error: error.message }, status);
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);

  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return json({ error: 'No autenticado' }, 401);

  // ¿Quién llama? Se comprueba con la sesión del propio usuario.
  const asCaller = createClient(SUPABASE_URL, PUBLIC_KEY, {
    ...OPTIONS,
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const {
    data: { user },
    error: userError,
  } = await asCaller.auth.getUser(token);
  if (userError || !user) return json({ error: 'Sesión inválida o vencida' }, 401);

  const { data: me } = await asCaller.from('profiles').select('role').eq('id', user.id).maybeSingle();
  if (me?.role !== 'admin') return json({ error: 'Solo el administrador puede hacer esto' }, 403);

  let body: any;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'JSON inválido' }, 400);
  }
  const action = body?.action;
  const id = String(body?.id ?? '');
  const attrs = body?.attributes ?? {};

  if (action === 'create') {
    const email = String(attrs.email ?? '').trim().toLowerCase();
    const password = String(attrs.password ?? '');
    const full_name = String(attrs.full_name ?? '').trim();
    if (!EMAIL_RE.test(email)) return json({ error: 'Correo inválido' }, 422);
    if (password.length < MIN_PASSWORD) return json({ error: `La contraseña debe tener al menos ${MIN_PASSWORD} caracteres` }, 422);

    const { data, error } = await withSecret((c) =>
      c.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name } }),
    );
    if (error) return fail(error);
    return json({ user: { id: data.user.id, email: data.user.email } }, 201);
  }

  if (!UUID_RE.test(id)) return json({ error: 'Id inválido' }, 400);

  if (action === 'update') {
    const changes: Record<string, unknown> = {};
    if (attrs.email !== undefined) {
      const email = String(attrs.email).trim().toLowerCase();
      if (!EMAIL_RE.test(email)) return json({ error: 'Correo inválido' }, 422);
      changes.email = email;
      changes.email_confirm = true;
    }
    if (attrs.password) {
      const password = String(attrs.password);
      if (password.length < MIN_PASSWORD) return json({ error: `La contraseña debe tener al menos ${MIN_PASSWORD} caracteres` }, 422);
      changes.password = password;
    }
    if (attrs.user_metadata?.full_name !== undefined) {
      changes.user_metadata = { full_name: String(attrs.user_metadata.full_name).trim() };
    }
    if (!Object.keys(changes).length) return json({ ok: true });

    const { error } = await withSecret((c) => c.auth.admin.updateUserById(id, changes));
    if (error) return fail(error);
    return json({ ok: true });
  }

  if (action === 'delete') {
    if (id === user.id) return json({ error: 'No puedes eliminar la cuenta de administrador.' }, 400);
    const { data: target } = await asCaller.from('profiles').select('role').eq('id', id).maybeSingle();
    if (target?.role === 'admin') return json({ error: 'No puedes eliminar la cuenta de administrador.' }, 400);

    const { error } = await withSecret((c) => c.auth.admin.deleteUser(id));
    if (error) return fail(error);
    return json({ ok: true });
  }

  return json({ error: 'Acción desconocida' }, 400);
});
