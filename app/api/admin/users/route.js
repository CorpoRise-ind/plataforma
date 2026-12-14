/**
 * POST /api/admin/users  → crea un estudiante (solo admin)
 * body: { full_name, email, password, course_ids?: string[] }
 *
 * Usa auth.admin.createUser con la clave secreta de Supabase (directa o a
 * través de la Edge Function admin-users, ver lib/supabase/admin.js), que
 * funciona aunque el registro público ("Allow new users to sign up") esté
 * DESACTIVADO en Supabase.
 */
import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { getAuthAdmin } from '@/lib/supabase/admin';
import { UUID_RE, validateUserInput } from '@/lib/validation';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  const ctx = await requireAdminApi();
  if (ctx.error) return ctx.error;

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 });
  }

  const full_name = String(body.full_name || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  const courseIds = Array.isArray(body.course_ids) ? body.course_ids.filter((id) => UUID_RE.test(id)) : [];

  const errors = validateUserInput({ full_name, email, password });
  if (Object.keys(errors).length) {
    return NextResponse.json({ error: Object.values(errors)[0], fields: errors }, { status: 422 });
  }

  const authAdmin = await getAuthAdmin(ctx.supabase);
  const { data, error } = await authAdmin.createUser({
    email,
    password,
    email_confirm: true, // el admin entrega las credenciales; no se envía correo
    user_metadata: { full_name },
  });

  if (error) {
    const exists = /already|registered|exists/i.test(error.message);
    return NextResponse.json(
      { error: exists ? 'Ya existe un usuario con ese correo.' : error.message },
      { status: exists ? 409 : 400 },
    );
  }

  const userId = data.user.id;

  // El trigger handle_new_user ya creó el perfil (rol student). Aseguramos el
  // nombre con la sesión del admin (RLS se lo permite).
  await ctx.supabase.from('profiles').update({ full_name }).eq('id', userId);

  if (courseIds.length) {
    const { error: enrollError } = await ctx.supabase
      .from('enrollments')
      .upsert(courseIds.map((course_id) => ({ user_id: userId, course_id })), { onConflict: 'user_id,course_id' });
    if (enrollError) {
      return NextResponse.json(
        { user: { id: userId, email, full_name }, warning: `Usuario creado, pero falló la asignación: ${enrollError.message}` },
        { status: 201 },
      );
    }
  }

  return NextResponse.json({ user: { id: userId, email, full_name } }, { status: 201 });
}
