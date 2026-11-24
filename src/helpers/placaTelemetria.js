export const camposPlaca = Object.freeze(['direccion_ip', 'version_firmware', 'programa', 'modelo_placa', 'numero_serie']);
export const etiquetasPlaca = Object.freeze({ direccion_ip: 'Dirección IP', version_firmware: 'Versión de firmware',
  programa: 'Archivo de programa', modelo_placa: 'Modelo de placa', numero_serie: 'Número de serie' });
const limites = { direccion_ip: 45, version_firmware: 64, programa: 255, modelo_placa: 100, numero_serie: 100 };
const control = /[\u0000-\u001f\u007f]/;
const surrogate = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

// Compatibilidad con detecciones antiguas y con JSON pegado: solo vista previa.
// Express vuelve a validar antes de cualquier persistencia en la ruta interna.
export function normalizarValorPlaca(campo, value) {
  if (typeof value !== 'string' || control.test(value) || surrogate.test(value)) return null;
  let valor = value.trim();
  if (campo === 'programa') {
    if (valor.length > 1024 || /[<>:"|?*]/.test(valor.replace(/^[A-Za-z]:[\\/]/, ''))) return null;
    valor = valor.split(/[\\/]/).at(-1);
    if (['.', '..'].includes(valor) || !/^[\p{L}\p{N}_ .()+@-]+$/u.test(valor)) return null;
  }
  if (!valor || valor.length > limites[campo]) return null;
  if (campo === 'direccion_ip') {
    if (valor.includes('%')) return null;
    if (valor.includes(':')) {
      if (!/^[0-9a-f:.]+$/i.test(valor)) return null;
      try { valor = new URL(`http://[${valor}]/`).hostname.slice(1, -1); } catch { return null; }
    } else if (!/^(0|[1-9]\d{0,2})(\.(0|[1-9]\d{0,2})){3}$/.test(valor) || valor.split('.').some(n => Number(n) > 255)) return null;
  }
  return valor;
}

export function vistaPreviaPlaca(muestra = {}, observadaEn = null, metadatos) {
  return camposPlaca.map(campo => {
    const nuevo = Array.isArray(metadatos) ? metadatos.find(c => c.campo === campo) : null;
    const raw = nuevo ? nuevo.valor : muestra[campo];
    const valor = normalizarValorPlaca(campo, raw);
    return { campo, valor, observada_en: valor !== null ? (nuevo?.observada_en ?? observadaEn) : null,
      estado: valor !== null ? 'reportado' : nuevo?.estado === 'invalido' || (!nuevo && Object.hasOwn(muestra, campo)) ? 'invalido' : 'ausente' };
  });
}
