// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — FACTURACIÓN · «Actas y pendientes · UT CIDET-CDM» · DESCARGAR EXCEL sin ODT (99 §244.10)
// ──────────────────────────────────────────────────────────────────────────────
// El botón «Descargar Excel» de 99 §244.8, coherente con 99 §244.10 («no mezcles el modulo de ODT con la facturacion»): la
// pestaña (ui/facturacion/actas_cidet.js) carga ESTE archivo con import() solo al pulsarlo. Las hojas las arma el dominio
// puro NUEVO (domain/facturacion_actas_excel_inventario.js: lo facturado = actas enviadas o aprobadas, lo preparado aparte
// y los pendientes por equipo del inventario); aquí solo se escriben con SheetJS y se entregan como
// Facturacion_UT_CIDET_CDM_<aaaa-mm-dd>.xlsx (fecha de Colombia).
//   · SheetJS 0.18.5 de cdnjs, la MISMA que cargan los generadores (CDN_GENERADOR) con su huella SRI (SRI_GENERADOR): el
//     navegador se niega a correrla si el archivo del CDN no es exactamente ese. Solo se pide al pulsar el botón, con un
//     tiempo máximo. Solo ESCRIBE (no lee archivos de nadie). El archivo lo entrega SheetJS (XLSX.writeFile).
// Por qué un archivo NUEVO (y no cambiar actas_excel.js): Pages guarda los .js 10 minutos en la caché del navegador. Si
// la pestaña nueva cargara un actas_excel.js viejo, armaría en silencio un libro con las hojas de las ODT y un cálculo que
// ya no es ese. Un archivo nuevo no tiene copia vieja; y si el cálculo no trae su marca, el dominio no arma nada.
// Y no IMPORTA nada de actas_excel.js (revisión de 99 §244.10): ese archivo importa el Excel de las ODT, y este el cálculo
// con ODT y el módulo de ODT; si uno de esos fallaba al cargar, el Excel de Facturación tampoco salía. La carga de
// SheetJS, armarLibro, entregarLibro y los textos del lector son una COPIA a propósito de los de actas_excel.js (que no
// se toca: nada se borra); tests/facturacion_actas_excel_inventario.test.js fija que hacen lo mismo.
// Librería y entrega se pueden INYECTAR (las pruebas usan la SheetJS de node_modules y capturan el libro).
// Sin innerHTML ni DOM propio: los mensajes los pinta la pestaña. Archivo NUEVO a propósito (L-102 / G-006).
// ══════════════════════════════════════════════════════════════════════════════

import { CDN_GENERADOR, SRI_GENERADOR } from '../../domain/facturacion_generadores.js';
import { armarHojasInventario, nombreArchivoActas } from '../../domain/facturacion_actas_excel_inventario.js';

/** SheetJS 0.18.5 de cdnjs (la de los generadores) y su huella SRI (la prueba la compara con la de node_modules). */
export const SHEETJS_URL = CDN_GENERADOR.find((u) => /\/xlsx\/0\.18\.5\/xlsx\.full\.min\.js$/.test(u));
export const SHEETJS_SRI = SRI_GENERADOR[SHEETJS_URL];

const plural = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios);
export const TEXTOS_EXCEL_INVENTARIO = Object.freeze({
  boton: 'Descargar Excel',
  // Los EQUIPOS son los de la pantalla (cada uno una vez), no las filas de las hojas (revisión de 99 §244.10).
  listo: (nombre, c) => `Listo: se descargó «${nombre}» con ${plural(c.actas, 'acta registrada', 'actas registradas')}`
    + ` (${plural(c.facturadas, 'facturada', 'facturadas')} · ${plural(c.sinEnviar, 'preparada sin enviar', 'preparadas sin enviar')}),`
    + ` ${plural(c.equiposFacturados, 'equipo facturado', 'equipos facturados')} (acta CIDET y acta CDM enviadas o aprobadas)`
    + ` y ${plural(c.equiposPendientes, 'equipo pendiente', 'equipos pendientes')} (a medias, en acta preparada o sin acta)`
    + (c.pendientes && c.pendientes.fuera ? `; además, ${plural(c.pendientes.fuera, 'equipo', 'equipos')} en actas, fuera del inventario de la UT.` : '.'),
  sinLector: 'No se pudo descargar el lector de Excel. Revise la conexión y vuelva a intentarlo.',
  error: (m) => 'No se pudo armar el Excel y no se descargó nada: ' + String(m || 'error desconocido').replace(/[.\s]+$/, '') + '. Vuelva a intentarlo.'
});
/** El mensaje de un error al descargar (el del lector ya dice qué hacer). */
export function mensajeDeError(e) {
  const m = String((e && e.message) || '');
  return m === TEXTOS_EXCEL_INVENTARIO.sinLector ? m : TEXTOS_EXCEL_INVENTARIO.error(m);
}

// ── SheetJS (solo al pulsar el botón) ──────────────────────────────────────────
let _sheetjs = null;
/** Tiempo máximo para que cargue SheetJS: con una red que no responde, el botón no se queda en «Preparando…» para siempre. */
const ESPERA_SHEETJS_MS = 30000;
/**
 * SheetJS 0.18.5 del CDN con su SRI (una sola vez por página). Si falla o no carga a tiempo, rechaza con el mensaje del
 * lector, quita el script y deja la promesa en null: el siguiente clic lo vuelve a intentar.
 * @param {number} [esperaMs]  el tiempo máximo (las pruebas lo acortan)
 */
export function cargarSheetJS(esperaMs = ESPERA_SHEETJS_MS) {
  if (typeof window !== 'undefined' && window.XLSX) return Promise.resolve(window.XLSX);
  if (_sheetjs) return _sheetjs;
  _sheetjs = new Promise((res, rej) => {
    const s = document.createElement('script');
    let reloj = null;
    const fallar = () => {
      clearTimeout(reloj);
      s.onload = null; s.onerror = null;
      s.remove();
      _sheetjs = null;
      rej(new Error(TEXTOS_EXCEL_INVENTARIO.sinLector));
    };
    s.src = SHEETJS_URL; s.integrity = SHEETJS_SRI; s.crossOrigin = 'anonymous'; s.async = true;
    s.onload = () => { clearTimeout(reloj); if (window.XLSX) res(window.XLSX); else fallar(); };
    s.onerror = fallar;
    reloj = setTimeout(fallar, esperaMs);
    document.head.appendChild(s);
  });
  return _sheetjs;
}

const esCeldaConFormato = (c) => c != null && typeof c === 'object' && 'v' in c;
/**
 * El libro de SheetJS de las hojas armadas por el dominio: encabezado en la fila 1, anchos de columna, el formato de cada
 * columna en sus celdas numéricas (pesos, fecha) y el de cada celda {v, z}; el filtro en todo el rango si la hoja lo pide.
 * @param {object} XLSX  la librería SheetJS
 * @param {Array<{nombre:string, columnas:Array<{titulo:string, ancho:number, formato?:string}>, filas:Array<Array>, filtro?:boolean}>} hojas
 */
export function armarLibro(XLSX, hojas) {
  const wb = XLSX.utils.book_new();
  for (const hoja of hojas) {
    const valores = hoja.filas.map((f) => f.map((c) => (esCeldaConFormato(c) ? c.v : c)));
    const ws = XLSX.utils.aoa_to_sheet(valores);
    const celda = (r, c) => ws[XLSX.utils.encode_cell({ r, c })];
    hoja.columnas.forEach((col, c) => {
      if (!col.formato) return;
      for (let r = 1; r < hoja.filas.length; r++) { const x = celda(r, c); if (x && x.t === 'n') x.z = col.formato; }
    });
    hoja.filas.forEach((f, r) => f.forEach((c, i) => { if (esCeldaConFormato(c) && c.z) { const x = celda(r, i); if (x && x.t === 'n') x.z = c.z; } }));
    const columnas = Math.max(hoja.columnas.length, ...hoja.filas.map((f) => f.length));
    ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(hoja.filas.length - 1, 0), c: columnas - 1 } });
    if (hoja.filtro) {
      ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(hoja.filas.length - 1, 0), c: hoja.columnas.length - 1 } }) };
    }
    ws['!cols'] = hoja.columnas.map((col) => ({ wch: col.ancho }));
    XLSX.utils.book_append_sheet(wb, ws, hoja.nombre);
  }
  return wb;
}

/** Entrega el libro como .xlsx (SheetJS arma el archivo y lo descarga en el navegador). */
export function entregarLibro(XLSX, wb, nombre) {
  XLSX.writeFile(wb, nombre, { bookType: 'xlsx', compression: true });
}

/**
 * Todo el camino del botón: hojas (con lo que muestra la pestaña) → SheetJS → libro → entrega.
 * @param {object} p  {actas, calculo, fuentes} de la pestaña; cargarXlsx, entregar y ahora se pueden inyectar
 * @returns {Promise<{nombre:string, mensaje:string, cifras:object}>}  lanza un Error con su mensaje si algo falla
 */
export async function descargarExcelInventario({ actas, calculo, fuentes, cargarXlsx = cargarSheetJS, entregar = entregarLibro, ahora = () => new Date() } = {}) {
  // La librería se pide desde ya; su error se atiende al usarla.
  const lector = Promise.resolve().then(() => cargarXlsx());
  lector.catch(() => {});
  const cuando = ahora();
  const { hojas, cifras } = armarHojasInventario({ actas, calculo, fuentes, ahoraMs: cuando.getTime() });
  let XLSX;
  try { XLSX = await lector; } catch (_) { throw new Error(TEXTOS_EXCEL_INVENTARIO.sinLector); }
  const nombre = nombreArchivoActas(cuando);
  await entregar(XLSX, armarLibro(XLSX, hojas), nombre);
  return { nombre, cifras, mensaje: TEXTOS_EXCEL_INVENTARIO.listo(nombre, cifras) };
}
