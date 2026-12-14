/**
 * Conexión con Supabase.
 *
 * La URL del proyecto y la clave PUBLICABLE (sb_publishable_...) son públicas
 * por diseño: viajan al navegador de cada visitante y la seguridad la dan las
 * políticas RLS de la base de datos. Por eso viven aquí y el deploy en Vercel
 * no necesita ninguna variable de entorno.
 *
 * Para apuntar a otro proyecto, cambia estos dos valores o define
 * NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY (tienen prioridad).
 * La clave SECRETA nunca va aquí: vive dentro de Supabase (función admin-users).
 */
const PROJECT_URL = 'https://gfswzmrmxyimvzjjszsw.supabase.co';
const PUBLISHABLE_KEY = 'sb_publishable_9l4QjIL8TgKnw0N2I0Q-YQ_nqP-tQ0Z';

export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || PROJECT_URL;
export const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || PUBLISHABLE_KEY;

export const SCORM_BUCKET = 'scorm-packages';
export const THUMBNAIL_BUCKET = 'course-thumbnails';

export function assertSupabaseEnv() {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error('Falta la URL o la clave publicable de Supabase (lib/supabase/env.js).');
  }
}
