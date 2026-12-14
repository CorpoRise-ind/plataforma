import Link from 'next/link';
import { CirclePlay, Clock, RotateCcw, Trophy } from 'lucide-react';
import { CourseThumb } from '@/components/CourseThumb';
import { StateBadge } from '@/components/ui/Badge';
import { buttonClasses } from '@/components/ui/Button';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { courseState, formatDuration, formatScore, timeAgo } from '@/lib/format';

const CTA = {
  not_started: { label: 'Comenzar', Icon: CirclePlay, variant: 'primary' },
  in_progress: { label: 'Continuar', Icon: CirclePlay, variant: 'primary' },
  completed: { label: 'Repasar', Icon: RotateCcw, variant: 'secondary' },
};

export function CourseCard({ course, progress }) {
  const state = courseState(progress);
  const pct = progress?.progress_percentage ?? 0;
  const { label, Icon, variant } = CTA[state];

  return (
    <article className="card group flex flex-col overflow-hidden transition hover:-translate-y-0.5 hover:shadow-md">
      <Link href={`/learn/${course.id}`} tabIndex={-1} aria-hidden>
        <CourseThumb course={course} className="transition duration-300 group-hover:scale-[1.02]">
          <StateBadge state={state} className="absolute top-3 left-3 shadow-sm" />
        </CourseThumb>
      </Link>
      <div className="flex flex-1 flex-col p-4 sm:p-5">
        <h3 className="line-clamp-2 text-base font-semibold leading-snug">{course.title}</h3>
        {course.description && (
          <p className="mt-1.5 line-clamp-2 text-sm text-slate-500 dark:text-slate-400">{course.description}</p>
        )}

        <div className="mt-auto pt-5">
          <div className="mb-1.5 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Avance</span>
            <span className="font-semibold tabular-nums text-slate-700 dark:text-slate-200">{pct}%</span>
          </div>
          <ProgressBar value={pct} />
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
            {progress?.score != null && (
              <span className="inline-flex items-center gap-1">
                <Trophy className="h-3.5 w-3.5" /> Calificación: <b className="text-slate-700 dark:text-slate-200">{formatScore(progress.score)}</b>
              </span>
            )}
            {progress?.total_time_seconds > 0 && (
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" /> {formatDuration(progress.total_time_seconds)}
              </span>
            )}
            {progress?.updated_at && <span>{timeAgo(progress.updated_at)}</span>}
          </div>
          <Link href={`/learn/${course.id}`} className={buttonClasses({ variant, className: 'mt-4 w-full' })}>
            <Icon className="h-4 w-4" />
            {label}
          </Link>
        </div>
      </div>
    </article>
  );
}
