// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Informe de Mantenimiento Brigada · cargador VERIFICADO de pdf-lib (99 §271)
// ──────────────────────────────────────────────────────────────────────────────
// COPIA del cargador de la Firma de ODT Afinia (`ui/odt-afinia/comun.js`, cargarPdfLib),
// no importación: importar `comun.js` traería el dominio de la ODT a esta página y ataría
// su publicación a la de ese módulo. Mismo archivo vendorizado y misma huella (una
// prueba amarra PDF_LIB_IBR a PDF_LIB de `domain/odt_afinia_rutas.js` y al archivo).
//  · Antes del primer uso se baja pdf-lib 1.17.1 de assets/vendor y se comprueba su
//    SHA-256 (el import() dinámico no admite SRI). Si no coincide, NO se usa: otro
//    compositor daría otros bytes y otra huella.
//  · Se importan LOS MISMOS bytes comprobados, desde un Blob URL (sin un segundo pedido
//    que una caché o un despliegue a medias podría servir distinto). El vendorizado no
//    tiene importaciones relativas, así que funciona desde el Blob.
//  · Con piezas inyectadas (pruebas) no se usa la caché del módulo; un fallo no queda
//    pegado (el siguiente intento vuelve a bajarlo).
// Archivo NUEVO a propósito (L-102).
// ══════════════════════════════════════════════════════════════════════════════

import { huellaHex } from '../../domain/fichas_adjunto.js';

export const PDF_LIB_IBR = Object.freeze({
  version: '1.17.1',
  ruta: 'assets/vendor/pdf-lib-1.17.1.esm.min.js',
  sha256: '72c052d97b4d5d9fa6cdbdcb7ad709f03d4ddb1122390cb3afeba4d88651d969'
});

const URL_PDF_LIB = new URL('../../../vendor/pdf-lib-1.17.1.esm.min.js', import.meta.url).href;
let _pdfLib = null;
const importarModulo = (u) => import(u);

/** Error del cargador: la pantalla lo muestra como «compositor». */
function errorCompositor(mensaje) {
  const e = new Error(mensaje);
  e.codigo = 'compositor';
  return e;
}

/**
 * Carga pdf-lib 1.17.1 (assets/vendor) después de comprobar su SHA-256.
 * @param {{ fetchFn?: Function, importar?: Function, crearUrl?: Function, revocarUrl?: Function }} [inyectados]
 * @returns {Promise<object>} el módulo de pdf-lib (trae PDFDocument)
 */
export function cargarPdfLib({
  fetchFn = globalThis.fetch, importar = importarModulo,
  crearUrl = (b) => URL.createObjectURL(b), revocarUrl = (u) => URL.revokeObjectURL(u)
} = {}) {
  const inyectado = fetchFn !== globalThis.fetch || importar !== importarModulo;
  if (_pdfLib && !inyectado) return _pdfLib;
  const p = (async () => {
    const r = await fetchFn(URL_PDF_LIB, { cache: 'force-cache' });
    if (!r || !r.ok) throw errorCompositor('No se pudo descargar el compositor de PDF. Revise la conexión y vuelva a intentarlo.');
    const bytes = new Uint8Array(await r.arrayBuffer());
    const hx = await huellaHex(bytes);
    if (hx !== PDF_LIB_IBR.sha256) throw errorCompositor('El compositor de PDF no es el fijado (huella distinta); no se usa. Recargue con Cmd + Shift + R; si sigue, avise al administrador.');
    const urlVerificada = crearUrl(new Blob([bytes], { type: 'text/javascript' }));
    let mod;
    try { mod = await importar(urlVerificada); } finally { revocarUrl(urlVerificada); }
    if (!mod || !mod.PDFDocument) throw errorCompositor('El compositor de PDF no cargó.');
    return mod;
  })();
  if (!inyectado) {
    _pdfLib = p;
    _pdfLib.catch(() => { _pdfLib = null; });
  }
  return p;
}
