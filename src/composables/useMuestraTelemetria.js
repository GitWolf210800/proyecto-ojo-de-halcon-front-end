import { ref, watch } from 'vue';
import { aplicarSugerencias, combinarSugerencias, solicitudMuestraMqtt, sugerirMuestra } from '../helpers/telemetriaCatalogo.js';
import { crearApiCatalogo } from '../helpers/telemetriaCatalogoApi.js';
import { vistaPreviaPlaca } from '../helpers/placaTelemetria.js';

export const ESPERA_MUESTRA_MS = 15000;
export function useMuestraTelemetria({ edicion, autorizado, alDenegar = () => {}, api = crearApiCatalogo(),
  programar = setTimeout, desprogramar = clearTimeout }) {
  const sugerencia = ref(null), errorMuestra = ref(''), esperandoMuestra = ref(false), avisoMuestra = ref(''), recibidaEn = ref(null);
  const previaPlaca = ref(null);
  let activa = null, cerrado = false;
  const terminar = solicitud => {
    desprogramar(solicitud.timer);
    if (activa === solicitud) { activa = null; esperandoMuestra.value = false; }
  };
  function cancelarDeteccion(mostrarAviso = true) {
    if (!activa) return;
    const solicitud = activa; terminar(solicitud);
    solicitud.controller.abort(); solicitud.rechazar(new DOMException('Detección cancelada', 'AbortError'));
    if (mostrarAviso) avisoMuestra.value = 'Detección cancelada. Se conservan los cambios del formulario.';
  }
  const dejarDeObservar = watch(() => [edicion.value, edicion.value?.id_fuente,
    edicion.value?.mqtt.id_broker, edicion.value?.mqtt.host, edicion.value?.mqtt.puerto, edicion.value?.mqtt.topico], () => {
    cancelarDeteccion(false); sugerencia.value = null; previaPlaca.value = null; errorMuestra.value = ''; avisoMuestra.value = ''; recibidaEn.value = null;
  }, { flush: 'sync' });

  function recibirPropuesta(propuesta) {
    const combinada = combinarSugerencias(sugerencia.value, propuesta);
    // Completar solo la identidad vacía. Los canales siguen siendo propuestas.
    if (!edicion.value.id_fuente) edicion.value.id_fuente = propuesta.id_fuente;
    sugerencia.value = combinada;
  }
  function analizarMuestra(json) {
    cancelarDeteccion(false); errorMuestra.value = ''; avisoMuestra.value = ''; recibidaEn.value = null;
    try { recibirPropuesta(sugerirMuestra(json, edicion.value)); previaPlaca.value = vistaPreviaPlaca(JSON.parse(json)); }
    catch (e) { errorMuestra.value = e.message; }
  }
  function aplicarSugerencia() {
    if (!sugerencia.value || cerrado) return;
    try {
      const preview = previaPlaca.value;
      edicion.value = aplicarSugerencias(edicion.value, sugerencia.value);
      sugerencia.value = null; previaPlaca.value = preview;
    }
    catch (e) { errorMuestra.value = e.message; }
  }
  async function detectarMqtt() {
    if (activa || cerrado || !autorizado()) return;
    errorMuestra.value = ''; avisoMuestra.value = ''; recibidaEn.value = null;
    let body;
    try { body = solicitudMuestraMqtt(edicion.value); }
    catch (e) { errorMuestra.value = e.message; return; }
    const solicitud = { controller: new AbortController() };
    const interrupcion = new Promise((_, reject) => { solicitud.rechazar = reject; });
    activa = solicitud; esperandoMuestra.value = true;
    solicitud.timer = programar(() => {
      solicitud.rechazar(new Error('No llegó ningún mensaje válido en 15 segundos. Verificá el tópico exacto, el ID de fuente y que el equipo esté enviando datos.'));
      solicitud.controller.abort();
    }, ESPERA_MUESTRA_MS);
    try {
      const data = await Promise.race([api('/muestra-mqtt', { method: 'POST', body, signal: solicitud.controller.signal }), interrupcion]);
      if (activa !== solicitud || cerrado || !autorizado()) return;
      const propuesta = sugerirMuestra(JSON.stringify(data.muestra), edicion.value);
      terminar(solicitud);
      recibirPropuesta(propuesta);
      previaPlaca.value = vistaPreviaPlaca(data.muestra, data.recibida_en, data.metadatos);
      recibidaEn.value = data.recibida_en;
      avisoMuestra.value = 'Muestra recibida. Revisá las sugerencias antes de aplicarlas al formulario.';
    } catch (e) {
      if (activa !== solicitud || cerrado) return;
      errorMuestra.value = e.name === 'AbortError' ? 'Detección cancelada.' : e.message;
      if ([401, 403].includes(e.status)) alDenegar();
    } finally { terminar(solicitud); }
  }
  function cerrar() { cerrado = true; cancelarDeteccion(false); dejarDeObservar(); }
  return { sugerencia, errorMuestra, esperandoMuestra, avisoMuestra, recibidaEn, previaPlaca,
    analizarMuestra, aplicarSugerencia, detectarMqtt, cancelarDeteccion, cerrar };
}
