import { computed, ref } from 'vue';
import { crearApiTopologia } from '../helpers/topologiaApi.js';
import { copiar, firma, grafoVacio, contarConexiones, posicionLibre, limitarPosicion, esAtajoSupr } from '../helpers/topologia.js';

export function useTopologia({ autorizado, api = crearApiTopologia(), confirmar = text => window.confirm(text),
  nuevoId = () => crypto.randomUUID() }) {
  const grafo = ref(grafoVacio()), revision = ref(null), instalaciones = ref({}), base = ref(firma(grafo.value));
  const ocupado = ref(false), error = ref(''), aviso = ref(''), denegado = ref(false), conflicto = ref(false), remoto = ref(null);
  const seleccion = ref(null), resultados = ref([]), buscando = ref(false), errorBusqueda = ref(''), siguiente = ref(null);
  const ruta = ref(null), consultando = ref(false);
  let cerrada = false, busquedaActiva = null, consultaActiva = null, consultaTexto = '';
  const lifetime = new AbortController();
  const acceso = () => !cerrada && !denegado.value && autorizado();
  const modificado = computed(() => firma(grafo.value) !== base.value);
  const editable = computed(() => acceso() && revision.value !== null && !ocupado.value && !conflicto.value);
  const nombre = id => instalaciones.value[id]?.nombre || `Instalación #${id} (no disponible)`;
  function registrar(items) { for (const i of items || []) instalaciones.value[i.id_instalacion_fisica] = i; }
  function validarRespuesta(data) {
    if (!Number.isInteger(data.revision) || !Array.isArray(data.nodos) || !Array.isArray(data.conexiones)
      || !Array.isArray(data.instalaciones)) throw new Error('El borrador recibido no es válido.');
  }
  function aplicar(data) {
    validarRespuesta(data);
    grafo.value = copiar({ nodos: data.nodos, conexiones: data.conexiones }); revision.value = data.revision;
    instalaciones.value = {}; registrar(data.instalaciones); base.value = firma(grafo.value);
    seleccion.value = null; cancelarRecorrido(); remoto.value = null; conflicto.value = false;
  }
  function fallo(e, destino = error) {
    if (e.name === 'AbortError' || cerrada) return;
    destino.value = e.message;
    if ([401, 403].includes(e.status)) denegado.value = true;
  }
  async function cargar() {
    if (!acceso() || ocupado.value) return;
    if (modificado.value || conflicto.value) return revisarServidor();
    ocupado.value = true; error.value = ''; aviso.value = '';
    try { const data = await api('/borrador', { signal: lifetime.signal }); if (acceso()) aplicar(data); }
    catch (e) { fallo(e); } finally { ocupado.value = false; }
  }
  async function guardar() {
    if (!editable.value || !modificado.value) return;
    ocupado.value = true; error.value = ''; aviso.value = '';
    try {
      const data = await api('/borrador', { method: 'PUT', body: { revision_esperada: revision.value, ...copiar(grafo.value) }, signal: lifetime.signal });
      if (acceso()) { aplicar(data); aviso.value = `Borrador de topología guardado. Revisión ${data.revision}.`; }
    } catch (e) { if (e.status === 409) conflicto.value = true; fallo(e); }
    finally { ocupado.value = false; }
  }
  async function revisarServidor() {
    if (!acceso() || ocupado.value) return;
    ocupado.value = true; error.value = ''; remoto.value = null;
    try {
      const data = await api('/borrador', { signal: lifetime.signal }); validarRespuesta(data);
      if (acceso()) { remoto.value = data; conflicto.value = true; }
    } catch (e) { fallo(e); } finally { ocupado.value = false; }
  }
  function resolverConflicto(conservarLocal) {
    if (!acceso() || ocupado.value || !remoto.value) return;
    if (!conservarLocal) aplicar(remoto.value);
    else {
      revision.value = remoto.value.revision; base.value = firma(remoto.value); registrar(remoto.value.instalaciones);
      remoto.value = null; conflicto.value = false;
      aviso.value = 'Revisión aceptada. Revisá tu edición y guardala explícitamente; reemplazará el borrador del servidor.';
    }
    error.value = '';
  }
  function seleccionar(tipo, id) { seleccion.value = { tipo, id }; error.value = ''; }
  function cancelarRecorrido() { ruta.value = null; consultaActiva?.abort(); consultaActiva = null; consultando.value = false; }
  function cambio() { cancelarRecorrido(); error.value = ''; aviso.value = ''; }
  function agregar(item) {
    if (!editable.value) return;
    const id = item.id_instalacion_fisica;
    if (!Number.isInteger(id) || id <= 0) return;
    registrar([item]); seleccionar('nodo', id);
    if (grafo.value.nodos.some(n => n.id_instalacion_fisica === id)) return;
    if (grafo.value.nodos.length >= 100) { error.value = 'El borrador admite hasta 100 instalaciones.'; return; }
    grafo.value.nodos.push({ id_instalacion_fisica: id, ...posicionLibre(grafo.value.nodos) }); cambio();
  }
  function mover(id, x, y) {
    if (!editable.value || !Number.isFinite(x) || !Number.isFinite(y)) return;
    const n = grafo.value.nodos.find(n => n.id_instalacion_fisica === id);
    if (n) Object.assign(n, limitarPosicion(x, y));
  }
  function conectar(desde, hasta) {
    if (!editable.value) return;
    if (desde === hasta || ![desde, hasta].every(id => grafo.value.nodos.some(n => n.id_instalacion_fisica === id))) {
      error.value = 'Elegí dos instalaciones distintas del lienzo.'; return;
    }
    if (grafo.value.conexiones.some(c => c.desde === desde && c.hasta === hasta)) { error.value = 'Esa conexión dirigida ya existe.'; return; }
    if (grafo.value.conexiones.length >= 400) { error.value = 'El borrador admite hasta 400 conexiones.'; return; }
    const id = nuevoId(); grafo.value.conexiones.push({ id, desde, hasta }); cambio(); seleccionar('conexion', id);
  }
  function invertir() {
    if (!editable.value || seleccion.value?.tipo !== 'conexion') return;
    const c = grafo.value.conexiones.find(c => c.id === seleccion.value.id);
    if (!c) return;
    if (grafo.value.conexiones.some(e => e.desde === c.hasta && e.hasta === c.desde)) { error.value = 'La conexión inversa ya existe.'; return; }
    [c.desde, c.hasta] = [c.hasta, c.desde]; cambio();
  }
  function eliminarSeleccion() {
    if (!editable.value || !seleccion.value) return;
    const { tipo, id } = seleccion.value;
    if (tipo === 'nodo') {
      const total = contarConexiones(grafo.value, id);
      if (!confirmar(`¿Eliminar ${nombre(id)} (#${id}) del borrador? Se eliminarán ${total} conexiones con este nodo. La instalación física seguirá en el catálogo.`)) return;
      grafo.value.nodos = grafo.value.nodos.filter(n => n.id_instalacion_fisica !== id);
      grafo.value.conexiones = grafo.value.conexiones.filter(c => c.desde !== id && c.hasta !== id);
    } else grafo.value.conexiones = grafo.value.conexiones.filter(c => c.id !== id);
    seleccion.value = null; cambio();
  }
  function teclado(event, arrastrando = false) {
    if (!arrastrando && editable.value && seleccion.value && esAtajoSupr(event)) { event.preventDefault(); eliminarSeleccion(); }
  }
  async function buscar(texto, mas = false) {
    if (!acceso()) return;
    if (mas && (buscando.value || !siguiente.value || texto !== consultaTexto)) return;
    busquedaActiva?.abort(); const controller = new AbortController(); busquedaActiva = controller;
    if (!mas) { resultados.value = []; siguiente.value = null; }
    consultaTexto = texto; buscando.value = true; errorBusqueda.value = '';
    try {
      const data = await api(`/instalaciones-fisicas?q=${encodeURIComponent(texto.trim())}&limite=30${mas ? `&despues=${siguiente.value}` : ''}`, { signal: controller.signal });
      if (busquedaActiva !== controller || !acceso()) return;
      resultados.value = mas ? [...resultados.value, ...data.elementos] : data.elementos; siguiente.value = data.siguiente_despues;
    } catch (e) { if (busquedaActiva === controller) fallo(e, errorBusqueda); }
    finally { if (busquedaActiva === controller) { busquedaActiva = null; buscando.value = false; } }
  }
  async function consultarRecorrido(origen, destino) {
    if (!acceso() || revision.value === null || ocupado.value) return;
    consultaActiva?.abort(); const controller = new AbortController(); consultaActiva = controller;
    consultando.value = true; ruta.value = null; error.value = '';
    const enviado = copiar(grafo.value);
    try {
      const data = await api('/recorridos', { method: 'POST', body: { ...enviado, origen, destino }, signal: controller.signal });
      if (consultaActiva === controller && acceso()) ruta.value = data;
    } catch (e) { if (consultaActiva === controller) fallo(e); }
    finally { if (consultaActiva === controller) { consultaActiva = null; consultando.value = false; } }
  }
  function cerrar() { cerrada = true; lifetime.abort(); busquedaActiva?.abort(); consultaActiva?.abort(); }
  return { grafo, revision, instalaciones, modificado, ocupado, error, aviso, denegado, conflicto, remoto, editable,
    seleccion, resultados, buscando, errorBusqueda, siguiente, ruta, consultando, nombre,
    cargar, guardar, revisarServidor, resolverConflicto, seleccionar, agregar, mover, conectar, invertir,
    eliminarSeleccion, teclado, buscar, consultarRecorrido, cancelarRecorrido, cerrar };
}
