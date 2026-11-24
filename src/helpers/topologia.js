export const puedeAdministrarTopologia = rol => rol === 'SUPER_USER';
export const copiar = value => JSON.parse(JSON.stringify(value));
export const grafoVacio = () => ({ nodos: [], conexiones: [] });
export const firma = grafo => JSON.stringify({ nodos: grafo.nodos, conexiones: grafo.conexiones });
export const contarConexiones = (grafo, id) => grafo.conexiones.filter(c => c.desde === id || c.hasta === id).length;
export function posicionLibre(nodos) {
  for (const y of [95, 305, 200, 390, 25]) for (const x of [30, 185, 340, 495, 650]) {
    if (!nodos.some(n => Math.abs(n.x - x) < 144 && Math.abs(n.y - y) < 80)) return { x, y };
  }
  return { x: 335, y: 390 };
}
export function limitarPosicion(x, y) {
  return { x: Math.max(12, Math.min(660, x)), y: Math.max(12, Math.min(424, y)) };
}
export function curva(a, b) {
  const dx = Math.max(35, Math.abs(b.x - a.x) * .48);
  return `M ${a.x} ${a.y} C ${a.x + dx} ${a.y}, ${b.x - dx} ${b.y}, ${b.x} ${b.y}`;
}
export const salida = n => ({ x: n.x + 128, y: n.y + 32 });
export const entrada = n => ({ x: n.x, y: n.y + 32 });
export function esAtajoSupr(event) {
  return event.key === 'Delete' && !event.defaultPrevented && !event.repeat && !event.isComposing
    && !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey && !event.target?.isContentEditable
    && !event.target?.closest?.('input, textarea, select, [role="textbox"], [contenteditable="true"]');
}
