/**
 * POST /api/scorm/progress
 * Receptor de navigator.sendBeacon() cuando el alumno cierra la pestaña o la
 * app pasa a segundo plano. Usa la sesión (cookies) del alumno → RLS aplica.
 */
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUSES = new Set(['not attempted', 'incomplete', 'browsed', 'completed', 'passed', 'failed']);
const MAX_TEXT = 1_000_000; // 1 MB por campo de texto

function sanitize(body) {
  const row = {};
  if (body.scorm_version === '1.2' || body.scorm_version === '2004') row.scorm_version = body.scorm_version;
  if (STATUSES.has(body.lesson_status)) row.lesson_status = body.lesson_status;
  if (body.score === null || Number.isFinite(Number(body.score))) {
    row.score = body.score === null || body.score === '' ? null : Number(body.score);
  }
  if (typeof body.lesson_location === 'string') row.lesson_location = body.lesson_location.slice(0, MAX_TEXT);
  if (typeof body.suspend_data === 'string') row.suspend_data = body.suspend_data.slice(0, MAX_TEXT);
  if (Number.isFinite(Number(body.progress_percentage))) {
    row.progress_percentage = Math.max(0, Math.min(100, Math.round(Number(body.progress_percentage))));
  }
  if (Number.isFinite(Number(body.total_time_seconds))) {
    row.total_time_seconds = Math.max(0, Math.round(Number(body.total_time_seconds)));
  }
  if (Number.isFinite(Number(body.session_count))) row.session_count = Math.max(0, Math.round(Number(body.session_count)));
  if (body.cmi_data && typeof body.cmi_data === 'object' && !Array.isArray(body.cmi_data)) row.cmi_data = body.cmi_data;
  return row;
}

export async function POST(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 });
  }
  if (!body || !UUID.test(body.course_id || '')) {
    return NextResponse.json({ error: 'course_id inválido' }, { status: 400 });
  }

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });

  const { error } = await supabase
    .from('scorm_progress')
    .upsert({ user_id: userId, course_id: body.course_id, ...sanitize(body) }, { onConflict: 'user_id,course_id' });

  if (error) return NextResponse.json({ error: error.message }, { status: 403 });
  return new NextResponse(null, { status: 204 });
}
