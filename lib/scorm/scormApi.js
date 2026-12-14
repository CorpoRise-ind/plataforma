/**
 * ============================================================================
 *  Motor SCORM Runtime (RTE) — SCORM 1.2 y SCORM 2004 (2ª, 3ª y 4ª edición)
 * ============================================================================
 *
 *  Implementa los objetos que el contenido busca en la ventana padre:
 *    - window.API           → SCORM 1.2  (LMSInitialize, LMSGetValue, ...)
 *    - window.API_1484_11   → SCORM 2004 (Initialize, GetValue, ...)
 *
 *  Ambos objetos comparten un único estado (core + elementos extra), así que
 *  aunque el manifiesto declare una versión y el contenido use la otra, el
 *  curso funciona y el progreso se guarda igual.
 *
 *  Diseñado para el "scormdriver" de Rustici que exporta Articulate Rise 360:
 *    - cmi.suspend_data SIN límite de 4096 caracteres (Rise lo excede en
 *      cursos largos con SCORM 1.2 y un LMS estricto rompe la reanudación).
 *    - cmi.core.lesson_location / cmi.location para el marcador de lección.
 *    - cmi.core.entry = "resume" cuando hay datos previos.
 *    - Commit con debounce, autosave y reintentos con backoff.
 *
 *  No depende de React ni de Supabase: la persistencia se inyecta con
 *  `onCommit(snapshot)`, por lo que es testeable en Node.
 * ============================================================================
 */

/* ----------------------------------------------------------------------------
 * Códigos de error
 * ------------------------------------------------------------------------- */
export const SCORM12_ERRORS = {
  0: 'No error',
  101: 'General exception',
  201: 'Invalid argument error',
  202: 'Element cannot have children',
  203: 'Element not an array - cannot have count',
  301: 'Not initialized',
  401: 'Not implemented error',
  402: 'Invalid set value, element is a keyword',
  403: 'Element is read only',
  404: 'Element is write only',
  405: 'Incorrect data type',
};

export const SCORM2004_ERRORS = {
  0: 'No Error',
  101: 'General Exception',
  102: 'General Initialization Failure',
  103: 'Already Initialized',
  104: 'Content Instance Terminated',
  111: 'General Termination Failure',
  112: 'Termination Before Initialization',
  113: 'Termination After Termination',
  122: 'Retrieve Data Before Initialization',
  123: 'Retrieve Data After Termination',
  132: 'Store Data Before Initialization',
  133: 'Store Data After Termination',
  142: 'Commit Before Initialization',
  143: 'Commit After Termination',
  201: 'General Argument Error',
  301: 'General Get Failure',
  351: 'General Set Failure',
  391: 'General Commit Failure',
  401: 'Undefined Data Model Element',
  402: 'Unimplemented Data Model Element',
  403: 'Data Model Element Value Not Initialized',
  404: 'Data Model Element Is Read Only',
  405: 'Data Model Element Is Write Only',
  406: 'Data Model Element Type Mismatch',
  407: 'Data Model Element Value Out Of Range',
  408: 'Data Model Dependency Not Established',
};

/* ----------------------------------------------------------------------------
 * Utilidades de tiempo
 * ------------------------------------------------------------------------- */
const TIMESPAN_12 = /^(\d{2,4}):(\d{2}):(\d{2})(\.\d{1,2})?$/;
const DURATION_2004 =
  /^P(?!$)(?:(\d+(?:\.\d+)?)Y)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)D)?(?:T(?=\d)(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/;

/** "HHHH:MM:SS.SS" → segundos (null si no es válido) */
export function parseTimespan12(value) {
  const m = TIMESPAN_12.exec(String(value).trim());
  if (!m) return null;
  const [, h, min, s, frac] = m;
  if (Number(min) > 59 || Number(s) > 59) return null;
  return Number(h) * 3600 + Number(min) * 60 + Number(s) + (frac ? Number(frac) : 0);
}

/** "P1DT2H3M4.5S" → segundos (null si no es válido) */
export function parseDuration2004(value) {
  const m = DURATION_2004.exec(String(value).trim());
  if (!m) return null;
  const [, y, mo, d, h, min, s] = m.map((x) => (x === undefined ? 0 : Number(x)));
  return y * 31536000 + mo * 2592000 + d * 86400 + h * 3600 + min * 60 + s;
}

/** segundos → "HHHH:MM:SS.SS" (SCORM 1.2) */
export function formatTimespan12(totalSeconds) {
  const t = Math.max(0, Number(totalSeconds) || 0);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t - h * 3600 - m * 60;
  const ss = s.toFixed(2).padStart(5, '0');
  return `${String(Math.min(h, 9999)).padStart(4, '0')}:${String(m).padStart(2, '0')}:${ss}`;
}

/** segundos → "PT#H#M#S" (SCORM 2004) */
export function formatDuration2004(totalSeconds) {
  const t = Math.max(0, Number(totalSeconds) || 0);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = Math.round((t - h * 3600 - m * 60) * 100) / 100;
  return `PT${h}H${m}M${s}S`;
}

/* ----------------------------------------------------------------------------
 * Validadores
 * ------------------------------------------------------------------------- */
const DECIMAL = /^[-+]?(\d+(\.\d*)?|\.\d+)$/;
const isDecimal = (v) => DECIMAL.test(v);
const vocab = (list) => (v) => list.includes(v);
const decimalOrBlank = (v) => v === '' || isDecimal(v);
const intInRange = (min, max) => (v) => /^-?\d+$/.test(v) && Number(v) >= min && Number(v) <= max;
const anyString = () => true;

const STATUS_12_SETTABLE = ['passed', 'completed', 'failed', 'incomplete', 'browsed'];
const STATUS_12_ALL = [...STATUS_12_SETTABLE, 'not attempted'];
const EXIT_12 = ['time-out', 'suspend', 'logout', ''];
const COMPLETION_2004 = ['completed', 'incomplete', 'not attempted', 'unknown'];
const SUCCESS_2004 = ['passed', 'failed', 'unknown'];
const EXIT_2004 = ['time-out', 'suspend', 'logout', 'normal', ''];
const INTERACTION_TYPES = [
  'true-false', 'choice', 'fill-in', 'long-fill-in', 'likert', 'matching',
  'performance', 'sequencing', 'numeric', 'other',
];
const INTERACTION_RESULTS_12 = ['correct', 'wrong', 'unanticipated', 'neutral'];
const INTERACTION_RESULTS_2004 = ['correct', 'incorrect', 'unanticipated', 'neutral'];
const NAV_REQUEST =
  /^(continue|previous|exit|exitAll|abandon|abandonAll|suspendAll|_none_|\{target=[^}]+\}(choice|jump))$/;

/** Número real con rango opcional para SCORM 2004 → 0 | 406 | 407 */
function checkReal(v, min = -Infinity, max = Infinity) {
  if (!isDecimal(v)) return 406;
  const n = Number(v);
  if (n < min || n > max) return 407;
  return 0;
}

/* ----------------------------------------------------------------------------
 * Mapeos de estado entre versiones
 * ------------------------------------------------------------------------- */
const COMPLETED_STATES = ['completed', 'passed'];

function completionFromLesson(status) {
  if (['completed', 'passed', 'failed'].includes(status)) return 'completed';
  if (['incomplete', 'browsed'].includes(status)) return 'incomplete';
  return 'unknown';
}

function successFromLesson(status) {
  if (status === 'passed') return 'passed';
  if (status === 'failed') return 'failed';
  return 'unknown';
}

const toNumberOrNull = (v) => {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/* ============================================================================
 *  createScormRuntime
 * ========================================================================= */
/**
 * @param {object}   opts
 * @param {'1.2'|'2004'} [opts.version]   Versión declarada en el manifiesto.
 * @param {{id:string,name:string}} opts.learner
 * @param {object|null} [opts.initial]    Fila previa de `scorm_progress`.
 * @param {'normal'|'browse'} [opts.mode] 'browse' = vista previa (no-credit).
 * @param {string}   [opts.launchData]
 * @param {string}   [opts.masteryScore]  adlcp:masteryscore (SCORM 1.2).
 * @param {(snapshot:object)=>Promise<void>} [opts.onCommit] Persistencia.
 * @param {(snapshot:object)=>void} [opts.onBackup] Copia local síncrona.
 * @param {(event:{type:string,[k:string]:any})=>void} [opts.onEvent]
 * @param {number}   [opts.commitDebounceMs=1000]
 * @param {number}   [opts.autosaveMs=30000]
 * @param {boolean}  [opts.debug=false]
 */
export function createScormRuntime(opts) {
  const {
    version = '1.2',
    learner,
    initial = null,
    mode = 'normal',
    launchData = '',
    masteryScore = '',
    onCommit,
    onBackup,
    onEvent,
    commitDebounceMs = 1000,
    autosaveMs = 30000,
    debug = false,
  } = opts;

  if (!learner?.id) throw new Error('createScormRuntime: learner.id es obligatorio');

  const cmiData = (initial && typeof initial.cmi_data === 'object' && initial.cmi_data) || {};
  const core0 = cmiData._core || {};
  const initialStatus = initial?.lesson_status || 'not attempted';

  /* ---------------- Estado ---------------- */
  const s = {
    initialized: false,
    terminated: false,
    activeVersion: null,
    lastError: '0',
    lastDiagnostic: '',

    location: initial?.lesson_location ?? '',
    suspendData: initial?.suspend_data ?? '',
    lessonStatus: STATUS_12_ALL.includes(initialStatus) ? initialStatus : 'not attempted',
    completionStatus: core0.completion_status || completionFromLesson(initialStatus),
    successStatus: core0.success_status || successFromLesson(initialStatus),
    scoreRaw: core0.score_raw ?? (initial?.score != null ? String(initial.score) : ''),
    scoreMin: core0.score_min ?? '',
    scoreMax: core0.score_max ?? '',
    scoreScaled: core0.score_scaled ?? '',
    progressMeasure: core0.progress_measure ?? '',
    exit: '',
    navRequest: '_none_',
    sessionTimeReported: null, // segundos reportados por el SCO (cmi.session_time)
    totalTimePrior: Number(initial?.total_time_seconds) || 0,
    previousProgress: Number(initial?.progress_percentage) || 0,
    externalProgress: null,
    sessionCount: Number(initial?.session_count) || 0,
    startedAt: null,

    extra: { ...(cmiData.elements || {}) },
    dirty: false,
    seq: 0,
  };
  const hasPriorData = Boolean(s.suspendData || s.location);
  const entry = hasPriorData ? 'resume' : 'ab-initio';
  const credit = mode === 'browse' ? 'no-credit' : 'credit';

  /* ---------------- Eventos / log ---------------- */
  const listeners = new Set();
  const emit = (type, payload = {}) => {
    const ev = { type, ...payload };
    try { onEvent?.(ev); } catch { /* noop */ }
    listeners.forEach((fn) => { try { fn(ev); } catch { /* noop */ } });
  };
  const log = (...args) => { if (debug) console.debug('[SCORM]', ...args); };

  /* ---------------- Errores ---------------- */
  const ok = (ret) => { s.lastError = '0'; s.lastDiagnostic = ''; return ret; };
  const fail = (code, ret, diagnostic = '') => {
    s.lastError = String(code);
    s.lastDiagnostic = diagnostic;
    log('error', code, diagnostic);
    return ret;
  };

  /* ---------------- Colecciones (objectives, interactions, ...) ---------- */
  /** Cantidad de elementos en una colección = (índice máximo usado) + 1 */
  function countOf(prefix) {
    const re = new RegExp(`^${prefix.replace(/\./g, '\\.')}\\.(\\d+)\\.`);
    let max = -1;
    for (const key of Object.keys(s.extra)) {
      const m = re.exec(key);
      if (m) max = Math.max(max, Number(m[1]));
    }
    return max + 1;
  }

  const markDirty = () => {
    s.dirty = true;
    s.seq += 1;
    scheduleAutosave();
    emit('change', { progress: computeProgress() });
  };

  /* ==========================================================================
   *  Descriptores del modelo de datos
   *  Cada descriptor: { access:'ro'|'wo'|'rw', get?:()=>string|undefined,
   *                     set?:(v)=>void, validate?:(v)=>boolean|number,
   *                     collection?:{prefix,index}, needsId?:string }
   *  get() devuelve `undefined` cuando el valor "no está inicializado"
   *  (SCORM 2004 → error 403).
   * ======================================================================= */
  const ro = (get) => ({ access: 'ro', get });
  const wo = (set, validate = anyString) => ({ access: 'wo', set, validate });
  const rw = (get, set, validate = anyString) => ({ access: 'rw', get, set, validate });
  const extraRW = (key, validate, fallback) =>
    rw(() => (key in s.extra ? s.extra[key] : fallback), (v) => { s.extra[key] = v; }, validate);
  const extraWO = (key, validate) => wo((v) => { s.extra[key] = v; }, validate);

  /* --------------------------- SCORM 1.2 --------------------------------- */
  const CHILDREN_12 = {
    'cmi.core': 'student_id,student_name,lesson_location,credit,lesson_status,entry,score,total_time,lesson_mode,exit,session_time',
    'cmi.core.score': 'raw,min,max',
    'cmi.objectives': 'id,score,status',
    'cmi.student_data': 'mastery_score,max_time_allowed,time_limit_action',
    'cmi.student_preference': 'audio,language,speed,text',
    'cmi.interactions': 'id,objectives,time,type,correct_responses,weighting,student_response,result,latency',
  };

  function children12(base) {
    if (CHILDREN_12[base]) return CHILDREN_12[base];
    if (/^cmi\.objectives\.\d+\.score$/.test(base)) return 'raw,min,max';
    return null;
  }

  function countPrefix12(base) {
    if (base === 'cmi.objectives' || base === 'cmi.interactions') return base;
    if (/^cmi\.interactions\.\d+\.(objectives|correct_responses)$/.test(base)) return base;
    return null;
  }

  function def12(el) {
    switch (el) {
      case 'cmi.core.student_id': return ro(() => String(learner.id));
      case 'cmi.core.student_name': return ro(() => String(learner.name || ''));
      case 'cmi.core.lesson_location':
        return rw(() => s.location, (v) => { s.location = v; });
      case 'cmi.core.credit': return ro(() => credit);
      case 'cmi.core.lesson_status':
        return rw(() => s.lessonStatus, (v) => { s.lessonStatus = v; }, vocab(STATUS_12_SETTABLE));
      case 'cmi.core.entry': return ro(() => entry);
      case 'cmi.core.score.raw': return rw(() => s.scoreRaw, (v) => { s.scoreRaw = v; }, decimalOrBlank);
      case 'cmi.core.score.min': return rw(() => s.scoreMin, (v) => { s.scoreMin = v; }, decimalOrBlank);
      case 'cmi.core.score.max': return rw(() => s.scoreMax, (v) => { s.scoreMax = v; }, decimalOrBlank);
      case 'cmi.core.total_time': return ro(() => formatTimespan12(s.totalTimePrior));
      case 'cmi.core.lesson_mode': return ro(() => mode);
      case 'cmi.core.exit': return wo((v) => { s.exit = v; }, vocab(EXIT_12));
      case 'cmi.core.session_time':
        return wo((v) => { s.sessionTimeReported = parseTimespan12(v); }, (v) => parseTimespan12(v) !== null);
      case 'cmi.suspend_data':
        // Sin límite de 4096: Rise lo supera en cursos largos.
        return rw(() => s.suspendData, (v) => { s.suspendData = v; });
      case 'cmi.launch_data': return ro(() => launchData);
      case 'cmi.comments': return extraRW('cmi.comments', anyString, '');
      case 'cmi.comments_from_lms': return ro(() => '');
      case 'cmi.student_data.mastery_score': return ro(() => String(masteryScore ?? ''));
      case 'cmi.student_data.max_time_allowed': return ro(() => '');
      case 'cmi.student_data.time_limit_action': return ro(() => '');
      case 'cmi.student_preference.audio': return extraRW(el, intInRange(-1, 100), '0');
      case 'cmi.student_preference.language': return extraRW(el, anyString, '');
      case 'cmi.student_preference.speed': return extraRW(el, intInRange(-100, 100), '0');
      case 'cmi.student_preference.text': return extraRW(el, intInRange(-1, 1), '0');
      default: break;
    }

    let m = /^cmi\.objectives\.(\d+)\.(id|score\.raw|score\.min|score\.max|status)$/.exec(el);
    if (m) {
      const validate = m[2] === 'status' ? vocab(STATUS_12_ALL) : m[2] === 'id' ? anyString : decimalOrBlank;
      return { ...extraRW(el, validate, ''), collection: { prefix: 'cmi.objectives', index: Number(m[1]) } };
    }

    m = /^cmi\.interactions\.(\d+)\.(id|time|type|weighting|student_response|result|latency)$/.exec(el);
    if (m) {
      const field = m[2];
      const validate =
        field === 'type' ? vocab(INTERACTION_TYPES)
        : field === 'result' ? (v) => INTERACTION_RESULTS_12.includes(v) || isDecimal(v)
        : field === 'weighting' ? isDecimal
        : anyString;
      return { ...extraWO(el, validate), collection: { prefix: 'cmi.interactions', index: Number(m[1]) } };
    }

    m = /^cmi\.interactions\.(\d+)\.(objectives|correct_responses)\.(\d+)\.(id|pattern)$/.exec(el);
    if (m && ((m[2] === 'objectives' && m[4] === 'id') || (m[2] === 'correct_responses' && m[4] === 'pattern'))) {
      return {
        ...extraWO(el, anyString),
        collection: { prefix: `cmi.interactions.${m[1]}.${m[2]}`, index: Number(m[3]) },
      };
    }
    return null;
  }

  /* --------------------------- SCORM 2004 -------------------------------- */
  const CHILDREN_2004 = {
    'cmi.comments_from_learner': 'comment,location,timestamp',
    'cmi.comments_from_lms': 'comment,location,timestamp',
    'cmi.interactions': 'id,type,objectives,timestamp,correct_responses,weighting,learner_response,result,latency,description',
    'cmi.learner_preference': 'audio_level,language,delivery_speed,audio_captioning',
    'cmi.objectives': 'id,score,success_status,completion_status,progress_measure,description',
    'cmi.score': 'scaled,raw,min,max',
  };

  function children2004(base) {
    if (CHILDREN_2004[base]) return CHILDREN_2004[base];
    if (/^cmi\.objectives\.\d+\.score$/.test(base)) return 'scaled,raw,min,max';
    return null;
  }

  function countPrefix2004(base) {
    if (['cmi.comments_from_learner', 'cmi.comments_from_lms', 'cmi.interactions', 'cmi.objectives'].includes(base)) {
      return base;
    }
    if (/^cmi\.interactions\.\d+\.(objectives|correct_responses)$/.test(base)) return base;
    return null;
  }

  const unsetIfBlank = (v) => (v === '' || v === null || v === undefined ? undefined : v);

  function def2004(el) {
    switch (el) {
      case 'cmi._version': return ro(() => '1.0');
      case 'cmi.completion_status':
        return rw(() => s.completionStatus || 'unknown', (v) => { s.completionStatus = v; }, vocab(COMPLETION_2004));
      case 'cmi.completion_threshold': return ro(() => undefined);
      case 'cmi.credit': return ro(() => credit);
      case 'cmi.entry': return ro(() => entry);
      case 'cmi.exit': return wo((v) => { s.exit = v; }, vocab(EXIT_2004));
      case 'cmi.launch_data': return ro(() => launchData);
      case 'cmi.learner_id': return ro(() => String(learner.id));
      case 'cmi.learner_name': return ro(() => String(learner.name || ''));
      case 'cmi.location': return rw(() => unsetIfBlank(s.location), (v) => { s.location = v; });
      case 'cmi.max_time_allowed': return ro(() => undefined);
      case 'cmi.mode': return ro(() => mode);
      case 'cmi.progress_measure':
        return rw(() => unsetIfBlank(s.progressMeasure), (v) => { s.progressMeasure = v; }, (v) => checkReal(v, 0, 1));
      case 'cmi.scaled_passing_score': return ro(() => undefined);
      case 'cmi.score.scaled':
        return rw(() => unsetIfBlank(s.scoreScaled), (v) => { s.scoreScaled = v; }, (v) => checkReal(v, -1, 1));
      case 'cmi.score.raw':
        return rw(() => unsetIfBlank(s.scoreRaw), (v) => { s.scoreRaw = v; }, (v) => checkReal(v));
      case 'cmi.score.min':
        return rw(() => unsetIfBlank(s.scoreMin), (v) => { s.scoreMin = v; }, (v) => checkReal(v));
      case 'cmi.score.max':
        return rw(() => unsetIfBlank(s.scoreMax), (v) => { s.scoreMax = v; }, (v) => checkReal(v));
      case 'cmi.session_time':
        return wo((v) => { s.sessionTimeReported = parseDuration2004(v); }, (v) => (parseDuration2004(v) === null ? 406 : 0));
      case 'cmi.success_status':
        return rw(() => s.successStatus || 'unknown', (v) => { s.successStatus = v; }, vocab(SUCCESS_2004));
      case 'cmi.suspend_data':
        return rw(() => unsetIfBlank(s.suspendData), (v) => { s.suspendData = v; });
      case 'cmi.time_limit_action': return ro(() => 'continue,no message');
      case 'cmi.total_time': return ro(() => formatDuration2004(s.totalTimePrior));
      case 'cmi.learner_preference.audio_level': return extraRW(el, (v) => checkReal(v, 0), '1');
      case 'cmi.learner_preference.language': return extraRW(el, anyString, '');
      case 'cmi.learner_preference.delivery_speed': return extraRW(el, (v) => checkReal(v, 0), '1');
      case 'cmi.learner_preference.audio_captioning': return extraRW(el, vocab(['-1', '0', '1']), '0');
      case 'adl.nav.request':
        return rw(() => s.navRequest, (v) => { s.navRequest = v; }, (v) => NAV_REQUEST.test(v));
      default: break;
    }

    if (/^adl\.nav\.request_valid\.(continue|previous)$/.test(el)) return ro(() => 'unknown');
    if (/^adl\.nav\.request_valid\.(choice|jump)\.\{target=[^}]+\}$/.test(el)) return ro(() => 'unknown');

    let m = /^cmi\.comments_from_learner\.(\d+)\.(comment|location|timestamp)$/.exec(el);
    if (m) return { ...extraRW(el, anyString, undefined), collection: { prefix: 'cmi.comments_from_learner', index: Number(m[1]) } };

    m = /^cmi\.comments_from_lms\.(\d+)\.(comment|location|timestamp)$/.exec(el);
    if (m) return { ...ro(() => undefined), collection: { prefix: 'cmi.comments_from_lms', index: Number(m[1]) } };

    m = /^cmi\.objectives\.(\d+)\.(id|score\.scaled|score\.raw|score\.min|score\.max|success_status|completion_status|progress_measure|description)$/.exec(el);
    if (m) {
      const f = m[2];
      const validate =
        f === 'score.scaled' ? (v) => checkReal(v, -1, 1)
        : f.startsWith('score.') ? (v) => checkReal(v)
        : f === 'progress_measure' ? (v) => checkReal(v, 0, 1)
        : f === 'success_status' ? vocab(SUCCESS_2004)
        : f === 'completion_status' ? vocab(COMPLETION_2004)
        : anyString;
      const fallback = f === 'success_status' || f === 'completion_status' ? 'unknown' : undefined;
      return {
        ...extraRW(el, validate, fallback),
        collection: { prefix: 'cmi.objectives', index: Number(m[1]) },
        needsId: f === 'id' ? null : `cmi.objectives.${m[1]}.id`,
      };
    }

    m = /^cmi\.interactions\.(\d+)\.(id|type|timestamp|weighting|learner_response|result|latency|description)$/.exec(el);
    if (m) {
      const f = m[2];
      const validate =
        f === 'type' ? vocab(INTERACTION_TYPES)
        : f === 'result' ? (v) => (INTERACTION_RESULTS_2004.includes(v) || isDecimal(v) ? 0 : 406)
        : f === 'weighting' ? (v) => checkReal(v)
        : f === 'latency' ? (v) => (parseDuration2004(v) === null ? 406 : 0)
        : anyString;
      return {
        ...extraRW(el, validate, undefined),
        collection: { prefix: 'cmi.interactions', index: Number(m[1]) },
        needsId: f === 'id' ? null : `cmi.interactions.${m[1]}.id`,
      };
    }

    m = /^cmi\.interactions\.(\d+)\.(objectives|correct_responses)\.(\d+)\.(id|pattern)$/.exec(el);
    if (m && ((m[2] === 'objectives' && m[4] === 'id') || (m[2] === 'correct_responses' && m[4] === 'pattern'))) {
      return {
        ...extraRW(el, anyString, undefined),
        collection: { prefix: `cmi.interactions.${m[1]}.${m[2]}`, index: Number(m[3]) },
        needsId: `cmi.interactions.${m[1]}.id`,
      };
    }
    return null;
  }

  /* ==========================================================================
   *  Operaciones comunes
   * ======================================================================= */
  function initialize(ver, param) {
    log(`${ver} Initialize`, param);
    const is12 = ver === '1.2';
    if (param !== undefined && param !== '' && param !== null) return fail(201, 'false', 'El parámetro debe ser ""');
    if (s.terminated) return fail(is12 ? 101 : 104, 'false', 'La sesión ya terminó');
    if (s.initialized) return fail(is12 ? 101 : 103, 'false', 'Ya inicializado');
    s.initialized = true;
    s.activeVersion = ver;
    s.startedAt = Date.now();
    s.sessionCount += 1;
    s.dirty = true; // registra el lanzamiento (estado "En progreso" + contador de sesiones)
    s.seq += 1;
    emit('initialize', { version: ver, entry });
    scheduleCommit();
    return ok('true');
  }

  function terminate(ver, param) {
    log(`${ver} Terminate`, param);
    const is12 = ver === '1.2';
    if (param !== undefined && param !== '' && param !== null) return fail(201, 'false', 'El parámetro debe ser ""');
    if (!s.initialized) return fail(is12 ? 301 : 112, 'false', 'No inicializado');
    if (s.terminated) return fail(is12 ? 101 : 113, 'false', 'Ya terminado');
    s.terminated = true;
    s.dirty = true;
    clearTimers();
    emit('terminate', { version: ver, exit: s.exit, navRequest: s.navRequest });
    flush();
    return ok('true');
  }

  function getValue(ver, element) {
    const is12 = ver === '1.2';
    const el = element == null ? '' : String(element);
    if (!s.initialized) return fail(is12 ? 301 : 122, '', 'No inicializado');
    if (s.terminated) return fail(is12 ? 101 : 123, '', 'Sesión terminada');
    if (!el) return fail(is12 ? 201 : 301, '', 'Elemento vacío');

    if (el.endsWith('._children')) {
      const base = el.slice(0, -'._children'.length);
      const value = is12 ? children12(base) : children2004(base);
      if (value) return ok(value);
      const known = is12 ? def12(base) : def2004(base);
      if (is12) return fail(known ? 202 : 201, '', 'El elemento no tiene hijos');
      return fail(known ? 301 : 401, '', 'El elemento no tiene hijos');
    }
    if (el.endsWith('._count')) {
      const base = el.slice(0, -'._count'.length);
      const prefix = is12 ? countPrefix12(base) : countPrefix2004(base);
      if (prefix) return ok(String(countOf(prefix)));
      const known = is12 ? def12(base) : def2004(base);
      if (is12) return fail(known ? 203 : 201, '', 'El elemento no es una colección');
      return fail(known ? 301 : 401, '', 'El elemento no es una colección');
    }
    if (!is12 && el === 'cmi._version') return ok('1.0');

    const d = is12 ? def12(el) : def2004(el);
    if (!d) return fail(is12 ? 401 : 401, '', `Elemento no soportado: ${el}`);
    if (d.access === 'wo') return fail(is12 ? 404 : 405, '', 'Elemento de solo escritura');

    if (d.collection && d.collection.index >= countOf(d.collection.prefix)) {
      if (is12) return ok('');
      return fail(301, '', 'Índice fuera de rango');
    }

    const value = d.get();
    if (value === undefined) {
      if (is12) return ok('');
      return fail(403, '', 'Valor no inicializado');
    }
    log(`${ver} GetValue`, el, '→', String(value).length > 120 ? `${String(value).slice(0, 120)}…` : value);
    return ok(String(value));
  }

  function setValue(ver, element, rawValue) {
    const is12 = ver === '1.2';
    const el = element == null ? '' : String(element);
    const value = rawValue == null ? '' : String(rawValue);
    if (!s.initialized) return fail(is12 ? 301 : 132, 'false', 'No inicializado');
    if (s.terminated) return fail(is12 ? 101 : 133, 'false', 'Sesión terminada');
    if (!el) return fail(is12 ? 201 : 351, 'false', 'Elemento vacío');
    if (el.endsWith('._children') || el.endsWith('._count') || el === 'cmi._version') {
      return fail(is12 ? 402 : 404, 'false', 'No se puede escribir una palabra clave');
    }

    const d = is12 ? def12(el) : def2004(el);
    if (!d) return fail(is12 ? 401 : 401, 'false', `Elemento no soportado: ${el}`);
    if (d.access === 'ro') return fail(is12 ? 403 : 404, 'false', 'Elemento de solo lectura');

    if (d.collection) {
      const count = countOf(d.collection.prefix);
      if (d.collection.index > count) {
        return fail(is12 ? 201 : 351, 'false', 'Los elementos de la colección deben escribirse en orden');
      }
    }
    if (!is12 && d.needsId && !(d.needsId in s.extra)) {
      return fail(408, 'false', `Debe establecer ${d.needsId} primero`);
    }

    const verdict = d.validate ? d.validate(value) : true;
    if (verdict === false) return fail(is12 ? 405 : 406, 'false', `Valor inválido para ${el}`);
    if (typeof verdict === 'number' && verdict !== 0) return fail(verdict, 'false', `Valor inválido para ${el}`);

    d.set(value);
    log(`${ver} SetValue`, el, '=', value.length > 120 ? `${value.slice(0, 120)}… (${value.length} chars)` : value);
    markDirty();
    return ok('true');
  }

  function commit(ver, param) {
    const is12 = ver === '1.2';
    if (param !== undefined && param !== '' && param !== null) return fail(201, 'false', 'El parámetro debe ser ""');
    if (!s.initialized) return fail(is12 ? 301 : 142, 'false', 'No inicializado');
    if (s.terminated) return fail(is12 ? 101 : 143, 'false', 'Sesión terminada');
    log(`${ver} Commit`);
    backup();
    scheduleCommit();
    return ok('true');
  }

  /* ==========================================================================
   *  Snapshot → fila de `scorm_progress`
   * ======================================================================= */
  function unifiedStatus() {
    let status;
    if (s.activeVersion === '2004' || (!s.activeVersion && version === '2004')) {
      if (s.successStatus === 'passed') status = 'passed';
      else if (s.successStatus === 'failed') status = 'failed';
      else if (s.completionStatus === 'completed') status = 'completed';
      else if (s.completionStatus === 'incomplete') status = 'incomplete';
      else status = s.lessonStatus === 'not attempted' ? 'not attempted' : s.lessonStatus;
    } else {
      status = s.lessonStatus;
    }
    // Abrir el curso ya cuenta como "en progreso"
    if (status === 'not attempted' && s.initialized) status = 'incomplete';
    return status;
  }

  function unifiedScore() {
    const raw = toNumberOrNull(s.scoreRaw);
    if (raw !== null) return raw;
    const scaled = toNumberOrNull(s.scoreScaled);
    if (scaled !== null) return Math.round(scaled * 10000) / 100;
    return null;
  }

  function computeProgress(status = unifiedStatus()) {
    if (COMPLETED_STATES.includes(status)) return 100;
    let p = s.previousProgress;
    const pm = toNumberOrNull(s.progressMeasure);
    if (pm !== null) p = Math.max(p, Math.round(pm * 100));
    if (s.externalProgress !== null) p = Math.max(p, s.externalProgress);
    // 100% se reserva para cursos completados
    return Math.max(0, Math.min(99, Math.round(p)));
  }

  function sessionSeconds() {
    if (s.sessionTimeReported !== null) return s.sessionTimeReported;
    if (!s.startedAt) return 0;
    // Tiempo de reloj como respaldo (si el navegador se cierra sin LMSFinish)
    return Math.min((Date.now() - s.startedAt) / 1000, 12 * 3600);
  }

  function getSnapshot() {
    const lesson_status = unifiedStatus();
    return {
      scorm_version: s.activeVersion || version,
      lesson_status,
      score: unifiedScore(),
      lesson_location: s.location,
      suspend_data: s.suspendData,
      progress_percentage: computeProgress(lesson_status),
      total_time_seconds: Math.round(s.totalTimePrior + sessionSeconds()),
      session_count: s.sessionCount,
      cmi_data: {
        _core: {
          completion_status: s.completionStatus,
          success_status: s.successStatus,
          score_raw: s.scoreRaw,
          score_min: s.scoreMin,
          score_max: s.scoreMax,
          score_scaled: s.scoreScaled,
          progress_measure: s.progressMeasure,
          exit: s.exit,
        },
        elements: s.extra,
      },
    };
  }

  /* ==========================================================================
   *  Persistencia: cola serializada, debounce, autosave y reintentos
   * ======================================================================= */
  let chain = Promise.resolve();
  let queued = false;
  let commitTimer = null;
  let autosaveTimer = null;
  let retryTimer = null;
  let retryDelay = 2000;

  function clearTimers() {
    clearTimeout(commitTimer); commitTimer = null;
    clearTimeout(autosaveTimer); autosaveTimer = null;
  }

  function scheduleCommit() {
    clearTimeout(commitTimer);
    commitTimer = setTimeout(() => { commitTimer = null; flush(); }, commitDebounceMs);
  }

  function scheduleAutosave() {
    if (autosaveTimer || !autosaveMs) return;
    autosaveTimer = setTimeout(() => { autosaveTimer = null; flush(); }, autosaveMs);
  }

  function backup() {
    if (!onBackup || !s.dirty) return;
    try { onBackup({ ...getSnapshot(), _seq: s.seq }); } catch { /* noop */ }
  }

  /** Persiste el estado si hay cambios. Siempre resuelve (nunca rechaza). */
  function flush() {
    if (!onCommit) { s.dirty = false; return Promise.resolve(); }
    if (queued) return chain;
    queued = true;
    chain = chain.then(async () => {
      queued = false;
      if (!s.dirty) return;
      s.dirty = false;
      const snapshot = { ...getSnapshot(), _seq: s.seq };
      emit('saving');
      try {
        await onCommit(snapshot);
        retryDelay = 2000;
        emit('saved', { progress: snapshot.progress_percentage, status: snapshot.lesson_status });
      } catch (error) {
        s.dirty = true;
        emit('save-error', { error });
        clearTimeout(retryTimer);
        retryTimer = setTimeout(() => { retryTimer = null; flush(); }, retryDelay);
        retryDelay = Math.min(retryDelay * 2, 60000);
      }
    });
    return chain;
  }

  /* ==========================================================================
   *  API pública (objetos que busca el contenido)
   * ======================================================================= */
  const errString12 = (c) => SCORM12_ERRORS[String(c)] ?? '';
  const errString2004 = (c) => SCORM2004_ERRORS[String(c)] ?? '';

  const API = {
    LMSInitialize: (p) => initialize('1.2', p),
    LMSFinish: (p) => terminate('1.2', p),
    LMSGetValue: (el) => getValue('1.2', el),
    LMSSetValue: (el, v) => setValue('1.2', el, v),
    LMSCommit: (p) => commit('1.2', p),
    LMSGetLastError: () => s.lastError,
    LMSGetErrorString: (c) => errString12(c),
    LMSGetDiagnostic: (c) => (c && String(c) !== s.lastError ? errString12(c) : s.lastDiagnostic || errString12(s.lastError)),
  };

  const API_1484_11 = {
    version: '1.0',
    Initialize: (p) => initialize('2004', p),
    Terminate: (p) => terminate('2004', p),
    GetValue: (el) => getValue('2004', el),
    SetValue: (el, v) => setValue('2004', el, v),
    Commit: (p) => commit('2004', p),
    GetLastError: () => s.lastError,
    GetErrorString: (c) => errString2004(c),
    GetDiagnostic: (c) => (c && String(c) !== s.lastError ? errString2004(c) : s.lastDiagnostic || errString2004(s.lastError)),
  };

  return {
    API,
    API_1484_11,
    /** Fuerza el guardado de cambios pendientes */
    flush,
    /** Fila lista para `upsert` en scorm_progress */
    getSnapshot,
    /** Progreso actual (0-100) */
    getProgress: () => computeProgress(),
    get isDirty() { return s.dirty; },
    get isInitialized() { return s.initialized; },
    get isTerminated() { return s.terminated; },
    get activeVersion() { return s.activeVersion; },
    /** Marca el estado como pendiente de guardar (p. ej. datos recuperados de localStorage) */
    markDirty() { s.dirty = true; s.seq += 1; scheduleCommit(); },
    /** Copia local síncrona (para `pagehide`) */
    backup,
    /** Porcentaje calculado fuera del SCO (heurística Rise). Solo sube. */
    setExternalProgress(pct) {
      const n = Math.round(Number(pct));
      if (!Number.isFinite(n) || n < 0 || n > 100) return;
      if (s.externalProgress !== null && n <= s.externalProgress) return;
      const before = computeProgress();
      s.externalProgress = n;
      if (computeProgress() > before && s.initialized && !s.terminated) markDirty();
    },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    destroy() {
      clearTimers();
      clearTimeout(retryTimer);
      listeners.clear();
    },
  };
}

/**
 * Instala las APIs en `win` (window del reproductor) para que el SCO las
 * encuentre recorriendo window.parent. Devuelve una función de limpieza.
 */
export function attachScormApi(win, runtime) {
  win.API = runtime.API;
  win.API_1484_11 = runtime.API_1484_11;
  return () => {
    if (win.API === runtime.API) delete win.API;
    if (win.API_1484_11 === runtime.API_1484_11) delete win.API_1484_11;
  };
}
