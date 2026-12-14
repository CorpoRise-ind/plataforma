import { notFound } from 'next/navigation';
import { ScormPlayer } from '@/components/scorm/ScormPlayer';
import { requireUser } from '@/lib/auth';
import { UUID_RE } from '@/lib/validation';

export const metadata = { title: 'Curso' };

export default async function LearnPage({ params }) {
  const { courseId } = await params;
  if (!UUID_RE.test(courseId)) notFound();

  const { supabase, user, profile } = await requireUser();

  // RLS: si el curso no está asignado (ni abierto), no se devuelve → 404.
  const { data: course } = await supabase
    .from('courses')
    .select('id, title, entry_point_url, scorm_version, mastery_score')
    .eq('id', courseId)
    .maybeSingle();
  if (!course) notFound();

  // El admin abre los cursos en "vista previa": no genera progreso.
  const preview = profile.role === 'admin';

  let progress = null;
  if (!preview) {
    const { data } = await supabase
      .from('scorm_progress')
      .select('*')
      .eq('user_id', user.id)
      .eq('course_id', courseId)
      .maybeSingle();
    progress = data;
  }

  return (
    <ScormPlayer
      course={course}
      userId={user.id}
      learnerName={profile.full_name || profile.email}
      initialProgress={progress}
      preview={preview}
      backHref={preview ? '/admin/courses' : '/dashboard'}
    />
  );
}
