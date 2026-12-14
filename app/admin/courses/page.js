import { CoursesManager } from '@/components/admin/CoursesManager';
import { requireAdmin } from '@/lib/auth';

export const metadata = { title: 'Cursos' };

export default async function CoursesPage() {
  const { supabase } = await requireAdmin();

  const [{ data: courses }, { data: overview }] = await Promise.all([
    supabase.from('courses').select('*').order('created_at', { ascending: false }),
    supabase.from('learner_course_overview').select('course_id, lesson_status, assigned_at'),
  ]);

  const stats = {};
  for (const row of overview || []) {
    const s = (stats[row.course_id] ||= { learners: 0, completed: 0 });
    s.learners += 1;
    if (row.lesson_status === 'completed' || row.lesson_status === 'passed') s.completed += 1;
  }

  return <CoursesManager courses={courses || []} stats={stats} />;
}
