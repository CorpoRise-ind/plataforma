'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChartColumn, Download, RotateCcw, Search } from 'lucide-react';
import { PageHeader } from '@/components/admin/PageHeader';
import { Avatar } from '@/components/ui/Avatar';
import { LessonStatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ConfirmDialog } from '@/components/ui/Modal';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { toast } from '@/components/ui/Toaster';
import { createClient } from '@/lib/supabase/client';
import { LESSON_STATUS_LABEL, courseState, formatDuration, formatScore, timeAgo } from '@/lib/format';

const STATUS_FILTERS = [
  { id: 'all', label: 'Todos los estados' },
  { id: 'not_started', label: 'No iniciado' },
  { id: 'in_progress', label: 'En progreso' },
  { id: 'completed', label: 'Completado' },
  { id: 'failed', label: 'Reprobado' },
];

function toCsv(rows) {
  const header = ['Estudiante', 'Correo', 'Curso', 'Estado', 'Avance %', 'Calificación', 'Tiempo (min)', 'Sesiones', 'Asignado', 'Última actividad', 'Completado'];
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = rows.map((r) =>
    [
      r.full_name,
      r.email,
      r.course_title,
      LESSON_STATUS_LABEL[r.lesson_status] || r.lesson_status,
      r.progress_percentage,
      r.score ?? '',
      Math.round((r.total_time_seconds || 0) / 60),
      r.session_count,
      r.assigned_at ? new Date(r.assigned_at).toISOString() : '',
      r.last_activity_at ? new Date(r.last_activity_at).toISOString() : '',
      r.completed_at ? new Date(r.completed_at).toISOString() : '',
    ]
      .map(esc)
      .join(','),
  );
  return `﻿${[header.join(','), ...lines].join('\n')}`;
}

export function AnalyticsTable({ rows, courses }) {
  const router = useRouter();
  const [course, setCourse] = useState('all');
  const [status, setStatus] = useState('all');
  const [query, setQuery] = useState('');
  const [resetting, setResetting] = useState(null);
  const [resetLoading, setResetLoading] = useState(false);
  const [live, setLive] = useState(false);
  const refreshTimer = useRef(null);

  // En vivo: cualquier avance de un estudiante refresca la tabla.
  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel('admin-progress')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'scorm_progress' }, () => {
        clearTimeout(refreshTimer.current);
        refreshTimer.current = setTimeout(() => router.refresh(), 1500);
      })
      .subscribe((state) => setLive(state === 'SUBSCRIBED'));
    return () => {
      clearTimeout(refreshTimer.current);
      supabase.removeChannel(channel);
    };
  }, [router]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (course !== 'all' && r.course_id !== course) return false;
      if (status === 'failed' && r.lesson_status !== 'failed') return false;
      if (status !== 'all' && status !== 'failed' && courseState(r) !== status) return false;
      if (q && !`${r.full_name} ${r.email}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [rows, course, status, query]);

  const summary = useMemo(() => {
    const done = filtered.filter((r) => courseState(r) === 'completed').length;
    const scored = filtered.filter((r) => r.score !== null);
    const avgProgress = filtered.length ? Math.round(filtered.reduce((a, r) => a + r.progress_percentage, 0) / filtered.length) : 0;
    return {
      done,
      avgProgress,
      avgScore: scored.length ? scored.reduce((a, r) => a + Number(r.score), 0) / scored.length : null,
    };
  }, [filtered]);

  const exportCsv = () => {
    const blob = new Blob([toCsv(filtered)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `analiticas-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const confirmReset = async () => {
    setResetLoading(true);
    const { error } = await createClient()
      .from('scorm_progress')
      .delete()
      .eq('user_id', resetting.user_id)
      .eq('course_id', resetting.course_id);
    setResetLoading(false);
    if (error) return toast.error(error.message);
    toast.success('Progreso reiniciado.');
    setResetting(null);
    router.refresh();
  };

  return (
    <>
      <PageHeader
        title="Analíticas"
        description="Avance y calificación de cada estudiante por curso."
        actions={
          <>
            <span className="inline-flex items-center gap-2 self-center text-xs font-medium text-slate-500">
              <span className={`h-2 w-2 rounded-full ${live ? 'animate-pulse bg-emerald-500' : 'bg-slate-300'}`} />
              {live ? 'En vivo' : 'Conectando…'}
            </span>
            <Button variant="secondary" onClick={exportCsv} disabled={!filtered.length}>
              <Download className="h-4 w-4" /> Exportar CSV
            </Button>
          </>
        }
      />

      <div className="card mb-4 grid gap-3 p-3 sm:grid-cols-3 sm:p-4">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input type="search" className="input pl-9" placeholder="Buscar estudiante…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <select className="input" value={course} onChange={(e) => setCourse(e.target.value)} aria-label="Filtrar por curso">
          <option value="all">Todos los cursos</option>
          {courses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
        <select className="input" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filtrar por estado">
          {STATUS_FILTERS.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </div>

      <div className="mb-4 flex flex-wrap gap-x-6 gap-y-1 px-1 text-sm text-slate-500 dark:text-slate-400">
        <span>
          <b className="text-slate-900 dark:text-white">{filtered.length}</b> asignaciones
        </span>
        <span>
          <b className="text-slate-900 dark:text-white">{summary.done}</b> completadas
        </span>
        <span>
          Avance promedio <b className="text-slate-900 dark:text-white">{summary.avgProgress}%</b>
        </span>
        <span>
          Calificación promedio <b className="text-slate-900 dark:text-white">{summary.avgScore === null ? '—' : formatScore(summary.avgScore)}</b>
        </span>
      </div>

      {rows.length === 0 ? (
        <EmptyState icon={ChartColumn} title="Sin datos todavía" description="Asigna cursos a tus estudiantes y aquí verás su avance en tiempo real." />
      ) : (
        <div className="card overflow-hidden">
          {/* Escritorio */}
          <div className="hidden overflow-x-auto lg:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/60 text-xs font-semibold tracking-wide text-slate-500 uppercase dark:border-slate-800 dark:bg-slate-800/30">
                <tr>
                  <th className="px-5 py-3">Estudiante</th>
                  <th className="px-4 py-3">Curso</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-4 py-3">Avance</th>
                  <th className="px-4 py-3 text-right">Calif.</th>
                  <th className="px-4 py-3 text-right">Tiempo</th>
                  <th className="px-4 py-3 whitespace-nowrap">Última actividad</th>
                  <th className="py-3 pr-4" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((r) => (
                  <tr key={`${r.user_id}-${r.course_id}`} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar name={r.full_name || r.email} className="h-8 w-8" />
                        <div className="min-w-0">
                          <p className="truncate font-medium">{r.full_name}</p>
                          <p className="truncate text-xs text-slate-500">{r.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="max-w-48 truncate px-4 py-3 2xl:max-w-64" title={r.course_title}>{r.course_title}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <LessonStatusBadge status={r.lesson_status} />
                    </td>
                    <td className="px-4 py-3">
                      <ProgressBar value={r.progress_percentage} size="sm" showLabel className="w-32 2xl:w-40" />
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatScore(r.score)}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap text-slate-500 tabular-nums">{formatDuration(r.total_time_seconds)}</td>
                    <td className="px-4 py-3 whitespace-nowrap text-slate-500">{timeAgo(r.last_activity_at)}</td>
                    <td className="py-3 pr-4 text-right">
                      {r.last_activity_at && (
                        <Button variant="ghost" size="sm" onClick={() => setResetting(r)} title="Reiniciar progreso" aria-label="Reiniciar progreso">
                          <RotateCcw className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Móvil / tablet */}
          <ul className="divide-y divide-slate-100 lg:hidden dark:divide-slate-800">
            {filtered.map((r) => (
              <li key={`${r.user_id}-${r.course_id}`} className="p-4">
                <div className="flex items-start gap-3">
                  <Avatar name={r.full_name || r.email} className="h-8 w-8" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{r.full_name}</p>
                    <p className="truncate text-xs text-slate-500">{r.course_title}</p>
                  </div>
                  <LessonStatusBadge status={r.lesson_status} />
                </div>
                <ProgressBar value={r.progress_percentage} size="sm" showLabel className="mt-3" />
                <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                  <span>
                    Calif. <b className="text-slate-700 dark:text-slate-200">{formatScore(r.score)}</b> · {formatDuration(r.total_time_seconds)} ·{' '}
                    {timeAgo(r.last_activity_at)}
                  </span>
                  {r.last_activity_at && (
                    <button type="button" onClick={() => setResetting(r)} className="font-medium text-slate-500 hover:text-rose-600">
                      Reiniciar
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {filtered.length === 0 && <p className="p-8 text-center text-sm text-slate-500">Sin resultados con estos filtros.</p>}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(resetting)}
        onClose={() => setResetting(null)}
        onConfirm={confirmReset}
        loading={resetLoading}
        title="Reiniciar progreso"
        confirmLabel="Reiniciar"
        message={
          <>
            Se borrará el avance de <b>{resetting?.full_name}</b> en <b>{resetting?.course_title}</b> (estado, calificación y
            punto de reanudación). La próxima vez empezará desde el inicio.
          </>
        }
      />
    </>
  );
}
