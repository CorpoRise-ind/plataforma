#!/usr/bin/env node
/**
 * Crea (o promueve) la ÚNICA cuenta de administrador.
 *
 *   npm run create-admin -- admin@tu-dominio.com "ContraseñaSegura123" "Nombre Apellido"
 *
 * Requiere .env.local con NEXT_PUBLIC_SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY
 * y haber ejecutado supabase/schema.sql.
 */
import { createClient } from '@supabase/supabase-js';

const [email, password, fullName = 'Administrador'] = process.argv.slice(2);
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !serviceKey) {
  console.error('✖ Faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY (.env.local).');
  process.exit(1);
}
if (!email || !password || password.length < 8) {
  console.error('Uso: npm run create-admin -- <email> <contraseña (mín. 8)> ["Nombre"]');
  process.exit(1);
}

const supabase = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

const { data: existingAdmin } = await supabase.from('profiles').select('email').eq('role', 'admin').maybeSingle();
if (existingAdmin && existingAdmin.email !== email.toLowerCase()) {
  console.error(`✖ Ya existe un administrador (${existingAdmin.email}). Solo se permite uno.`);
  process.exit(1);
}

let userId;
const { data: created, error } = await supabase.auth.admin.createUser({
  email,
  password,
  email_confirm: true,
  user_metadata: { full_name: fullName },
});

if (error) {
  if (!/already|registered|exists/i.test(error.message)) {
    console.error('✖', error.message);
    process.exit(1);
  }
  const { data: profile } = await supabase.from('profiles').select('id').eq('email', email.toLowerCase()).maybeSingle();
  if (!profile) {
    console.error('✖ El usuario existe en Auth pero no tiene perfil. ¿Ejecutaste supabase/schema.sql antes de crearlo?');
    process.exit(1);
  }
  userId = profile.id;
  await supabase.auth.admin.updateUserById(userId, { password });
  console.log('ℹ El usuario ya existía: se actualizó su contraseña.');
} else {
  userId = created.user.id;
}

const { error: roleError } = await supabase
  .from('profiles')
  .update({ role: 'admin', full_name: fullName })
  .eq('id', userId);

if (roleError) {
  console.error('✖ No se pudo asignar el rol admin:', roleError.message);
  process.exit(1);
}

console.log(`✔ Administrador listo: ${email}`);
