/**
 * Supabase Storage rechaza claves con ciertos caracteres (acentos, ñ, "#",
 * "%", etc.). Rise a veces exporta adjuntos con su nombre original
 * ("Guía de estudio.pdf"), así que codificamos cada segmento de forma
 * determinista e inyectiva: todo carácter fuera de [A-Za-z0-9_-.()] se
 * escribe como "!HH" (bytes UTF-8). El subidor y el proxy usan esta misma
 * función, por lo que el contenido sigue pidiendo el nombre original.
 */
const SAFE_CHAR = /^[A-Za-z0-9_\-.()]$/;
const encoder = new TextEncoder();

export function encodeSegment(segment) {
  let out = '';
  for (const ch of segment) {
    if (SAFE_CHAR.test(ch)) {
      out += ch;
    } else {
      for (const byte of encoder.encode(ch)) out += `!${byte.toString(16).toUpperCase().padStart(2, '0')}`;
    }
  }
  return out;
}

/** "scormcontent/assets/Guía 1.pdf" → "scormcontent/assets/Gu!C3!ADa!201.pdf" */
export function toStorageKey(relativePath) {
  return relativePath.split('/').map(encodeSegment).join('/');
}

/** Codifica una clave para usarla dentro de una URL de la API de Storage. */
export function keyToUrlPath(key) {
  return key.split('/').map(encodeURIComponent).join('/');
}

/** ¿Ruta relativa segura? (sin "..", sin rutas absolutas, sin segmentos vacíos) */
export function isSafeRelativePath(path) {
  if (!path || path.startsWith('/') || path.includes('\\') || path.includes('\0')) return false;
  return path.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..');
}
