'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { BookOpen, CircleCheck, CirclePlay, Clock, Library, Search } from 'lucide-react';
import { CourseCard } from '@/components/student/CourseCard';
import { CourseThumb } from '@/components/CourseThumb';
import { EmptyState } from '@/components/ui/EmptyState';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { StatCard } from '@/components/ui/StatCard';
import { buttonClasses } from '@/components/ui/Button';
import { createClient } from '@/lib/supabase/client';
import { cn, courseState, firstName } from '@/lib/format';

const FILTERS = [
  { id: 'all', label: 'Todos' },
  { id: 'in_progress', label: 'En progreso' },
  { id: 'not_started', label: 'No iniciados' },
  { id: 'completed', label: 'Completados' },
];

export function StudentDashboard({ userId, profile, courses, initialProgress }) {
  const [progressByCourse, setProgressByCourse] = useState(() =>
    Object.fromEntries(initialProgress.map((p) => [p.course_id, p])),
  );
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');

  // Tiempo real: si el alumno avanza en otro dispositivo, las tarjetas se actualizan solas.
  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`progress:${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'scorm_progress', filter: `user_id=eq.${userId}` },
        (payload) => {
          const row = payload.new;
          if (!row?.course_id) return;
          setProgressByCourse((prev) => ({ ...prev, [row.course_id]: { ...prev[row.course_id], ...row } }));
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId]);

  const items = useMemo(
    () => courses.map((c) => ({ course: c, progress: progressByCourse[c.id], state: courseState(progressByCourse[c.id]) })),
    [courses, progressByCourse],
  );

  const counts = useMemo(() => {
    const acc = { all: items.length, in_progress: 0, not_started: 0, completed: 0 };
    items.forEach((i) => { acc[i.state] += 1; });
    return acc;
  }, [items]);

  const resume = useMemo(
    () =>
      items
        .filter((i) => i.state === 'in_progress')
        .sort((a, b) => new Date(b.progress.updated_at) - new Date(a.progress.updated_at))[0],
    [items],
  );

  const visible = items.filter(
    (i) =>
      (filter === 'all' || i.state === filter) &&
      (!query || i.course.title.toLowerCase().includes(query.trim().toLowerCase())),
  );

  const avg = items.length ? Math.round(items.reduce((a, i) => a + (i.progress?.progress_percentage || 0), 0) / items.length) : 0;

  return (
    <main className="mx-auto max-w-6xl px-4 pt-6 pb-16 sm:px-6 sm:pt-10">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Hola{profile.full_name ? `, ${firstName(profile.full_name)}` : ''}</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">Este es tu espacio de aprendizaje. ¡Sigue avanzando!</p>
      </div>

      <section className="mt-6 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard icon={Library} label="Mis cursos" value={counts.all} />
        <StatCard icon={Clock} label="En progreso" value={counts.in_progress} tone="amber" />
        <StatCard icon={CircleCheck} label="Completados" value={counts.completed} tone="green" />
        <StatCard icon={BookOpen} label="Avance promedio" value={`${avg}%`} tone="slate" />
      </section>

      {resume && items.length > 1 && (
        <section className="card mt-6 flex flex-col overflow-hidden sm:flex-row">
          <CourseThumb course={resume.course} className="sm:aspect-auto sm:w-72" />
          <div className="flex flex-1 flex-col justify-center gap-3 p-5 sm:p-6">
            <p className="text-xs font-semibold tracking-wide text-brand-600 uppercase dark:text-brand-400">Continúa donde te quedaste</p>
            <h2 className="text-lg font-semibold leading-snug">{resume.course.title}</h2>
            <ProgressBar value={resume.progress.progress_percentage} showLabel />
            <Link href={`/learn/${resume.course.id}`} className={buttonClasses({ className: 'self-start' })}>
              <CirclePlay className="h-4 w-4" /> Continuar curso
            </Link>
          </div>
        </section>
      )}

      <section className="mt-10">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0" role="tablist">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={filter === f.id}
                onClick={() => setFilter(f.id)}
                className={cn(
                  'inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition',
                  filter === f.id
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-800 dark:hover:bg-slate-800',
                )}
              >
                {f.label}
                <span className="text-xs opacity-60">{counts[f.id]}</span>
              </button>
            ))}
          </div>
          <div className="relative sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar curso…"
              className="input pl-9"
              aria-label="Buscar curso"
            />
          </div>
        </div>

        {courses.length === 0 ? (
          <EmptyState
            className="mt-6"
            icon={BookOpen}
            title="Aún no tienes cursos asignados"
            description="Cuando tu administrador te asigne un curso, aparecerá aquí."
          />
        ) : visible.length === 0 ? (
          <EmptyState className="mt-6" icon={Search} title="Sin resultados" description="Prueba con otro filtro o búsqueda." />
        ) : (
          <div className="mt-6 grid gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3">
            {visible.map(({ course, progress }) => (
              <CourseCard key={course.id} course={course} progress={progress} />
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
