// Prueba el SQL de Supabase sobre Postgres embebido (PGlite) con stubs de
// auth/storage: idempotencia, RLS y reglas del trigger de progreso.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const SUPABASE_STUBS = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text,
    raw_user_meta_data jsonb default '{}'::jsonb
  );
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claims', true)::json ->> 'sub', '')::uuid
  $$;
  create schema storage;
  create table storage.buckets (
    id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text
  );
  alter table storage.objects enable row level security;
  grant usage on schema public, auth, storage to anon, authenticated, service_role;
  grant execute on all functions in schema auth to anon, authenticated;
  grant all on all tables in schema storage to authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

async function setup() {
  const db = new PGlite();
  await db.exec(SUPABASE_STUBS);
  const sql = await readFile(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
  await db.exec(sql);
  await db.exec(sql); // idempotente
  return db;
}

async function as(db, userId, fn) {
  await db.exec(`set role authenticated; select set_config('request.jwt.claims', '{"sub":"${userId}"}', false);`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claims', '', false);`);
  }
}

test('esquema: RLS, admin único y reglas de progreso', async () => {
  const db = await setup();

  const { rows: users } = await db.query(`
    insert into auth.users (email, raw_user_meta_data) values
      ('admin@lms.test', '{"full_name":"Admin"}'),
      ('ana@lms.test',   '{"full_name":"Ana"}'),
      ('beto@lms.test',  '{"full_name":"Beto"}')
    returning id, email`);
  const [admin, ana, beto] = users.map((u) => u.id);

  const { rows: profiles } = await db.query(`select email, role, full_name from public.profiles order by email`);
  assert.equal(profiles.length, 3);
  assert.ok(profiles.every((p) => p.role === 'student'), 'el trigger siempre crea estudiantes');

  await db.query(`update public.profiles set role = 'admin' where id = $1`, [admin]);
  await assert.rejects(
    db.query(`update public.profiles set role = 'admin' where id = $1`, [ana]),
    /profiles_single_admin_idx/,
    'no puede haber dos administradores',
  );

  const { rows: courses } = await db.query(`
    insert into public.courses (title, entry_point_url, scorm_version, is_open) values
      ('Curso asignado', 'scormdriver/indexAPI.html', '1.2', false),
      ('Curso privado',  'scormdriver/indexAPI.html', '2004', false),
      ('Curso abierto',  'index.html', '1.2', true)
    returning id`);
  const [assigned, privateCourse, openCourse] = courses.map((c) => c.id);
  await db.query(`insert into public.enrollments (user_id, course_id) values ($1, $2)`, [ana, assigned]);

  // ── Estudiante ──────────────────────────────────────────────────────────
  await as(db, ana, async () => {
    const { rows: visible } = await db.query(`select title from public.courses order by title`);
    assert.deepEqual(visible.map((r) => r.title), ['Curso abierto', 'Curso asignado']);

    const { rows: me } = await db.query(`select email from public.profiles`);
    assert.deepEqual(me.map((r) => r.email), ['ana@lms.test']);

    await assert.rejects(db.query(`update public.profiles set role = 'admin' where id = $1`, [ana]), /permission denied/);
    await assert.rejects(db.query(`insert into public.courses (title, entry_point_url, scorm_version) values ('x','y','1.2')`), /row-level security/);
    await assert.rejects(db.query(`insert into public.enrollments (user_id, course_id) values ($1, $2)`, [ana, privateCourse]), /row-level security/);

    // Progreso propio en curso asignado y abierto: OK
    await db.query(`insert into public.scorm_progress (user_id, course_id, lesson_status, progress_percentage, completed_at)
                    values ($1, $2, 'incomplete', 30, '2000-01-01')`, [ana, assigned]);
    await db.query(`insert into public.scorm_progress (user_id, course_id, lesson_status) values ($1, $2, 'incomplete')`, [ana, openCourse]);
    // Curso no asignado o progreso ajeno: rechazado
    await assert.rejects(db.query(`insert into public.scorm_progress (user_id, course_id) values ($1, $2)`, [ana, privateCourse]), /row-level security/);
    await assert.rejects(db.query(`insert into public.scorm_progress (user_id, course_id) values ($1, $2)`, [beto, assigned]), /row-level security/);

    // Upsert como lo hace el reproductor
    await db.query(`insert into public.scorm_progress (user_id, course_id, lesson_status, progress_percentage, score)
                    values ($1, $2, 'passed', 40, 90)
                    on conflict (user_id, course_id) do update set lesson_status = excluded.lesson_status,
                      progress_percentage = excluded.progress_percentage, score = excluded.score`, [ana, assigned]);
    // Intento de "des-completar" y bajar el porcentaje
    await db.query(`update public.scorm_progress set lesson_status = 'incomplete', progress_percentage = 10
                    where user_id = $1 and course_id = $2`, [ana, assigned]);
    const { rows: [p] } = await db.query(`select lesson_status, progress_percentage, completed_at, score
                                          from public.scorm_progress where user_id = $1 and course_id = $2`, [ana, assigned]);
    assert.equal(p.lesson_status, 'passed');
    assert.equal(p.progress_percentage, 100);
    assert.ok(p.completed_at && new Date(p.completed_at).getFullYear() > 2000, 'completed_at lo fija el servidor');
    assert.equal(Number(p.score), 90);

    // No puede borrar su progreso (solo admin)
    const del = await db.query(`delete from public.scorm_progress where user_id = $1`, [ana]);
    assert.equal(del.affectedRows, 0);

    // Storage: solo objetos de cursos accesibles
    const { rows: objs } = await db.query(`select name from storage.objects order by name`);
    assert.deepEqual(objs, []);
  });

  // Objetos de storage (insertados como superusuario)
  await db.query(`insert into storage.objects (bucket_id, name) values
    ('scorm-packages', $1 || '/scormdriver/indexAPI.html'),
    ('scorm-packages', $2 || '/index.html'),
    ('scorm-packages', 'no-uuid/file.html')`, [assigned, privateCourse]);
  await as(db, ana, async () => {
    const { rows } = await db.query(`select name from storage.objects`);
    assert.deepEqual(rows.map((r) => r.name), [`${assigned}/scormdriver/indexAPI.html`]);
    await assert.rejects(db.query(`insert into storage.objects (bucket_id, name) values ('scorm-packages', $1)`, [`${assigned}/x.html`]), /row-level security/);
  });

  // ── Otro estudiante ─────────────────────────────────────────────────────
  await as(db, beto, async () => {
    const { rows } = await db.query(`select * from public.scorm_progress`);
    assert.equal(rows.length, 0);
    const { rows: overview } = await db.query(`select * from public.learner_course_overview`);
    assert.equal(overview.length, 0);
  });

  // ── Admin ───────────────────────────────────────────────────────────────
  await as(db, admin, async () => {
    const { rows } = await db.query(`select count(*)::int as n from public.courses`);
    assert.equal(rows[0].n, 3);
    const { rows: overview } = await db.query(`select course_title, lesson_status from public.learner_course_overview order by course_title`);
    assert.deepEqual(overview.map((r) => [r.course_title, r.lesson_status]), [
      ['Curso abierto', 'incomplete'],
      ['Curso asignado', 'passed'],
    ]);
    await db.query(`insert into public.enrollments (user_id, course_id) values ($1, $2)`, [beto, privateCourse]);
    const del = await db.query(`delete from public.scorm_progress where user_id = $1 and course_id = $2`, [ana, assigned]);
    assert.equal(del.affectedRows, 1);
    const { rows: objs } = await db.query(`select count(*)::int as n from storage.objects where bucket_id = 'scorm-packages'`);
    assert.equal(objs[0].n, 2, 'el admin ve los objetos de todos los cursos (con carpeta uuid)');
    // El admin tampoco puede cambiar roles desde el cliente
    await assert.rejects(db.query(`update public.profiles set role = 'student' where id = $1`, [admin]), /permission denied/);
    await db.query(`update public.profiles set full_name = 'Ana María' where id = $1`, [ana]);
  });

  const { rows: [ana2] } = await db.query(`select full_name from public.profiles where id = $1`, [ana]);
  assert.equal(ana2.full_name, 'Ana María');

  // Borrar el usuario de auth elimina perfil, inscripciones y progreso
  await db.query(`delete from auth.users where id = $1`, [ana]);
  const { rows: left } = await db.query(`select
      (select count(*)::int from public.profiles where id = $1) as p,
      (select count(*)::int from public.enrollments where user_id = $1) as e,
      (select count(*)::int from public.scorm_progress where user_id = $1) as s`, [ana]);
  assert.deepEqual(left[0], { p: 0, e: 0, s: 0 });

  // Latido de /api/health: un visitante sin sesión (anon) solo puede llamar a
  // heartbeat(), no a las funciones de permisos.
  await db.exec('set role anon');
  try {
    const { rows: [beat] } = await db.query('select public.heartbeat() as now');
    assert.ok(beat.now instanceof Date, 'heartbeat devuelve la hora del servidor');
    await assert.rejects(db.query('select public.is_admin()'), /permission denied/);
  } finally {
    await db.exec('reset role');
  }

  await db.close();
});
