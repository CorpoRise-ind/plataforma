/** Utilidades de presentación (compartidas por servidor y cliente). */

export const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || 'Campus Virtual';

export function cn(...classes) {
  return classes.flat().filter(Boolean).join(' ');
}

/** Estado visible para el alumno a partir del lesson_status unificado. */
export function courseState(progress) {
  const status = progress?.lesson_status;
  if (status === 'completed' || status === 'passed') return 'completed';
  if (!progress || !status || status === 'not attempted') return 'not_started';
  return 'in_progress';
}

export const STATE_LABEL = {
  not_started: 'No iniciado',
  in_progress: 'En progreso',
  completed: 'Completado',
};

export const LESSON_STATUS_LABEL = {
  'not attempted': 'No iniciado',
  incomplete: 'En progreso',
  browsed: 'Explorado',
  completed: 'Completado',
  passed: 'Aprobado',
  failed: 'Reprobado',
};

export function formatDuration(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  if (s < 60) return s ? `${s} s` : '—';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min`;
}

export function formatScore(score) {
  if (score === null || score === undefined || score === '') return '—';
  const n = Number(score);
  return Number.isFinite(n) ? `${Math.round(n * 10) / 10}` : '—';
}

export function formatBytes(bytes) {
  const b = Number(bytes) || 0;
  if (b < 1024) return `${b} B`;
  if (b < 1048576) return `${(b / 1024).toFixed(0)} KB`;
  if (b < 1073741824) return `${(b / 1048576).toFixed(1)} MB`;
  return `${(b / 1073741824).toFixed(2)} GB`;
}

const dateFmt = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', year: 'numeric' });

export function formatDate(value) {
  if (!value) return '—';
  return dateFmt.format(new Date(value));
}

export function timeAgo(value) {
  if (!value) return 'Nunca';
  const diff = (Date.now() - new Date(value).getTime()) / 1000;
  if (diff < 60) return 'hace un momento';
  if (diff < 3600) return `hace ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `hace ${Math.floor(diff / 3600)} h`;
  if (diff < 86400 * 30) return `hace ${Math.floor(diff / 86400)} d`;
  return formatDate(value);
}

export function initials(name = '') {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('') || '?'
  );
}

export function firstName(name = '') {
  return name.trim().split(/\s+/)[0] || '';
}
