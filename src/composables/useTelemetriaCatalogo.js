import { computed, ref } from 'vue';
import { conciliarFuente, copiar, nuevaFuente, prepararFuente } from '../helpers/telemetriaCatalogo.js';
import { crearApiCatalogo } from '../helpers/telemetriaCatalogoApi.js';

export function useTelemetriaCatalogo({ autorizado, api = crearApiCatalogo() }) {
  const borrador = ref(null);
  const edicion = ref(null);
  const original = ref(null);
  const baseEdicion = ref('');
  const revisionEdicion = ref(null);
  const ocupado = ref(false);
  const error = ref('');
  const aviso = ref('');
  const denegado = ref(false);
  const conflicto = ref(false);
  const actualizado = ref(false);
  const publicacion = ref(null);
  const snapshot = ref(null);
  const confirmado = ref(false);
  const controller = new AbortController();
  const modificado = computed(() => edicion.value !== null && JSON.stringify(edicion.value) !== baseEdicion.value);
  const remota = computed(() => borrador.value?.fuentes.find(f => f.id_fuente === edicion.value?.id_fuente) || null);
  const puedeRevisar = computed(() => !!borrador.value?.fuentes.length && !modificado.value && !conflicto.value && !denegado.value && !ocupado.value);
  const puedeProcesar = computed(() => snapshot.value && confirmado.value && !conflicto.value && !denegado.value && !ocupado.value
    && publicacion.value?.version === snapshot.value.version && ['pendiente', 'fallida', 'procesando'].includes(publicacion.value.estado));

  async function ejecutar(action) {
    if (ocupado.value || controller.signal.aborted) return;
    if (!autorizado() || denegado.value) { error.value = 'Se requiere una sesión SUPER_USER.'; return; }
    ocupado.value = true; error.value = ''; aviso.value = '';
    try { return await action(); }
    catch (e) {
      if (e.name === 'AbortError') return;
      error.value = e.message;
      if (e.status === 409) { conflicto.value = true; actualizado.value = false; confirmado.value = false; }
      if ([401, 403].includes(e.status)) { denegado.value = true; confirmado.value = false; }
    } finally { ocupado.value = false; }
  }
  const pedir = (path, options = {}) => api(path, { ...options, signal: controller.signal });

  async function leerBorrador() {
    const data = await pedir('/borrador?limite=100');
    if (!Number.isInteger(data.revision) || !Array.isArray(data.fuentes) || data.hay_mas) {
      throw new Error('No se pudo obtener el borrador completo. Actualizá antes de editar.');
    }
    borrador.value = data;
    if (edicion.value && revisionEdicion.value !== data.revision) conflicto.value = true;
    if (conflicto.value) actualizado.value = true;
    return data;
  }
  const actualizar = () => ejecutar(leerBorrador);

  function seleccionar(fuente = null) {
    if (ocupado.value || conflicto.value || !borrador.value) return;
    original.value = fuente ? copiar(fuente) : null;
    edicion.value = fuente ? copiar(fuente) : nuevaFuente();
    baseEdicion.value = JSON.stringify(edicion.value);
    revisionEdicion.value = borrador.value.revision;
    error.value = ''; aviso.value = '';
  }

  function aceptarRevision() {
    if (!actualizado.value || ocupado.value) return;
    if (edicion.value) {
      edicion.value = conciliarFuente(edicion.value, remota.value);
      original.value = remota.value ? copiar(remota.value) : null;
      baseEdicion.value = JSON.stringify(original.value || nuevaFuente());
      revisionEdicion.value = borrador.value.revision;
    }
    conflicto.value = false; actualizado.value = false; error.value = ''; confirmado.value = false;
    aviso.value = 'Revisión actualizada. Comprobá el formulario antes de guardar; se conservaron los canales, unidades confirmadas y vínculos del servidor.';
  }

  const guardar = () => ejecutar(async () => {
    if (conflicto.value) throw new Error('Actualizá y revisá el conflicto antes de guardar.');
    if (!edicion.value) return;
    if (!original.value && borrador.value.fuentes.some(f => f.id_fuente === edicion.value.id_fuente)) {
      throw new Error('Ese ID ya existe. Seleccioná la fuente del borrador para editarla.');
    }
    const fuente = prepararFuente(edicion.value, original.value);
    const result = await pedir(`/borrador/fuentes/${encodeURIComponent(fuente.id_fuente)}`, {
      method: 'PUT', body: { revision_esperada: revisionEdicion.value, fuente },
    });
    borrador.value = { ...borrador.value, revision: result.revision,
      fuentes: [...borrador.value.fuentes.filter(f => f.id_fuente !== fuente.id_fuente), fuente].sort((a, b) => a.id_fuente.localeCompare(b.id_fuente)) };
    original.value = copiar(fuente); edicion.value = copiar(fuente);
    baseEdicion.value = JSON.stringify(fuente); revisionEdicion.value = result.revision;
    confirmado.value = false;
    aviso.value = `Borrador guardado. Revisión ${result.revision}. La publicación se realiza por separado.`;
  });

  function registrarEstado(data) {
    publicacion.value = data;
    if (!borrador.value) return;
    if (data.estado === 'publicada') {
      borrador.value.version_publicada = Math.max(borrador.value.version_publicada || 0, data.version);
    }
    if (['publicada', 'cancelada'].includes(data.estado) && borrador.value.operacion_pendiente === data.version) {
      borrador.value.operacion_pendiente = null;
    }
  }
  async function leerSnapshot(version) {
    snapshot.value = null; confirmado.value = false;
    const data = await pedir(`/publicaciones/${version}/snapshot`);
    if (data.version !== version || !Number.isInteger(data.revision) || data.catalogo?.revision !== data.revision
      || data.catalogo?.version !== version || !Array.isArray(data.catalogo?.fuentes)) {
      throw new Error('El snapshot recibido no es válido. Volvé a consultarlo.');
    }
    snapshot.value = data;
    registrarEstado(data);
  }
  const revisar = () => {
    if (!puedeRevisar.value) return;
    return ejecutar(async () => {
      snapshot.value = null; confirmado.value = false;
      const data = await pedir('/publicaciones', { method: 'POST', body: { revision_esperada: borrador.value.revision } });
      registrarEstado(data);
      if (!['publicada', 'cancelada'].includes(data.estado)) borrador.value.operacion_pendiente = data.version;
      await leerSnapshot(data.version);
    });
  };
  const consultarSnapshot = version => ejecutar(async () => {
    const number = Number(version);
    if (!Number.isInteger(number) || number <= 0 || number >= 4294967295) throw new Error('Ingresá una versión válida.');
    await leerSnapshot(number);
  });
  const consultarEstado = () => ejecutar(async () => {
    if (!publicacion.value) return;
    confirmado.value = false;
    registrarEstado(await pedir(`/publicaciones/${publicacion.value.version}`));
  });
  const procesar = () => {
    if (!puedeProcesar.value) return;
    return ejecutar(async () => {
      confirmado.value = false;
      const data = await pedir(`/publicaciones/${snapshot.value.version}/procesar`, {
        method: 'POST', body: { revision_esperada: snapshot.value.revision },
      });
      registrarEstado(data);
      aviso.value = data.estado === 'publicada' ? 'Express confirmó la publicación.' : 'Operación recibida. Consultá su estado para conocer el resultado.';
    });
  };
  return { borrador, edicion, original, revisionEdicion, ocupado, error, aviso, denegado, conflicto, actualizado,
    publicacion, snapshot, confirmado, modificado, remota, puedeRevisar, puedeProcesar, actualizar, seleccionar,
    aceptarRevision, guardar, revisar, consultarSnapshot, consultarEstado, procesar, cancelar: () => controller.abort() };
}
