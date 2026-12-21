// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Informe de Mantenimiento Brigada · PINTOR del PDF (dominio PURO, 99 §272)
// ──────────────────────────────────────────────────────────────────────────────
// Recibe la «Lámina» (lo que `ui/informe-brigada/lamina.js` leyó de las hojas que
// dibuja `papel.js`: palabras, rectángulos, imágenes por ref, fotos con su
// difuminado y sus óvalos, marca de agua) y los BYTES de las imágenes, y arma el
// PDF con pdf-lib 1.17.1 INYECTADO (`{ PDFLib }`: el vendorizado y verificado en
// el navegador, el de node_modules en las pruebas). Sin DOM ni red.
//
//  · Letra: Helvetica estándar con compresión horizontal (Tz) para que cada
//    palabra ocupe EXACTAMENTE el ancho medido en pantalla (Arial Narrow ≈
//    Arial × 0,822 ≈ Helvetica × 0,822). El ancho de Helvetica se suma carácter
//    por carácter, SIN kerning: el navegador mide sin él (font-kerning: none) y
//    el operador Tj tampoco lo aplica.
//  · Cada palabra va en su propio «q … BT … ET … Q»: ningún Tz ni Tc pasa a lo
//    que sigue (ni a la marca de agua ni a la hoja siguiente).
//  · Fuentes y estados gráficos en caché POR HOJA (una clave por fuente y una
//    por opacidad): pdf-lib crea una entrada nueva en cada llamada si no.
//  · Guarda de fuente: si las palabras en Arial Narrow no miden ≈ 0,822 de
//    Helvetica, el computador no tiene la letra del formato y el PDF NO se arma.
//  · Determinista: misma Lámina + mismos bytes + pdf-lib 1.17.1 → mismos bytes
//    (`updateMetadata: false`, sin fechas ni «Producer»; pdf-lib nombra los
//    recursos con un generador de semilla fija por documento).
// Si cambia cómo se pinta, cambia COMPOSITOR_PDF y la huella de oro de la prueba.
// Archivo NUEVO a propósito (L-102).
// ══════════════════════════════════════════════════════════════════════════════

import { huellaHex } from './fichas_adjunto.js';

export const ESQUEMA_LAMINA = 'lamina@1';
/**
 * Si cambia cómo se pinta, cambia esta cadena y la huella de oro (tests/informe_brigada_pdf.test.js).
 * @2 (2026-12-19): se quitan los invisibles de formato (PDF-1) y la tabla suma símbolos de ingeniería (PDF-2).
 */
export const COMPOSITOR_PDF = 'ibr-pdf@3';
export const PAGINA = Object.freeze({ ancho: 612, alto: 792 });
/** Primera familia de `font-family` (CSS del papel) → clave de la Lámina. */
export const FAMILIAS = Object.freeze({ 'Arial Narrow': 'an', 'Arial': 'ar', 'Tahoma': 'ta' });
/** = informe-brigada-papel.css:106-109 (pt desde el borde → opacidad del blanco). */
export const DIFUMINADO = Object.freeze({ ancho: 15.8, franjas: 32, paradas: Object.freeze([
  [0, 1], [1.1, 0.99], [2.3, 0.97], [3.4, 0.93], [4.5, 0.87], [5.6, 0.77], [6.8, 0.63], [7.9, 0.48],
  [9, 0.34], [10.1, 0.21], [11.3, 0.13], [12.4, 0.06], [13.5, 0.03], [14.6, 0.01], [15.8, 0]].map((p) => Object.freeze(p))) });
/** = informe-brigada-papel.css:110 */
export const OVALO = Object.freeze({ grosor: 1.5, color: '#EE0000' });
/** = informe-brigada-papel.css:57-60 */
export const AGUA = Object.freeze({ tam: 54, angulo: -52, color: '#C80000', opacidad: 0.14, espaciado: 2 });
/** = informe-brigada-papel.css:63-67 (el relleno es el promedio de las rayas #fff / #fdf1f0). */
export const PENDIENTE = Object.freeze({ relleno: '#FEF8F7', borde: 0.75, color: '#C0392B', guion: Object.freeze([2.25, 1.5]) });
export const TZ = Object.freeze({ min: 25, max: 200 });
export const GUARDA_FUENTE = Object.freeze({ min: 0.800, max: 0.845, minPalabras: 20, minLetras: 4 });
/** Puntos de WinAnsi fuera de Latin-1 (0x80–0x9F de la tabla). */
export const WINANSI_EXTRA = Object.freeze([0x20AC, 0x201A, 0x0192, 0x201E, 0x2026, 0x2020, 0x2021, 0x02C6, 0x2030,
  0x0160, 0x2039, 0x0152, 0x017D, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2013, 0x2014, 0x02DC, 0x2122, 0x0161,
  0x203A, 0x0153, 0x017E, 0x0178]);
/**
 * Lo que la letra estándar (WinAnsi) no puede escribir → lo más parecido que sí puede. '' = se quita (invisible).
 * Cualquier otro punto que no sea WinAnsi sale como '?'.
 */
export const SUSTITUCIONES = Object.freeze({
  '\u2265': '>=', '\u2264': '<=', '\u2248': '~', '\u2260': '<>',                  // ≥ ≤ ≈ ≠
  '\u2212': '-', '\u2010': '-', '\u2011': '-', '\u2012': '-', '\u2015': '\u2014', // − ‐ ‑ ‒ → -   ― → —
  '\u2044': '/', '\u2215': '/',                                                 // ⁄ ∕ → /
  '\u03A9': 'ohm', '\u2126': 'ohm', '\u03BC': '\u00B5',                         // Ω Ω → ohm   μ → µ
  '\u0394': 'Delta', '\u03B4': 'delta', '\u03C6': 'phi', '\u03A6': 'Phi', '\u03C0': 'pi', '\u03B8': 'theta',
  '\u03B1': 'alfa', '\u03B2': 'beta', '\u03BB': 'lambda', '\u03C3': 'sigma', '\u03A3': 'Sigma',
  '\u221A': 'raiz ', '\u221E': 'inf',                                           // √ ∞
  '\u2192': '->', '\u2190': '<-', '\u21D2': '=>', '\u2191': '^', '\u2193': 'v', // → ← ⇒ ↑ ↓
  '\u2713': 'v', '\u2714': 'v', '\u2717': 'x', '\u2718': 'x',                   // ✓ ✔ ✗ ✘
  '\u25AA': '\u2022', '\u25A0': '\u2022', '\u25E6': '\u2022',                   // ▪ ■ ◦ → •
  '\u25A1': '[ ]', '\u2610': '[ ]', '\u2611': '[v]', '\u2612': '[x]', '\u229E': '+', // □ ☐ ☑ ☒ ⊞
  '\u2032': "'", '\u2033': '"', '\u2103': '\u00B0C', '\u2109': '\u00B0F',       // ′ ″ ℃ ℉
  '\u2113': 'l', '\u2153': '1/3', '\u2154': '2/3', '\u215B': '1/8', '\uFB01': 'fi', '\uFB02': 'fl', // ℓ ⅓ ⅔ ⅛ ﬁ ﬂ
  // de ingeniería (PDF-2): ∆ (Opción+J en Mac, distinta de la Δ griega), ∑, subíndices (C₂H₂, SF₆; los superíndices van aparte, SUPER),
  // diámetro, punto de producto, congruente, tilde de operador, número y círculo lleno
  '\u2206': 'Delta', '\u2211': 'Sigma',
  '\u2080': '0', '\u2081': '1', '\u2082': '2', '\u2083': '3', '\u2084': '4',
  '\u2085': '5', '\u2086': '6', '\u2087': '7', '\u2088': '8', '\u2089': '9',
  '\u2300': '\u00D8', '\u2205': '\u00D8', '\u22C5': '\u00B7', '\u2219': '\u00B7',                    // ⌀ ∅ → Ø   ⋅ ∙ → ·
  '\u2245': '~=', '\u223C': '~', '\u2116': 'No.', '\u25CF': '\u2022',                                 // ≅ ∼ № ● → •
  // invisibles (guion suave, espacios de ancho cero, unión de palabras, marca de orden de bytes): se quitan
  '\u00AD': '', '\u200B': '', '\u200C': '', '\u200D': '', '\u2060': '', '\uFEFF': ''
});

/**
 * Superíndices. WinAnsi solo tiene ¹ ² ³. Un TRAMO de superíndices con alguno que no tiene (⁰ ⁴–⁹ ⁿ ⁱ ⁺ ⁻ ⁼ ⁽ ⁾) pasa
 * ENTERO a «^» + caracteres normales: «10⁶» → «10^6», «10¹⁶» → «10^16», «10⁻⁶» → «10^-6», «xⁿ» → «x^n». Pasarlos a
 * dígitos normales («106») daba un número creíble y equivocado. Un tramo solo de ¹ ² ³ («m²») queda igual.
 */
export const SUPER = Object.freeze({
  '\u2070': '0', '\u00B9': '1', '\u00B2': '2', '\u00B3': '3', '\u2074': '4', '\u2075': '5', '\u2076': '6',
  '\u2077': '7', '\u2078': '8', '\u2079': '9', '\u207F': 'n', '\u2071': 'i', '\u207A': '+', '\u207B': '-',
  '\u207C': '=', '\u207D': '(', '\u207E': ')'
});

/** Texto de la guarda de fuente (§4.4.3); la pantalla lo muestra tal cual. */
export const MENSAJE_FUENTE = 'Este computador no tiene la letra Arial Narrow del formato: el PDF saldría con otros cortes de renglón y no se guarda. Guárdelo desde un computador Mac, o Windows con Office instalado, en «Versiones» → «Guardar PDF en la plataforma».';

const MENSAJES = Object.freeze({
  lamina: 'Las hojas tienen algo que el PDF todavía no sabe copiar.',
  fuente: MENSAJE_FUENTE,
  imagenes: 'Falta una imagen de la versión o no es JPEG ni PNG: el PDF no se arma incompleto.',
  pintor: 'No se pudo dibujar el PDF.'
});

export class ErrorPdf extends Error {
  /**
   * @param {'lamina'|'fuente'|'imagenes'|'pintor'} codigo
   * @param {string} [mensaje]
   * @param {unknown} [detalle]
   */
  constructor(codigo, mensaje, detalle) {
    super(mensaje || MENSAJES[codigo] || MENSAJES.pintor);
    this.name = 'ErrorPdf';
    this.codigo = codigo;
    if (detalle !== undefined) this.detalle = detalle;
  }
}

/* ── números ──────────────────────────────────────────────────────────────── */
/** Redondeo a 3 decimales, sin «-0». */
const r3 = (v) => { const r = Math.round(v * 1000) / 1000; return r === 0 ? 0 : r; };
const finito = (v) => typeof v === 'number' && Number.isFinite(v);
const HEX = /^#[0-9A-Fa-f]{6}$/;

/* ── WinAnsi ──────────────────────────────────────────────────────────────── */
const EXTRA = new Set(WINANSI_EXTRA);
/**
 * Lo que no se ve en pantalla y en el PDF saldría como «?» visible (PDF-1): se QUITA. Los caracteres de formato
 * (\p{Cf}: marcas y aislamientos de dirección LRM/RLM, U+202A–202E, U+2066–2069, unión de palabras, guion suave…), los
 * selectores de variante U+FE00–FE0F (el «️» que el celular pega tras ✔ o ⚠), el «keycap» U+20E3 y los tonos de piel.
 */
const INVISIBLE = /^[\p{Cf}\u{FE00}-\u{FE0F}\u{20E3}\u{1F3FB}-\u{1F3FF}]$/u;
/** ¿La letra estándar de pdf-lib (WinAnsi) escribe este punto? (0xAD se quita aparte: es invisible). */
export function esWinAnsi(cp) {
  return (cp >= 0x20 && cp <= 0x7E) || (cp >= 0xA0 && cp <= 0xFF && cp !== 0xAD) || EXTRA.has(cp);
}

/**
 * Lleva el texto a WinAnsi. Primero NFC (una tilde pegada aparte, «e» + U+0301, queda «é»).
 * @returns {{ texto: string, cambios: [string, string][] }}
 */
export function sustituirWinAnsi(texto) {
  const fuente = String(texto == null ? '' : texto).normalize('NFC');
  let salida = '';
  const cambios = [];
  const chars = Array.from(fuente);
  const esSuper = (c) => c !== undefined && Object.prototype.hasOwnProperty.call(SUPER, c);
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (esSuper(ch)) {
      let j = i;
      while (esSuper(chars[j])) j++;
      const tramo = chars.slice(i, j);
      if (tramo.every((c) => esWinAnsi(c.codePointAt(0)))) {
        salida += tramo.join('');
      } else {
        const nuevo = '^' + tramo.map((c) => SUPER[c]).join('');
        salida += nuevo;
        cambios.push([tramo.join(''), nuevo]);
      }
      i = j - 1;
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(SUSTITUCIONES, ch)) {
      const nuevo = SUSTITUCIONES[ch];
      salida += nuevo;
      cambios.push([ch, nuevo]);
    } else if (INVISIBLE.test(ch)) {
      cambios.push([ch, '']);
    } else if (esWinAnsi(ch.codePointAt(0))) {
      salida += ch;
    } else {
      salida += '?';
      cambios.push([ch, '?']);
    }
  }
  return { texto: salida, cambios };
}

/* ── medidas ──────────────────────────────────────────────────────────────── */
const CACHE_ANCHOS = new WeakMap();
/**
 * Ancho en pt SIN kerning: suma de los anchos de avance carácter por carácter.
 * (`widthOfTextAtSize` de la palabra entera suma el kerning de pares y Tj no lo aplica.)
 */
export function anchoSinKerning(font, texto, tam) {
  let cache = CACHE_ANCHOS.get(font);
  if (!cache) { cache = new Map(); CACHE_ANCHOS.set(font, cache); }
  let s = 0;
  for (const ch of String(texto)) {
    const k = tam + '|' + ch;
    let w = cache.get(k);
    if (w === undefined) { w = font.widthOfTextAtSize(ch, tam); cache.set(k, w); }
    s += w;
  }
  return s;
}

const letras = (t) => (String(t).match(/\p{L}/gu) || []).length;

/* ── validación de la Lámina ──────────────────────────────────────────────── */
const FUENTES_LAMINA = new Set(Object.values(FAMILIAS));
/**
 * Revisa la forma de la Lámina antes de pintar.
 * @returns {string[]} errores (vacío = sirve)
 */
export function validarLamina(l) {
  const e = [];
  const tope = 30;
  const err = (m) => { if (e.length < tope) e.push(m); };
  if (!l || typeof l !== 'object') return ['La lámina no es un objeto.'];
  if (l.esquema !== ESQUEMA_LAMINA) err('Esquema de la lámina distinto de ' + ESQUEMA_LAMINA + '.');
  if (typeof l.titulo !== 'string') err('El título de la lámina no es texto.');
  if (!l.pagina || l.pagina.ancho !== PAGINA.ancho || l.pagina.alto !== PAGINA.alto) err('La página no es carta (612 × 792 pt).');
  if (!l.fuentes || typeof l.fuentes !== 'object') err('Faltan las fuentes disponibles.');
  if (!Array.isArray(l.avisos)) err('Faltan los avisos de la lámina.');
  if (!Array.isArray(l.hojas) || l.hojas.length < 1 || l.hojas.length > 200) {
    err('La lámina debe traer de 1 a 200 hojas.');
    return e;
  }
  const caja = (o, donde) => {
    if (!o || typeof o !== 'object') { err(donde + ': no es un objeto.'); return false; }
    for (const k of ['x', 'y', 'w', 'h']) if (!finito(o[k])) { err(donde + ': «' + k + '» no es un número.'); return false; }
    if (o.w < 0 || o.h < 0) { err(donde + ': ancho o alto negativo.'); return false; }
    return true;
  };
  const color = (c, donde) => { if (typeof c !== 'string' || !HEX.test(c)) err(donde + ': color «' + String(c).slice(0, 20) + '» no es #RRGGBB.'); };
  const opac = (o, donde) => { if (!finito(o) || o < 0 || o > 1) err(donde + ': opacidad fuera de 0..1.'); };
  const ref = (r, donde) => { if (typeof r !== 'string' || !r) err(donde + ': ref vacía.'); };
  l.hojas.forEach((h, i) => {
    const d = 'Hoja ' + (i + 1);
    if (!h || typeof h !== 'object') { err(d + ': no es un objeto.'); return; }
    for (const k of ['fondos', 'textos', 'trazos', 'imagenes', 'fotos', 'rejilla']) {
      if (!Array.isArray(h[k])) err(d + ': falta la lista «' + k + '».');
    }
    (Array.isArray(h.fondos) ? h.fondos : []).forEach((f, j) => {
      const dd = d + ', fondo ' + (j + 1);
      if (!caja(f, dd)) return;
      if (f.tipo === 'rect') {
        color(f.color, dd); opac(f.opacidad, dd);
        if (!finito(f.rx) || !finito(f.ry) || f.rx < 0 || f.ry < 0) err(dd + ': radio inválido.');
      } else if (f.tipo === 'pendiente') {
        color(f.relleno, dd);
        const b = f.borde;
        if (!b || !finito(b.grosor) || b.grosor < 0 || b.grosor > 10) err(dd + ': borde inválido.');
        else {
          color(b.color, dd);
          if (!Array.isArray(b.guion) || b.guion.length > 4 || !b.guion.every((g) => finito(g) && g >= 0)) err(dd + ': guion inválido.');
        }
      } else err(dd + ': tipo «' + String(f.tipo).slice(0, 20) + '» desconocido.');
    });
    (Array.isArray(h.textos) ? h.textos : []).forEach((t, j) => {
      const dd = d + ', palabra ' + (j + 1);
      if (!t || typeof t !== 'object') { err(dd + ': no es un objeto.'); return; }
      if (typeof t.t !== 'string' || !t.t) err(dd + ': texto vacío.');
      for (const k of ['x', 'base', 'ancho', 'tam', 'esc', 'espaciado', 'opacidad']) if (!finito(t[k])) { err(dd + ': «' + k + '» no es un número.'); return; }
      if (t.tam < 3 || t.tam > 80) err(dd + ': tamaño de letra fuera de 3..80 pt.');
      if (t.espaciado < 0 || t.espaciado > 10) err(dd + ': espaciado fuera de 0..10 pt.');
      if (!(t.ancho > 0) || t.ancho > 2 * PAGINA.ancho) err(dd + ': ancho fuera de rango.');
      if (!(t.esc > 0)) err(dd + ': escala inválida.');
      if (typeof t.negrita !== 'boolean' || typeof t.cursiva !== 'boolean') err(dd + ': negrita y cursiva deben ser sí/no.');
      if (!FUENTES_LAMINA.has(t.fuente)) err(dd + ': fuente «' + String(t.fuente).slice(0, 20) + '» desconocida.');
      color(t.color, dd); opac(t.opacidad, dd);
    });
    (Array.isArray(h.trazos) ? h.trazos : []).forEach((t, j) => { const dd = d + ', subrayado ' + (j + 1); if (caja(t, dd)) color(t.color, dd); });
    (Array.isArray(h.rejilla) ? h.rejilla : []).forEach((t, j) => { const dd = d + ', línea ' + (j + 1); if (caja(t, dd)) color(t.color, dd); });
    (Array.isArray(h.imagenes) ? h.imagenes : []).forEach((m, j) => {
      const dd = d + ', imagen ' + (j + 1);
      if (!caja(m, dd)) return;
      ref(m.ref, dd);
      if (m.ajuste !== 'fill' && m.ajuste !== 'contain') err(dd + ': ajuste «' + String(m.ajuste).slice(0, 20) + '» desconocido.');
    });
    (Array.isArray(h.fotos) ? h.fotos : []).forEach((f, j) => {
      const dd = d + ', foto ' + (j + 1);
      if (!caja(f, dd)) return;
      ref(f.ref, dd);
      if (f.difuminado !== 0 && f.difuminado !== DIFUMINADO.ancho) err(dd + ': difuminado distinto de 0 o ' + DIFUMINADO.ancho + '.');
      if (!Array.isArray(f.ovalos)) { err(dd + ': falta la lista de óvalos.'); return; }
      f.ovalos.forEach((o, k) => {
        const ddd = dd + ', óvalo ' + (k + 1);
        if (!caja(o, ddd)) return;
        if (!finito(o.grosor) || o.grosor <= 0 || o.grosor > 10) err(ddd + ': grosor inválido.');
        color(o.color, ddd);
      });
    });
    if (h.agua != null) {
      const a = h.agua;
      const dd = d + ', marca de agua';
      if (typeof a !== 'object' || typeof a.texto !== 'string' || !a.texto) err(dd + ': sin texto.');
      else {
        for (const k of ['tam', 'angulo', 'opacidad', 'espaciado', 'cx', 'cy']) if (!finito(a[k])) { err(dd + ': «' + k + '» no es un número.'); return; }
        if (a.tam < 3 || a.tam > 80) err(dd + ': tamaño fuera de 3..80 pt.');
        if (a.espaciado < 0 || a.espaciado > 10) err(dd + ': espaciado fuera de 0..10 pt.');
        color(a.color, dd); opac(a.opacidad, dd);
      }
    }
  });
  return e;
}

/* ── guarda de fuente ─────────────────────────────────────────────────────── */
/**
 * Razón ancho medido / ancho Helvetica (sin kerning) de las palabras en Arial Narrow sin escala ni espaciado,
 * de 4 letras o más y sin sustituciones. Con ≥ 20 palabras decide la mediana; con menos, `lamina.fuentes.arialNarrow`.
 * @param {object} lamina
 * @param {(t: string, tam: number, negrita: boolean, cursiva: boolean) => number} anchoDe
 * @returns {{ ok: boolean, mediana: number|null, n: number }}
 */
export function revisarFuente(lamina, anchoDe) {
  const razones = [];
  for (const h of (lamina && lamina.hojas) || []) {
    for (const w of h.textos || []) {
      if (w.fuente !== 'an' || !(Math.abs(w.esc - 1) < 0.001) || w.espaciado !== 0) continue;
      if (letras(w.t) < GUARDA_FUENTE.minLetras) continue;
      const s = sustituirWinAnsi(w.t);
      if (s.cambios.length) continue;
      const a = anchoDe(s.texto, w.tam, !!w.negrita, !!w.cursiva);
      if (!(a > 0)) continue;
      razones.push(w.ancho / a);
    }
  }
  razones.sort((a, b) => a - b);
  const n = razones.length;
  const m = n ? (n % 2 ? razones[(n - 1) / 2] : (razones[n / 2 - 1] + razones[n / 2]) / 2) : null;
  const ok = n >= GUARDA_FUENTE.minPalabras
    ? (m >= GUARDA_FUENTE.min && m <= GUARDA_FUENTE.max)
    : !!(lamina && lamina.fuentes && lamina.fuentes.arialNarrow === true);
  return { ok, mediana: m == null ? null : Math.round(m * 10000) / 10000, n };
}

const NOMBRES_FUENTE = Object.freeze(['Helvetica', 'HelveticaBold', 'HelveticaOblique', 'HelveticaBoldOblique']);
const varianteDe = (negrita, cursiva) => NOMBRES_FUENTE[(negrita ? 1 : 0) + (cursiva ? 2 : 0)];

function exigirPdfLib(dep) {
  const PDFLib = dep && dep.PDFLib;
  if (!PDFLib || !PDFLib.PDFDocument) throw new ErrorPdf('pintor', 'Falta el compositor de PDF (pdf-lib).');
  return PDFLib;
}
function exigirLamina(lamina) {
  const errores = validarLamina(lamina);
  if (errores.length) throw new ErrorPdf('lamina', 'La lámina no es válida: ' + errores.slice(0, 3).join(' '), errores);
}
const anchoDeCon = (fuentes) => (t, tam, negrita, cursiva) => anchoSinKerning(fuentes[varianteDe(negrita, cursiva)], t, tam);

/**
 * Guarda de fuente con las 4 Helvetica de pdf-lib (documento de usar y botar). Se llama ANTES de leer imágenes.
 * @returns {Promise<{ ok: boolean, mediana: number|null, n: number }>}
 */
export async function revisarFuenteConPdfLib(lamina, dep = {}) {
  const PDFLib = exigirPdfLib(dep);
  exigirLamina(lamina);
  try {
    const doc = await PDFLib.PDFDocument.create({ updateMetadata: false });
    const fuentes = {};
    for (const nombre of NOMBRES_FUENTE) fuentes[nombre] = await doc.embedFont(PDFLib.StandardFonts[nombre]);
    return revisarFuente(lamina, anchoDeCon(fuentes));
  } catch (err) {
    if (err instanceof ErrorPdf) throw err;
    throw new ErrorPdf('pintor', 'No se pudo medir la letra: ' + (err && err.message ? err.message : String(err)), err);
  }
}

/* ── difuminado, encaje, rectángulos y marca de agua (geometría pura) ─────── */
/** Opacidad del blanco a `d` pt del borde (lineal entre las paradas del CSS; 0 fuera de 0..15,8). */
export function interpolarDifuminado(d) {
  const P = DIFUMINADO.paradas;
  if (!finito(d) || d < 0 || d > DIFUMINADO.ancho) return 0;
  for (let i = 1; i < P.length; i++) {
    const [d0, o0] = P[i - 1];
    const [d1, o1] = P[i];
    if (d === d0) return o0;
    if (d === d1) return o1;
    if (d < d1) return o0 + (o1 - o0) * (d - d0) / (d1 - d0);
  }
  return 0;
}

/**
 * Franjas blancas de las 4 capas del difuminado (izquierda, derecha, arriba, abajo), en coordenadas de la Lámina.
 * 32 por lado de 15,8/32 pt; opacidad en el CENTRO de cada franja (3 decimales); se omiten las < 0,005.
 * @returns {{ x, y, w, h, opacidad }[]}
 */
export function franjasDifuminado(c) {
  const n = DIFUMINADO.franjas;
  const s = DIFUMINADO.ancho / n;
  const out = [];
  for (const lado of ['l', 'r', 't', 'b']) {
    for (let k = 0; k < n; k++) {
      const op = interpolarDifuminado((k + 0.5) * s);
      if (op < 0.005) continue;
      let x, y, w, h;
      if (lado === 'l') { x = r3(c.x + k * s); w = r3(r3(c.x + (k + 1) * s) - x); y = r3(c.y); h = r3(c.h); }
      else if (lado === 'r') { const fin = c.x + c.w; x = r3(fin - (k + 1) * s); w = r3(r3(fin - k * s) - x); y = r3(c.y); h = r3(c.h); }
      else if (lado === 't') { y = r3(c.y + k * s); h = r3(r3(c.y + (k + 1) * s) - y); x = r3(c.x); w = r3(c.w); }
      else { const fin = c.y + c.h; y = r3(fin - (k + 1) * s); h = r3(r3(fin - k * s) - y); x = r3(c.x); w = r3(c.w); }
      out.push({ x, y, w, h, opacidad: r3(op) });
    }
  }
  return out;
}

/** `fill` → la caja; `contain` → centrada y escalada sin deformar (object-fit del CSS). */
export function encajar(caja, anchoImg, altoImg, ajuste = 'fill') {
  const c = { x: caja.x, y: caja.y, w: caja.w, h: caja.h };
  if (ajuste !== 'contain' || !(anchoImg > 0 && altoImg > 0) || !(c.w > 0 && c.h > 0)) return c;
  const k = Math.min(c.w / anchoImg, c.h / altoImg);
  const w = anchoImg * k;
  const h = altoImg * k;
  return { x: r3(c.x + (c.w - w) / 2), y: r3(c.y + (c.h - h) / 2), w: r3(w), h: r3(h) };
}

/** Camino SVG (y hacia abajo) de un rectángulo de esquinas redondeadas, para `drawSvgPath`. */
export function rectRedondeado(w, h, rx, ry) {
  const W = Math.max(0, w);
  const H = Math.max(0, h);
  const a = Math.min(Math.max(0, rx || 0), W / 2);
  const b = Math.min(Math.max(0, ry || 0), H / 2);
  const f = (v) => String(r3(v));
  if (!(a > 0 && b > 0)) return `M0,0 H${f(W)} V${f(H)} H0 Z`;
  const arco = `A${f(a)},${f(b)} 0 0 1 `;
  return `M${f(a)},0 H${f(W - a)} ${arco}${f(W)},${f(b)} V${f(H - b)} ${arco}${f(W - a)},${f(H)} H${f(a)} `
    + `${arco}0,${f(H - b)} V${f(b)} ${arco}${f(a)},0 Z`;
}

/**
 * Punto de inicio de la marca de agua en coordenadas PDF. CSS rotate(−52deg) (y hacia abajo) = +52° en PDF;
 * la línea base queda 0,3465 × tam bajo el centro (caja de line-height:1 con ascenso 0,905 y descenso 0,212).
 * @param {{ tam, angulo, cx, cy }} agua
 * @param {number} anchoTexto  ancho total dibujado (letras + espaciado × n)
 * @returns {{ x: number, y: number, grados: number }}
 */
export function posicionAgua(agua, anchoTexto) {
  const grados = -agua.angulo;
  const rad = grados * Math.PI / 180;
  const u = [Math.cos(rad), Math.sin(rad)];
  const v = [-Math.sin(rad), Math.cos(rad)];
  const cx = agua.cx;
  const cy = PAGINA.alto - agua.cy;
  const d = 0.3465 * agua.tam;
  return { x: r3(cx - (anchoTexto / 2) * u[0] - d * v[0]), y: r3(cy - (anchoTexto / 2) * u[1] - d * v[1]), grados: r3(grados) };
}

/* ── pintor ───────────────────────────────────────────────────────────────── */
const esJpeg = (b) => b.length > 3 && b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF;
const esPng = (b) => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47;
function bytesDe(v) {
  if (!v) return null;
  const b = v.bytes;
  if (b instanceof Uint8Array) return b;
  if (b instanceof ArrayBuffer) return new Uint8Array(b);
  return null;
}
const obtenerDe = (imagenes, ref) => {
  if (!imagenes) return undefined;
  if (typeof imagenes.get === 'function') return imagenes.get(ref);
  return Object.prototype.hasOwnProperty.call(imagenes, ref) ? imagenes[ref] : undefined;
};

/**
 * Cómo se nombra un carácter en el aviso: él mismo si se ve; si no (una marca suelta, un espacio raro, uno de uso
 * privado), su código «U+0332»: pegarlo dejaría el aviso con un hueco y nadie sabría cuál se cambió (PDF-1).
 */
function nombreCaracter(ch) {
  if (/^[\p{L}\p{N}\p{P}\p{S}]$/u.test(ch)) return ch;
  return 'U+' + ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0');
}

function resumenSustituciones(cambios) {
  const visibles = cambios.filter(([, nuevo]) => nuevo !== '');
  if (!visibles.length) return null;
  const ejemplos = [];
  const vistos = new Set();
  for (const [o, n] of visibles) {
    const k = o + '\u0000' + n;
    if (vistos.has(k)) continue;
    vistos.add(k);
    if (ejemplos.length < 4) ejemplos.push(nombreCaracter(o) + ' → ' + n.trim());
  }
  const N = visibles.length;
  return N === 1
    ? 'En el PDF se cambió 1 carácter que su letra no puede escribir (' + ejemplos.join(', ') + '); el informe en SGM sigue igual.'
    : 'En el PDF se cambiaron ' + N + ' caracteres que su letra no puede escribir (' + ejemplos.join(', ') + '); el informe en SGM sigue igual.';
}

/**
 * Pinta la Lámina en un PDF carta (§4.4).
 * @param {object} lamina
 * @param {Map<string, { bytes: Uint8Array, mime?: string } | null>} imagenes
 * @param {{ PDFLib: object }} dep
 * @returns {Promise<{ bytes: Uint8Array, avisos: string[], paginas: number }>}
 */
export async function pintarLamina(lamina, imagenes, dep = {}) {
  const PDFLib = exigirPdfLib(dep);
  exigirLamina(lamina);
  try {
    return await pintar(PDFLib, lamina, imagenes);
  } catch (err) {
    if (err instanceof ErrorPdf) throw err;
    throw new ErrorPdf('pintor', 'No se pudo dibujar el PDF: ' + (err && err.message ? err.message : String(err)), err);
  }
}

async function pintar(PDFLib, lamina, imagenes) {
  const L = PDFLib;
  const ALTO = PAGINA.alto;
  // 1. Lo que se escribe de cada palabra (ya en WinAnsi) y las fuentes que hacen falta.
  const todosCambios = [];
  const usadas = new Set();
  const textosDe = lamina.hojas.map((h) => h.textos.map((w) => {
    const s = sustituirWinAnsi(w.t);
    todosCambios.push(...s.cambios);
    if (s.texto) usadas.add(varianteDe(w.negrita, w.cursiva));
    return s.texto;
  }));
  const aguaDe = lamina.hojas.map((h) => {
    if (!h.agua) return null;
    const s = sustituirWinAnsi(h.agua.texto);
    todosCambios.push(...s.cambios);
    if (s.texto) usadas.add('HelveticaBold');
    return s.texto || null;
  });

  // 2. Documento sin fechas ni «Producer».
  const doc = await L.PDFDocument.create({ updateMetadata: false });
  doc.setTitle(String(lamina.titulo || ''));
  doc.setCreator(COMPOSITOR_PDF);

  // 3. Solo las fuentes usadas, en orden FIJO.
  const fuentes = {};
  for (const nombre of NOMBRES_FUENTE) if (usadas.has(nombre)) fuentes[nombre] = await doc.embedFont(L.StandardFonts[nombre]);

  // 4. Guarda de fuente (segunda barrera; la primera corre antes de leer imágenes).
  // (las palabras que mide la guarda siempre usan una variante incrustada; el embebedor es solo respaldo)
  const medidorGuarda = {};
  for (const nombre of NOMBRES_FUENTE) {
    medidorGuarda[nombre] = fuentes[nombre] || (L.StandardFontEmbedder ? L.StandardFontEmbedder.for(L.StandardFonts[nombre]) : null);
  }
  const guarda = revisarFuente(lamina, (t, tam, negrita, cursiva) => {
    const f = medidorGuarda[varianteDe(negrita, cursiva)];
    return f ? anchoSinKerning(f, t, tam) : 0;
  });
  if (!guarda.ok) throw new ErrorPdf('fuente', MENSAJE_FUENTE, { mediana: guarda.mediana, n: guarda.n });

  // 5. Imágenes: UNA incrustación por ref, en orden de primera aparición.
  const orden = [];
  const vistas = new Set();
  for (const h of lamina.hojas) for (const m of [...h.imagenes, ...h.fotos]) if (!vistas.has(m.ref)) { vistas.add(m.ref); orden.push(m.ref); }
  const faltan = [];
  const malas = [];
  const bytesPorRef = new Map();
  for (const ref of orden) {
    const b = bytesDe(obtenerDe(imagenes, ref));
    if (!b || !b.length) faltan.push(ref);
    else if (!esJpeg(b) && !esPng(b)) malas.push(ref);
    else bytesPorRef.set(ref, b);
  }
  if (faltan.length || malas.length) {
    const partes = [];
    if (faltan.length) partes.push(faltan.length === 1 ? 'falta 1 imagen' : 'faltan ' + faltan.length + ' imágenes');
    if (malas.length) partes.push(malas.length === 1 ? '1 imagen no es JPEG ni PNG' : malas.length + ' imágenes no son JPEG ni PNG');
    throw new ErrorPdf('imagenes', 'En la versión ' + partes.join(' y ') + ': el PDF no se arma incompleto.', { faltan, malas });
  }
  const incrustadas = new Map();
  for (const ref of orden) {
    const b = bytesPorRef.get(ref);
    try {
      incrustadas.set(ref, esJpeg(b) ? await doc.embedJpg(b) : await doc.embedPng(b));
    } catch (err) {
      throw new ErrorPdf('imagenes', 'Una imagen de la versión no se pudo leer (está dañada): el PDF no se arma incompleto.', { malas: [ref], causa: err && err.message });
    }
  }

  // 6. Hojas.
  const colores = new Map();
  const colorDe = (hex) => {
    let c = colores.get(hex);
    if (!c) {
      const n = parseInt(hex.slice(1), 16);
      const k = (v) => Math.round(v / 255 * 10000) / 10000;
      c = L.rgb(k((n >> 16) & 0xFF), k((n >> 8) & 0xFF), k(n & 0xFF));
      colores.set(hex, c);
    }
    return c;
  };
  const avisos = [];
  let fueraDeAncho = 0;
  let primeraFuera = null;

  lamina.hojas.forEach((hoja, ih) => {
    const page = doc.addPage([PAGINA.ancho, PAGINA.alto]);
    const claves = new Map();
    const claveFuente = (font) => {
      let k = claves.get(font);
      if (!k) { k = page.node.newFontDictionary(font.name, font.ref); claves.set(font, k); }
      return k;
    };
    const estados = new Map();
    const estado = (op) => {
      const o = r3(op);
      let k = estados.get(o);
      if (!k) { k = page.node.newExtGState('GS', doc.context.obj({ Type: 'ExtGState', ca: o, CA: o })); estados.set(o, k); }
      return k;
    };
    const rellenar = (x, y, w, h, color, op) => {
      page.pushOperators(L.pushGraphicsState(), ...(op < 1 ? [L.setGraphicsState(estado(op))] : []),
        L.setFillingColor(color), L.rectangle(r3(x), r3(ALTO - (y + h)), r3(w), r3(h)), L.fill(), L.popGraphicsState());
    };

    // fondos (z0)
    for (const f of hoja.fondos) {
      if (f.tipo === 'pendiente') {
        const g = f.borde.grosor;
        page.drawRectangle({
          x: r3(f.x + g / 2), y: r3(ALTO - (f.y + f.h) + g / 2), width: r3(Math.max(0, f.w - g)), height: r3(Math.max(0, f.h - g)),
          color: colorDe(f.relleno), borderColor: colorDe(f.borde.color), borderWidth: g, borderDashArray: f.borde.guion.slice()
        });
        continue;
      }
      const op = r3(f.opacidad);
      if (op <= 0) continue;
      if (f.rx > 0 && f.ry > 0) {
        if (op < 1) page.pushOperators(L.pushGraphicsState(), L.setGraphicsState(estado(op)));
        page.drawSvgPath(rectRedondeado(f.w, f.h, f.rx, f.ry), { x: r3(f.x), y: r3(ALTO - f.y), color: colorDe(f.color) });
        if (op < 1) page.pushOperators(L.popGraphicsState());
      } else if (op >= 1) {
        page.drawRectangle({ x: r3(f.x), y: r3(ALTO - (f.y + f.h)), width: r3(f.w), height: r3(f.h), color: colorDe(f.color) });
      } else {
        rellenar(f.x, f.y, f.w, f.h, colorDe(f.color), op);
      }
    }

    // textos (z1): cada palabra en su propio q … Q
    hoja.textos.forEach((w, j) => {
      const texto = textosDe[ih][j];
      if (!texto) return;
      const op = r3(w.opacidad);
      if (op <= 0) return;
      const font = fuentes[varianteDe(w.negrita, w.cursiva)];
      const n = [...texto].length;
      const anchoHelv = anchoSinKerning(font, texto, w.tam);
      const anchoLetra = w.ancho - w.espaciado * n;
      const crudo = anchoHelv > 0 ? 100 * anchoLetra / anchoHelv : 100;
      const Tz = r3(Math.min(TZ.max, Math.max(TZ.min, crudo)));
      if (!(crudo >= TZ.min && crudo <= TZ.max)) {
        fueraDeAncho += 1;
        if (!primeraFuera) primeraFuera = { t: w.t, hoja: ih + 1 };
      }
      const Tc = w.espaciado ? r3(w.espaciado / (Tz / 100)) : 0;
      page.pushOperators(
        L.pushGraphicsState(), ...(op < 1 ? [L.setGraphicsState(estado(op))] : []),
        L.beginText(), L.setFillingColor(colorDe(w.color)), L.setFontAndSize(claveFuente(font), w.tam), L.setCharacterSqueeze(Tz),
        ...(Tc ? [L.setCharacterSpacing(Tc)] : []),
        L.rotateAndSkewTextRadiansAndTranslate(0, 0, 0, r3(w.x), r3(ALTO - w.base)),
        L.showText(font.encodeText(texto)), L.endText(), L.popGraphicsState());
    });

    // subrayados (z1, después del texto)
    for (const t of hoja.trazos) {
      page.drawRectangle({ x: r3(t.x), y: r3(ALTO - (t.y + t.h)), width: r3(t.w), height: r3(t.h), color: colorDe(t.color) });
    }

    // imágenes (z2): logos, firmas, anexos
    for (const m of hoja.imagenes) {
      const img = incrustadas.get(m.ref);
      const c = encajar(m, img.width, img.height, m.ajuste);
      page.drawImage(img, { x: r3(c.x), y: r3(ALTO - (c.y + c.h)), width: r3(c.w), height: r3(c.h) });
    }

    // fotos (z3): foto → difuminado → óvalos recortados a la caja
    const blanco = L.rgb(1, 1, 1);
    for (const f of hoja.fotos) {
      const img = incrustadas.get(f.ref);
      page.drawImage(img, { x: r3(f.x), y: r3(ALTO - (f.y + f.h)), width: r3(f.w), height: r3(f.h) });
      if (f.difuminado > 0) for (const s of franjasDifuminado(f)) rellenar(s.x, s.y, s.w, s.h, blanco, s.opacidad);
      for (const o of f.ovalos) {
        const g = o.grosor;
        page.pushOperators(L.pushGraphicsState(), L.rectangle(r3(f.x), r3(ALTO - (f.y + f.h)), r3(f.w), r3(f.h)), L.clip(), L.endPath());
        page.drawEllipse({
          x: r3(o.x + o.w / 2), y: r3(ALTO - (o.y + o.h / 2)),
          xScale: r3(Math.max(0, o.w / 2 - g / 2)), yScale: r3(Math.max(0, o.h / 2 - g / 2)),
          borderColor: colorDe(o.color), borderWidth: g
        });
        page.pushOperators(L.popGraphicsState());
      }
    }

    // rejilla (z5): líneas de las cuadrículas, ENCIMA de las fotos
    for (const t of hoja.rejilla) {
      page.drawRectangle({ x: r3(t.x), y: r3(ALTO - (t.y + t.h)), width: r3(t.w), height: r3(t.h), color: colorDe(t.color) });
    }

    // marca de agua (z20)
    const a = hoja.agua;
    const textoAgua = aguaDe[ih];
    if (a && textoAgua) {
      const font = fuentes.HelveticaBold;
      const n = [...textoAgua].length;
      const W = anchoSinKerning(font, textoAgua, a.tam) + a.espaciado * n;
      const p = posicionAgua(a, W);
      const op = r3(a.opacidad);
      if (op > 0) {
        page.pushOperators(
          L.pushGraphicsState(), ...(op < 1 ? [L.setGraphicsState(estado(op))] : []),
          L.beginText(), L.setFillingColor(colorDe(a.color)), L.setFontAndSize(claveFuente(font), a.tam),
          L.setCharacterSqueeze(100), L.setCharacterSpacing(r3(a.espaciado)),
          L.rotateAndSkewTextRadiansAndTranslate(p.grados * Math.PI / 180, 0, 0, p.x, p.y),
          L.showText(font.encodeText(textoAgua)), L.endText(), L.popGraphicsState());
      }
    }
  });

  // 7. Bytes.
  const bytes = await doc.save();

  // 8. Avisos.
  const sust = resumenSustituciones(todosCambios);
  if (sust) avisos.push(sust);
  if (fueraDeAncho) {
    const cual = '«' + String(primeraFuera.t).slice(0, 40) + '», hoja ' + primeraFuera.hoja;
    avisos.push(fueraDeAncho === 1
      ? 'Una palabra no cupo en su ancho (' + cual + '): en el PDF puede verse más ancha o más angosta que en pantalla.'
      : fueraDeAncho + ' palabras no cupieron en su ancho (la primera: ' + cual + '): en el PDF pueden verse más anchas o más angostas que en pantalla.');
  }
  return { bytes, avisos, paginas: doc.getPageCount() };
}

/**
 * `pintarLamina` + la huella SHA-256 de los bytes que se entregan (L-107).
 * @returns {Promise<{ bytes: Uint8Array, huella: string, avisos: string[], paginas: number }>}
 */
export async function pintarConHuella(lamina, imagenes, dep = {}) {
  const r = await pintarLamina(lamina, imagenes, dep);
  return { bytes: r.bytes, huella: await huellaHex(r.bytes), avisos: r.avisos, paginas: r.paginas };
}
