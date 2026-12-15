// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Mensajes (chat directo de SGM, `99 §266`) · utilidades de PANTALLA
// ──────────────────────────────────────────────────────────────────────────────
// · h(): crea elementos. El texto va SIEMPRE con textContent o nodos de texto, nunca
//   como HTML: un nombre, un mensaje o el nombre de un archivo no se interpretan (L-91).
// · vaciar(), ponerClase(): sin classList (la vista cambia con una clase en el
//   contenedor .msj-, nunca en <body>).
// · aviso(): una línea de estado con su tipo (info | ok | aviso | error).
// No importa la pantalla de Firma de ODT (comun.js de odt-afinia carga pdf-lib).
// Archivo NUEVO a propósito (L-102).
// ══════════════════════════════════════════════════════════════════════════════

import { MENSAJES_ERROR_CHAT } from '../../domain/mensajes_textos.js';

// Lo que se pone como PROPIEDAD del elemento (no como atributo).
const PROPIEDADES = new Set([
  'checked', 'disabled', 'value', 'hidden', 'type', 'id', 'accept', 'multiple', 'max', 'htmlFor', 'name',
  'placeholder', 'rows', 'autocomplete', 'title'
]);

/**
 * Crea un elemento. `attrs`: class, text (→ textContent), on{Evento} (función), dataset, las
 * PROPIEDADES de arriba y el resto como atributo. Un valor null, undefined o false no se pone.
 * Los hijos null/false se saltan (nunca se pinta «null»); un texto o número va como nodo de texto.
 */
export function h(tag, attrs = {}, ...hijos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = String(v);
    else if (k === 'text') el.textContent = String(v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (PROPIEDADES.has(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of hijos.flat()) {
    if (c == null || c === false) continue;
    el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
  return el;
}

/** Vacía un contenedor. */
export function vaciar(el) { while (el && el.firstChild) el.removeChild(el.firstChild); }

/** ¿El elemento tiene la clase? (por el texto de className) */
export function tieneClase(el, clase) {
  return !!el && String(el.className || '').split(/\s+/).includes(clase);
}

/** Pone (si=true) o quita (si=false) una clase, sin tocar las demás. */
export function ponerClase(el, clase, si) {
  if (!el) return;
  const otras = String(el.className || '').split(/\s+/).filter((c) => c && c !== clase);
  if (si) otras.push(clase);
  el.className = otras.join(' ');
}

/** Aviso dentro de un contenedor: <p role=status|alert> con tipo info | ok | aviso | error. */
export function aviso(texto, tipo = 'info') {
  return h('p', { class: 'msj-aviso msj-aviso--' + tipo, role: tipo === 'error' ? 'alert' : 'status', text: texto });
}

/** El mensaje de un error para la persona (ErrorChat ya trae el suyo, en llano). */
export function mensajeDe(e) {
  return e && e.message ? String(e.message) : MENSAJES_ERROR_CHAT.desconocido;
}

/** Llama a una función de la página sin que su fallo tumbe la pantalla. */
export function sinFallar(fn, ...args) {
  try { return typeof fn === 'function' ? fn(...args) : undefined; } catch (_) { return undefined; }
}
