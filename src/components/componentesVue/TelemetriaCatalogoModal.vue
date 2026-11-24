<template>
  <Teleport to="body">
    <dialog ref="dialog" class="catalogo" aria-labelledby="catalogo-title" @cancel.prevent="solicitarSalida()">
      <header class="toolbar">
        <div><p class="eyebrow">Administración · SUPER_USER</p><h2 id="catalogo-title">Catálogo de Placas</h2></div>
        <button type="button" autofocus :disabled="ocupado" @click="solicitarSalida()">Cerrar</button>
      </header>
      <div class="toolbar resumen">
        <span>Revisión del borrador: <strong>{{ borrador?.revision ?? '—' }}</strong></span>
        <span>Versión publicada: <strong>{{ borrador?.version_publicada ?? 'Sin publicación' }}</strong></span>
        <button type="button" :disabled="ocupado || denegado" @click="actualizar">Actualizar borrador</button>
      </div>
      <p v-if="ocupado" role="status">Procesando solicitud…</p>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <p v-if="aviso" class="success" role="status">{{ aviso }}</p>
      <section v-if="salidaPendiente" class="notice" aria-label="Edición sin guardar">
        <p>Hay cambios locales sin guardar. ¿Querés descartarlos?</p>
        <div class="actions"><button type="button" @click="salidaPendiente = null">Seguir editando</button>
          <button type="button" @click="confirmarSalida">Descartar cambios y continuar</button></div>
      </section>
      <section v-if="conflicto" class="notice" aria-label="Revisión de conflicto">
        <h3>Actualizar y revisar</h3>
        <p>La edición local sigue disponible. Actualizá el borrador, compará los cambios y confirmá la revisión antes de guardar o publicar.</p>
        <template v-if="actualizado">
          <p>Revisión recibida: {{ borrador.revision }}. Se conservarán todos los canales, las unidades confirmadas y los vínculos del servidor.</p>
          <div v-if="edicion" class="comparison">
            <div><h4>Edición local</h4><pre>{{ json(edicion) }}</pre></div>
            <div><h4>Fuente en el servidor</h4><pre>{{ remota ? json(remota) : 'La fuente todavía no existe.' }}</pre></div>
          </div>
          <button type="button" :disabled="ocupado" @click="aceptarRevision">Revisé los cambios; usar esta revisión</button>
        </template>
      </section>
      <div v-if="borrador" class="workspace" :aria-busy="ocupado">
        <aside class="sources" aria-label="Fuentes del borrador">
          <div class="toolbar"><h3>Fuentes ({{ borrador.fuentes.length }})</h3>
            <button type="button" :disabled="ocupado || conflicto || denegado" @click="cambiarFuente(null)">Nueva fuente</button></div>
          <p v-if="!borrador.fuentes.length">El borrador todavía no tiene fuentes.</p>
          <ul><li v-for="fuente in borrador.fuentes" :key="fuente.id_fuente">
            <button type="button" class="source" :class="{ selected: original?.id_fuente === fuente.id_fuente }"
              :disabled="ocupado || conflicto || denegado" :aria-pressed="original?.id_fuente === fuente.id_fuente" @click="cambiarFuente(fuente)">
              <strong>{{ fuente.descripcion }}</strong><span>{{ fuente.id_fuente }}</span><small>{{ fuente.canales.length }} canales · {{ fuente.vinculacion }}</small>
            </button>
          </li></ul>
        </aside>
        <section class="editor" aria-label="Editor de fuente">
          <p v-if="!edicion">Seleccioná una fuente o creá una nueva para configurar su tópico y sus canales.</p>
          <DatosPlaca v-if="edicion" :id-fuente="original?.id_fuente || ''" :previa="previaPlaca"
            :autorizado="!denegado && puedeAdministrarCatalogo(store.dataUser?.rol)" @denegado="denegado = true" />
          <form v-if="edicion" @submit.prevent="guardar">
            <fieldset :disabled="ocupado || denegado || conflicto">
              <legend>{{ original ? 'Editar fuente' : 'Nueva fuente' }}</legend>
              <div class="fields">
                <label>ID de fuente<input v-model="edicion.id_fuente" name="id_fuente" :readonly="!!original" maxlength="128" required autocomplete="off" /></label>
                <label>Descripción<input v-model="edicion.descripcion" name="descripcion" maxlength="200" required /></label>
              </div>
              <div class="topic-detection">
                <label>Tópico MQTT exacto<input v-model="edicion.mqtt.topico" name="topico" maxlength="300" required autocomplete="off" spellcheck="false" placeholder="fab1/batan/compactador/cottonia/vieja/JSON" /></label>
                <button type="button" :disabled="esperandoMuestra" @click="detectarMqtt">Detectar desde MQTT</button>
              </div>
              <div v-if="esperandoMuestra" class="actions" role="status"><span>Esperando una muestra…</span>
                <button type="button" @click="cancelarDeteccion()">Cancelar detección</button></div>
              <p v-if="avisoMuestra" role="status" class="help">{{ avisoMuestra }}</p>
              <p v-if="errorMuestra" role="alert" class="error">{{ errorMuestra }}</p>
              <p class="help">Se conservan mayúsculas y minúsculas. Sin comodines ni suscripciones compartidas.</p>
              <p class="broker">Broker: <code>{{ edicion.mqtt.id_broker }}</code> · {{ edicion.mqtt.host }}:{{ edicion.mqtt.puerto }}</p>
              <p class="help">Identificador del mensaje: instalacion · Ventana: 10 min · Sin datos: 30 s</p>
              <details class="sample">
                <summary>Pegar JSON · Completar desde una muestra JSON</summary>
                <p>La muestra propone números finitos, incluido 0, y estados solo para los valores explícitos MARCHA, PARO o SIN_DATOS. instalacion, descripcion, direccion_ip y programa son metadatos.</p>
                <label>Muestra JSON<textarea v-model="muestra" rows="7" spellcheck="false" placeholder='{"instalacion": "id_de_fuente", "descripcion": "Descripción", "medicion": 0}' /></label>
                <button type="button" @click="analizarMuestra(muestra)">Revisar sugerencias</button>
              </details>
              <section v-if="sugerencia" class="suggestions" aria-label="Sugerencias de la muestra">
                  <h3>Revisar sugerencias</h3>
                  <p>ID propuesto: <strong>{{ sugerencia.id_fuente }}</strong></p>
                  <p v-if="recibidaEn !== null" class="help">Muestra recibida: {{ fechaMuestra(recibidaEn) }}</p>
                  <label>Descripción sugerida<input v-model="sugerencia.descripcion" maxlength="200" /></label>
                  <p>{{ sugerencia.canales.length }} canales propuestos. Se combinan por clave, conservando los canales existentes y los cambios manuales. La etiqueta, el tipo y la unidad se revisan en el formulario antes de guardar.</p>
                  <label v-for="canal in sugerencia.canales" :key="canal.clave" class="check">
                    <input v-model="canal.incluir" type="checkbox" />{{ canal.clave }} · {{ canal.tipo === 'numero' ? 'Número · unidad pendiente' : 'Estado explícito · sin unidad' }}
                  </label>
                  <template v-if="sugerencia.campos_no_configurables.length">
                    <h4>Campos no configurables en esta etapa</h4>
                    <ul class="unsupported"><li v-for="campo in sugerencia.campos_no_configurables" :key="campo.clave"><strong>{{ campo.clave }}</strong> · {{ campo.tipo }} · {{ campo.motivo }}</li></ul>
                  </template>
                  <button type="button" @click="aplicarSugerencia">Aplicar selección al formulario</button>
                  <p class="help">Detectar y aplicar sugerencias no guarda ni publica. Usá las acciones de borrador y publicación cuando termines de revisar.</p>
              </section>
              <div class="toolbar"><h3>Canales ({{ edicion.canales.length }})</h3>
                <button type="button" @click="edicion.canales.push(nuevoCanal())">Agregar canal</button></div>
              <p class="help">Una unidad numérica vacía queda pendiente. Los canales existentes conservan identidad, tipo, significado y unidades confirmadas.</p>
              <div v-for="(canal, index) in edicion.canales" :key="index" class="channel">
                <div class="toolbar"><strong>Canal {{ index + 1 }}{{ existente(canal) ? ' · existente' : ' · nuevo' }}</strong>
                  <button v-if="!existente(canal)" type="button" @click="edicion.canales.splice(index, 1)">Quitar canal</button></div>
                <div class="fields">
                  <label>Clave<input v-model="canal.clave" :aria-label="`Clave del canal ${index + 1}`" :readonly="!!existente(canal)" maxlength="128" required @change="completarCanal(canal)" /></label>
                  <label>Tipo<select v-model="canal.tipo" :aria-label="`Tipo del canal ${index + 1}`" :disabled="!!existente(canal)" @change="cambiarTipo(canal)"><option value="numero">Número</option><option value="estado">Estado explícito</option></select></label>
                  <label>Significado<input v-model="canal.significado" :aria-label="`Significado del canal ${index + 1}`" :readonly="!!existente(canal)" maxlength="200" required /></label>
                  <label>Etiqueta<input v-model="canal.etiqueta" :aria-label="`Etiqueta del canal ${index + 1}`" maxlength="100" required /></label>
                  <label v-if="canal.tipo === 'numero'">Unidad<input v-model="canal.unidad" :aria-label="`Unidad del canal ${index + 1}`" :readonly="unidadConfirmada(canal)" maxlength="32" placeholder="Desconocida / pendiente" /><small>{{ unidadConfirmada(canal) ? 'Unidad confirmada; se conserva.' : canal.unidad?.trim() ? 'Se confirmará al guardar.' : 'Unidad pendiente.' }}</small></label>
                  <p v-else class="help">Estado explícito del mensaje: sin unidad. No convierte valores numéricos en marcha o paro.</p>
                </div>
                <small class="channel-id">ID: {{ edicion.id_fuente || '(fuente)' }}:{{ canal.clave || '(clave)' }}</small>
              </div>
              <p class="help">Vínculos: {{ edicion.vinculos.length }} · {{ edicion.vinculacion }}. Se conservan al guardar. Su edición y las alarmas corresponden a una etapa posterior.</p>
              <div class="actions"><button type="submit" class="primary" :disabled="!modificado">Guardar borrador</button><span>{{ modificado ? 'Cambios locales sin guardar' : 'Sin cambios locales' }}</span></div>
            </fieldset>
          </form>
        </section>
      </div>
      <section v-if="borrador" class="publication" aria-labelledby="publication-title">
        <div class="toolbar"><h3 id="publication-title">Publicación</h3>
          <button type="button" class="primary" :disabled="!puedeRevisar" @click="revisar">Revisar para publicar</button></div>
        <p>La publicación incluye todas las fuentes guardadas del borrador. Guardá los cambios locales antes de preparar una versión.</p>
        <div v-if="borrador.operacion_pendiente" class="notice actions">
          <span>Operación pendiente: versión {{ borrador.operacion_pendiente }}</span>
          <button type="button" :disabled="ocupado || denegado" @click="consultarSnapshot(borrador.operacion_pendiente)">Revisar publicación pendiente</button>
        </div>
        <form class="actions version-query" @submit.prevent="consultarSnapshot(versionConsulta)">
          <label>Consultar versión<input v-model="versionConsulta" type="number" min="1" max="4294967294" required /></label>
          <button type="submit" :disabled="ocupado || denegado">Consultar publicación</button>
        </form>
        <div v-if="publicacion" class="publication-state" role="status">
          <strong>Versión {{ publicacion.version }} · {{ estado(publicacion.estado) }}</strong> · Revisión {{ publicacion.revision }} · Intentos {{ publicacion.intentos ?? 0 }}
          <button type="button" :disabled="ocupado || denegado" @click="consultarEstado">Consultar estado</button>
          <p v-if="publicacion.error_codigo">Código informado por Express: {{ publicacion.error_codigo }}</p>
        </div>
        <div v-if="snapshot" class="snapshot">
          <h4>Contenido del snapshot · versión {{ snapshot.version }} · revisión {{ snapshot.revision }}</h4>
          <p>{{ snapshot.catalogo.fuentes.length }} fuentes · {{ snapshot.catalogo.fuentes.reduce((n, f) => n + f.canales.length, 0) }} canales</p>
          <p v-if="modificado" class="notice">Los cambios locales sin guardar no forman parte de este snapshot.</p>
          <p v-if="snapshot.revision !== borrador.revision" class="notice">Este snapshot corresponde a la revisión {{ snapshot.revision }}. El borrador actual está en la revisión {{ borrador.revision }}; sus cambios posteriores no se incluyen.</p>
          <pre tabindex="0" aria-label="Contenido completo del snapshot">{{ json(snapshot.catalogo) }}</pre>
          <template v-if="['pendiente', 'fallida', 'procesando'].includes(publicacion.estado)">
            <label class="check"><input v-model="confirmado" type="checkbox" :disabled="ocupado || denegado || conflicto" />Revisé el snapshot completo de la versión {{ snapshot.version }} y confirmo su publicación.</label>
            <button type="button" class="primary" :disabled="!puedeProcesar" @click="procesar">{{ publicacion.estado === 'pendiente' ? 'Confirmar publicación' : 'Confirmar y reintentar publicación' }}</button>
          </template>
        </div>
        <p class="help">La recepción real del tópico se comprueba en Node-RED cuando la versión entre en vigencia.</p>
      </section>
    </dialog>
  </Teleport>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useDataUserStore } from '@/stores/dataUserStore';
import { nuevoCanal, puedeAdministrarCatalogo } from '@/helpers/telemetriaCatalogo';
import { useTelemetriaCatalogo } from '@/composables/useTelemetriaCatalogo';
import { useMuestraTelemetria } from '@/composables/useMuestraTelemetria';
import DatosPlaca from './DatosPlaca.vue';
const emit = defineEmits(['close']);
const store = useDataUserStore();
const { borrador, edicion, original, ocupado, error, aviso, denegado, conflicto, actualizado, publicacion, snapshot,
  confirmado, modificado, remota, puedeRevisar, puedeProcesar, actualizar, seleccionar, aceptarRevision, guardar,
  revisar, consultarSnapshot, consultarEstado, procesar, cancelar } = useTelemetriaCatalogo({ autorizado: () => puedeAdministrarCatalogo(store.dataUser?.rol) });
const { sugerencia, errorMuestra, esperandoMuestra, avisoMuestra, recibidaEn, previaPlaca, analizarMuestra, aplicarSugerencia,
  detectarMqtt, cancelarDeteccion, cerrar: cerrarMuestra } = useMuestraTelemetria({ edicion,
  autorizado: () => puedeAdministrarCatalogo(store.dataUser?.rol) && !denegado.value && !ocupado.value && !conflicto.value,
  alDenegar: () => { denegado.value = true; } });
const dialog = ref(null), muestra = ref(''), versionConsulta = ref(''), salidaPendiente = ref(null);
let previousFocus, previousOverflow;
const json = value => JSON.stringify(value, null, 2);
const estado = value => ({ pendiente: 'Pendiente', procesando: 'Procesando', sincronizada: 'Sincronizada', publicada: 'Publicada', fallida: 'Fallida', recuperando: 'Recuperando', cancelada: 'Cancelada' }[value] || 'Estado no reconocido');
const existente = canal => canal.id_canal && original.value?.canales.find(c => c.id_canal === canal.id_canal);
const unidadConfirmada = canal => existente(canal)?.unidad != null;
const fechaMuestra = value => new Date(value).toLocaleString('es-AR');
function cambiarTipo(canal) { canal.unidad = null; canal.unidad_pendiente = canal.tipo === 'numero'; }
function completarCanal(canal) { if (!canal.significado) canal.significado = canal.clave; if (!canal.etiqueta) canal.etiqueta = canal.clave.replaceAll('_', ' '); }
function cambiarFuente(fuente) { solicitarSalida(() => { seleccionar(fuente); muestra.value = ''; sugerencia.value = null; errorMuestra.value = ''; }); }
function solicitarSalida(action = () => emit('close')) {
  if (ocupado.value) return;
  cancelarDeteccion(false);
  if (modificado.value) salidaPendiente.value = action;
  else action();
}
function confirmarSalida() { const action = salidaPendiente.value; salidaPendiente.value = null; action?.(); }
function protegerSalida(event) { if (modificado.value) { event.preventDefault(); event.returnValue = ''; } }
onMounted(() => {
  previousFocus = document.activeElement; previousOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden'; dialog.value.showModal();
  window.addEventListener('beforeunload', protegerSalida);
  actualizar();
});
onBeforeUnmount(() => {
  cerrarMuestra();
  cancelar(); window.removeEventListener('beforeunload', protegerSalida);
  dialog.value?.close(); document.body.style.overflow = previousOverflow; previousFocus?.focus();
});
</script>

<style scoped>
.catalogo { position: fixed; inset: 0; margin: auto; width: min(1240px, 96vw); max-height: 92vh; max-height: 92dvh; box-sizing: border-box; padding: 24px; border: 0; border-radius: 12px; background: #fff; color: #222; box-shadow: 0 12px 48px #0006; overflow: auto; overscroll-behavior: contain; touch-action: pan-x pan-y; text-align: left; white-space: normal; font: 15px/1.5 Arial, sans-serif; }
.catalogo::backdrop { background: #0009; }
.catalogo * { box-sizing: border-box; }
h2, h3, h4, p { margin: 0 0 12px; }
h2 { font-size: 1.45rem; } h3 { font-size: 1.1rem; } h4 { font-size: 1rem; }
.eyebrow { margin: 0 0 4px; font-size: .78rem; color: #526477; }
.toolbar, .actions { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
.toolbar { justify-content: space-between; }.toolbar h3 { margin: 0; }
.resumen { padding: 14px; margin: 20px 0; background: #edf2f6; border-radius: 8px; }
.workspace { display: grid; grid-template-columns: minmax(220px, 1fr) minmax(0, 3fr); gap: 24px; margin-top: 20px; }
.sources, .editor { min-width: 0; }.sources ul { padding: 0; list-style: none; max-height: 65vh; overflow: auto; }.sources li { margin-bottom: 8px; }
.source { width: 100%; text-align: left; display: grid; gap: 4px; overflow-wrap: anywhere; }.source.selected { background: #e7f2fa; border-color: #2376ab; }.source span { font-size: .8rem; }
button { font: inherit; padding: 8px 12px; border: 1px solid #9aa8b3; border-radius: 6px; background: #f5f7f9; color: #243a50; cursor: pointer; }
button:hover:not(:disabled) { background: #e3edf4; }button:disabled { opacity: .5; cursor: default; }.primary { color: #fff; background: #245b80; border-color: #245b80; }.primary:hover:not(:disabled) { background: #17425f; }
button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible, summary:focus-visible, pre:focus-visible { outline: 3px solid #2376ab; outline-offset: 2px; }
fieldset { border: 0; padding: 0; margin: 0; min-width: 0; }legend { font-size: 1.15rem; font-weight: bold; margin-bottom: 12px; }
label { display: grid; gap: 4px; margin-bottom: 12px; font-weight: 600; min-width: 0; }
input, select, textarea { font: inherit; width: 100%; min-width: 0; padding: 8px; border: 1px solid #96a4af; border-radius: 5px; background: #fff; color: #222; }input[readonly], select:disabled { background: #edf0f3; }textarea { resize: vertical; font-family: monospace; }
.fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 14px; }.help, small { color: #52606c; font-size: .85rem; font-weight: normal; }.broker, .channel-id { overflow-wrap: anywhere; }
.topic-detection { display: flex; flex-wrap: wrap; gap: 12px; align-items: end; margin-bottom: 12px; }.topic-detection label { flex: 1 1 300px; margin: 0; }
.suggestions { padding: 14px; border: 1px solid #c8d4dd; border-radius: 8px; margin-bottom: 20px; }.unsupported { overflow-wrap: anywhere; }
.sample { border: 1px solid #c8d4dd; padding: 14px; border-radius: 8px; margin: 20px 0; }summary { cursor: pointer; font-weight: bold; }details[open] summary { margin-bottom: 12px; }.suggestions { margin-top: 14px; }
.check { display: flex; align-items: flex-start; gap: 8px; font-weight: normal; }.check input { width: 18px; height: 18px; flex-shrink: 0; margin-top: 3px; }
.channel { border: 1px solid #d4dde4; border-radius: 8px; padding: 14px; margin: 12px 0; }.channel .toolbar { margin-bottom: 12px; }
.error, .notice, .success { padding: 12px; border-radius: 6px; overflow-wrap: anywhere; }.error { color: #862222; background: #ffeded; }.notice { color: #654b0d; background: #fff5d9; margin: 14px 0; }.success { color: #195936; background: #e8f6ee; }
.comparison { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }.comparison > div { min-width: 0; }
.publication { border-top: 1px solid #c8d4dd; margin-top: 24px; padding-top: 20px; }.publication > .toolbar { margin-bottom: 12px; }.version-query { align-items: end; margin: 16px 0; }.version-query label { margin: 0; max-width: 200px; }.publication-state { padding: 12px; background: #edf2f6; border-radius: 8px; margin: 12px 0; }.publication-state button { margin-left: 10px; }.snapshot { margin-top: 16px; }
pre { max-height: 350px; overflow: auto; background: #172737; color: #e5eef7; border-radius: 8px; padding: 14px; font: 13px/1.6 monospace; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; }
@media (max-width: 760px) { .catalogo { padding: 16px; }.workspace, .comparison { grid-template-columns: 1fr; }.sources ul { max-height: 200px; }.fields { grid-template-columns: 1fr; }.publication-state button { margin: 8px 0 0; }h2 { font-size: 1.2rem; } }
</style>
