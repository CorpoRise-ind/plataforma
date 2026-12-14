import { BookOpen } from 'lucide-react';
import { cn } from '@/lib/format';

const GRADIENTS = [
  'from-brand-500 to-violet-600',
  'from-sky-500 to-brand-600',
  'from-emerald-500 to-teal-600',
  'from-amber-500 to-orange-600',
  'from-rose-500 to-pink-600',
  'from-violet-500 to-fuchsia-600',
];

/** Portada del curso o un degradado determinista si no tiene imagen. */
export function CourseThumb({ course, className, children }) {
  const seed = [...(course?.id || course?.title || 'x')].reduce((a, c) => a + c.charCodeAt(0), 0);
  return (
    <div className={cn('relative aspect-[16/9] overflow-hidden bg-slate-100 dark:bg-slate-800', className)}>
      {course?.thumbnail_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={course.thumbnail_url} alt="" loading="lazy" className="h-full w-full object-cover" />
      ) : (
        <div className={cn('flex h-full w-full items-center justify-center bg-gradient-to-br', GRADIENTS[seed % GRADIENTS.length])}>
          <BookOpen className="h-10 w-10 text-white/80" />
        </div>
      )}
      {children}
    </div>
  );
}
