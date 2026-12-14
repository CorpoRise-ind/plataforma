// Pruebas del motor SCORM: `npm test`
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createScormRuntime,
  formatDuration2004,
  formatTimespan12,
  parseDuration2004,
  parseTimespan12,
} from '../lib/scorm/scormApi.js';

const learner = { id: 'u-1', name: 'Ana López' };

function makeRuntime(extra = {}) {
  const saved = [];
  const rt = createScormRuntime({
    learner,
    commitDebounceMs: 0,
    autosaveMs: 0,
    onCommit: async (snap) => { saved.push(snap); },
    ...extra,
  });
  return { rt, saved };
}

test('formatos de tiempo', () => {
  assert.equal(parseTimespan12('0001:02:03.50'), 3723.5);
  assert.equal(parseTimespan12('00:00:10'), 10);
  assert.equal(parseTimespan12('bad'), null);
  assert.equal(parseDuration2004('PT1H2M3S'), 3723);
  assert.equal(parseDuration2004('P1D'), 86400);
  assert.equal(parseDuration2004('PT'), null);
  assert.equal(parseDuration2004('P'), null);
  assert.equal(formatTimespan12(3723.5), '0001:02:03.50');
  assert.equal(formatDuration2004(3723), 'PT1H2M3S');
});

test('SCORM 1.2: flujo típico de Articulate Rise y reanudación en otro dispositivo', async () => {
  const { rt, saved } = makeRuntime({ version: '1.2' });
  const api = rt.API;

  assert.equal(api.LMSGetValue('cmi.core.lesson_status'), '');
  assert.equal(api.LMSGetLastError(), '301'); // antes de inicializar

  assert.equal(api.LMSInitialize(''), 'true');
  assert.equal(api.LMSGetValue('cmi.core.entry'), 'ab-initio');
  assert.equal(api.LMSGetValue('cmi.core.lesson_status'), 'not attempted');
  assert.equal(api.LMSGetValue('cmi.suspend_data'), '');
  assert.equal(api.LMSGetLastError(), '0');
  assert.equal(api.LMSGetValue('cmi.core.student_name'), 'Ana López');

  const bigSuspend = 'x'.repeat(12000); // > 4096: Rise lo excede y debe aceptarse
  assert.equal(api.LMSSetValue('cmi.core.lesson_status', 'incomplete'), 'true');
  assert.equal(api.LMSSetValue('cmi.core.lesson_location', '#/lessons/abc123'), 'true');
  assert.equal(api.LMSSetValue('cmi.suspend_data', bigSuspend), 'true');
  assert.equal(api.LMSSetValue('cmi.core.score.raw', '80'), 'true');
  assert.equal(api.LMSCommit(''), 'true');
  await rt.flush();

  const last = saved.at(-1);
  assert.equal(last.lesson_status, 'incomplete');
  assert.equal(last.lesson_location, '#/lessons/abc123');
  assert.equal(last.suspend_data.length, 12000);
  assert.equal(last.score, 80);
  assert.equal(last.session_count, 1);

  assert.equal(api.LMSSetValue('cmi.core.session_time', '0000:10:00.00'), 'true');
  assert.equal(api.LMSSetValue('cmi.core.exit', 'suspend'), 'true');
  assert.equal(api.LMSFinish(''), 'true');
  await rt.flush();
  assert.equal(saved.at(-1).total_time_seconds, 600);

  // Otro navegador / celular: se inyectan suspend_data y lesson_location
  const { rt: rt2 } = makeRuntime({ version: '1.2', initial: saved.at(-1) });
  rt2.API.LMSInitialize('');
  assert.equal(rt2.API.LMSGetValue('cmi.core.entry'), 'resume');
  assert.equal(rt2.API.LMSGetValue('cmi.suspend_data'), bigSuspend);
  assert.equal(rt2.API.LMSGetValue('cmi.core.lesson_location'), '#/lessons/abc123');
  assert.equal(rt2.API.LMSGetValue('cmi.core.lesson_status'), 'incomplete');
  assert.equal(rt2.API.LMSGetValue('cmi.core.total_time'), '0000:10:00.00');
  assert.equal(rt2.API.LMSGetValue('cmi.core.score.raw'), '80');
});

test('SCORM 1.2: validaciones y códigos de error', () => {
  const { rt } = makeRuntime({ version: '1.2' });
  const api = rt.API;
  api.LMSInitialize('');
  assert.equal(api.LMSInitialize(''), 'false');
  assert.equal(api.LMSGetLastError(), '101');

  assert.equal(api.LMSSetValue('cmi.core.student_id', 'hack'), 'false');
  assert.equal(api.LMSGetLastError(), '403');
  assert.equal(api.LMSGetValue('cmi.core.exit'), '');
  assert.equal(api.LMSGetLastError(), '404');
  assert.equal(api.LMSSetValue('cmi.core.lesson_status', 'not attempted'), 'false');
  assert.equal(api.LMSGetLastError(), '405');
  assert.equal(api.LMSSetValue('cmi.core.score.raw', 'abc'), 'false');
  assert.equal(api.LMSGetLastError(), '405');
  assert.equal(api.LMSSetValue('cmi.core._children', 'x'), 'false');
  assert.equal(api.LMSGetLastError(), '402');
  assert.equal(api.LMSGetValue('cmi.core._children').includes('lesson_status'), true);
  assert.equal(api.LMSGetValue('cmi.core.lesson_status._children'), '');
  assert.equal(api.LMSGetLastError(), '202');
  assert.equal(api.LMSGetValue('cmi.foo'), '');
  assert.equal(api.LMSGetLastError(), '401');

  // Interacciones: solo escritura, en orden
  assert.equal(api.LMSGetValue('cmi.interactions._count'), '0');
  assert.equal(api.LMSSetValue('cmi.interactions.1.id', 'q2'), 'false');
  assert.equal(api.LMSGetLastError(), '201');
  assert.equal(api.LMSSetValue('cmi.interactions.0.id', 'q1'), 'true');
  assert.equal(api.LMSSetValue('cmi.interactions.0.type', 'choice'), 'true');
  assert.equal(api.LMSSetValue('cmi.interactions.0.result', 'correct'), 'true');
  assert.equal(api.LMSGetValue('cmi.interactions._count'), '1');
  assert.equal(api.LMSGetValue('cmi.interactions.0.id'), '');
  assert.equal(api.LMSGetLastError(), '404');

  assert.equal(api.LMSSetValue('cmi.objectives.0.id', 'obj1'), 'true');
  assert.equal(api.LMSSetValue('cmi.objectives.0.status', 'passed'), 'true');
  assert.equal(api.LMSGetValue('cmi.objectives.0.status'), 'passed');
  assert.equal(api.LMSGetValue('cmi.objectives._count'), '1');
  assert.equal(rt.getSnapshot().cmi_data.elements['cmi.objectives.0.status'], 'passed');
});

test('SCORM 2004: flujo completo, 403 en valores no inicializados y cálculo de estado', async () => {
  const { rt, saved } = makeRuntime({ version: '2004' });
  const api = rt.API_1484_11;

  assert.equal(api.Initialize(''), 'true');
  assert.equal(api.GetValue('cmi._version'), '1.0');
  assert.equal(api.GetValue('cmi.entry'), 'ab-initio');
  assert.equal(api.GetValue('cmi.completion_status'), 'unknown');
  assert.equal(api.GetValue('cmi.location'), '');
  assert.equal(api.GetLastError(), '403');
  assert.equal(api.GetValue('cmi.suspend_data'), '');
  assert.equal(api.GetLastError(), '403');

  assert.equal(api.SetValue('cmi.completion_status', 'incomplete'), 'true');
  assert.equal(api.SetValue('cmi.progress_measure', '0.4'), 'true');
  assert.equal(api.SetValue('cmi.location', '#/lessons/xyz'), 'true');
  assert.equal(api.SetValue('cmi.suspend_data', '{"v":2,"d":[1,2,3]}'), 'true');
  api.Commit('');
  await rt.flush();
  assert.equal(saved.at(-1).lesson_status, 'incomplete');
  assert.equal(saved.at(-1).progress_percentage, 40);

  assert.equal(api.SetValue('cmi.score.scaled', '1.5'), 'false');
  assert.equal(api.GetLastError(), '407');
  assert.equal(api.SetValue('cmi.success_status', 'maybe'), 'false');
  assert.equal(api.GetLastError(), '406');
  assert.equal(api.SetValue('cmi.learner_id', 'x'), 'false');
  assert.equal(api.GetLastError(), '404');
  assert.equal(api.GetValue('cmi.exit'), '');
  assert.equal(api.GetLastError(), '405');

  // Dependencia: id antes que los demás campos
  assert.equal(api.SetValue('cmi.interactions.0.type', 'choice'), 'false');
  assert.equal(api.GetLastError(), '408');
  assert.equal(api.SetValue('cmi.interactions.0.id', 'q1'), 'true');
  assert.equal(api.SetValue('cmi.interactions.0.type', 'choice'), 'true');
  assert.equal(api.SetValue('cmi.interactions.0.result', 'incorrect'), 'true');
  assert.equal(api.GetValue('cmi.interactions.0.result'), 'incorrect');
  assert.equal(api.GetValue('cmi.interactions._count'), '1');

  assert.equal(api.SetValue('cmi.completion_status', 'completed'), 'true');
  assert.equal(api.SetValue('cmi.success_status', 'passed'), 'true');
  assert.equal(api.SetValue('cmi.score.scaled', '0.85'), 'true');
  assert.equal(api.SetValue('cmi.session_time', 'PT1H2M3S'), 'true');
  assert.equal(api.SetValue('cmi.exit', 'normal'), 'true');
  assert.equal(api.Terminate(''), 'true');
  assert.equal(api.Terminate(''), 'false');
  assert.equal(api.GetLastError(), '113');
  await rt.flush();

  const last = saved.at(-1);
  assert.equal(last.scorm_version, '2004');
  assert.equal(last.lesson_status, 'passed');
  assert.equal(last.score, 85);
  assert.equal(last.progress_percentage, 100);
  assert.equal(last.total_time_seconds, 3723);
  assert.equal(last.cmi_data._core.completion_status, 'completed');

  const { rt: rt2 } = makeRuntime({ version: '2004', initial: last });
  rt2.API_1484_11.Initialize('');
  assert.equal(rt2.API_1484_11.GetValue('cmi.entry'), 'resume');
  assert.equal(rt2.API_1484_11.GetValue('cmi.location'), '#/lessons/xyz');
  assert.equal(rt2.API_1484_11.GetValue('cmi.completion_status'), 'completed');
  assert.equal(rt2.API_1484_11.GetValue('cmi.success_status'), 'passed');
  assert.equal(rt2.API_1484_11.GetValue('cmi.total_time'), 'PT1H2M3S');
});

test('el progreso externo (heurística Rise) solo sube y 100% se reserva para completados', async () => {
  const { rt, saved } = makeRuntime({ version: '1.2' });
  rt.API.LMSInitialize('');
  rt.setExternalProgress(35);
  rt.setExternalProgress(20);
  assert.equal(rt.getProgress(), 35);
  rt.setExternalProgress(100);
  assert.equal(rt.getProgress(), 99);
  rt.API.LMSSetValue('cmi.core.lesson_status', 'completed');
  assert.equal(rt.getProgress(), 100);
  await rt.flush();
  assert.equal(saved.at(-1).progress_percentage, 100);
});

test('reintenta el guardado si la red falla', async () => {
  let calls = 0;
  const rt = createScormRuntime({
    learner,
    version: '1.2',
    commitDebounceMs: 0,
    autosaveMs: 0,
    onCommit: async () => {
      calls += 1;
      if (calls === 1) throw new Error('offline');
    },
  });
  rt.API.LMSInitialize('');
  rt.API.LMSSetValue('cmi.core.lesson_location', 'p1');
  await rt.flush();
  assert.equal(calls, 1);
  assert.equal(rt.isDirty, true); // quedó pendiente
  await rt.flush();
  assert.equal(calls, 2);
  assert.equal(rt.isDirty, false);
  rt.destroy();
});

test('ambas APIs comparten estado pero solo una sesión puede inicializarse', () => {
  const { rt } = makeRuntime({ version: '1.2' });
  assert.equal(rt.API_1484_11.Initialize(''), 'true');
  assert.equal(rt.API.LMSInitialize(''), 'false');
  assert.equal(rt.activeVersion, '2004');
  rt.destroy();
});
