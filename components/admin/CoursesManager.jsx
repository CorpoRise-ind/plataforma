'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CircleCheck, CloudUpload, Eye, Globe, Library, Lock, Pencil, Trash2, Users } from 'lucide-react';
import { CourseThumb } from '@/components/CourseThumb';
import { PageHeader } from '@/components/admin/PageHeader';
import { UploadCourseModal } from '@/components/admin/UploadCourseModal';
import { EditCourseModal } from '@/components/admin/EditCourseModal';
import { Badge } from '@/components/ui/Badge';
import { Button, buttonClasses } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ConfirmDialog } from '@/components/ui/Modal';
import { toast } from '@/components/ui/Toaster';
import { deleteCourse } from '@/lib/courses';
import { createClient } from '@/lib/supabase/client';
import { formatBytes, formatDate } from '@/lib/format';

export function CoursesManager({ courses, stats }) {
  const router = useRouter();
  const [uploading, setUploading] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const confirmDelete = async () => {
    setDeleteLoading(true);
    try {
      await deleteCourse(createClient(), deleting.id);
      toast.success(`"${deleting.title}" fue eliminado.`);
      setDeleting(null);
      router.refresh();
    } catch (e) {
      toast.error(e.message || 'No se pudo eliminar el curso.');
    } finally {
      setDeleteLoading(false);
    }
  };

  const uploadButton = (
    <Button onClick={() => setUploading(true)}>
      <CloudUpload className="h-4 w-4" /> Subir curso SCORM
    </Button>
  );

  return (
    <>
      <PageHeader
        title="Cursos"
        description="Sube paquetes SCORM de Articulate Rise, edita su información y controla su visibilidad."
        actions={uploadButton}
      />

      {courses.length === 0 ? (
        <EmptyState
          icon={Library}
          title="Aún no hay cursos"
          description="Exporta tu curso en Rise como SCORM 1.2 o 2004 y súbelo aquí en formato .zip."
          action={uploadButton}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 sm:gap-6 xl:grid-cols-3">
          {courses.map((course) => {
            const s = stats[course.id] || { learners: 0, completed: 0 };
            return (
              <article key={course.id} className="card flex flex-col overflow-hidden">
                <CourseThumb course={course}>
                  <div className="absolute top-3 left-3 flex gap-1.5">
                    <Badge tone="brand" className="bg-white/90 shadow-sm dark:bg-slate-900/90">SCORM {course.scorm_version}</Badge>
                    {course.is_open ? (
                      <Badge tone="green" className="bg-white/90 shadow-sm dark:bg-slate-900/90">
                        <Globe className="h-3.5 w-3.5" /> Abierto
                      </Badge>
                    ) : (
                      <Badge className="bg-white/90 shadow-sm dark:bg-slate-900/90">
                        <Lock className="h-3.5 w-3.5" /> Por asignación
                      </Badge>
                    )}
                  </div>
                </CourseThumb>
                <div className="flex flex-1 flex-col p-4 sm:p-5">
                  <h3 className="line-clamp-2 font-semibold leading-snug">{course.title}</h3>
                  {course.description && <p className="mt-1 line-clamp-2 text-sm text-slate-500 dark:text-slate-400">{course.description}</p>}
                  <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                    <div className="rounded-xl bg-slate-50 p-2.5 dark:bg-slate-800/60">
                      <dt className="flex items-center gap-1 text-xs text-slate-500">
                        <Users className="h-3.5 w-3.5" /> Estudiantes
                      </dt>
                      <dd className="font-semibold tabular-nums">{s.learners}</dd>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-2.5 dark:bg-slate-800/60">
                      <dt className="flex items-center gap-1 text-xs text-slate-500">
                        <CircleCheck className="h-3.5 w-3.5" /> Completados
                      </dt>
                      <dd className="font-semibold tabular-nums">{s.completed}</dd>
                    </div>
                  </dl>
                  <p className="mt-3 text-xs text-slate-400">
                    {course.file_count} archivos · {formatBytes(course.package_size)} · {formatDate(course.created_at)}
                  </p>
                  <div className="mt-auto flex gap-2 pt-4">
                    <Link href={`/learn/${course.id}`} className={buttonClasses({ variant: 'secondary', size: 'sm', className: 'flex-1' })}>
                      <Eye className="h-3.5 w-3.5" /> Vista previa
                    </Link>
                    <Button variant="secondary" size="sm" className="flex-1" onClick={() => setEditing(course)}>
                      <Pencil className="h-3.5 w-3.5" /> Editar
                    </Button>
                    <Button variant="danger-ghost" size="sm" onClick={() => setDeleting(course)} aria-label={`Eliminar ${course.title}`}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <UploadCourseModal
        open={uploading}
        onClose={() => setUploading(false)}
        onUploaded={() => {
          setUploading(false);
          router.refresh();
        }}
      />
      {editing && (
        <EditCourseModal
          course={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            router.refresh();
          }}
        />
      )}
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={confirmDelete}
        loading={deleteLoading}
        title="Eliminar curso"
        confirmLabel="Eliminar curso"
        message={
          <>
            Se eliminarán los archivos de <b>{deleting?.title}</b>, sus asignaciones y el progreso de todos los estudiantes.
            Esta acción no se puede deshacer.
          </>
        }
      />
    </>
  );
}
