// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Firma de ODT Afinia · ACOMODAR una ODT bien hecha pero mal exportada (dominio PURO) · 99 §279
// ──────────────────────────────────────────────────────────────────────────────
// Pedido del Ingeniero (2026-12-23): «puedes adoptar el formato al que es exigido por afinia». Hay contratistas que
// exportan la MISMA orden de Afinia (IT.05800) en una hoja más grande que Carta, o en Carta con todo corrido unos
// milímetros. SGM las rechazaba porque la firma caería fuera de su casilla. Aquí:
//   · calcularAcomodo: con las CUATRO etiquetas de las casillas de la última página se busca UNA escala (la misma a lo
//     ancho y a lo alto) y UN corrimiento que las lleven a donde las pone el formato. Si alguna queda a más de
//     RESIDUO_MAX_PT, si falta una etiqueta o si algún texto quedaría fuera de la hoja, NO se acomoda: es otro formato;
//   · aplicarAcomodo: lleva las dos páginas a Carta con esa escala y ese corrimiento (pdf-lib INYECTADO). No se agrega,
//     quita ni cambia ningún texto, imagen ni firma: solo se mueve la hoja entera. La huella del archivo original queda
//     anotada en las palabras clave del PDF.
// Después de acomodar se corre la validación de SIEMPRE (validarOdt, tinta y estructura): nada se relaja.
// Sin red, sin DOM. Archivo NUEVO a propósito (L-102): a sus vecinos de antes solo les pide nombres que ya existían.
// ══════════════════════════════════════════════════════════════════════════════

import { ANCLAS_ESPERADAS, CLAVES_ZONA, ETIQUETAS, TOLERANCIA_PT, buscarEtiqueta } from './odt_afinia_zonas.js';
import { CARTA } from './odt_afinia_formato.js';

/** Lo más que una etiqueta puede quedar lejos de su sitio DESPUÉS de acomodar (pt, por eje). */
export const RESIDUO_MAX_PT = 1;
/** Escalas razonables: de una hoja casi al doble de Carta hasta una apenas menor. */
export const ESCALA_MIN = 0.5;
export const ESCALA_MAX = 1.1;

const esCarta = (p) => Math.abs(p.ancho - CARTA.ancho) <= CARTA.tolerancia && Math.abs(p.alto - CARTA.alto) <= CARTA.tolerancia;
const suma = (xs) => xs.reduce((a, b) => a + b, 0);

/** Escala y corrimiento por mínimos cuadrados (con `escala` fija, solo el corrimiento). pares: [{de:{x,y}, a:{x,y}}] */
function ajustar(pares, escala = null) {
  const n = pares.length;
  const m = (f) => suma(pares.map(f)) / n;
  const dx = m((p) => p.de.x); const dy = m((p) => p.de.y); const ax = m((p) => p.a.x); const ay = m((p) => p.a.y);
  let s = escala;
  if (s === null) {
    const num = suma(pares.map((p) => (p.de.x - dx) * (p.a.x - ax) + (p.de.y - dy) * (p.a.y - ay)));
    const den = suma(pares.map((p) => (p.de.x - dx) ** 2 + (p.de.y - dy) ** 2));
    s = den > 0 ? num / den : NaN;
  }
  return { escala: s, dx: ax - s * dx, dy: ay - s * dy };
}
const llevar = (t, p) => ({ x: t.escala * p.x + t.dx, y: t.escala * p.y + t.dy });
const lejos = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

/**
 * @param {Array<{ancho:number, alto:number, items:Array<{str:string,x:number,y:number,w?:number,h?:number}>}>} paginas
 * @returns {{necesario:false} | {necesario:true, ok:true, acomodo:{escala:number, dx:number, dy:number}, residuo:number}
 *           | {necesario:true, ok:false, motivo:string}}
 */
export function calcularAcomodo(paginas) {
  const no = (motivo) => ({ necesario: true, ok: false, motivo });
  const ult = paginas && paginas[paginas.length - 1];
  if (!ult) return no('El PDF no trae páginas.');
  const cands = {};
  for (const k of CLAVES_ZONA) {
    cands[k] = buscarEtiqueta(ult.items, ETIQUETAS[k]);
    if (!cands[k].length) return no('No aparece la etiqueta «' + ETIQUETAS[k] + '» en la última página.');
  }
  const carta = paginas.every(esCarta);
  const cerca = (k, t) => [...cands[k]].sort((a, b) => lejos(llevar(t, a), ANCLAS_ESPERADAS[k]) - lejos(llevar(t, b), ANCLAS_ESPERADAS[k]))[0];
  const igual = { escala: 1, dx: 0, dy: 0 };
  if (carta && CLAVES_ZONA.every((k) => lejos(cerca(k, igual), ANCLAS_ESPERADAS[k]) <= TOLERANCIA_PT)) return { necesario: false };
  // Se parte de las dos casillas de firma (cada pareja posible) y se afina con las cuatro etiquetas.
  let mejor = null;
  for (const a of cands.azt) {
    for (const r of cands.responsable) {
      if (Math.abs(a.y - r.y) > 2 || a.x <= r.x) continue;      // van en la misma línea, el Responsable a la izquierda
      const par = [{ de: a, a: ANCLAS_ESPERADAS.azt }, { de: r, a: ANCLAS_ESPERADAS.responsable }];
      const t0 = ajustar(par, carta ? 1 : null);
      if (!(t0.escala >= ESCALA_MIN && t0.escala <= ESCALA_MAX)) continue;
      const pares = [...par, ...['si', 'fecha'].map((k) => ({ de: cerca(k, t0), a: ANCLAS_ESPERADAS[k] }))];
      const t = ajustar(pares, carta ? 1 : null);
      const residuo = Math.max(...pares.map((p) => lejos(llevar(t, p.de), p.a)));
      if (!mejor || residuo < mejor.residuo) mejor = { acomodo: t, residuo };
    }
  }
  if (!mejor || mejor.residuo > RESIDUO_MAX_PT || !(mejor.acomodo.escala >= ESCALA_MIN && mejor.acomodo.escala <= ESCALA_MAX)) {
    return no('Las casillas de la última página no están en la misma disposición del formato de Afinia.');
  }
  const t = mejor.acomodo;
  for (const p of paginas) {
    for (const it of p.items || []) {
      if (!it || !String(it.str || '').trim()) continue;
      const q = llevar(t, it); const fin = q.x + t.escala * (Number(it.w) || 0); const alto = q.y + t.escala * (Number(it.h) || 0);
      if (q.x < 0 || q.y < 0 || fin > CARTA.ancho || alto > CARTA.alto) return no('Al acomodarla en Carta, parte del texto quedaría fuera de la hoja.');
    }
  }
  return { necesario: true, ok: true, acomodo: t, residuo: mejor.residuo };
}

/** «se redujo al 67,7 %» / «se corrió 3,7 mm»: qué se le hizo, en llano. */
export function textoAcomodo({ escala, dx, dy }) {
  if (Math.abs(escala - 1) > 0.001) return 'venía en una hoja de otro tamaño y se llevó a Carta (al ' + (Math.round(escala * 1000) / 10).toLocaleString('es-CO') + ' %)';
  return 'venía corrida y se movió ' + (Math.round(Math.hypot(dx, dy) * 25.4 / 72 * 10) / 10).toLocaleString('es-CO') + ' mm';
}

/**
 * La ODT acomodada (bytes NUEVOS; los de entrada no se tocan). Lanza si el PDF trae algo que no se movería con la hoja.
 * @param {Uint8Array} bytes
 * @param {{escala:number, dx:number, dy:number}} acomodo
 * @param {{PDFLib:object, huellaOriginal:string}} dep
 */
export async function aplicarAcomodo(bytes, { escala, dx, dy }, { PDFLib, huellaOriginal }) {
  const { PDFDocument, PDFName } = PDFLib;
  const doc = await PDFDocument.load(bytes.slice(), { updateMetadata: false });
  if (doc.catalog.get(PDFName.of('AcroForm'))) throw new Error('El PDF trae campos de formulario o firmas digitales: no se acomoda.');
  for (const p of doc.getPages()) {
    const caja = p.getMediaBox();
    if (Math.abs(caja.x) > 0.01 || Math.abs(caja.y) > 0.01 || p.getRotation().angle % 360 !== 0) throw new Error('El PDF trae una página rotada o con la caja desplazada: no se acomoda.');
    const anot = p.node.Annots();
    if (anot && anot.size() > 0) throw new Error('El PDF trae anotaciones, que no se moverían con la hoja: no se acomoda.');
    p.scaleContent(escala, escala);
    p.translateContent(dx, dy);
    p.setMediaBox(0, 0, CARTA.ancho, CARTA.alto);
    for (const c of ['CropBox', 'BleedBox', 'TrimBox', 'ArtBox']) p.node.delete(PDFName.of(c));
  }
  doc.setKeywords(['Acomodada en SGM al formato IT.05800', 'original sha256 ' + huellaOriginal]);
  return doc.save();
}
