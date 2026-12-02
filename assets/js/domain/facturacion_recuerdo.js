// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — FACTURACIÓN · lo que un generador RECUERDA en el navegador (99 §240.10)
// ──────────────────────────────────────────────────────────────────────────────
// El programa de Aceite guarda en el localStorage, con su clave propia, los datos del contrato del paso 3 (todos, apenas
// se abre, los cambie o no) y los usa al arrancar. Antes SGM los borraba (99 §240.4); el Ingeniero decidió que los
// recuerde. Sin tocar el programa original (si cambiara, SGM avisaría que no es el del archivo cargado):
//   · `huellaDelRecuerdo`: de qué depende lo recordado. Los valores por defecto del contrato salen de las marcas del
//     programa (APP_DATA.__extra) y de su texto publicado; NO de las listas (transformadores, OT, catálogo, plantilla).
//     Por eso la huella es la de esas dos cosas: cargar un original que solo trae OT nuevas NO olvida; uno con otros
//     datos del contrato u otro texto fijo en CUALQUIER marca (o publicar otro programa) SÍ: olvida de más, nunca de
//     menos, y un dato viejo recordado nunca tapa uno corregido.
//   · `recordarPorDatos`: en la página del generador, ANTES de montarlo, desvía las lecturas y escrituras del programa
//     a la clave de esa huella (`<PREFIJO_RECUERDO><id>.<16 primeras cifras>.<clave del programa>`) y borra lo demás de
//     ese generador. Una pestaña que siga abierta con datos viejos escribe en la clave de SU huella y no tapa nada.
//   · `olvidarNoRecordados`: si algún generador deja de recordar (`recuerda: false`), borra todo lo suyo.
// Nada de esto depende de leer la lista de Firestore: sin conexión, la lista llega VACÍA sin error (2.ª revisión), y
// borrar según ella se llevaría lo recordado.
// Solo pide `gen.recuerda === true`: con un catálogo viejo en la caché del navegador (sin `recuerda`), no recuerda ni
// borra lo recordado, y nada se rompe. Archivo NUEVO a propósito (G-006 (3): una exportación nueva va en un archivo
// nuevo, así un import nombrado nunca choca con una versión vieja en caché). Archivo NUEVO (L-102).
// ══════════════════════════════════════════════════════════════════════════════

/** Prefijo de las claves de lo recordado: `<PREFIJO_RECUERDO><id>.<16 cifras de la huella>.<clave del programa>`. */
export const PREFIJO_RECUERDO = 'sgm.facturacion.recuerdo.';

/** Marca de las funciones desviadas: guarda la original (así, desviar dos veces no desvía sobre lo desviado). */
export const ORIGINAL = Symbol.for('sgm.facturacion.recuerdo.original');

const HUELLA = /^[0-9a-f]{64}$/;

/** Las claves de `almacen` que empiezan por `prefijo` (nunca lanza). */
export function clavesConPrefijo(almacen, prefijo) {
  const out = [];
  try {
    for (let i = 0; i < almacen.length; i++) {
      const k = almacen.key(i);
      if (typeof k === 'string' && k.startsWith(prefijo)) out.push(k);
    }
  } catch (_) { /* sin almacén: nada */ }
  return out;
}

/** Borra de `almacen` las claves de lo recordado del generador `id` que no estén en `quedan` (nunca lanza). */
function borrarDe(almacen, id, quedan = new Set()) {
  for (const k of clavesConPrefijo(almacen, `${PREFIJO_RECUERDO}${id}.`)) {
    if (quedan.has(k)) continue;
    try { almacen.removeItem(k); } catch (_) { /* se intenta con las demás */ }
  }
}

/**
 * La huella (SHA-256 en hex) de lo que decide los valores por defecto del contrato: los valores de las marcas
 * (`extra`, en orden de clave: el orden en que vienen no importa) y el texto del programa publicado.
 * @param {object|null} extra  APP_DATA.__extra (clave NN → texto)
 * @param {string} programa  el programa publicado (con sus marcas)
 */
export async function huellaDelRecuerdo(extra, programa) {
  const e = extra && typeof extra === 'object' ? extra : {};
  const texto = JSON.stringify([Object.keys(e).sort().map((k) => [k, String(e[k])]), String(programa)]);
  const d = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Si algún generador de `gens` NO recuerda (`recuerda === false`), borra todo lo que SGM le hubiera recordado (si un
 * día se decide que olvide, olvida todo). Si `recuerda` no es booleano (catálogo viejo en caché), no toca nada.
 * Nunca lanza.
 */
export function olvidarNoRecordados(almacen, gens) {
  if (!almacen || !Array.isArray(gens)) return;
  for (const gen of gens) {
    if (gen && typeof gen.id === 'string' && gen.recuerda === false) borrarDe(almacen, gen.id);
  }
}

/**
 * En la página de un generador, ANTES de montarlo. Si recuerda (`recuerda === true`): lo que su programa lee y escribe
 * con sus claves propias (`gen.almacenLocal`) va a la clave de `huella` (ver `huellaDelRecuerdo`), y todo lo demás que
 * SGM le recordaba (otras huellas, claves que el programa ya no usa) se borra. Si no recuerda (`recuerda === false`),
 * se borra todo lo suyo.
 * Solo se desvían getItem y setItem (lo único que usa el programa) y solo para `almacen` (el localStorage de esta
 * página; sessionStorage y las demás claves pasan igual). removeItem NO: así `borrarAlmacenLocal` sigue borrando solo
 * la clave propia del programa y nunca lo recordado.
 * Nunca lanza. Devuelve true si quedó desviado. Si no (no recuerda, catálogo viejo, sin almacén, huella ilegible, o el
 * navegador no deja cambiar `proto`), el programa usa su clave propia y SGM la borra al cerrar: olvida, como antes.
 * @param {{almacen: object|null, proto: object|null, gen: {id: string, recuerda?: boolean, almacenLocal?: string[]},
 *   huella: string}} o  `proto`: el prototipo de `almacen` (en la página, `window.Storage.prototype`).
 */
export function recordarPorDatos({ almacen, proto, gen, huella } = {}) {
  if (!gen || typeof gen.id !== 'string' || !almacen) return false;
  if (gen.recuerda === false) { olvidarNoRecordados(almacen, [gen]); return false; }
  if (gen.recuerda !== true || !Array.isArray(gen.almacenLocal) || !gen.almacenLocal.length || !proto) return false;
  if (!HUELLA.test(String(huella || ''))) return false;
  const propia = `${PREFIJO_RECUERDO}${gen.id}.${String(huella).slice(0, 16)}.`;
  const claves = new Set(gen.almacenLocal.map(String));
  let antes = null;
  let get = null;
  let set = null;
  try {
    antes = { getItem: proto.getItem, setItem: proto.setItem };
    const getItem = antes.getItem && (antes.getItem[ORIGINAL] || antes.getItem);
    const setItem = antes.setItem && (antes.setItem[ORIGINAL] || antes.setItem);
    if (typeof getItem !== 'function' || typeof setItem !== 'function') return false;
    borrarDe(almacen, gen.id, new Set([...claves].map((k) => propia + k)));
    const desviar = (self, k) => (self === almacen && claves.has(String(k)) ? propia + String(k) : k);
    get = function getItem_(k) { return getItem.call(this, desviar(this, k)); };
    set = function setItem_(k, v) { return setItem.call(this, desviar(this, k), v); };
    get[ORIGINAL] = getItem;
    set[ORIGINAL] = setItem;
    proto.getItem = get;
    proto.setItem = set;
    if (proto.getItem === get && proto.setItem === set) return true;
  } catch (_) { /* abajo: se deja como estaba */ }
  // A medias no: leer de una clave y escribir en otra sería peor que olvidar.
  if (antes) {
    try { if (get && proto.getItem === get) proto.getItem = antes.getItem; } catch (_) { /* nada más que hacer */ }
    try { if (set && proto.setItem === set) proto.setItem = antes.setItem; } catch (_) { /* nada más que hacer */ }
  }
  return false;
}
