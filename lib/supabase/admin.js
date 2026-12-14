import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './env';

/**
 * Operaciones de administración de cuentas (crear, editar, eliminar usuarios),
 * que requieren la clave SECRETA de Supabase.
 *
 * - Si el servidor tiene SUPABASE_SERVICE_ROLE_KEY, se usa directamente.
 * - Si no (deploy sin variables), se llama a la Edge Function `admin-users`
 *   (supabase/functions/admin-users), que vive dentro de Supabase, ya tiene
 *   la clave secreta y vuelve a comprobar que quien llama es el admin.
 *
 * Devuelve la misma interfaz que `supabase.auth.admin`:
 *   createUser, updateUserById, deleteUser → { data, error }
 *
 * @param {import('@supabase/supabase-js').SupabaseClient} sessionClient
 *        Cliente con la sesión del admin (de getSessionProfile()).
 */
export async function getAuthAdmin(sessionClient) {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (serviceKey) {
    const client = createClient(SUPABASE_URL, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    return client.auth.admin;
  }

  const {
    data: { session },
  } = await sessionClient.auth.getSession();

  async function call(action, payload) {
    let res;
    try {
      res = await fetch(`${SUPABASE_URL}/functions/v1/admin-users`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          apikey: SUPABASE_ANON_KEY,
          authorization: `Bearer ${session?.access_token ?? ''}`,
        },
        body: JSON.stringify({ action, ...payload }),
        cache: 'no-store',
      });
    } catch (err) {
      return { data: null, error: { message: `No se pudo contactar a Supabase: ${err.message}` } };
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const message =
        res.status === 404
          ? 'Falta desplegar la función admin-users en Supabase (ver README).'
          : body.error || `Error ${res.status} en la función admin-users`;
      return { data: null, error: { message, status: res.status } };
    }
    return { data: body, error: null };
  }

  return {
    createUser: ({ email, password, user_metadata }) =>
      call('create', { attributes: { email, password, full_name: user_metadata?.full_name ?? '' } }),
    updateUserById: (id, attributes) => call('update', { id, attributes }),
    deleteUser: (id) => call('delete', { id }),
  };
}
