import test from 'node:test';
import assert from 'node:assert/strict';
import { ref, createSSRApp } from 'vue';
import { renderToString } from '@vue/server-renderer';
import { createPinia } from 'pinia';
import { createServer } from 'vite';
import vue from '@vitejs/plugin-vue';
import { fileURLToPath } from 'node:url';
import { createServer as createHttpServer } from 'node:http';
import { camposPlaca, normalizarValorPlaca, vistaPreviaPlaca } from '../src/helpers/placaTelemetria.js';
import { sugerirMuestra, nuevaFuente, prepararFuente } from '../src/helpers/telemetriaCatalogo.js';
import { useMuestraTelemetria } from '../src/composables/useMuestraTelemetria.js';
import { useDatosPlaca } from '../src/composables/useDatosPlaca.js';

const id = 'fab1_cottonia_compactador_a143';
const muestra = { instalacion: id, direccion_ip: '192.0.2.10', programa: 'C:\\firmware\\cottonia.ino', presion_atmosferica: 0 };
const ficha = () => ({ id_fuente: id, actuales: camposPlaca.map(campo => ({ campo, valor: null, observada_en: null })),
  historial: [{ id: '9007199254740994', campo: 'version_firmware', valor_anterior: null, valor_nuevo: '1', observada_en: 1000 }], hay_mas: true, siguiente_antes: '9007199254740994' });

test('Cottonia: preview IP y nombre de archivo; versión ausente desconocida', () => {
  const p = vistaPreviaPlaca(muestra, 1000);
  assert.equal(p.find(c => c.campo === 'direccion_ip').valor, '192.0.2.10');
  assert.equal(p.find(c => c.campo === 'programa').valor, 'cottonia.ino');
  assert.deepEqual(p.find(c => c.campo === 'version_firmware'), { campo: 'version_firmware', valor: null, observada_en: null, estado: 'ausente' });
  assert.equal(normalizarValorPlaca('direccion_ip', '2001:0db8:0:0:0:0:0:1'), '2001:db8::1');
  assert.equal(normalizarValorPlaca('direccion_ip', '999.2.3.4'), null);
  assert.equal(normalizarValorPlaca('direccion_ip', '::1]/ruta#['), null);
  assert.equal(normalizarValorPlaca('programa', 'int x=1;'), null);
});

test('Los nuevos metadatos no se proponen ni se guardan como canales, aun si son numéricos', () => {
  const propuesta = sugerirMuestra(JSON.stringify({ ...muestra, version_firmware: 4, modelo_placa: 32, numero_serie: 143 }), nuevaFuente());
  assert.deepEqual(propuesta.canales.map(c => c.clave), ['presion_atmosferica']); assert.equal(propuesta.campos_no_configurables.length, 0);
  const source = { ...nuevaFuente(), id_fuente: id, descripcion: 'prueba', mqtt: { ...nuevaFuente().mqtt, topico: 'a/JSON' },
    canales: [{ id_canal: '', clave: 'version_firmware', tipo: 'numero', significado: 'version', etiqueta: 'version', unidad: null, unidad_pendiente: true }] };
  assert.throws(() => prepararFuente(source));
});

test('Detección antigua y nueva muestran preview antes del alta sin escribir en la ficha', async () => {
  for (const extended of [false, true]) {
    const edicion = ref(nuevaFuente()); edicion.value.mqtt.topico = 'a/JSON'; const calls = [];
    const s = useMuestraTelemetria({ edicion, autorizado: () => true, api: async (path, options) => {
      calls.push({ path, method: options.method });
      return { muestra, recibida_en: 1000, campos_no_configurables: [], ...(extended && { metadatos: vistaPreviaPlaca(muestra, 1000) }) };
    } });
    await s.detectarMqtt(); assert.equal(s.previaPlaca.value.find(c => c.campo === 'programa').valor, 'cottonia.ino');
    assert.deepEqual(calls, [{ path: '/muestra-mqtt', method: 'POST' }]); assert.equal(edicion.value.canales.length, 0); s.cerrar();
  }
});

test('Ficha consulta y pagina por ID sin cambiar borrador; cursor BIGINT preservado', async () => {
  const calls = [], source = ref(id);
  const s = useDatosPlaca({ idFuente: () => source.value, autorizado: () => true, api: async (path, options) => {
    calls.push({ path, options }); return calls.length === 1 ? ficha() : { ...ficha(), historial: [{ ...ficha().historial[0], id: '9007199254740993' }], hay_mas: false, siguiente_antes: null };
  } });
  await s.cargar(); await s.cargar(true);
  assert.match(calls[1].path, /antes=9007199254740994/); assert.equal(calls[0].options.body, undefined);
  assert.deepEqual(s.ficha.value.historial.map(c => c.id), ['9007199254740994', '9007199254740993']); s.cerrar();
});

test('Alta sin guardar no consulta ficha; cambiar fuente descarta respuestas tardías', async () => {
  const source = ref(''); let resolve, calls = 0, signal;
  const s = useDatosPlaca({ idFuente: () => source.value, autorizado: () => true, api: (_path, options) => { calls++; signal = options.signal; return new Promise(done => { resolve = done; }); } });
  await s.cargar(); assert.equal(calls, 0); source.value = id; const pending = s.cargar();
  source.value = 'otra'; assert.equal(signal.aborted, true); resolve(ficha()); await pending;
  assert.equal(s.ficha.value, null); s.cerrar();
});

test('Permisos y errores seguros: una denegación detiene la ficha', async () => {
  let allowed = false, calls = 0;
  const s = useDatosPlaca({ idFuente: () => id, autorizado: () => allowed, alDenegar: () => { allowed = false; }, api: async () => { calls++; const error = new Error('Sin acceso'); error.status = 403; throw error; } });
  await s.cargar(); assert.equal(calls, 0); allowed = true; await s.cargar(); await s.cargar(); assert.equal(calls, 1); s.cerrar();
});

test('El componente renderiza ficha y preview como superficies separadas y desconocido', async () => {
  const server = await createServer({ configFile: false, envFile: false, plugins: [vue()], root: fileURLToPath(new URL('../', import.meta.url)),
    resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } }, server: { middlewareMode: true, hmr: { server: createHttpServer() } }, appType: 'custom' });
  try {
    const { default: Component } = await server.ssrLoadModule('/src/components/componentesVue/DatosPlaca.vue');
    const html = await renderToString(createSSRApp(Component, { idFuente: '', previa: vistaPreviaPlaca(muestra, 1000), autorizado: true }));
    assert.match(html, /Datos de la placa/); assert.match(html, /Vista previa de la muestra/); assert.match(html, /no crea la ficha/);
    assert.match(html, /Desconocido/); assert.match(html, /cottonia\.ino/); assert.doesNotMatch(html, /C:\\firmware/);
  } finally { await server.close(); }
});

test('El modal conserva el formulario junto a la ficha al crear y editar una fuente', async () => {
  const storage = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  const server = await createServer({ configFile: false, envFile: false, plugins: [vue()], root: fileURLToPath(new URL('../', import.meta.url)),
    resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } }, server: { middlewareMode: true, hmr: { server: createHttpServer() } }, appType: 'custom' });
  try {
    const { default: Modal } = await server.ssrLoadModule('/src/components/componentesVue/TelemetriaCatalogoModal.vue');
    const { useDataUserStore } = await server.ssrLoadModule('/src/stores/dataUserStore.js');
    const fuente = { ...nuevaFuente(), id_fuente: id, descripcion: 'Cottonia' };
    for (const modo of ['sin_seleccion', 'alta', 'edicion']) {
      // Inicializar el estado del componente real, sin montaje ni conexiones HTTP.
      const Component = { ...Modal, setup(props, context) {
        const state = Modal.setup(props, context);
        state.borrador.value = { revision: 1, version_publicada: null, fuentes: [fuente] };
        if (modo !== 'sin_seleccion') state.seleccionar(modo === 'alta' ? null : fuente);
        return state;
      } };
      const pinia = createPinia(); useDataUserStore(pinia).dataUser = { rol: 'SUPER_USER' };
      const app = createSSRApp(Component); app.use(pinia);
      const context = {}; await renderToString(app, context);
      const html = context.teleports.body;
      assert.equal(html.includes('name="id_fuente"'), modo !== 'sin_seleccion');
      assert.equal(html.includes('Datos de la placa'), modo !== 'sin_seleccion');
      if (modo !== 'sin_seleccion') {
        assert.match(html, /Detectar desde MQTT/); assert.match(html, /Guardar borrador/);
        assert.match(html, /Agregar canal/); assert.match(html, /Pegar JSON/);
      }
    }
  } finally { await server.close(); if (storage === undefined) delete globalThis.localStorage; else globalThis.localStorage = storage; }
});
