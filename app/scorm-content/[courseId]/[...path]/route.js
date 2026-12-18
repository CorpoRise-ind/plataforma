/**
 * /scorm-content/<courseId>/<ruta del paquete>
 *
 * Sirve los archivos SCORM desde el MISMO ORIGEN que la aplicación. Es
 * indispensable por dos motivos:
 *
 *  1. API discovery: el scormdriver de Rise busca `window.API` /
 *     `window.API_1484_11` recorriendo `window.parent`. Si el iframe viniera
 *     de *.supabase.co, el navegador bloquearía ese acceso (same-origin policy)
 *     y el curso no podría guardar progreso.
 *  2. Supabase Storage entrega los .html como text/plain en sus dominios
 *     compartidos (anti-phishing), así que el curso no se renderizaría.
 *
 * Seguridad: se reenvía el JWT del alumno a Storage, cuyo RLS solo permite leer
 * objetos de cursos asignados/abiertos (o todo si es admin).
 *
 * Costos: HTML/JS/CSS/fuentes pasan por aquí en streaming (sin el límite de
 * 4.5 MB). Imágenes, video, audio y PDF se redirigen (302) a una URL firmada de
 * Supabase: no necesitan el mismo origen y así no gastan ancho de banda de
 * Vercel. Con SCORM_PROXY_ALL=true todo pasa por el proxy.
 */
import { createClient } from '@/lib/supabase/server';
import { SCORM_BUCKET, SUPABASE_ANON_KEY, SUPABASE_URL } from '@/lib/supabase/env';
import { isRedirectable, mimeFor } from '@/lib/scorm/mime';
import { isSafeRelativePath, keyToUrlPath, toStorageKey } from '@/lib/scorm/storageKey';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PROXY_ALL = process.env.SCORM_PROXY_ALL === 'true';
const SIGNED_URL_TTL = 3600;
// 30 días de caché en el navegador para los archivos del curso (no HTML).
const ASSET_MAX_AGE = 60 * 60 * 24 * 30;
const REQUEST_HEADERS = ['range', 'if-none-match', 'if-modified-since', 'if-range'];
const RESPONSE_HEADERS = ['content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified'];

function errorPage(status, message) {
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Error ${status}</title></head><body style="margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,sans-serif;background:#f8fafc;color:#334155"><div style="text-align:center;padding:24px;max-width:420px"><p style="font-size:44px;font-weight:700;margin:0 0 8px">${status}</p><p style="margin:0">${message}</p></div></body></html>`;
  return new Response(html, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
  });
}

/** Extrae y decodifica la ruta relativa del paquete a partir de la URL cruda. */
function relativePathFrom(pathname, courseId) {
  const prefix = `/scorm-content/${courseId}/`;
  if (!pathname.toLowerCase().startsWith(prefix.toLowerCase())) return null;
  let raw = pathname.slice(prefix.length);
  if (raw === '' || raw.endsWith('/')) raw += 'index.html';
  try {
    const segments = raw.split('/').map((s) => decodeURIComponent(s));
    if (segments.some((s) => s.includes('/'))) return null; // %2F dentro de un segmento
    const path = segments.join('/');
    return isSafeRelativePath(path) ? path : null;
  } catch {
    return null;
  }
}

async function handle(request, params, method) {
  const { courseId } = await params;
  if (!UUID.test(courseId)) return errorPage(404, 'Curso no encontrado.');

  const relPath = relativePathFrom(request.nextUrl.pathname, courseId);
  if (!relPath) return errorPage(400, 'Ruta de archivo no válida.');

  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.access_token) {
    return errorPage(401, 'Tu sesión expiró. Vuelve a iniciar sesión para continuar el curso.');
  }

  const objectPath = keyToUrlPath(`${courseId.toLowerCase()}/${toStorageKey(relPath)}`);
  // Storage valida este JWT y aplica el RLS del alumno.
  const auth = { Authorization: `Bearer ${session.access_token}`, apikey: SUPABASE_ANON_KEY };

  // 1) Archivos pesados que no requieren mismo origen → URL firmada (302)
  if (!PROXY_ALL && method === 'GET' && isRedirectable(relPath)) {
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/sign/${SCORM_BUCKET}/${objectPath}`, {
      method: 'POST',
      headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify({ expiresIn: SIGNED_URL_TTL }),
      cache: 'no-store',
    });
    if (res.ok) {
      const { signedURL } = await res.json();
      if (signedURL) {
        return new Response(null, {
          status: 302,
          headers: {
            location: `${SUPABASE_URL}/storage/v1${signedURL}`,
            'cache-control': `private, max-age=${SIGNED_URL_TTL - 300}`,
          },
        });
      }
    }
    // Si falla la firma, se intenta servir por el proxy (abajo).
  }

  // 2) Proxy en streaming (HTML, JS, CSS, fuentes, JSON, subtítulos...)
  const headers = new Headers({ ...auth, 'accept-encoding': 'identity' });
  for (const name of REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  // HEAD: basta con 1 byte para validar existencia y permisos.
  if (method === 'HEAD') headers.set('range', 'bytes=0-0');

  const upstream = await fetch(`${SUPABASE_URL}/storage/v1/object/authenticated/${SCORM_BUCKET}/${objectPath}`, {
    method: 'GET',
    headers,
    cache: 'no-store',
  });

  const out = new Headers();
  for (const name of RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) out.set(name, value);
  }

  if (upstream.status === 304) {
    return new Response(null, { status: 304, headers: out });
  }

  if (!upstream.ok) {
    // Leer (no cancelar) el cuerpo: es un JSON pequeño y Next envuelve `fetch`,
    // por lo que body.cancel() puede quedar esperando indefinidamente.
    await upstream.arrayBuffer().catch(() => null);
    // Storage responde 400/404 tanto si no existe como si el RLS lo oculta.
    if (upstream.status === 401 || upstream.status === 403) {
      return errorPage(403, 'No tienes acceso a este curso.');
    }
    if (upstream.status === 416) return new Response(null, { status: 416, headers: out });
    return errorPage(404, 'Archivo no encontrado o sin acceso.');
  }

  const isHtml = /\.x?html?$/i.test(relPath);
  out.set('content-type', mimeFor(relPath));
  // El paquete de un curso es inmutable: para actualizarlo se sube como curso
  // nuevo (id nuevo = URL nueva). Por eso el navegador puede guardar 30 días
  // los JS, CSS y fuentes: un alumno que regresa no vuelve a descargarlos, lo
  // que ahorra la transferencia mensual de Supabase y Vercel. El HTML sí se
  // revalida en cada visita para que se siga comprobando el acceso.
  out.set('cache-control', isHtml ? 'private, no-cache' : `private, max-age=${ASSET_MAX_AGE}, immutable`);
  out.set('x-content-type-options', 'nosniff');
  out.set('x-frame-options', 'SAMEORIGIN');

  if (method === 'HEAD') {
    await upstream.arrayBuffer().catch(() => null);
    out.delete('content-length');
    out.delete('content-range');
    return new Response(null, { status: 200, headers: out });
  }
  return new Response(upstream.body, { status: upstream.status, headers: out });
}

export async function GET(request, { params }) {
  return handle(request, params, 'GET');
}

export async function HEAD(request, { params }) {
  return handle(request, params, 'HEAD');
}
