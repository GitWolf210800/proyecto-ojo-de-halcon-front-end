import test from 'node:test';
import assert from 'node:assert/strict';
import { createSSRApp } from 'vue';
import { createPinia } from 'pinia';
import { renderToString } from '@vue/server-renderer';
import { createServer } from 'vite';
import vue from '@vitejs/plugin-vue';
import { createServer as createHttpServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { useTopologia } from '../src/composables/useTopologia.js';
import { crearApiTopologia } from '../src/helpers/topologiaApi.js';
import { puedeAdministrarTopologia, contarConexiones, esAtajoSupr } from '../src/helpers/topologia.js';

const copy = value => structuredClone(value);
const instalaciones = [{ id_instalacion_fisica: 101, nombre: 'V392', fabrica: '3' },
  { id_instalacion_fisica: 102, nombre: 'V310', fabrica: '3' }, { id_instalacion_fisica: 103, nombre: 'A143', fabrica: '1' },
  { id_instalacion_fisica: 104, nombre: 'V310', fabrica: '9' }];
const empty = () => ({ revision: 0, nodos: [], conexiones: [], instalaciones: [] });
function fixture() {
  const f = { data: empty(), role: 'SUPER_USER', requests: [], confirmaciones: [], confirma: true };
  let next = 0;
  f.api = async (path, options = {}) => {
    f.requests.push({ path, ...options });
    if (path.startsWith('/instalaciones-fisicas')) return { elementos: copy(instalaciones.filter(i => i.nombre.toLowerCase().includes(new URLSearchParams(path.split('?')[1]).get('q').toLowerCase()))), siguiente_despues: null };
    if (options.method === 'PUT') {
      if (f.data.revision !== options.body.revision_esperada) { const e = new Error('Conflicto'); e.status = 409; throw e; }
      const { nodos, conexiones } = options.body;
      f.data = { revision: f.data.revision + 1, nodos: copy(nodos), conexiones: copy(conexiones), instalaciones: copy(instalaciones) };
    }
    return copy(f.data);
  };
  f.create = () => useTopologia({ autorizado: () => puedeAdministrarTopologia(f.role), api: f.api,
    confirmar: text => { f.confirmaciones.push(text); return f.confirma; }, nuevoId: () => `conexion-${++next}` });
  return f;
}
async function construido() {
  const f = fixture(), s = f.create(); await s.cargar();
  instalaciones.slice(0, 3).forEach(s.agregar); s.conectar(101, 102); s.conectar(102, 103);
  return { f, s };
}

test('API usa VITE/base, credenciales y JSON; rechazos no exponen detalles internos', async () => {
  let call;
  const api = crearApiTopologia({ base: 'https://api.example/', fetcher: async (...args) => { call = args; return { ok: true, json: async () => empty() }; } });
  await api('/borrador', { method: 'PUT', body: { revision_esperada: 0 } });
  assert.equal(call[0], 'https://api.example/api/admin/topologia/borrador'); assert.equal(call[1].credentials, 'include');
  assert.equal(call[1].headers['Content-Type'], 'application/json'); assert.equal(JSON.parse(call[1].body).revision_esperada, 0);
  const denied = crearApiTopologia({ fetcher: async () => ({ ok: false, status: 403, json: () => { throw new Error('no leer'); } }) });
  await assert.rejects(denied('/borrador'), e => e.status === 403 && /SUPER_USER/.test(e.message));
});
test('Agregar o seleccionar por ID: nombres iguales no fusionan instalaciones', async () => {
  const f = fixture(), s = f.create(); await s.cargar(); await s.buscar('V310');
  assert.equal(s.resultados.value.length, 2); s.resultados.value.forEach(s.agregar); s.agregar(instalaciones[1]);
  assert.deepEqual(s.grafo.value.nodos.map(n => n.id_instalacion_fisica), [102, 104]); assert.equal(s.seleccion.value.id, 102); s.cerrar();
});
test('Mover, conectar, guardar y recargar otra instancia recupera el borrador persistido', async () => {
  const { f, s } = await construido(); s.mover(101, 80, 120); s.mover(102, 2000, -40);
  assert.equal(s.grafo.value.nodos[1].x, 660); assert.equal(s.grafo.value.nodos[1].y, 12);
  await s.guardar(); const saved = JSON.parse(JSON.stringify(s.grafo.value)); assert.equal(s.modificado.value, false); s.cerrar();
  const reloaded = f.create(); await reloaded.cargar(); assert.deepEqual(JSON.parse(JSON.stringify(reloaded.grafo.value)), saved);
  assert.equal(reloaded.revision.value, 1); assert.equal(reloaded.nombre(102), 'V310'); reloaded.cerrar();
});
test('Conexiones dirigidas: duplicadas, bucles e inversión existente se rechazan', async () => {
  const { s } = await construido(); s.conectar(101, 101); s.conectar(101, 102); assert.equal(s.grafo.value.conexiones.length, 2);
  s.conectar(102, 101); s.seleccionar('conexion', 'conexion-1'); s.invertir(); assert.match(s.error.value, /inversa/);
  s.seleccionar('conexion', 'conexion-2'); s.invertir(); assert.equal(s.grafo.value.conexiones[1].desde, 103); s.cerrar();
});
test('Eliminar nodo pide confirmación con cuenta exacta; cancelar preserva nodos y aristas', async () => {
  const { f, s } = await construido(); const before = JSON.stringify(s.grafo.value);
  s.seleccionar('nodo', 102); f.confirma = false; s.eliminarSeleccion();
  assert.equal(JSON.stringify(s.grafo.value), before); assert.match(f.confirmaciones[0], /2 conexiones/); assert.match(f.confirmaciones[0], /#102/);
  f.confirma = true; s.eliminarSeleccion(); assert.equal(s.grafo.value.nodos.length, 2); assert.equal(s.grafo.value.conexiones.length, 0);
  assert.equal(contarConexiones(s.grafo.value, 101), 0); s.seleccionar('nodo', 101); s.eliminarSeleccion(); assert.match(f.confirmaciones.at(-1), /0 conexiones/); s.cerrar();
});
test('Supr respeta texto, composición, modificadores, arrastre y cancelación', async () => {
  const { f, s } = await construido(); f.confirma = false; s.seleccionar('nodo', 102);
  let prevented = 0; const event = { key: 'Delete', target: { closest: () => null }, preventDefault() { prevented++; } };
  for (const change of [{ repeat: true }, { isComposing: true }, { ctrlKey: true }, { target: { closest: () => ({}) } }, { target: { isContentEditable: true } }]) assert.equal(esAtajoSupr({ ...event, ...change }), false);
  s.teclado(event, true); assert.equal(prevented, 0); s.teclado(event); assert.equal(prevented, 1); assert.equal(f.confirmaciones.length, 1); s.cerrar();
});
test('409 preserva edición; revisar no la reemplaza y aceptar revisión requiere otro guardado', async () => {
  const { f, s } = await construido(); const local = JSON.stringify(s.grafo.value); f.data.revision++;
  await s.guardar(); assert.equal(s.conflicto.value, true); assert.equal(JSON.stringify(s.grafo.value), local);
  const count = f.requests.length; await s.guardar(); assert.equal(f.requests.length, count);
  await s.revisarServidor(); assert.equal(s.remoto.value.revision, 1); assert.equal(JSON.stringify(s.grafo.value), local);
  s.resolverConflicto(true); assert.equal(f.data.nodos.length, 0); assert.equal(s.revision.value, 1);
  await s.guardar(); assert.equal(f.data.nodos.length, 3); assert.equal(f.data.revision, 2); s.cerrar();
});
test('Actualizar con cambios locales requiere revisar; también permite elegir servidor', async () => {
  const { f, s } = await construido(); await s.cargar(); assert.equal(s.grafo.value.nodos.length, 3); assert.ok(s.remoto.value);
  s.resolverConflicto(false); assert.equal(s.grafo.value.nodos.length, 0); assert.equal(s.modificado.value, false); s.cerrar();
});
test('Otros roles no operan; 403 del servidor detiene búsquedas y guardados', async () => {
  const f = fixture(); f.role = 'ADMIN_LIMITES'; const s = f.create(); await s.cargar(); await s.buscar('V310'); assert.equal(f.requests.length, 0); s.cerrar();
  let calls = 0; const denied = useTopologia({ autorizado: () => true, api: async () => { calls++; const e = new Error('denegado'); e.status = 403; throw e; } });
  await denied.cargar(); await denied.buscar('V310'); await denied.guardar(); assert.equal(calls, 1); assert.equal(denied.denegado.value, true); denied.cerrar();
});
test('Búsquedas tardías se descartan al cambiar consulta o cerrar', async () => {
  const pending = []; const s = useTopologia({ autorizado: () => true, api: (_path, options) => new Promise(resolve => pending.push({ resolve, signal: options.signal })) });
  const first = s.buscar('V3'), second = s.buscar('A143'); assert.equal(pending[0].signal.aborted, true);
  pending[1].resolve({ elementos: [instalaciones[2]], siguiente_despues: null }); await second;
  pending[0].resolve({ elementos: [instalaciones[1]], siguiente_despues: null }); await first; assert.equal(s.resultados.value[0].nombre, 'A143');
  const third = s.buscar('V392'); s.cerrar(); pending[2].resolve({ elementos: [instalaciones[0]] }); await third; assert.equal(s.resultados.value.length, 0);
});
test('Consultar recorrido usa el grafo local, sin guardar y descarta respuestas después de cambios', async () => {
  const { s: prepared } = await construido(); const data = { revision: 1, ...JSON.parse(JSON.stringify(prepared.grafo.value)), instalaciones }; prepared.cerrar();
  let resolve, sent; const s = useTopologia({ autorizado: () => true, nuevoId: () => 'extra', api: async (path, options) => {
    if (path === '/borrador') return copy(data); sent = options; return new Promise(done => { resolve = done; });
  } });
  await s.cargar(); const pending = s.consultarRecorrido(101, 103);
  assert.equal(sent.method, 'POST'); assert.equal(sent.body.conexiones.length, 2);
  s.conectar(103, 101); resolve({ encontrado: true, tipo: 'indirecto', nodos: [101, 102, 103], conexiones: ['conexion-1', 'conexion-2'] }); await pending;
  assert.equal(sent.signal.aborted, true); assert.equal(s.ruta.value, null); s.cerrar();
});
test('Vue renderiza el menú, lienzo, búsqueda, posiciones y consulta; otros roles no ven el engranaje', async () => {
  const oldStorage = globalThis.localStorage; globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  const oldPoint = globalThis.DOMPoint, oldDocument = globalThis.document;
  const server = await createServer({ configFile: false, envFile: false, plugins: [vue()], root: fileURLToPath(new URL('../', import.meta.url)),
    resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } }, server: { middlewareMode: true, hmr: { server: createHttpServer() } }, appType: 'custom' });
  try {
    const { default: Menu } = await server.ssrLoadModule('/src/components/componentesVue/AdministracionMenu.vue');
    const { default: Modal } = await server.ssrLoadModule('/src/components/componentesVue/TopologiaModal.vue');
    const { default: Settings } = await server.ssrLoadModule('/src/components/componentesVue/Settings.vue');
    const { useDataUserStore } = await server.ssrLoadModule('/src/stores/dataUserStore.js');
    const context = {}; await renderToString(createSSRApp(Menu), context); assert.match(context.teleports.body, /Topología/); assert.match(context.teleports.body, /Catálogo de telemetría/);
    for (const role of ['SUPER_USER', 'ADMIN_LIMITES', 'OPERARIO', null]) {
      const pinia = createPinia(); useDataUserStore(pinia).dataUser = { rol: role };
      const app = createSSRApp(Settings); app.use(pinia); const html = await renderToString(app);
      assert.equal(html.includes('aria-label="Administración"'), role === 'SUPER_USER');
    }
    const Component = { ...Modal, setup(props, ctx) {
      const state = Modal.setup(props, ctx); state.s.revision.value = 2;
      instalaciones.slice(0, 3).forEach(state.s.agregar);
      // Ejercita los handlers reales con un SVG escalado y captura de puntero simulada.
      globalThis.DOMPoint = class { constructor(x, y) { this.x = x; this.y = y; } matrixTransform(m) { return { x: this.x * m.a + m.e, y: this.y * m.d + m.f }; } };
      const port = { hasAttribute: key => key === 'data-entrada', getAttribute: () => '102' };
      globalThis.document = { elementFromPoint: () => port };
      let capture = null;
      state.canvas.value = { getScreenCTM: () => ({ inverse: () => ({ a: .5, d: .5, e: -5, f: -10 }) }), focus() {},
        setPointerCapture(id) { capture = id; }, hasPointerCapture(id) { return capture === id; }, releasePointerCapture() { capture = null; }, contains: el => el === port };
      const event = { button: 0, pointerId: 7, clientX: 90, clientY: 230, preventDefault() {} };
      state.iniciarArrastre(event, state.nodo(101), 'mover');
      state.moverPuntero({ ...event, clientX: 270, clientY: 440 });
      assert.equal(state.nodo(101).x, 120); assert.equal(state.nodo(101).y, 200);
      state.terminarArrastre(event); assert.equal(capture, null);
      state.iniciarArrastre(event, state.nodo(101), 'conectar'); assert.ok(state.fantasma.value);
      state.terminarArrastre(event); assert.equal(state.s.grafo.value.conexiones[0].hasta, 102); assert.equal(state.fantasma.value, '');
      state.s.conectar(102, 103);
      state.s.ruta.value = { encontrado: true, tipo: 'indirecto', nodos: [101, 102, 103], conexiones: ['conexion-1', 'conexion-2'] };
      return state;
    } };
    const pinia = createPinia(); useDataUserStore(pinia).dataUser = { rol: 'SUPER_USER' };
    const app = createSSRApp(Component); app.use(pinia); const ctx = {}; await renderToString(app, ctx);
    for (const label of ['Guardar borrador', 'Buscar instalaciones', 'Crear conexión', 'Ver recorrido', 'Indirecto · V392 → V310 → A143', 'data-entrada="102"']) assert.ok(ctx.teleports.body.includes(label), label);
  } finally {
    await server.close();
    for (const [key, value] of [['localStorage', oldStorage], ['DOMPoint', oldPoint], ['document', oldDocument]]) {
      if (value === undefined) delete globalThis[key]; else globalThis[key] = value;
    }
  }
});
