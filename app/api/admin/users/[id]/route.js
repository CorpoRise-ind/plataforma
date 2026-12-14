/**
 * PATCH  /api/admin/users/:id → editar nombre, correo y/o contraseña
 * DELETE /api/admin/users/:id → eliminar estudiante (borra perfil, inscripciones y progreso en cascada)
 */
import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { getAuthAdmin } from '@/lib/supabase/admin';
import { UUID_RE, validateUserInput } from '@/lib/validation';

export const dynamic = 'force-dynamic';

export async function PATCH(request, { params }) {
  const ctx = await requireAdminApi();
  if (ctx.error) return ctx.error;

  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: 'Id inválido' }, { status: 400 });

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 });
  }

  const changes = {};
  if (body.full_name !== undefined) changes.full_name = String(body.full_name).trim();
  if (body.email !== undefined) changes.email = String(body.email).trim().toLowerCase();
  if (body.password) changes.password = String(body.password);

  const errors = validateUserInput(changes, { partial: true });
  if (Object.keys(errors).length) {
    return NextResponse.json({ error: Object.values(errors)[0], fields: errors }, { status: 422 });
  }

  const authAdmin = await getAuthAdmin(ctx.supabase);
  const authChanges = {};
  if (changes.email) {
    authChanges.email = changes.email;
    authChanges.email_confirm = true;
  }
  if (changes.password) authChanges.password = changes.password;
  if (changes.full_name) authChanges.user_metadata = { full_name: changes.full_name };

  if (Object.keys(authChanges).length) {
    const { error } = await authAdmin.updateUserById(id, authChanges);
    if (error) {
      const exists = /already|registered|exists/i.test(error.message);
      return NextResponse.json({ error: exists ? 'Ese correo ya está en uso.' : error.message }, { status: exists ? 409 : 400 });
    }
  }
  if (changes.full_name) {
    const { error } = await ctx.supabase.from('profiles').update({ full_name: changes.full_name }).eq('id', id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(_request, { params }) {
  const ctx = await requireAdminApi();
  if (ctx.error) return ctx.error;

  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: 'Id inválido' }, { status: 400 });
  if (id === ctx.user.id) {
    return NextResponse.json({ error: 'No puedes eliminar la cuenta de administrador.' }, { status: 400 });
  }

  const { data: target } = await ctx.supabase.from('profiles').select('role').eq('id', id).maybeSingle();
  if (target?.role === 'admin') {
    return NextResponse.json({ error: 'No puedes eliminar la cuenta de administrador.' }, { status: 400 });
  }

  const authAdmin = await getAuthAdmin(ctx.supabase);
  const { error } = await authAdmin.deleteUser(id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
