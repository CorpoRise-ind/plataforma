# LMS SCORM · Next.js + Supabase

LMS responsivo (móvil y escritorio) para cursos **SCORM 1.2 / 2004 exportados desde Articulate Rise 360**. El progreso se sincroniza en la nube y el estudiante retoma el curso desde cualquier navegador o dispositivo.

- **Frontend:** Next.js 16 (App Router), React 19, Tailwind CSS 4 y Lucide.
- **Backend:** Supabase (Auth, Postgres con RLS, Storage y Realtime) en el plan gratuito.
- **Despliegue:** Vercel, **sin variables de entorno**: la URL y la clave publicable de Supabase están en `lib/supabase/env.js`, y la clave secreta vive solo dentro de Supabase (Edge Function `admin-users`).

---

## 1. Arquitectura

```
 Navegador del alumno
 ┌─────────────────────────────────────────────────────────────┐
 │ /learn/[courseId]  (ScormPlayer.jsx)                         │
 │   window.API  /  window.API_1484_11   ← scormApi.js          │
 │   ┌───────────────────────────────────────────────────────┐ │
 │   │ <iframe src="/scorm-content/<id>/scormdriver/indexAPI.html">│
 │   │   Rise (scormdriver) → window.parent.API.LMSSetValue(...)  │
 │   └───────────────────────────────────────────────────────┘ │
 └──────────┬───────────────────────────────┬──────────────────┘
            │ upsert scorm_progress (RLS)   │ GET mismo origen
            ▼                               ▼
     Supabase Postgres          Next.js Route Handler /scorm-content
                                 ├─ HTML/JS/CSS/fuentes → streaming desde Storage
                                 └─ imágenes/video/audio/PDF → 302 a URL firmada
                                          ▼
                                Supabase Storage (bucket privado)
```

**¿Por qué existe `/scorm-content`?** Por dos motivos:

1. El driver de Rise busca la API con `window.parent.API`. Si el iframe se cargara desde `*.supabase.co`, el navegador bloquearía ese acceso entre orígenes y el curso no podría guardar nada.
2. Supabase Storage entrega los `.html` como `text/plain` en sus dominios compartidos (medida anti-phishing), así que el curso ni siquiera se mostraría.

El proxy sirve el paquete desde el **mismo dominio** de la app, con el `Content-Type` correcto, y reenvía el JWT del alumno a Storage. Las políticas RLS deciden qué puede leer cada alumno.

## 2. Estructura de carpetas

```
plataforma/
├── proxy.js                         # (ex-middleware) refresca sesión y protege rutas
├── supabase/schema.sql              # Tablas, triggers, RLS, buckets, vista y Realtime
├── supabase/functions/admin-users/  # Edge Function: crea/edita/elimina cuentas (clave secreta)
├── scripts/create-admin.mjs         # Crea la ÚNICA cuenta admin
├── app/
│   ├── login/                       # Inicio de sesión (sin registro público)
│   ├── dashboard/                   # "Mis cursos" del estudiante
│   ├── learn/[courseId]/            # Reproductor a pantalla completa
│   ├── admin/                       # Resumen, usuarios, cursos y analíticas
│   ├── api/admin/users/             # Crear/editar/eliminar usuarios (service role)
│   ├── api/scorm/progress/          # Receptor de sendBeacon al cerrar la pestaña
│   └── scorm-content/[courseId]/[...path]/route.js   # Proxy SCORM de mismo origen
├── components/
│   ├── scorm/ScormPlayer.jsx        # Reproductor + ciclo de vida de la API
│   ├── admin/                       # UsersManager, UploadCourseModal, AnalyticsTable…
│   ├── student/                     # StudentDashboard, CourseCard
│   └── ui/                          # Button, Modal, Badge, ProgressBar, Toaster…
├── lib/
│   ├── scorm/scormApi.js            # ★ Motor SCORM 1.2 + 2004 (sin dependencias)
│   ├── scorm/progressStore.js       # Supabase + localStorage + sendBeacon
│   ├── scorm/uploader.js            # JSZip + subida a Storage
│   ├── scorm/manifest.js            # Lectura de imsmanifest.xml
│   ├── scorm/storageKey.js          # Nombres de archivo seguros para Storage
│   ├── scorm/riseProgress.js        # % de avance leído de la barra de Rise (opcional)
│   └── supabase/                    # Clientes: navegador, servidor, admin y proxy
└── tests/                           # node:test: motor SCORM y SQL (Postgres embebido)
```

## 3. Puesta en marcha

### 3.1 Supabase

1. Crea un proyecto en [supabase.com](https://supabase.com) (plan gratuito).
2. Abre **SQL Editor → New query**, pega todo `supabase/schema.sql` y pulsa **Run**. El script crea:
   - las tablas `profiles`, `courses`, `enrollments` y `scorm_progress`, con sus triggers;
   - las políticas RLS;
   - los buckets `scorm-packages` (privado, 50 MB por archivo) y `course-thumbnails` (público);
   - la vista `learner_course_overview` y la publicación de Realtime.

   Puedes ejecutarlo más de una vez sin problema.
3. Despliega la Edge Function `supabase/functions/admin-users` (crea, edita y elimina cuentas con la clave secreta que Supabase le inyecta). Con la CLI: `supabase functions deploy admin-users --no-verify-jwt`; o en **Edge Functions → Deploy a new function**, pegando `index.ts` y desactivando "Verify JWT" (la función valida la sesión y el rol de admin por sí misma).
4. Desactiva el registro público en **Authentication → Sign In / Providers → "Allow new users to sign up" = OFF**. El admin sigue pudiendo crear usuarios, porque la API de administración ignora esta opción.
5. Pon la URL del proyecto y su clave **publicable** (`sb_publishable_...`, en **Project Settings → API Keys**) en `lib/supabase/env.js`. Ambas son públicas por diseño. La clave **secreta** no va en el código ni en Vercel.

> Proyecto actual: `https://gfswzmrmxyimvzjjszsw.supabase.co` (ya tiene el esquema y la función `admin-users`).

### 3.2 Variables de entorno (todas opcionales)

| Variable | Dónde se usa | Nota |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` | cliente y servidor | sustituyen a los valores de `lib/supabase/env.js` |
| `SUPABASE_SERVICE_ROLE_KEY` | **solo servidor** | si existe, `/api/admin/*` la usa en vez de la función `admin-users`; nunca con prefijo `NEXT_PUBLIC_` |
| `NEXT_PUBLIC_APP_NAME` | interfaz | nombre de tu campus |
| `SCORM_PROXY_ALL` | proxy | `true` para servir también la multimedia por Vercel |
| `NEXT_PUBLIC_RISE_PROGRESS_HEURISTIC` | reproductor | `false` para desactivar el % estimado |

### 3.3 Instalar, crear el admin y probar en local

```bash
npm install
```

```bash
npm run dev
```

Para el **primer admin**, sin instalar nada: en Supabase, **Authentication → Users → Add user → Create new user** (correo y contraseña, con "Auto Confirm User"), y luego en **SQL Editor**:

```sql
update public.profiles set role = 'admin' where email = 'tu@correo.com';
```

(Alternativa con terminal: `npm run create-admin -- admin@tu-dominio.com "Contraseña" "Nombre"`, que necesita `SUPABASE_SERVICE_ROLE_KEY` en `.env.local`.)

Abre `http://localhost:3000`, entra como admin, sube un ZIP de Rise, crea un estudiante y asígnale el curso.

> El índice único `profiles_single_admin_idx` impide que exista un segundo admin. El script se niega a crear otro y el rol no se puede cambiar desde el cliente.

### 3.4 Desplegar en Vercel

1. Importa el repositorio en [vercel.com/new](https://vercel.com/new). Vercel detecta Next.js solo.
2. Pulsa **Deploy**. No hace falta ninguna variable de entorno.
3. Cada `git push` a `main` vuelve a desplegar automáticamente.
4. En Supabase, en **Authentication → URL Configuration**, pon la URL de Vercel como *Site URL*.

## 4. Exportar desde Articulate Rise

**Publish → LMS → Output: SCORM 1.2 o SCORM 2004.** No uses "Web": ese formato no incluye `imsmanifest.xml`.

- *Tracking*: "Course completion" (porcentaje de lecciones vistas) o "Quiz result". Rise envía `completed`/`passed`/`failed` y la calificación.
- *LMS Reporting*: "Passed/Incomplete" o "Complete/Incomplete".
- Supabase gratuito admite como máximo **50 MB por archivo** dentro del ZIP. Si un video pesa más, comprímelo o súbelo a YouTube/Vimeo y enlázalo en Rise. El sistema avisa antes de subir.

## 5. Motor SCORM (`lib/scorm/scormApi.js`)

- Implementa `window.API` (1.2) y `window.API_1484_11` (2004) con el modelo de datos completo: `cmi.core.*`/`cmi.*`, `suspend_data`, ubicación, puntajes, `objectives`, `interactions`, preferencias, `adl.nav.*`, `_children`/`_count` y los códigos de error oficiales.
- Ambos objetos se instalan **antes** de montar el iframe y comparten el mismo estado. Si el manifiesto declara una versión y el contenido usa la otra, el curso funciona igual.
- **Reanudación:** al abrir el curso se inyectan `cmi.suspend_data`, `cmi.core.lesson_location` (o `cmi.location`), el estado, la calificación y el tiempo total, y `cmi.core.entry` vale `resume`.
- **`suspend_data` sin límite de 4096 caracteres.** Rise lo supera en cursos largos con SCORM 1.2 y muchos LMS estrictos pierden la reanudación por eso.
- **Guardado:** cada `LMSCommit` se guarda en 1 s (con debounce), hay autosave cada 30 s y reintentos con backoff. Además se hace copia en `localStorage` antes de cada envío y `sendBeacon` en `pagehide`. Si el celular pierde la señal, el siguiente arranque recupera lo más reciente.
- **Cierre de sesión:** Chrome está retirando el evento `unload`, del que dependía `LMSFinish` en muchos cursos. Al pulsar "Mis cursos" el reproductor da al SCO la oportunidad de terminar (navega el iframe a `about:blank`) y, si no termina, el LMS guarda la sesión con el tiempo medido por reloj.
- **Porcentaje de avance:** SCORM 1.2 no reporta porcentajes. Se usa, en este orden: `cmi.progress_measure` (2004), el 100 % al completar y, opcionalmente, el "NN% COMPLETE" que Rise muestra en su barra lateral, que se puede leer porque el contenido es del mismo origen. El porcentaje nunca baja y el 100 % se reserva para cursos completados.
- **Integridad en la base de datos (trigger):** un curso completado o aprobado nunca vuelve a "incompleto", el porcentaje y el tiempo no bajan, y `completed_at` lo fija el servidor. Para reiniciar el progreso, el admin borra la fila desde **Analíticas**.
- Para depurar, abre el curso con `?debug=1` y verás todas las llamadas SCORM en la consola.

## 6. Seguridad

- **RLS en todas las tablas.** El estudiante solo lee y escribe su propio progreso, y solo en cursos asignados o abiertos. Cursos, inscripciones y usuarios solo los gestiona el admin. Storage aplica la misma regla por carpeta `<course_id>/`.
- La clave secreta de Supabase nunca sale de Supabase: la Edge Function `admin-users` la recibe del propio Supabase, valida la sesión de quien llama y comprueba que es el admin antes de crear, editar o eliminar cuentas. `/api/admin/*` también verifica el rol antes de llamarla. Si defines `SUPABASE_SERVICE_ROLE_KEY` en el servidor, se usa directamente, igual de protegida.
- **Contenido de confianza.** Los cursos se ejecutan en el mismo origen que la app (es requisito para que funcione la API SCORM), así que un paquete malicioso podría actuar como el usuario. Sube solo paquetes de autores en quienes confíes; únicamente el admin puede subirlos.
- Como en cualquier LMS SCORM, el seguimiento ocurre en el navegador. Un alumno con conocimientos técnicos podría falsear su avance desde la consola. Si necesitas evaluaciones con valor oficial, valídalas aparte.

## 7. Límites del plan gratuito

- **Supabase Free:** 1 GB de Storage, 50 MB por archivo y cuota de transferencia mensual. Los proyectos inactivos durante una semana **se pausan** y se reactivan desde el panel. Para evitarlo, Vercel Cron llama a `/api/health` dos veces al día (`vercel.json`); esa ruta ejecuta `public.heartbeat()`, una consulta mínima, y responde 200 o 503, así que también sirve para un monitor externo. Revisa los límites vigentes en supabase.com/pricing.
- **Caché de los cursos:** los JS, CSS, fuentes e imágenes de un curso se guardan 30 días en el navegador (`immutable`), porque un paquete nunca cambia: actualizarlo es subir un curso nuevo. El HTML se revalida en cada visita para seguir comprobando el acceso. Así un alumno que regresa no vuelve a gastar transferencia.
- **Vercel Hobby:** es solo para **uso personal y no comercial**. Si la plataforma es de una empresa o vendes cursos, necesitas Vercel Pro (u otro hosting de Next.js). Para ahorrar ancho de banda de Vercel, la multimedia se redirige a Supabase.

## 8. Pruebas

```bash
npm test
```

- `tests/scorm-api.test.mjs`: flujos de 1.2 y 2004 al estilo de Rise, reanudación, `suspend_data` de 12 000 caracteres, códigos de error, interacciones y reintentos.
- `tests/schema.test.mjs`: ejecuta `schema.sql` dos veces sobre Postgres embebido (PGlite) y verifica RLS, el admin único, Storage por curso, las reglas del trigger y el borrado en cascada.

## 9. Ideas para extender

- Reemplazar el paquete de un curso conservando el progreso (carpetas versionadas).
- Certificados PDF al completar un curso.
- Recuperación de contraseña por correo (requiere configurar SMTP en Supabase).
- Paquetes con varios SCO: hoy se lanza el primero del manifiesto, que es lo que exporta Rise.
