import { updateSession } from '@/lib/supabase/proxy';

// Next.js 16: "proxy" es el nuevo nombre de "middleware".
export async function proxy(request) {
  return updateSession(request);
}

export const config = {
  matcher: [
    /*
     * Todo excepto:
     *  - archivos estáticos de Next
     *  - /scorm-content (cientos de peticiones por curso; valida la sesión él mismo)
     *  - /api/scorm (beacon de progreso; valida la sesión él mismo)
     *  - /api/health (latido diario de Vercel Cron; no usa sesión)
     *  - imágenes y favicon
     */
    '/((?!_next/static|_next/image|favicon.ico|scorm-content|api/scorm|api/health|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
};
