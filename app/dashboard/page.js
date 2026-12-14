import { redirect } from 'next/navigation';
import { AppHeader } from '@/components/AppHeader';
import { StudentDashboard } from '@/components/student/StudentDashboard';
import { requireUser } from '@/lib/auth';

export const metadata = { title: 'Mis cursos' };

export default async function DashboardPage() {
  const { supabase, user, profile } = await requireUser();
  if (profile.role === 'admin') redirect('/admin');

  // RLS devuelve solo los cursos asignados al alumno o abiertos a todos.
  const [{ data: courses, error }, { data: progress }] = await Promise.all([
    supabase
      .from('courses')
      .select('id, title, description, thumbnail_url, scorm_version, is_open, created_at, enrollments(assigned_at)')
      .order('created_at', { ascending: false }),
    supabase
      .from('scorm_progress')
      .select('course_id, lesson_status, score, progress_percentage, total_time_seconds, updated_at, completed_at')
      .eq('user_id', user.id),
  ]);

  if (error) throw new Error(error.message);

  return (
    <>
      <AppHeader profile={profile} />
      <StudentDashboard userId={user.id} profile={profile} courses={courses || []} initialProgress={progress || []} />
    </>
  );
}
