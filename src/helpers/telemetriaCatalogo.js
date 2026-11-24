// Matriz de acceso compartida con Express: id_priv 0 = SUPER_USER.
import { camposPlaca } from './placaTelemetria.js';
// Solo controla la interfaz. Express verifica sesión y privilegio en cada ruta.
export const accesoCatalogo = Object.freeze({ id_priv: 0, rol: 'SUPER_USER' });
export const puedeAdministrarCatalogo = rol => rol === accesoCatalogo.rol;
export const brokerPiloto = Object.freeze({ id_broker: 'piloto_mqtt_192_168_3_128', host: '192.168.3.128', puerto: 1883 });
export const metadatos = ['instalacion', 'descripcion', ...camposPlaca];
export const copiar = value => JSON.parse(JSON.stringify(value));
const claveValida = value => typeof value === 'string' && /^[A-Za-z0-9_]{1,128}$/.test(value)
  && !['__proto__', 'prototype', 'constructor'].includes(value);
const textoValido = (value, max) => typeof value === 'string' && value.trim().length > 0
  && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value);
const exigir = (value, message) => { if (!value) throw new Error(message); };

export function nuevaFuente() {
  return { id_fuente: '', descripcion: '', perfil: 'telemetria_red_v1',
    mqtt: { ...brokerPiloto, topico: '', campo_identificador: 'instalacion' },
    captura: { ventana_ms: 600000, sin_datos_ms: 30000, estados: ['MARCHA', 'PARO', 'SIN_DATOS'] },
    canales: [], vinculos: [], vinculacion: 'pendiente' };
}

export function nuevoCanal(clave = '', tipo = 'numero') {
  return { id_canal: '', clave, tipo, significado: clave, etiqueta: clave.replaceAll('_', ' '),
    unidad: null, unidad_pendiente: tipo === 'numero' };
}

export function sugerirMuestra(json, fuente) {
  let sample;
  try { sample = JSON.parse(json); } catch { throw new Error('La muestra debe ser un JSON válido.'); }
  exigir(sample && typeof sample === 'object' && !Array.isArray(sample), 'La muestra debe ser un objeto JSON.');
  exigir(claveValida(sample.instalacion), 'La muestra necesita instalacion como ID válido de fuente.');
  exigir(!fuente.id_fuente || fuente.id_fuente === sample.instalacion, 'La instalacion de la muestra no coincide con el ID de la fuente.');
  const existentes = new Set(fuente.canales.map(c => c.clave));
  const canales = [], campos_no_configurables = [];
  for (const [key, value] of Object.entries(sample)) {
    if (metadatos.includes(key)) continue;
    const tipo = typeof value === 'number' && Number.isFinite(value) ? 'numero'
      : typeof value === 'string' && ['MARCHA', 'PARO', 'SIN_DATOS'].includes(value) ? 'estado' : null;
    if (!tipo || !claveValida(key) || `${sample.instalacion}:${key}`.length > 240) {
      campos_no_configurables.push({ clave: key, tipo: value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value,
        motivo: tipo ? 'Clave no admitida para un canal' : 'Tipo o valor no configurable en esta etapa' });
    } else if (!existentes.has(key)) canales.push({ ...nuevoCanal(key, tipo), incluir: true });
  }
  return { id_fuente: sample.instalacion,
    descripcion: textoValido(sample.descripcion, 200) ? sample.descripcion : '', canales, campos_no_configurables };
}

export function combinarSugerencias(actual, nueva) {
  if (!actual || actual.id_fuente !== nueva.id_fuente) return copiar(nueva);
  // La primera sugerencia conserva cualquier revisión manual (etiqueta, selección, etc.).
  const canales = new Map(actual.canales.map(c => [c.clave, copiar(c)]));
  for (const c of nueva.canales) if (!canales.has(c.clave)) canales.set(c.clave, copiar(c));
  const campos = new Map([...actual.campos_no_configurables, ...nueva.campos_no_configurables].map(c => [c.clave, c]));
  for (const c of nueva.canales) campos.delete(c.clave);
  return { id_fuente: nueva.id_fuente, descripcion: actual.descripcion || nueva.descripcion,
    canales: [...canales.values()], campos_no_configurables: [...campos.values()] };
}

export function aplicarSugerencias(fuente, sugerencia) {
  exigir(!fuente.id_fuente || fuente.id_fuente === sugerencia.id_fuente, 'El ID cambió. Volvé a revisar la muestra.');
  const result = copiar(fuente);
  if (!result.id_fuente) result.id_fuente = sugerencia.id_fuente;
  if (!result.descripcion) result.descripcion = sugerencia.descripcion;
  const claves = new Set(result.canales.map(c => c.clave));
  for (const { incluir, ...canal } of sugerencia.canales) {
    if (incluir && !claves.has(canal.clave)) { result.canales.push(copiar(canal)); claves.add(canal.clave); }
  }
  return result;
}

export function solicitudMuestraMqtt(fuente) {
  exigir(fuente && Object.entries(brokerPiloto).every(([k, v]) => fuente.mqtt[k] === v), 'Esta etapa utiliza únicamente el broker del piloto.');
  validarTopico(fuente.mqtt.topico);
  exigir(!fuente.id_fuente || claveValida(fuente.id_fuente), 'Ingresá un ID de fuente válido o dejalo vacío para detectarlo.');
  return { id_broker: fuente.mqtt.id_broker, topico: fuente.mqtt.topico, ...(fuente.id_fuente && { id_fuente: fuente.id_fuente }) };
}

export function validarTopico(topico) {
  exigir(textoValido(topico, 300) && topico === topico.trim() && !/[+#]/.test(topico)
    && !topico.startsWith('$share/'), 'Ingresá el tópico MQTT exacto, sin espacios exteriores, comodines (+, #) ni suscripciones compartidas ($share/).');
  return topico; // MQTT distingue mayúsculas; nunca normalizar el tópico.
}

export function prepararFuente(edicion, original = null) {
  const fuente = copiar(edicion);
  exigir(claveValida(fuente.id_fuente), 'El ID admite entre 1 y 128 letras, números y guiones bajos.');
  exigir(!original || fuente.id_fuente === original.id_fuente, 'No se puede cambiar el ID de una fuente existente.');
  exigir(textoValido(fuente.descripcion, 200), 'Ingresá una descripción de hasta 200 caracteres.');
  validarTopico(fuente.mqtt.topico);
  exigir(Object.entries(brokerPiloto).every(([key, value]) => fuente.mqtt[key] === value), 'Esta etapa utiliza únicamente el broker del piloto.');
  const keys = new Set();
  let numeros = 0, estados = 0;
  fuente.canales = fuente.canales.map(channel => {
    const c = { ...channel };
    exigir(claveValida(c.clave) && !metadatos.includes(c.clave) && !keys.has(c.clave), 'Cada canal necesita una clave válida, única y distinta de los metadatos.');
    keys.add(c.clave);
    c.id_canal = `${fuente.id_fuente}:${c.clave}`;
    exigir(c.id_canal.length <= 240, 'El ID completo de un canal no puede superar 240 caracteres.');
    exigir(['numero', 'estado'].includes(c.tipo), 'Elegí el tipo de cada canal.');
    exigir(textoValido(c.significado, 200) && textoValido(c.etiqueta, 100), 'Completá significado y etiqueta de cada canal.');
    if (c.tipo === 'estado') { estados++; c.unidad = null; c.unidad_pendiente = false; }
    else {
      numeros++;
      const historico = original?.canales.find(old => old.id_canal === c.id_canal);
      if (historico?.unidad != null) exigir(c.unidad === historico.unidad, 'Las unidades confirmadas de los canales existentes se conservan.');
      else c.unidad = typeof c.unidad === 'string' && c.unidad.trim() ? c.unidad.trim() : null;
      exigir(c.unidad === null || textoValido(c.unidad, 32), 'La unidad admite hasta 32 caracteres.');
      c.unidad_pendiente = c.unidad === null;
    }
    return c;
  });
  exigir(numeros + estados > 0 && numeros <= 40 && estados <= 16, 'Agregá al menos un canal. Máximo: 40 numéricos y 16 de estado.');
  for (const old of original?.canales || []) {
    const current = fuente.canales.find(c => c.id_canal === old.id_canal);
    exigir(current && current.tipo === old.tipo && current.significado === old.significado,
      'Conservá los IDs, el tipo y el significado de todos los canales existentes.');
    exigir(old.unidad === null || current.unidad === old.unidad, 'Las unidades confirmadas de los canales existentes se conservan.');
  }
  fuente.vinculos = copiar(original?.vinculos || []);
  fuente.vinculacion = original?.vinculacion || 'pendiente';
  return fuente;
}

// Solo después de revisar el conflicto: conservar los canales agregados,
// identidades, unidades confirmadas y vínculos recibidos del servidor.
export function conciliarFuente(local, remota) {
  if (!remota) return copiar(local);
  const result = copiar(local);
  result.vinculos = copiar(remota.vinculos);
  result.vinculacion = remota.vinculacion;
  result.canales = remota.canales.map(remote => {
    const own = local.canales.find(c => c.clave === remote.clave);
    return { ...remote, etiqueta: own?.etiqueta ?? remote.etiqueta,
      unidad: remote.tipo === 'estado' ? null : remote.unidad ?? own?.unidad ?? null,
      unidad_pendiente: remote.tipo === 'numero' && !(remote.unidad ?? own?.unidad) };
  });
  result.canales.push(...copiar(local.canales.filter(c => !remota.canales.some(r => r.clave === c.clave))));
  return result;
}
