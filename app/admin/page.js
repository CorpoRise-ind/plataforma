import Link from 'next/link';
import { Activity, CircleCheck, Library, Trophy, Users } from 'lucide-react';
import { PageHeader } from '@/components/admin/PageHeader';
import { Avatar } from '@/components/ui/Avatar';
import { LessonStatusBadge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { StatCard } from '@/components/ui/StatCard';
import { requireAdmin } from '@/lib/auth';
import { formatScore, timeAgo } from '@/lib/format';

export const metadata = { title: 'Resumen' };

const isDone = (s) => s === 'completed' || s === 'passed';

export default async function AdminHome() {
  const { supabase } = await requireAdmin();

  const [{ count: students }, { data: courses }, { data: rows }] = await Promise.all([
    supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'student'),
    supabase.from('courses').select('id, title').order('created_at', { ascending: false }),
    supabase.from('learner_course_overview').select('*'),
  ]);

  const all = rows || [];
  const completed = all.filter((r) => isDone(r.lesson_status)).length;
  const scored = all.filter((r) => r.score !== null);
  const avgScore = scored.length ? scored.reduce((a, r) => a + Number(r.score), 0) / scored.length : null;
  const completionRate = all.length ? Math.round((completed / all.length) * 100) : 0;

  const perCourse = (courses || []).map((c) => {
    const list = all.filter((r) => r.course_id === c.id);
    const done = list.filter((r) => isDone(r.lesson_status)).length;
    const avg = list.length ? Math.round(list.reduce((a, r) => a + r.progress_percentage, 0) / list.length) : 0;
    return { ...c, learners: list.length, done, avg };
  });

  const recent = all
    .filter((r) => r.last_activity_at)
    .sort((a, b) => new Date(b.last_activity_at) - new Date(a.last_activity_at))
    .slice(0, 8);

  return (
    <>
      <PageHeader title="Resumen" description="Vista general de la actividad de tu plataforma." />

      <section className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard icon={Users} label="Estudiantes" value={students ?? 0} />
        <StatCard icon={Library} label="Cursos" value={courses?.length ?? 0} tone="slate" />
        <StatCard icon={CircleCheck} label="Tasa de finalización" value={`${completionRate}%`} hint={`${completed} de ${all.length} asignaciones`} tone="green" />
        <StatCard icon={Trophy} label="Calificación promedio" value={avgScore === null ? '—' : formatScore(avgScore)} tone="amber" />
      </section>

      <div className="mt-6 grid gap-6 xl:grid-cols-5">
        <section className="card p-5 xl:col-span-3">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-semibold">Avance por curso</h2>
            <Link href="/admin/analytics" className="text-sm font-medium text-brand-600 hover:underline dark:text-brand-400">
              Ver analíticas
            </Link>
          </div>
          {perCourse.length === 0 ? (
            <EmptyState icon={Library} title="Sin cursos" description="Sube tu primer paquete SCORM en la sección Cursos." className="border-0 shadow-none" />
          ) : (
            <ul className="space-y-4">
              {perCourse.map((c) => (
                <li key={c.id}>
                  <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
                    <span className="truncate font-medium">{c.title}</span>
                    <span className="shrink-0 text-xs text-slate-500">
                      {c.done}/{c.learners} completados
                    </span>
                  </div>
                  <ProgressBar value={c.avg} showLabel />
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card p-5 xl:col-span-2">
          <h2 className="mb-4 flex items-center gap-2 font-semibold">
            <Activity className="h-4 w-4 text-brand-600" /> Actividad reciente
          </h2>
          {recent.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">Todavía no hay actividad.</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {recent.map((r) => (
                <li key={`${r.user_id}-${r.course_id}`} className="flex items-center gap-3 py-3">
                  <Avatar name={r.full_name || r.email} className="h-8 w-8" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{r.full_name || r.email}</p>
                    <p className="truncate text-xs text-slate-500">{r.course_title}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <LessonStatusBadge status={r.lesson_status} />
                    <span className="text-[11px] text-slate-400">{timeAgo(r.last_activity_at)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
