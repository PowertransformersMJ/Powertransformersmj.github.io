// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Firma de ODT Afinia · POR SUBSANAR · CORREGIR LA REDACCIÓN de un punto (dominio PURO)
// ──────────────────────────────────────────────────────────────────────────────
// Decisión del Ingeniero (2026-12-14): poder corregir la redacción de un punto ya registrado (por ejemplo, anteponer
// el título de una persona que el texto nombra sin él). Hasta hoy el texto no cambiaba nunca.
//
//   Quién y cuándo: un administrador con perfil que NO es el AZT asignado de esa ODT (quien debe corregir no reescribe
//   lo que se le pide), con la ODT ABIERTA y el punto PENDIENTE. En SUBSANADO o VERIFICADO no: el AZT ya respondió a
//   esa redacción, y cambiarla después cambiaría lo que se le pidió.
//   Qué cambia: SOLO el texto (5-600, distinto del anterior) y el rastro. El estado y a quién le toca no cambian.
//   Rastro: la corrección AGREGA su entrada {de:'PENDIENTE', a:'PENDIENTE', nota (el motivo, 3-500), por, en, antes}
//   — `antes` es el texto anterior EXACTO: nada se borra. Se reconoce por esCorreccion() (UNA sola función para la
//   pantalla y el Excel).
//   Tope: hasta el cambio 48 del punto (TOPES_OBS.revMax − 2): después siempre caben un «subsanar» y un «verificar».
//
// Las reglas (odtObsRedaccion, bloque «Por subsanar · ODT Afinia» de firestore.rules) exigen lo mismo; esto da el «no»
// con un mensaje claro ANTES de que la base lo niegue.
// Sin Firebase, sin DOM. Archivo NUEVO a propósito (L-102): a sus vecinos de antes solo les pide nombres que ya
// existían (los de odt_afinia_obs.js publicados en la entrega anterior).
// ══════════════════════════════════════════════════════════════════════════════

import {
  ESTADOS_PUNTO, TOPES_OBS, esAztDe, estaAbierta, limpiarTexto, leerLinea, errorTextoPunto, rastroOrdenado, textoCambio
} from './odt_afinia_obs.js';

const PENDIENTE = ESTADOS_PUNTO.PENDIENTE;
const texto = (v) => (typeof v === 'string' ? v : '');

/** El último cambio en que todavía se puede corregir la redacción (48): después caben un subsanar (49) y un verificar (50). */
export const REV_MAX_CORRECCION = TOPES_OBS.revMax - 2;

/** Lo que dice la pantalla, en sus dos pasos. */
export const TEXTOS_CORRECCION = Object.freeze({
  boton: 'Corregir redacción',
  confirmar: 'Guardar corrección',
  etiquetaTexto: 'Texto corregido del punto (de ' + TOPES_OBS.textoMin + ' a ' + TOPES_OBS.textoMax + ' caracteres)',
  etiquetaNota: 'Motivo de la corrección (obligatorio, de ' + TOPES_OBS.notaMin + ' a ' + TOPES_OBS.notaMax + ' caracteres)',
  linea: 'Al guardar, el punto queda con el texto nuevo y sigue «Pendiente»; a quién le toca no cambia. El texto anterior y el motivo quedan en el rastro, a la vista del AZT.',
  hecho: (n) => 'Redacción del punto ' + n + ' corregida. El texto anterior quedó en el rastro.',
  // El mismo texto que ya usa la pestaña para una caché mezclada (una recarga normal no basta: L-102).
  recargar: 'La página tiene partes de una versión anterior (caché del navegador). Recargue con Cmd + Shift + R (o Ctrl + Shift + R) para corregir la redacción.',
  enRastro: 'Redacción corregida'
});

/** Un cambio que llegó tarde: el punto ya no es el que la persona vio en pantalla. */
export const MSG_PUNTO_CAMBIO = 'Este punto cambió desde que abrió la página (otra persona corrigió su redacción o lo marcó). Recargue para verlo antes de seguir.';

/** ¿La entrada del rastro es una corrección de redacción? (de y a «Pendiente», y trae el texto anterior) */
export const esCorreccion = (e) => !!e && e.de === PENDIENTE && e.a === PENDIENTE && typeof e.antes === 'string';

/** La última corrección del punto ({rev, de, a, nota, por, enMs, antes}), o null. */
export function ultimaCorreccion(punto) {
  const c = rastroOrdenado(punto).filter(esCorreccion);
  return c.length ? c[c.length - 1] : null;
}

/**
 * ¿Puede `sesion` corregir la redacción de `punto` en `obs`? null si sí; si no, el motivo en llano.
 * (La regla exige lo mismo.)
 */
export function motivoNoCorregir(obs, punto, sesion = {}) {
  if (!sesion || !sesion.esAdmin || sesion.legacy) return 'Solo un administrador con perfil corrige la redacción de un punto.';
  if (!estaAbierta(obs)) return 'La ODT ya se dio por resuelta: sus puntos no cambian.';
  if (esAztDe(obs, sesion.uid)) return 'Usted es el AZT asignado de esta ODT: la redacción la corrige otro administrador.';
  if (!punto || punto.estado !== PENDIENTE) return 'Solo se corrige la redacción de un punto «Pendiente».';
  if ((Number.isInteger(punto.rev) ? punto.rev : 0) + 1 > REV_MAX_CORRECCION) {
    return 'Este punto está cerca del máximo de ' + TOPES_OBS.revMax + ' cambios: avise al Ingeniero.';
  }
  return null;
}

/**
 * Error del texto nuevo o del motivo, o null. `actual` es el texto que tiene el punto (el que se vio).
 * El texto se guarda limpio (espacios seguidos como uno solo): si así queda igual al actual, no hay corrección.
 */
export function errorCorreccion(actual, nuevo, nota) {
  const t = limpiarTexto(nuevo);
  const errT = errorTextoPunto(t);
  if (errT) return errT;
  // «AZT:», «Contratista:» o «Responsable:» reasignan al AGREGAR un punto; aquí no (a quién le toca no cambia).
  const l = leerLinea(t);
  if (l && l.texto !== t) {
    const prefijo = t.slice(0, t.length - l.texto.length).trim();
    if (/:$/.test(prefijo)) return 'Aquí solo se corrige el texto: quite «' + prefijo + '» (a quién le toca no cambia).';
  }
  if (t === texto(actual) || t === limpiarTexto(actual)) return 'El texto quedó igual: corrija la redacción antes de guardar.';
  const n = limpiarTexto(nota);
  if (n.length < TOPES_OBS.notaMin) return 'Escriba el motivo de la corrección (al menos ' + TOPES_OBS.notaMin + ' caracteres).';
  if (n.length > TOPES_OBS.notaMax) return 'El motivo admite hasta ' + TOPES_OBS.notaMax + ' caracteres.';
  return null;
}

/** La entrada del rastro de una corrección, SIN `por` ni `en` (los pone la capa de datos: perfil y hora del servidor). */
export function entradaCorreccion(antes, nota) {
  return { de: PENDIENTE, a: PENDIENTE, nota: limpiarTexto(nota), antes: texto(antes) };
}

/**
 * Lo que dice una entrada del rastro después de la fecha y el nombre:
 *   corrección → «Redacción corregida · motivo: «…» · decía antes: «…»»;
 *   las demás  → «Pendiente → Subsanado · por verificar · «nota»» (como hasta ahora).
 */
export function textoRastro(e) {
  if (esCorreccion(e)) {
    return TEXTOS_CORRECCION.enRastro + (e.nota ? ' · motivo: «' + e.nota + '»' : '') + ' · decía antes: «' + e.antes + '»';
  }
  return textoCambio(e) + (e && e.nota ? ' · «' + e.nota + '»' : '');
}
