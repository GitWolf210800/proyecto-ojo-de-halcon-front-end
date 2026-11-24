const messages = {
  400: 'La solicitud no es válida. Revisá los datos.',
  401: 'La sesión venció. Volvé a iniciar sesión.',
  403: 'Express denegó el acceso. Se requiere una sesión SUPER_USER y un origen permitido.',
  404: 'No se encontró esa publicación.',
  409: 'Hay un conflicto. La edición local se conserva: actualizá el borrador y revisá antes de continuar.',
  413: 'La fuente supera el tamaño permitido por el servidor.',
  415: 'El servidor requiere contenido JSON.',
  422: 'La configuración no fue aceptada. Revisá identidades, canales, unidades y tópico.',
  503: 'El catálogo no está disponible. Consultá el estado antes de reintentar una publicación.',
};
const mensajesMuestra = {
  408: 'No llegó ningún mensaje válido en 15 segundos. Verificá el tópico exacto, el ID de fuente y que el equipo esté enviando datos.',
  409: 'Hay una detección en curso. Esperá a que termine antes de volver a intentar.',
  503: 'El servicio de detección MQTT no está disponible. Intentá nuevamente más tarde.',
};

export function crearApiCatalogo({ base = import.meta.env?.VITE_SERVER_API || '', fetcher = (...args) => fetch(...args) } = {}) {
  return async (path, { method = 'GET', body, signal } = {}) => {
    const esMuestra = path === '/muestra-mqtt';
    let response;
    try {
      response = await fetcher(`${base.replace(/\/$/, '')}/api/admin/telemetria-catalogo${path}`, {
        method, credentials: 'include', cache: 'no-store', signal,
        ...(body !== undefined && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
      });
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      throw new Error(esMuestra ? 'No se pudo completar la detección MQTT. Tu edición local se conserva.'
        : 'No se pudo conectar. Tu edición local se conserva. Si estabas publicando, consultá el estado.');
    }
    if (!response.ok) {
      const error = new Error((esMuestra && mensajesMuestra[response.status]) || messages[response.status] || 'No se pudo completar la operación. Tu edición local se conserva.');
      error.status = response.status;
      throw error;
    }
    return response.json();
  };
}
