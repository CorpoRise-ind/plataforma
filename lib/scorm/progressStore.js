'use client';

/**
 * Persistencia del progreso SCORM en Supabase (tabla scorm_progress).
 *
 *  - save():   upsert directo con la sesión del alumno (RLS: solo su fila y
 *              solo cursos a los que tiene acceso).
 *  - backup(): copia en localStorage ANTES de ir a la red. Si el celular se
 *              queda sin señal o se cierra la pestaña, el siguiente arranque
 *              compara fechas y recupera lo más reciente.
 *  - beacon(): navigator.sendBeacon a /api/scorm/progress en `pagehide`
 *              (el navegador lo entrega aunque la página se esté cerrando).
 */

const FIELDS = [
  'scorm_version', 'lesson_status', 'score', 'lesson_location', 'suspend_data',
  'progress_percentage', 'total_time_seconds', 'session_count', 'cmi_data',
];

const pick = (snapshot) => Object.fromEntries(FIELDS.map((k) => [k, snapshot[k]]));

export function createProgressStore({ supabase, userId, courseId, preview = false }) {
  const key = `scorm-progress:${userId}:${courseId}`;

  const readLocal = () => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  };

  return {
    /**
     * Combina la fila del servidor con la copia local si esta es más reciente.
     * @returns {{row: object|null, recoveredFromLocal: boolean}}
     */
    mergeWithLocal(serverRow) {
      if (preview) return { row: serverRow, recoveredFromLocal: false };
      const local = readLocal();
      if (!local?.payload) return { row: serverRow, recoveredFromLocal: false };
      const serverTime = serverRow?.updated_at ? new Date(serverRow.updated_at).getTime() : 0;
      if (local.savedAt > serverTime) {
        return { row: { ...(serverRow || {}), ...local.payload }, recoveredFromLocal: true };
      }
      try { localStorage.removeItem(key); } catch { /* noop */ }
      return { row: serverRow, recoveredFromLocal: false };
    },

    backup(snapshot) {
      if (preview) return;
      try {
        localStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), seq: snapshot._seq ?? 0, payload: pick(snapshot) }));
      } catch {
        // Cuota llena o modo privado: seguimos solo con la nube.
      }
    },

    async save(snapshot) {
      if (preview) return;
      this.backup(snapshot);
      const { error } = await supabase
        .from('scorm_progress')
        .upsert({ user_id: userId, course_id: courseId, ...pick(snapshot) }, { onConflict: 'user_id,course_id' });
      if (error) throw error;
      // Borra la copia local solo si no hay una más nueva pendiente.
      const local = readLocal();
      if (!local || (local.seq ?? 0) <= (snapshot._seq ?? 0)) {
        try { localStorage.removeItem(key); } catch { /* noop */ }
      }
    },

    beacon(snapshot) {
      if (preview || typeof navigator === 'undefined' || !navigator.sendBeacon) return false;
      this.backup(snapshot);
      const body = new Blob([JSON.stringify({ course_id: courseId, ...pick(snapshot) })], { type: 'application/json' });
      try {
        return navigator.sendBeacon('/api/scorm/progress', body);
      } catch {
        return false;
      }
    },
  };
}
