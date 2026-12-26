// ══════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Render GENÉRICO de bloques de análisis (SVG)
// ──────────────────────────────────────────────────────────────
// Motor "sin límites": dado un bloque (modelo flexible de
// domain/pruebas_electricas_bloques.js) lo dibuja como gráfica
// (línea / barra / dispersión, multi-serie, eje Y dinámico) + tabla de
// detalle. NO conoce ninguna prueba en particular → soporta cualquier
// formato que la IA produzca, presente o futuro, sin tocar este código.
//
// Reusa ejeMax/ticksY (grafico-svg.js) para que las barras/puntos nunca
// se salgan del marco (L-23). Tooltips vía el mismo #pe-tip compartido.
// ══════════════════════════════════════════════════════════════

import { ejeMax, ticksY } from './grafico-svg.js';
import { derivarTablaTAP, quitarColumnasVeredicto } from '../../domain/pruebas_electricas_bloques.js';
import { desbalancePorToma, desviacionPorFase } from '../../domain/pruebas_electricas_fases.js';
import { medirBloque } from '../../domain/pruebas_electricas_medicion.js';
import { familiaPrueba } from '../../domain/pruebas_electricas_rotulos.js';
import { segmentarPorCuerpo } from '../../domain/pruebas_electricas_multinorma.js';
import { recomendarPrueba } from '../../domain/pruebas_electricas_recomendaciones.js';
import { esc, criteriosPorNormaHtml, veredictoHtml } from './normas-html.js';

const NS = 'http://www.w3.org/2000/svg';
// Paleta estable (se asigna por índice cuando la serie no trae color).
const PALETA = ['#1e4e79', '#0f8a99', '#c0392b', '#b07d12', '#1f7a4d', '#6b4f9e', '#6398c4', '#a93226'];
const COL = { grid: '#e7ebf0', lim: '#c0392b', guide: '#b07d12', muted: '#8a97a5', ink: '#5b6876' };

function el(tag, a) {
  const n = document.createElementNS(NS, tag);
  for (const k in a) n.setAttribute(k, a[k]);
  return n;
}
function tx(svg, x, y, s, o = {}) {
  const t = el('text', Object.assign({ x, y, fill: COL.muted, 'font-family': 'IBM Plex Mono, monospace', 'font-size': 10 }, o));
  t.textContent = s; svg.appendChild(t); return t;
}

/* ─── Tooltip compartido (mismo nodo que grafico-svg) ────────── */
let _tip;
function tipEl() {
  if (!_tip) {
    _tip = document.getElementById('pe-tip');
    if (!_tip) { _tip = document.createElement('div'); _tip.id = 'pe-tip'; _tip.className = 'pe-tip'; document.body.appendChild(_tip); }
  }
  return _tip;
}
function showTip(e, h) { const t = tipEl(); t.innerHTML = h; t.style.opacity = 1; moveTip(e); }
function moveTip(e) { const t = tipEl(); t.style.left = (e.clientX + 14) + 'px'; t.style.top = (e.clientY - 10) + 'px'; }
function hideTip() { tipEl().style.opacity = 0; }
function hookTip(node, html) {
  node.setAttribute('class', 'gpt');
  node.addEventListener('mouseenter', (e) => showTip(e, html));
  node.addEventListener('mousemove', moveTip);
  node.addEventListener('mouseleave', hideTip);
}

/* ─── Eje X: orden de categorías (números o etiquetas) ───────── */
// Devuelve la lista ordenada de valores X distintos de todas las series.
function ejeX(series) {
  const vistos = new Map(); // clave → valor original
  let allNum = true;
  for (const s of series) for (const p of s.puntos) {
    const k = String(p.x);
    if (!vistos.has(k)) vistos.set(k, p.x);
    if (typeof p.x !== 'number') allNum = false;
  }
  let cats = [...vistos.values()];
  if (allNum) cats.sort((a, b) => a - b);
  return { cats, allNum };
}

/* ─── Ticks para un rango arbitrario [lo,hi] (líneas con auto-rango) ─── */
function ticksRange(lo, hi, n) {
  const out = [], step = (hi - lo) / n;
  for (let i = 0; i <= n; i++) out.push(lo + step * i);
  return out;
}
const fmtTick = (v) => (Math.abs(v) >= 100 ? v.toFixed(0) : (Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2)));

/* ─── Construye el SVG de un bloque ──────────────────────────── */
export function svgBloque(bloque) {
  const W = 720, H = 280, L = 48, R = 18, T = 18, B = 46;
  const series = bloque.series || [];
  if (!series.length) return null;
  const { cats, allNum } = ejeX(series);
  const esBarra = bloque.grafica === 'barra';
  const ys = series.flatMap((s) => s.puntos.map((p) => p.y)).filter((v) => v != null);

  // Eje Y. Barras: base en 0 (comparación visual correcta). Líneas: AUTO-RANGE
  // a los datos (zoom) para que la variación real se vea, en vez de aplastar la
  // curva contra un eje desde 0 (curvas de TAP: excitación, relación, resistencia).
  let ymin, ymax, ticks;
  if (esBarra || ys.length < 2) {
    ymin = 0;
    const piso = (bloque.limite != null) ? bloque.limite * 1.2 : (Math.max(0, ...ys) || 1);
    ymax = ejeMax(ys, bloque.limite, piso);
    ticks = ticksY(ymax);
  } else {
    const dmin = Math.min(...ys), dmax = Math.max(...ys);
    const span = (dmax - dmin) || Math.abs(dmax) * 0.1 || 1;
    const pad = span * 0.15;
    ymin = dmin - pad; ymax = dmax + pad;
    // Incluir límite/guía en el rango SOLO si caen cerca de los datos (mismo
    // orden) — si no (p.ej. límite de desviación % vs valor de ratio), se omite
    // del eje de valores para no aplastar la curva.
    const cerca = (v) => v != null && v >= dmin - span && v <= dmax + span;
    if (cerca(bloque.limite)) ymax = Math.max(ymax, bloque.limite + pad * 0.5);
    if (cerca(bloque.guia)) ymin = Math.min(ymin, bloque.guia - pad * 0.5);
    ticks = ticksRange(ymin, ymax, 4);
  }
  const Y = (v) => T + (1 - (v - ymin) / (ymax - ymin)) * (H - T - B);
  // X categórico: cada categoría a un slot equiespaciado (líneas y barras).
  const n = Math.max(cats.length, 1);
  const innerW = W - L - R;
  const xAt = (i) => L + (n === 1 ? innerW / 2 : (i + 0.5) * (innerW / n));
  const catIdx = new Map(cats.map((c, i) => [String(c), i]));

  const svg = el('svg', { viewBox: `0 0 ${W} ${H}` });
  // Patrón rayado (hatch) para valores marcados "a verificar" (confirmación
  // humana pendiente) — mismo lenguaje visual que la maqueta.
  const defs = el('defs', {});
  const pat = el('pattern', { id: 'peh-hatch', width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' });
  pat.appendChild(el('rect', { width: 6, height: 6, fill: '#f1e2c0' }));
  pat.appendChild(el('line', { x1: 0, y1: 0, x2: 0, y2: 6, stroke: COL.guide, 'stroke-width': 2 }));
  defs.appendChild(pat); svg.appendChild(defs);
  // Cuadrícula + ticks Y dinámicos.
  for (const g of ticks) {
    const yy = Y(g);
    svg.appendChild(el('line', { x1: L, y1: yy, x2: W - R, y2: yy, stroke: COL.grid, 'stroke-width': 1 }));
    tx(svg, L - 8, yy + 4, fmtTick(g), { 'text-anchor': 'end' });
  }
  // Línea guía (ámbar) y límite (rojo) — solo si caen dentro del rango visible.
  const enRango = (v) => v != null && v >= ymin && v <= ymax;
  if (enRango(bloque.guia)) {
    svg.appendChild(el('line', { x1: L, y1: Y(bloque.guia), x2: W - R, y2: Y(bloque.guia), stroke: COL.guide, 'stroke-width': 1, 'stroke-dasharray': '5 4', opacity: 0.6 }));
  }
  if (enRango(bloque.limite)) {
    svg.appendChild(el('line', { x1: L, y1: Y(bloque.limite), x2: W - R, y2: Y(bloque.limite), stroke: COL.lim, 'stroke-width': 1, 'stroke-dasharray': '5 4' }));
    tx(svg, W - R, Y(bloque.limite) - 4, `${bloque.limite_origen === 'informe' ? 'límite sin respaldo NETA/IEEE' : bloque.invertir === true ? 'mínimo' : 'límite'} ${bloque.limite}${bloque.unidad ? ' ' + bloque.unidad : ''}`, { 'text-anchor': 'end', fill: COL.lim, 'font-size': 9 });
  }
  // Etiquetas eje X (si son pocas o números, todas; si muchas, cada k).
  const paso = Math.ceil(cats.length / 18) || 1;
  cats.forEach((c, i) => { if (i % paso === 0) tx(svg, xAt(i), H - B + 20, String(c), { 'text-anchor': 'middle', 'font-size': 10 }); });
  if (bloque.eje_x) tx(svg, (L + W - R) / 2, H - 6, bloque.eje_x, { 'text-anchor': 'middle', 'font-size': 10, fill: COL.ink });
  if (bloque.unidad) tx(svg, L - 8, T - 6, bloque.unidad, { 'text-anchor': 'end', 'font-size': 9 });

  series.forEach((s, si) => {
    const color = s.color || PALETA[si % PALETA.length];
    const pts = s.puntos.filter((p) => p.y != null).map((p) => ({ i: catIdx.get(String(p.x)), x: p.x, y: p.y, verificar: p.verificar }))
      .filter((p) => p.i != null);
    const tipVerif = (p) => p.verificar ? ' <span style="color:#b07d12">(a verificar)</span>' : '';
    if (esBarra) {
      const bw = Math.min((innerW / n) * 0.7 / series.length, 26);
      // Etiqueta el valor sobre la barra solo en series únicas y pocas
      // categorías (en barras agrupadas se amontonan → se deja al tooltip).
      const etiquetar = series.length === 1 && cats.length <= 14;
      const fmtBar = (v) => (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(2));
      pts.forEach((p) => {
        const cx = xAt(p.i) - (series.length * bw) / 2 + si * bw + bw / 2;
        const yy = Y(p.y), h = (H - T - B) - (yy - T);
        const rect = el('rect', { x: cx - bw / 2, y: yy, width: bw, height: Math.max(h, 0), rx: 2, fill: p.verificar ? 'url(#peh-hatch)' : color });
        hookTip(rect, `<b>${esc(s.nombre)}</b> · ${esc(p.x)}<br>${esc(p.y)}${bloque.unidad ? ' ' + esc(bloque.unidad) : ''}${tipVerif(p)}`);
        svg.appendChild(rect);
        if (p.verificar) tx(svg, cx, yy - 5, '⚠', { 'text-anchor': 'middle', 'font-size': 10, fill: COL.guide });
        else if (etiquetar) tx(svg, cx, yy - 4, fmtBar(p.y), { 'text-anchor': 'middle', 'font-size': 9, fill: COL.ink });
      });
    } else {
      // línea (o dispersión): polilínea + puntos.
      if (bloque.grafica !== 'dispersion' && pts.length > 1) {
        const d = pts.map((p) => `${xAt(p.i)},${Y(p.y)}`).join(' ');
        svg.appendChild(el('polyline', { points: d, fill: 'none', stroke: color, 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
      }
      pts.forEach((p) => {
        // "verificar" → punto hueco con anillo ámbar (señal de confirmación).
        const dot = p.verificar
          ? el('circle', { cx: xAt(p.i), cy: Y(p.y), r: 4, fill: '#fff', stroke: COL.guide, 'stroke-width': 2 })
          : el('circle', { cx: xAt(p.i), cy: Y(p.y), r: 3.6, fill: color });
        hookTip(dot, `<b>${esc(s.nombre)}</b> · ${esc(p.x)}<br>${esc(p.y)}${bloque.unidad ? ' ' + esc(bloque.unidad) : ''}${tipVerif(p)}`);
        svg.appendChild(dot);
      });
    }
  });

  // Leyenda (multi-serie).
  if (series.length > 1) {
    let lx = L;
    series.forEach((s, si) => {
      const color = s.color || PALETA[si % PALETA.length];
      svg.appendChild(el('rect', { x: lx, y: T - 12, width: 12, height: 4, rx: 2, fill: color }));
      const t = tx(svg, lx + 16, T - 8, s.nombre, { 'font-size': 9, fill: COL.ink });
      lx += 18 + Math.min(s.nombre.length * 6 + 14, 130);
      void t;
    });
  }
  return svg;
}

/* ─── Tabla por categoría derivada de las series (curvas sin tabla) ─── */
// Para las curvas por TAP (excitación/relación/resistencia) la IA pone los
// datos en `series`, no en `tabla`. Se arma la tabla "X | serie1 | serie2 …"
// (TAP | Fase A | Fase B | Fase C) para que TODOS los valores por posición
// sean visibles, no solo la curva.
function tablaDeSeries(bloque) {
  return derivarTablaTAP(bloque);
}

/* ─── Bloque derivado: desviación entre fases por categoría (TAP) ─── */
// La semántica del desbalance DIFIERE por prueba (física del transformador):
//  · EXCITACIÓN: la fase central es naturalmente MENOR (núcleo de 3 columnas);
//    el criterio IEEE compara las dos fases EXTERNAS (A y C) → 1 línea.
//  · RELACIÓN / RESISTENCIA: las 3 fases deben ser iguales → se grafica la
//    desviación de CADA fase respecto al promedio entre fases (3 líneas) contra
//    la banda ±límite, para ver cuál fase se aparta y en qué TAP.
function bloqueDesviacion(bloque) {
  const lim = bloque.limite_desbalance;
  const dosDec = (pts) => pts.map((p) => ({ ...p, y: +p.y.toFixed(3) }));

  if (familiaPrueba(bloque) === 'excitacion') {
    return {
      titulo: 'Desviación entre fases laterales por TAP (%)',
      unidad: '%', eje_x: bloque.eje_x, grafica: 'linea', limite: lim,
      series: [{ nombre: 'Δ fases externas', puntos: dosDec(desbalancePorToma('excitacion', bloque)) }]
    };
  }

  // Relación: contra la calculada (la que reporta el informe o la que sale de su
  // relación teórica). Si no trae ninguna, y siempre en resistencia, contra el promedio
  // de las fases del mismo devanado.
  const { modo, clave, series } = desviacionPorFase(bloque);
  return {
    contra: modo === 'promedio' ? 'el promedio de las fases' : 'la relación calculada',
    titulo: modo === 'informe' ? `Desviación por fase reportada (${clave}) por TAP`
      : modo === 'teorica' ? 'Desviación de cada fase vs relación teórica por TAP (%)'
        : 'Desviación de cada fase vs promedio por TAP (%)',
    unidad: '%', eje_x: bloque.eje_x, grafica: 'linea',
    limite: lim != null ? lim : null,
    guia: lim != null ? -lim : null,   // banda ±límite
    series
  };
}

/* ─── Bloque derivado: desviación GENERAL entre fases por TAP ─── */
// Una sola curva: el desbalance MÁXIMO entre fases en cada posición ((máx−mín)
// ÷ promedio × 100), contra el criterio de desbalance. Resume "de un vistazo"
// cuánto se separan las fases en todo el recorrido del conmutador y si en algún
// TAP roza el límite — complementa las 3 curvas por fase. Usado en resistencia y en
// relación (NETA: ½ % entre bobinas adyacentes).
function bloqueDesviacionGeneral(bloque) {
  const familia = familiaPrueba(bloque);
  return {
    titulo: 'Desviación general entre fases por TAP (%)',
    unidad: '%', eje_x: bloque.eje_x, grafica: 'linea',
    limite: bloque.limite_desbalance,
    series: [{
      nombre: familia === 'resistencia' ? 'Desbalance máx (máx−mín)/prom' : 'Diferencia máx entre fases',
      puntos: desbalancePorToma(familia, bloque).map((p) => ({ x: p.x, y: +p.y.toFixed(3) }))
    }]
  };
}

/* ─── Tabla de detalle del bloque ────────────────────────────── */
// Quita columnas de VEREDICTO que la IA o el informe incluyan (cada laboratorio
// las nombra distinto: "Evaluación", "Resultado", "Concepto"… con "OK"/"Correcto"):
// el veredicto es del panel multi-norma, NUNCA un "OK" por fila no normativo
// (L-36/L-42). La tabla muestra DATOS medidos (incl. la Desviación %, un dato).
function tablaBloque(tabla) {
  if (!tabla || (!tabla.filas.length && !tabla.columnas.length)) return '';
  const { columnas, filas } = quitarColumnasVeredicto(tabla);
  const head = columnas.length
    ? `<thead><tr>${columnas.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>` : '';
  const body = `<tbody>${filas.map((f) => `<tr>${f.map((c) => `<td class="num">${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody>`;
  return `<div class="tblwrap"><table class="dt">${head}${body}</table></div>`;
}

/* ─── Detección de la dimensión "fase" de un bloque ──────────── */
// La fase puede vivir en las SERIES (curvas por TAP: una serie por fase) o en
// las CATEGORÍAS del eje X (barras: una barra por fase, p.ej. bujes H1/H2/H3,
// resistencia MT/BT por fase A/B/C). Detectamos dónde está para ofrecer el
// filtro por fase en CUALQUIER gráfica que tenga fases, no solo en las curvas.
function faseDe(label) {
  const s = String(label == null ? '' : label);
  const m = s.match(/fase\s*([abc])\b/i) || s.match(/^\s*([abc])\s*$/i);
  return m ? m[1].toUpperCase() : null;
}
// Devuelve { modo:'serie'|'cat'|null, fases:[{key,label,color}] }.
function detectarFases(bloque, cats) {
  const series = bloque.series || [];
  const fasesSerie = series.map((s) => faseDe(s.nombre)).filter(Boolean);
  if (fasesSerie.length >= 2) {
    const fases = series
      .map((s, i) => ({ key: String(i), label: s.nombre || `Serie ${i + 1}`, color: s.color || PALETA[i % PALETA.length] }))
      .filter((_, i) => faseDe(series[i].nombre));
    return { modo: 'serie', fases };
  }
  const mapa = new Map(); // 'A' → primer color asignado
  cats.forEach((c) => { const f = faseDe(c); if (f && !mapa.has(f)) mapa.set(f, null); });
  if (mapa.size >= 2) {
    const fases = [...mapa.keys()].sort().map((k, i) => ({ key: k, label: `Fase ${k}`, color: PALETA[i % PALETA.length] }));
    return { modo: 'cat', fases };
  }
  return { modo: null, fases: [] };
}

// Medición y veredicto del bloque: la MISMA cuenta que la tarjeta del informe
// (`medirBloque`), nunca el texto de la IA. null si ninguna norma habla de la prueba.
function medicion(bloque) {
  if (!bloque) return null;
  const m = medirBloque(bloque, bloque.informe ? {} : { minClase: bloque.min_neta ?? null });
  return m.mn ? m : null;
}

// Badge del bloque: veredicto CONSOLIDADO multi-norma (el más estricto). Sin veredicto
// de norma queda SIEMPRE gris: el «Normal» del laboratorio o de la IA se cita, no se
// pinta de verde (L-36).
function badgeBloque(bloque) {
  const m = medicion(bloque);
  const e = m && m.mn.consolidado;
  if (e && e.nivel >= 0) return `<span class="badge ${e.clase}">${esc(e.etiqueta)}</span>`;
  const calificable = m && m.mn.opticas.some((o) => o.evaluable);
  if (calificable) return '<span class="badge b-n">sin dato para calificar</span>';
  if (bloque.calif) return `<span class="badge b-n">según el informe: ${esc(bloque.calif)}</span>`;
  return m ? '<span class="badge b-n">solo compara</span>' : '';
}

// Panel "Evaluación por norma": los criterios SEPARADOS por cuerpo normativo (NETA |
// IEEE), cada uno con su veredicto, su cláusula y su página, más el resultado (el más
// estricto) y una nota si una norma acepta lo que la otra no.
function panelMultiNorma(bloque) {
  const m = medicion(bloque);
  if (!m) return '';
  const { mn } = m;
  const div = mn.divergen
    ? '<p class="mn-div">⊳ Una norma acepta el valor y la otra no — el resultado toma la más estricta.</p>'
    : '';
  const cual = bloque.evaluado ? `informe ${esc(bloque.evaluado.rotulo)} · ` : '';
  // Sugerencia de diagnóstico (qué investigar / cómo determinar el estado),
  // conforme a la skill. Aparece siempre: aprueba → seguimiento; investigar/
  // rechaza/faltante → acción correlacionada.
  const rec = recomendarPrueba(m.familia, { estado: mn.consolidado, divergen: mn.divergen, sinCalculada: m.ctx.sinCalculada });
  const recHtml = rec ? `<p class="mn-rec"><b>Recomendación</b> ${esc(rec)}</p>` : '';
  return `<div class="pe-multinorma"><div class="pe-mn-head">Evaluación por norma <span class="pe-mn-cons">${cual}resultado: ${veredictoHtml(mn.consolidado, '—')}</span></div>`
    + `${criteriosPorNormaHtml(segmentarPorCuerpo(mn))}${div}${recHtml}</div>`;
}

/**
 * Monta una gráfica (chips de filtro por fase + SVG) para un bloque. El filtro
 * por fase opera sobre series (curvas) o categorías (barras), y se aplica a
 * CUALQUIER gráfica con fases — incluida la gráfica DERIVADA de desviación.
 * @param {object} bloque  bloque (o sub-bloque de desviación) a graficar
 * @returns {DocumentFragment} chips (si aplica) + chartbox
 */
function montarGrafica(bloque) {
  const frag = document.createDocumentFragment();
  const chipsBox = document.createElement('div');
  chipsBox.className = 'pe-fase-chips';
  const chart = document.createElement('div');
  chart.className = 'chartbox';
  const series = bloque.series || [];
  const { cats } = ejeX(series);
  const { modo, fases } = detectarFases(bloque, cats);
  const activas = new Set(fases.map((f) => f.key)); // fases visibles

  const pintar = () => {
    chart.innerHTML = '';
    let sub = bloque;
    if (modo === 'serie') {
      sub = { ...bloque, series: series.filter((_, i) => activas.has(String(i))) };
    } else if (modo === 'cat') {
      // Oculta los puntos cuya categoría es una fase no seleccionada; los puntos
      // sin fase (otras categorías) se conservan siempre.
      sub = {
        ...bloque,
        series: series.map((s) => ({
          ...s,
          puntos: (s.puntos || []).filter((p) => { const f = faseDe(p.x); return !f || activas.has(f); })
        }))
      };
    }
    const svg = svgBloque(sub);
    if (svg) chart.appendChild(svg);
  };

  if (modo) {
    fases.forEach((f) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pe-fase-chip is-on';
      b.style.setProperty('--c', f.color);
      b.textContent = f.label;
      b.addEventListener('click', () => {
        if (activas.has(f.key)) { if (activas.size > 1) activas.delete(f.key); } // nunca dejar 0
        else activas.add(f.key);
        b.classList.toggle('is-on', activas.has(f.key));
        pintar();
      });
      chipsBox.appendChild(b);
    });
    frag.appendChild(chipsBox);
  }
  pintar();
  if (chart.firstChild) frag.appendChild(chart);
  return frag;
}

/* ─── Bloques derivados: magnitudes secundarias (extra) por fase ──────
 * Una curva por TAP puede traer, además del valor graficado, otras magnitudes
 * por punto en `extra`. TODAS van a la TABLA (derivarTablaTAP). Pero NO todas
 * merecen su propia gráfica: R.Ref ≈ R.Medida (duplicaría la curva principal),
 * Tensión/Relación teórica son entradas monótonas, %DIF ya es la desviación. Por
 * eso SOLO se grafica una magnitud DISTINTA y diagnóstica: la POTENCIA (su propia
 * escala, p.ej. excitación). Lista ampliable si surge otra magnitud graficable. */
const EXTRA_GRAFICABLE = /poten|\(\s*w\s*\)|\bk?w\b|\bk?va\b/i;
function bloquesDeExtra(bloque) {
  const series = bloque.series || [];
  const keys = []; const seen = new Set();
  for (const s of series) for (const p of (s.puntos || [])) {
    if (p.extra) for (const k of Object.keys(p.extra)) {
      if (typeof p.extra[k] === 'number' && EXTRA_GRAFICABLE.test(k) && !seen.has(k)) { seen.add(k); keys.push(k); }
    }
  }
  return keys.map((k) => ({
    key: k,
    bloque: {
      titulo: k, unidad: '', eje_x: bloque.eje_x, grafica: 'linea',
      series: series.map((s) => ({
        nombre: s.nombre, color: s.color,
        puntos: (s.puntos || []).filter((p) => p.extra && typeof p.extra[k] === 'number').map((p) => ({ x: p.x, y: p.extra[k] }))
      })).filter((s) => s.puntos.length)
    }
  })).filter((e) => e.bloque.series.length);
}

/* Subtítulo de una gráfica: QUÉ muestra (título) + QUÉ evalúa (sub). El director
 * pidió que cada gráfica detalle a qué corresponde y qué está evaluando. */
function chartCap(titulo, evalua) {
  const d = document.createElement('div');
  d.className = 'pe-chart-cap';
  d.innerHTML = `<span class="pe-chart-ttl">${esc(titulo)}</span>`
    + (evalua ? `<span class="pe-chart-sub">${esc(evalua)}</span>` : '');
  return d;
}
// "Qué evalúa" de la gráfica principal, derivado del criterio normativo del bloque.
function evaluaPrincipal(bloque) {
  const cr = bloque.criterio;
  return (cr && cr.normas) ? `Se califica por separado con ${cr.normas.map((c) => c.nombre).join(' y ')} (criterios arriba).` : '';
}

/**
 * Renderiza UN bloque como tarjeta (título + gráfica + observaciones + tabla).
 * @param {object} bloque  bloque ya sanitizado
 * @returns {HTMLElement}
 */
export function renderBloque(bloque) {
  const card = document.createElement('section');
  card.className = 'pe-bloque';
  const norm = bloque.prueba ? `<span class="norm">${esc(bloque.prueba)}</span>` : '';
  let html = `<h2>${esc(bloque.titulo)} ${badgeBloque(bloque)} ${norm}</h2>`;
  if (bloque.observaciones) {
    // Callout de hallazgo: ámbar ("Dato a verificar") cuando el informe marca un punto
    // dudoso o la norma pide mirar el bloque; "Análisis de la IA" si no. Lo que diga el
    // laboratorio en `calif` no decide (L-36).
    const algunVerif = (bloque.series || []).some((s) => (s.puntos || []).some((p) => p.verificar));
    const { mn } = medicion(bloque) || {};
    const warn = algunVerif || !!(mn && mn.consolidado && mn.consolidado.nivel > 0);
    html += `<div class="callout${warn ? ' warn' : ''}"><div class="ttl">${warn ? 'Dato a verificar' : 'Análisis de la IA'}</div><p style="margin:0">${esc(bloque.observaciones)}</p></div>`;
  }
  // Criterio VERIFICABLE: la fórmula aplicada + el panel por NORMA (veredicto de
  // NETA y de IEEE por separado + resultado + divergencias). El veredicto sale del
  // valor vs la norma, no de la IA (L-36 / ADR-012). Si el bloque no tiene métrica
  // que calificar (p.ej. DRM), quedan los criterios de cada norma, sin veredicto.
  const cr = bloque.criterio;
  if (cr && cr.formula) {
    html += `<div class="pe-criterio"><span class="pe-cr-item"><b>Fórmula</b> ${esc(cr.formula)}</span></div>`;
  }
  const panel = panelMultiNorma(bloque);
  if (panel) {
    html += panel;
  } else if (cr && cr.normas) {
    html += '<div class="pe-multinorma"><div class="pe-mn-head">Qué pide cada norma</div>'
      + `${criteriosPorNormaHtml(cr.normas, { conVeredicto: false })}</div>`;
  }
  card.innerHTML = html;

  // Gráfica principal (subtítulo "qué muestra/qué evalúa" + chips de filtro + SVG).
  const ejeLabel = bloque.eje_x || 'posición';
  const magnitud = bloque.unidad ? `Valores (${bloque.unidad})` : 'Valores';
  card.appendChild(chartCap(
    `${magnitud} vs ${ejeLabel}`,
    evaluaPrincipal(bloque) || 'Evalúa la tendencia y la simetría entre fases.'
  ));
  card.appendChild(montarGrafica(bloque));

  // Gráfica DERIVADA de desviación entre fases (curvas por TAP con criterio de
  // desbalance). Pasa por montarGrafica → también es filtrable por fase
  // (relación/resistencia: 3 series de fase; excitación: 1 serie Δ, sin chips).
  const { modo } = detectarFases(bloque, ejeX(bloque.series || []).cats);
  if (modo === 'serie' && bloque.limite_desbalance != null) {
    const dev = bloqueDesviacion(bloque);
    if (dev.series.some((s) => s.puntos.length)) {
      const crit = dev.guia != null ? `±${bloque.limite_desbalance}%` : `≤ ${bloque.limite_desbalance}%`;
      const norma = bloque.criterio && bloque.criterio.norma_limite ? ` (${bloque.criterio.norma_limite})` : '';
      card.appendChild(chartCap(dev.titulo, `${dev.contra ? `Compara cada fase con ${dev.contra}` : 'Compara las fases externas entre sí'}: ${crit}${norma}.`));
      card.appendChild(montarGrafica(dev));
    }
    // Resistencia de devanados: además, una curva ÚNICA de desviación GENERAL
    // (desbalance máx entre fases por TAP) contra su criterio — el desbalance
    // entre fases es el criterio rector de esta prueba (NETA D.8 / IEEE §7.2.7). En
    // relación se puede cumplir contra la calculada y no entre fases.
    if (['resistencia', 'relacion'].includes(familiaPrueba(bloque))) {
      const gen = bloqueDesviacionGeneral(bloque);
      if (gen.series.some((s) => s.puntos.length)) {
        const norma = bloque.criterio && bloque.criterio.norma_limite ? ` (${bloque.criterio.norma_limite})` : '';
        card.appendChild(chartCap(gen.titulo,
          `Desbalance máximo entre fases en cada TAP contra el criterio ≤ ${bloque.limite_desbalance}%${norma}.`));
        card.appendChild(montarGrafica(gen));
      }
    }
  }

  // Gráficas DERIVADAS de magnitudes secundarias graficables (extra): p.ej.
  // Potencia (W) en excitación. Una curva multi-fase por su propia escala.
  for (const ex of bloquesDeExtra(bloque)) {
    card.appendChild(chartCap(`${ex.key} por fase`, 'Magnitud complementaria del informe, por fase.'));
    card.appendChild(montarGrafica(ex.bloque));
  }

  // Tabla: la propia del bloque (la IA la transcribe COMPLETA del informe) o,
  // para curvas sin tabla, una derivada de las series (valores por TAP).
  const tabla = (bloque.tabla && bloque.tabla.filas && bloque.tabla.filas.length)
    ? bloque.tabla
    : ((bloque.grafica !== 'barra') ? tablaDeSeries(bloque) : bloque.tabla);
  const tblHtml = tablaBloque(tabla);
  if (tblHtml) card.insertAdjacentHTML('beforeend', tblHtml);

  return card;
}

/**
 * Monta todos los bloques en un contenedor (limpia antes).
 * @param {HTMLElement} cont
 * @param {object|Array} data  resultado de sanitizarBloques ({bloques}) o el arreglo
 */
export function mountBloques(cont, data) {
  if (!cont) return;
  const bloques = Array.isArray(data) ? data : (data && data.bloques) || [];
  cont.innerHTML = '';
  if (!bloques.length) {
    cont.innerHTML = '<p class="muted small">Sin bloques de análisis para esta unidad.</p>';
    return;
  }
  for (const b of bloques) cont.appendChild(renderBloque(b));
}
