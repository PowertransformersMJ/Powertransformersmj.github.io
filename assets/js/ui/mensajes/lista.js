// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Mensajes (chat directo de SGM, `99 §266`) · LISTA de conversaciones
// ──────────────────────────────────────────────────────────────────────────────
// Pinta la lista que entrega la escucha (repo.escucharConversaciones, 50 como mucho, la más
// reciente arriba): el nombre del otro, el resumen del último mensaje, la hora y «Nuevo»
// si hay algo sin leer (sale de la conversación misma: 0 lecturas extra).
// Sin conexión: una lista VACÍA que llega de la caché NO es «no tiene conversaciones»:
// dice «Sin conexión: no se pudo revisar» (L-176).
// Cada cambio PONE AL DÍA los botones existentes (por convId) en vez de rehacer la lista: quien
// usa teclado o lector de pantalla no pierde el foco ni se le relee la lista.
// Archivo NUEVO a propósito (L-102).
// ══════════════════════════════════════════════════════════════════════════════

import { TEXTOS_CHAT, fechaHoraCorta } from '../../domain/mensajes_textos.js';
import { h, vaciar, aviso, mensajeDe } from './comun.js';

/** Textos propios de la lista. */
export const TEXTOS_LISTA = Object.freeze({
  titulo: 'Conversaciones',
  sinMensajes: 'Sin mensajes todavía.',
  usted: 'Usted: ',
  ustedEnvio: 'Usted envió un mensaje.',
  mensajeDe: 'Mensaje de ',
  laOtraPersona: 'la otra persona',
  sinNombre: 'Sin nombre',
  desactualizada: 'Sin conexión: la lista puede no estar al día.'
});

/** La línea de resumen de una conversación (el texto del último mensaje, o quién lo envió). */
export function resumenLista(c, uid) {
  const u = c && c.ultimo;
  if (!u) return TEXTOS_LISTA.sinMensajes;
  const propio = u.por === uid;
  if (u.resumen) return (propio ? TEXTOS_LISTA.usted : '') + u.resumen;
  if (propio) return TEXTOS_LISTA.ustedEnvio;
  const nombre = (c.nombres && c.nombres[u.por]) || TEXTOS_LISTA.laOtraPersona;
  return TEXTOS_LISTA.mensajeDe + nombre + '.';
}

/** Lo pintado en cada caja de lista: los avisos, la <ul> y un botón por conversación (por convId). */
const pintadas = new WeakMap();

/** El elemento con el foco (para devolvérselo si el navegador lo perdió al mover un botón). */
const activoAhora = () => (globalThis.document && globalThis.document.activeElement) || null;

function crearItem(e, convId) {
  const nombre = h('span', { class: 'msj-conv-nombre' });
  const hora = h('span', { class: 'msj-conv-hora', hidden: true });
  const resumen = h('span', { class: 'msj-conv-resumen' });
  const nuevo = h('span', { class: 'msj-nuevo', text: TEXTOS_CHAT.nuevo, hidden: true });
  const boton = h('button', { class: 'msj-conv-btn', type: 'button', dataset: { conv: convId }, onclick: () => e.alAbrir(convId) },
    nombre, hora, resumen, nuevo);
  return { li: h('li', { class: 'msj-lista-item' }, boton), boton, nombre, hora, resumen, nuevo };
}
const ponerTexto = (el, t) => { if (el.textContent !== t) el.textContent = t; };

/**
 * Pinta (o pone al día) la lista. Los botones que ya existen se ACTUALIZAN por convId (no se rehacen):
 * quien usa teclado no pierde el foco cuando cambia otra conversación.
 * @param {HTMLElement} caja
 * @param {{lista:Array|null, desdeCache:boolean, error:Error|null, uid:string, activa:string|null,
 *   alAbrir:(convId:string)=>void}} p  lista null = todavía no llega la primera foto
 */
export function pintarLista(caja, { lista, desdeCache, error, uid, activa, alAbrir }) {
  let e = pintadas.get(caja);
  if (!e || e.ul.parentNode !== caja) {
    vaciar(caja);
    e = { avisos: h('div', { class: 'msj-lista-avisos' }), ul: h('ul', { class: 'msj-lista' }), items: new Map(), alAbrir: null };
    caja.append(e.avisos, e.ul);
    pintadas.set(caja, e);
  }
  e.alAbrir = typeof alAbrir === 'function' ? alAbrir : () => {};
  const enfocado = activoAhora();
  const mostrar = Array.isArray(lista) ? lista : [];
  // Avisos de arriba (error, cargando, vacía, sin conexión): se rehacen solo si cambiaron.
  const avisos = [];
  if (error) avisos.push(['aviso', 'error', mensajeDe(error)]);
  if (lista == null) { if (!error) avisos.push(['cargando', '', TEXTOS_CHAT.cargando]); }
  else if (!mostrar.length) avisos.push(['vacio', '', desdeCache ? TEXTOS_CHAT.sinConexion : TEXTOS_CHAT.listaVacia]);
  else if (desdeCache) avisos.push(['aviso', 'aviso', TEXTOS_LISTA.desactualizada]);
  const clave = JSON.stringify(avisos);
  if (clave !== e.claveAvisos) {
    e.claveAvisos = clave;
    vaciar(e.avisos);
    for (const [clase, tipo, texto] of avisos) {
      if (clase === 'aviso') e.avisos.appendChild(aviso(texto, tipo));
      else if (clase === 'cargando') e.avisos.appendChild(h('p', { class: 'msj-cargando', text: texto }));
      else e.avisos.appendChild(h('p', { class: 'msj-vacio', text: texto }));
    }
  }
  // Las conversaciones que ya no vienen, fuera.
  const ids = new Set(mostrar.map((c) => c.id));
  for (const [id, it] of e.items) if (!ids.has(id)) { it.li.remove(); e.items.delete(id); }
  // Cada una: se actualiza la suya y solo se mueve si no está en su lugar.
  let ref = e.ul.firstChild;
  for (const c of mostrar) {
    let it = e.items.get(c.id);
    if (!it) { it = crearItem(e, c.id); e.items.set(c.id, it); }
    const es = c.id === activa;
    const clase = 'msj-conv-btn' + (es ? ' msj-conv-btn--activa' : '') + (c.novedad ? ' msj-conv-btn--nuevo' : '');
    if (it.boton.className !== clase) it.boton.className = clase;
    if (es) it.boton.setAttribute('aria-current', 'true'); else it.boton.removeAttribute('aria-current');
    ponerTexto(it.nombre, (c.otro && c.otro.nombre) || TEXTOS_LISTA.sinNombre);
    const hora = fechaHoraCorta(c.ultimo && c.ultimo.enMs != null ? c.ultimo.enMs : c.actualizadoEnMs);
    ponerTexto(it.hora, hora);
    it.hora.hidden = !hora;
    ponerTexto(it.resumen, resumenLista(c, uid));
    it.nuevo.hidden = !c.novedad;
    if (it.li === ref) { ref = ref.nextSibling; continue; }
    e.ul.insertBefore(it.li, ref);
  }
  // Mover un botón enfocado le quita el foco en el navegador: se le devuelve.
  if (enfocado && enfocado !== activoAhora() && typeof enfocado.focus === 'function' && enfocado.isConnected !== false) {
    try { enfocado.focus({ preventScroll: true }); } catch (_) { /* sin foco: nada */ }
  }
}
