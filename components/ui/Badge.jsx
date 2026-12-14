import { CircleCheck, CircleDashed, Clock, CircleAlert } from 'lucide-react';
import { LESSON_STATUS_LABEL, STATE_LABEL, cn } from '@/lib/format';

const TONES = {
  slate: 'bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700',
  brand: 'bg-brand-50 text-brand-700 ring-brand-200 dark:bg-brand-500/10 dark:text-brand-300 dark:ring-brand-500/30',
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/30',
  amber: 'bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/30',
  red: 'bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:ring-rose-500/30',
};

export function Badge({ tone = 'slate', className, children }) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset', TONES[tone], className)}>
      {children}
    </span>
  );
}

const STATE_STYLE = {
  not_started: { tone: 'slate', Icon: CircleDashed },
  in_progress: { tone: 'amber', Icon: Clock },
  completed: { tone: 'green', Icon: CircleCheck },
};

/** Estado para el alumno: No iniciado / En progreso / Completado */
export function StateBadge({ state, className }) {
  const { tone, Icon } = STATE_STYLE[state] || STATE_STYLE.not_started;
  return (
    <Badge tone={tone} className={className}>
      <Icon className="h-3.5 w-3.5" />
      {STATE_LABEL[state]}
    </Badge>
  );
}

const LESSON_TONE = {
  'not attempted': 'slate',
  incomplete: 'amber',
  browsed: 'amber',
  completed: 'green',
  passed: 'green',
  failed: 'red',
};

/** Estado SCORM detallado (analíticas del admin) */
export function LessonStatusBadge({ status }) {
  const s = status || 'not attempted';
  return (
    <Badge tone={LESSON_TONE[s] || 'slate'}>
      {s === 'failed' && <CircleAlert className="h-3.5 w-3.5" />}
      {LESSON_STATUS_LABEL[s] || s}
    </Badge>
  );
}
