'use client';

import { useRef, useState } from 'react';
import { CloudUpload, FileArchive, LoaderCircle, TriangleAlert } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { Switch } from '@/components/ui/Switch';
import { toast } from '@/components/ui/Toaster';
import { CoverPicker } from '@/components/admin/CoverPicker';
import { removeThumbnails, uploadThumbnail } from '@/lib/courses';
import { deleteStorageFolder, inspectScormZip, uploadScormPackage } from '@/lib/scorm/uploader';
import { SCORM_BUCKET } from '@/lib/supabase/env';
import { createClient } from '@/lib/supabase/client';
import { cn, formatBytes } from '@/lib/format';

/**
 * Flujo: elegir ZIP → JSZip lo inspecciona (imsmanifest.xml) → el admin revisa
 * título/portada → se suben los archivos a Storage → se crea la fila en `courses`.
 */
export function UploadCourseModal({ open, onClose, onUploaded }) {
  const [step, setStep] = useState('pick'); // pick | inspecting | review | uploading
  const [dragOver, setDragOver] = useState(false);
  const [inspected, setInspected] = useState(null);
  const [form, setForm] = useState({ title: '', description: '', is_open: false });
  const [cover, setCover] = useState(null);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState('');
  const abortRef = useRef(null);
  // Id del curso = carpeta en Storage. Uno nuevo por cada intento de subida.
  const [courseId, setCourseId] = useState('');

  const reset = () => {
    setStep('pick');
    setInspected(null);
    setForm({ title: '', description: '', is_open: false });
    setCover(null);
    setProgress(null);
    setError('');
    setCourseId('');
  };

  const close = () => {
    if (step === 'uploading') return;
    reset();
    onClose();
  };

  const handleFile = async (file) => {
    if (!file) return;
    setError('');
    setStep('inspecting');
    try {
      const result = await inspectScormZip(file);
      setInspected(result);
      setCourseId(crypto.randomUUID());
      setForm((f) => ({ ...f, title: result.manifest.title || file.name.replace(/\.zip$/i, '') }));
      setStep('review');
    } catch (e) {
      setError(e.message);
      setStep('pick');
    }
  };

  const upload = async () => {
    if (!form.title.trim()) return setError('Escribe un título para el curso.');
    const supabase = createClient();
    const id = courseId;
    const controller = new AbortController();
    abortRef.current = controller;
    setError('');
    setStep('uploading');
    setProgress({ done: 0, total: inspected.files.length, bytes: 0, totalBytes: inspected.totalSize });

    try {
      await uploadScormPackage({
        supabase,
        courseId: id,
        inspected,
        signal: controller.signal,
        onProgress: setProgress,
      });

      let thumbnail_url = null;
      if (cover) thumbnail_url = await uploadThumbnail(supabase, id, cover);

      const { manifest } = inspected;
      const { error: insertError } = await supabase.from('courses').insert({
        id,
        title: form.title.trim(),
        description: form.description.trim(),
        is_open: form.is_open,
        thumbnail_url,
        entry_point_url: manifest.entryPoint,
        scorm_version: manifest.version,
        mastery_score: manifest.masteryScore,
        package_size: inspected.totalSize,
        file_count: inspected.files.length,
      });
      if (insertError) throw insertError;

      toast.success(`"${form.title.trim()}" se publicó correctamente.`);
      reset();
      onUploaded();
    } catch (e) {
      const cancelled = e?.name === 'AbortError';
      setError(cancelled ? 'Subida cancelada.' : e.message || 'No se pudo subir el curso.');
      setStep('review');
      // Limpieza: no dejar archivos huérfanos en Storage; el reintento usa otro id.
      deleteStorageFolder(supabase, SCORM_BUCKET, id).catch(() => {});
      removeThumbnails(supabase, id).catch(() => {});
      setCourseId(crypto.randomUUID());
    } finally {
      abortRef.current = null;
    }
  };

  const m = inspected?.manifest;
  const pct = progress ? Math.round((progress.bytes / Math.max(progress.totalBytes, 1)) * 100) : 0;

  return (
    <Modal
      open={open}
      onClose={close}
      dismissible={step !== 'uploading'}
      size="lg"
      title="Subir curso SCORM"
      description="ZIP exportado desde Articulate Rise 360 (Publicar → LMS → SCORM 1.2 o 2004)."
      footer={
        step === 'review' ? (
          <>
            <Button variant="secondary" onClick={reset}>
              Elegir otro archivo
            </Button>
            <Button onClick={upload}>
              <CloudUpload className="h-4 w-4" /> Subir y publicar
            </Button>
          </>
        ) : step === 'uploading' ? (
          <Button variant="secondary" onClick={() => abortRef.current?.abort()}>
            Cancelar subida
          </Button>
        ) : null
      }
    >
      {error && (
        <div className="mb-4 flex gap-2.5 rounded-xl bg-rose-50 px-3.5 py-3 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300" role="alert">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {(step === 'pick' || step === 'inspecting') && (
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            handleFile(e.dataTransfer.files?.[0]);
          }}
          className={cn(
            'flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-12 text-center transition',
            dragOver
              ? 'border-brand-500 bg-brand-50 dark:bg-brand-500/10'
              : 'border-slate-300 hover:border-brand-400 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/50',
          )}
        >
          {step === 'inspecting' ? (
            <>
              <LoaderCircle className="h-10 w-10 animate-spin text-brand-600" />
              <p className="mt-3 text-sm font-medium">Leyendo el paquete y el imsmanifest.xml…</p>
            </>
          ) : (
            <>
              <div className="grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-brand-600 dark:bg-brand-500/10">
                <FileArchive className="h-7 w-7" />
              </div>
              <p className="mt-4 text-sm font-semibold">Arrastra aquí tu archivo .zip</p>
              <p className="mt-1 text-xs text-slate-500">o haz clic para seleccionarlo</p>
              <p className="mt-4 text-xs text-slate-400">Máximo 50 MB por archivo interno (plan gratuito de Supabase)</p>
            </>
          )}
          <input
            type="file"
            accept=".zip,application/zip,application/x-zip-compressed"
            className="sr-only"
            disabled={step === 'inspecting'}
            onChange={(e) => {
              handleFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
      )}

      {step === 'review' && m && (
        <div className="space-y-5">
          <div className="flex items-start gap-3 rounded-xl bg-slate-50 p-4 dark:bg-slate-800/50">
            <FileArchive className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" />
            <div className="min-w-0 flex-1 text-sm">
              <p className="truncate font-semibold">{inspected.fileName}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Badge tone="brand">SCORM {m.version}</Badge>
                <Badge>{inspected.files.length} archivos</Badge>
                <Badge>{formatBytes(inspected.totalSize)}</Badge>
              </div>
              <p className="mt-2 truncate text-xs text-slate-500">
                Punto de entrada: <code className="font-mono">{m.entryPoint}</code>
              </p>
            </div>
          </div>

          <Field label="Título del curso" htmlFor="course_title">
            <input
              id="course_title"
              className="input"
              value={form.title}
              maxLength={200}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            />
          </Field>
          <Field label="Descripción" htmlFor="course_description" hint="Se muestra en la tarjeta del curso.">
            <textarea
              id="course_description"
              className="input min-h-24 resize-y"
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="¿De qué trata este curso?"
            />
          </Field>
          <Field label="Portada (opcional)">
            <CoverPicker value={cover} onChange={setCover} seed={courseId} />
          </Field>
          <Switch
            id="course_open"
            checked={form.is_open}
            onChange={(is_open) => setForm((f) => ({ ...f, is_open }))}
            label="Disponible para todos los estudiantes"
            description="Si lo desactivas, solo lo verán los estudiantes a quienes se lo asignes."
          />
        </div>
      )}

      {step === 'uploading' && progress && (
        <div className="py-6">
          <div className="mx-auto mb-5 grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-brand-600 dark:bg-brand-500/10">
            <CloudUpload className="h-7 w-7 animate-pulse" />
          </div>
          <p className="text-center text-sm font-semibold">Subiendo curso… no cierres esta ventana</p>
          <ProgressBar value={pct} size="lg" showLabel className="mt-5" />
          <p className="mt-2 text-center text-xs text-slate-500 tabular-nums">
            {progress.done} de {progress.total} archivos · {formatBytes(progress.bytes)} de {formatBytes(progress.totalBytes)}
          </p>
          {progress.file && <p className="mt-1 truncate text-center font-mono text-[11px] text-slate-400">{progress.file}</p>}
        </div>
      )}
    </Modal>
  );
}
