// Datos sintéticos. Todos los fetch se interceptan antes de montar los componentes.
import { createApp, nextTick } from 'vue';
import { createPinia } from 'pinia';
import Settings from '../src/components/componentesVue/Settings.vue';
import { useDataUserStore } from '../src/stores/dataUserStore.js';
import { copiar, nuevaFuente, nuevoCanal, prepararFuente, sugerirMuestra, validarTopico } from '../src/helpers/telemetriaCatalogo.js';
import '../src/assets/main.css';

const id = 'fab1_cottonia_compactador_a143';
const topico = 'fab1/batan/compactador/cottonia/vieja/JSON';
const muestra = { instalacion: id, descripcion: 'Cottonia · muestra de prueba', direccion_ip: '192.0.2.1', programa: 'simulado',
  presion_atmosferica: 1013.25, fab1_succion_a143: 0, fab1_succion_v310_a143: -3.2, fab1_succion_a122_a143: 4.6, wifi_rssi: -67 };
const expectedKeys = ['presion_atmosferica', 'fab1_succion_a143', 'fab1_succion_v310_a143', 'fab1_succion_a122_a143', 'wifi_rssi'];
const checks = [];
function ok(condition, message) { if (!condition) throw new Error(message); checks.push(message); }
function rejects(fn, message) { let failed = false; try { fn(); } catch { failed = true; } ok(failed, message); }
const q = selector => document.querySelector(selector);
const all = selector => [...document.querySelectorAll(selector)];
const button = text => all('button').find(el => el.textContent.trim() === text);
const settle = async () => { await new Promise(resolve => setTimeout(resolve, 25)); await nextTick(); };
async function until(check) { for (let n = 0; n < 150; n++) { if (check()) return; await settle(); } throw new Error('La interfaz no terminó de actualizarse.'); }
async function click(element) { if (!element) throw new Error('No se encontró el control'); element.click(); await settle(); }
async function fill(element, value) { element.value = value; element.dispatchEvent(new Event('input', { bubbles: true })); await nextTick(); }
const row = key => all('.channel').find(el => el.querySelector('input').value === key);

async function verify() {
  const suggestion = sugerirMuestra(JSON.stringify(muestra), nuevaFuente());
  ok(suggestion.canales.map(c => c.clave).join() === expectedKeys.join(), 'Cottonia propone los cinco canales esperados');
  ok(suggestion.canales.every(c => c.tipo === 'numero' && c.unidad === null && c.unidad_pendiente), 'No se infieren estados ni unidades');
  const edge = sugerirMuestra(`{"instalacion":"prueba","descripcion":12,"direccion_ip":42,"programa":1,"a":0,"b":-1,"infinito":1e400,"texto":"8","booleano":true,"objeto":{"valor":2},"lista":[1]}`, nuevaFuente());
  ok(edge.canales.map(c => c.clave).join() === 'a,b', 'Solo números finitos; metadatos, strings y estructuras excluidos');
  for (const value of ['a/+', 'a/#', '$share/grupo/a', ' a', 'a\n']) rejects(() => validarTopico(value), 'Rechaza tópico inválido ' + JSON.stringify(value));
  ok(validarTopico(topico) === topico, 'Conserva mayúsculas del tópico exacto');
  rejects(() => sugerirMuestra('[]', nuevaFuente()), 'Rechaza muestras que no sean objetos');
  rejects(() => sugerirMuestra('{', nuevaFuente()), 'Rechaza JSON mal formado');
  rejects(() => sugerirMuestra(JSON.stringify(muestra), { ...nuevaFuente(), id_fuente: 'otra' }), 'Rechaza otra instalacion al editar');

  const initial = { ...nuevaFuente(), id_fuente: id, descripcion: muestra.descripcion,
    mqtt: { ...nuevaFuente().mqtt, topico }, canales: suggestion.canales.map(({ incluir, ...c }) => c) };
  initial.canales.push(nuevoCanal('estado_explicito', 'estado'));
  initial.canales[0].unidad = 'hPa';
  const historic = prepararFuente(initial);
  historic.vinculos = [{ id_instalacion: 11, id_instalacion_fisica: 21 }]; historic.vinculacion = 'explicita';
  const edit = copiar(historic); edit.descripcion = 'Nueva descripción'; edit.vinculos = [];
  ok(JSON.stringify(prepararFuente(edit, historic).vinculos) === JSON.stringify(historic.vinculos), 'Preserva vínculos existentes');
  ok(prepararFuente(edit, historic).canales.at(-1).unidad_pendiente === false, 'Estado explícito sin unidad pendiente');
  for (const change of [f => f.canales.pop(), f => { f.canales[0].tipo = 'estado'; }, f => { f.canales[0].significado = 'otro'; }, f => { f.canales[0].unidad = 'bar'; }, f => { f.id_fuente = 'otra'; }]) {
    const changed = copiar(historic); change(changed); rejects(() => prepararFuente(changed, historic), 'Protege identidad y unidad histórica');
  }

  const pinia = createPinia();
  const store = useDataUserStore(pinia);
  store.dataUser = { rol: 'OPERARIO' };
  const db = { revision: 0, version_publicada: null, operacion_pendiente: null, fuentes: [], hay_mas: false };
  const requests = [];
  const operations = new Map();
  let failSnapshot = false, failProcess = false, pendingProcess = false, deny = false;
  const response = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
  window.fetch = async (url, options) => {
    ok(String(url).startsWith('http://catalogo.invalid/api/admin/telemetria-catalogo/'), 'Destino simulado mediante VITE_SERVER_API');
    ok(options.credentials === 'include', 'Cookie incluida en la solicitud');
    const path = new URL(url).pathname.replace('/api/admin/telemetria-catalogo', '');
    const body = options.body ? JSON.parse(options.body) : null;
    requests.push({ path, method: options.method, body });
    if (deny || store.dataUser?.rol !== 'SUPER_USER') return response({ error: 'no_autorizado' }, 403);
    if (options.method !== 'GET') ok(options.headers['Content-Type'] === 'application/json', 'Mutación con cuerpo JSON');
    if (path === '/muestra-mqtt') return response({ muestra: { ...muestra, estado_explicito: 'MARCHA', texto_no_configurable: 'dato simulado' },
      campos_no_configurables: [{ clave: 'texto_no_configurable', tipo: 'string' }], recibida_en: Date.now() });
    if (path === '/borrador') return response(db);
    if (path.startsWith('/borrador/fuentes/')) {
      if (body.revision_esperada !== db.revision) return response({ error: 'revision_obsoleta' }, 409);
      ok(path.endsWith('/' + body.fuente.id_fuente), 'ID de ruta igual al cuerpo');
      ok(Object.keys(body).sort().join() === 'fuente,revision_esperada', 'Contrato exacto del PUT');
      db.fuentes = [...db.fuentes.filter(f => f.id_fuente !== body.fuente.id_fuente), copiar(body.fuente)];
      db.revision++;
      return response({ revision: db.revision, cambios: 1 });
    }
    if (path === '/publicaciones') {
      if (body.revision_esperada !== db.revision) return response({ error: 'revision_obsoleta' }, 409);
      const version = operations.size + 1;
      const operation = { version, revision: db.revision, estado: 'pendiente', intentos: 0,
        catalogo: { esquema: 1, version, revision: db.revision, generado_en: 0, fuentes: copiar(db.fuentes) } };
      operations.set(version, operation); db.operacion_pendiente = version;
      const { catalogo, ...state } = operation; return response(state);
    }
    const match = /^\/publicaciones\/(\d+)(\/snapshot|\/procesar)?$/.exec(path);
    if (match) {
      const operation = operations.get(Number(match[1]));
      if (!operation) return response({ error: 'no_existe' }, 404);
      if (match[2] === '/snapshot') {
        if (failSnapshot) { failSnapshot = false; return response({ error: 'no_disponible' }, 503); }
        return response(operation);
      }
      if (match[2] === '/procesar') {
        ok(body.revision_esperada === operation.catalogo.revision, 'Procesar usa la revisión del snapshot');
        operation.intentos++;
        if (failProcess) { failProcess = false; operation.estado = 'fallida'; return response({ error: 'proyeccion_no_disponible' }, 503); }
        operation.estado = pendingProcess ? 'procesando' : 'publicada';
        if (operation.estado === 'publicada') { db.version_publicada = operation.version; db.operacion_pendiente = null; }
      }
      const { catalogo, ...state } = operation; return response(state);
    }
    throw new Error('Ruta inesperada en la fixture: ' + path);
  };

  const app = createApp(Settings); app.use(pinia); app.mount('#fixture');
  await settle();
  ok(!q('[aria-label="Administración"]') && !requests.length, 'Otro rol no ve el engranaje ni consulta la API');
  store.dataUser = { rol: 'SUPER_USER' }; await nextTick();
  const opener = q('[aria-label="Administración"]'); opener.focus(); await click(opener);
  await until(() => button('Catálogo de telemetría')); await click(button('Catálogo de telemetría'));
  await until(() => button('Nueva fuente'));
  ok(q('dialog').open, 'SUPER_USER abre un modal accesible');
  await click(button('Nueva fuente'));
  q('details.sample').open = true;
  await fill(q('textarea'), JSON.stringify(muestra)); await click(button('Revisar sugerencias'));
  ok(all('.suggestions .check').length === 5 && !all('.channel').length, 'Sugiere cinco canales y espera revisión antes de aplicarlos');
  await click(button('Aplicar selección al formulario'));
  ok(q('[name="id_fuente"]').value === id && all('.channel').length === 5, 'Aplica instalacion, descripción y canales revisados');
  await fill(q('[name="topico"]'), '$share/grupo/a');
  await click(button('Guardar borrador'));
  ok(requests.filter(r => r.method === 'PUT').length === 0 && q('.error'), 'La UI rechaza una suscripción compartida antes del PUT');
  await fill(q('[name="topico"]'), topico); await click(button('Guardar borrador'));
  ok(db.revision === 1 && db.fuentes[0].mqtt.topico === topico, 'SUPER_USER guarda Cottonia con el tópico exacto');
  ok(db.fuentes[0].canales.length === 5 && db.fuentes[0].canales.every(c => c.unidad === null && c.unidad_pendiente && c.id_canal === `${id}:${c.clave}`), 'Guarda cinco IDs estables y unidades numéricas pendientes');
  ok(db.fuentes[0].vinculos.length === 0 && db.fuentes[0].vinculacion === 'pendiente', 'Alta sin vínculos inferidos');
  ok(q('[name="id_fuente"]').readOnly && all('.channel select').every(e => e.disabled), 'La UI bloquea ID y tipos históricos');
  await fill(row('wifi_rssi').querySelector('[aria-label^="Unidad"]'), 'dBm'); await click(button('Guardar borrador'));
  ok(row('wifi_rssi').querySelector('[aria-label^="Unidad"]').readOnly, 'Confirmar una unidad impide reinterpretarla después');

  failSnapshot = true; await click(button('Revisar para publicar'));
  ok(!q('.snapshot') && !requests.some(r => r.path.endsWith('/procesar')), 'No permite confirmar si falla la lectura del snapshot');
  await click(button('Revisar publicación pendiente'));
  ok(q('.snapshot pre').textContent.includes(topico) && q('.snapshot pre').textContent.includes('wifi_rssi'), 'Muestra el contenido completo del snapshot antes de confirmar');
  ok(button('Confirmar publicación').disabled, 'Publicar exige confirmación explícita');
  await fill(q('[name="descripcion"]'), 'Cottonia · cambio posterior al snapshot'); await click(button('Guardar borrador'));
  ok(db.revision === 3 && q('.snapshot .notice').textContent.includes('revisión 2'), 'Advierte si el borrador avanzó después del snapshot');
  await click(q('.snapshot input[type="checkbox"]')); failProcess = true;
  await click(button('Confirmar publicación'));
  ok(!q('.publication-state').textContent.includes('Publicada'), 'Un error de publicación no muestra Publicada');
  await click(button('Consultar estado'));
  ok(q('.publication-state').textContent.includes('Fallida'), 'Puede volver a consultar una publicación fallida');
  pendingProcess = true; await click(q('.snapshot input[type="checkbox"]'));
  await click(button('Confirmar y reintentar publicación'));
  ok(q('.publication-state').textContent.includes('Procesando') && !q('.publication-state').textContent.includes('Publicada'), 'Procesando no se presenta como Publicada');
  operations.get(1).estado = 'publicada'; db.version_publicada = 1; db.operacion_pendiente = null;
  await click(button('Consultar estado'));
  ok(q('.publication-state').textContent.includes('Publicada'), 'Muestra Publicada solo cuando la API devuelve ese estado');

  await fill(q('[name="descripcion"]'), 'Cottonia · edición local conservada');
  db.revision++;
  db.fuentes[0].descripcion = 'Cottonia · edición remota';
  db.fuentes[0].vinculos = [{ id_instalacion: 11, id_instalacion_fisica: 21 }]; db.fuentes[0].vinculacion = 'explicita';
  db.fuentes[0].canales[0].unidad = 'hPa'; db.fuentes[0].canales[0].unidad_pendiente = false;
  await click(button('Guardar borrador'));
  const writesBefore = requests.filter(r => r.method === 'PUT').length;
  ok(q('[name="descripcion"]').value === 'Cottonia · edición local conservada' && q('[aria-label="Revisión de conflicto"]'), 'Un 409 conserva la edición local');
  await click(button('Actualizar borrador'));
  ok(all('.comparison pre').length === 2 && q('.comparison').textContent.includes('edición remota'), 'Actualizar muestra comparación local y remota');
  ok(requests.filter(r => r.method === 'PUT').length === writesBefore, 'No reintenta automáticamente tras un 409');
  await click(button('Revisé los cambios; usar esta revisión'));
  await click(button('Guardar borrador'));
  ok(db.fuentes[0].descripcion === 'Cottonia · edición local conservada' && db.fuentes[0].vinculos[0].id_instalacion_fisica === 21, 'Guarda la edición revisada preservando vínculos remotos');
  ok(db.fuentes[0].canales[0].unidad === 'hPa', 'El conflicto conserva una unidad confirmada por otro administrador');

  await fill(q('[name="descripcion"]'), 'Cambio sin guardar'); await click(button('Cerrar'));
  ok(q('dialog').open && q('[aria-label="Edición sin guardar"]'), 'Cerrar pide revisar cambios sin guardar');
  await click(button('Seguir editando'));
  deny = true; await click(button('Actualizar borrador'));
  ok(q('.error').textContent.includes('Express denegó') && button('Guardar borrador').closest('fieldset').disabled, 'Una denegación de Express detiene las mutaciones');
  store.dataUser = { rol: 'OPERARIO' }; await settle();
  ok(!q('dialog') && !q('[aria-label="Administración"]'), 'Cambiar de rol cierra el modal y oculta el acceso');
  app.unmount();
  const report = `OK · ${checks.length} comprobaciones · API simulada, sin servicios reales`;
  document.body.dataset.verdict = 'OK'; document.title = report; q('#qa-result').textContent = report;
  window.catalogoQa = { verdict: 'OK', checks, requests: requests.map(({ path, method }) => ({ path, method })) };

  // Dejar una vista representativa para inspección visual, siempre con la misma API simulada.
  deny = false; store.dataUser = { rol: 'SUPER_USER' };
  const preview = createApp(Settings); preview.use(pinia); preview.mount('#fixture');
  await nextTick(); await click(q('[aria-label="Administración"]'));
  await until(() => button('Catálogo de telemetría')); await click(button('Catálogo de telemetría'));
  await until(() => q('.source')); await click(q('.source'));
  await fill(q('.version-query input'), '1'); await click(button('Consultar publicación'));
}
verify().catch(error => {
  document.body.dataset.verdict = 'FAIL'; document.title = 'FAIL · Catálogo de telemetría';
  q('#qa-result').textContent = String(error.stack); window.catalogoQa = { verdict: 'FAIL', error: String(error.stack), checks };
  document.querySelector('dialog')?.close();
});
