import test from 'node:test';
import assert from 'node:assert/strict';
import { ref } from 'vue';
import { nuevaFuente, nuevoCanal, sugerirMuestra, aplicarSugerencias, combinarSugerencias } from '../src/helpers/telemetriaCatalogo.js';
import { crearApiCatalogo } from '../src/helpers/telemetriaCatalogoApi.js';
import { useMuestraTelemetria, ESPERA_MUESTRA_MS } from '../src/composables/useMuestraTelemetria.js';

const sample = () => ({ instalacion: 'cottonia_nueva', descripcion: 'Cottonia simulada', cero: 0, negativo: -3,
  marcha: 'MARCHA', paro: 'PARO', sin_datos: 'SIN_DATOS', texto: 'marcha', booleano: false, lista: [1], objeto: { valor: 1 }, vacio: null,
  direccion_ip: '192.0.2.1', programa: 'simulado' });
const reply = () => ({ muestra: sample(), campos_no_configurables: ['texto', 'booleano', 'lista', 'objeto', 'vacio'], recibida_en: 1794484800123 });
const diferida = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
function fixture(t, fetcher) {
  const edicion = ref(nuevaFuente()); edicion.value.mqtt.topico = 'SIN/PUBLICAR/JSON';
  const clock = { timers: [], cleared: [] }, requests = [], auth = { allowed: true, denied: false };
  const api = crearApiCatalogo({ base: 'http://express.invalid', fetcher: async (url, options) => {
    assert.equal(url, 'http://express.invalid/api/admin/telemetria-catalogo/muestra-mqtt');
    assert.equal(options.method, 'POST'); assert.equal(options.credentials, 'include'); assert.equal(options.headers['Content-Type'], 'application/json');
    assert.equal(Object.hasOwn(options.headers, 'Authorization'), false);
    requests.push({ ...options, body: JSON.parse(options.body) });
    return fetcher ? fetcher(options) : new Response(JSON.stringify(reply()));
  } });
  const s = useMuestraTelemetria({ edicion, autorizado: () => auth.allowed, alDenegar: () => { auth.denied = true; auth.allowed = false; }, api,
    programar(fn, ms) { const timer = { fn, ms }; clock.timers.push(timer); return timer; }, desprogramar(timer) { clock.cleared.push(timer); } });
  t.after(s.cerrar); return { s, edicion, clock, requests, auth };
}

test('JSON y MQTT proponen números finitos (incluido cero) y solo estados explícitos', () => {
  const p = sugerirMuestra(JSON.stringify(sample()), nuevaFuente());
  assert.deepEqual(p.canales.map(c => [c.clave, c.tipo]), [['cero', 'numero'], ['negativo', 'numero'], ['marcha', 'estado'], ['paro', 'estado'], ['sin_datos', 'estado']]);
  assert.ok(p.canales.every(c => c.unidad === null && c.unidad_pendiente === (c.tipo === 'numero')));
  assert.deepEqual(p.campos_no_configurables.map(c => c.clave), ['texto', 'booleano', 'lista', 'objeto', 'vacio']);
  assert.ok(!p.campos_no_configurables.some(c => ['instalacion', 'descripcion', 'direccion_ip', 'programa'].includes(c.clave)));
});

test('Combinación por clave conserva canales existentes, unidades y cambios manuales', () => {
  const source = nuevaFuente(); source.descripcion = 'Descripción manual';
  source.canales = [{ ...nuevoCanal('cero'), etiqueta: 'Etiqueta manual', unidad: 'bar', unidad_pendiente: false }, nuevoCanal('manual')];
  const p = sugerirMuestra(JSON.stringify(sample()), source); p.canales[0].incluir = false; p.descripcion = 'Sugerencia revisada';
  const combined = combinarSugerencias(p, sugerirMuestra(JSON.stringify({ ...sample(), nuevo: 1 }), source));
  assert.equal(combined.canales.find(c => c.clave === 'negativo').incluir, false); assert.equal(combined.descripcion, 'Sugerencia revisada');
  // Incluso si se agregó manualmente después de recibir la propuesta.
  source.canales.push({ ...nuevoCanal('nuevo'), etiqueta: 'Creado mientras esperaba', unidad: 'Pa', unidad_pendiente: false });
  const applied = aplicarSugerencias(source, combined);
  assert.deepEqual(applied.canales.slice(0, 3), source.canales); assert.equal(applied.descripcion, 'Descripción manual');
  assert.equal(applied.canales.filter(c => c.clave === 'nuevo').length, 1); assert.equal(applied.id_fuente, 'cottonia_nueva');
  assert.ok(!applied.canales.some(c => c.clave === 'negativo'));
});

test('Detección de tópico sin publicar completa ID vacío y solo propone, sin guardar/publicar', async t => {
  const { s, requests, edicion } = fixture(t); const pending = s.detectarMqtt(); assert.equal(s.esperandoMuestra.value, true); await pending;
  assert.deepEqual(requests[0].body, { id_broker: edicion.value.mqtt.id_broker, topico: 'SIN/PUBLICAR/JSON' });
  assert.equal(edicion.value.id_fuente, 'cottonia_nueva'); assert.equal(edicion.value.canales.length, 0); assert.equal(s.sugerencia.value.canales.length, 5);
  s.aplicarSugerencia(); assert.equal(edicion.value.canales.length, 5); assert.equal(requests.length, 1);
});

test('ID ingresado se envía; una muestra de otra fuente se rechaza', async t => {
  const { s, requests, edicion } = fixture(t); edicion.value.id_fuente = 'otra'; await s.detectarMqtt();
  assert.equal(requests[0].body.id_fuente, 'otra'); assert.equal(s.sugerencia.value, null); assert.match(s.errorMuestra.value, /no coincide/);
  assert.equal(edicion.value.id_fuente, 'otra');
});

test('JSON conserva las mismas propuestas y combinar muestras respeta la selección manual', async t => {
  const { s, edicion } = fixture(t); s.analizarMuestra(JSON.stringify(sample()));
  s.sugerencia.value.canales[0].incluir = false; s.sugerencia.value.descripcion = 'Revisada';
  edicion.value.canales.push({ ...nuevoCanal('negativo'), etiqueta: 'Manual' }); await s.detectarMqtt();
  assert.equal(s.sugerencia.value.canales[0].incluir, false); assert.equal(s.sugerencia.value.descripcion, 'Revisada');
  s.aplicarSugerencia(); assert.equal(edicion.value.canales.find(c => c.clave === 'negativo').etiqueta, 'Manual');
  assert.equal(edicion.value.canales.some(c => c.clave === 'cero'), false);
});

test('Cancelar descarta respuestas tardías aunque el transporte ignore abort', async t => {
  const deferred = diferida(); const { s, requests, edicion } = fixture(t, () => deferred.promise);
  const run = s.detectarMqtt(); s.cancelarDeteccion(); await run;
  assert.equal(requests[0].signal.aborted, true); assert.equal(s.esperandoMuestra.value, false);
  deferred.resolve(new Response(JSON.stringify(reply()))); await Promise.resolve(); await Promise.resolve();
  assert.equal(s.sugerencia.value, null); assert.equal(edicion.value.id_fuente, '');
});

test('Cambiar tópico, broker, host, puerto o fuente invalida la respuesta en vuelo', async t => {
  for (const change of [f => { f.mqtt.topico = 'OTRO/JSON'; }, f => { f.mqtt.id_broker = 'otro'; },
    f => { f.mqtt.host = '192.0.2.2'; }, f => { f.mqtt.puerto = 1884; }, f => { f.id_fuente = 'otra'; }]) {
    const deferred = diferida(); const { s, requests, edicion } = fixture(t, () => deferred.promise);
    const run = s.detectarMqtt(); change(edicion.value); await run; assert.equal(requests[0].signal.aborted, true);
    deferred.resolve(new Response(JSON.stringify(reply()))); await Promise.resolve(); assert.equal(s.sugerencia.value, null);
  }
  const deferred = diferida(); const { s, edicion } = fixture(t, () => deferred.promise);
  const run = s.detectarMqtt(); edicion.value = { ...edicion.value }; await run;
  deferred.resolve(new Response(JSON.stringify(reply()))); await Promise.resolve(); assert.equal(s.sugerencia.value, null);
});

test('Cerrar el formulario cancela y no permite iniciar otra detección', async t => {
  const deferred = diferida(); const { s, requests } = fixture(t, () => deferred.promise);
  const run = s.detectarMqtt(); s.cerrar(); await run; assert.equal(requests[0].signal.aborted, true);
  deferred.resolve(new Response(JSON.stringify(reply()))); await s.detectarMqtt(); assert.equal(requests.length, 1); assert.equal(s.sugerencia.value, null);
});

test('Timeout local de 15 segundos cancela y explica que no llegó una muestra válida', async t => {
  const deferred = diferida(); const { s, clock, requests } = fixture(t, () => deferred.promise);
  const run = s.detectarMqtt(); assert.equal(clock.timers[0].ms, 15000); assert.equal(ESPERA_MUESTRA_MS, 15000);
  clock.timers[0].fn(); await run; assert.match(s.errorMuestra.value, /ningún mensaje válido en 15 segundos/); assert.equal(requests[0].signal.aborted, true);
  deferred.resolve(new Response(JSON.stringify(reply()))); await Promise.resolve(); assert.equal(s.sugerencia.value, null);
});

test('Un resultado viejo no altera una detección nueva; edición manual durante espera se conserva', async t => {
  const first = diferida(), second = diferida(); let n = 0;
  const { s, edicion } = fixture(t, () => ++n === 1 ? first.promise : second.promise);
  const run1 = s.detectarMqtt(); s.cancelarDeteccion(); const run2 = s.detectarMqtt();
  first.resolve(new Response(JSON.stringify(reply()))); await run1; assert.equal(s.esperandoMuestra.value, true);
  edicion.value.canales.push({ ...nuevoCanal('cero'), etiqueta: 'Manual', unidad: 'Pa', unidad_pendiente: false });
  second.resolve(new Response(JSON.stringify(reply()))); await run2; s.aplicarSugerencia();
  assert.equal(edicion.value.canales[0].etiqueta, 'Manual'); assert.equal(edicion.value.canales[0].unidad, 'Pa');
});

test('408, 409 y 503 tienen mensajes de detección y no conflictos de borrador', async t => {
  for (const [status, expected] of [[408, /15 segundos/], [409, /detección en curso/], [503, /no está disponible/]]) {
    const { s } = fixture(t, () => new Response('{}', { status })); await s.detectarMqtt();
    assert.match(s.errorMuestra.value, expected); assert.doesNotMatch(s.errorMuestra.value, /revisión|borrador/);
  }
});

test('Permiso y validación local detienen detección; denegación del servidor bloquea reintentos', async t => {
  const { s, requests, auth, edicion } = fixture(t); auth.allowed = false; await s.detectarMqtt(); assert.equal(requests.length, 0);
  auth.allowed = true; edicion.value.mqtt.topico = '$share/g/a'; await s.detectarMqtt(); assert.equal(requests.length, 0);
  const denied = fixture(t, () => new Response('{}', { status: 403 })); await denied.s.detectarMqtt();
  assert.equal(denied.auth.denied, true); await denied.s.detectarMqtt(); assert.equal(denied.requests.length, 1);
});
