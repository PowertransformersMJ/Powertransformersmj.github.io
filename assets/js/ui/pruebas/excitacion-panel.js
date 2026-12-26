// ══════════════════════════════════════════════════════════════
// PRUEBAS ELÉCTRICAS — Panel de Corriente de Excitación
// ──────────────────────────────────────────────────────────────
// Vista ÚNICA y CONDENSADA de la corriente de excitación (espejo del panel
// tan δ, ADR-029). Un informe puede traer VARIOS bloques de excitación medidos
// a distinto NIVEL DE TENSIÓN (devanado + tensión de prueba: AT·66 kV, AT·10 kV,
// MT·34.5 kV) — cada nivel se evalúa con el MISMO criterio, separado por norma:
//   · NETA ATS-2025 §7.2.2.D.6: patrón de dos corrientes similares y una menor.
//   · IEEE C57.152-2013 §7.2.11.1.1: investigar si las externas difieren más de 10%.
//
// Panel de filtros (año/informe · grupo de conexión · NIVEL DE TENSIÓN · fase) y
// tres vistas:
//   · PATRÓN DE FASES (eje X = fase A/B/C): barras por informe — muestra la forma
//     del patrón (en 3 columnas, HLH) y deja comparar informes.
//   · TENDENCIA año tras año (eje X = informe): barras por fase — la misma fase
//     alineada entre años detecta deriva de UNA fase (espira) vs subida UNIFORME
//     (magnetismo residual / núcleo).
//   · POR NIVEL DE TENSIÓN (eje X = nivel): Δ entre externas vs 10% (IEEE).
//
// Sin estado global; el estado de filtros vive en la closure. DOM puro. Helpers
// puros y testeables: `nivelDe`, `evaluarPatron`, `analizarExcitacion`.
// El criterio se REUTILIZA del catálogo multi-norma (misma fuente de verdad que la
// tarjeta de calificación) — no se duplica ningún umbral (99 §285).
// ══════════════════════════════════════════════════════════════

import { faseDe, kvDevanado } from '../../domain/pruebas_electricas_rotulos.js';
import { gruposDeFases } from '../../domain/pruebas_electricas_fases.js';
import { ESTADOS, UMBRALES } from '../../domain/pruebas_electricas_semaforo.js';
import {
  evaluarMultiNorma, segmentarPorCuerpo, conteoPorCuerpo, deltaExternas, formaExcitacion
} from '../../domain/pruebas_electricas_multinorma.js';
import { esc, COLOR_CUERPO, insigniaCuerpo, citaHtml, resumenConteo } from './normas-html.js';

const LIMITE = UMBRALES.excitacion.limite; // % entre fases externas (IEEE)
const LINEA_LIMITE = `IEEE ${LIMITE}% · investigar por encima`;

// Paleta EJECUTIVA / gerencial (igual que el panel tan δ).
const COLORES = ['#1f3a5f', '#2c6e72', '#6d597a', '#a4694f', '#46734b', '#5d6d7e', '#7a5c4b', '#355c7d', '#4a7c59', '#8c5a6e'];
// Color por FASE (estable entre vistas): A / B (central) / C.
const COL_FASE = { A: '#1f3a5f', B: '#a4694f', C: '#2c6e72' };

const ORDEN_FASE = ['A', 'B', 'C'];
const num = (v) => (typeof v === 'number' && isFinite(v) ? v : (v != null && v !== '' && isFinite(Number(v)) ? Number(v) : null));
const round = (v, d = 2) => { const f = 10 ** d; return Math.round(v * f) / f; };
const NS = 'http://www.w3.org/2000/svg';
const el = (t, a) => { const n = document.createElementNS(NS, t); for (const k in a) n.setAttribute(k, a[k]); return n; };

// ── Helpers de dominio (puros, testeables) ───────────────────────

// Nivel de tensión de un bloque de excitación = DEVANADO + su tensión NOMINAL.
// OJO: el "kV" del título es ambiguo — a veces es la tensión de PRUEBA (excitación
// aplicada, típico 10 kV) y a veces la NOMINAL del devanado. La nominal es la de la
// PLACA del informe (`kvs`); 66 y 110 agrupan las del equipo móvil (63.5 va con 66). Sin
// placa, el DEVANADO + el GRUPO VECTORIAL (config): trafo móvil 110/34.5/13.8 (estrella)
// ó 66/34.5/13.8 (delta). El kV ≤ ~20 del título se interpreta como tensión de ensayo
// (condición), no como identidad del nivel.
// "AT por TAP - 66 kV" + delta    → { dev:'AT', kv:66,   testKv:null, label:'AT · 66 kV' }
// "AT por TAP - 10 kV" + estrella → { dev:'AT', kv:110,  testKv:10,   label:'AT · 110 kV' }
// "MT por TAP - 34.5 kV"          → { dev:'MT', kv:34.5, testKv:null, label:'MT · 34.5 kV' }
export function nivelDe(titulo, config, kvs) {
  const t = String(titulo || '');
  const md = t.match(/\b(AT|MT|BT|terciario|terc)\b/i);
  let dev = md ? md[1].toUpperCase() : 'AT';
  if (/^TERC/.test(dev)) dev = 'Terciario';
  const mk = t.match(/([\d.]+)\s*kV/i);
  const tituloKv = mk ? parseFloat(mk[1]) : null;
  const esDelta = /delta/i.test(config || '');
  const esEstrella = /estrella|wye|star/i.test(config || '');
  const esEnsayo = tituloKv != null && tituloKv <= 20; // 10 kV ⇒ tensión de prueba
  let kv = null, testKv = esEnsayo ? tituloKv : null;
  if (dev === 'AT') kv = esDelta ? 66 : esEstrella ? 110 : (esEnsayo ? null : tituloKv);
  else if (dev === 'MT') kv = esEnsayo ? 34.5 : (tituloKv ?? 34.5);
  else if (dev === 'BT' || dev === 'Terciario') kv = esEnsayo ? 13.8 : (tituloKv ?? 13.8);
  else kv = esEnsayo ? null : tituloKv;
  if (Array.isArray(kvs) && kvs.length) {
    const p = kvDevanado(dev === 'Terciario' ? 'BT' : dev, kvs);
    kv = p == null ? (esEnsayo ? null : tituloKv) : ([66, 110].find((c) => Math.abs(p - c) / c <= 0.05) ?? p);
  }
  return { dev, kv, testKv, label: kv != null ? `${dev} · ${kv} kV` : dev };
}

// Fase A/B/C de una serie. Los rótulos que no la nombran con esa letra (H1-H0, 1U-1N, R)
// los lee el mismo intérprete que usa el veredicto.
const letraFase = (nombre) => (String(nombre).match(/\b([ABC])\b/) || [])[1] || faseDe(nombre) || (String(nombre).match(/Fase\s*([A-Z])/i) || [])[1];

// Con UNA sola toma medida, el informe pone las fases en el eje («A (1N-1U)») y una serie
// «I excitación»: se pasa a una serie por fase, que es como lee este panel. La toma sale
// del título («… — TAP 08»).
export function seriesPorFase(bloque) {
  if (new Set((bloque.series || []).map((s) => letraFase(s.nombre)).filter(Boolean)).size > 1) return bloque;
  const grupos = gruposDeFases(bloque).map((g) => ({ x: g.x, fases: g.fases.filter((f) => ORDEN_FASE.includes(f.fase)) })).filter((g) => g.fases.length > 1);
  if (!grupos.length) return bloque;
  const delTitulo = (String(bloque.titulo || '').match(/\b(?:TAP|toma|posici[oó]n)\s*[:#]?\s*(\d+\w?)\b/i) || [])[1] || '1';
  const tomas = grupos.map((g) => (grupos.length > 1 ? String(g.x) : delTitulo));
  const toma = (i) => (tomas.indexOf(tomas[i]) === i ? tomas[i] : `${tomas[i]} (${i + 1})`); // dos grupos con igual rótulo no se promedian
  const puntos = (letra) => grupos.flatMap((g, i) => g.fases.filter((f) => f.fase === letra).map((f) => ({ ...f.punto, x: toma(i) })));
  return { ...bloque, series: ORDEN_FASE.map((letra) => ({ nombre: `Fase ${letra}`, puntos: puntos(letra) })).filter((s) => s.puntos.length) };
}

// Lecturas {A,B,C} (mA) de un bloque de excitación para un TAP dado (o agregadas:
// promedio por fase si el bloque tiene varias posiciones de TAP). Las series son
// "Fase A/B/C"; los puntos {x:TAP, y:mA}.
export function fasesDe(bloque, tap) {
  const out = {};
  (bloque.series || []).forEach((s) => {
    const letra = letraFase(s.nombre);
    if (!letra) return;
    const pts = (s.puntos || []).filter((p) => num(p.y) != null && (tap == null || String(p.x) === String(tap)));
    if (!pts.length) return;
    out[letra.toUpperCase()] = pts.reduce((a, p) => a + num(p.y), 0) / pts.length;
  });
  return out;
}

// Pérdidas (W) {A,B,C} de un bloque de excitación para un TAP dado. La potencia
// vive en el `extra` de cada punto (clave "P (W)" en los informes reales; se
// aceptan variantes). I_exc = I_magnetizante + I_pérdidas (histéresis + Foucault):
// la potencia es la COMPONENTE resistiva del ensayo — sin umbral duro propio, se
// juzga por COMPARACIÓN (vs fábrica / ensayos previos / fases hermanas), igual que
// la corriente (skill 01-teoria / 03-criterios). Devuelve {} si el informe no la trae.
const KEYS_W = ['P (W)', 'P(W)', 'P (w)', 'Pérdidas (W)', 'Perdidas (W)', 'W', 'Pérdidas', 'Perdidas'];
function wattDe(extra) {
  if (!extra) return null;
  for (const k of KEYS_W) { if (extra[k] != null && num(extra[k]) != null) return num(extra[k]); }
  const hit = Object.keys(extra).find((k) => /\bW\b|p[eé]rdid/i.test(k) && num(extra[k]) != null);
  return hit ? num(extra[hit]) : null;
}
export function perdidasDe(bloque, tap) {
  const out = {};
  (bloque.series || []).forEach((s) => {
    const letra = letraFase(s.nombre);
    if (!letra) return;
    const ws = (s.puntos || [])
      .filter((p) => (tap == null || String(p.x) === String(tap)))
      .map((p) => wattDe(p.extra)).filter((w) => w != null);
    if (ws.length) out[letra.toUpperCase()] = ws.reduce((a, w) => a + w, 0) / ws.length;
  });
  return out;
}

// TAPs distintos presentes en un bloque de excitación (ordenados numéricamente).
export function tapsDe(bloque) {
  const set = new Set();
  (bloque.series || []).forEach((s) => (s.puntos || []).forEach((p) => { if (num(p.y) != null) set.add(String(p.x)); }));
  return [...set].sort((a, b) => (num(a) ?? 0) - (num(b) ?? 0));
}

// Evalúa el patrón de un trío de fases (mA). Externas = A y C (columnas laterales);
// central = B. En un núcleo de 3 columnas lo esperado es HLH: externas similares y la
// central MENOR (NETA p. 50, IEEE p. 39), sea cual sea la conexión — en la unidad
// 450108 se cumple en estrella y en delta. Otra forma (LHL, tres similares) no es una
// falla: pide confirmar el tipo de núcleo y cómo se conectó el ensayo.
// El veredicto lo da el MISMO motor de la tarjeta de calificación.
// @returns {null|{A,B,C,deltaExt,ratioCentral,corrMax,admisible,externasSimilares,patron,formaOk,mn,ok,estado,faseAlta}}
export function evaluarPatron(fases) {
  const A = num(fases && fases.A), B = num(fases && fases.B), C = num(fases && fases.C);
  if (A == null || B == null || C == null) return null;
  const promExt = (A + C) / 2;
  const deltaExt = round(deltaExternas({ A, C }) ?? 0);
  const ratioCentral = promExt ? B / promExt * 100 : 0;
  const forma = formaExcitacion({ A, B, C });
  const mn = evaluarMultiNorma('excitacion', deltaExt, { forma });
  const externasSimilares = deltaExt <= LIMITE;
  const formaOk = forma === 'HLH';
  const ok = mn.consolidado === ESTADOS.VERDE;
  return {
    A, B, C, deltaExt, ratioCentral: round(ratioCentral), corrMax: round(Math.max(A, B, C)),
    admisible: LIMITE, externasSimilares, patron: forma === 'similares' ? 'plano' : forma, formaOk, mn, ok,
    estado: ok ? 'ok' : !externasSimilares ? 'roto' : forma === 'LHL' ? 'atipico' : 'plano',
    faseAlta: A >= C ? 'A' : 'C', // externa más alta (candidata a espira si rompe)
  };
}

// Peor de dos tomas: primero el veredicto, después la diferencia entre externas.
export const esPeor = (a, b) => (a.mn.consolidado.nivel - b.mn.consolidado.nivel || a.deltaExt - b.deltaExt) > 0;

// Causa probable + corroboración para un patrón evaluado (skill 04-diagnostico).
export function causaPatron(ev, tendNivel) {
  if (!ev) return '';
  if (!ev.externasSimilares) {
    return `externas ${ev.faseAlta === 'A' ? 'A>C' : 'C>A'} desbalanceadas (Δ=${ev.deltaExt}%): posible espira en cortocircuito en la fase alta — corroborar con relación (TTR) y resistencia de devanados; defecto de núcleo si la TTR está OK`;
  }
  if (ev.patron === 'LHL') return 'la fase central es la MAYOR: no es el patrón típico de 3 columnas — confirmar el tipo de núcleo y la conexión del ensayo (neutro, tercer terminal a tierra; IEEE C57.152 p. 39)';
  if (!ev.formaOk) return 'la central NO se distingue de las externas: en 3 columnas debería ser la menor — confirmar el tipo de núcleo y la conexión del ensayo, y desmagnetizar antes de repetir (IEEE C57.152 p. 34 y 39)';
  if (tendNivel && tendNivel.uniforme) return 'las 3 fases suben uniformemente vs baseline: probable magnetismo residual (desmagnetizar y repetir) o cambio global de núcleo';
  if (tendNivel && tendNivel.unaFase) return `solo ${tendNivel.unaFase} se aparta del baseline: vigilar esa fase — cruzar con TTR y R de devanados`;
  return 'externas similares y central menor: patrón esperado';
}

// Qué dice el cambio entre el informe más antiguo y el último, por fase. Una bajada
// de las tres también es un cambio: antes salía como «estable».
export function lecturaCambio(t) {
  if (t.uniforme) return 'las 3 fases suben parejo (posible magnetismo residual)';
  if (t.unaFase) return `solo ${t.unaFase} se aparta (vigilar esa fase)`;
  const d = [['A', t.dA], ['B', t.dB], ['C', t.dC]].filter(([, v]) => v != null);
  const fuera = d.filter(([, v]) => Math.abs(v) > 15);
  if (!fuera.length) return 'estable';
  if (fuera.length === 3 && fuera.every(([, v]) => v < 0)) return 'las 3 fases bajan: confirmar que se midió con la misma tensión y en la misma toma';
  return `cambian ${fuera.map(([f]) => f).join(', ')}: comparar con la misma tensión y toma, y vigilar`;
}

// Análisis MULTI-NORMA de la excitación a partir de las mediciones VISIBLES.
// `medsVis` = [{ rep, nivel, tap, fases:{A,B,C}, ev }]. Puro, no toca el DOM.
export function analizarExcitacion(medsVis) {
  const M = (medsVis || []).filter((m) => m.ev);
  if (!M.length) return null;
  const peor = M.reduce((a, b) => (b.ev.deltaExt > a.ev.deltaExt ? b : a));
  const porNorma = conteoPorCuerpo(M.map((m) => m.ev.mn));
  // Tendencia por nivel: corriente media por fase del baseline (informe + antiguo) al último.
  const niveles = [...new Set(M.map((m) => m.nivel))];
  const tendencias = niveles.map((nivel) => {
    const serie = M.filter((m) => m.nivel === nivel);
    const porRep = [...new Map(serie.map((m) => [m.rep.id, m])).values()];
    if (porRep.length < 2) return { nivel, n: porRep.length };
    // El cambio se mide con las corrientes de cada informe, no con la toma del peor caso.
    const ini = porRep[0].fases || porRep[0].ev, fin = porRep[porRep.length - 1].fases || porRep[porRep.length - 1].ev;
    // 15% y 10% son práctica de campo (ni NETA ni IEEE dan un número para el cambio
    // entre ensayos): orientan el comentario, no califican.
    const camb = (a, b) => (a ? round((b - a) / a * 100) : null);
    const dA = camb(ini.A, fin.A), dB = camb(ini.B, fin.B), dC = camb(ini.C, fin.C);
    const cambios = [dA, dB, dC].filter((v) => v != null);
    const todasSuben = cambios.length === 3 && cambios.every((v) => v > 15);
    const uniforme = todasSuben && (Math.max(...cambios) - Math.min(...cambios) <= 10);
    const fuera = [['A', dA], ['B', dB], ['C', dC]].filter(([, v]) => v != null && Math.abs(v) > 15);
    const unaFase = fuera.length === 1 ? fuera[0][0] : null;
    // Pérdidas totales (W) del trío por informe (componente resistiva). null si ese
    // informe NO trae W — así no se compara contra 0 (evita falso Δ -100%).
    const wTot = (m) => { const fs = ORDEN_FASE.filter((f) => m.wfases && m.wfases[f] != null); return fs.length ? round(fs.reduce((a, f) => a + m.wfases[f], 0), 2) : null; };
    const wIni = wTot(porRep[0]), wFin = wTot(porRep[porRep.length - 1]);
    const dW = (wIni != null && wFin != null) ? camb(wIni, wFin) : null;
    const hayW = wIni != null && wFin != null;
    return { nivel, n: porRep.length, iniRep: porRep[0].rep, finRep: porRep[porRep.length - 1].rep, dA, dB, dC, uniforme, unaFase, todasSuben, wIni, wFin, dW, hayW };
  });
  // Localización del hallazgo: mediciones con patrón no-OK → causa probable.
  const hallazgos = M.filter((m) => !m.ev.ok)
    .sort((a, b) => b.ev.deltaExt - a.ev.deltaExt)
    .map((m) => ({ ...m, tend: tendencias.find((t) => t.nivel === m.nivel), causa: causaPatron(m.ev, tendencias.find((t) => t.nivel === m.nivel)) }));
  const baseline = niveles.map((nivel) => {
    const reps = [...new Map(M.filter((m) => m.nivel === nivel).map((m) => [m.rep.id, m.rep])).values()];
    return reps.length >= 2 ? { nivel, rep: reps[0] } : null;
  }).filter(Boolean);
  return { M, peor, porNorma, tendencias, hallazgos, baseline, niveles };
}

// ── UI ───────────────────────────────────────────────────────────

const chip = (txt, on, onClick, color) => {
  const b = document.createElement('button'); b.type = 'button';
  b.className = 'pe-fase-chip' + (on ? ' is-on' : ''); b.textContent = txt;
  if (color) b.style.setProperty('--c', color);
  b.dataset.k = txt;
  b.addEventListener('click', () => onClick(b)); return b;
};

function medallaNorma(color, acron) {
  const s = el('svg', { viewBox: '0 0 48 58', width: '44', height: '54', 'aria-hidden': 'true' });
  s.appendChild(el('path', { d: 'M17 39 L13 56 L24 50 L35 56 L31 39 Z', fill: color, opacity: '0.85' }));
  s.appendChild(el('circle', { cx: '24', cy: '22', r: '20', fill: '#fff', stroke: color, 'stroke-width': '2.5' }));
  s.appendChild(el('circle', { cx: '24', cy: '22', r: '15.5', fill: 'none', stroke: color, 'stroke-width': '1', opacity: '0.45' }));
  const t = el('text', { x: '24', y: '26', 'text-anchor': 'middle', 'font-size': acron.length > 4 ? '8.5' : '10.5', 'font-weight': '800', fill: color, 'font-family': 'system-ui, sans-serif' });
  t.textContent = acron; s.appendChild(t);
  return s;
}

function renderAnalisis(box, datos) {
  box.innerHTML = '';
  if (!datos) { box.innerHTML = '<p class="muted small">Sin mediciones de excitación para analizar con los filtros activos.</p>'; return; }
  const { M, peor, porNorma, tendencias, hallazgos, baseline } = datos;
  const card = document.createElement('div'); card.className = 'pe-analisis';
  const head = document.createElement('div'); head.className = 'pe-analisis-head';
  head.innerHTML = `<span>Análisis conforme a norma</span><span class="pe-analisis-n">${M.length} mediciones (informe×nivel) evaluadas</span>`;
  card.appendChild(head);
  // Sellos por norma.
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
  // Conclusión: peor caso.
  let nivel, frase;
  const rotos = M.filter((m) => !m.ev.externasSimilares).length;
  const atipicos = M.filter((m) => m.ev.externasSimilares && !m.ev.ok).length;
  if (rotos) { nivel = 'warn';
    frase = `${rotos} medición(es) con las fases externas a más de ${LIMITE}%: IEEE pide investigar. La excitación sola no confirma una espira en corto; hace falta que la relación (TTR) o la resistencia de devanados también salgan desviadas.`; }
  else if (atipicos) { nivel = 'warn'; frase = `${atipicos} medición(es) con un patrón distinto del típico de 3 columnas: confirmar el tipo de núcleo y la conexión del ensayo.`; }
  else { nivel = 'ok'; frase = `Todas las mediciones cumplen: externas a ≤ ${LIMITE}% entre sí (IEEE) y patrón de dos corrientes similares y una menor (NETA e IEEE).`; }
  const concl = document.createElement('div'); concl.className = `pe-conclusion pe-${nivel}`;
  const l1 = document.createElement('div'); l1.className = 'pe-concl-frase'; l1.textContent = frase;
  const l2 = document.createElement('div'); l2.className = 'pe-concl-meta';
  l2.textContent = `Peor caso: Δ externas ${peor.ev.deltaExt}% (IEEE investiga por encima de ${LIMITE}% · I máx ${peor.ev.corrMax} mA) · ${peor.nivel} · ${peor.rep.label}${peor.rep.config ? ' (' + peor.rep.config + ')' : ''}${peor.tap != null ? ' · toma ' + peor.tap : ''} · patrón ${peor.ev.patron}.`;
  concl.append(l1, l2); card.appendChild(concl);
  // Localización del hallazgo.
  const loc = document.createElement('div'); loc.className = 'pe-analisis-loc';
  if (hallazgos.length) {
    const items = hallazgos.slice(0, 5).map((x) =>
      `<li><b>${esc(x.nivel)}</b> · ${esc(x.rep.label)}${x.tap != null ? ` · toma ${esc(String(x.tap))}` : ''} — Δ ${x.ev.deltaExt}% (A=${x.ev.A}, B=${x.ev.B}, C=${x.ev.C} mA): ${esc(x.causa)}</li>`).join('');
    loc.innerHTML = `<div class="pe-loc-h">Localización del hallazgo — patrón fuera de criterio</div><ul>${items}</ul>`;
  } else {
    loc.innerHTML = `<div class="pe-loc-h">Localización</div><p>Las externas se mantienen similares y la central es la menor en todas las mediciones.</p>`;
  }
  card.appendChild(loc);
  // Tendencia por nivel (deriva de una fase vs subida uniforme).
  const tconDato = tendencias.filter((t) => t.n >= 2);
  if (tconDato.length) {
    const td = document.createElement('div'); td.className = 'pe-analisis-extra';
    const partes = tconDato.map((t) => {
      const dir = lecturaCambio(t);
      const wTxt = t.hayW ? ` · pérdidas Σ ${t.wIni}→${t.wFin} W (Δ ${t.dW}%)` : '';
      return `<b>${esc(t.nivel)}</b>: ΔA=${t.dA}%, ΔB=${t.dB}%, ΔC=${t.dC}% (${esc(t.iniRep.label)}→${esc(t.finRep.label)}) — ${dir}${wTxt}`;
    }).join('<br>');
    td.innerHTML = `<b>Cambio frente al informe más antiguo</b> (se marca desde 15%: práctica de campo; IEEE, p. 39, pide comparar con ensayos previos, sin dar un número):<br>${partes}`;
    card.appendChild(td);
  }
  // Caveat.
  const cav = document.createElement('div'); cav.className = 'pe-analisis-cav';
  cav.innerHTML = '⚠️ <b>Comparar solo a IGUAL devanado y tensión de prueba</b> (por eso se discrimina por nivel): el nivel = devanado + su tensión nominal de placa; el "10 kV" de algunos títulos es la <b>tensión de ensayo</b>, no el nivel. ' +
    'La prueba es muy sensible al <b>magnetismo residual</b> — debe desmagnetizarse antes de medir, sobre todo tras pruebas DC (IR, R de devanados). ' +
    'En un núcleo de 3 columnas lo esperado es externas (A–C) similares y <b>central (B) menor</b>, tanto en estrella como en delta (IEEE C57.152 p. 39). En otros núcleos (5 columnas o acorazado) el patrón cambia y el 10% no aplica igual.';
  card.appendChild(cav);
  box.appendChild(card);
}

/**
 * Monta el panel de corriente de excitación en `cont`.
 * @param {HTMLElement} cont
 * @param {Array<{id,label,ano,config,excs:Array<{titulo,bloque}>}>} items
 *   Un item por INFORME; `excs` = sus bloques de excitación (uno por nivel de tensión).
 */
export function montarPanelExcitacion(cont, items) {
  // Aplana a mediciones {rep, nivel, tap, fases, ev}. Una por (informe × nivel × TAP).
  const reps = (Array.isArray(items) ? items : [])
    .filter((it) => it && Array.isArray(it.excs) && it.excs.length)
    .map((it, i) => ({ id: it.id, label: it.label, ano: it.ano, config: it.config || '', kvs: it.kvs, color: COLORES[i % COLORES.length], excs: it.excs }));
  if (!reps.length) { cont.innerHTML = '<p class="muted small">Aún no hay corriente de excitación extraída para esta unidad.</p>'; return; }

  const meds = [];
  reps.forEach((r) => r.excs.forEach((ex) => {
    const niv = nivelDe(ex.titulo, r.config, r.kvs);
    const bloque = seriesPorFase(ex.bloque);
    const taps = tapsDe(bloque);
    const lista = taps.length ? taps : [null];
    lista.forEach((tap) => {
      const fases = fasesDe(bloque, tap);
      const wfases = perdidasDe(bloque, tap);
      const ev = evaluarPatron(fases, r.config);
      meds.push({ rep: r, nivel: niv.label, dev: niv.dev, kv: niv.kv, testKv: niv.testKv, tap, fases, wfases, ev });
    });
  }));

  const niveles = [...new Set(meds.map((m) => m.nivel))].sort();
  const grupos = [...new Set(reps.map((r) => r.config).filter(Boolean))];
  const fasesAll = ORDEN_FASE.filter((f) => meds.some((m) => m.fases[f] != null));

  const sel = { rep: new Set(reps.map((r) => r.id)), grupo: new Set(grupos), nivel: new Set(niveles), fase: new Set(fasesAll) };
  let modo = 'resumen';
  let tablaMag = 'ambos'; // 'mA' | 'W' | 'ambos' — magnitud de la Tabla de valores

  cont.innerHTML = '';
  const card = document.createElement('div'); card.className = 'pe-filtros';
  const head = document.createElement('div'); head.className = 'pe-filtros-head';
  head.innerHTML = '<span class="ttl"><svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5h18M6 12h12M10 19h4"/></svg>Filtros</span>';
  const reset = document.createElement('button'); reset.className = 'pe-reset'; reset.textContent = 'Restablecer';
  head.appendChild(reset); card.appendChild(head);

  const cap = Object.assign(document.createElement('p'), { className: 'muted small', style: 'margin:2px 0 8px' });
  const chartBox = document.createElement('div'); chartBox.className = 'chartbox';
  const analisisBox = document.createElement('div'); analisisBox.className = 'pe-analisis-box';
  const contadores = [];

  const repsVis = () => reps.filter((r) => sel.rep.has(r.id) && (!grupos.length || sel.grupo.has(r.config)));
  const medsVis = () => {
    const ids = new Set(repsVis().map((r) => r.id));
    return meds.filter((m) => ids.has(m.rep.id) && sel.nivel.has(m.nivel));
  };
  // Mediciones agregadas por (rep × nivel) para las vistas de patrón/tendencia: la barra
  // es el promedio por fase sobre los TAPs visibles, pero el veredicto es el de la PEOR
  // toma (un promedio esconde la toma con la espira en corto).
  const medsAgg = () => {
    const vis = medsVis();
    const byKey = new Map();
    vis.forEach((m) => {
      const k = m.rep.id + '|' + m.nivel;
      if (!byKey.has(k)) byKey.set(k, { rep: m.rep, nivel: m.nivel, peor: null, acc: { A: [], B: [], C: [] }, accW: { A: [], B: [], C: [] } });
      if (m.ev && (!byKey.get(k).peor || esPeor(m.ev, byKey.get(k).peor.ev))) byKey.get(k).peor = m;
      ORDEN_FASE.forEach((f) => { if (m.fases[f] != null) byKey.get(k).acc[f].push(m.fases[f]); if (m.wfases && m.wfases[f] != null) byKey.get(k).accW[f].push(m.wfases[f]); });
    });
    return [...byKey.values()].map((g) => {
      const fases = {}, wfases = {};
      ORDEN_FASE.forEach((f) => { if (g.acc[f].length) fases[f] = g.acc[f].reduce((a, b) => a + b, 0) / g.acc[f].length; if (g.accW[f].length) wfases[f] = g.accW[f].reduce((a, b) => a + b, 0) / g.accW[f].length; });
      return { rep: g.rep, nivel: g.nivel, fases, wfases, tap: g.peor ? g.peor.tap : null, ev: g.peor ? g.peor.ev : null };
    });
  };

  // ── Vista PATRÓN DE FASES: eje X = fase (A/B/C), barras por informe (color por
  // informe). Para el/los nivel(es) visibles. Muestra la forma HLH/LHL. ──
  function svgPatron(agg, fasesList) {
    const groups = agg.filter((g) => fasesList.some((f) => g.fases[f] != null));
    if (!groups.length || !fasesList.length) return null;
    const allY = groups.flatMap((g) => fasesList.map((f) => g.fases[f]).filter((v) => v != null));
    if (!allY.length) return null;
    const W = 920, L = 54, R = 16, B = 60;
    const legItems = groups.map((g) => ({ color: g.rep.color, txt: `${g.rep.label}${g.rep.config ? ' · ' + g.rep.config : ''} · ${g.nivel}` }));
    const legRows = []; let row = [], lx = L;
    legItems.forEach((it) => { const w = 18 + it.txt.length * 6 + 16; if (lx + w > W - R && row.length) { legRows.push(row); row = []; lx = L; } row.push({ ...it, x: lx }); lx += w; });
    if (row.length) legRows.push(row);
    const T = legRows.length * 16 + 12, H = T + 250;
    const ymax = Math.max(...allY) * 1.14;
    const Y = (v) => T + (1 - v / ymax) * (H - T - B);
    const n = fasesList.length, innerW = W - L - R, X = (i) => L + (i + 0.5) * (innerW / n);
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}` });
    legRows.forEach((r, ri) => { const y = 12 + ri * 16; r.forEach((it) => {
      svg.appendChild(el('rect', { x: it.x, y: y - 8, width: 11, height: 11, rx: 2, fill: it.color }));
      const tx = el('text', { x: it.x + 16, y: y + 1, fill: '#5b6876', 'font-size': 10 }); tx.textContent = it.txt; svg.appendChild(tx); }); });
    for (let i = 0; i <= 4; i++) { const v = ymax * i / 4, yy = Y(v); svg.appendChild(el('line', { x1: L, y1: yy, x2: W - R, y2: yy, stroke: '#e7ebf0' }));
      const tx = el('text', { x: L - 8, y: yy + 4, fill: '#8a97a5', 'font-size': 10, 'text-anchor': 'end', 'font-family': 'IBM Plex Mono, monospace' }); tx.textContent = v.toFixed(1); svg.appendChild(tx); }
    fasesList.forEach((f, i) => { const tx = el('text', { x: X(i), y: H - B + 18, fill: '#5b6876', 'font-size': 11, 'font-weight': 600, 'text-anchor': 'middle' }); tx.textContent = 'Fase ' + f + (f === 'B' ? ' (central)' : ''); svg.appendChild(tx); });
    svg.appendChild(Object.assign(el('text', { x: (L + W - R) / 2, y: H - 6, fill: '#5b6876', 'font-size': 10, 'text-anchor': 'middle' }), { textContent: 'Fase (esperado: externas similares y central menor) — mA →' }));
    const slotW = innerW / Math.max(n, 1), nb = groups.length, bw = Math.min(slotW * 0.82 / Math.max(nb, 1), 26), y0 = Y(0);
    fasesList.forEach((f, i) => { groups.forEach((g, k) => {
      const v = g.fases[f]; if (v == null) return;
      const cx = X(i) - (nb * bw) / 2 + (k + 0.5) * bw, yy = Y(v);
      // Rojo: externas a más del 10% (IEEE manda investigar). Ámbar: solo la forma no es
      // la típica, y eso pide confirmar el núcleo y la conexión, no es una falla.
      const roto = g.ev && !g.ev.externasSimilares, atipico = g.ev && !roto && !g.ev.ok;
      const rect = el('rect', { x: cx - bw / 2, y: yy, width: Math.max(bw - 1, 1), height: Math.max(y0 - yy, 0), fill: roto ? '#c0392b' : atipico ? '#b07d12' : g.rep.color, rx: 1 });
      if (roto) { rect.setAttribute('stroke', '#7f1d1d'); rect.setAttribute('stroke-width', '1'); }
      rect.appendChild(el('title', {})).textContent = `${g.nivel} · ${g.rep.label} · Fase ${f}: ${round(v, 2)} mA (promedio de las tomas) — peor toma: patrón ${g.ev ? g.ev.patron : '—'}, Δ ext ${g.ev ? g.ev.deltaExt : '—'}%`;
      svg.appendChild(rect); }); });
    return svg;
  }

  // ── Vista TENDENCIA: eje X = informe, barras por fase (color por fase), para el
  // nivel visible. La misma fase alineada entre años. ──
  function svgTendencia(agg, fasesList) {
    const byNivel = [...new Set(agg.map((g) => g.nivel))];
    if (!byNivel.length) return null;
    // Si hay varios niveles visibles, usa el primero (el caption lo avisa).
    const nivel = byNivel[0];
    const groups = agg.filter((g) => g.nivel === nivel).sort((a, b) => (a.rep.ano || 0) - (b.rep.ano || 0));
    if (groups.length < 1) return null;
    const allY = groups.flatMap((g) => fasesList.map((f) => g.fases[f]).filter((v) => v != null));
    if (!allY.length) return null;
    const W = 920, H = 320, L = 54, R = 16, T = 28, B = 60;
    const ymax = Math.max(...allY) * 1.14;
    const Y = (v) => T + (1 - v / ymax) * (H - T - B);
    const n = groups.length, innerW = W - L - R, X = (i) => L + (i + 0.5) * (innerW / n);
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}` });
    // Leyenda por fase.
    let lx = L; fasesList.forEach((f) => { svg.appendChild(el('rect', { x: lx, y: 6, width: 11, height: 11, rx: 2, fill: COL_FASE[f] }));
      const tx = el('text', { x: lx + 16, y: 15, fill: '#5b6876', 'font-size': 10 }); tx.textContent = 'Fase ' + f + (f === 'B' ? ' (central)' : ''); svg.appendChild(tx); lx += 110; });
    for (let i = 0; i <= 4; i++) { const v = ymax * i / 4, yy = Y(v); svg.appendChild(el('line', { x1: L, y1: yy, x2: W - R, y2: yy, stroke: '#e7ebf0' }));
      const tx = el('text', { x: L - 8, y: yy + 4, fill: '#8a97a5', 'font-size': 10, 'text-anchor': 'end', 'font-family': 'IBM Plex Mono, monospace' }); tx.textContent = v.toFixed(1); svg.appendChild(tx); }
    groups.forEach((g, i) => { const tx = el('text', { x: X(i), y: H - B + 18, fill: '#8a97a5', 'font-size': 10, 'text-anchor': 'middle', 'font-family': 'IBM Plex Mono, monospace' }); tx.textContent = g.rep.label; svg.appendChild(tx); });
    svg.appendChild(Object.assign(el('text', { x: (L + W - R) / 2, y: H - 6, fill: '#5b6876', 'font-size': 10, 'text-anchor': 'middle' }), { textContent: `${nivel} · informe en el tiempo — mA por fase →` }));
    const slotW = innerW / Math.max(n, 1), nb = fasesList.length, bw = Math.min(slotW * 0.8 / Math.max(nb, 1), 22), y0 = Y(0);
    groups.forEach((g, i) => { fasesList.forEach((f, k) => {
      const v = g.fases[f]; if (v == null) return;
      const cx = X(i) - (nb * bw) / 2 + (k + 0.5) * bw, yy = Y(v);
      const rect = el('rect', { x: cx - bw / 2, y: yy, width: Math.max(bw - 1, 1), height: Math.max(y0 - yy, 0), fill: COL_FASE[f], rx: 1 });
      rect.appendChild(el('title', {})).textContent = `${g.rep.label} · Fase ${f}: ${round(v, 2)} mA`;
      svg.appendChild(rect); }); });
    return { svg, nivel, varios: byNivel.length > 1 };
  }

  // ── Vista POR NIVEL DE TENSIÓN: eje X = nivel, barras por informe = Δ externas (%)
  // vs el 10% de IEEE. ──
  function svgPorNivel(agg) {
    const nivs = [...new Set(agg.map((g) => g.nivel))].sort();
    const groups = agg.filter((g) => g.ev);
    if (!nivs.length || !groups.length) return null;
    const repsCon = [...new Map(groups.map((g) => [g.rep.id, g.rep])).values()];
    const W = 920, L = 54, R = 16, B = 60;
    const legItems = repsCon.map((r) => ({ color: r.color, txt: `${r.label}${r.config ? ' · ' + r.config : ''}` }));
    const legRows = []; let row = [], lx = L;
    legItems.forEach((it) => { const w = 18 + it.txt.length * 6 + 16; if (lx + w > W - R && row.length) { legRows.push(row); row = []; lx = L; } row.push({ ...it, x: lx }); lx += w; });
    if (row.length) legRows.push(row);
    const T = legRows.length * 16 + 12, H = T + 250;
    const allY = groups.map((g) => g.ev.deltaExt);
    const ymax = Math.max(Math.max(...allY) * 1.2, LIMITE * 1.15);
    const Y = (v) => T + (1 - v / ymax) * (H - T - B);
    const n = nivs.length, innerW = W - L - R, X = (i) => L + (i + 0.5) * (innerW / n);
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}` });
    legRows.forEach((r, ri) => { const y = 12 + ri * 16; r.forEach((it) => {
      svg.appendChild(el('rect', { x: it.x, y: y - 8, width: 11, height: 11, rx: 2, fill: it.color }));
      const tx = el('text', { x: it.x + 16, y: y + 1, fill: '#5b6876', 'font-size': 10 }); tx.textContent = it.txt; svg.appendChild(tx); }); });
    for (let i = 0; i <= 4; i++) { const v = ymax * i / 4, yy = Y(v); svg.appendChild(el('line', { x1: L, y1: yy, x2: W - R, y2: yy, stroke: '#e7ebf0' }));
      const tx = el('text', { x: L - 8, y: yy + 4, fill: '#8a97a5', 'font-size': 10, 'text-anchor': 'end', 'font-family': 'IBM Plex Mono, monospace' }); tx.textContent = v.toFixed(1); svg.appendChild(tx); }
    [[LIMITE, '#c0392b', LINEA_LIMITE]].forEach(([v, c, lbl]) => { if (v <= ymax) {
      svg.appendChild(el('line', { x1: L, y1: Y(v), x2: W - R, y2: Y(v), stroke: c, 'stroke-width': 1, 'stroke-dasharray': '5 4' }));
      const tx = el('text', { x: W - R, y: Y(v) - 4, fill: c, 'font-size': 9, 'text-anchor': 'end' }); tx.textContent = lbl; svg.appendChild(tx); } });
    nivs.forEach((nv, i) => { const tx = el('text', { x: X(i), y: H - B + 18, fill: '#5b6876', 'font-size': 10, 'text-anchor': 'middle' }); tx.textContent = nv; svg.appendChild(tx); });
    svg.appendChild(Object.assign(el('text', { x: (L + W - R) / 2, y: H - 6, fill: '#5b6876', 'font-size': 10, 'text-anchor': 'middle' }), { textContent: 'Nivel de tensión — Δ entre externas (%) →' }));
    const slotW = innerW / Math.max(n, 1), nb = repsCon.length, bw = Math.min(slotW * 0.82 / Math.max(nb, 1), 20), y0 = Y(0);
    let total = 0, sobre = 0;
    nivs.forEach((nv, i) => { repsCon.forEach((r, k) => {
      const g = groups.find((x) => x.nivel === nv && x.rep.id === r.id); if (!g) return;
      const v = g.ev.deltaExt; total++; const over = v > LIMITE; if (over) sobre++;
      const cx = X(i) - (nb * bw) / 2 + (k + 0.5) * bw, yy = Y(v);
      const rect = el('rect', { x: cx - bw / 2, y: yy, width: Math.max(bw - 1, 1), height: Math.max(y0 - yy, 0), fill: over ? '#c0392b' : r.color, rx: 1 });
      if (over) { rect.setAttribute('stroke', '#7f1d1d'); rect.setAttribute('stroke-width', '1'); }
      const estado = over ? `más de ${LIMITE}%: investigar (IEEE)` : 'cumple IEEE';
      rect.appendChild(el('title', {})).textContent = `${nv} · ${r.label}: Δ ${v}% (I máx ${g.ev.corrMax} mA) — ${estado}`;
      svg.appendChild(rect); }); });
    return { svg, total, sobre };
  }

  // ── Vista Δ POR POSICIÓN DE TAP: eje X = posición del TAP, eje Y = Δ entre fases
  // laterales (externas A–C, %), una LÍNEA por informe (color por informe) para el
  // nivel visible. Mismo criterio por nivel y por posición + tendencia entre años.
  // Es la gráfica "Desviación entre fases laterales por TAP" condensada multi-año. ──
  function svgDesviacionTAP(medsPerTap) {
    const conEv = medsPerTap.filter((m) => m.ev && m.tap != null);
    const nivs = [...new Set(conEv.map((m) => m.nivel))];
    if (!nivs.length) return null;
    const nivel = nivs[0];
    const serie = conEv.filter((m) => m.nivel === nivel);
    const byRep = new Map();
    serie.forEach((m) => { if (!byRep.has(m.rep.id)) byRep.set(m.rep.id, { rep: m.rep, pts: [] }); byRep.get(m.rep.id).pts.push({ tap: String(m.tap), d: m.ev.deltaExt, A: m.ev.A, B: m.ev.B, C: m.ev.C }); });
    const groups = [...byRep.values()].sort((a, b) => (a.rep.ano || 0) - (b.rep.ano || 0));
    groups.forEach((g) => g.pts.sort((a, b) => (num(a.tap) ?? 0) - (num(b.tap) ?? 0)));
    const taps = [...new Set(serie.map((m) => String(m.tap)))].sort((a, b) => (num(a) ?? 0) - (num(b) ?? 0));
    if (!taps.length) return null;
    const allD = serie.map((m) => m.ev.deltaExt);
    const W = 920, L = 54, R = 16, B = 60;
    const legItems = groups.map((g) => ({ color: g.rep.color, txt: `${g.rep.label}${g.rep.config ? ' · ' + g.rep.config : ''}` }));
    const legRows = []; let row = [], lx = L;
    legItems.forEach((it) => { const w = 18 + it.txt.length * 6 + 16; if (lx + w > W - R && row.length) { legRows.push(row); row = []; lx = L; } row.push({ ...it, x: lx }); lx += w; });
    if (row.length) legRows.push(row);
    const T = legRows.length * 16 + 12, H = T + 260;
    const ymax = Math.max(Math.max(...allD) * 1.2, LIMITE * 1.15);
    const Y = (v) => T + (1 - v / ymax) * (H - T - B);
    const n = taps.length, innerW = W - L - R, X = (i) => L + (n === 1 ? innerW / 2 : (i) * (innerW / (n - 1)));
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}` });
    legRows.forEach((r, ri) => { const y = 12 + ri * 16; r.forEach((it) => {
      svg.appendChild(el('rect', { x: it.x, y: y - 8, width: 11, height: 11, rx: 2, fill: it.color }));
      const tx = el('text', { x: it.x + 16, y: y + 1, fill: '#5b6876', 'font-size': 10 }); tx.textContent = it.txt; svg.appendChild(tx); }); });
    for (let i = 0; i <= 4; i++) { const v = ymax * i / 4, yy = Y(v); svg.appendChild(el('line', { x1: L, y1: yy, x2: W - R, y2: yy, stroke: '#e7ebf0' }));
      const tx = el('text', { x: L - 8, y: yy + 4, fill: '#8a97a5', 'font-size': 10, 'text-anchor': 'end', 'font-family': 'IBM Plex Mono, monospace' }); tx.textContent = v.toFixed(2); svg.appendChild(tx); }
    [[LIMITE, '#c0392b', LINEA_LIMITE]].forEach(([v, c, lbl]) => { if (v <= ymax) {
      svg.appendChild(el('line', { x1: L, y1: Y(v), x2: W - R, y2: Y(v), stroke: c, 'stroke-width': 1, 'stroke-dasharray': '5 4' }));
      const tx = el('text', { x: W - R, y: Y(v) - 4, fill: c, 'font-size': 9, 'text-anchor': 'end' }); tx.textContent = lbl; svg.appendChild(tx); } });
    const tapIdx = new Map(taps.map((t, i) => [t, i]));
    taps.forEach((t, i) => { if (n <= 24 || i % 2 === 0) { const tx = el('text', { x: X(i), y: H - B + 18, fill: '#8a97a5', 'font-size': 10, 'text-anchor': 'middle', 'font-family': 'IBM Plex Mono, monospace' }); tx.textContent = t; svg.appendChild(tx); } });
    svg.appendChild(Object.assign(el('text', { x: (L + W - R) / 2, y: H - 6, fill: '#5b6876', 'font-size': 10, 'text-anchor': 'middle' }), { textContent: `${nivel} · Posición del TAP — Δ entre fases laterales (A–C, %) →` }));
    groups.forEach((g) => {
      const pts = g.pts.filter((p) => tapIdx.has(p.tap));
      if (!pts.length) return;
      const d = pts.map((p) => `${X(tapIdx.get(p.tap))},${Y(p.d)}`).join(' ');
      svg.appendChild(el('polyline', { points: d, fill: 'none', stroke: g.rep.color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
      pts.forEach((p) => { const over = p.d > LIMITE;
        const c = el('circle', { cx: X(tapIdx.get(p.tap)), cy: Y(p.d), r: over ? 3.6 : 2.8, fill: over ? '#c0392b' : g.rep.color, stroke: '#fff', 'stroke-width': over ? 1 : 0.6 });
        c.appendChild(el('title', {})).textContent = `${g.rep.label} · TAP ${p.tap}: Δ ${p.d}% (A=${round(p.A, 2)}, B=${round(p.B, 2)}, C=${round(p.C, 2)} mA)${over ? ' — investigar (IEEE)' : ''}`;
        svg.appendChild(c); });
    });
    const total = serie.length, sobre = serie.filter((m) => m.ev.deltaExt > LIMITE).length;
    return { svg, nivel, varios: nivs.length > 1, total, sobre };
  }

  // ── Vista TABLA DE VALORES: los valores CRUDOS del informe (corriente mA y/o
  // pérdidas W por fase y por TAP), una tabla por (informe × nivel). Respeta el
  // filtro de fase. `mag` ∈ {'mA','W','ambos'} elige las columnas — las pérdidas
  // (W) son la componente resistiva del ensayo, faithful a la tabla del informe.
  // Es la forma tabular de "toda la información de excitación" — sin dejar nada
  // suelto: corriente, pérdidas y Δ de patrón. ──
  function tablaValores(medsPerTap, fasesList, mag) {
    const conDato = medsPerTap.filter((m) => m.tap != null && fasesList.some((f) => m.fases[f] != null || (m.wfases && m.wfases[f] != null)));
    if (!conDato.length || !fasesList.length) return null;
    const verMa = mag !== 'W', verW = mag !== 'mA';
    const byKey = new Map();
    conDato.forEach((m) => { const k = m.rep.id + '|' + m.nivel; if (!byKey.has(k)) byKey.set(k, { rep: m.rep, nivel: m.nivel, rows: [] }); byKey.get(k).rows.push(m); });
    const groups = [...byKey.values()].sort((a, b) => (a.rep.ano || 0) - (b.rep.ano || 0) || a.nivel.localeCompare(b.nivel));
    const wrap = document.createElement('div'); wrap.className = 'pe-tabla-wrap';
    groups.forEach((g) => {
      g.rows.sort((a, b) => (num(a.tap) ?? 0) - (num(b.tap) ?? 0));
      const tieneW = g.rows.some((m) => m.wfases && fasesList.some((f) => m.wfases[f] != null));
      const card = document.createElement('div'); card.className = 'pe-tabla-card';
      const cab = document.createElement('div'); cab.className = 'pe-tabla-cab';
      const peor = g.rows.reduce((a, b) => (b.ev && (!a.ev || b.ev.deltaExt > a.ev.deltaExt) ? b : a), g.rows[0]);
      const estado = g.rows.some((m) => m.ev && !m.ev.ok) ? 'warn' : 'ok';
      const wNota = (verW && !tieneW) ? '<span class="pe-tabla-badge is-warn">sin pérdidas (W) en este informe</span>' : '';
      cab.innerHTML = `<div class="pe-tabla-ttl">${esc(g.rep.label)}${g.rep.config ? ' · ' + esc(g.rep.config) : ''} <span class="niv">${esc(g.nivel)}</span></div>` +
        `<div class="pe-tabla-meta">${wNota}<span class="pe-tabla-badge is-${estado}">Δ ext máx ${peor.ev ? peor.ev.deltaExt : '—'}% · patrón ${peor.ev ? peor.ev.patron : '—'}</span></div>`;
      card.appendChild(cab);
      const scroll = document.createElement('div'); scroll.className = 'pe-tabla-scroll';
      const tabla = document.createElement('table'); tabla.className = 'pe-tabla';
      // Cabecera: por cada fase, columna(s) mA y/o W. + Δ ext (%) cuando hay mA.
      const colsFase = []; // {f, tipo:'mA'|'W'}
      fasesList.forEach((f) => { if (verMa) colsFase.push({ f, tipo: 'mA' }); if (verW) colsFase.push({ f, tipo: 'W' }); });
      const ths = ['<th>TAP</th>'].concat(colsFase.map((c) =>
        `<th${c.f === 'B' ? ' class="col-b"' : ''}>Fase ${c.f}${c.f === 'B' ? ' (central)' : ''} (${c.tipo})</th>`));
      if (verMa) ths.push('<th>Δ ext (%)</th>');
      if (verW) ths.push('<th>Σ pérd. (W)</th>');
      tabla.innerHTML = `<thead><tr>${ths.join('')}</tr></thead>`;
      const tb = document.createElement('tbody');
      const sumMa = {}, sumW = {}; fasesList.forEach((f) => { sumMa[f] = []; sumW[f] = []; });
      g.rows.forEach((m) => {
        const ev = m.ev; const dcls = dClsExt(ev && ev.deltaExt);
        const wf = m.wfases || {};
        let sumWtap = 0, hayW = false;
        const cels = colsFase.map((c) => {
          if (c.tipo === 'mA') { const v = m.fases[c.f]; if (v != null) sumMa[c.f].push(v); return `<td${c.f === 'B' ? ' class="col-b"' : ''}>${v != null ? round(v, 2) : '—'}</td>`; }
          const w = wf[c.f]; if (w != null) { sumW[c.f].push(w); sumWtap += w; hayW = true; }
          return `<td${c.f === 'B' ? ' class="col-b"' : ''}>${w != null ? round(w, 2) : '—'}</td>`;
        }).join('');
        const tail = (verMa ? `<td class="${dcls}">${ev ? ev.deltaExt : '—'}</td>` : '') + (verW ? `<td>${hayW ? round(sumWtap, 2) : '—'}</td>` : '');
        tb.innerHTML += `<tr><td>${esc(String(m.tap))}</td>${cels}${tail}</tr>`;
      });
      tabla.appendChild(tb);
      const prom = (arr) => (arr.length ? round(arr.reduce((a, b) => a + b, 0) / arr.length, 2) : '—');
      const footCels = colsFase.map((c) => `<td${c.f === 'B' ? ' class="col-b"' : ''}>${prom(c.tipo === 'mA' ? sumMa[c.f] : sumW[c.f])}</td>`).join('');
      const sumWtot = fasesList.reduce((a, f) => a + (sumW[f].length ? sumW[f].reduce((x, y) => x + y, 0) / sumW[f].length : 0), 0);
      const hayWtot = fasesList.some((f) => sumW[f].length);
      const footTail = (verMa ? '<td></td>' : '') + (verW ? `<td>${hayWtot ? round(sumWtot, 2) : '—'}</td>` : '');
      tabla.innerHTML += `<tfoot><tr><td>Promedio</td>${footCels}${footTail}</tr></tfoot>`;
      scroll.appendChild(tabla); card.appendChild(scroll); wrap.appendChild(card);
    });
    return wrap;
  }

  // ── Helpers de render por NIVEL DE TENSIÓN: cada nivel lleva su gráfica de
  // valores (mA) + su desviación A–C + su criterio (pedido del director). ──
  const sinDatos = (txt) => Object.assign(document.createElement('p'), { className: 'muted small', textContent: txt });
  const mkSec = (titulo, sub) => {
    const d = document.createElement('div'); d.style.cssText = 'margin:0 0 14px';
    const h = document.createElement('div'); h.style.cssText = 'font-size:12px;font-weight:700;color:#334155;margin:0 0 4px'; h.textContent = titulo; d.appendChild(h);
    if (sub) { const s = sinDatos(sub); s.style.margin = '0 0 6px'; d.appendChild(s); }
    return d;
  };
  const mkNivelHeader = (nivel) => {
    const h = document.createElement('div');
    h.style.cssText = 'font-size:13px;font-weight:800;color:#1e293b;margin:0 0 10px;display:flex;align-items:center;gap:8px';
    h.innerHTML = `<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:#2563eb"></span>Nivel ${esc(nivel)}`;
    return h;
  };
  const nivelesVisOrden = () => [...new Set(medsVis().map((m) => m.nivel))].sort();
  const bloqueValores = (aggN, fasesList) => svgPatron(aggN, fasesList) || sinDatos('Sin valores para los filtros activos.');
  const bloqueDesviacion = (medsN) => {
    const wrap = document.createElement('div');
    const r = svgDesviacionTAP(medsN);
    if (!r || !r.svg) { wrap.appendChild(sinDatos('Sin desviaciones para los filtros activos.')); return wrap; }
    wrap.appendChild(r.svg);
    const partes = [`${r.total - r.sobre}/${r.total} posiciones cumplen`];
    if (r.sobre) partes.push(`${r.sobre} por investigar`);
    const vd = sinDatos(`IEEE C57.152 p. 34 (externas ≤ ${LIMITE}%): ${partes.join(' · ')}.`); vd.style.margin = '4px 0 0';
    wrap.appendChild(vd); return wrap;
  };

  // ── Tabla-RESUMEN por nivel (FUSIÓN 1+4, pedido del director): por NIVEL DE
  // TENSIÓN — banda con veredicto + mosaicos KPI (I máx · Δ ext máx · Σ pérdidas ·
  // # informes) + franja con la norma citada (NETA + IEEE) + tabla por informe/año
  // con valores totales (I prom A/B/C, Δ ext, Σ pérd) y criterio por norma. Es la
  // forma EJECUTIVA de "los valores totales + el criterio", complementa el detalle
  // por TAP (abajo). Reutiliza el MISMO ev del patrón — no duplica criterio. ──
  const avgN = (arr) => { const a = arr.filter((v) => v != null); return a.length ? a.reduce((x, y) => x + y, 0) / a.length : null; };
  const r2 = (v) => (v == null ? null : round(v, 2));
  const fmtN = (v) => (v == null ? '—' : round(v, 2));
  const dClsExt = (d) => (d == null ? '' : d > LIMITE ? 'd-warn' : 'd-ok');
  const EST_TXT = { ok: 'Cumple', warn: 'Vigilar', inv: 'Investigar', na: 's/d' };
  const badgeEstado = (e) => { const b = document.createElement('span'); b.className = 'pe-tabla-badge is-' + (e === 'ok' ? 'ok' : 'warn'); b.textContent = EST_TXT[e] || e; return b; };
  // Un chip por norma con SU veredicto (el peor de sus mediciones), L-36.
  const badgeNorma = (inf) => {
    const w = document.createElement('div'); w.className = 'pe-fus-chips';
    conteoPorCuerpo(inf.evs.map((e) => e.mn)).forEach((n) => {
      const c = document.createElement('span'), bien = n.cumplen === n.total;
      c.className = 'pe-fus-chip is-' + (bien ? 'ok' : 'warn');
      c.textContent = (bien ? '✓ ' : '⚠ ') + n.id;
      c.title = `${n.nombre} — ${n.cumplen}/${n.total} cumplen${n.investigar ? ` · ${n.investigar} por investigar` : ''}${n.vigilar ? ` · ${n.vigilar} por verificar` : ''}`;
      w.appendChild(c);
    });
    return w;
  };
  const agruparNiveles = (vis) => {
    const byNivel = new Map();
    vis.forEach((m) => {
      if (!byNivel.has(m.nivel)) byNivel.set(m.nivel, new Map());
      const inf = byNivel.get(m.nivel);
      if (!inf.has(m.rep.id)) inf.set(m.rep.id, { rep: m.rep, rows: [] });
      inf.get(m.rep.id).rows.push(m);
    });
    return [...byNivel.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([nivel, infMap]) => {
      const informes = [...infMap.values()].sort((a, b) => (a.rep.ano || 0) - (b.rep.ano || 0)).map((g) => {
        const Iprom = {}; ORDEN_FASE.forEach((f) => { Iprom[f] = r2(avgN(g.rows.map((m) => m.fases[f]))); });
        const Wprom = {}; ORDEN_FASE.forEach((f) => { Wprom[f] = r2(avgN(g.rows.map((m) => (m.wfases ? m.wfases[f] : null)))); });
        const tieneW = ORDEN_FASE.some((f) => Wprom[f] != null);
        const sumW = tieneW ? r2(ORDEN_FASE.reduce((a, f) => a + (Wprom[f] || 0), 0)) : null;
        const evs = g.rows.map((m) => m.ev).filter(Boolean);
        const peor = evs.reduce((a, b) => (b.deltaExt > (a ? a.deltaExt : -1) ? b : a), null);
        const deltaMax = peor ? peor.deltaExt : null;
        const ok = evs.length ? evs.every((e) => e.ok) : true;
        const estado = !evs.length ? 'na' : ok ? 'ok' : evs.some((e) => !e.externasSimilares) ? 'inv' : 'warn';
        const Imax = evs.length ? r2(Math.max(...g.rows.map((m) => (m.ev ? m.ev.corrMax : 0)))) : null;
        return { rep: g.rep, Iprom, sumW, tieneW, deltaMax, ok, estado, Imax, evs };
      });
      return {
        nivel, informes,
        deltaMaxNivel: r2(Math.max(...informes.map((x) => x.deltaMax || 0))),
        sumWNivel: informes.some((x) => x.sumW != null) ? r2(informes.reduce((a, x) => a + (x.sumW || 0), 0)) : null,
        ImaxNivel: r2(Math.max(...informes.map((x) => x.Imax || 0))),
        estadoNivel: informes.some((x) => x.estado === 'inv') ? 'inv' : informes.some((x) => x.estado === 'warn') ? 'warn' : 'ok',
      };
    });
  };
  const tablaFusion = (vis) => {
    const niveles = agruparNiveles(vis);
    if (!niveles.length) return null;
    const root = document.createElement('div'); root.className = 'pe-fus';
    niveles.forEach((N) => {
      const card = document.createElement('div'); card.className = 'pe-fus-card';
      const band = document.createElement('div'); band.className = 'pe-fus-band';
      band.innerHTML = `<span class="pe-fus-niv">${esc(N.nivel)}</span>`; band.appendChild(badgeEstado(N.estadoNivel)); card.appendChild(band);
      const tiles = document.createElement('div'); tiles.className = 'pe-fus-tiles';
      const tile = (v, u, l, cls) => `<div class="pe-fus-tile ${cls || ''}"><div class="pe-fus-v">${v}<small>${u}</small></div><div class="pe-fus-l">${l}</div></div>`;
      const dc = N.deltaMaxNivel == null ? '' : N.deltaMaxNivel > LIMITE ? 'is-warn' : 'is-ok';
      tiles.innerHTML = tile(fmtN(N.ImaxNivel), ' mA', 'Corriente máx') + tile(fmtN(N.deltaMaxNivel), ' %', 'Δ ext máx', dc) + tile(fmtN(N.sumWNivel), ' W', 'Σ pérdidas') + tile(N.informes.length, '', 'Informes');
      card.appendChild(tiles);
      const vr = document.createElement('div'); vr.className = 'pe-fus-verdict';
      vr.innerHTML = segmentarPorCuerpo(evaluarMultiNorma('excitacion', null))
        .map((c) => `<span class="pe-fus-norma">${insigniaCuerpo(c.id)} ${esc(c.opticas[0].umbral)} ${citaHtml(c.opticas[0])}</span>`).join('');
      const vb = document.createElement('span'); vb.className = 'pe-fus-vb'; vb.appendChild(badgeEstado(N.estadoNivel)); vr.appendChild(vb); card.appendChild(vr);
      const scroll = document.createElement('div'); scroll.className = 'pe-tabla-scroll';
      const tbl = document.createElement('table'); tbl.className = 'pe-tabla';
      tbl.innerHTML = '<thead><tr><th>Informe</th><th>I A (mA)</th><th>I B (mA)</th><th>I C (mA)</th><th>Δ ext (%)</th><th>Σ pérd. (W)</th><th>Criterio</th></tr></thead>';
      const tb = document.createElement('tbody');
      N.informes.forEach((inf) => {
        const tr = document.createElement('tr');
        tr.innerHTML = `<td>${esc(inf.rep.label)}${inf.rep.config ? ' · ' + esc(inf.rep.config) : ''}</td><td>${fmtN(inf.Iprom.A)}</td><td class="col-b">${fmtN(inf.Iprom.B)}</td><td>${fmtN(inf.Iprom.C)}</td><td class="${dClsExt(inf.deltaMax)}">${fmtN(inf.deltaMax)}</td><td>${fmtN(inf.sumW)}</td>`;
        const td = document.createElement('td'); td.appendChild(badgeNorma(inf)); tr.appendChild(td); tb.appendChild(tr);
      });
      tbl.appendChild(tb); scroll.appendChild(tbl); card.appendChild(scroll); root.appendChild(card);
    });
    return root;
  };

  // ── Gating de tablas (evita sobrecarga visual): las tablas de valores solo se
  // despliegan cuando el usuario acota a UN año o UN nivel — o cuando de por sí
  // hay pocas (≤2). Si no, se muestra una pista para filtrar (pedido del director). ──
  const totalTablas = () => new Set(medsVis().filter((m) => m.tap != null).map((m) => m.rep.id + '|' + m.nivel)).size;
  const tablasVisibles = () => sel.rep.size === 1 || sel.nivel.size === 1 || totalTablas() <= 2;
  const subTtl = (txt) => Object.assign(document.createElement('div'), { textContent: txt, style: 'font-size:12px;font-weight:700;color:#334155;margin:16px 0 6px' });
  const pintarTablas = (target) => {
    const fasesList = fasesAll.filter((f) => sel.fase.has(f));
    // 1) Resumen EJECUTIVO por nivel (valores totales + criterio por norma) — SIEMPRE.
    const fus = tablaFusion(medsVis());
    if (fus) target.appendChild(fus);
    else { target.appendChild(Object.assign(document.createElement('p'), { className: 'muted small', textContent: 'Sin valores de excitación para los filtros activos.' })); return; }
    // 2) Detalle por posición de TAP (los valores CRUDOS del informe) — con gating.
    if (!tablasVisibles()) {
      const n = totalTablas();
      const hint = document.createElement('p'); hint.className = 'muted small';
      hint.innerHTML = `El detalle por TAP son <b>${n}</b> tablas (una por informe × nivel). Elige <b>un año</b> o <b>un nivel de tensión</b> arriba para desplegarlas — el resumen ya muestra los valores totales y el criterio por nivel.`;
      target.appendChild(subTtl('Detalle por posición de TAP')); target.appendChild(hint);
      return;
    }
    const t = tablaValores(medsVis(), fasesList, tablaMag);
    if (t) { target.appendChild(subTtl('Detalle por posición de TAP')); target.appendChild(t); }
  };

  const pintar = () => {
    chartBox.innerHTML = '';
    const agg = medsAgg(), fasesList = fasesAll.filter((f) => sel.fase.has(f));
    magBar.style.display = (modo === 'tabla' || modo === 'resumen') ? 'flex' : 'none';
    if (modo === 'resumen') {
      const nivs = nivelesVisOrden();
      if (!nivs.length) chartBox.appendChild(sinDatos('Sin datos de excitación para los filtros activos.'));
      else nivs.forEach((nivel) => {
        const aggN = agg.filter((g) => g.nivel === nivel);
        const medsN = medsVis().filter((m) => m.nivel === nivel);
        const block = document.createElement('div'); block.style.cssText = 'margin:0 0 22px;padding:0 0 14px;border-bottom:1px solid #eef2f6';
        block.appendChild(mkNivelHeader(nivel));
        // (1) Gráfica de VALORES (barras) por fase.
        const s1 = mkSec('Valores de corriente de excitación (mA) por fase', 'Barras por informe. ROJO = externas a más del 10%, por investigar (IEEE). ÁMBAR = patrón distinto del típico (externas similares y central menor): confirmar núcleo y conexión.');
        s1.appendChild(bloqueValores(aggN, fasesList)); block.appendChild(s1);
        // (2) Gráfica de DESVIACIONES (curvas) por posición de TAP.
        const s2 = mkSec('Desviación entre fases laterales (A–C, %) por posición de TAP', 'Una línea por informe (color por año).');
        s2.appendChild(bloqueDesviacion(medsN)); block.appendChild(s2);
        chartBox.appendChild(block);
      });
      cap.textContent = 'Cada NIVEL de tensión: (1) gráfica de valores (barras) · (2) gráfica de desviaciones (curvas). La (3) TABLA desplegable por nivel (con su veredicto) va en la sección de abajo. Mismo criterio por nivel: NETA ATS-2025 p. 50 e IEEE C57.152 p. 34.';
      renderAnalisis(analisisBox, analizarExcitacion(agg));
      contadores.forEach((fn) => fn());
      return;
    }
    if (modo === 'tabla') {
      const queMide = tablaMag === 'mA' ? 'corriente de excitación (mA)' : tablaMag === 'W' ? 'pérdidas (W)' : 'corriente (mA) Y pérdidas (W)';
      cap.textContent = `Tabla de valores: ${queMide} CRUDA del informe por fase y por posición de TAP, una tabla por informe × nivel. ` +
        `Δ ext = desviación entre fases laterales (A–C) por posición; Σ pérd. = pérdidas totales del trío en ese TAP. ` +
        `Las pérdidas (W) son la componente resistiva del ensayo (I_exc = magnetizante + pérdidas) — se juzgan por COMPARACIÓN (vs fábrica / ensayos previos / fases hermanas), sin umbral propio en NETA ni en IEEE. Filtra por nivel, año o fase para acotar.`;
      pintarTablas(chartBox);
      renderAnalisis(analisisBox, analizarExcitacion(agg));
      contadores.forEach((fn) => fn());
      return;
    }
    const datos = analizarExcitacion(agg);
    if (modo === 'desviacion' || modo === 'patron') {
      const nivs = nivelesVisOrden();
      if (!nivs.length) chartBox.appendChild(sinDatos('Sin datos de excitación para los filtros activos.'));
      else nivs.forEach((nivel) => {
        const block = document.createElement('div'); block.style.cssText = 'margin:0 0 20px;padding:0 0 12px;border-bottom:1px solid #eef2f6';
        block.appendChild(mkNivelHeader(nivel));
        if (modo === 'desviacion') block.appendChild(bloqueDesviacion(medsVis().filter((m) => m.nivel === nivel)));
        else block.appendChild(bloqueValores(agg.filter((g) => g.nivel === nivel), fasesList));
        chartBox.appendChild(block);
      });
      cap.textContent = modo === 'desviacion'
        ? `Δ por posición de TAP, SEPARADO por nivel de tensión: eje X = TAP, eje Y = Δ entre fases laterales (A–C); una línea por informe (color por año) — mismo criterio por nivel y posición (IEEE C57.152 p. 34: investigar si pasa de ${LIMITE}%). El veredicto de cada nivel va bajo su gráfica.`
        : 'Valores (mA) por fase, SEPARADO por nivel de tensión: eje X = fase (A/B/C), barras por informe (color por informe; ROJO = por investigar · ÁMBAR = patrón distinto del típico). Lo esperado es externas similares y central menor. Pasa el cursor por cada barra para Δ y patrón.';
      renderAnalisis(analisisBox, datos);
      contadores.forEach((fn) => fn());
      return;
    }
    let svg = null;
    if (modo === 'tendencia') {
      const r = svgTendencia(agg, fasesList); svg = r && r.svg;
      cap.textContent = `Tendencia año tras año (${r ? r.nivel : '—'}): eje X = informe, BARRAS por fase (color por fase) — la misma fase alineada entre años. Una sola fase que se aparta sugiere espira/defecto local; las 3 subiendo a la vez, magnetismo residual.${r && r.varios ? ' (Varios niveles seleccionados: se grafica el primero — filtra a un nivel para ver otro.)' : ''}`;
    } else if (modo === 'nivel') {
      const r = svgPorNivel(agg); svg = r && r.svg;
      if (r) { const partes = [`${r.total - r.sobre}/${r.total} cumplen`];
        if (r.sobre) partes.push(`${r.sobre} por investigar (rojo)`);
        cap.textContent = `Por nivel de tensión: eje X = nivel (devanado + tensión de prueba); barras por informe = Δ entre externas. Mismo criterio en cada nivel (IEEE C57.152 p. 34: investigar si pasa de ${LIMITE}%). Veredicto: ${partes.join(' · ')}.`; }
    }
    if (svg) chartBox.appendChild(svg);
    else chartBox.innerHTML = '<p class="muted small">Sin datos de excitación para los filtros activos.</p>';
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
    const chipsWrap = document.createElement('div'); chipsWrap.className = 'pe-fgrupo-chips';
    const btns = new Map();
    const all = () => (opts.keys || gitems.map((it) => it.key ?? it));
    const onToggle = (key, btn) => { if (setSel.has(key)) { if (setSel.size > 1) setSel.delete(key); } else setSel.add(key); btn.classList.toggle('is-on', setSel.has(key)); pintar(); };
    if (opts.todosChip) { const tb = chip(opts.todosChip, setSel.size === all().length, () => { all().forEach((k) => setSel.add(k)); btns.forEach((b, k) => b.classList.toggle('is-on', setSel.has(k))); pintar(); });
      tb.style.fontWeight = '700'; tb.dataset.todos = '1'; chipsWrap.appendChild(tb); contadores.push(() => tb.classList.toggle('is-on', setSel.size === all().length)); }
    gitems.forEach((it) => { const key = it.key ?? it; const b = chip(it.label ?? it, setSel.has(key), (btn) => onToggle(key, btn), it.color); btns.set(key, b); chipsWrap.appendChild(b); });
    g.appendChild(chipsWrap);
    todos.addEventListener('click', () => { const A = all(); const full = setSel.size === A.length; setSel.clear(); if (!full) A.forEach((k) => setSel.add(k)); else setSel.add(A[A.length - 1]); btns.forEach((b, k) => b.classList.toggle('is-on', setSel.has(k))); pintar(); });
    contadores.push(() => { cnt.textContent = `${setSel.size}/${all().length}`; });
    card.appendChild(g);
    return btns;
  }

  const bRep = grupoFiltro('Año / informe', reps.map((r) => ({ key: r.id, label: `${r.label}${r.config ? ' · ' + r.config : ''}`, color: r.color })), sel.rep, { keys: reps.map((r) => r.id), todosChip: 'Todos los años' });
  const bGr = grupos.length ? grupoFiltro('Grupo de conexión', grupos, sel.grupo, { keys: grupos }) : new Map();
  const bNiv = grupoFiltro('Nivel de tensión', niveles, sel.nivel, { keys: niveles });
  const bFase = grupoFiltro('Fase', fasesAll.map((f) => ({ key: f, label: 'Fase ' + f, color: COL_FASE[f] })), sel.fase, { keys: fasesAll });

  reset.addEventListener('click', () => {
    // Mutar los Sets EN SITIO (no reasignar): los closures de los chips/contadores
    // capturaron estas referencias; reasignar las dejaría huérfanas (desync de filtros).
    const restore = (set, keys) => { set.clear(); keys.forEach((k) => set.add(k)); };
    restore(sel.rep, reps.map((r) => r.id)); restore(sel.grupo, grupos); restore(sel.nivel, niveles); restore(sel.fase, fasesAll);
    bRep.forEach((b, k) => b.classList.toggle('is-on', sel.rep.has(k)));
    bGr.forEach((b, k) => b.classList.toggle('is-on', sel.grupo.has(k)));
    bNiv.forEach((b, k) => b.classList.toggle('is-on', sel.nivel.has(k)));
    bFase.forEach((b, k) => b.classList.toggle('is-on', sel.fase.has(k)));
    pintar();
  });

  const vistaBar = document.createElement('div'); vistaBar.className = 'pe-fase-chips'; vistaBar.style.cssText = 'display:flex;gap:6px;align-items:center;margin:0 0 6px';
  vistaBar.appendChild(Object.assign(document.createElement('span'), { textContent: 'Vista:', style: 'font-size:12px;font-weight:600;color:#475569;margin-right:4px' }));
  const mkVista = (key, txt) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'pe-fase-chip' + (modo === key ? ' is-on' : ''); b.textContent = txt;
    b.addEventListener('click', () => { modo = key; [...vistaBar.querySelectorAll('.pe-fase-chip')].forEach((x) => x.classList.remove('is-on')); b.classList.add('is-on'); pintar(); }); return b; };
  // Vistas de GRÁFICAS solamente. La tabla de valores vive (desplegable por nivel,
  // con su veredicto) en la sección de abajo "Valores por prueba" — NO se repite aquí.
  vistaBar.append(mkVista('resumen', 'Resumen (todo)'), mkVista('desviacion', 'Δ por posición (TAP)'), mkVista('patron', 'Valores (mA) por fase'), mkVista('tendencia', 'Tendencia (años en X)'), mkVista('nivel', 'Por nivel de tensión'));

  // Sub-toggle de magnitud, SOLO visible en la Tabla de valores: corriente / pérdidas / ambos.
  const magBar = document.createElement('div'); magBar.className = 'pe-fase-chips'; magBar.style.cssText = 'display:none;gap:6px;align-items:center;margin:0 0 6px';
  magBar.appendChild(Object.assign(document.createElement('span'), { textContent: 'Magnitud:', style: 'font-size:12px;font-weight:600;color:#475569;margin-right:4px' }));
  const mkMag = (key, txt) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'pe-fase-chip' + (tablaMag === key ? ' is-on' : ''); b.textContent = txt;
    b.addEventListener('click', () => { tablaMag = key; [...magBar.querySelectorAll('.pe-fase-chip')].forEach((x) => x.classList.remove('is-on')); b.classList.add('is-on'); pintar(); }); return b; };
  magBar.append(mkMag('mA', 'Corriente (mA)'), mkMag('W', 'Pérdidas (W)'), mkMag('ambos', 'Ambos'));

  cont.appendChild(card);
  cont.appendChild(vistaBar);
  cont.appendChild(cap);
  cont.appendChild(chartBox);
  cont.appendChild(analisisBox);
  pintar();
}
