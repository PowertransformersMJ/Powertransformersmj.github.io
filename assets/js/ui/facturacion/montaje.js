// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — FACTURACIÓN · montar UN generador de actas en su página (99 §240)
// ──────────────────────────────────────────────────────────────────────────────
// Reproduce lo que hace el HTML original, en el mismo orden lógico: sus estilos, window.APP_DATA, las MISMAS
// librerías del original (cdnjs, mismas versiones, en el mismo orden; con su huella SRI: si el CDN sirviera otro
// archivo, el navegador no lo corre) y su programa en un <script type="text/babel"
// id="app-code"> que compila Babel standalone con SUS opciones por defecto (las mismas del original). El programa es,
// letra por letra, el del archivo original (las marcas ya vienen puestas de vuelta: domain/facturacion_generadores.js
// restaurarPrograma). Defensa adicional (99 §240): con ese mismo Babel, ANTES de compilar, el programa restaurado debe
// tener la MISMA secuencia de tipos de token que el publicado con las marcas (domain/facturacion_marcas.js
// mismaFormaJs): si un valor se hubiera salido de su cadena, comentario o texto, no se compila. Archivo NUEVO (L-102).
// ══════════════════════════════════════════════════════════════════════════════

import { CDN_GENERADOR, SRI_GENERADOR, ErrorPrograma } from '../../domain/facturacion_generadores.js';
import { mismaFormaJs, parsearConBabel } from '../../domain/facturacion_marcas.js';

export const MSG_FORMA_PROGRAMA = 'Los datos guardados cambian la forma del programa (un valor se sale de su lugar): no se abre el generador. Vuelva a cargar los datos en Facturación con el archivo original del generador.';

/** Espera a que el documento termine de leerse (Babel se carga DESPUÉS: así no se compila dos veces). */
export function documentoListo(doc = document) {
  if (doc.readyState !== 'loading') return Promise.resolve();
  return new Promise((res) => doc.addEventListener('DOMContentLoaded', () => res(), { once: true }));
}

/** Carga un script clásico y espera a que corra (con `integridad`, solo si el archivo es exactamente ese). */
export function cargarScript(src, doc = document, integridad = '') {
  return new Promise((res, rej) => {
    const s = doc.createElement('script');
    if (integridad) { s.integrity = integridad; s.crossOrigin = 'anonymous'; }
    s.src = src;
    s.async = false;
    s.onload = () => res();
    s.onerror = () => rej(new Error('No se pudo cargar una librería del generador (' + src.split('/').slice(-3).join('/') + '). Revise el internet y recargue.'));
    doc.head.appendChild(s);
  });
}

/**
 * Monta el generador.
 * @param {object} o
 * @param {object} o.appData   APP_DATA (sin __extra)
 * @param {string} o.programa  el programa ORIGINAL (ya restaurado)
 * @param {string} o.estilos   los estilos ORIGINALES (ya restaurados)
 * @param {string} o.publicado el programa PUBLICADO, con las marcas (para la defensa por tokens)
 * @param {Window} [o.win]
 */
export async function montarGenerador({ appData, programa, estilos, publicado, win = window }) {
  const doc = win.document;
  await documentoListo(doc);
  const st = doc.createElement('style');
  st.textContent = estilos;
  doc.head.appendChild(st);
  win.APP_DATA = appData;
  for (const src of CDN_GENERADOR) await cargarScript(src, doc, SRI_GENERADOR[src]);
  if (!win.Babel || typeof win.Babel.transformScriptTags !== 'function') throw new Error('No se pudo iniciar el compilador del generador (Babel).');
  if (typeof publicado !== 'string' || !mismaFormaJs(parsearConBabel(win.Babel), publicado, programa)) throw new ErrorPrograma(MSG_FORMA_PROGRAMA);
  const s = doc.createElement('script');
  s.type = 'text/babel';
  s.id = 'app-code';
  s.text = programa;
  doc.body.appendChild(s);
  // Sin argumentos, como al cargar el original: compila los <script type="text/babel"> de la página (solo este).
  win.Babel.transformScriptTags();
}
