// ══════════════════════════════════════════════════════════════
// PRUEBAS ELÉCTRICAS — Panel de Factor de Potencia / Tan δ (devanados)
// ──────────────────────────────────────────────────────────────
// Vista ÚNICA y CONDENSADA del tan δ de devanados (ADR-029): una sola gráfica
// con panel de filtros (año/informe · grupo de conexión · tensión de prueba ·
// devanado/sección) y dos vistas:
//   · TENDENCIA año tras año (barras): eje X = informe en el tiempo, barras por
//     sección (color por sección), la misma sección alineada entre años para leer
//     su evolución. Cada barra vs 0.5% (NETA e IEEE) y 1.0% (IEEE, servicio).
//   · COMPARAR por sección (barras): eje X = sección, barras por informe.
// El director: "todo el tan δ se condensa AQUÍ, no más gráficas de tan δ".
//
// Ambas vistas tienen render de barras propio: "tendencia" (eje temporal) y "por
// devanado" (eje X = sección, leyenda limpia por informe + criterio normativo).
// Sin estado global; el estado de filtros vive en la closure del panel. DOM puro;
// testeable el helper `devanadoDe`.
// ══════════════════════════════════════════════════════════════

import { ESTADOS, UMBRALES } from '../../domain/pruebas_electricas_semaforo.js';
import { evaluarMultiNorma, conteoPorCuerpo } from '../../domain/pruebas_electricas_multinorma.js';
import { esc, COLOR_CUERPO, citaHtml, resumenConteo } from './normas-html.js';

// Paleta EJECUTIVA / gerencial: tonos sobrios y diferenciables (azules, verdeazulados,
// pizarra, tierra apagada) — sin colores chillones, apta para reportería de dirección.
const COLORES = ['#1f3a5f', '#2c6e72', '#6d597a', '#a4694f', '#46734b', '#5d6d7e', '#7a5c4b', '#355c7d', '#4a7c59', '#8c5a6e'];
const PAL_SEC = ['#1f3a5f', '#2c6e72', '#a4694f', '#6d597a', '#46734b', '#5d6d7e', '#355c7d', '#8c5a3f', '#4a7c59', '#7a5c6e', '#2f5b66', '#9a7b46', '#566b8a', '#6b4f59'];
// Criterio del tan δ de devanados: sale del catálogo multi-norma (99 §285). NETA
// (Tabla 100.3) e IEEE (Tabla 18) piden 0.5% a 20 °C; IEEE además pone en 1.0% el
// límite para seguir en servicio.
const CRIT = UMBRALES.tand; // { guia: 0.5, limite: 1, kvAlta: 230, guiaAlta: 0.4 }
const estadoTand = (y, kvAT) => evaluarMultiNorma('tand', y, { kvAT }).consolidado;
// Desde 230 kV IEEE baja su valor normal a 0.4% (Tabla 18) y NETA sigue en 0.5%: depende
// del informe, porque un equipo móvil cambia de tensión.
const esAlta = (r) => r.kvAT != null && r.kvAT >= CRIT.kvAlta;
function lineasDe(reps) {
  const alta = reps.some(esAlta), todas = alta && reps.every(esAlta);
  return [
    [CRIT.limite, '#c0392b', `IEEE ${CRIT.limite.toFixed(1)}% · límite de servicio`],
    [CRIT.guia, '#b07d12', `${todas ? 'NETA' : 'NETA e IEEE'} ${CRIT.guia}%`],
    ...(alta ? [[CRIT.guiaAlta, '#b07d12', `IEEE ${CRIT.guiaAlta}% desde ${CRIT.kvAlta} kV`]] : [])
  ];
}
const criterioTxt = (reps) => `NETA e IEEE: ≤ ${CRIT.guia}%${reps.some(esAlta) ? ` (IEEE: ≤ ${CRIT.guiaAlta}% desde ${CRIT.kvAlta} kV)` : ''} · IEEE: ${CRIT.limite.toFixed(1)}% es el límite de servicio`;
// Tip-up: ΔFP = FP(tensión alta) − FP(tensión baja) por sección (skill factor-potencia-
// aislamiento §D + 02§3). ΔFP>+umbral = ionización en vacíos / descargas parciales →
// INVESTIGAR; ΔFP<−umbral = tip-down (humedad superficial / tierra de núcleo faltante).
// No requiere corrección de T (es una diferencia a igual temperatura). ADR-038.
// Ni NETA ATS-2025 ni IEEE C57.152 fijan este número: es práctica de campo y así se
// rotula en pantalla. No entra al veredicto.
const TIPUP_UMBRAL = 0.1;
// #5 Pendiente: una sección que SUBE sostenida se vigila aunque siga ≤ 0.5% (ADR-040).
// También es práctica, sin norma detrás.
// (#3 capacitancia: NO se compara entre informes — los esquemas de medida difieren entre
//  ensayos (combos de 2 vs 3 devanados, GST/UST) → la misma etiqueta de sección no mide lo
//  mismo y comparar pF daría falsas alarmas. Requiere extracción POR MODO. Ver lóbulo 49.)
const PEND_UMBRAL = 0.05; // % de subida de tan δ (baseline→último) que cuenta como "al alza"
const kvDe = (t) => { const m = String(t).match(/([\d.]+)\s*kV/i); return m ? parseFloat(m[1]) : null; };
const NS = 'http://www.w3.org/2000/svg';
const el = (t, a) => { const n = document.createElementNS(NS, t); for (const k in a) n.setAttribute(k, a[k]); return n; };

// Devanado al que pertenece una sección de aislamiento (1ª letra del foco tras la C).
export function devanadoDe(sec) {
  const s = String(sec).toUpperCase();
  if (s.includes('+')) return 'Combinadas';
  if (/^C?H/.test(s)) return 'AT (H)';
  if (/^C?L/.test(s)) return 'MT/BT (L)';
  if (/^C?T/.test(s)) return 'Terciario (T)';
  return 'Otras';
}

// Localización del aislamiento que mide una sección (H=AT, L=MT/BT, T=Terciario):
// CH=AT↔tierra, CHL=AT↔MT (entre devanados), CH+CHL+CHT=AT total a tierra (GST)…
// Permite traducir "qué sección está alta" en "DÓNDE está el problema" (skill 04).
const NOM_FOCO = { H: 'AT', L: 'MT/BT', T: 'Terciario' };
export function localizacionDe(sec) {
  const s = String(sec || '').toUpperCase().replace(/\s/g, '');
  if (s.includes('+')) {
    const focos = [...new Set(s.replace(/C/g, '').split('+').map((x) => x[0]).filter((c) => NOM_FOCO[c]))];
    return focos.length === 1 ? `${NOM_FOCO[focos[0]]} total a tierra (GST)` : 'conjunto de aislamientos (GST)';
  }
  const letras = s.replace(/^C/, '').split('').filter((c) => NOM_FOCO[c]);
  if (letras.length >= 2) return `${NOM_FOCO[letras[0]]} ↔ ${NOM_FOCO[letras[1]]} (entre devanados)`;
  if (letras.length === 1) return `${NOM_FOCO[letras[0]]} ↔ tierra`;
  return 'aislamiento';
}

// Causa probable + corroboración cuando una sección sale elevada (skill 04-diagnostico).
export function causaProbableDe(sec) {
  const s = String(sec || '').toUpperCase().replace(/\s/g, '');
  if (s.includes('+')) return 'aislar por modo UST para localizar el foco dentro del conjunto';
  const letras = s.replace(/^C/, '').split('').filter((c) => NOM_FOCO[c]);
  if (letras.length >= 2) return 'humedad / defecto ENTRE devanados — corroborar con IR del par y reactancia de dispersión';
  if (letras.length === 1) {
    if (letras[0] === 'H') return 'contaminación/defecto en AT a tierra o sus bujes — corroborar con FP de buje y hot-collar';
    if (letras[0] === 'L') return 'defecto localizado en MT/BT a tierra o sus bujes — corroborar con FP de buje e IR del lazo';
    return 'defecto localizado en Terciario a tierra — corroborar con IR del lazo';
  }
  return 'verificar la configuración de medida (GST/UST/GSTg)';
}

// Punto de un informe en una sección y tensión, o null. Una sección que el informe corrigió
// a 20 °C puede traer además la lectura sin corregir de otra tensión (`sinCorregir`): se
// dibuja en gris, pero no se califica ni entra a ninguna cuenta.
const puntoDe = (r, t, sec) => {
  const s = r.bloque.series.find((x) => x.nombre === t);
  return (s && s.puntos.find((p) => String(p.x) === sec && typeof p.y === 'number')) || null;
};
// Igual la de fábrica o de un ensayo anterior que el informe trae al lado de la de hoy (`deOtro`).
const GRIS_SIN_CALIFICAR = '#cbd5e1', TXT_SIN_CORREGIR = 'sin corregir a 20 °C, no se califica', TXT_DE_OTRO = 'de fábrica o de un ensayo anterior, no se califica';
const sinCalificar = (p) => (p.sinCorregir ? TXT_SIN_CORREGIR : p.deOtro ? TXT_DE_OTRO : '');
const lecturaDe = (r, t, sec) => { const p = puntoDe(r, t, sec); return p && !sinCalificar(p) ? p : null; };

const chip = (txt, on, onClick, color) => {
  const b = document.createElement('button'); b.type = 'button';
  b.className = 'pe-fase-chip' + (on ? ' is-on' : ''); b.textContent = txt;
  if (color) b.style.setProperty('--c', color);
  b.dataset.k = txt;
  b.addEventListener('click', () => onClick(b)); return b;
};

// Emblema/sello ESTILIZADO de una norma (medalla de certificación) — símbolo propio,
// no el logotipo registrado. SVG inline (sin red, sin dependencias).
function medallaNorma(color, acron) {
  const s = el('svg', { viewBox: '0 0 48 58', width: '44', height: '54', 'aria-hidden': 'true' });
  s.appendChild(el('path', { d: 'M17 39 L13 56 L24 50 L35 56 L31 39 Z', fill: color, opacity: '0.85' }));
  s.appendChild(el('circle', { cx: '24', cy: '22', r: '20', fill: '#fff', stroke: color, 'stroke-width': '2.5' }));
  s.appendChild(el('circle', { cx: '24', cy: '22', r: '15.5', fill: 'none', stroke: color, 'stroke-width': '1', opacity: '0.45' }));
  const t = el('text', { x: '24', y: '26', 'text-anchor': 'middle', 'font-size': acron.length > 4 ? '8.5' : '10.5', 'font-weight': '800', fill: color, 'font-family': 'system-ui, sans-serif' });
  t.textContent = acron; s.appendChild(t);
  return s;
}

// Análisis MULTI-NORMA de tan δ a partir de las mediciones VISIBLES (filtros activos).
// Puro y testeable: no toca el DOM, solo agrega y clasifica datos REALES (sin inventar).
// @returns {null|{M, peor, porNorma, tendencia}}
export function analizarTand(repsVis, secs, tens) {
  const M = [];
  (repsVis || []).forEach((r) => (tens || []).forEach((t) => {
    (secs || []).forEach((sec) => { const p = lecturaDe(r, t, sec); if (p) M.push({ rep: r, sec, tension: t, y: p.y, a20: !!p.a20, estado: estadoTand(p.y, r.kvAT) }); });
  }));
  if (!M.length) return null;
  const peor = M.reduce((a, b) => (b.y > a.y ? b : a));
  const porNorma = conteoPorCuerpo(M.map((m) => evaluarMultiNorma('tand', m.y, { kvAT: m.rep.kvAT })));
  const porRep = (repsVis || []).map((r) => { const ys = M.filter((m) => m.rep.id === r.id).map((m) => m.y); return ys.length ? { rep: r, max: Math.max(...ys) } : null; }).filter(Boolean);
  let tendencia = null;
  if (porRep.length >= 2) { const ini = porRep[0], fin = porRep[porRep.length - 1], d = fin.max - ini.max;
    tendencia = { ini, fin, delta: d, dir: Math.abs(d) < 0.03 ? 'estable' : d > 0 ? 'al alza' : 'a la baja' }; }
  // Tip-up por (informe × sección): ΔFP = FP(kV máx visible) − FP(kV mín visible). Solo
  // si la sección tiene ≥2 tensiones DISTINTAS con lectura. Clasifica plano/ioniza/tipdown.
  const tipups = [];
  (repsVis || []).forEach((r) => (secs || []).forEach((sec) => {
    const lect = (tens || []).map((t) => { const p = lecturaDe(r, t, sec), kv = kvDe(t);
      return (p && kv != null) ? { kv, y: p.y } : null; }).filter(Boolean);
    if (lect.length < 2) return;
    const hi = lect.reduce((a, b) => (b.kv > a.kv ? b : a)), lo = lect.reduce((a, b) => (b.kv < a.kv ? b : a));
    if (hi.kv === lo.kv) return;
    const delta = Math.round((hi.y - lo.y) * 1e4) / 1e4;
    const estado = delta > TIPUP_UMBRAL ? 'ioniza' : delta < -TIPUP_UMBRAL ? 'tipdown' : 'plano';
    tipups.push({ rep: r, sec, hi, lo, delta, estado });
  }));
  const tipResumen = tipups.length ? {
    total: tipups.length,
    planas: tipups.filter((x) => x.estado === 'plano').length,
    ioniza: tipups.filter((x) => x.estado === 'ioniza').length,
    tipdown: tipups.filter((x) => x.estado === 'tipdown').length,
    peor: tipups.reduce((a, b) => (Math.abs(b.delta) > Math.abs(a.delta) ? b : a)),
  } : null;
  // Localización del hallazgo: secciones con alguna lectura que una norma manda investigar
  // → dónde está el aislamiento elevado + causa probable (skill 04-diagnostico).
  const GUIA = CRIT.guia;
  const peorPorSec = {};
  M.filter((m) => m.estado.nivel > 0).forEach((m) => { if (!peorPorSec[m.sec] || m.y > peorPorSec[m.sec].y) peorPorSec[m.sec] = m; });
  const localizadas = Object.values(peorPorSec).sort((a, b) => b.y - a.y)
    .map((m) => ({ sec: m.sec, y: m.y, rep: m.rep, donde: localizacionDe(m.sec), causa: causaProbableDe(m.sec) }));
  // #5 Pendiente por sección: peor tan δ por informe (cronológico); subida sostenida = vigilar.
  const pendPorSec = (secs || []).map((sec) => {
    const serie = (repsVis || []).map((r) => { const ys = (tens || []).map((t) => { const p = lecturaDe(r, t, sec); return p ? p.y : null; }).filter((v) => v != null);
      return ys.length ? { rep: r, y: Math.max(...ys) } : null; }).filter(Boolean);
    if (serie.length < 2) return null;
    const ini = serie[0], fin = serie[serie.length - 1];
    return { sec, ini, fin, delta: Math.round((fin.y - ini.y) * 1e4) / 1e4 };
  }).filter(Boolean);
  const subiendo = pendPorSec.length ? pendPorSec.filter((x) => x.delta > PEND_UMBRAL).sort((a, b) => b.delta - a.delta) : null;
  // #6 Baseline: sin dato de fábrica/commissioning → el informe más antiguo es la referencia.
  const baseline = (repsVis && repsVis.length >= 2) ? repsVis[0] : null;
  return { M, peor, porNorma, tendencia, tipups, tipResumen, localizadas, guia: GUIA, subiendo, baseline };
}

// Pinta el bloque "Análisis conforme a norma" (sellos + veredicto por norma + conclusión).
function renderAnalisis(box, datos) {
  box.innerHTML = '';
  if (!datos) { box.innerHTML = '<p class="muted small">Sin mediciones para analizar con los filtros activos.</p>'; return; }
  const { M, peor, porNorma, tendencia, tipResumen, localizadas, subiendo, baseline } = datos;
  const alta = M.some((m) => esAlta(m.rep));
  const guiaTxt = `${CRIT.guia}%${alta ? ` o ${CRIT.guiaAlta}% (IEEE, desde ${CRIT.kvAlta} kV)` : ''}`;
  const card = document.createElement('div'); card.className = 'pe-analisis';
  const head = document.createElement('div'); head.className = 'pe-analisis-head';
  head.innerHTML = `<span>Análisis conforme a norma</span><span class="pe-analisis-n">${M.length} mediciones evaluadas</span>`;
  card.appendChild(head);
  const sellos = document.createElement('div'); sellos.className = 'pe-sellos';
  porNorma.forEach((n) => {
    const color = COLOR_CUERPO[n.id];
    const c = document.createElement('div'); c.className = 'pe-sello-card'; c.style.setProperty('--c', color);
    c.appendChild(medallaNorma(color, n.id));
    const res = resumenConteo(n);
    const info = document.createElement('div'); info.className = 'pe-sello-info';
    info.innerHTML =
      `<div class="pe-sello-nom">${esc(n.nombre)}</div>` +
      n.opticas.map((o) => `<div class="pe-sello-crit">${esc(o.umbral)}</div><div class="pe-sello-sub">${citaHtml(o)}</div>`).join('') +
      `<div class="pe-sello-res pe-${res.clase}">${res.html}</div>`;
    c.appendChild(info); sellos.appendChild(c);
  });
  card.appendChild(sellos);
  let nivel, frase;
  const sup = M.filter((m) => m.estado === ESTADOS.ROJO).length, band = M.filter((m) => m.estado === ESTADOS.NARANJA).length;
  const soloIEEE = band > 0 && !M.some((m) => m.y > CRIT.guia); // de 230 kV en adelante
  if (!sup && !band) { nivel = 'ok'; frase = `Todas las mediciones cumplen NETA e IEEE (≤ ${CRIT.guia}%${alta ? `; IEEE ≤ ${CRIT.guiaAlta}% desde ${CRIT.kvAlta} kV` : ''}).`; }
  else if (!sup) { nivel = 'warn';
    frase = soloIEEE
      ? `${band} medición(es) entre ${CRIT.guiaAlta}% y ${CRIT.guia}%: NETA las acepta; IEEE pide investigar desde ${CRIT.kvAlta} kV.`
      : `${band} medición(es) por encima de ${guiaTxt}: piden investigar. Siguen dentro del límite de servicio de IEEE (${CRIT.limite.toFixed(1)}%).`; }
  else { nivel = 'bad';
    frase = `${sup} medición(es) superan ${CRIT.limite.toFixed(1)}%, el límite de IEEE para seguir en servicio: aislamiento posiblemente deteriorado, requiere investigación.`; }
  const concl = document.createElement('div'); concl.className = `pe-conclusion pe-${nivel}`;
  const l1 = document.createElement('div'); l1.className = 'pe-concl-frase'; l1.textContent = frase;
  const l2 = document.createElement('div'); l2.className = 'pe-concl-meta';
  l2.textContent = `Peor medición: ${peor.y}% · ${peor.sec} · ${peor.rep.label}${peor.rep.config ? ' (' + peor.rep.config + ')' : ''} · ${peor.tension}.` +
    (tendencia ? ` Tendencia del peor caso: ${tendencia.ini.max}% (${tendencia.ini.rep.label}) → ${tendencia.fin.max}% (${tendencia.fin.rep.label}) · ${tendencia.dir}.` : '') +
    (baseline ? ` Referencia de tendencia: informe más antiguo (${baseline.label}) — sin baseline de fábrica/commissioning.` : '');
  concl.append(l1, l2); card.appendChild(concl);
  // Localización del hallazgo: traduce "qué sección está alta" en "DÓNDE" + causa probable.
  const loc = document.createElement('div'); loc.className = 'pe-analisis-loc';
  if (localizadas && localizadas.length) {
    const items = localizadas.slice(0, 5).map((x) =>
      `<li><b>${esc(x.sec)}</b> — ${esc(x.donde)} · ${x.y}%: ${esc(x.causa)}</li>`).join('');
    loc.innerHTML = `<div class="pe-loc-h">Localización del hallazgo — secciones por encima de ${guiaTxt}</div><ul>${items}</ul>`;
  } else {
    loc.innerHTML = `<div class="pe-loc-h">Localización</div><p>Ninguna sección supera ${guiaTxt}: aislamiento homogéneo entre modos, sin defecto localizado.</p>`;
  }
  card.appendChild(loc);
  // Tip-up (ΔFP): dependencia del FP con la tensión → ionización/PD (↑) o humedad/tierra (↓).
  if (tipResumen) {
    const tip = document.createElement('div'); tip.className = 'pe-analisis-extra';
    const pe = tipResumen.peor;
    const partes = [`${tipResumen.planas} planas (sano)`];
    if (tipResumen.ioniza) partes.push(`${tipResumen.ioniza} con ionización (ΔFP>+${TIPUP_UMBRAL}% → posible PD/vacíos, investigar)`);
    if (tipResumen.tipdown) partes.push(`${tipResumen.tipdown} tip-down (humedad superficial / tierra de núcleo)`);
    tip.innerHTML = `<b>Tip-up</b> (ΔFP = FP@alta − FP@baja · ${tipResumen.total} secciones): ${esc(partes.join(' · '))}. ` +
      `Peor ΔFP=${pe.delta > 0 ? '+' : ''}${pe.delta}% en ${esc(pe.sec)} (${esc(pe.rep.label)}${pe.rep.config ? ' · ' + esc(pe.rep.config) : ''}). ` +
      `<span class="muted">±${TIPUP_UMBRAL}% es práctica de campo: ni NETA ni IEEE fijan este límite.</span>`;
    card.appendChild(tip);
  }
  // #5 Pendiente por sección: la subida sostenida condena aunque el FP siga ≤ guía (skill 03§E).
  if (subiendo) {
    const pd = document.createElement('div'); pd.className = 'pe-analisis-extra';
    pd.innerHTML = subiendo.length
      ? `<b>Tendencia por sección</b>: ${subiendo.length} al alza sostenida (vigilar aunque cumplan) — ` + esc(subiendo.slice(0, 3).map((x) => `${x.sec} +${x.delta}% (${x.ini.rep.label}→${x.fin.rep.label})`).join(', ')) + `. <span class="muted">Se marca desde +${PEND_UMBRAL}%: práctica de campo, sin norma.</span>`
      : `<b>Tendencia por sección</b>: ninguna sección con ascenso sostenido (pendientes planas o a la baja).`;
    card.appendChild(pd);
  }
  // Caveat de corrección de temperatura (skill 02§2/03): NO se inventa T → se declara.
  const cav = document.createElement('div'); cav.className = 'pe-analisis-cav';
  const n20 = M.filter((m) => m.a20).length;
  cav.innerHTML = (n20 === M.length
    ? 'Valores <b>corregidos a 20 °C</b> por el propio informe: es la temperatura a la que NETA e IEEE dan sus límites. '
    : (n20
      ? `⚠️ ${n20} de ${M.length} valores vienen <b>corregidos a 20 °C</b> por el informe; los demás están <b>como se midieron</b>, sin corregir. `
      : '⚠️ Valores <b>como medidos</b>: el informe no trae el valor corregido a 20 °C. ') +
      'NETA e IEEE dan sus límites a 20 °C — un FP alto a temperatura elevada puede mejorar al corregir. Capturar T del ensayo + factor del fabricante afinaría el veredicto. ') +
    '<b>Capacitancia</b>: no se compara entre informes — los esquemas de medida difieren entre ensayos (combos de 2 vs 3 devanados, modos GST/UST), así que la misma etiqueta de sección no mide lo mismo; requiere extracción por modo para evitar falsas alarmas. Con el mismo esquema, IEEE C57.152 (p. 48) acepta hasta 5% de cambio, pide investigar entre 5% y 10%, y no devolver el equipo a servicio por encima de 10%.';
  card.appendChild(cav);
  box.appendChild(card);
}

/**
 * Monta el panel de tan δ en `cont`.
 * @param {HTMLElement} cont
 * @param {Array<{id:string,label:string,ano:(number|null),config:string,kvAT:(number|null),bloque:object}>} items
 *   Un item por INFORME que tenga bloque tan δ (prueba 'tand'); `bloque` con series
 *   (tensiones de prueba) cuyos puntos son {x: sección, y: %}.
 */
export function montarPanelTand(cont, items) {
  const reps = (Array.isArray(items) ? items : [])
    .filter((it) => it && it.bloque && (it.bloque.series || []).some((s) => (s.puntos || []).some((p) => typeof p.y === 'number')))
    .map((it) => ({ ...it }));
  if (!reps.length) { cont.innerHTML = '<p class="muted small">Aún no hay tan δ de devanados extraído para esta unidad.</p>'; return; }
  reps.forEach((r, i) => { r.color = r.color || COLORES[i % COLORES.length]; r.config = r.config || ''; });

  const tensiones = [...new Set(reps.flatMap((r) => r.bloque.series.map((s) => s.nombre)))].sort();
  const secciones = [...new Set(reps.flatMap((r) => r.bloque.series.flatMap((s) => s.puntos.map((p) => String(p.x)))))];
  const grupos = [...new Set(reps.map((r) => r.config).filter(Boolean))];
  const ORDEN_DEV = ['AT (H)', 'MT/BT (L)', 'Terciario (T)', 'Combinadas', 'Otras'];
  const seccPorDev = ORDEN_DEV.map((d) => ({ dev: d, secs: secciones.filter((s) => devanadoDe(s) === d) })).filter((g) => g.secs.length);

  const sel = { rep: new Set(reps.map((r) => r.id)), grupo: new Set(grupos), tension: new Set(tensiones), seccion: new Set(secciones) };
  // POR DEFECTO: DEVANADOS en el eje X (cada sección rotulada = precisión sobre qué
  // devanado es y contra qué, sin suponer por color) — el director lo prefiere así.
  let modo = 'seccion';

  cont.innerHTML = '';
  // ── Tarjeta de filtros ───────────────────────────────────
  const card = document.createElement('div'); card.className = 'pe-filtros';
  const head = document.createElement('div'); head.className = 'pe-filtros-head';
  head.innerHTML = '<span class="ttl"><svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5h18M6 12h12M10 19h4"/></svg>Filtros</span>';
  const reset = document.createElement('button'); reset.className = 'pe-reset'; reset.textContent = 'Restablecer';
  head.appendChild(reset); card.appendChild(head);

  const cap = Object.assign(document.createElement('p'), { className: 'muted small', style: 'margin:2px 0 8px' });
  const chartBox = document.createElement('div'); chartBox.className = 'chartbox';
  const analisisBox = document.createElement('div'); analisisBox.className = 'pe-analisis-box';

  const repsVisibles = () => reps.filter((r) => sel.rep.has(r.id) && (!grupos.length || sel.grupo.has(r.config)));
  const seccionesVis = () => secciones.filter((s) => sel.seccion.has(s));
  const tensionesVis = () => tensiones.filter((t) => sel.tension.has(t));
  const contadores = [];

  // Vista TENDENCIA año tras año (barras): eje X = informe en el tiempo.
  function svgTendencia(secs, tensList, repsVis) {
    if (!repsVis.length || !secs.length || !tensList.length) return null;
    const xs = repsVis, lines = [];
    secs.forEach((sec, sIdx) => { const color = PAL_SEC[sIdx % PAL_SEC.length];
      tensList.forEach((t, tIdx) => { const pts = [];
        xs.forEach((r, i) => { const p = puntoDe(r, t, sec); if (p) pts.push({ i, value: p.y, gris: sinCalificar(p) }); });
        if (pts.length) lines.push({ sec, tension: t, color, dash: tIdx > 0, pts });
      }); });
    if (!lines.length) return null;
    const allY = lines.flatMap((l) => l.pts.map((p) => p.value));
    const W = 920, H = 340, L = 54, R = 16, T = 24, B = 60;
    const ymax = Math.max(Math.max(...allY) * 1.12, 1.05);
    const Y = (v) => T + (1 - v / ymax) * (H - T - B);
    const n = xs.length, innerW = W - L - R, X = (i) => L + (n === 1 ? innerW / 2 : (i + 0.5) * (innerW / n));
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}` });
    for (let i = 0; i <= 4; i++) { const v = ymax * i / 4, yy = Y(v); svg.appendChild(el('line', { x1: L, y1: yy, x2: W - R, y2: yy, stroke: '#e7ebf0' }));
      const tx = el('text', { x: L - 8, y: yy + 4, fill: '#8a97a5', 'font-size': 10, 'text-anchor': 'end', 'font-family': 'IBM Plex Mono, monospace' }); tx.textContent = v.toFixed(2); svg.appendChild(tx); }
    lineasDe(repsVis).forEach(([v, c, lbl]) => { if (v <= ymax) {
      svg.appendChild(el('line', { x1: L, y1: Y(v), x2: W - R, y2: Y(v), stroke: c, 'stroke-width': 1, 'stroke-dasharray': '5 4' }));
      const tx = el('text', { x: W - R, y: Y(v) - 4, fill: c, 'font-size': 9, 'text-anchor': 'end' }); tx.textContent = lbl; svg.appendChild(tx); } });
    xs.forEach((r, i) => { const tx = el('text', { x: X(i), y: H - B + 18, fill: '#8a97a5', 'font-size': 10, 'text-anchor': 'middle', 'font-family': 'IBM Plex Mono, monospace' }); tx.textContent = r.label; svg.appendChild(tx); });
    svg.appendChild(Object.assign(el('text', { x: (L + W - R) / 2, y: H - 6, fill: '#5b6876', 'font-size': 10, 'text-anchor': 'middle' }), { textContent: 'Año / informe →' }));
    const nCombos = lines.length, slotW = innerW / Math.max(n, 1), bw = Math.min(slotW * 0.84 / Math.max(nCombos, 1), 16), y0 = Y(0);
    lines.forEach((l, k) => { l.pts.forEach((p) => {
      const cx = X(p.i) - (nCombos * bw) / 2 + (k + 0.5) * bw, yy = Y(p.value);
      const rect = el('rect', { x: cx - bw / 2, y: yy, width: Math.max(bw - 0.5, 1), height: Math.max(y0 - yy, 0), fill: p.gris ? GRIS_SIN_CALIFICAR : l.color, rx: 1 });
      if (l.dash && !p.gris) rect.setAttribute('opacity', '0.5');
      rect.appendChild(el('title', {})).textContent = `${l.sec} · ${l.tension} · ${xs[p.i].label}: ${p.value}%${p.gris ? ` — ${p.gris}` : ''}`;
      svg.appendChild(rect); }); });
    let lx = L; secs.forEach((sec, sIdx) => { if (!lines.some((l) => l.sec === sec) || lx > W - 90) return; const color = PAL_SEC[sIdx % PAL_SEC.length];
      svg.appendChild(el('rect', { x: lx, y: T - 16, width: 12, height: 4, rx: 2, fill: color }));
      const t = el('text', { x: lx + 16, y: T - 12, fill: '#5b6876', 'font-size': 9 }); t.textContent = sec; svg.appendChild(t); lx += 22 + sec.length * 6; });
    return svg;
  }

  // Vista POR DEVANADO (barras): eje X = sección de aislamiento ROTULADA, barras por
  // informe (color por INFORME, no por informe×tensión → leyenda limpia). Cada barra
  // se evalúa vs NETA e IEEE: cumple / investigar / fuera del límite de servicio. Devuelve {svg, total, sobre, guia} para que el caption cite el veredicto.
  function svgPorDevanado(secs, tensList, repsVis) {
    if (!repsVis.length || !secs.length || !tensList.length) return null;
    // Combos (informe × tensión) que aportan al menos una barra; color SIEMPRE por informe.
    const combos = [];
    repsVis.forEach((r) => tensList.forEach((t, tIdx) => {
      if (secs.some((sec) => puntoDe(r, t, sec)))
        combos.push({ rep: r, tension: t, tenue: tIdx > 0, color: r.color });
    }));
    if (!combos.length) return null;
    const allY = [];
    secs.forEach((sec) => combos.forEach((c) => { const p = puntoDe(c.rep, c.tension, sec); if (p) allY.push(p.y); }));
    if (!allY.length) return null;
    const W = 920, L = 54, R = 16, B = 60;
    // Leyenda LIMPIA por informe (un swatch por informe, envuelta en filas).
    const repsConDato = repsVis.filter((r) => combos.some((c) => c.rep.id === r.id));
    const legItems = repsConDato.map((r) => ({ color: r.color, txt: `${r.label}${r.config ? ' · ' + r.config : ''}` }));
    const legRows = []; let row = [], lx = L;
    legItems.forEach((it) => { const w = 18 + it.txt.length * 6 + 16; if (lx + w > W - R && row.length) { legRows.push(row); row = []; lx = L; } row.push({ ...it, x: lx }); lx += w; });
    if (row.length) legRows.push(row);
    const tensNote = tensList.length > 1;
    const T = legRows.length * 16 + (tensNote ? 16 : 4) + 10, H = T + 250;
    const ymax = Math.max(Math.max(...allY) * 1.12, 1.05);
    const Y = (v) => T + (1 - v / ymax) * (H - T - B);
    const n = secs.length, innerW = W - L - R, X = (i) => L + (i + 0.5) * (innerW / n);
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}` });
    // Leyenda por informe.
    legRows.forEach((r, ri) => { const y = 12 + ri * 16; r.forEach((it) => {
      svg.appendChild(el('rect', { x: it.x, y: y - 8, width: 11, height: 11, rx: 2, fill: it.color }));
      const tx = el('text', { x: it.x + 16, y: y + 1, fill: '#5b6876', 'font-size': 10 }); tx.textContent = it.txt; svg.appendChild(tx); }); });
    if (tensNote) { const ty = 12 + legRows.length * 16; const tx = el('text', { x: L, y: ty, fill: '#8a97a5', 'font-size': 9 }); tx.textContent = `Tensión de prueba — barra llena: ${tensList[0]} · barra tenue: ${tensList[1]}`; svg.appendChild(tx); }
    // Rejilla + eje Y.
    for (let i = 0; i <= 4; i++) { const v = ymax * i / 4, yy = Y(v); svg.appendChild(el('line', { x1: L, y1: yy, x2: W - R, y2: yy, stroke: '#e7ebf0' }));
      const tx = el('text', { x: L - 8, y: yy + 4, fill: '#8a97a5', 'font-size': 10, 'text-anchor': 'end', 'font-family': 'IBM Plex Mono, monospace' }); tx.textContent = v.toFixed(2); svg.appendChild(tx); }
    // Líneas de criterio normativo (rotuladas con la norma).
    lineasDe(repsVis).forEach(([v, c, lbl]) => { if (v <= ymax) {
      svg.appendChild(el('line', { x1: L, y1: Y(v), x2: W - R, y2: Y(v), stroke: c, 'stroke-width': 1, 'stroke-dasharray': '5 4' }));
      const tx = el('text', { x: W - R, y: Y(v) - 4, fill: c, 'font-size': 9, 'text-anchor': 'end' }); tx.textContent = lbl; svg.appendChild(tx); } });
    // Etiquetas de sección (eje X) + título.
    secs.forEach((sec, i) => { const tx = el('text', { x: X(i), y: H - B + 18, fill: '#5b6876', 'font-size': 10, 'text-anchor': 'middle', 'font-family': 'IBM Plex Mono, monospace' }); tx.textContent = sec; svg.appendChild(tx); });
    svg.appendChild(Object.assign(el('text', { x: (L + W - R) / 2, y: H - 6, fill: '#5b6876', 'font-size': 10, 'text-anchor': 'middle' }), { textContent: 'Sección de aislamiento (devanado vs devanado) →' }));
    // Barras (agrupadas por sección) + veredicto normativo por barra.
    const slotW = innerW / Math.max(n, 1), nb = combos.length, bw = Math.min(slotW * 0.82 / Math.max(nb, 1), 18), y0 = Y(0);
    let total = 0, sobre = 0, enGuia = 0, grises = 0, deOtro = 0;
    secs.forEach((sec, i) => { combos.forEach((c, k) => {
      const p = puntoDe(c.rep, c.tension, sec);
      if (!p) return;
      const gris = sinCalificar(p);
      if (p.sinCorregir) grises++; else if (gris) deOtro++; else total++;
      const e = gris ? ESTADOS.NEUTRAL : estadoTand(p.y, c.rep.kvAT), over = e === ESTADOS.ROJO, warn = e === ESTADOS.NARANJA; if (over) sobre++; else if (warn) enGuia++;
      const cx = X(i) - (nb * bw) / 2 + (k + 0.5) * bw, yy = Y(p.y);
      const rect = el('rect', { x: cx - bw / 2, y: yy, width: Math.max(bw - 1, 1), height: Math.max(y0 - yy, 0), fill: over ? '#c0392b' : gris ? GRIS_SIN_CALIFICAR : c.color, rx: 1 });
      if (c.tenue) rect.setAttribute('opacity', '0.55');
      if (over) { rect.setAttribute('stroke', '#7f1d1d'); rect.setAttribute('stroke-width', '1'); }
      const estado = gris || (over ? 'supera 1.0%, límite de servicio (IEEE)' : warn ? (p.y > CRIT.guia ? 'investigar: supera 0.5% (NETA e IEEE)' : 'investigar: supera 0.4% desde 230 kV (IEEE)') : 'cumple NETA e IEEE');
      rect.appendChild(el('title', {})).textContent = `${sec} · ${c.rep.label}${c.rep.config ? ' · ' + c.rep.config : ''} · ${c.tension}: ${p.y}% — ${estado}`;
      svg.appendChild(rect); }); });
    return { svg, total, sobre, guia: enGuia, grises, deOtro };
  }

  // Vista TIP-UP (barras con signo): eje X = sección, barra por informe = ΔFP (FP@alta −
  // FP@baja). Color por ESTADO (el signo es la señal): rojo = ionización/PD (ΔFP>+umbral),
  // verde-azulado = tip-down (ΔFP<−umbral), gris = plano. Línea cero + guías ±umbral.
  function svgTipUp(tipups, secsAll, repsVis) {
    const tps = (tipups || []).filter((x) => secsAll.includes(x.sec));
    if (!tps.length) return null;
    const secs = secsAll.filter((s) => tps.some((x) => x.sec === s));
    const reps = repsVis.filter((r) => tps.some((x) => x.rep.id === r.id));
    const W = 920, L = 54, R = 16, T = 30, B = 60, H = T + 250;
    const ymax = Math.max(...tps.map((x) => Math.abs(x.delta)), TIPUP_UMBRAL * 2) * 1.15;
    const Y = (v) => T + (1 - (v + ymax) / (2 * ymax)) * (H - T - B);
    const n = secs.length, innerW = W - L - R, X = (i) => L + (i + 0.5) * (innerW / n);
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}` });
    const COL = { ioniza: '#c0392b', tipdown: '#2c6e72', plano: '#94a3b8' };
    // Leyenda por estado.
    let lx = L; [['ioniza', `ionización (ΔFP>+${TIPUP_UMBRAL}%)`], ['tipdown', `tip-down (ΔFP<−${TIPUP_UMBRAL}%)`], ['plano', 'plano (sano)']]
      .forEach(([k, t]) => { svg.appendChild(el('rect', { x: lx, y: 6, width: 11, height: 11, rx: 2, fill: COL[k] }));
        const tx = el('text', { x: lx + 16, y: 15, fill: '#5b6876', 'font-size': 10 }); tx.textContent = t; svg.appendChild(tx); lx += 32 + t.length * 6; });
    // Eje Y (−ymax · 0 · +ymax) con la línea cero marcada.
    [-ymax, 0, ymax].forEach((v) => { const yy = Y(v); svg.appendChild(el('line', { x1: L, y1: yy, x2: W - R, y2: yy, stroke: v === 0 ? '#cbd5e1' : '#eef2f6', 'stroke-width': v === 0 ? 1.5 : 1 }));
      const tx = el('text', { x: L - 8, y: yy + 4, fill: '#8a97a5', 'font-size': 10, 'text-anchor': 'end', 'font-family': 'IBM Plex Mono, monospace' }); tx.textContent = (v > 0 ? '+' : '') + v.toFixed(2); svg.appendChild(tx); });
    // Guías ±umbral.
    [TIPUP_UMBRAL, -TIPUP_UMBRAL].forEach((v) => svg.appendChild(el('line', { x1: L, y1: Y(v), x2: W - R, y2: Y(v), stroke: '#b07d12', 'stroke-width': 1, 'stroke-dasharray': '5 4' })));
    svg.appendChild(Object.assign(el('text', { x: W - R, y: Y(TIPUP_UMBRAL) - 4, fill: '#b07d12', 'font-size': 9, 'text-anchor': 'end' }), { textContent: `±${TIPUP_UMBRAL}% · práctica, sin norma` }));
    // Etiquetas X + título.
    secs.forEach((sec, i) => { const tx = el('text', { x: X(i), y: H - B + 18, fill: '#5b6876', 'font-size': 10, 'text-anchor': 'middle', 'font-family': 'IBM Plex Mono, monospace' }); tx.textContent = sec; svg.appendChild(tx); });
    svg.appendChild(Object.assign(el('text', { x: (L + W - R) / 2, y: H - 6, fill: '#5b6876', 'font-size': 10, 'text-anchor': 'middle' }), { textContent: 'Sección — ΔFP = FP@alta − FP@baja (signo = señal) →' }));
    // Barras con signo (desde la línea cero).
    const slotW = innerW / Math.max(n, 1), nb = Math.max(reps.length, 1), bw = Math.min(slotW * 0.8 / nb, 18), y0 = Y(0);
    secs.forEach((sec, i) => { reps.forEach((r, k) => {
      const tp = tps.find((x) => x.sec === sec && x.rep.id === r.id); if (!tp) return;
      const cx = X(i) - (nb * bw) / 2 + (k + 0.5) * bw, yy = Y(tp.delta);
      const rect = el('rect', { x: cx - bw / 2, y: Math.min(yy, y0), width: Math.max(bw - 1, 1), height: Math.max(Math.abs(yy - y0), 1), fill: COL[tp.estado], rx: 1 });
      const dx = tp.estado === 'ioniza' ? 'posible ionización/PD' : tp.estado === 'tipdown' ? 'tip-down (humedad/tierra núcleo)' : 'plano (sano)';
      rect.appendChild(el('title', {})).textContent = `${sec} · ${r.label}${r.config ? ' · ' + r.config : ''}: ΔFP=${tp.delta > 0 ? '+' : ''}${tp.delta}% (${tp.hi.y}%@${tp.hi.kv}kV − ${tp.lo.y}%@${tp.lo.kv}kV) — ${dx}`;
      svg.appendChild(rect); }); });
    return svg;
  }

  const pintar = () => {
    chartBox.innerHTML = '';
    const repsVis = repsVisibles(), secs = seccionesVis(), tens = tensionesVis();
    const datos = analizarTand(repsVis, secs, tens);
    let svg = null;
    if (modo === 'tendencia') {
      svg = svgTendencia(secs, tens, repsVis);
      cap.textContent = `Tendencia año tras año: eje X = informe (en el tiempo), BARRAS por sección (color por sección) — la misma sección queda alineada entre años para leer su evolución. ${tens.length > 1 ? 'Tensión: barra llena = ' + tens[0] + ', tenue = ' + tens[1] + '. ' : ''}${criterioTxt(repsVis)}.`;
    } else if (modo === 'tipup') {
      svg = datos && svgTipUp(datos.tipups, secs, repsVis);
      cap.textContent = `Tip-up (ΔFP = FP@tensión alta − FP@baja por sección): mide la dependencia del FP con la tensión. ΔFP≈0 plano (sano); ΔFP>+${TIPUP_UMBRAL}% posible ionización en vacíos / descargas parciales (INVESTIGAR); ΔFP<−${TIPUP_UMBRAL}% tip-down (humedad superficial o tierra de núcleo faltante). No requiere corrección de temperatura (es diferencia a igual T). ±${TIPUP_UMBRAL}% es práctica de campo, no lo fija NETA ni IEEE. Requiere ≥2 tensiones por sección.`;
    } else {
      const r = svgPorDevanado(secs, tens, repsVis);
      svg = r && r.svg;
      if (r) {
        const ok = r.total - r.sobre - r.guia;
        const partes = [`${ok}/${r.total} cumplen`];
        if (r.guia) partes.push(`${r.guia} por investigar`);
        if (r.sobre) partes.push(`${r.sobre} fuera del límite de servicio (> ${CRIT.limite.toFixed(1)}%, en rojo)`);
        cap.textContent = `Por devanado: eje X = sección de aislamiento ROTULADA (precisión de qué devanado es y contra qué); barras por informe (color por informe, ver leyenda${tens.length > 1 ? ' · 2 tensiones: llena/tenue' : ''}). ${criterioTxt(repsVis)}. Veredicto: ${partes.join(' · ')}.${r.grises ? ` En gris, ${r.grises} lectura(s) ${TXT_SIN_CORREGIR}: el informe ya trae esa sección corregida a otra tensión.` : ''}${r.deOtro ? ` En gris, ${r.deOtro} lectura(s) ${TXT_DE_OTRO}.` : ''}`;
      }
    }
    if (svg) chartBox.appendChild(svg);
    else chartBox.innerHTML = `<p class="muted small">${modo === 'tipup' ? 'Sin tip-up para los filtros activos (se necesitan ≥2 tensiones de prueba por sección).' : 'Sin datos para los filtros activos.'}</p>`;
    renderAnalisis(analisisBox, datos);
    contadores.forEach((fn) => fn());
  };

  function grupoFiltro(label, gitems, setSel, opts = {}) {
    const g = document.createElement('div'); g.className = 'pe-fgrupo';
    const cab = document.createElement('div'); cab.className = 'pe-fgrupo-cab';
    cab.appendChild(Object.assign(document.createElement('span'), { className: 'pe-fgrupo-lbl', textContent: label }));
    const meta = document.createElement('div'); meta.className = 'pe-fgrupo-meta';
    const cnt = Object.assign(document.createElement('span'), { className: 'pe-fgrupo-cnt' });
    const todos = Object.assign(document.createElement('button'), { className: 'pe-fgrupo-todos', textContent: 'todos' });
    meta.append(cnt, todos); cab.appendChild(meta); g.appendChild(cab);
    const chipsWrap = document.createElement('div');
    const btns = new Map();
    const all = () => (opts.keys || gitems.map((it) => it.key ?? it));
    const onToggle = (key, btn) => { if (setSel.has(key)) { if (setSel.size > 1) setSel.delete(key); } else setSel.add(key); btn.classList.toggle('is-on', setSel.has(key)); pintar(); };
    if (opts.sub) {
      chipsWrap.className = 'pe-subsec';
      for (const sub of opts.sub) { const row = document.createElement('div'); row.className = 'pe-subsec-row';
        row.appendChild(Object.assign(document.createElement('span'), { className: 'pe-subsec-lbl', textContent: sub.dev }));
        sub.secs.forEach((s) => { const b = chip(s, setSel.has(s), (btn) => onToggle(s, btn)); btns.set(s, b); row.appendChild(b); });
        chipsWrap.appendChild(row); }
    } else {
      chipsWrap.className = 'pe-fgrupo-chips';
      if (opts.todosChip) { const tb = chip(opts.todosChip, setSel.size === all().length, () => { all().forEach((k) => setSel.add(k)); btns.forEach((b, k) => b.classList.toggle('is-on', setSel.has(k))); pintar(); });
        tb.style.fontWeight = '700'; tb.dataset.todos = '1'; chipsWrap.appendChild(tb); contadores.push(() => tb.classList.toggle('is-on', setSel.size === all().length)); }
      gitems.forEach((it) => { const key = it.key ?? it; const b = chip(it.label ?? it, setSel.has(key), (btn) => onToggle(key, btn), it.color); btns.set(key, b); chipsWrap.appendChild(b); });
    }
    g.appendChild(chipsWrap);
    todos.addEventListener('click', () => { const A = all(); const full = setSel.size === A.length; setSel.clear(); if (!full) A.forEach((k) => setSel.add(k)); else setSel.add(A[A.length - 1]); btns.forEach((b, k) => b.classList.toggle('is-on', setSel.has(k))); pintar(); });
    contadores.push(() => { cnt.textContent = `${setSel.size}/${all().length}`; });
    card.appendChild(g);
    return btns;
  }

  const bRep = grupoFiltro('Año / informe', reps.map((r) => ({ key: r.id, label: `${r.label}${r.config ? ' · ' + r.config : ''}`, color: r.color })), sel.rep, { keys: reps.map((r) => r.id), todosChip: 'Todos los años' });
  const bGr = grupos.length ? grupoFiltro('Grupo de conexión', grupos, sel.grupo, { keys: grupos }) : new Map();
  const bTen = grupoFiltro('Tensión de prueba', tensiones, sel.tension, { keys: tensiones });
  const bSec = grupoFiltro('Devanado / sección', null, sel.seccion, { sub: seccPorDev, keys: secciones });

  reset.addEventListener('click', () => {
    sel.rep = new Set(reps.map((r) => r.id)); sel.grupo = new Set(grupos); sel.tension = new Set(tensiones); sel.seccion = new Set(secciones);
    bRep.forEach((b, k) => b.classList.toggle('is-on', sel.rep.has(k)));
    bGr.forEach((b, k) => b.classList.toggle('is-on', sel.grupo.has(k)));
    bTen.forEach((b, k) => b.classList.toggle('is-on', sel.tension.has(k)));
    bSec.forEach((b, k) => b.classList.toggle('is-on', sel.seccion.has(k)));
    pintar();
  });

  // ── Toggle de vista ──────────────────────────────────────
  const vistaBar = document.createElement('div'); vistaBar.className = 'pe-fase-chips'; vistaBar.style.cssText = 'display:flex;gap:6px;align-items:center;margin:0 0 6px';
  vistaBar.appendChild(Object.assign(document.createElement('span'), { textContent: 'Vista:', style: 'font-size:12px;font-weight:600;color:#475569;margin-right:4px' }));
  const mkVista = (key, txt) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'pe-fase-chip' + (modo === key ? ' is-on' : ''); b.textContent = txt;
    b.addEventListener('click', () => { modo = key; [...vistaBar.querySelectorAll('.pe-fase-chip')].forEach((x) => x.classList.remove('is-on')); b.classList.add('is-on'); pintar(); }); return b; };
  vistaBar.append(mkVista('seccion', 'Por devanado (secciones en X)'), mkVista('tendencia', 'Tendencia (años en X)'), mkVista('tipup', 'Tip-up (ΔFP 10−2 kV)'));

  cont.appendChild(card);
  cont.appendChild(vistaBar);
  cont.appendChild(cap);
  cont.appendChild(chartBox);
  cont.appendChild(analisisBox);
  pintar();
}
