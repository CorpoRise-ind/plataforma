'use client';

/**
 * Reproductor SCORM a pantalla completa.
 *
 * Orden de arranque (crítico):
 *   1. Se crea el runtime con el progreso guardado (o la copia local si es más reciente).
 *   2. Se instalan window.API y window.API_1484_11 en ESTA ventana.
 *   3. Recién entonces se monta el <iframe> → el scormdriver de Rise sube por
 *      window.parent, encuentra la API y llama LMSInitialize / LMSGetValue.
 *
 * El iframe carga /scorm-content/<id>/... (mismo origen), por eso el contenido
 * puede acceder a window.parent.API.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  CircleCheck,
  Cloud,
  CloudOff,
  Eye,
  LoaderCircle,
  Maximize,
  Minimize,
  RotateCcw,
} from 'lucide-react';
import { attachScormApi, createScormRuntime } from '@/lib/scorm/scormApi';
import { createProgressStore } from '@/lib/scorm/progressStore';
import { readRiseProgress } from '@/lib/scorm/riseProgress';
import { createClient } from '@/lib/supabase/client';
import { toast } from '@/components/ui/Toaster';
import { cn } from '@/lib/format';

const RISE_HEURISTIC = process.env.NEXT_PUBLIC_RISE_PROGRESS_HEURISTIC !== 'false';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(condition, timeoutMs) {
  const start = Date.now();
  while (!condition() && Date.now() - start < timeoutMs) await sleep(50);
}

function withTimeout(promise, ms) {
  return Promise.race([promise, sleep(ms)]);
}

export function ScormPlayer({ course, userId, learnerName, initialProgress = null, preview = false, backHref = '/dashboard' }) {
  const router = useRouter();
  const containerRef = useRef(null);
  const iframeRef = useRef(null);
  const runtimeRef = useRef(null);
  const storeRef = useRef(null);
  const lastRowRef = useRef(initialProgress);
  const exitingRef = useRef(false);

  const [launch, setLaunch] = useState(0); // cambia para relanzar el curso
  const [ready, setReady] = useState(false); // API instalada → se puede montar el iframe
  const [loaded, setLoaded] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [finished, setFinished] = useState(null); // { completed: boolean } cuando el SCO termina
  const [saveState, setSaveState] = useState('saved');
  const [progress, setProgress] = useState(initialProgress?.progress_percentage ?? 0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [canFullscreen, setCanFullscreen] = useState(false);

  const src = `/scorm-content/${course.id}/${course.entry_point_url}`;

  /* ---------- 1 y 2: runtime + window.API antes del iframe ---------- */
  useEffect(() => {
    const debug = new URLSearchParams(window.location.search).has('debug');
    const supabase = createClient();
    const store = createProgressStore({ supabase, userId, courseId: course.id, preview });
    storeRef.current = store;

    const { row, recoveredFromLocal } = store.mergeWithLocal(lastRowRef.current);

    const runtime = createScormRuntime({
      version: course.scorm_version,
      learner: { id: userId, name: learnerName },
      initial: preview ? null : row,
      mode: preview ? 'browse' : 'normal',
      masteryScore: course.mastery_score ?? '',
      onCommit: preview ? undefined : (snapshot) => store.save(snapshot),
      onBackup: preview ? undefined : (snapshot) => store.backup(snapshot),
      debug,
      onEvent: (ev) => {
        switch (ev.type) {
          case 'change':
            setProgress(ev.progress);
            break;
          case 'saving':
            setSaveState('saving');
            break;
          case 'saved':
            setSaveState('saved');
            setProgress(ev.progress);
            break;
          case 'save-error':
            setSaveState(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error');
            break;
          case 'terminate': {
            lastRowRef.current = { ...runtime.getSnapshot(), updated_at: new Date().toISOString() };
            if (!exitingRef.current) {
              const status = lastRowRef.current.lesson_status;
              setFinished({ completed: status === 'completed' || status === 'passed' });
            }
            break;
          }
          default:
            break;
        }
      },
    });

    runtimeRef.current = runtime;
    const detach = attachScormApi(window, runtime);
    if (recoveredFromLocal) runtime.markDirty(); // sube a la nube lo que quedó en el dispositivo
    setProgress(runtime.getProgress());
    setReady(true);

    return () => {
      runtime.flush();
      detach();
      runtime.destroy();
      if (runtimeRef.current === runtime) runtimeRef.current = null;
    };
  }, [launch, course.id, course.scorm_version, course.mastery_score, userId, learnerName, preview]);

  /* ---------- Guardado al cerrar pestaña / cambiar de app ---------- */
  useEffect(() => {
    if (preview) return undefined;

    const onPageHide = () => {
      const rt = runtimeRef.current;
      // Si la sesión sigue abierta se envía igualmente (actualiza el tiempo total).
      if (rt && (rt.isDirty || (rt.isInitialized && !rt.isTerminated))) {
        storeRef.current?.beacon(rt.getSnapshot());
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        runtimeRef.current?.backup();
        runtimeRef.current?.flush();
      }
    };
    const onOnline = () => runtimeRef.current?.flush();
    const onOffline = () => setSaveState('offline');

    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [preview]);

  /* ---------- % de avance leyendo la barra de Rise (opcional) ---------- */
  useEffect(() => {
    if (!RISE_HEURISTIC || !loaded) return undefined;
    const tick = () => {
      try {
        const value = readRiseProgress(iframeRef.current?.contentWindow);
        if (value !== null) runtimeRef.current?.setExternalProgress(value);
      } catch {
        /* contenido de otro origen o DOM inesperado: se ignora */
      }
    };
    tick();
    const id = setInterval(tick, 5000);
    return () => clearInterval(id);
  }, [loaded, launch]);

  /* ---------- Pantalla completa ---------- */
  useEffect(() => {
    setCanFullscreen(Boolean(document.documentElement.requestFullscreen));
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else containerRef.current?.requestFullscreen?.().catch(() => {});
  };

  /* ---------- Salir guardando ---------- */
  const exit = useCallback(async () => {
    if (exitingRef.current) return;
    exitingRef.current = true;
    setExiting(true);
    const rt = runtimeRef.current;
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});

    if (rt?.isInitialized && !rt.isTerminated) {
      // 1) Navegar el iframe a about:blank dispara `pagehide`/`unload` en el SCO:
      //    el driver de Rise aprovecha para enviar session_time + LMSFinish.
      try {
        iframeRef.current?.contentWindow?.location.replace('about:blank');
      } catch {
        /* noop */
      }
      await waitFor(() => rt.isTerminated, 1500);
      // 2) Chrome está retirando el evento `unload`: si el SCO no alcanzó a
      //    terminar, el LMS cierra la sesión con el tiempo medido por reloj.
      if (!rt.isTerminated) rt.markDirty();
    }
    setReady(false);

    if (rt) {
      await withTimeout(rt.flush(), 6000);
      if (rt.isDirty && !preview) {
        toast.info('Sin conexión: tu avance quedó guardado en este dispositivo y se sincronizará al volver a abrir el curso.');
      }
    }
    router.push(backHref);
  }, [backHref, preview, router]);

  const relaunch = () => {
    setFinished(null);
    setLoaded(false);
    setReady(false);
    setLaunch((n) => n + 1);
  };

  return (
    <div ref={containerRef} className="fixed inset-0 flex flex-col bg-slate-100 dark:bg-slate-950">
      {/* Barra superior mínima */}
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-slate-200 bg-white pr-2 pl-1 sm:h-14 sm:gap-3 sm:pr-4 sm:pl-2 dark:border-slate-800 dark:bg-slate-900">
        <button
          type="button"
          onClick={exit}
          disabled={exiting}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          {exiting ? <LoaderCircle className="h-5 w-5 animate-spin" /> : <ArrowLeft className="h-5 w-5" />}
          <span className="hidden sm:inline">{preview ? 'Volver' : 'Mis cursos'}</span>
        </button>

        <div className="min-w-0 flex-1">
          <h1 className="truncate text-sm font-semibold sm:text-[15px]">{course.title}</h1>
        </div>

        {preview ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/30">
            <Eye className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Vista previa · no se guarda</span>
            <span className="sm:hidden">Vista previa</span>
          </span>
        ) : (
          <>
            <SaveIndicator state={saveState} />
            <div className="hidden w-32 items-center gap-2 md:flex" title="Avance del curso">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className={cn('h-full rounded-full transition-[width] duration-500', progress >= 100 ? 'bg-emerald-500' : 'bg-brand-600')}
                  style={{ width: `${progress}%` }}
                />
              </div>
              <span className="w-9 text-right text-xs font-semibold tabular-nums">{progress}%</span>
            </div>
          </>
        )}

        {canFullscreen && (
          <button
            type="button"
            onClick={toggleFullscreen}
            className="hidden h-9 w-9 place-items-center rounded-xl text-slate-500 hover:bg-slate-100 sm:grid dark:hover:bg-slate-800"
            aria-label={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
            title={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
          >
            {isFullscreen ? <Minimize className="h-[18px] w-[18px]" /> : <Maximize className="h-[18px] w-[18px]" />}
          </button>
        )}
      </header>

      {/* Contenido SCORM */}
      <main className="relative min-h-0 flex-1">
        {ready && (
          <iframe
            key={launch}
            ref={iframeRef}
            src={src}
            title={course.title}
            onLoad={() => setLoaded(true)}
            className="absolute inset-0 h-full w-full border-0 bg-white"
            allow="autoplay; fullscreen; clipboard-write; encrypted-media; picture-in-picture"
            allowFullScreen
          />
        )}

        {(!loaded || exiting) && !finished && (
          <div className="absolute inset-0 grid place-items-center bg-slate-100 dark:bg-slate-950">
            <div className="flex flex-col items-center gap-3 text-slate-500">
              <LoaderCircle className="h-8 w-8 animate-spin text-brand-600" />
              <p className="text-sm font-medium">{exiting ? 'Guardando tu avance…' : 'Cargando curso…'}</p>
            </div>
          </div>
        )}

        {finished && !exiting && (
          <div className="absolute inset-0 grid place-items-center bg-slate-100/95 p-6 backdrop-blur-sm dark:bg-slate-950/95">
            <div className="card w-full max-w-sm animate-pop-in p-6 text-center">
              <div
                className={cn(
                  'mx-auto grid h-14 w-14 place-items-center rounded-2xl',
                  finished.completed
                    ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10'
                    : 'bg-brand-50 text-brand-600 dark:bg-brand-500/10',
                )}
              >
                {finished.completed ? <CircleCheck className="h-7 w-7" /> : <Cloud className="h-7 w-7" />}
              </div>
              <h2 className="mt-4 text-lg font-semibold">{finished.completed ? '¡Curso completado!' : 'Sesión finalizada'}</h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                {preview ? 'Vista previa: no se guardó progreso.' : 'Tu avance quedó guardado en la nube.'}
              </p>
              <div className="mt-6 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={exit}
                  className="h-10 rounded-xl bg-brand-600 text-sm font-semibold text-white hover:bg-brand-700"
                >
                  {preview ? 'Volver' : 'Volver a mis cursos'}
                </button>
                <button
                  type="button"
                  onClick={relaunch}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <RotateCcw className="h-4 w-4" /> Abrir de nuevo
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

function SaveIndicator({ state }) {
  const map = {
    saved: { Icon: Cloud, text: 'Guardado', cls: 'text-slate-500 dark:text-slate-400' },
    saving: { Icon: LoaderCircle, text: 'Guardando…', cls: 'text-slate-500 dark:text-slate-400', spin: true },
    error: { Icon: CloudOff, text: 'Reintentando…', cls: 'text-amber-600 dark:text-amber-400' },
    offline: { Icon: CloudOff, text: 'Sin conexión', cls: 'text-amber-600 dark:text-amber-400' },
  };
  const { Icon, text, cls, spin } = map[state] || map.saved;
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-xs font-medium', cls)} aria-live="polite" title={text}>
      <Icon className={cn('h-4 w-4', spin && 'animate-spin')} />
      <span className="hidden sm:inline">{text}</span>
    </span>
  );
}
