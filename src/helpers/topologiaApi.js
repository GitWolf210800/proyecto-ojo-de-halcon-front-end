const mensajes = {
  400: 'La solicitud no es válida. Revisá los datos.', 401: 'La sesión venció. Volvé a ingresar.',
  403: 'Express denegó el acceso. Se requiere SUPER_USER y un origen permitido.',
  409: 'Otro usuario cambió el borrador. Tu edición se conserva: consultá la revisión del servidor antes de guardar.',
  413: 'El borrador supera el tamaño admitido.', 415: 'El servidor requiere JSON.',
  422: 'Revisá las instalaciones, las posiciones y las conexiones. Una instalación puede haber dejado de existir.',
  503: 'Topología no está disponible. Verificá que su migración esté aplicada.',
};
export function crearApiTopologia({ base = import.meta.env?.VITE_SERVER_API || '', fetcher = (...args) => fetch(...args) } = {}) {
  return async (path, { method = 'GET', body, signal } = {}) => {
    let response;
    try { response = await fetcher(`${base.replace(/\/$/, '')}/api/admin/topologia${path}`, {
      method, credentials: 'include', cache: 'no-store', signal,
      ...(body !== undefined && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    }); } catch (e) {
      if (e.name === 'AbortError') throw e;
      throw new Error('No se pudo conectar. La edición local se conserva; consultá el servidor antes de reintentar un guardado.');
    }
    if (!response.ok) { const e = new Error(mensajes[response.status] || 'No se pudo completar la operación.'); e.status = response.status; throw e; }
    return response.json();
  };
}
