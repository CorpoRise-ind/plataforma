-- =============================================================================
--  LMS SCORM · Esquema completo para Supabase
-- -----------------------------------------------------------------------------
--  Dónde: Supabase Dashboard → SQL Editor → New query → pegar todo → Run.
--  Es idempotente: puedes ejecutarlo de nuevo sin perder datos.
--
--  Incluye:
--    1. Tablas: profiles, courses, enrollments, scorm_progress
--    2. Funciones auxiliares (is_admin, can_access_course, heartbeat, ...)
--    3. Triggers: alta automática de perfil, updated_at, reglas de progreso
--    4. Row Level Security (RLS) estricta
--    5. Buckets de Storage + políticas
--    6. Vista de analíticas y Realtime
-- =============================================================================


-- =============================================================================
-- 1. TABLAS
-- =============================================================================

-- 1.1 PROFILES · 1:1 con auth.users ------------------------------------------
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text not null unique,
  full_name   text not null default '',
  role        text not null default 'student' check (role in ('admin', 'student')),
  created_at  timestamptz not null default now()
);

-- Garantía a nivel de base de datos: SOLO puede existir UN administrador.
create unique index if not exists profiles_single_admin_idx
  on public.profiles (role) where role = 'admin';

comment on table public.profiles is 'Perfil de cada usuario. role = admin | student.';

-- 1.2 COURSES ----------------------------------------------------------------
create table if not exists public.courses (
  id               uuid primary key default gen_random_uuid(),
  title            text not null check (char_length(title) between 1 and 200),
  description      text not null default '',
  thumbnail_url    text,
  -- Ruta del punto de entrada RELATIVA al paquete, p. ej. "scormdriver/indexAPI.html".
  -- El reproductor la sirve en /scorm-content/<course_id>/<entry_point_url>
  entry_point_url  text not null,
  scorm_version    text not null check (scorm_version in ('1.2', '2004')),
  -- true = visible para todos los estudiantes sin asignación individual
  is_open          boolean not null default false,
  mastery_score    numeric,
  package_size     bigint not null default 0,
  file_count       integer not null default 0,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- 1.3 ENROLLMENTS · qué estudiante puede ver qué curso -----------------------
create table if not exists public.enrollments (
  user_id      uuid not null references public.profiles (id) on delete cascade,
  course_id    uuid not null references public.courses (id) on delete cascade,
  assigned_at  timestamptz not null default now(),
  primary key (user_id, course_id)
);
create index if not exists enrollments_course_idx on public.enrollments (course_id);

-- 1.4 SCORM_PROGRESS · estado SCORM por usuario y curso ----------------------
create table if not exists public.scorm_progress (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null references public.profiles (id) on delete cascade,
  course_id            uuid not null references public.courses (id) on delete cascade,
  scorm_version        text check (scorm_version in ('1.2', '2004')),
  -- Estado unificado (vocabulario SCORM 1.2; 2004 se traduce en el cliente)
  lesson_status        text not null default 'not attempted'
                       check (lesson_status in ('not attempted', 'incomplete', 'browsed', 'completed', 'passed', 'failed')),
  score                numeric,
  lesson_location      text not null default '',   -- cmi.core.lesson_location / cmi.location
  suspend_data         text not null default '',   -- cmi.suspend_data (sin límite de 4096)
  progress_percentage  smallint not null default 0 check (progress_percentage between 0 and 100),
  total_time_seconds   integer not null default 0 check (total_time_seconds >= 0),
  session_count        integer not null default 0,
  -- Resto del modelo CMI (objetivos, interacciones, preferencias, estados 2004…)
  cmi_data             jsonb not null default '{}'::jsonb,
  completed_at         timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (user_id, course_id)
);
create index if not exists scorm_progress_course_idx on public.scorm_progress (course_id);
create index if not exists scorm_progress_updated_idx on public.scorm_progress (updated_at desc);


-- =============================================================================
-- 2. FUNCIONES AUXILIARES (SECURITY DEFINER, search_path vacío)
-- =============================================================================

-- ¿El usuario autenticado es el administrador?
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'admin'
  );
$$;

-- ¿El usuario autenticado puede abrir este curso? (admin, inscrito o curso abierto)
create or replace function public.can_access_course(p_course_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null and (
       public.is_admin()
    or exists (
         select 1 from public.enrollments e
         where e.course_id = p_course_id and e.user_id = (select auth.uid())
       )
    or exists (
         select 1 from public.courses c
         where c.id = p_course_id and c.is_open
       )
  );
$$;

-- Igual que la anterior pero a partir del nombre de un objeto de Storage
-- ("<course_id>/scormcontent/index.html").
create or replace function public.can_access_course_object(p_object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_folder text := split_part(p_object_name, '/', 1);
begin
  if v_folder !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return public.can_access_course(v_folder::uuid);
end;
$$;

-- Postgres da EXECUTE a PUBLIC por defecto: se quita y solo se concede a
-- usuarios con sesión (las políticas RLS necesitan llamarlas).
revoke execute on function public.is_admin() from public, anon;
revoke execute on function public.can_access_course(uuid) from public, anon;
revoke execute on function public.can_access_course_object(text) from public, anon;
grant execute on function public.is_admin() to authenticated, service_role;
grant execute on function public.can_access_course(uuid) to authenticated, service_role;
grant execute on function public.can_access_course_object(text) to authenticated, service_role;

-- Latido para el plan gratis: Supabase pausa los proyectos con poca actividad
-- durante 7 días. Vercel Cron llama a /api/health, que ejecuta esta consulta
-- mínima. No lee ninguna tabla: solo devuelve la hora del servidor.
create or replace function public.heartbeat()
returns timestamptz
language sql
stable
set search_path = ''
as $$ select now() $$;

revoke execute on function public.heartbeat() from public;
grant execute on function public.heartbeat() to anon, authenticated, service_role;


-- =============================================================================
-- 3. TRIGGERS
-- =============================================================================

-- 3.1 Crear perfil automáticamente al crear un usuario en auth.users.
--     El rol SIEMPRE es 'student' (los metadatos los controla el cliente y no
--     son confiables para asignar privilegios).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(coalesce(new.email, ''), '@', 1)),
    'student'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 3.2 Mantener el email del perfil sincronizado con auth.users
create or replace function public.handle_user_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set email = coalesce(new.email, '') where id = new.id;
  return new;
end;
$$;

-- Las funciones de trigger no deben poder llamarse por la API.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.handle_user_email_change() from public, anon, authenticated;

drop trigger if exists on_auth_user_email_changed on auth.users;
create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row
  when (old.email is distinct from new.email)
  execute function public.handle_user_email_change();

-- 3.3 updated_at en courses
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists courses_set_updated_at on public.courses;
create trigger courses_set_updated_at
  before update on public.courses
  for each row execute function public.set_updated_at();

-- 3.4 Reglas de integridad del progreso (se aplican aunque el cliente mienta):
--     - Un curso completado/aprobado nunca vuelve a "incompleto".
--     - El porcentaje y el tiempo total nunca bajan.
--     - completed_at lo fija el servidor, no el cliente.
--     - Para reiniciar el progreso, el admin BORRA la fila.
create or replace function public.scorm_progress_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.progress_percentage := least(100, greatest(0, coalesce(new.progress_percentage, 0)));
  new.total_time_seconds := greatest(0, coalesce(new.total_time_seconds, 0));

  if tg_op = 'UPDATE' then
    new.id         := old.id;
    new.user_id    := old.user_id;
    new.course_id  := old.course_id;
    new.created_at := old.created_at;

    if old.lesson_status in ('completed', 'passed')
       and new.lesson_status not in ('completed', 'passed') then
      new.lesson_status := old.lesson_status;
    end if;

    new.progress_percentage := greatest(old.progress_percentage, new.progress_percentage);
    new.total_time_seconds  := greatest(old.total_time_seconds, new.total_time_seconds);
    new.session_count       := greatest(old.session_count, coalesce(new.session_count, 0));
    new.score               := coalesce(new.score, old.score);
    new.completed_at        := old.completed_at;
  else
    new.completed_at := null;
  end if;

  if new.lesson_status in ('completed', 'passed') then
    new.progress_percentage := 100;
    new.completed_at := coalesce(new.completed_at, now());
  end if;

  return new;
end;
$$;

drop trigger if exists scorm_progress_guard on public.scorm_progress;
create trigger scorm_progress_guard
  before insert or update on public.scorm_progress
  for each row execute function public.scorm_progress_guard();


-- =============================================================================
-- 4. ROW LEVEL SECURITY
-- =============================================================================
alter table public.profiles       enable row level security;
alter table public.courses        enable row level security;
alter table public.enrollments    enable row level security;
alter table public.scorm_progress enable row level security;

-- Defensa en profundidad: el rol anónimo no toca nada.
revoke all on table public.profiles, public.courses, public.enrollments, public.scorm_progress from anon;

-- 4.1 PROFILES ----------------------------------------------------------------
-- El estudiante solo ve su perfil; el admin ve todos.
drop policy if exists "profiles: leer propio o admin" on public.profiles;
create policy "profiles: leer propio o admin" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));

-- Solo el admin edita perfiles, y solo la columna full_name (ver GRANT abajo).
drop policy if exists "profiles: admin actualiza" on public.profiles;
create policy "profiles: admin actualiza" on public.profiles
  for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- INSERT/DELETE: sin políticas → solo el trigger (security definer) y la
-- service_role (endpoints /api/admin/*) pueden crear o borrar perfiles.
-- El rol NUNCA se puede cambiar desde el cliente:
revoke insert, update, delete on table public.profiles from authenticated;
grant select on table public.profiles to authenticated;
grant update (full_name) on table public.profiles to authenticated;

-- 4.2 COURSES -----------------------------------------------------------------
drop policy if exists "courses: leer asignados, abiertos o admin" on public.courses;
create policy "courses: leer asignados, abiertos o admin" on public.courses
  for select to authenticated
  using (
    (select public.is_admin())
    or is_open
    or exists (
      select 1 from public.enrollments e
      where e.course_id = courses.id and e.user_id = (select auth.uid())
    )
  );

drop policy if exists "courses: admin inserta" on public.courses;
create policy "courses: admin inserta" on public.courses
  for insert to authenticated with check ((select public.is_admin()));

drop policy if exists "courses: admin actualiza" on public.courses;
create policy "courses: admin actualiza" on public.courses
  for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

drop policy if exists "courses: admin elimina" on public.courses;
create policy "courses: admin elimina" on public.courses
  for delete to authenticated using ((select public.is_admin()));

-- 4.3 ENROLLMENTS -------------------------------------------------------------
drop policy if exists "enrollments: leer propias o admin" on public.enrollments;
create policy "enrollments: leer propias o admin" on public.enrollments
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists "enrollments: admin inserta" on public.enrollments;
create policy "enrollments: admin inserta" on public.enrollments
  for insert to authenticated with check ((select public.is_admin()));

drop policy if exists "enrollments: admin actualiza" on public.enrollments;
create policy "enrollments: admin actualiza" on public.enrollments
  for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

drop policy if exists "enrollments: admin elimina" on public.enrollments;
create policy "enrollments: admin elimina" on public.enrollments
  for delete to authenticated using ((select public.is_admin()));

-- 4.4 SCORM_PROGRESS ----------------------------------------------------------
-- Lectura: el estudiante su propio progreso; el admin, todo (analíticas).
drop policy if exists "progress: leer propio o admin" on public.scorm_progress;
create policy "progress: leer propio o admin" on public.scorm_progress
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

-- Escritura: SOLO el propio estudiante y SOLO en cursos a los que tiene acceso.
drop policy if exists "progress: insertar propio" on public.scorm_progress;
create policy "progress: insertar propio" on public.scorm_progress
  for insert to authenticated
  with check (user_id = (select auth.uid()) and public.can_access_course(course_id));

drop policy if exists "progress: actualizar propio" on public.scorm_progress;
create policy "progress: actualizar propio" on public.scorm_progress
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and public.can_access_course(course_id));

-- Reiniciar progreso = borrar la fila (solo admin).
drop policy if exists "progress: admin elimina" on public.scorm_progress;
create policy "progress: admin elimina" on public.scorm_progress
  for delete to authenticated using ((select public.is_admin()));


-- =============================================================================
-- 5. STORAGE
-- =============================================================================
-- 5.1 Buckets
--   scorm-packages    → PRIVADO. Archivos del paquete en "<course_id>/...".
--                       Se sirven por /scorm-content (mismo origen que la app).
--   course-thumbnails → PÚBLICO. Portadas de los cursos.
-- Límite por archivo: 50 MB (máximo del plan gratuito).
insert into storage.buckets (id, name, public, file_size_limit)
values ('scorm-packages', 'scorm-packages', false, 52428800)
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('course-thumbnails', 'course-thumbnails', true, 5242880,
        array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif'])
on conflict (id) do update set public = excluded.public,
                               file_size_limit = excluded.file_size_limit,
                               allowed_mime_types = excluded.allowed_mime_types;

-- 5.2 Políticas de scorm-packages
drop policy if exists "scorm: leer si tiene acceso al curso" on storage.objects;
create policy "scorm: leer si tiene acceso al curso" on storage.objects
  for select to authenticated
  using (bucket_id = 'scorm-packages' and public.can_access_course_object(name));

drop policy if exists "scorm: admin sube" on storage.objects;
create policy "scorm: admin sube" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'scorm-packages' and (select public.is_admin()));

drop policy if exists "scorm: admin actualiza" on storage.objects;
create policy "scorm: admin actualiza" on storage.objects
  for update to authenticated
  using (bucket_id = 'scorm-packages' and (select public.is_admin()))
  with check (bucket_id = 'scorm-packages' and (select public.is_admin()));

drop policy if exists "scorm: admin elimina" on storage.objects;
create policy "scorm: admin elimina" on storage.objects
  for delete to authenticated
  using (bucket_id = 'scorm-packages' and (select public.is_admin()));

-- 5.3 Políticas de course-thumbnails (lectura pública vía URL del bucket)
drop policy if exists "thumbs: admin lee" on storage.objects;
create policy "thumbs: admin lee" on storage.objects
  for select to authenticated
  using (bucket_id = 'course-thumbnails' and (select public.is_admin()));

drop policy if exists "thumbs: admin sube" on storage.objects;
create policy "thumbs: admin sube" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'course-thumbnails' and (select public.is_admin()));

drop policy if exists "thumbs: admin actualiza" on storage.objects;
create policy "thumbs: admin actualiza" on storage.objects
  for update to authenticated
  using (bucket_id = 'course-thumbnails' and (select public.is_admin()))
  with check (bucket_id = 'course-thumbnails' and (select public.is_admin()));

drop policy if exists "thumbs: admin elimina" on storage.objects;
create policy "thumbs: admin elimina" on storage.objects
  for delete to authenticated
  using (bucket_id = 'course-thumbnails' and (select public.is_admin()));


-- =============================================================================
-- 6. VISTA DE ANALÍTICAS + REALTIME
-- =============================================================================
-- security_invoker = true → la vista respeta el RLS de quien consulta
-- (el admin ve todo; un estudiante solo vería sus filas).
create or replace view public.learner_course_overview
with (security_invoker = true) as
select
  p.id                    as user_id,
  p.full_name,
  p.email,
  c.id                    as course_id,
  c.title                 as course_title,
  e.assigned_at,
  coalesce(sp.lesson_status, 'not attempted') as lesson_status,
  sp.score,
  coalesce(sp.progress_percentage, 0)         as progress_percentage,
  coalesce(sp.total_time_seconds, 0)          as total_time_seconds,
  coalesce(sp.session_count, 0)               as session_count,
  sp.updated_at           as last_activity_at,
  sp.completed_at
from public.profiles p
cross join public.courses c
left join public.enrollments e     on e.user_id = p.id  and e.course_id = c.id
left join public.scorm_progress sp on sp.user_id = p.id and sp.course_id = c.id
where p.role = 'student'
  and (e.user_id is not null or sp.id is not null);

revoke all on public.learner_course_overview from anon;
grant select on public.learner_course_overview to authenticated;

-- Realtime: el panel del estudiante y las analíticas se actualizan en vivo.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'scorm_progress'
     ) then
    alter publication supabase_realtime add table public.scorm_progress;
  end if;
end;
$$;


-- =============================================================================
-- 7. PRIMER ADMINISTRADOR (elige UNA opción)
-- =============================================================================
--  A) Sin instalar nada: crea el usuario en Authentication → Users → Add user
--     (marca "Auto Confirm User") y luego ejecuta:
--
--     update public.profiles set role = 'admin' where email = 'admin@tu-dominio.com';
--
--  B) Desde una terminal con .env.local (incluye SUPABASE_SERVICE_ROLE_KEY):
--     npm run create-admin -- admin@tu-dominio.com "Contraseña" "Nombre"
--
--  El índice único `profiles_single_admin_idx` impide que exista un segundo admin.
-- =============================================================================
