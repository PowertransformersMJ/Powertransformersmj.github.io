// Informe Brigada · PDF · material SINTÉTICO para las pruebas del pintor (no es una prueba).
// Todo se arma EN MEMORIA y es inventado (repo público): refs con prefijo ib_, matrícula de mentira
// T9-Z/Z-PRU, palabras técnicas genéricas. Ningún .pdf ni imagen de verdad entra al repositorio.
//  · laminaEjemplo(): 2 hojas con TODO lo que el pintor sabe dibujar (rect, redondeado, translúcido,
//    «pendiente», 40 palabras en Arial Narrow con razón 0,822, Arial, Tahoma, escala 0,9, negrita
//    cursiva, espaciado, subrayado, logo repetido, firma «contain», foto JPEG con 2 óvalos y
//    difuminado, rejilla y «≥ 2 MΩ»); con { agua: true } lleva además la marca de agua.
//  · imagenesEjemplo(): los bytes de esas refs (PNG de domain/png_simple.js y un JPEG 1×1 válido).
//  · jpegRelleno(n): un JPEG válido de EXACTAMENTE n bytes (segmentos COM de relleno).
//  · laminaPesada() / laminaConFotos(): para las pruebas de peso.
import * as PDFLib from '../assets/vendor/pdf-lib-1.17.1.esm.min.js';
import { pngRGBA } from '../assets/js/domain/png_simple.js';

export { PDFLib };

const r3 = (v) => { const r = Math.round(v * 1000) / 1000; return r === 0 ? 0 : r; };
const EMB = {
  Helvetica: PDFLib.StandardFontEmbedder.for(PDFLib.StandardFonts.Helvetica),
  HelveticaBold: PDFLib.StandardFontEmbedder.for(PDFLib.StandardFonts.HelveticaBold),
  HelveticaOblique: PDFLib.StandardFontEmbedder.for(PDFLib.StandardFonts.HelveticaOblique),
  HelveticaBoldOblique: PDFLib.StandardFontEmbedder.for(PDFLib.StandardFonts.HelveticaBoldOblique)
};
/** Ancho Helvetica SIN kerning (suma por carácter), calculado aquí con el embebedor (no con el pintor). */
export function anchoHelvetica(texto, tam, negrita = false, cursiva = false) {
  const e = EMB[['Helvetica', 'HelveticaBold', 'HelveticaOblique', 'HelveticaBoldOblique'][(negrita ? 1 : 0) + (cursiva ? 2 : 0)]];
  let s = 0;
  for (const ch of texto) s += e.widthOfTextAtSize(ch, tam);
  return s;
}

/** Razón de Arial Narrow frente a Helvetica (mapa_3 M1–M2). */
export const RAZON_AN = 0.822;

/** JPEG 1×1 VÁLIDO (SOI, tablas, SOF0, SOS, EOI; generado con una biblioteca de imágenes; gris liso). */
export const JPEG_1x1_B64 = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAT/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAv/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/ALwDB//Z';
export const jpeg1x1 = () => new Uint8Array(Buffer.from(JPEG_1x1_B64, 'base64'));

/**
 * JPEG válido de EXACTAMENTE `n` bytes: el 1×1 con segmentos COM (FF FE) de relleno detrás del SOI.
 * `semilla` cambia el relleno (bytes distintos para refs distintas).
 */
export function jpegRelleno(n, semilla = 0) {
  const base = jpeg1x1();
  const extra = n - base.length;
  if (extra === 0) return base;
  if (extra < 4) throw new RangeError('jpegRelleno: hacen falta al menos 4 bytes de relleno.');
  const MAX = 65537; // 2 del marcador + 2 del largo + 65533 de datos
  const k = Math.ceil(extra / MAX);
  const s = Math.floor(extra / k);
  const sobra = extra - s * k;
  const out = new Uint8Array(n);
  out.set(base.subarray(0, 2), 0);
  let p = 2;
  const patron = 'ib_relleno_' + String.fromCharCode(97 + (semilla % 26));
  for (let i = 0; i < k; i++) {
    const tam = s + (i < sobra ? 1 : 0);
    const largo = tam - 2;
    out[p] = 0xFF; out[p + 1] = 0xFE; out[p + 2] = (largo >> 8) & 0xFF; out[p + 3] = largo & 0xFF;
    for (let j = 4; j < tam; j++) out[p + j] = patron.charCodeAt((j + i) % patron.length);
    p += tam;
  }
  out.set(base.subarray(2), p);
  return out;
}

/** PNG RGBA sintético (franjas de color con bordes transparentes). */
function pngSintetico(ancho, alto, [r, g, b]) {
  const px = new Uint8Array(ancho * alto * 4);
  for (let y = 0; y < alto; y++) for (let x = 0; x < ancho; x++) {
    const i = (y * ancho + x) * 4;
    px[i] = r; px[i + 1] = (g + 40 * x) & 0xFF; px[i + 2] = b; px[i + 3] = (x === 0 || y === 0) ? 0 : 255;
  }
  return pngRGBA(ancho, alto, px);
}

const BASE_TXT = { negrita: false, cursiva: false, color: '#000000', opacidad: 1, fuente: 'an', esc: 1, espaciado: 0 };

/** Texto de la marca de agua de un borrador (documento.js). */
export const AGUA_TEXTO = 'BORRADOR ' + String.fromCodePoint(0xB7) + ' SIN EMITIR';

/** Una palabra con el ancho «medido» que daría la pantalla: Helvetica × razón × escala + espaciado × n (o `ancho` fijo). */
export function palabra(t, x, base, { tam = 11, razon = RAZON_AN, ancho: fijo, ...resto } = {}) {
  const w = { ...BASE_TXT, ...resto };
  const n = [...t].length;
  const ancho = fijo != null ? fijo : r3(anchoHelvetica(t, tam, w.negrita, w.cursiva) * razon * w.esc + w.espaciado * n);
  return { t, x: r3(x), base: r3(base), ancho, tam, ...w };
}

/** Coloca palabras en renglones de 85 → 526,9 pt (como el cuerpo del papel). */
function renglones(lista, { y0 = 140, lh = 12.455, tam = 11, opciones = () => ({}) } = {}) {
  const out = [];
  let x = 85; let base = y0;
  lista.forEach((t, i) => {
    const o = opciones(i, t);
    const w = palabra(t, x, base, { tam, ...o });
    if (x + w.ancho > 526.9) { x = 85; base = r3(base + lh); w.x = 85; w.base = base; }
    out.push(w);
    x = r3(x + w.ancho + 2.6);
  });
  return out;
}

/** 40 palabras técnicas genéricas (≥ 4 letras) para la guarda de fuente. Incluye «Tabla» y «Transformador» (pares con kerning). */
export const PALABRAS_AN = Object.freeze([
  'Tabla', 'Transformador', 'mantenimiento', 'potencia', 'ventiladores', 'refrigeración', 'actividades', 'realizadas',
  'correctivo', 'pruebas', 'consumo', 'corriente', 'tensión', 'conexión', 'subestación', 'equipo', 'informe', 'revisión',
  'limpieza', 'ajuste', 'operación', 'sistema', 'manual', 'continua', 'aceite', 'muestra', 'análisis', 'filtros',
  'estado', 'proceso', 'expansión', 'contracción', 'seguimiento', 'cargabilidad', 'perfil', 'demanda', 'asociada',
  'parámetros', 'operativos', 'Vista'
]);

/** Lámina de ejemplo con TODO (§4.5). Datos inventados. */
export function laminaEjemplo({ agua = false } = {}) {
  const t1 = renglones(PALABRAS_AN);
  const extra = [
    palabra('Dirección', 92.1, 52.1, { tam: 7, razon: 1, fuente: 'ar', color: '#333333' }),
    palabra('Applus', 130.5, 52.1, { tam: 7, razon: 1, fuente: 'ar', negrita: true, color: '#7F7F7F' }),
    palabra('www.ejemplo-ib.test', 92.1, 60.1, { tam: 7, razon: 1, fuente: 'ar', color: '#0000FF' }),
    palabra('1.1', 322.1, 270, { tam: 10, razon: 0.93, fuente: 'ta', esc: 0.77778 }),
    palabra('Comprimida', 85, 320, { esc: 0.9 }),
    palabra('Destacada', 160, 320, { negrita: true, cursiva: true }),
    palabra('MATRICULA', 120, 340, { negrita: true, esc: 0.76471, espaciado: r3(0.2 * 0.76471) }),
    palabra(String.fromCodePoint(0x2265), 85, 360, { ancho: 6.039 }),        // ≥
    palabra('2', 93.6, 360),
    palabra('M' + String.fromCodePoint(0x03A9), 101.5, 360, { ancho: 15.522 }), // MΩ
    palabra('Resaltado', 140, 360),
    palabra('Pendiente', 100, 30, { tam: 8, razon: 1, fuente: 'ar', color: '#A93226' }),
    palabra('1', 513.6, 735, { razon: 1, fuente: 'ar', color: '#FFFFFF' })
  ];
  const hoja1 = {
    n: 1,
    fondos: [
      { tipo: 'rect', x: 101.55, y: 120, w: 427.18, h: 12.5, color: '#D9D9D9', opacidad: 1, rx: 0, ry: 0 },
      { tipo: 'rect', x: 85, y: 301.1, w: 7.75, h: 8, color: '#F79646', opacidad: 1, rx: 1.744, ry: 1.714 },
      { tipo: 'rect', x: 139.5, y: 351.5, w: 48, h: 11.8, color: '#FFFF00', opacidad: 1, rx: 0, ry: 0 },
      { tipo: 'rect', x: 300, y: 300, w: 60, h: 20, color: '#336699', opacidad: 0.5, rx: 0, ry: 0 },
      { tipo: 'pendiente', x: 85.1, y: 4.7, w: 118.3, h: 49.5, relleno: '#FEF8F7', borde: { grosor: 0.75, color: '#C0392B', guion: [2.25, 1.5] } },
      { tipo: 'rect', x: 505, y: 720, w: 22.2, h: 24.2, color: '#ED7D31', opacidad: 1, rx: 0, ry: 0 },
      { tipo: 'rect', x: 0, y: 750.4, w: 612, h: 41.6, color: '#FB6600', opacidad: 1, rx: 0, ry: 0 }
    ],
    textos: [...t1, ...extra],
    trazos: [{ x: 92.1, y: 61.25, w: r3(anchoHelvetica('www.ejemplo-ib.test', 7)), h: 0.5, color: '#0000FF' }],
    imagenes: [
      { ref: 'ib_logo', x: 439.5, y: 43.9, w: 78, h: 41.3, ajuste: 'fill' },
      { ref: 'ib_firma', x: 211.8, y: 582.6, w: 60, h: 22, ajuste: 'contain' }
    ],
    fotos: [{
      ref: 'ib_foto_1', x: 90.3, y: 400, w: 215, h: 161, difuminado: 15.8,
      ovalos: [{ x: 144, y: 448, w: 107.5, h: 64.4, grosor: 1.5, color: '#EE0000' }, { x: 280, y: 520, w: 60, h: 50, grosor: 1.5, color: '#EE0000' }]
    }],
    rejilla: [
      { x: 85.1, y: 399.5, w: 225.9, h: 0.5, color: '#000000' },
      { x: 85.1, y: 399.5, w: 0.5, h: 162.5, color: '#000000' },
      { x: 310.5, y: 399.5, w: 0.5, h: 162.5, color: '#000000' },
      { x: 85.1, y: 561.5, w: 225.9, h: 0.5, color: '#000000' }
    ],
    agua: agua ? { texto: AGUA_TEXTO, tam: 54, angulo: -52, color: '#C80000', opacidad: 0.14, espaciado: 2, cx: 306, cy: 396 } : null
  };
  const hoja2 = {
    n: 2,
    fondos: [{ tipo: 'rect', x: 0, y: 750.4, w: 612, h: 41.6, color: '#FB6600', opacidad: 1, rx: 0, ry: 0 }],
    textos: [palabra('Conclusiones', 103.6, 128.9, { negrita: true }), palabra('2', 513.6, 735, { razon: 1, fuente: 'ar', color: '#FFFFFF' })],
    trazos: [],
    imagenes: [{ ref: 'ib_logo', x: 439.5, y: 43.9, w: 78, h: 41.3, ajuste: 'fill' }],
    fotos: [],
    rejilla: [{ x: 85, y: 200, w: 441.9, h: 0.5, color: '#000000' }],
    agua: agua ? { texto: AGUA_TEXTO, tam: 54, angulo: -52, color: '#C80000', opacidad: 0.14, espaciado: 2, cx: 306, cy: 396 } : null
  };
  return {
    esquema: 'lamina@1',
    titulo: 'INFORME T9-Z_Z-PRU',
    pagina: { ancho: 612, alto: 792 },
    fuentes: { arialNarrow: true, tahoma: true, arial: true },
    pendientes: 1,
    avisos: [],
    hojas: [hoja1, hoja2]
  };
}

/** Bytes de las refs de `laminaEjemplo()`. */
export function imagenesEjemplo() {
  return new Map([
    ['ib_logo', { bytes: pngSintetico(4, 2, [200, 30, 10]), mime: 'image/png' }],
    ['ib_firma', { bytes: pngSintetico(6, 2, [10, 20, 90]), mime: 'image/png' }],
    ['ib_foto_1', { bytes: jpeg1x1(), mime: 'image/jpeg' }]
  ]);
}

const VOCAB = Object.freeze(['mantenimiento', 'del', 'transformador', 'de', 'potencia', 'con', 'las', 'pruebas', 'giro', 'consumo',
  'ventiladores', 'según', 'alcance', 'contratado', 'actividad', 'revisión', 'aceite', 'filtros', 'equipo', 'estado']);

/** Lámina «pesada»: `hojas` × `palabras` (alternando normal y negrita) y `fotos` con difuminado en la primera hoja. */
export function laminaPesada({ hojas = 8, palabras = 600, fotos = [] } = {}) {
  const lista = [];
  for (let h = 0; h < hojas; h++) {
    const textos = [];
    let x = 85; let base = 100;
    for (let i = 0; i < palabras; i++) {
      const t = VOCAB[(i * 7 + h) % VOCAB.length];
      const w = palabra(t, x, base, { negrita: i % 2 === 1, tam: 10 });
      if (x + w.ancho > 526.9) { x = 85; base = r3(base + 11.3); w.x = 85; w.base = base; }
      textos.push(w);
      x = r3(x + w.ancho + 2.4);
    }
    const fts = h === 0 ? fotos.map((ref, k) => ({ ref, x: r3(90 + (k % 2) * 220), y: r3(420 + Math.floor(k / 2) * 170), w: 215, h: 161, difuminado: 15.8, ovalos: [] })) : [];
    lista.push({ n: h + 1, fondos: [{ tipo: 'rect', x: 0, y: 750.4, w: 612, h: 41.6, color: '#FB6600', opacidad: 1, rx: 0, ry: 0 }], textos, trazos: [], imagenes: [], fotos: fts, rejilla: [], agua: null });
  }
  return { esquema: 'lamina@1', titulo: 'INFORME T9-Z_Z-PRU', pagina: { ancho: 612, alto: 792 }, fuentes: { arialNarrow: true, tahoma: true, arial: true }, pendientes: 0, avisos: [], hojas: lista };
}

/** Lámina con `n` fotos (2 por hoja, con difuminado) y unas palabras por hoja: para el peso con fotos grandes. */
export function laminaConFotos(refs) {
  const hojas = [];
  for (let i = 0; i < refs.length; i += 2) {
    const fotos = refs.slice(i, i + 2).map((ref, k) => ({ ref, x: r3(90 + k * 220), y: 300, w: 215, h: 161, difuminado: 15.8, ovalos: [{ x: 150 + k * 220, y: 350, w: 60, h: 40, grosor: 1.5, color: '#EE0000' }] }));
    hojas.push({ n: hojas.length + 1, fondos: [], textos: renglones(PALABRAS_AN.slice(0, 20)), trazos: [], imagenes: [], fotos, rejilla: [], agua: null });
  }
  return { esquema: 'lamina@1', titulo: 'INFORME T9-Z_Z-PRU', pagina: { ancho: 612, alto: 792 }, fuentes: { arialNarrow: true, tahoma: true, arial: true }, pendientes: 0, avisos: [], hojas };
}
