'use client';

/**
 * Subida de paquetes SCORM desde el navegador del administrador.
 *
 * ¿Por qué en el cliente y no en un Route Handler?
 *  - Vercel limita el cuerpo de las peticiones a las funciones (≈4.5 MB);
 *    un ZIP de Rise con video pesa decenas o cientos de MB.
 *  - JSZip descomprime en el navegador y cada archivo se sube directo a
 *    Supabase Storage con la sesión del admin (RLS: solo admin puede escribir).
 */
import JSZip from 'jszip';
import { SCORM_BUCKET } from '@/lib/supabase/env';
import { parseManifest } from './manifest';
import { baseMimeFor } from './mime';
import { isSafeRelativePath, toStorageKey } from './storageKey';

/** Límite por archivo del plan gratuito de Supabase Storage. */
export const MAX_FILE_BYTES = 50 * 1024 * 1024;

const IGNORED = [/^__MACOSX\//, /(^|\/)\.DS_Store$/, /(^|\/)Thumbs\.db$/i, /(^|\/)desktop\.ini$/i];

const safeDecode = (s) => {
  try { return decodeURIComponent(s); } catch { return s; }
};

/**
 * Lee el ZIP, localiza imsmanifest.xml (aunque esté dentro de una carpeta) y
 * valida el punto de entrada.
 */
export async function inspectScormZip(file) {
  if (!/\.zip$/i.test(file.name)) throw new Error('Selecciona un archivo .zip exportado como SCORM.');

  let zip;
  try {
    zip = await JSZip.loadAsync(file);
  } catch {
    throw new Error('No se pudo leer el ZIP. ¿Está dañado o protegido con contraseña?');
  }

  const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir && !IGNORED.some((re) => re.test(n)));
  const manifestPath = names
    .filter((n) => /(^|\/)imsmanifest\.xml$/i.test(n))
    .sort((a, b) => a.split('/').length - b.split('/').length)[0];

  if (!manifestPath) {
    throw new Error(
      'El ZIP no contiene imsmanifest.xml. En Rise usa Publicar → LMS → SCORM 1.2 o SCORM 2004 (no "Web").',
    );
  }

  const root = manifestPath.slice(0, manifestPath.length - 'imsmanifest.xml'.length);
  const manifest = parseManifest(await zip.file(manifestPath).async('text'));

  const files = names
    .filter((n) => n.startsWith(root))
    .map((n) => {
      const entry = zip.files[n];
      // eslint-disable-next-line no-underscore-dangle
      const size = entry._data?.uncompressedSize ?? 0;
      return { entry, path: n.slice(root.length), size };
    })
    .filter((f) => isSafeRelativePath(f.path));

  const entryFile = safeDecode(manifest.entryPoint.split(/[?#]/)[0]);
  if (!files.some((f) => f.path === entryFile)) {
    throw new Error(`El punto de entrada "${entryFile}" declarado en el manifiesto no existe en el ZIP.`);
  }

  const tooBig = files.filter((f) => f.size > MAX_FILE_BYTES);
  if (tooBig.length) {
    const list = tooBig.slice(0, 3).map((f) => `${f.path} (${(f.size / 1048576).toFixed(1)} MB)`).join(', ');
    throw new Error(
      `Hay archivos de más de 50 MB (límite del plan gratuito de Supabase): ${list}. Comprime esos videos o súbelos a YouTube/Vimeo y enlázalos en Rise.`,
    );
  }

  const totalSize = files.reduce((acc, f) => acc + f.size, 0);
  return { manifest, files, totalSize, fileName: file.name };
}

async function uploadWithRetry(storage, key, body, contentType, attempts = 3) {
  let lastError;
  for (let i = 0; i < attempts; i += 1) {
    const { error } = await storage.upload(key, body, { contentType, upsert: true, cacheControl: '31536000' });
    if (!error) return;
    lastError = error;
    await new Promise((r) => setTimeout(r, 800 * 2 ** i));
  }
  throw new Error(`No se pudo subir ${key}: ${lastError?.message || 'error desconocido'}`);
}

/**
 * Sube todos los archivos a `scorm-packages/<courseId>/...` con concurrencia.
 * @param {{supabase:any, courseId:string, inspected:any,
 *          onProgress?:(p:{done:number,total:number,bytes:number,totalBytes:number,file:string})=>void,
 *          signal?:AbortSignal, concurrency?:number}} opts
 */
export async function uploadScormPackage({ supabase, courseId, inspected, onProgress, signal, concurrency = 6 }) {
  const storage = supabase.storage.from(SCORM_BUCKET);
  // Los archivos grandes primero: mejor reparto entre los workers.
  const queue = [...inspected.files].sort((a, b) => b.size - a.size);
  const total = queue.length;
  const totalBytes = inspected.totalSize;
  let done = 0;
  let bytes = 0;

  const worker = async () => {
    while (queue.length) {
      if (signal?.aborted) throw new DOMException('Subida cancelada', 'AbortError');
      const file = queue.shift();
      const data = await file.entry.async('uint8array');
      const contentType = baseMimeFor(file.path);
      const body = new Blob([data], { type: contentType });
      await uploadWithRetry(storage, `${courseId}/${toStorageKey(file.path)}`, body, contentType);
      done += 1;
      bytes += file.size || data.byteLength;
      onProgress?.({ done, total, bytes, totalBytes, file: file.path });
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, total) }, worker));
}

/** Lista recursivamente todos los objetos bajo un prefijo. */
export async function listAllObjects(supabase, bucket, prefix) {
  const storage = supabase.storage.from(bucket);
  const out = [];
  const pending = [prefix];
  while (pending.length) {
    const dir = pending.pop();
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await storage.list(dir, { limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } });
      if (error) throw error;
      for (const item of data) {
        const full = `${dir}/${item.name}`;
        if (item.id === null) pending.push(full); // carpeta
        else out.push(full);
      }
      if (data.length < 1000) break;
    }
  }
  return out;
}

/** Elimina todos los objetos bajo un prefijo (en lotes de 100). */
export async function deleteStorageFolder(supabase, bucket, prefix) {
  const paths = await listAllObjects(supabase, bucket, prefix);
  const storage = supabase.storage.from(bucket);
  for (let i = 0; i < paths.length; i += 100) {
    const { error } = await storage.remove(paths.slice(i, i + 100));
    if (error) throw error;
  }
  return paths.length;
}
