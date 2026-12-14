/**
 * Heurística opcional para Articulate Rise.
 *
 * Rise solo reporta "incomplete" → "completed/passed" por SCORM (1.2 no tiene
 * porcentaje). Como el contenido se sirve desde NUESTRO dominio, el
 * reproductor puede leer el indicador "NN% COMPLETE" que Rise muestra en su
 * barra lateral. Si no lo encuentra, devuelve null y no pasa nada.
 * Desactívala con NEXT_PUBLIC_RISE_PROGRESS_HEURISTIC=false.
 */
const PERCENT_TEXT = /^\s*(\d{1,3})\s*%\s*(complete|completed|completado|completo|terminado|concluido)?\s*$/i;

export function readRiseProgress(rootWindow, maxDepth = 4) {
  let best = null;

  const visit = (win, depth) => {
    if (!win || depth > maxDepth) return;
    let doc;
    try {
      doc = win.document; // lanza excepción si fuera de otro origen
    } catch {
      return;
    }
    if (!doc?.querySelectorAll) return;

    for (const el of doc.querySelectorAll('[class*="progress" i]')) {
      const aria = el.getAttribute('aria-valuenow');
      if (aria !== null && el.getAttribute('role') === 'progressbar') {
        const n = Number(aria);
        if (Number.isFinite(n) && n >= 0 && n <= 100) best = Math.max(best ?? 0, n);
      }
      const text = el.textContent || '';
      if (text.length > 30) continue;
      const m = PERCENT_TEXT.exec(text);
      if (m) {
        const n = Number(m[1]);
        if (n <= 100) best = Math.max(best ?? 0, n);
      }
    }

    for (let i = 0; i < win.frames.length; i += 1) visit(win.frames[i], depth + 1);
  };

  visit(rootWindow, 0);
  return best;
}
