'use client';

import { useEffect, useState } from 'react';
import { ImagePlus, X } from 'lucide-react';
import { CourseThumb } from '@/components/CourseThumb';
import { validateThumbnail } from '@/lib/courses';
import { toast } from '@/components/ui/Toaster';

/** Selector de portada con vista previa. value: File | null, currentUrl: string | null */
export function CoverPicker({ value, currentUrl, onChange, onRemoveCurrent, seed }) {
  const [preview, setPreview] = useState(null);

  useEffect(() => {
    if (!value) {
      setPreview(null);
      return undefined;
    }
    const url = URL.createObjectURL(value);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [value]);

  const shown = preview || currentUrl;

  const pick = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const err = validateThumbnail(file);
    if (err) return toast.error(err);
    onChange(file);
  };

  return (
    <div className="flex items-center gap-4">
      <CourseThumb course={{ id: seed, thumbnail_url: shown }} className="w-36 shrink-0 rounded-xl" />
      <div className="flex flex-col gap-2">
        <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl border border-slate-300 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
          <ImagePlus className="h-4 w-4" />
          {shown ? 'Cambiar portada' : 'Subir portada'}
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" className="sr-only" onChange={pick} />
        </label>
        {shown && (
          <button
            type="button"
            onClick={() => (value ? onChange(null) : onRemoveCurrent?.())}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-rose-600"
          >
            <X className="h-3.5 w-3.5" /> Quitar
          </button>
        )}
        <p className="text-xs text-slate-400">16:9 recomendado · máx. 5 MB</p>
      </div>
    </div>
  );
}
