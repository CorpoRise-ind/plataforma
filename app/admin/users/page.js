import { UsersManager } from '@/components/admin/UsersManager';
import { requireAdmin } from '@/lib/auth';

export const metadata = { title: 'Usuarios' };

export default async function UsersPage() {
  const { supabase } = await requireAdmin();

  const [{ data: users }, { data: courses }, { data: enrollments }, { data: progress }] = await Promise.all([
    supabase.from('profiles').select('id, email, full_name, created_at').eq('role', 'student').order('created_at', { ascending: false }),
    supabase.from('courses').select('id, title, is_open, thumbnail_url').order('title'),
    supabase.from('enrollments').select('user_id, course_id'),
    supabase.from('scorm_progress').select('user_id, course_id, progress_percentage, lesson_status, updated_at'),
  ]);

  return (
    <UsersManager users={users || []} courses={courses || []} enrollments={enrollments || []} progress={progress || []} />
  );
}
