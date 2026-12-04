// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — FACTURACIÓN · zonas de la UT CIDET-CDM, etiquetas de lugar y catálogo del valor estimado (99 §244.10)
// ──────────────────────────────────────────────────────────────────────────────
// Pedido del Ingeniero (99 §244.10): «no mezcles el modulo de ODT con la facturacion». La pestaña «Actas y pendientes ·
// UT CIDET-CDM» tomaba las zonas, las etiquetas y el catálogo de domain/facturacion_pendientes.js; ese archivo importa
// el módulo de ODT para su propio cálculo (el de §244, que se conserva para la herramienta local de Claude), y por eso el
// navegador seguía descargando tres archivos de ODT al abrir Facturación: si uno fallaba, la pestaña no abría
// (revisión de 99 §244.10). Aquí está LO MISMO que la pestaña y su Excel necesitan de él, sin nada de ODT:
//   · ZONAS_UT y esZonaUt: la UT CIDET-CDM NO se factura en la segunda zona operativa del esquema de SGM
//     (domain/schema.js) y sí en todas las demás (decisión de 99 §244);
//   · etiquetaZona, etiquetaDepartamento y textoZonasUt: las etiquetas del esquema para la pantalla y el Excel; textoLugar:
//     «<Departamento> · Zona <Zona>», el MISMO orden en la pantalla y en el Excel;
//   · ITEMS_ESTIMADO, preciosDe y valorPorEquipo: el valor estimado con el catálogo del generador (por equipo, los ítems
//     1, 2 y 13 y dos veces el 9 y el 10; el 11, el transporte, aparte).
// Es una COPIA a propósito: domain/facturacion_pendientes.js no se toca (nada se borra; está publicado y lo usa la
// herramienta local). tests/facturacion_zonas_ut.test.js fija que las dos dan EXACTAMENTE lo mismo: si una cambia, falla.
// Los nombres de zonas y departamentos salen del esquema de SGM y no se escriben aquí (la revisión de literales del
// módulo los tomaría por lugares de un acta). Puro: sin DOM ni Firebase. Solo importa el esquema y las actas.
// Archivo NUEVO a propósito (L-102 / G-006): a sus vecinos ya publicados solo les pide nombres que ya exportaban.
// ══════════════════════════════════════════════════════════════════════════════

import { ZONAS, DEPARTAMENTOS } from './schema.js';
import { codigo } from './facturacion_actas.js';

const texto = (v) => (v == null ? '' : String(v).trim());

/** La zona operativa donde la UT NO factura: la segunda del esquema (la prueba fija cuál es). */
const ZONA_SIN_UT = ZONAS[1].value;
/** Las zonas donde la UT sí factura: {value, label, departamentos: [label]} en el orden del esquema. */
export const ZONAS_UT = Object.freeze(ZONAS.filter((z) => z.value !== ZONA_SIN_UT).map((z) => Object.freeze({
  value: z.value, label: z.label, departamentos: Object.freeze(DEPARTAMENTOS.filter((d) => d.zona === z.value).map((d) => d.label))
})));
/** ¿Es una zona de la UT? (por su valor, sin tildes, mayúsculas ni espacios). */
export const esZonaUt = (v) => ZONAS_UT.some((z) => codigo(z.value) === codigo(v));
/**
 * La etiqueta de un departamento para la pantalla (la del esquema de SGM: mayúscula inicial y tilde), venga como venga
 * escrito. Si no está en el esquema, tal cual. Solo presentación: lo guardado no cambia.
 */
export function etiquetaDepartamento(v) {
  const k = codigo(v);
  const d = k ? DEPARTAMENTOS.find((x) => codigo(x.label) === k || codigo(x.value) === k) : null;
  return d ? d.label : texto(v);
}
/** La etiqueta de una zona para la pantalla (la del esquema de SGM); si trae varias («A / B»), una por una. */
export function etiquetaZona(v) {
  return texto(v).split('/').map((z) => {
    const k = codigo(z);
    const x = k ? ZONAS.find((y) => codigo(y.value) === k || codigo(y.label) === k) : null;
    return x ? x.label : z.trim();
  }).filter(Boolean).join(' / ');
}
/** «la Zona X (A y B) y la Zona Y» (para la pantalla y el Excel). */
export const textoZonasUt = () => ZONAS_UT.map((z) => 'la Zona ' + z.label + (z.departamentos.length && !(z.departamentos.length === 1 && codigo(z.departamentos[0]) === codigo(z.label)) ? ' (' + z.departamentos.join(' y ') + ')' : '')).join(' y ');
/** «<Departamento> · Zona <Zona>» con las etiquetas del esquema: el mismo orden en la pantalla y en el Excel. */
export const textoLugar = (departamento, zona) => (etiquetaDepartamento(departamento) || 'Sin departamento') + (texto(zona) ? ' · Zona ' + etiquetaZona(zona) : ' · Sin zona');

/** Ítems del valor estimado (los del generador de Aceite): por equipo, por muestra (dos muestras) y el transporte. */
export const ITEMS_ESTIMADO = Object.freeze({ porEquipo: Object.freeze([1, 2, 13]), porMuestra: Object.freeze([9, 10]), muestras: 2, transporte: 11 });
/** {id → precio} del catálogo del generador. */
export function preciosDe(catalogo) {
  const m = new Map();
  for (const it of Array.isArray(catalogo) ? catalogo : []) {
    const id = Number(it && it.id); const p = Number(it && it.precio);
    if (Number.isInteger(id) && Number.isFinite(p) && p >= 0) m.set(id, p);
  }
  return m;
}
/** El valor estimado de un equipo sin el transporte (null si al catálogo le falta un ítem). */
export function valorPorEquipo(precios) {
  const ids = [...ITEMS_ESTIMADO.porEquipo, ...ITEMS_ESTIMADO.porMuestra];
  if (!ids.every((id) => precios.has(id))) return null;
  return ITEMS_ESTIMADO.porEquipo.reduce((s, id) => s + Math.round(precios.get(id)), 0)
    + ITEMS_ESTIMADO.porMuestra.reduce((s, id) => s + Math.round(precios.get(id) * ITEMS_ESTIMADO.muestras), 0);
}
