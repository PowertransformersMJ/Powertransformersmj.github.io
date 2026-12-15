// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Mensajes (chat directo de SGM, `99 §266`) · AVISO EN LA CAMPANA (fase 2)
// ──────────────────────────────────────────────────────────────────────────────
// Lo que la campana del encabezado podrá mostrar: cuántas conversaciones tienen algo sin leer
// para esta persona. Es UNA consulta de conteo (getCountFromServer, 1 lectura), sin escucha
// abierta en todas las páginas (comité §266, opción B). La conversación lleva `pendientePara`
// (el uid de quien no ha leído), así que no hace falta leer nada más.
// En ESTA fase NO se cablea a aqua-shell.js: se deja lista y probada para cuando el Ingeniero
// lo pida (aqua-shell la cargará con import() y catch, L-102 y L-116).
// El SDK y la base se pueden inyectar (pruebas); por defecto, el MISMO CDN 10.14.1 que
// firebase-init.js y su getDbSafe().
// Archivo NUEVO a propósito (L-102).
// ══════════════════════════════════════════════════════════════════════════════

import { COL_CHAT, TOPES_CHAT, ErrorChat, errorChatDesde, esUid } from '../../domain/mensajes.js';

const CDN_FIRESTORE = 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

/**
 * Cuántas conversaciones tienen algo sin leer para la persona (0 a 50: la consulta lleva limit 50).
 * @param {{uid:string}|(() => {uid:string})} sesion
 * @param {{sdk?:object, db?:object}} [op]  SDK de firebase-firestore e instancia (inyectables)
 * @returns {Promise<number>}  lanza ErrorChat si la consulta falla (quien la use, con catch)
 */
export async function contarPendientes(sesion, { sdk, db } = {}) {
  const s = typeof sesion === 'function' ? sesion() : sesion;
  if (!s || !esUid(s.uid)) return 0;
  const F = sdk || (await import(CDN_FIRESTORE));
  let d = db;
  if (!d) { const fb = await import('../../firebase-init.js'); d = fb.getDbSafe(); }
  if (!d) throw new ErrorChat('red', 'La plataforma no está disponible en este momento (la base no inició).');
  const q = F.query(F.collection(d, COL_CHAT.conv),
    F.where('miembros', 'array-contains', s.uid),
    F.where('pendientePara', '==', s.uid),
    F.limit(TOPES_CHAT.listado));
  let r;
  try { r = await F.getCountFromServer(q); } catch (e) { throw errorChatDesde(e); }
  const n = Number(r && typeof r.data === 'function' ? r.data().count : NaN);
  return Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), TOPES_CHAT.listado) : 0;
}

/** El texto del contador: «3», o «50+» en el tope de la consulta. '' si no hay nada. */
export function textoCampana(n) {
  const k = Math.max(0, Math.floor(Number(n) || 0));
  if (!k) return '';
  return k >= TOPES_CHAT.listado ? TOPES_CHAT.listado + '+' : String(k);
}

/**
 * Pone (o quita) el contador en la campana del encabezado (`.tb-bell` de aqua-shell).
 * @param {number} n
 * @param {HTMLElement|null} [campana]  por defecto, la `.tb-bell` de la página
 * @returns {boolean} false si no hay campana
 */
export function pintarCampana(n, campana = (typeof document !== 'undefined' && typeof document.querySelector === 'function'
  ? document.querySelector('.tb-bell') : null)) {
  if (!campana) return false;
  for (const c of Array.from(campana.childNodes || [])) {
    if (c && String(c.className || '').split(/\s+/).includes('msj-campana-cuenta')) campana.removeChild(c);
  }
  const t = textoCampana(n);
  if (t) {
    const cuenta = document.createElement('span');
    cuenta.className = 'msj-campana-cuenta';
    cuenta.textContent = t;
    campana.appendChild(cuenta);
    campana.setAttribute('aria-label', 'Mensajes: ' + t + ' con algo sin leer');
  } else {
    campana.setAttribute('aria-label', 'Mensajes: nada sin leer');
  }
  return true;
}
