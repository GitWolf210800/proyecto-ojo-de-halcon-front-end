import test from 'node:test';
import assert from 'node:assert/strict';
import { createSSRApp } from 'vue';
import { createPinia } from 'pinia';
import { renderToString } from '@vue/server-renderer';
import { createServer } from 'vite';
import vue from '@vitejs/plugin-vue';
import { fileURLToPath } from 'node:url';
import { createServer as createHttpServer } from 'node:http';
import { brokerPiloto, conciliarFuente, copiar, nuevaFuente, nuevoCanal, prepararFuente, sugerirMuestra, validarTopico } from '../src/helpers/telemetriaCatalogo.js';
import { crearApiCatalogo } from '../src/helpers/telemetriaCatalogoApi.js';
import { useTelemetriaCatalogo } from '../src/composables/useTelemetriaCatalogo.js';

const id = 'fab1_cottonia_compactador_a143';
const topico = 'fab1/batan/compactador/cottonia/vieja/JSON';
const keys = ['presion_atmosferica', 'fab1_succion_a143', 'fab1_succion_v310_a143', 'fab1_succion_a122_a143', 'wifi_rssi'];
const muestra = { instalacion: id, descripcion: 'Cottonia · datos de prueba', direccion_ip: '192.0.2.1', programa: 'simulado',
  presion_atmosferica: 1013, fab1_succion_a143: 0, fab1_succion_v310_a143: -3, fab1_succion_a122_a143: 2, wifi_rssi: -65 };
function cottonia() {
  const suggestion = sugerirMuestra(JSON.stringify(muestra), nuevaFuente());
  return prepararFuente({ ...nuevaFuente(), id_fuente: suggestion.id_fuente, descripcion: suggestion.descripcion,
    mqtt: { ...nuevaFuente().mqtt, topico }, canales: suggestion.canales.map(({ incluir, ...c }) => c) });
}

// Simula el transporte HTTP completo. No crea sockets ni contacta servicios.
function fixture() {
  const db = { revision: 0, version_publicada: null, operacion_pendiente: null, fuentes: [], hay_mas: false };
  const operations = new Map(), requests = [];
  const flags = { role: 'SUPER_USER', deny: false, failSnapshot: false, failProcess: false, loseProcessResponse: false, processState: 'publicada', failGet: false };
  const response = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
  const api = crearApiCatalogo({ base: 'https://catalogo.invalid/', fetcher: async (url, options) => {
    assert.ok(url.startsWith('https://catalogo.invalid/api/admin/telemetria-catalogo/'));
    assert.equal(options.credentials, 'include'); assert.equal(options.cache, 'no-store');
    const parsed = new URL(url), path = parsed.pathname.replace('/api/admin/telemetria-catalogo', '');
    const body = options.body ? JSON.parse(options.body) : null;
    requests.push({ path, method: options.method, body, signal: options.signal });
    if (options.method !== 'GET') assert.equal(options.headers['Content-Type'], 'application/json');
    if (flags.deny) return response({ error: 'no_autorizado' }, 403);
    if (path === '/borrador') {
      assert.equal(parsed.search, '?limite=100');
      return flags.failGet ? response({}, 503) : response(db);
    }
    if (path.startsWith('/borrador/fuentes/')) {
      assert.equal(options.method, 'PUT');
      assert.deepEqual(Object.keys(body).sort(), ['fuente', 'revision_esperada']);
      assert.equal(path, '/borrador/fuentes/' + body.fuente.id_fuente);
      if (body.revision_esperada !== db.revision) return response({ error: 'revision_obsoleta' }, 409);
      db.fuentes = [...db.fuentes.filter(f => f.id_fuente !== body.fuente.id_fuente), copiar(body.fuente)]; db.revision++;
      return response({ revision: db.revision, cambios: 1 });
    }
    if (path === '/publicaciones') {
      assert.equal(options.method, 'POST'); assert.deepEqual(Object.keys(body), ['revision_esperada']);
      if (body.revision_esperada !== db.revision) return response({}, 409);
      const version = operations.size + 1;
      const op = { version, revision: db.revision, estado: 'pendiente', intentos: 0,
        catalogo: { esquema: 1, version, revision: db.revision, generado_en: 0, fuentes: copiar(db.fuentes) } };
      operations.set(version, op); db.operacion_pendiente = version;
      const { catalogo, ...state } = op; return response(state);
    }
    const match = /^\/publicaciones\/(\d+)(\/snapshot|\/procesar)?$/.exec(path);
    if (!match || !operations.has(Number(match[1]))) return response({}, 404);
    const op = operations.get(Number(match[1]));
    if (match[2] === '/snapshot') return flags.failSnapshot ? response({}, 503) : response(op);
    if (match[2] === '/procesar') {
      assert.equal(options.method, 'POST'); assert.deepEqual(body, { revision_esperada: op.catalogo.revision });
      op.intentos++;
      if (flags.failProcess) { op.estado = 'fallida'; return response({}, 503); }
      op.estado = flags.processState;
      if (op.estado === 'publicada') { db.version_publicada = op.version; db.operacion_pendiente = null; }
      if (flags.loseProcessResponse) throw new TypeError('Respuesta perdida simulada');
    }
    const { catalogo, ...state } = op; return response(state);
  } });
  const state = useTelemetriaCatalogo({ autorizado: () => flags.role === 'SUPER_USER', api });
  return { db, operations, requests, flags, state };
}
async function savedFixture() {
  const f = fixture(); await f.state.actualizar(); f.state.seleccionar();
  f.state.edicion.value = cottonia(); await f.state.guardar(); return f;
}

test('Cottonia: cinco números, metadatos excluidos, IDs y broker exactos', () => {
  const source = cottonia();
  assert.deepEqual(source.canales.map(c => c.clave), keys);
  assert.ok(source.canales.every(c => c.tipo === 'numero' && c.unidad === null && c.unidad_pendiente && c.id_canal === `${id}:${c.clave}`));
  assert.deepEqual(source.mqtt, { ...brokerPiloto, topico, campo_identificador: 'instalacion' });
  assert.deepEqual(source.captura, { ventana_ms: 600000, sin_datos_ms: 30000, estados: ['MARCHA', 'PARO', 'SIN_DATOS'] });
  assert.deepEqual(source.vinculos, []); assert.equal(source.vinculacion, 'pendiente');
});

test('Muestra: finitos, cero y negativos; excluye strings, booleanos y estructuras', () => {
  const sample = '{"instalacion":"prueba","descripcion":12,"direccion_ip":1,"programa":2,"a":0,"b":-1,"infinito":1e400,"texto":"4","booleano":true,"objeto":{"a":1},"lista":[1]}';
  assert.deepEqual(sugerirMuestra(sample, nuevaFuente()).canales.map(c => c.clave), ['a', 'b']);
  assert.throws(() => sugerirMuestra('[]', nuevaFuente()));
  assert.throws(() => sugerirMuestra('{', nuevaFuente()));
  assert.throws(() => sugerirMuestra(JSON.stringify(muestra), { ...nuevaFuente(), id_fuente: 'otra' }));
  assert.equal(sugerirMuestra(JSON.stringify(muestra), cottonia()).canales.length, 0);
});

test('Tópico exacto: preserva mayúsculas y rechaza comodines y suscripciones compartidas', () => {
  assert.equal(validarTopico(topico), topico);
  for (const topic of ['', 'a/+', 'a/#', '$share/grupo/a', ' a', 'a ', 'a\n']) assert.throws(() => validarTopico(topic));
});

test('Edición: protege identidad, significado, tipo, canales, unidades confirmadas y vínculos', () => {
  const original = cottonia(); original.canales[0].unidad = 'hPa'; original.canales[0].unidad_pendiente = false;
  original.vinculos = [{ id_instalacion: 11, id_instalacion_fisica: 21 }]; original.vinculacion = 'explicita';
  for (const change of [f => f.canales.pop(), f => { f.canales[0].tipo = 'estado'; }, f => { f.canales[0].significado = 'otro'; },
    f => { f.canales[0].unidad = null; }, f => { f.canales[0].clave = 'otra'; }, f => { f.id_fuente = 'otra'; }]) {
    const local = copiar(original); change(local); assert.throws(() => prepararFuente(local, original));
  }
  const local = copiar(original); local.vinculos = []; local.canales[0].etiqueta = 'Presión'; local.canales[1].unidad = 'kPa';
  const result = prepararFuente(local, original);
  assert.deepEqual(result.vinculos, original.vinculos); assert.equal(result.vinculacion, 'explicita');
  assert.equal(result.canales[0].etiqueta, 'Presión'); assert.equal(result.canales[1].unidad_pendiente, false);
});

test('Estado explícito sin unidad; claves duplicadas y metadatos rechazados', () => {
  const source = cottonia(); source.canales.push(nuevoCanal('estado_explicito', 'estado'));
  assert.deepEqual(prepararFuente(source).canales.at(-1), { id_canal: `${id}:estado_explicito`, clave: 'estado_explicito', tipo: 'estado', significado: 'estado_explicito', etiqueta: 'estado explicito', unidad: null, unidad_pendiente: false });
  source.canales.push(copiar(source.canales[0])); assert.throws(() => prepararFuente(source));
  source.canales.pop(); source.canales.push(nuevoCanal('programa')); assert.throws(() => prepararFuente(source));
});

test('SUPER_USER guarda, obtiene snapshot y publica solo después de confirmar', async () => {
  const { state: s, db, requests } = await savedFixture();
  assert.equal(db.revision, 1); assert.equal(s.modificado.value, false);
  assert.equal(requests[1].body.revision_esperada, 0);
  await s.revisar(); assert.equal(s.publicacion.value.estado, 'pendiente');
  assert.deepEqual(s.snapshot.value.catalogo.fuentes, db.fuentes);
  await s.procesar(); assert.equal(requests.filter(r => r.path.endsWith('/procesar')).length, 0);
  s.confirmado.value = true; await s.procesar();
  assert.equal(s.publicacion.value.estado, 'publicada'); assert.equal(s.borrador.value.version_publicada, 1);
});

test('Cambios locales impiden preparar una publicación', async () => {
  const { state: s, requests } = await savedFixture(); s.edicion.value.descripcion = 'Cambio local';
  assert.equal(s.puedeRevisar.value, false); await s.revisar();
  assert.equal(requests.some(r => r.path === '/publicaciones'), false);
});

test('Procesar usa la revisión del snapshot aunque el borrador haya avanzado', async () => {
  const { state: s, requests } = await savedFixture(); await s.revisar();
  s.edicion.value.descripcion = 'Borrador posterior'; await s.guardar(); assert.equal(s.borrador.value.revision, 2);
  assert.equal(s.snapshot.value.catalogo.revision, 1);
  s.confirmado.value = true; await s.procesar();
  assert.deepEqual(requests.at(-1).body, { revision_esperada: 1 });
});

test('Snapshot fallido bloquea confirmación y permite consultar la operación pendiente', async () => {
  const { state: s, flags, requests } = await savedFixture(); flags.failSnapshot = true;
  await s.revisar(); assert.equal(s.snapshot.value, null); assert.equal(s.borrador.value.operacion_pendiente, 1);
  s.confirmado.value = true; await s.procesar(); assert.equal(requests.some(r => r.path.endsWith('/procesar')), false);
  flags.failSnapshot = false; await s.consultarSnapshot(1); assert.equal(s.snapshot.value.version, 1); assert.equal(s.confirmado.value, false);
});

test('Publicación fallida permite consultar y reintentar; Procesando no es Publicada', async () => {
  const { state: s, flags, operations } = await savedFixture(); await s.revisar(); flags.failProcess = true;
  s.confirmado.value = true; await s.procesar(); assert.equal(s.borrador.value.version_publicada, null);
  await s.consultarEstado(); assert.equal(s.publicacion.value.estado, 'fallida');
  flags.failProcess = false; flags.processState = 'procesando'; s.confirmado.value = true; await s.procesar();
  assert.equal(s.publicacion.value.estado, 'procesando'); assert.equal(s.borrador.value.version_publicada, null);
  operations.get(1).estado = 'publicada'; await s.consultarEstado();
  assert.equal(s.publicacion.value.estado, 'publicada'); assert.equal(s.borrador.value.version_publicada, 1);
});

test('Respuesta perdida al procesar se recupera consultando sin publicar de nuevo', async () => {
  const { state: s, flags, requests } = await savedFixture(); await s.revisar(); flags.loseProcessResponse = true;
  s.confirmado.value = true; await s.procesar(); assert.equal(s.borrador.value.version_publicada, null);
  await s.consultarEstado(); assert.equal(s.publicacion.value.estado, 'publicada');
  assert.equal(requests.filter(r => r.path.endsWith('/procesar')).length, 1);
});

test('409 conserva edición, exige actualizar y revisar; preserva nuevos canales, unidades y vínculos', async () => {
  const { state: s, db, requests } = await savedFixture();
  s.edicion.value.descripcion = 'Edición local'; db.revision++;
  db.fuentes[0].descripcion = 'Edición remota'; db.fuentes[0].canales[0].unidad = 'hPa'; db.fuentes[0].canales[0].unidad_pendiente = false;
  db.fuentes[0].canales.push({ ...nuevoCanal('nuevo_remoto', 'estado'), id_canal: `${id}:nuevo_remoto` });
  db.fuentes[0].vinculos = [{ id_instalacion: 11, id_instalacion_fisica: 21 }]; db.fuentes[0].vinculacion = 'explicita';
  await s.guardar(); assert.equal(s.conflicto.value, true); assert.equal(s.edicion.value.descripcion, 'Edición local');
  const n = requests.length; await s.guardar(); assert.equal(requests.length, n);
  s.aceptarRevision(); assert.equal(s.conflicto.value, true);
  await s.actualizar(); assert.equal(s.remota.value.descripcion, 'Edición remota'); assert.equal(s.edicion.value.descripcion, 'Edición local');
  assert.equal(s.revisionEdicion.value, 1); s.aceptarRevision(); assert.equal(s.revisionEdicion.value, 2);
  await s.guardar(); assert.equal(db.fuentes[0].descripcion, 'Edición local'); assert.equal(db.fuentes[0].canales[0].unidad, 'hPa');
  assert.equal(db.fuentes[0].canales.at(-1).tipo, 'estado'); assert.equal(db.fuentes[0].vinculos[0].id_instalacion_fisica, 21);
});

test('Actualizar no reemplaza silenciosamente una edición con revisión anterior', async () => {
  const { state: s, db } = await savedFixture(); s.edicion.value.descripcion = 'Local'; db.revision++;
  await s.actualizar(); assert.equal(s.conflicto.value, true); assert.equal(s.edicion.value.descripcion, 'Local'); assert.equal(s.revisionEdicion.value, 1);
});

test('La conciliación de un alta concurrente conserva la identidad del servidor', () => {
  const local = cottonia(), remote = cottonia(); local.canales[0].tipo = 'estado'; local.canales[0].significado = 'otro';
  remote.canales[0].unidad = 'hPa'; remote.canales[0].unidad_pendiente = false;
  const result = conciliarFuente(local, remote);
  assert.equal(result.canales[0].tipo, 'numero'); assert.equal(result.canales[0].significado, 'presion_atmosferica'); assert.equal(result.canales[0].unidad, 'hPa');
});

test('403 detiene futuras solicitudes y conserva la edición', async () => {
  const { state: s, flags, requests } = await savedFixture(); s.edicion.value.descripcion = 'Local'; flags.deny = true;
  await s.guardar(); assert.equal(s.denegado.value, true); assert.equal(s.edicion.value.descripcion, 'Local');
  const count = requests.length; await s.guardar(); await s.actualizar(); await s.consultarSnapshot(1); assert.equal(requests.length, count);
});

test('Otro rol no puede iniciar solicitudes; cancelar aborta la consulta', async () => {
  const { state: s, flags, requests } = fixture(); flags.role = 'OPERARIO'; await s.actualizar(); assert.equal(requests.length, 0);
  flags.role = 'SUPER_USER'; await s.actualizar(); s.cancelar(); assert.equal(requests[0].signal.aborted, true);
  await s.actualizar(); assert.equal(requests.length, 1);
});

test('Borrador incompleto o lectura fallida no habilitan altas', async () => {
  const { state: s, flags, db } = fixture(); flags.failGet = true; await s.actualizar(); s.seleccionar(); assert.equal(s.edicion.value, null);
  flags.failGet = false; db.hay_mas = true; await s.actualizar(); assert.equal(s.borrador.value, null);
});

test('Componentes Vue: el engranaje solo se renderiza para SUPER_USER', async () => {
  const storage = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  const server = await createServer({ configFile: false, envFile: false, plugins: [vue()],
    root: fileURLToPath(new URL('../', import.meta.url)),
    resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
    server: { middlewareMode: true, hmr: { server: createHttpServer() } }, appType: 'custom' });
  try {
    const { default: Settings } = await server.ssrLoadModule('/src/components/componentesVue/Settings.vue');
    const { default: Modal } = await server.ssrLoadModule('/src/components/componentesVue/TelemetriaCatalogoModal.vue');
    const { useDataUserStore } = await server.ssrLoadModule('/src/stores/dataUserStore.js');
    for (const role of [null, 'OPERARIO', 'ADMIN_LIMITES', 'SUPER_USER']) {
      const pinia = createPinia(); useDataUserStore(pinia).dataUser = role ? { rol: role } : null;
      const app = createSSRApp(Settings); app.use(pinia);
      const html = await renderToString(app);
      assert.equal(html.includes('aria-label="Administración"'), role === 'SUPER_USER');
    }
    const pinia = createPinia(); useDataUserStore(pinia).dataUser = { rol: 'SUPER_USER' };
    const context = {}, app = createSSRApp(Modal); app.use(pinia); await renderToString(app, context);
    assert.match(context.teleports.body, /Catálogo de telemetría/);
    assert.match(context.teleports.body, /aria-labelledby="catalogo-title"/);
  } finally { await server.close(); if (storage === undefined) delete globalThis.localStorage; else globalThis.localStorage = storage; }
});
