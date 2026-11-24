<template>
  <Teleport to="body">
    <dialog ref="dialog" class="topologia" aria-labelledby="topologia-title" @cancel.prevent="solicitarSalida" @keydown="s.teclado($event, !!arrastre)">
      <header>
        <div><h2 id="topologia-title">Topología</h2><p>Borrador de conexiones dirigidas entre instalaciones físicas</p></div>
        <button type="button" :disabled="s.ocupado.value" @click="solicitarSalida">Cerrar</button>
      </header>
      <div class="actions status">
        <span>Revisión: <strong>{{ s.revision.value ?? '—' }}</strong> · {{ s.modificado.value ? 'Cambios sin guardar' : 'Sin cambios locales' }}</span>
        <button type="button" :disabled="s.ocupado.value || s.denegado.value" @click="s.cargar">Consultar servidor</button>
        <button type="button" class="primary" :disabled="!s.editable.value || !s.modificado.value || !!arrastre" @click="s.guardar">Guardar borrador</button>
      </div>
      <p v-if="s.ocupado.value" role="status">Procesando solicitud…</p>
      <p v-if="s.error.value" role="alert" class="error">{{ s.error.value }}</p>
      <p v-if="s.aviso.value" role="status" class="notice">{{ s.aviso.value }}</p>
      <section v-if="s.conflicto.value" class="conflict" aria-label="Revisar conflicto">
        <h3>Revisar antes de guardar</h3><p>Tu edición local se conserva. Compará ambos borradores antes de elegir cómo continuar.</p>
        <button type="button" :disabled="s.ocupado.value || s.denegado.value" @click="revisarConflicto">Obtener revisión del servidor</button>
        <template v-if="s.remoto.value">
          <div class="comparison"><div><h4>Tu edición · revisión {{ s.revision.value }}</h4><pre>{{ JSON.stringify(s.grafo.value, null, 2) }}</pre></div>
            <div><h4>Servidor · revisión {{ s.remoto.value.revision }}</h4><pre>{{ JSON.stringify({ nodos: s.remoto.value.nodos, conexiones: s.remoto.value.conexiones }, null, 2) }}</pre></div></div>
          <label class="check"><input v-model="revisado" type="checkbox" />Revisé las diferencias y entiendo que conservar mi edición reemplazará el borrador del servidor al guardar.</label>
          <div class="actions"><button type="button" :disabled="!revisado || s.denegado.value" @click="resolver(false)">Usar servidor y descartar mi edición</button>
            <button type="button" :disabled="!revisado || s.denegado.value" @click="resolver(true)">Conservar mi edición sobre esta revisión</button></div>
        </template>
      </section>
      <div v-if="s.revision.value !== null" class="workspace">
        <section class="panel" aria-label="Lienzo de conexiones">
          <form class="search" role="search" @submit.prevent="s.buscar(busqueda)">
            <label>Buscar instalaciones por nombre, código o ID<input v-model="busqueda" type="search" maxlength="100" autocomplete="off" :disabled="s.denegado.value" @input="s.buscar(busqueda)" /></label>
            <button type="submit" :disabled="s.denegado.value">Buscar</button>
          </form>
          <div class="results" aria-label="Resultados de instalaciones">
            <p v-if="s.buscando.value" role="status">Buscando…</p><p v-if="s.errorBusqueda.value" role="alert" class="error">{{ s.errorBusqueda.value }}</p>
            <button v-for="item in s.resultados.value" :key="item.id_instalacion_fisica" type="button" :disabled="!s.editable.value" @click="agregar(item)">
              <span><strong>{{ item.nombre }}</strong><small>ID {{ item.id_instalacion_fisica }} · Fábrica {{ item.fabrica ?? 'sin dato' }}</small></span>
              <span>{{ nodo(item.id_instalacion_fisica) ? 'Seleccionar' : 'Agregar' }}</span>
            </button>
            <p v-if="busqueda && !s.buscando.value && !s.resultados.value.length && !s.errorBusqueda.value">Sin resultados para esta búsqueda.</p>
            <button v-if="s.siguiente.value" type="button" :disabled="s.buscando.value || s.denegado.value" @click="s.buscar(busqueda, true)">Más resultados</button>
          </div>
          <svg ref="canvas" viewBox="0 0 800 500" tabindex="0" aria-label="Instalaciones y conexiones dirigidas"
            @pointermove="moverPuntero" @pointerup="terminarArrastre" @pointercancel="cancelarArrastre" @lostpointercapture="cancelarArrastre">
            <defs><pattern id="topo-grid" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.2" fill="#b6c5d1" /></pattern>
              <marker id="topo-arrow" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto" markerUnits="userSpaceOnUse"><path d="M0,0 L10,4 L0,8 Z" fill="#38708d" /></marker></defs>
            <rect width="800" height="500" fill="url(#topo-grid)" @click="s.seleccion.value = null" />
            <g v-for="c in s.grafo.value.conexiones" :key="c.id">
              <path :d="trazo(c)" class="edge" :class="{ active: s.seleccion.value?.tipo === 'conexion' && s.seleccion.value.id === c.id, route: s.ruta.value?.conexiones.includes(c.id) }" marker-end="url(#topo-arrow)" />
              <path :d="trazo(c)" class="hit" tabindex="0" role="button" :aria-label="`${s.nombre(c.desde)} hacia ${s.nombre(c.hasta)}`"
                @click="s.seleccionar('conexion', c.id)" @keydown.enter.prevent="s.seleccionar('conexion', c.id)" @keydown.space.prevent="s.seleccionar('conexion', c.id)" />
            </g>
            <path v-if="fantasma" :d="fantasma" class="ghost" />
            <g v-for="n in s.grafo.value.nodos" :key="n.id_instalacion_fisica" class="point"
              :class="{ active: s.seleccion.value?.tipo === 'nodo' && s.seleccion.value.id === n.id_instalacion_fisica }"
              :transform="`translate(${n.x} ${n.y})`" tabindex="0" role="button" :aria-label="`${s.nombre(n.id_instalacion_fisica)}, ID ${n.id_instalacion_fisica}`"
              @pointerdown="iniciarArrastre($event, n, 'mover')" @keydown.enter.prevent="s.seleccionar('nodo', n.id_instalacion_fisica)" @keydown.space.prevent="s.seleccionar('nodo', n.id_instalacion_fisica)">
              <title>{{ s.nombre(n.id_instalacion_fisica) }} · ID {{ n.id_instalacion_fisica }}</title>
              <rect width="128" height="64" rx="8" /><text x="12" y="27" font-size="17">{{ abreviar(s.nombre(n.id_instalacion_fisica)) }}</text><text x="12" y="48" class="kind">ID {{ n.id_instalacion_fisica }}</text>
              <circle cx="0" cy="32" r="9" class="port" :data-entrada="n.id_instalacion_fisica" @pointerdown.stop />
              <circle cx="128" cy="32" r="9" class="port" @pointerdown.stop="iniciarArrastre($event, n, 'conectar')" />
            </g>
          </svg>
          <div class="foot"><p>Arrastrá los nodos para moverlos. Uní el puerto derecho con el izquierdo del destino.</p><p>Supr elimina la selección. Eliminar un nodo requiere confirmación. Los cambios se guardan explícitamente.</p></div>
        </section>
        <aside class="panel">
          <section><h3>Selección</h3>
            <template v-if="seleccionado"><p>{{ s.nombre(seleccionado.id_instalacion_fisica) }}</p><small>ID estable {{ seleccionado.id_instalacion_fisica }}</small>
              <div class="positions"><label>X<input type="number" :value="seleccionado.x" min="12" max="660" step="any" :disabled="!s.editable.value" @change="s.mover(seleccionado.id_instalacion_fisica, Number($event.target.value), seleccionado.y)" /></label>
                <label>Y<input type="number" :value="seleccionado.y" min="12" max="424" step="any" :disabled="!s.editable.value" @change="s.mover(seleccionado.id_instalacion_fisica, seleccionado.x, Number($event.target.value))" /></label></div>
            </template>
            <p v-else-if="conexionSeleccionada">{{ s.nombre(conexionSeleccionada.desde) }} → {{ s.nombre(conexionSeleccionada.hasta) }}</p>
            <p v-else>Seleccioná una instalación o una conexión.</p>
            <div class="actions"><button v-if="conexionSeleccionada" type="button" :disabled="!s.editable.value" @click="s.invertir">Invertir conexión</button>
              <button v-if="s.seleccion.value" type="button" class="danger" :disabled="!s.editable.value || !!arrastre" @click="s.eliminarSeleccion">{{ seleccionado ? 'Eliminar nodo' : 'Eliminar conexión' }}</button></div>
          </section>
          <section><h3>Recorrido</h3><p class="help">Consulta el borrador en pantalla, incluidos los cambios sin guardar. Respeta el sentido de las conexiones.</p>
            <label>Origen<select v-model="origen"><option v-for="n in s.grafo.value.nodos" :key="n.id_instalacion_fisica" :value="n.id_instalacion_fisica">{{ s.nombre(n.id_instalacion_fisica) }} · #{{ n.id_instalacion_fisica }}</option></select></label>
            <label>Destino<select v-model="destino"><option v-for="n in s.grafo.value.nodos" :key="n.id_instalacion_fisica" :value="n.id_instalacion_fisica">{{ s.nombre(n.id_instalacion_fisica) }} · #{{ n.id_instalacion_fisica }}</option></select></label>
            <button type="button" :disabled="s.consultando.value || s.ocupado.value || s.denegado.value || s.grafo.value.nodos.length < 2" @click="s.consultarRecorrido(origen, destino)">Ver recorrido</button>
            <p v-if="s.consultando.value" role="status">Consultando recorrido…</p>
            <p v-if="s.ruta.value" role="status">{{ s.ruta.value.encontrado ? `${s.ruta.value.tipo === 'directo' ? 'Directo' : 'Indirecto'} · ${s.ruta.value.nodos.map(s.nombre).join(' → ')}` : 'No hay recorrido en esa dirección.' }}</p>
          </section>
          <section><h3>Conectar con teclado</h3>
            <label>Salida<select v-model="desde" :disabled="!s.editable.value"><option v-for="n in s.grafo.value.nodos" :key="n.id_instalacion_fisica" :value="n.id_instalacion_fisica">{{ s.nombre(n.id_instalacion_fisica) }} · #{{ n.id_instalacion_fisica }}</option></select></label>
            <label>Entrada<select v-model="hasta" :disabled="!s.editable.value"><option v-for="n in s.grafo.value.nodos" :key="n.id_instalacion_fisica" :value="n.id_instalacion_fisica">{{ s.nombre(n.id_instalacion_fisica) }} · #{{ n.id_instalacion_fisica }}</option></select></label>
            <button type="button" :disabled="!s.editable.value || s.grafo.value.nodos.length < 2" @click="s.conectar(desde, hasta)">Crear conexión</button>
          </section>
        </aside>
      </div>
    </dialog>
  </Teleport>
</template>
<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useDataUserStore } from '@/stores/dataUserStore';
import { useTopologia } from '@/composables/useTopologia';
import { puedeAdministrarTopologia, curva, entrada, salida } from '@/helpers/topologia';
const emit = defineEmits(['close']);
const store = useDataUserStore();
const s = useTopologia({ autorizado: () => puedeAdministrarTopologia(store.dataUser?.rol) });
const dialog = ref(null), canvas = ref(null), busqueda = ref(''), revisado = ref(false);
const origen = ref(null), destino = ref(null), desde = ref(null), hasta = ref(null), arrastre = ref(null), fantasma = ref('');
let previousFocus, previousOverflow;
const nodo = id => s.grafo.value.nodos.find(n => n.id_instalacion_fisica === id);
const seleccionado = computed(() => s.seleccion.value?.tipo === 'nodo' ? nodo(s.seleccion.value.id) : null);
const conexionSeleccionada = computed(() => s.seleccion.value?.tipo === 'conexion' ? s.grafo.value.conexiones.find(c => c.id === s.seleccion.value.id) : null);
const trazo = c => curva(salida(nodo(c.desde)), entrada(nodo(c.hasta)));
const abreviar = text => text.length > 11 ? `${text.slice(0, 10)}…` : text;
watch(() => s.grafo.value.nodos.map(n => n.id_instalacion_fisica), ids => {
  for (const value of [origen, desde]) if (!ids.includes(value.value)) value.value = ids[0] ?? null;
  for (const value of [destino, hasta]) if (!ids.includes(value.value)) value.value = ids.at(-1) ?? null;
});
watch([origen, destino], () => s.cancelarRecorrido());
watch(s.remoto, () => { revisado.value = false; });
function coordenadas(event) {
  const matrix = canvas.value?.getScreenCTM();
  return matrix ? new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse()) : null;
}
function iniciarArrastre(event, n, tipo) {
  if (event.button !== 0 || !s.editable.value || arrastre.value) return;
  const q = coordenadas(event); if (!q) return;
  event.preventDefault(); canvas.value.focus();
  arrastre.value = { tipo, id: n.id_instalacion_fisica, pointerId: event.pointerId, dx: q.x - n.x, dy: q.y - n.y };
  canvas.value.setPointerCapture(event.pointerId); s.seleccionar('nodo', n.id_instalacion_fisica);
  if (tipo === 'conectar') fantasma.value = curva(salida(n), q);
}
function moverPuntero(event) {
  const d = arrastre.value; if (!d || d.pointerId !== event.pointerId) return;
  const q = coordenadas(event); if (!q) return;
  if (d.tipo === 'mover') s.mover(d.id, q.x - d.dx, q.y - d.dy);
  else fantasma.value = curva(salida(nodo(d.id)), q);
}
function terminarArrastre(event) {
  const d = arrastre.value; if (!d || d.pointerId !== event.pointerId) return;
  if (d.tipo === 'conectar') {
    const target = document.elementFromPoint(event.clientX, event.clientY);
    if (canvas.value.contains(target) && target?.hasAttribute('data-entrada')) s.conectar(d.id, Number(target.getAttribute('data-entrada')));
  }
  cancelarArrastre();
}
function cancelarArrastre() {
  const id = arrastre.value?.pointerId; arrastre.value = null; fantasma.value = '';
  if (id !== undefined && canvas.value?.hasPointerCapture(id)) canvas.value.releasePointerCapture(id);
}
function agregar(item) { s.agregar(item); canvas.value?.focus(); }
function revisarConflicto() { revisado.value = false; s.revisarServidor(); }
function resolver(local) { if (revisado.value) s.resolverConflicto(local); revisado.value = false; }
function solicitarSalida() {
  if (s.ocupado.value) return;
  if (!s.modificado.value || window.confirm('Hay cambios de topología sin guardar. ¿Cerrar y descartarlos?')) emit('close');
}
function protegerSalida(event) { if (s.modificado.value) { event.preventDefault(); event.returnValue = ''; } }
onMounted(() => {
  previousFocus = document.activeElement; previousOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden'; dialog.value.showModal();
  window.addEventListener('beforeunload', protegerSalida); s.cargar();
});
onBeforeUnmount(() => {
  cancelarArrastre(); s.cerrar(); window.removeEventListener('beforeunload', protegerSalida);
  dialog.value?.close(); document.body.style.overflow = previousOverflow; previousFocus?.focus?.();
});
</script>
<style scoped>
.topologia { box-sizing: border-box; width: min(1400px, 96vw); max-height: 94dvh; border: 0; border-radius: 12px; padding: 24px; color: #243a50; background: #fff; overflow: auto; }
.topologia::backdrop { background: #081625b3; }.topologia * { box-sizing: border-box; }header, .actions, .search { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }header { justify-content: space-between; }h2, h3, h4 { margin: 0 0 10px; }p { margin: 10px 0; }.status { margin: 18px 0; justify-content: space-between; }
button, input, select { font: inherit; border: 1px solid #9aa8b3; border-radius: 6px; padding: 8px 10px; background: #f5f7f9; color: #243a50; }button { cursor: pointer; }button:disabled { opacity: .5; cursor: default; }button:hover:not(:disabled) { background: #e3edf4; }.primary { background: #245b80; color: white; }.danger { color: #862222; }
button:focus-visible, input:focus-visible, select:focus-visible, svg:focus-visible { outline: 3px solid #2376ab; outline-offset: 2px; }
.workspace { display: grid; grid-template-columns: minmax(0, 1fr) 290px; gap: 16px; }.panel { min-width: 0; border: 1px solid #c8d4dd; border-radius: 10px; overflow: hidden; }aside section { padding: 16px; }aside section + section { border-top: 1px solid #c8d4dd; }
label { display: grid; gap: 5px; margin-bottom: 12px; }input, select { width: 100%; min-width: 0; }small, .help { font-size: .85rem; color: #52606c; }.search { padding: 14px; align-items: end; }.search label { flex: 1 1 250px; margin: 0; }.results { max-height: 200px; overflow: auto; padding: 0 14px; }.results button { display: flex; width: 100%; justify-content: space-between; text-align: left; margin: 6px 0; gap: 12px; }.results span:first-child { display: grid; overflow-wrap: anywhere; }
svg { display: block; width: 100%; aspect-ratio: 8 / 5; background: #f0f5f8; touch-action: none; }.point { cursor: grab; }.point:active { cursor: grabbing; }.point rect { fill: #fff; stroke: #60809d; stroke-width: 1.5; }.point.active rect, .point:focus-visible rect { stroke: #067da4; stroke-width: 3; }.point text { fill: #243a50; pointer-events: none; }.point .kind { fill: #52606c; font-size: 13px; }.port { fill: #38708d; stroke: white; stroke-width: 2; cursor: crosshair; }
.edge { fill: none; stroke: #7f98b0; stroke-width: 2; }.edge.active, .edge.route { stroke: #067da4; stroke-width: 4; }.hit { fill: none; stroke: transparent; stroke-width: 18; cursor: pointer; }.hit:focus-visible { stroke: #2376ab44; }.ghost { fill: none; stroke: #067da4; stroke-width: 2; stroke-dasharray: 5 5; pointer-events: none; }.foot { padding: 8px 14px; border-top: 1px solid #c8d4dd; font-size: .85rem; }
.positions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 12px; }.error, .notice, .conflict { padding: 12px; border-radius: 6px; overflow-wrap: anywhere; }.error { color: #862222; background: #ffeded; }.notice, .conflict { background: #fff5d9; }.conflict { margin: 16px 0; }.comparison { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin: 12px 0; }.comparison > div { min-width: 0; }pre { max-height: 230px; overflow: auto; background: #172737; color: #edf4fc; padding: 12px; white-space: pre-wrap; overflow-wrap: anywhere; }.check { display: flex; align-items: start; }.check input { width: 18px; flex-shrink: 0; }
@media (max-width: 800px) { .topologia { padding: 14px; }.workspace, .comparison { grid-template-columns: 1fr; } }
</style>
