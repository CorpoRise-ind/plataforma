import { AnalyticsTable } from '@/components/admin/AnalyticsTable';
import { requireAdmin } from '@/lib/auth';

export const metadata = { title: 'Analíticas' };

export default async function AnalyticsPage() {
  const { supabase } = await requireAdmin();

  const [{ data: rows, error }, { data: courses }] = await Promise.all([
    supabase
      .from('learner_course_overview')
      .select('*')
      .order('last_activity_at', { ascending: false, nullsFirst: false }),
    supabase.from('courses').select('id, title').order('title'),
  ]);
  if (error) throw new Error(error.message);

  return <AnalyticsTable rows={rows || []} courses={courses || []} />;
}
