'use client';

import { SCORM_BUCKET, THUMBNAIL_BUCKET } from '@/lib/supabase/env';
import { deleteStorageFolder, listAllObjects } from '@/lib/scorm/uploader';

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif'];
export const MAX_THUMBNAIL_BYTES = 5 * 1024 * 1024;

export function validateThumbnail(file) {
  if (!file) return null;
  if (!IMAGE_TYPES.includes(file.type)) return 'La portada debe ser PNG, JPG, WEBP, GIF o AVIF.';
  if (file.size > MAX_THUMBNAIL_BYTES) return 'La portada no puede pesar más de 5 MB.';
  return null;
}

/** Sube la portada a course-thumbnails/<courseId>/ y borra las anteriores. */
export async function uploadThumbnail(supabase, courseId, file) {
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
  const path = `${courseId}/cover-${Date.now()}.${ext}`;
  const storage = supabase.storage.from(THUMBNAIL_BUCKET);
  const { error } = await storage.upload(path, file, { contentType: file.type, cacheControl: '31536000', upsert: false });
  if (error) throw new Error(`No se pudo subir la portada: ${error.message}`);

  const previous = (await listAllObjects(supabase, THUMBNAIL_BUCKET, courseId)).filter((p) => p !== path);
  if (previous.length) await storage.remove(previous);

  return storage.getPublicUrl(path).data.publicUrl;
}

export async function removeThumbnails(supabase, courseId) {
  await deleteStorageFolder(supabase, THUMBNAIL_BUCKET, courseId);
}

/** Borra archivos del paquete, portada y la fila (progreso e inscripciones caen en cascada). */
export async function deleteCourse(supabase, courseId) {
  await deleteStorageFolder(supabase, SCORM_BUCKET, courseId);
  await removeThumbnails(supabase, courseId);
  const { error } = await supabase.from('courses').delete().eq('id', courseId);
  if (error) throw error;
}
