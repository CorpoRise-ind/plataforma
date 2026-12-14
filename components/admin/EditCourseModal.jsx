'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Switch } from '@/components/ui/Switch';
import { toast } from '@/components/ui/Toaster';
import { CoverPicker } from '@/components/admin/CoverPicker';
import { removeThumbnails, uploadThumbnail } from '@/lib/courses';
import { createClient } from '@/lib/supabase/client';

export function EditCourseModal({ course, onClose, onSaved }) {
  const [form, setForm] = useState({ title: course.title, description: course.description || '', is_open: course.is_open });
  const [cover, setCover] = useState(null);
  const [removeCover, setRemoveCover] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    if (!form.title.trim()) return setError('El título es obligatorio.');
    setLoading(true);
    setError('');
    const supabase = createClient();
    try {
      const changes = {
        title: form.title.trim(),
        description: form.description.trim(),
        is_open: form.is_open,
      };
      if (cover) {
        changes.thumbnail_url = await uploadThumbnail(supabase, course.id, cover);
      } else if (removeCover && course.thumbnail_url) {
        await removeThumbnails(supabase, course.id);
        changes.thumbnail_url = null;
      }
      const { error: updateError } = await supabase.from('courses').update(changes).eq('id', course.id);
      if (updateError) throw updateError;
      toast.success('Curso actualizado.');
      onSaved();
    } catch (e) {
      setError(e.message || 'No se pudo guardar.');
      setLoading(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Editar curso"
      size="lg"
      dismissible={!loading}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            Cancelar
          </Button>
          <Button onClick={save} loading={loading}>
            Guardar cambios
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <Field label="Título" htmlFor="edit_title">
          <input
            id="edit_title"
            className="input"
            maxLength={200}
            value={form.title}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
          />
        </Field>
        <Field label="Descripción" htmlFor="edit_description">
          <textarea
            id="edit_description"
            className="input min-h-24 resize-y"
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
          />
        </Field>
        <Field label="Portada">
          <CoverPicker
            value={cover}
            currentUrl={removeCover ? null : course.thumbnail_url}
            onChange={(file) => {
              setCover(file);
              if (file) setRemoveCover(false);
            }}
            onRemoveCurrent={() => setRemoveCover(true)}
            seed={course.id}
          />
        </Field>
        <Switch
          id="edit_open"
          checked={form.is_open}
          onChange={(is_open) => setForm((f) => ({ ...f, is_open }))}
          label="Disponible para todos los estudiantes"
          description="Si lo desactivas, solo lo verán los estudiantes asignados."
        />
        <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500 dark:bg-slate-800/50">
          SCORM {course.scorm_version} · Punto de entrada: <code className="font-mono">{course.entry_point_url}</code>
          <br />
          Para actualizar el contenido, sube el nuevo ZIP como un curso nuevo y elimina este (el progreso de Rise depende de la estructura del paquete).
        </p>
        {error && <p className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">{error}</p>}
      </div>
    </Modal>
  );
}
