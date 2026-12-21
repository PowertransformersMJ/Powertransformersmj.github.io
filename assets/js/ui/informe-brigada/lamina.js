// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Informe de Mantenimiento Brigada · EXTRACTOR de la Lámina (99 §271)
// ──────────────────────────────────────────────────────────────────────────────
// Lee las hojas que dibuja `papel.js` (el MISMO dibujo de «Ver hojas» y de
// «Imprimir») y las pasa a una «Lámina»: un objeto en pt, con el origen arriba a la
// izquierda de la hoja carta, que el pintor del dominio
// (`domain/informe_brigada_pdf.js`) vuelve PDF con pdf-lib. Así el PDF guardado
// tiene los mismos cortes de renglón y la misma paginación que la pantalla.
//
//  · Las hojas se dibujan en un escenario propio fuera de pantalla con una imagen de
//    RELLENO (PNG 1×1) para cada ref del documento: la geometría no depende de la
//    imagen (todas tienen caja explícita) y aquí no se lee ningún byte de imagen.
//    Ninguna URL viaja en la Lámina: solo la ref.
//  · Texto por PALABRA (Range.getClientRects): la caja medida ya trae la
//    justificación, las escalas (scaleX) y el desfase vertical del CSS.
//  · Guarda de COBERTURA: si en la hoja aparece algo que el pintor no sabe copiar
//    (otra etiqueta, un SVG con otra forma, un borde, un fondo con imagen, una
//    transformación o una letra fuera de las del formato) se lanza ErrorPdf('lamina'):
//    mejor no guardar que guardar un PDF incompleto. Si cambian `papel.js` o su CSS,
//    hay que revisar este archivo (la prueba de amarre del CSS se pone roja).
//  · No rasteriza ni descarga nada: solo mide.
// `papel.js` solo se LEE (D12). Archivo NUEVO a propósito (L-102).
// ══════════════════════════════════════════════════════════════════════════════

import { renderizarPapel, fuentesDisponibles } from './papel.js';
import { ESQUEMA_LAMINA, PAGINA, DIFUMINADO, FAMILIAS, ErrorPdf } from '../../domain/informe_brigada_pdf.js';

/** PNG 1×1 de relleno (papel.js · urlSegura lo admite: data:image/png). */
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
/** = PENDIENTE.relleno y PENDIENTE.guion de domain/informe_brigada_pdf.js (una prueba los amarra). */
const RELLENO_PENDIENTE = '#FEF8F7';
const GUION_PENDIENTE = Object.freeze([2.25, 1.5]);
/** 792 pt de la hoja en px CSS. */
const PX_HOJA = 1056;
/** Las longitudes del estilo calculado (letter-spacing, bordes, subrayado) vienen en px CSS sin escalar. */
const PT_POR_PX = 0.75;
/** Descenso de respaldo (fracción del tamaño) si el lienzo no da fontBoundingBoxDescent. */
const DESCENSO = Object.freeze({ an: 0.2119, ar: 0.2119, ta: 0.2065 });
const ESTILO_ESCENARIO = 'position:absolute;left:-30000px;top:0;width:612pt;visibility:hidden;pointer-events:none';
const SVG_NS = 'http://www.w3.org/2000/svg';
/** Etiquetas que dibuja papel.js dentro de una hoja. Otra cualquiera = algo que el pintor no conoce. */
const ETIQUETAS_HTML = new Set(['SECTION', 'DIV', 'SPAN', 'B', 'I', 'MARK', 'BR', 'IMG']);
const ETIQUETAS_SVG = new Set(['svg', 'rect', 'g']);
const LADOS = ['Top', 'Right', 'Bottom', 'Left'];
const GUION_SUAVE = String.fromCharCode(0xAD);

const r3 = (v) => { const r = Math.round(v * 1000) / 1000; return r === 0 ? 0 : r; };
const falla = (detalle) => new ErrorPdf('lamina', 'Las hojas tienen algo que el PDF todavía no sabe copiar: ' + detalle, detalle);

/** «rgb(1, 2, 3)» / «rgba(1, 2, 3, 0.5)» → { hex: '#010203', a }; null si no se entiende. */
function leerColor(valor) {
  const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/.exec(String(valor || '').trim());
  if (!m) return null;
  const canal = (v) => Math.round(Math.min(255, Math.max(0, parseFloat(v)))).toString(16).padStart(2, '0');
  let a = m[4] == null ? 1 : parseFloat(m[4]);
  if (m[5] === '%') a /= 100;
  if (!Number.isFinite(a)) return null;
  return { hex: ('#' + canal(m[1]) + canal(m[2]) + canal(m[3])).toUpperCase(), a: Math.min(1, Math.max(0, a)) };
}
/** Atributo fill «#000» / «#D9D9D9» → '#RRGGBB'; null si no es hexadecimal. */
function hexDeFill(valor) {
  const s = String(valor || '').trim();
  let m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(s);
  if (m) return ('#' + m[1] + m[1] + m[2] + m[2] + m[3] + m[3]).toUpperCase();
  m = /^#([0-9a-f]{6})$/i.exec(s);
  return m ? ('#' + m[1]).toUpperCase() : null;
}
/** Primera familia de `font-family`, sin comillas. */
function primeraFamilia(ff) {
  const m = /^\s*(?:"([^"]*)"|'([^']*)'|([^,]*))/.exec(String(ff || ''));
  if (!m) return '';
  return (m[1] != null ? m[1] : m[2] != null ? m[2] : m[3] || '').trim();
}
/** Etiqueta y clases de un elemento (para el detalle de un error; nunca su texto). */
function describir(el) {
  const clases = el.classList ? [...el.classList].map((c) => '.' + c).join('') : '';
  return '<' + String(el.localName || el.tagName || '?').toLowerCase() + clases + '>';
}
const espaciadoPx = (s) => (s.letterSpacing === 'normal' ? 0 : (parseFloat(s.letterSpacing) || 0));
const bordeVisible = (s) => LADOS.some((l) => {
  const estilo = s['border' + l + 'Style'];
  return estilo && estilo !== 'none' && estilo !== 'hidden' && parseFloat(s['border' + l + 'Width']) > 0;
});
const contornoVisible = (s) => s.outlineStyle && s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0;
const conRadio = (s) => ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].some((e) => parseFloat(s['border' + e + 'Radius']) > 0);
/** Solo estas cajas llevan `transform` en el papel (las escalas a lo ancho y la marca de agua). */
const transformAdmitida = (el) => el.classList.contains('ibr-esc') || el.hasAttribute('data-max') || el.classList.contains('ibr-ni')
  || (el.tagName === 'SPAN' && !!el.parentElement && el.parentElement.classList.contains('ibr-agua'));

/**
 * Medidor del descenso de la letra (px CSS), con un lienzo cuya fuente se ARMA con las cuatro propiedades
 * sueltas (`cs.font` sale vacío con `font-kerning: none !important`). Si el lienzo rechaza la fuente
 * (sigue en «10px sans-serif») o no da fontBoundingBoxDescent, usa la tabla de respaldo.
 */
function crearMedidorDescenso() {
  let g = null;
  try { g = document.createElement('canvas').getContext('2d'); } catch (_) { g = null; }
  const cache = new Map();
  return (cs, fuente) => {
    const fuenteLienzo = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
    if (cache.has(fuenteLienzo)) return cache.get(fuenteLienzo);
    let d = null;
    if (g) {
      try {
        g.font = '10px sans-serif';
        g.font = fuenteLienzo;
        if (g.font !== '10px sans-serif') {
          const m = g.measureText('Hg');
          if (m && Number.isFinite(m.fontBoundingBoxDescent)) d = m.fontBoundingBoxDescent;
        }
      } catch (_) { d = null; }
    }
    if (d == null) d = (parseFloat(cs.fontSize) || 0) * (DESCENSO[fuente] || DESCENSO.ar);
    cache.set(fuenteLienzo, d);
    return d;
  };
}

/** Parte una palabra cortada entre renglones: carácter por carácter, agrupado por renglón. */
function trozosPorRenglon(nodo, ini, fin, tamPx, rango) {
  const out = [];
  let act = null;
  let previo = '';
  for (let i = ini; i < fin;) {
    const cp = nodo.data.codePointAt(i);
    const largo = cp > 0xFFFF ? 2 : 1;
    const ch = nodo.data.slice(i, i + largo);
    rango.setStart(nodo, i);
    rango.setEnd(nodo, i + largo);
    const q = [...rango.getClientRects()].find((x) => x.width > 0);
    if (!q) {
      if (act) act.t += ch; else previo += ch;
    } else if (act && Math.abs(q.top - act.top) < 0.5 * tamPx) {
      act.t += ch;
      act.left = Math.min(act.left, q.left);
      act.right = Math.max(act.right, q.right);
    } else {
      act = { t: previo + ch, left: q.left, right: q.right, top: q.top, bottom: q.bottom };
      previo = '';
      out.push(act);
    }
    i += largo;
  }
  // Corte en un guion suave: el navegador muestra «-» al final del renglón.
  for (let k = 0; k < out.length - 1; k++) if (out[k].t.endsWith(GUION_SUAVE)) out[k].t += '-';
  return out;
}

/** Una hoja (`.ibr-hoja`) → hoja de la Lámina. */
function leerHoja(hoja, n, lam, descensoDe) {
  const R = hoja.getBoundingClientRect();
  if (!(R.width > 0 && R.height > 0)) throw falla('la hoja ' + n + ' no tiene tamaño.');
  const kx = PAGINA.ancho / R.width;
  const ky = PAGINA.alto / R.height;
  const zoom = R.height / PX_HOJA;
  const aPt = (r) => ({ x: r3((r.left - R.left) * kx), y: r3((r.top - R.top) * ky), w: r3(r.width * kx), h: r3(r.height * ky) });
  const estilos = new Map();
  const cs = (el) => { let s = estilos.get(el); if (!s) { s = getComputedStyle(el); estilos.set(el, s); } return s; };
  const escalas = new Map();
  const escalaDe = (el) => {
    if (!el || el === hoja) return 1;
    if (escalas.has(el)) return escalas.get(el);
    const t = cs(el).transform;
    let a = 1;
    if (t && t !== 'none') {
      try { a = new DOMMatrixReadOnly(t).a; } catch (_) { throw falla('una transformación ilegible en ' + describir(el) + ' (hoja ' + n + ').'); }
    }
    const v = a * escalaDe(el.parentElement);
    escalas.set(el, v);
    return v;
  };
  const baseDe = (bottom, desc) => r3((bottom - R.top - desc * zoom) * ky);
  const salida = { n, fondos: [], textos: [], trazos: [], imagenes: [], fotos: [], rejilla: [], agua: null };
  const subrayados = [];

  // 1. Elementos, en el orden del DOM (así los fondos salen en el orden en que se pintan).
  for (const el of hoja.querySelectorAll('*')) {
    const s = cs(el);
    if (el.namespaceURI === SVG_NS) {
      const tag = el.localName;
      if (!ETIQUETAS_SVG.has(tag)) throw falla('un dibujo SVG <' + tag + '> (hoja ' + n + ').');
      if (tag === 'svg' && !el.classList.contains('ibr-capa')) throw falla('un SVG sin la clase ibr-capa (hoja ' + n + ').');
      if (tag !== 'g' && s.transform && s.transform !== 'none') throw falla('un SVG transformado (hoja ' + n + ').');
      if (Number(s.opacity) !== 1) throw falla('un SVG translúcido (hoja ' + n + ').');
      if (tag !== 'rect') continue;
      if (s.fillOpacity != null && s.fillOpacity !== '' && Number(s.fillOpacity) !== 1) throw falla('un rectángulo SVG translúcido (hoja ' + n + ').');
      const c = aPt(el.getBoundingClientRect());
      const color = hexDeFill(el.getAttribute('fill')) || ((leerColor(s.fill) || {}).hex) || null;
      if (!color) throw falla('un rectángulo SVG sin color (hoja ' + n + ').');
      if (el.closest('.ibr-cuad')) {
        salida.rejilla.push({ x: c.x, y: c.y, w: c.w, h: c.h, color });
      } else {
        const aw = parseFloat(el.getAttribute('width'));
        const ah = parseFloat(el.getAttribute('height'));
        const rxA = parseFloat(el.getAttribute('rx')) || 0;
        const ryA = el.hasAttribute('ry') ? (parseFloat(el.getAttribute('ry')) || 0) : rxA;
        salida.fondos.push({ tipo: 'rect', x: c.x, y: c.y, w: c.w, h: c.h, color, opacidad: 1,
          rx: aw > 0 ? r3(rxA * c.w / aw) : 0, ry: ah > 0 ? r3(ryA * c.h / ah) : 0 });
      }
      continue;
    }
    if (!ETIQUETAS_HTML.has(el.tagName)) throw falla('un elemento ' + describir(el) + ' (hoja ' + n + ').');
    if (Number(s.opacity) !== 1) throw falla(describir(el) + ' translúcido (hoja ' + n + ').');
    if (s.backgroundImage && s.backgroundImage !== 'none' && !el.classList.contains('ibr-dif') && !el.classList.contains('ibr-pendiente')) {
      throw falla('un fondo con imagen o degradado en ' + describir(el) + ' (hoja ' + n + ').');
    }
    if (bordeVisible(s) && !el.classList.contains('ibr-ovalo') && !el.classList.contains('ibr-pendiente')) {
      throw falla('un borde en ' + describir(el) + ' (hoja ' + n + ').');
    }
    if (contornoVisible(s) || (s.boxShadow && s.boxShadow !== 'none')) throw falla('un contorno o una sombra en ' + describir(el) + ' (hoja ' + n + ').');
    if (s.transform && s.transform !== 'none' && !transformAdmitida(el)) throw falla('una transformación en ' + describir(el) + ' (hoja ' + n + ').');
    if (espaciadoPx(s) !== 0 && !el.closest('.ibr-esc') && !el.closest('.ibr-agua')) throw falla('espacio entre letras en ' + describir(el) + ' (hoja ' + n + ').');
    const deco = s.textDecorationLine || 'none';
    if (deco !== 'none' && deco !== 'underline') throw falla('una decoración de texto «' + deco + '» (hoja ' + n + ').');
    if (deco === 'underline') subrayados.push(el);

    if (el.tagName === 'IMG') {
      const ref = el.getAttribute('data-ref');
      if (!ref) throw falla('una imagen sin ref (hoja ' + n + ').');
      const ajuste = s.objectFit;
      const foto = el.closest('.ibr-foto');
      if (foto && hoja.contains(foto)) {
        if (ajuste !== 'fill') throw falla('una foto con object-fit «' + ajuste + '» (hoja ' + n + ').');
        const ovalos = [...foto.querySelectorAll('.ibr-ovalo')].map((o) => {
          const so = cs(o);
          const col = leerColor(so.borderTopColor);
          if (!col) throw falla('un óvalo sin color (hoja ' + n + ').');
          return { ...aPt(o.getBoundingClientRect()), grosor: r3(parseFloat(so.borderTopWidth) * PT_POR_PX), color: col.hex };
        });
        salida.fotos.push({ ref, ...aPt(foto.getBoundingClientRect()), difuminado: foto.querySelector('.ibr-dif') ? DIFUMINADO.ancho : 0, ovalos });
      } else {
        if (ajuste !== 'fill' && ajuste !== 'contain') throw falla('una imagen con object-fit «' + ajuste + '» (hoja ' + n + ').');
        salida.imagenes.push({ ref, ...aPt(el.getBoundingClientRect()), ajuste });
      }
      continue;
    }
    if (el.classList.contains('ibr-pendiente')) {
      const col = leerColor(s.borderTopColor);
      salida.fondos.push({ tipo: 'pendiente', ...aPt(el.getBoundingClientRect()), relleno: RELLENO_PENDIENTE,
        borde: { grosor: r3((parseFloat(s.borderTopWidth) || 0) * PT_POR_PX), color: col ? col.hex : '#C0392B', guion: GUION_PENDIENTE.slice() } });
      lam.pendientes += 1;
      continue;
    }
    const fondo = leerColor(s.backgroundColor);
    if (fondo && fondo.a > 0) {
      if (conRadio(s)) throw falla('un fondo con esquinas redondeadas en ' + describir(el) + ' (hoja ' + n + ').');
      for (const r of el.getClientRects()) {
        if (r.width > 0 && r.height > 0) salida.fondos.push({ tipo: 'rect', ...aPt(r), color: fondo.hex, opacidad: r3(fondo.a), rx: 0, ry: 0 });
      }
    }
  }

  // 2. Texto, palabra por palabra (sin la marca de agua y sin los nodos de solo espacios).
  const caminante = document.createTreeWalker(hoja, NodeFilter.SHOW_TEXT);
  const rango = document.createRange();
  let nodo;
  while ((nodo = caminante.nextNode())) {
    const texto = nodo.data;
    if (!/\S/.test(texto)) continue;
    const el = nodo.parentElement;
    if (!el || el.closest('.ibr-agua')) continue;
    if (el.namespaceURI === SVG_NS) throw falla('texto dentro de un SVG (hoja ' + n + ').');
    const s = cs(el);
    const familia = primeraFamilia(s.fontFamily);
    const fuente = Object.prototype.hasOwnProperty.call(FAMILIAS, familia) ? FAMILIAS[familia] : null;
    if (!fuente) throw falla('texto con la letra «' + familia.slice(0, 40) + '» en ' + describir(el) + ' (hoja ' + n + ').');
    if (s.textTransform && s.textTransform !== 'none') throw falla('texto transformado (' + s.textTransform + ') en ' + describir(el) + ' (hoja ' + n + ').');
    const color = leerColor(s.color);
    if (!color) throw falla('texto sin color legible en ' + describir(el) + ' (hoja ' + n + ').');
    const tamPx = parseFloat(s.fontSize) || 0;
    const esc = escalaDe(el);
    const comun = {
      tam: r3(tamPx * PT_POR_PX),
      negrita: (parseInt(s.fontWeight, 10) || 400) >= 600,
      cursiva: /italic|oblique/.test(s.fontStyle),
      color: color.hex,
      opacidad: r3(color.a),
      fuente,
      esc: r3(esc),
      espaciado: r3(espaciadoPx(s) * PT_POR_PX * esc)
    };
    const desc = descensoDe(s, fuente);
    const poner = (t, left, right, bottom) => {
      const ancho = r3((right - left) * kx);
      if (!(ancho > 0)) return;
      salida.textos.push({ t, x: r3((left - R.left) * kx), base: baseDe(bottom, desc), ancho, ...comun });
    };
    const palabras = /[^\s]+/g;
    let m;
    while ((m = palabras.exec(texto))) {
      const ini = m.index;
      const fin = ini + m[0].length;
      rango.setStart(nodo, ini);
      rango.setEnd(nodo, fin);
      const cajas = [...rango.getClientRects()].filter((q) => q.width > 0);
      if (!cajas.length) continue;
      if (cajas.length === 1) poner(m[0], cajas[0].left, cajas[0].right, cajas[0].bottom);
      else for (const tr of trozosPorRenglon(nodo, ini, fin, tamPx, rango)) poner(tr.t, tr.left, tr.right, tr.bottom);
    }
  }

  // 3. Subrayados (hoy solo la dirección web del encabezado): una línea por renglón del elemento.
  for (const el of subrayados) {
    const s = cs(el);
    const fuente = FAMILIAS[primeraFamilia(s.fontFamily)] || 'ar';
    const tam = (parseFloat(s.fontSize) || 0) * PT_POR_PX;
    const off = s.textUnderlineOffset && s.textUnderlineOffset !== 'auto' ? (parseFloat(s.textUnderlineOffset) || 0) * PT_POR_PX : 0;
    const g = parseFloat(s.textDecorationThickness);
    const grosor = r3(Number.isFinite(g) && g > 0 ? g * PT_POR_PX : 0.05 * tam);
    const col = leerColor(s.textDecorationColor) || leerColor(s.color);
    if (!col) throw falla('un subrayado sin color (hoja ' + n + ').');
    const desc = descensoDe(s, fuente);
    for (const r of el.getClientRects()) {
      if (!(r.width > 0)) continue;
      salida.trazos.push({ x: r3((r.left - R.left) * kx), y: r3(baseDe(r.bottom, desc) + off), w: r3(r.width * kx), h: grosor, color: col.hex });
    }
  }

  // 4. Marca de agua (borrador o anulado; un emitido no la tiene).
  const aguas = hoja.querySelectorAll('.ibr-agua span');
  if (aguas.length > 1) throw falla('más de una marca de agua (hoja ' + n + ').');
  if (aguas.length === 1) {
    const sp = aguas[0];
    const s = cs(sp);
    const texto = String(sp.textContent || '').replace(/\s+/g, ' ').trim();
    if (texto) {
      const col = leerColor(s.color);
      if (!col) throw falla('una marca de agua sin color (hoja ' + n + ').');
      let angulo = 0;
      if (s.transform && s.transform !== 'none') {
        const mt = new DOMMatrixReadOnly(s.transform);
        angulo = r3(Math.atan2(mt.b, mt.a) * 180 / Math.PI);
      }
      const c = sp.getBoundingClientRect();
      salida.agua = {
        texto, tam: r3((parseFloat(s.fontSize) || 0) * PT_POR_PX), angulo, color: col.hex, opacidad: r3(col.a),
        espaciado: r3(espaciadoPx(s) * PT_POR_PX),
        cx: r3((c.left + c.width / 2 - R.left) * kx), cy: r3((c.top + c.height / 2 - R.top) * ky)
      };
    }
  }
  return salida;
}

/**
 * Lee las `.ibr-hoja` ya dibujadas dentro de `raiz` (en orden) y arma la Lámina (§2.4).
 * @param {Element} raiz
 * @param {{ titulo?: string, fuentes?: { arialNarrow: boolean, tahoma: boolean, arial: boolean } }} [opciones]
 * @returns {object} Lámina
 * @throws {ErrorPdf} codigo 'lamina' si algo no se reconoce
 */
export function extraerDeHojas(raiz, { titulo = '', fuentes = { arialNarrow: true, tahoma: true, arial: true } } = {}) {
  if (!raiz || typeof raiz.querySelectorAll !== 'function') throw new ErrorPdf('lamina', 'No hay hojas que leer.');
  const hojas = [...raiz.querySelectorAll('.ibr-hoja')];
  if (!hojas.length) throw new ErrorPdf('lamina', 'No se encontró ninguna hoja dibujada.');
  const lam = {
    esquema: ESQUEMA_LAMINA,
    titulo: String(titulo || ''),
    pagina: { ancho: PAGINA.ancho, alto: PAGINA.alto },
    fuentes: { arialNarrow: !!(fuentes && fuentes.arialNarrow), tahoma: !!(fuentes && fuentes.tahoma), arial: !!(fuentes && fuentes.arial) },
    pendientes: 0,
    avisos: [],
    hojas: []
  };
  const descensoDe = crearMedidorDescenso();
  hojas.forEach((hoja, i) => { lam.hojas.push(leerHoja(hoja, i + 1, lam, descensoDe)); });
  return lam;
}

/**
 * Dibuja el documento en un escenario propio fuera de pantalla (con la imagen de relleno para cada ref)
 * y lo lee como Lámina. NO lee bytes de imágenes: eso viene después, solo si la guarda de fuente pasa.
 * @param {{ documento: object, refs: string[], titulo?: string }} p
 * @returns {Promise<object>} Lámina
 * @throws {ErrorPdf} codigo 'lamina'
 */
export async function extraerLamina({ documento, refs, titulo } = {}) {
  const fuentes = fuentesDisponibles();
  const escenario = document.createElement('div');
  escenario.setAttribute('aria-hidden', 'true');
  escenario.setAttribute('style', ESTILO_ESCENARIO);
  document.body.appendChild(escenario);
  try {
    const conRelleno = new Set(Array.isArray(refs) ? refs : []);
    const urlDe = (ref) => (conRelleno.has(ref) ? PIXEL : null);
    let r;
    try {
      r = await renderizarPapel(escenario, documento, urlDe);
    } catch (err) {
      throw new ErrorPdf('lamina', 'No se pudieron dibujar las hojas para el PDF: ' + (err && err.message ? err.message : String(err)), err);
    }
    const tit = typeof titulo === 'string' ? titulo : String((documento && documento.meta && documento.meta.titulo) || '');
    const lam = extraerDeHojas(escenario, { titulo: tit, fuentes });
    if (lam.hojas.length !== r.hojas) throw new ErrorPdf('lamina', 'Se dibujaron ' + r.hojas + ' hojas y se leyeron ' + lam.hojas.length + '.');
    lam.avisos.push(...(Array.isArray(r.avisos) ? r.avisos : []));
    return lam;
  } finally {
    escenario.remove();
  }
}
