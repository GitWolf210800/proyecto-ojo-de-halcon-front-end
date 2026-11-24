import { ref, watch } from 'vue';
import { crearApiCatalogo } from '../helpers/telemetriaCatalogoApi.js';

export function useDatosPlaca({ idFuente, autorizado, alDenegar = () => {}, api = crearApiCatalogo() }) {
  const ficha = ref(null), cargando = ref(false), error = ref('');
  let activa = null, cerrada = false;
  function cancelar() { activa?.abort(); activa = null; cargando.value = false; }
  const stop = watch(idFuente, () => { cancelar(); ficha.value = null; error.value = ''; }, { flush: 'sync' });
  async function cargar(mas = false) {
    const id = idFuente();
    if (!id || cerrada || cargando.value || !autorizado() || (mas && !ficha.value?.siguiente_antes)) return;
    const controller = new AbortController(); activa = controller; cargando.value = true; error.value = '';
    try {
      const cursor = mas ? `&antes=${encodeURIComponent(ficha.value.siguiente_antes)}` : '';
      const data = await api(`/fuentes/${encodeURIComponent(id)}/placa?limite=50${cursor}`, { signal: controller.signal });
      if (activa !== controller || idFuente() !== id || cerrada || !autorizado()) return;
      if (data.id_fuente !== id || !Array.isArray(data.actuales) || !Array.isArray(data.historial)) throw new Error('La ficha recibida no es válida.');
      ficha.value = { ...data, historial: mas ? [...ficha.value.historial, ...data.historial] : data.historial };
    } catch (e) {
      if (activa !== controller || e.name === 'AbortError') return;
      error.value = e.status === 503 ? 'Los datos de la placa no están disponibles. Verificá que la migración esté aplicada.'
        : e.status === 404 ? 'La fuente todavía no está registrada.' : e.message;
      if ([401, 403].includes(e.status)) alDenegar();
    } finally { if (activa === controller) { activa = null; cargando.value = false; } }
  }
  function cerrar() { cerrada = true; cancelar(); stop(); }
  return { ficha, cargando, error, cargar, cerrar };
}
