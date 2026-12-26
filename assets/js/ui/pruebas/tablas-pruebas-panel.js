// ══════════════════════════════════════════════════════════════
// PRUEBAS ELÉCTRICAS — Panel "Valores por prueba" (tabla + diagnóstico)
// ──────────────────────────────────────────────────────────────
// Vista por PRUEBA: su nombre como título + filtro de AÑO.
//   · "Todos los años" → resumen con el RANGO REAL mín–máx medido por fase
//     (dos valores reales del informe, nunca un promedio) + Σ pérdidas (W).
//   · un año concreto   → TABLA COMPLETA con TODOS los valores (todas las
//     posiciones de TAP / mediciones), discriminada por NIVEL DE TENSIÓN /
//     devanado / configuración.
// Cada grupo cierra con "Diagnóstico conforme a norma" (NETA e IEEE por separado:
// criterio, cláusula y veredicto de cada una + el resultado más estricto) y "Análisis y
// recomendación según resultados" (peor caso + tendencia + acción CBM).
//
// El VEREDICTO sale del VALOR vs NORMA, nunca del texto del laboratorio (L-36).
// REUSA dominio de producción (NO se reinventa, L-55): `nivelDe`/`perdidasDe`
// (excitacion-panel), `familiaMA`/`derivarTablaTAP`/`configInforme` (bloques),
// `evaluarMultiNorma` (multinorma), `accionPrueba` (recomendaciones). NO toca
// el scorecard ni los paneles tan δ / excitación. Helpers puros → node --test.
// ══════════════════════════════════════════════════════════════

import {
  familiaMA, derivarTablaTAP, quitarColumnasVeredicto, etiquetaFecha, ordenInforme
} from '../../domain/pruebas_electricas_bloques.js';
import { seriesDeHoy } from '../../domain/pruebas_electricas_rotulos.js';
import { medirBloque, medirBloques, seriesFp, esA20, soloAislamiento, soloCollar, conAno, tandSinOtroEnsayo } from '../../domain/pruebas_electricas_medicion.js';
import { ESTADOS, UMBRALES } from '../../domain/pruebas_electricas_semaforo.js';
import { evaluarMultiNorma, segmentarPorCuerpo } from '../../domain/pruebas_electricas_multinorma.js';
import { accionPrueba } from '../../domain/pruebas_electricas_recomendaciones.js';
import { esc, insigniaCuerpo, citaHtml, sinVeredicto } from './normas-html.js';
import { nivelDe, perdidasDe } from './excitacion-panel.js';

const num = (v) => (typeof v === 'number' && isFinite(v)) ? v
  : (v != null && v !== '' && isFinite(Number(v)) ? Number(v) : null);
const round = (v, d = 2) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);
// Tres decimales por debajo de 1: un 0.504 no puede leerse «0.5» junto a «Investigar».
const fmt = (v) => (v == null ? '—' : round(v, Math.abs(v) < 1 ? 3 : 2));
const avg = (a) => { const x = a.filter((v) => v != null); return x.length ? x.reduce((p, c) => p + c, 0) / x.length : null; };

const ORDEN = ['tand', 'bushing', 'excitacion', 'relacion', 'resistencia', 'aislamiento', 'collar'];

const NOMBRE = {
  tand: 'Tan δ / FP · aislamiento del transformador',
  bushing: 'Factor de potencia de bujes (C1)',
  excitacion: 'Corriente de excitación',
  relacion: 'Relación de transformación',
  resistencia: 'Resistencia de devanados',
  aislamiento: 'Resistencia de aislamiento (CC)',
  collar: 'Collar caliente / pérdidas en bujes'
};

// Franja de la tarjeta: el criterio que DECIDIÓ en cada norma (el principal, si no hay
// veredicto), con su cita y el límite de ESE informe. Sale del catálogo multi-norma
// (99 §285): aquí no se escribe ningún umbral.
const queDecide = (c) => (c.estado.nivel >= 0 && c.opticas.find((o) => o.estado === c.estado)) || c.opticas[0];
const franjaHtml = (ev) => segmentarPorCuerpo(ev).map((c) => [c, queDecide(c)])
  .map(([c, o]) => `${insigniaCuerpo(c.id)} ${esc(o.umbral)} ${citaHtml(o)}`)
  .join(' &nbsp;·&nbsp; ');

// Cómo se mide el peor caso de cada familia: 'desb' (desbalance entre fases) |
// 'max' (peor = el mayor) | 'min' (peor = el menor). El veredicto lo da el motor.
const CRIT = {
  excitacion: { kind: 'desb' },
  relacion: { kind: 'desb' },
  resistencia: { kind: 'desb' },
  aislamiento: { kind: 'min', unidad: 'GΩ' },
  bushing: { kind: 'max', unidad: '%' },
  tand: { kind: 'max', unidad: '%' },
  collar: { kind: 'max', unidad: 'mW' }
};

// Estado de una fila a partir del consolidado del motor (una sola regla para tabla,
// mosaicos y diagnóstico).
const RANK = { na: -1, ok: 0, warn: 1, inv: 2, bad: 3 };
const peorEstado = (a, b) => (RANK[b] > RANK[a] ? b : a);
const EST_TXT = { ok: 'Cumple', warn: 'Vigilar', inv: 'Investigar', bad: 'No cumple', na: 's/d' };
const estadoDe = (e) => (!e || e.nivel < 0 ? 'na' : ['ok', 'warn', 'inv', 'bad'][Math.min(e.nivel, 3)]);
const colorDe = (e) => ({ ok: 'ok', warn: 'warn', inv: 'warn', bad: 'bad' })[e] || '';
const claseCon = (prefijo, e) => (colorDe(e) ? prefijo + colorDe(e) : '');

// Color de celda en las tablas de DETALLE: cataloga en ROJO el VALOR de tan δ que,
// según la norma, NO cumple (d-bad, > 1.0 % — rojo negrita) o que pide INVESTIGAR
// (d-inv, > 0.5 % — rojo). Pedido del director. Acotado a 'tand' (módulo FP) y SOLO a
// la columna del propio tan δ (no Cap/Tensión/Desv). Devuelve el atributo `class`
// listo para interpolar (o '' si el valor está dentro de norma).
function claseCeldaTand(familia, header, v, bloque) {
  if (familia !== 'tand' || typeof v !== 'number') return '';
  // Se pinta lo que se califica: ni la capacitancia, ni el valor sin corregir cuando el
  // informe trae el corregido a 20 °C (en otra serie o en una columna aparte).
  const h = String(header), fp = seriesFp(bloque.soloHoy || bloque);
  const comoMedidas = fp.filter((s) => !s.puntos.some((p) => p && p.a20));
  const deHoy = seriesDeHoy(bloque, comoMedidas);
  const califica = (fp.length && esA20(h))
    || (/^valor/i.test(h) ? comoMedidas.length === (bloque.series || []).length : deHoy.some((s) => s.nombre === h));
  if (!califica) return '';
  const kvAT = ((bloque.informe && bloque.informe.kvs) || [])[0];
  const e = evaluarMultiNorma('tand', v, { kvAT }).consolidado;
  if (e === ESTADOS.ROJO) return ' class="d-bad" title="No cumple — supera el límite de servicio de 1.0% (IEEE C57.152, Tabla 18)"';
  if (e.nivel <= 0) return '';
  return v > UMBRALES.tand.guia
    ? ' class="d-inv" title="Investigar — supera 0.5% (NETA Tabla 100.3 · IEEE C57.152 Tabla 18)"'
    : ' class="d-inv" title="Investigar — supera 0.4%, lo normal desde 230 kV (IEEE C57.152, Tabla 18)"';
}

// Etiqueta de discriminación (nivel de tensión / devanado / configuración) a
// partir del título del bloque. Cae al título limpio si no reconoce el patrón.
export function grupoDe(familia, titulo, config, kvs) {
  const t = String(titulo || '');
  if (familia === 'excitacion') {
    // Nivel REAL del devanado (AT 66/110 · MT 34.5 · BT 13.8) — NO la tensión de
    // ensayo del título. Reusa `nivelDe` de producción (placa del informe).
    return nivelDe(t, config, kvs).label;
  }
  if (familia === 'relacion') {
    const m = t.match(/\b(AT|MT|BT)\s*\/\s*(AT|MT|BT)\b/);
    return m ? `${m[1]} / ${m[2]}` : t;
  }
  if (familia === 'resistencia') {
    const m = t.match(/\b(AT|MT|BT)\b(?:\s*y\s*\b(AT|MT|BT)\b)?/);
    return m ? (m[2] ? `${m[1]} / ${m[2]}` : m[1]) : t;
  }
  // bushing / aislamiento / tand / collar: título limpio (sin signos de apertura).
  return t.replace(/^[^0-9A-Za-zÁÉÍÓÚÑ]+/, '') || t;
}

// Analiza un bloque → { mode:'fases', faseNames, faseAvg[], desvMax } |
//                      { mode:'items', items:[{label, value, extra}] }
function analizarBloque(bloque) {
  const series = (bloque.series || []).filter((s) => (s.puntos || []).length);
  if (!series.length) return null;
  const xsets = series.map((s) => new Set(s.puntos.map((p) => String(p.x))));
  const compartenX = series.length >= 2 &&
    xsets.every((s) => s.size === xsets[0].size && [...s].every((x) => xsets[0].has(x)));
  if (compartenX) {
    const tabla = derivarTablaTAP(bloque); // reutiliza la derivación del tablero
    const n = series.length;
    const faseNames = tabla.columnas.slice(1, 1 + n);
    const colVals = (i) => tabla.filas.map((f) => num(f[1 + i])).filter((v) => v != null);
    const faseAvg = faseNames.map((_, i) => round(avg(colVals(i))));
    // Valores REALES (mín/máx medidos por fase) — no promedios.
    const faseMin = faseNames.map((_, i) => { const v = colVals(i); return v.length ? Math.min(...v) : null; });
    const faseMax = faseNames.map((_, i) => { const v = colVals(i); return v.length ? Math.max(...v) : null; });
    const di = tabla.columnas.indexOf('Desv. %');
    let desvMax = null;
    if (di >= 0) for (const f of tabla.filas) {
      const d = num(f[di]);
      if (d != null && (desvMax == null || Math.abs(d) > Math.abs(desvMax))) desvMax = d;
    }
    return { mode: 'fases', faseNames, faseAvg, faseMin, faseMax, desvMax };
  }
  const items = [];
  for (const s of series) for (const p of s.puntos) items.push({ label: String(p.x), value: num(p.y), extra: p.extra || null });
  return { mode: 'items', items };
}

/* ─── Render helpers (reusan clases pe-fus-* / pe-tabla) ───────── */
const badgeEstado = (e) => {
  const b = document.createElement('span');
  b.className = 'pe-tabla-badge is-' + (colorDe(e) || 'warn');
  b.textContent = EST_TXT[e] || e;
  return b;
};
// Chip de veredicto POR NORMA según el nivel del semáforo (ESTADOS):
//   0 VERDE → ✓ cumple (is-ok) · 1-2 ÁMBAR/NARANJA → ⚠ investigar/vigilar (is-warn,
//   NO "no cumple") · ≥3 ROJO → ✕ fuera de norma (is-bad) · <0 informativa (is-na).
const chipNorma = (acron, nivel, que = '') => {
  const c = document.createElement('span');
  const cls = nivel === 0 ? 'is-ok' : nivel >= 3 ? 'is-bad' : nivel < 0 ? 'is-na' : 'is-warn';
  const sym = nivel === 0 ? '✓' : nivel >= 3 ? '✕' : nivel < 0 ? '·' : '⚠';
  const txt = nivel === 0 ? 'cumple' : nivel >= 3 ? 'no cumple (fuera de norma)' : nivel < 0 ? 'solo compara o falta el dato' : nivel === 1 ? 'vigilar' : 'investigar';
  c.className = 'pe-fus-chip ' + cls;
  c.textContent = sym + ' ' + acron;
  c.title = acron + ' — ' + txt + que;
  return c;
};
// Un chip por NORMA con SU veredicto (el peor de sus criterios), nunca el consolidado
// repetido (L-36/L-37): que NETA mande a investigar y IEEE acepte es información.
const chipsCriterio = (fila) => {
  const w = document.createElement('div'); w.className = 'pe-fus-chips';
  segmentarPorCuerpo(fila.ev).forEach((c) => {
    // Una norma puede aceptar solo una parte (IEEE, el índice de polarización y no los GΩ).
    const parte = c.opticas.length > 1 && c.estado.nivel >= 0 && c.opticas.some((o) => o.estado.nivel < 0);
    w.appendChild(chipNorma(c.id, c.estado.nivel, parte ? ` · con ${c.opticas.filter((o) => o.estado.nivel >= 0).map((o) => o.umbral).join(' · ')}` : ''));
  });
  return w;
};
const tile = (v, u, l, cls) =>
  `<div class="pe-fus-tile ${cls || ''}"><div class="pe-fus-v">${v}<small>${esc(u)}</small></div><div class="pe-fus-l">${l}</div></div>`;

/* ─── Diagnóstico conforme a norma (motor REAL `evaluarMultiNorma`) ───
 * No deja nada suelto: por cada grupo muestra la métrica peor-caso, el
 * veredicto de CADA norma (con su umbral), el consolidado conservador y
 * una conclusión accionable. Reusa el mismo motor que el scorecard (L-37). */
const DESC_METRICA = {
  excitacion: 'diferencia entre las fases externas',
  relacion: 'desviación máxima vs la relación calculada',
  resistencia: 'desbalance máximo entre fases',
  tand: 'tan δ máximo medido',
  bushing: 'FP de buje máximo',
  aislamiento: 'la lectura más comprometida frente al mínimo de su devanado',
  collar: 'pérdida de collar máxima'
};
const unidadMetrica = (familia) => {
  if (CRIT[familia].kind === 'desb') return '%';
  if (familia === 'aislamiento') return 'GΩ';
  if (familia === 'collar') return 'mW';
  return '%';
};
// El buje se juzga contra SU placa: se dice qué tanto se aparta, no solo el FP.
const detalleBuje = (ctx) => {
  const n = (v, d) => +v.toFixed(d);
  return [
    ctx.fpRatioPlacaMax != null ? `FP ${n(ctx.fpRatioPlacaMax, 2)} veces la placa` : 'sin FP de placa en el informe',
    ctx.sinFpPlaca ? `${ctx.sinFpPlaca} sin FP de placa` : null,
    ctx.dc1MaxPct != null ? `C1 a ${n(ctx.dc1MaxPct, 2)}% de la placa` : 'sin capacitancia de placa en el informe',
    ctx.sinC1Placa ? `${ctx.sinC1Placa} sin capacitancia de placa` : null
  ].filter(Boolean).join(' · ');
};
const diagBadge = (e, sinDato = 'sin dato') => {
  if (!e || e.nivel < 0) return `<span class="pe-vp-diag-badge">${esc(sinDato)}</span>`;
  const cls = e.nivel === 0 ? 'is-ok' : e.nivel >= 3 ? 'is-bad' : 'is-warn';
  return `<span class="pe-vp-diag-badge ${cls}">${esc(e.etiqueta)}</span>`;
};
const conclusionDiag = (cons) => {
  const n = cons ? cons.nivel : -1;
  if (n < 0) return 'Sin métrica evaluable para emitir veredicto normativo en este conjunto.';
  if (n === 0) return 'Cumple los criterios de NETA y de IEEE que se pueden evaluar; seguir comparando con el ensayo anterior.';
  if (n === 1) return 'Vigilar: alguna norma pide verificación/tendencia. Comparar con ensayos previos y placa de fábrica antes de concluir.';
  if (n === 2) return 'Investigar: el valor no cumple el criterio de al menos una norma — repetir/ampliar el ensayo y revisar la causa probable.';
  return 'Fuera de norma: el peor caso excede el límite. Acción correctiva / análisis de causa raíz recomendado.';
};
// Métrica peor-caso de UNA fila (para tendencia y peor caso del grupo).
export function metricaFila(familia, f) {
  if (f.entreFases) return f.desvMax; // relación: reprobó la diferencia entre fases
  if (f.metrica !== undefined) return f.metrica; // la que calificó el motor
  const crit = CRIT[familia];
  const vals = (f.valores || []).filter((v) => v != null);
  if (crit.kind === 'desb') return f.desvMax != null ? Math.abs(f.desvMax) : null;
  if (crit.kind === 'min') return vals.length ? Math.min(...vals) : null;
  return vals.length ? Math.max(...vals) : null;
}
// Tendencia año-a-año (primer vs último informe). Para 'min' (aislamiento) bajar = empeorar.
export function tendenciaFilas(familia, filas) {
  const crit = CRIT[familia];
  const ord = filas.slice().sort((a, b) => (a.orden ?? (a.ano || 0) * 10000) - (b.orden ?? (b.ano || 0) * 10000))
    .map((f) => metricaFila(familia, f)).filter((m) => m != null);
  if (ord.length < 2 || !ord[0]) return { tendencia: 'estable', delta: 0 };
  const first = ord[0], last = ord[ord.length - 1];
  const delta = round((last - first) / Math.abs(first) * 100, 1);
  const peor = crit.kind === 'min' ? last < first : last > first;
  const tendencia = Math.abs(delta) < 5 ? 'estable' : (peor ? 'empeora' : 'mejora');
  return { tendencia, delta };
}
// Fila con el peor caso del grupo: manda el veredicto; a igual veredicto, el valor.
export function peorCasoFila(familia, filas) {
  const crit = CRIT[familia];
  let best = null, bestM = null;
  filas.forEach((f) => {
    const m = metricaFila(familia, f);
    if (m == null) return;
    const nivel = (x) => (x && x.ev ? x.ev.consolidado.nivel : 0);
    const masGrave = nivel(f) - nivel(best);
    const worse = bestM == null || masGrave > 0 || (masGrave === 0 && (crit.kind === 'min' ? m < bestM : m > bestM));
    if (worse) { bestM = m; best = f; }
  });
  return { fila: best, metrica: bestM };
}
const ACC_CLS = { 'b-g': 'is-ok', 'b-a': 'is-warn', 'b-r': 'is-bad', 'b-n': '' };

// Sello/emblema ESTILIZADO por norma (NO logotipo oficial — ADR-032, por copyright).
// Calca el diseño de `medallaNorma` (excitacion-panel.js): escudo + 2 círculos +
// acrónimo. Devuelve string SVG (el diagnóstico se arma por innerHTML).
function selloSVG(color, acron) {
  const fs = acron.length > 4 ? 7.5 : 9.5;
  return `<svg viewBox="0 0 48 58" width="30" height="36" aria-hidden="true" style="flex:none">` +
    `<path d="M17 39 L13 56 L24 50 L35 56 L31 39 Z" fill="${color}" opacity="0.85"/>` +
    `<circle cx="24" cy="22" r="20" fill="#fff" stroke="${color}" stroke-width="2.5"/>` +
    `<circle cx="24" cy="22" r="15.5" fill="none" stroke="${color}" stroke-width="1" opacity="0.45"/>` +
    `<text x="24" y="26" text-anchor="middle" font-size="${fs}" font-weight="800" fill="${color}" font-family="system-ui, sans-serif">${esc(acron)}</text></svg>`;
}
// Acrónimo + color por norma (paleta de producción NORMAS_EXC / COLORES).
export function selloDe(norma) {
  const n = String(norma);
  if (/NETA/i.test(n)) return { acron: 'NETA', color: '#2c6e72' };
  if (/IEEE/i.test(n)) return { acron: 'IEEE', color: '#1f3a5f' };
  if (/IEC/i.test(n)) return { acron: 'IEC', color: '#6d597a' };
  if (/CIGRE/i.test(n)) return { acron: 'CIGRE', color: '#a4694f' };
  if (/Doble|Megger/i.test(n)) return { acron: 'DOBLE', color: '#46734b' };
  if (/MO\.?00418/i.test(n)) return { acron: 'MO', color: '#7a5c4b' };
  if (/industria|práctica|practica/i.test(n)) return { acron: 'IND', color: '#5d6d7e' };
  return { acron: 'NORMA', color: '#355c7d' };
}

function bloqueDiagnostico(familia, filas) {
  const pc = peorCasoFila(familia, filas);
  const fila = pc.fila || filas[0];
  const ev = fila && fila.ev;
  const wrap = document.createElement('div'); wrap.className = 'pe-vp-diag';
  let html = '<div class="pe-vp-diag-h">Diagnóstico conforme a norma</div>';
  html += `<div class="pe-vp-diag-metric">Métrica peor caso: <b>${fmt(pc.metrica)} ${esc(unidadMetrica(familia))}</b> · ${esc(fila && fila.entreFases ? 'diferencia máxima entre fases' : DESC_METRICA[familia] || 'métrica peor caso')}${familia === 'bushing' && fila ? ` · ${esc(detalleBuje(fila.ctx))}` : ''}</div>`;
  if (ev) {
    html += '<table class="pe-vp-diag-tbl"><thead><tr><th>Criterio de cada norma</th><th>Veredicto</th></tr></thead><tbody>';
    segmentarPorCuerpo(ev).forEach((c) => {
      const s = selloDe(c.nombre);
      html += `<tr class="pe-vp-diag-cuerpo"><td><span style="display:inline-flex;align-items:center;gap:8px">${selloSVG(s.color, s.acron)}<b>${esc(c.nombre)}</b> <span class="pe-vp-diag-nota">${esc(c.alcance)}</span></span></td><td>${diagBadge(c.estado, sinVeredicto(c))}</td></tr>`;
      c.opticas.forEach((o) => {
        html += `<tr><td class="pe-vp-diag-crit">${esc(o.umbral)} ${citaHtml(o)}${o.nota ? ` <span class="pe-vp-diag-nota">(${esc(o.nota)})</span>` : ''}</td><td>${diagBadge(o.estado, !o.evaluable ? 'solo compara' : fila.deOtro ? 'otro ensayo' : fila.sinCorregir ? 'sin corregir a 20 °C' : 'falta el dato')}</td></tr>`;
      });
    });
    html += '</tbody></table>';
    html += `<div class="pe-vp-diag-cons">Resultado (la más estricta): ${diagBadge(ev.consolidado)}${ev.divergen ? ' <span class="pe-vp-diag-nota">· una norma acepta el valor y la otra no</span>' : ''}</div>`;
    html += `<div class="pe-vp-diag-concl">${esc(fila.deOtro ? 'Son de otro ensayo, no se califican: el informe ya trae la lectura de hoy de esas secciones.' : fila.sinCorregir ? `${fila.sinCorregir} lectura(s) sin corregir a 20 °C, no se califican: el informe ya trae esas secciones corregidas a otra tensión.` : conclusionDiag(ev.consolidado))}</div>`;
    // ── ANÁLISIS conforme a norma SEGÚN LOS RESULTADOS (capa de recomendación, ADR-012) ──
    const { tendencia, delta } = tendenciaFilas(familia, filas);
    const acc = accionPrueba(familia, { estado: ev.consolidado, divergen: ev.divergen, tendencia, delta, sinCalculada: fila.ctx && fila.ctx.sinCalculada });
    const u = unidadMetrica(familia);
    const conMetrica = filas.filter((f) => metricaFila(familia, f) != null).length;
    const trendTxt = conMetrica < 2 ? 'sin histórico' : tendencia === 'estable' ? 'estable' : `${tendencia} (${delta > 0 ? '+' : ''}${delta}% del 1.º al último informe)`;
    html += '<div class="pe-vp-diag-h" style="margin-top:12px">Análisis y recomendación (según resultados)</div>';
    html += `<div class="pe-vp-diag-metric">Resultados: <b>${filas.length}</b> informe(s) evaluado(s) · peor caso <b>${fmt(pc.metrica)} ${esc(u)}</b>${pc.fila ? ` en ${esc(pc.fila.label)}${pc.fila.config ? ' (' + esc(pc.fila.config) + ')' : ''}` : ''} · tendencia <b>${esc(trendTxt)}</b>.</div>`;
    html += `<div style="margin-top:6px"><span class="pe-vp-diag-badge ${ACC_CLS[acc.clase] || ''}">${esc(acc.etiqueta)}</span> <span style="font-size:12px;color:#0f172a">${esc(acc.texto)}</span></div>`;
    if (familia === 'excitacion') {
      html += '<div class="pe-vp-diag-nota" style="margin-top:6px">Pérdidas (W): componente resistiva del ensayo (I_exc = magnetizante + pérdidas) — se evalúan por <b>COMPARACIÓN</b> (vs fábrica / ensayos previos / fases hermanas), ni NETA ni IEEE les ponen un límite.</div>';
    }
  } else {
    html += '<div class="pe-vp-diag-concl">Prueba comparativa — sin umbral pasa/no-pasa; se interpreta vs huella/baseline.</div>';
  }
  wrap.innerHTML = html;
  return wrap;
}

/* ══════════════════════════════════════════════════════════════
 * PANEL DE UNA SOLA PRUEBA: su NOMBRE como título + filtro de AÑO.
 *   · "Todos los años"  → resumen comparativo (1 fila por informe).
 *   · un año concreto    → TABLA COMPLETA con TODOS los valores
 *     (todas las posiciones de TAP / todas las mediciones del año).
 * ══════════════════════════════════════════════════════════════ */

// Lo que se califica de un bloque, en la unidad de la norma. La tabla de detalle muestra
// el bloque ORIGINAL, con su unidad y todas sus series.
const enUnidadDeNorma = (familia, b) => (familia === 'aislamiento' ? soloAislamiento(b) : familia === 'collar' ? soloCollar(b) : b);
const ordenDe = (inf) => ordenInforme(etiquetaFecha(inf.fecha, inf.ano), inf.ano);

export function gruposDe(familia, informes) {
  const grupos = new Map();
  informes.forEach((inf) => {
    // Lo que otro bloque del mismo informe aporta (el IP aparte, la placa del buje).
    const { bushing, ip_min, medido } = medirBloques(conAno(inf.bloques, inf.ano));
    const informe = { bushing, ip_min, a20: (medido.tand && medido.tand.a20) || [], ...(inf.kvs ? { kvs: inf.kvs } : {}), ...(inf.equipoNuevo ? { equipoNuevo: true } : {}), ...(inf.ano != null ? { ano: inf.ano } : {}) };
    const soloHoy = familia === 'tand' ? tandSinOtroEnsayo(inf.bloques, inf.ano) : new Map();
    (inf.bloques || []).forEach((b) => {
      const fam = familiaMA(b);
      if (!fam || fam.key !== familia) return;
      const a = analizarBloque(enUnidadDeNorma(familia, b));
      if (!a) return;
      const g = grupoDe(familia, b.titulo, inf.config, inf.kvs);
      if (!grupos.has(g)) grupos.set(g, []);
      grupos.get(g).push({ inf, bloque: { ...b, informe, ...(soloHoy.has(b) ? { soloHoy: { ...soloHoy.get(b), informe } } : {}) }, a });
    });
  });
  return grupos;
}

export function filaDe(familia, inf, a, bloque) {
  const crit = CRIT[familia];
  let valores, desvMax = null, faseNames = null, faseAvg = null, faseMin = null, faseMax = null, colLabels = null, valoresRaw = null;
  if (a.mode === 'fases') {
    faseNames = a.faseNames; faseAvg = a.faseAvg; faseMin = a.faseMin; faseMax = a.faseMax;
    // KPI y diagnóstico se calculan sobre los EXTREMOS REALES medidos (no promedios).
    valores = (a.faseMin || []).concat(a.faseMax || []);
  } else {
    colLabels = a.items.map((i) => i.label); valores = a.items.map((i) => i.value); valoresRaw = a.items;
  }
  // El ensayo anterior en su propio bloque se muestra, pero no se califica: la tarjeta tampoco lo cuenta.
  const { valor: metrica, ctx, mn: ev } = medirBloque(bloque.soloHoy || bloque, { minClase: inf.minNeta ?? null });
  // La desviación que se muestra es la que se calificó (con su signo, si la tabla lo trae).
  if (crit.kind === 'desb') desvMax = a.desvMax != null && metrica != null && Math.abs(Math.abs(a.desvMax) - metrica) < 0.01 ? a.desvMax : metrica;
  // Relación: puede cumplir contra la calculada y no entre fases. El número que se señala
  // es el que reprobó.
  let entreFases = familia === 'relacion' && !!ctx.sinCalculada;
  if (familia === 'relacion' && !(metrica > UMBRALES.relacion.limite)) {
    const entre = Math.max(ctx.entreFasesPct ?? 0, ctx.externasPct ?? 0);
    if (entre > UMBRALES.relacion.limite) { desvMax = entre; entreFases = true; }
  }
  const estado = estadoDe(ev && ev.consolidado);
  // Σ pérdidas (W) — solo excitación. Reusa `perdidasDe` de producción (promedio
  // de W por fase a lo largo de los TAP); Σ = A+B+C. La potencia es la componente
  // resistiva del ensayo (I_exc = magnetizante + pérdidas), L-53.
  let sumW = null;
  if (familia === 'excitacion') {
    const w = perdidasDe(bloque);
    const wv = ['A', 'B', 'C'].map((k) => (typeof w[k] === 'number' ? w[k] : null)).filter((v) => v != null);
    sumW = wv.length ? round(wv.reduce((a, b) => a + b, 0)) : null;
  }
  const lecturasFp = familia === 'bushing' || familia === 'tand' ? seriesFp(bloque).flatMap((s) => s.puntos || []).filter((p) => p && p.y != null).length : null;
  const sinCorregir = familia === 'tand' && metrica == null ? seriesFp(bloque, true).flatMap((s) => s.puntos).filter((p) => p.sinCorregir).length : 0;
  const deOtro = !!bloque.soloHoy && metrica == null;
  return { sinCorregir, deOtro, lecturasFp, mode: a.mode, label: inf.label, config: inf.config, ano: inf.ano, orden: ordenDe(inf), metrica, unidad: bloque.unidad, faseNames, faseAvg, faseMin, faseMax, colLabels, valores, valoresRaw, desvMax, entreFases, sumW, ctx, ev, estado };
}

// Resumen "Todos los años" con VALORES REALES: rango mín–máx medido por fase
// (dos valores reales del informe), nunca un promedio. Los bloques tipo ítem ya
// muestran su valor real directo.
function cardResumen(familia, grupo, entradas) {
  const filas = entradas.map((e) => filaDe(familia, e.inf, e.a, e.bloque));
  const crit = CRIT[familia];
  const card = cabeceraCard(familia, grupo, filas);
  // Un mismo NIVEL puede mezclar informes 'fases' (las 3 fases comparten TAPs) e
  // 'items' (alguna fase con un TAP faltante en la extracción real → no comparten X).
  // El layout se decide por SI HAY alguna fila 'fases' (no por `filas[0]`), y cada
  // fila se pinta por SU PROPIO modo, rellenando '—' donde no aplica. Antes esto
  // reventaba (`filas[0].mode` aplicado a todas → `faseNames.forEach` sobre null →
  // corta el render del panel tras el 1.er nivel). L-55 / L-56.
  const filaFases = filas.find((f) => f.mode === 'fases');
  const esFases = !!filaFases;
  const nFase = (filaFases && filaFases.faseNames) ? filaFases.faseNames.length : 0;
  const mostrarDesv = esFases && crit.kind === 'desb';
  const scroll = document.createElement('div'); scroll.className = 'pe-tabla-scroll';
  const tbl = document.createElement('table'); tbl.className = 'pe-tabla';
  const conPerd = familia === 'excitacion' && filas.some((f) => f.sumW != null);
  let headCols;
  if (esFases) headCols = [...(filaFases.faseNames || []).map((nm) => nm + ' (mín–máx)'), ...(mostrarDesv ? ['Desv. máx %'] : []), ...(conPerd ? ['Σ pérd. (W)'] : [])];
  else { headCols = []; filas.forEach((f) => (f.colLabels || []).forEach((l) => { if (!headCols.includes(l)) headCols.push(l); })); }
  tbl.innerHTML = '<thead><tr><th>Informe</th>' + headCols.map((c) => `<th>${esc(c)}</th>`).join('') + '<th>Criterio</th></tr></thead>';
  const tb = document.createElement('tbody');
  filas.forEach((f) => {
    const tr = document.createElement('tr');
    let cells = `<td>${esc(f.label)}${f.config ? ' · ' + esc(f.config) : ''}</td>`;
    if (esFases) {
      if (f.mode === 'fases' && f.faseNames) {
        f.faseNames.forEach((_, i) => {
          const mn = (f.faseMin || [])[i], mx = (f.faseMax || [])[i];
          const txt = mn == null ? '—' : (mn === mx ? fmt(mn) : `${fmt(mn)} – ${fmt(mx)}`);
          cells += `<td${i === 1 ? ' class="col-b"' : ''}>${txt}</td>`;
        });
      } else {
        // Fila 'items' dentro de un nivel con layout de fases → '—' en esas columnas.
        for (let i = 0; i < nFase; i++) cells += `<td${i === 1 ? ' class="col-b"' : ''}>—</td>`;
      }
      if (mostrarDesv) {
        cells += `<td class="${f.desvMax == null ? '' : claseCon('d-', f.estado)}">${fmt(f.desvMax)}</td>`;
      }
      if (conPerd) cells += `<td>${fmt(f.sumW)}</td>`;
    } else {
      const byLabel = new Map((f.valoresRaw || []).map((it) => [it.label, it.value]));
      headCols.forEach((l) => { cells += `<td>${fmt(byLabel.has(l) ? byLabel.get(l) : null)}</td>`; });
    }
    tr.innerHTML = cells;
    const td = document.createElement('td'); td.appendChild(chipsCriterio(f)); tr.appendChild(td);
    tb.appendChild(tr);
  });
  tbl.appendChild(tb); scroll.appendChild(tbl); card.appendChild(scroll);
  card.appendChild(bloqueDiagnostico(familia, filas));
  return card;
}

// Cabecera de tarjeta (banda + KPI tiles + franja de norma), sin la tabla.
function cabeceraCard(familia, grupo, filas) {
  const crit = CRIT[familia];
  const card = document.createElement('div'); card.className = 'pe-fus-card';
  const estadoGrupo = filas.reduce((acc, f) => peorEstado(acc, f.estado), 'na');
  const band = document.createElement('div'); band.className = 'pe-fus-band';
  band.innerHTML = `<span class="pe-fus-niv">${esc(grupo)}</span>`; band.appendChild(badgeEstado(estadoGrupo)); card.appendChild(band);
  const todos = filas.flatMap((f) => f.valores).filter((v) => v != null);
  const tiles = document.createElement('div'); tiles.className = 'pe-fus-tiles';
  if (crit.kind === 'desb') {
    const valMax = round(Math.max(...todos));
    const desvMax = filas.reduce((m, f) => (f.desvMax != null && (m == null || Math.abs(f.desvMax) > Math.abs(m)) ? f.desvMax : m), null);
    const dc = desvMax == null ? '' : claseCon('is-', estadoGrupo);
    // Σ pérdidas (W) — solo excitación (potencia = componente resistiva del ensayo).
    const sumW = filas.some((f) => f.sumW != null) ? round(filas.reduce((a, f) => a + (f.sumW || 0), 0)) : null;
    const perdTile = (familia === 'excitacion' && sumW != null) ? tile(fmt(sumW), ' W', 'Σ pérdidas') : '';
    tiles.innerHTML = tile(fmt(valMax), ' ' + (filas[0].unidad || ''), 'Valor máx') + tile(fmt(desvMax), ' %', filas.some((f) => f.entreFases && f.desvMax === desvMax) ? 'Δ entre fases, máx' : 'Δ / desv. máx', dc) + perdTile + tile(filas.length, '', 'Informes');
  } else if (crit.kind === 'min') {
    // El color va en la lectura que se calificó: con devanados de tensiones distintas no
    // siempre es la menor (0.9 GΩ en 480 V cumple; 3 GΩ en 34.5 kV no).
    const mn = todos.length ? Math.min(...todos) : null, peor = peorCasoFila(familia, filas).metrica;
    const color = claseCon('is-', estadoGrupo);
    tiles.innerHTML = (peor == null || peor === mn
      ? tile(fmt(mn), ' ' + crit.unidad, 'Mínimo', peor == null ? '' : color)
      : tile(fmt(peor), ' ' + crit.unidad, 'Lectura más comprometida', color) + tile(fmt(mn), ' ' + crit.unidad, 'Mínimo'))
      + tile(fmt(todos.length ? Math.max(...todos) : null), ' ' + crit.unidad, 'Máximo') + tile(filas.length, '', 'Informes');
  } else {
    // El máximo (y la cuenta) es de la magnitud calificada, no de la capacitancia ni de la placa.
    const medidas = filas.reduce((n, f) => n + (f.lecturasFp || 0), 0);
    tiles.innerHTML = tile(fmt(peorCasoFila(familia, filas).metrica), ' ' + crit.unidad, 'Máximo', claseCon('is-', estadoGrupo)) + tile(filas.length, '', 'Informes') + tile(medidas || todos.length, '', 'Mediciones');
  }
  card.appendChild(tiles);
  const vr = document.createElement('div'); vr.className = 'pe-fus-verdict';
  vr.innerHTML = `<span class="pe-fus-norma">${franjaHtml((peorCasoFila(familia, filas).fila || filas[0]).ev)}</span>`;
  const vb = document.createElement('span'); vb.className = 'pe-fus-vb'; vb.appendChild(badgeEstado(estadoGrupo)); vr.appendChild(vb); card.appendChild(vr);
  return card;
}

// Tabla COMPLETA por fases (todas las posiciones de TAP) vía `derivarTablaTAP`.
function tablaDetalleFases(bloque, familia) {
  const t = derivarTablaTAP(bloque);
  const scroll = document.createElement('div'); scroll.className = 'pe-tabla-scroll';
  const tbl = document.createElement('table'); tbl.className = 'pe-tabla';
  tbl.innerHTML = '<thead><tr>' + t.columnas.map((c) => `<th>${esc(c)}</th>`).join('') + '</tr></thead>';
  const tb = document.createElement('tbody');
  t.filas.forEach((f) => {
    const tr = document.createElement('tr');
    tr.innerHTML = f.map((v, i) => `<td${claseCeldaTand(familia, t.columnas[i], v, bloque)}>${v === '' || v == null ? '—' : (typeof v === 'number' ? round(v, 3) : esc(v))}</td>`).join('');
    tb.appendChild(tr);
  });
  tbl.appendChild(tb); scroll.appendChild(tbl); return scroll;
}

// Tabla COMPLETA por ítems (todas las mediciones: config/buje + valor + extras).
function tablaDetalleItems(bloque, a, familia) {
  const extraKeys = [];
  a.items.forEach((it) => it.extra && Object.keys(it.extra).forEach((k) => { if (!extraKeys.includes(k)) extraKeys.push(k); }));
  const columnas = [bloque.eje_x || 'Punto', `Valor${bloque.unidad ? ' (' + bloque.unidad + ')' : ''}`, ...extraKeys];
  const filas = a.items.map((it) => [it.label, it.value, ...extraKeys.map((k) => (it.extra ? it.extra[k] : null))]);
  // Quita columnas de VEREDICTO que la IA pudo filtrar al `extra` (p.ej. "Evaluación"
  // en bujes 2021): el veredicto vive en el diagnóstico, NO en la tabla (L-42).
  const limpia = quitarColumnasVeredicto({ columnas, filas });
  const scroll = document.createElement('div'); scroll.className = 'pe-tabla-scroll';
  const tbl = document.createElement('table'); tbl.className = 'pe-tabla';
  tbl.innerHTML = '<thead><tr>' + limpia.columnas.map((c) => `<th>${esc(c)}</th>`).join('') + '</tr></thead>';
  const tb = document.createElement('tbody');
  limpia.filas.forEach((f) => {
    const tr = document.createElement('tr');
    tr.innerHTML = f.map((v, i) => `<td${claseCeldaTand(familia, limpia.columnas[i], v, bloque)}>${v == null || v === '' ? '—' : (typeof v === 'number' ? round(v, 3) : esc(v))}</td>`).join('');
    tb.appendChild(tr);
  });
  tbl.appendChild(tb); scroll.appendChild(tbl); return scroll;
}

// Tabla completa del bloque tal como lo trae el informe (su unidad, todas sus series).
function tablaDetalle(bloque, familia) {
  const a = analizarBloque(bloque);
  return a.mode === 'fases' ? tablaDetalleFases(bloque, familia) : tablaDetalleItems(bloque, a, familia);
}

function cardDetalle(familia, grupo, entradas) {
  const filas = entradas.map((e) => filaDe(familia, e.inf, e.a, e.bloque));
  const card = cabeceraCard(familia, grupo, filas);
  entradas.forEach((e) => {
    if (entradas.length > 1) {
      const cap = document.createElement('div');
      cap.style.cssText = 'font-size:12px;font-weight:700;color:#334155;margin:10px 0 4px';
      cap.textContent = e.inf.label + (e.inf.config ? ' · ' + e.inf.config : '');
      card.appendChild(cap);
    }
    card.appendChild(tablaDetalle(e.bloque, familia));
  });
  card.appendChild(bloqueDiagnostico(familia, filas));
  return card;
}

// Panel por prueba: cada NIVEL DE TENSIÓN es un desplegable (acordeón), y DENTRO
// de cada nivel su PROPIO filtro de AÑO (solo los años en que ESE nivel se ensayó).
// "Todos los años" = resumen rango mín–máx + Σ pérdidas; un año = tabla completa
// (todas las posiciones de TAP). El primer nivel abre por defecto.
export function montarPanelPrueba(cont, familia, informes) {
  cont.innerHTML = '';
  const h = document.createElement('h2');
  h.textContent = NOMBRE[familia];
  h.style.cssText = 'margin:6px 0 8px;font-size:18px;color:#0f172a';
  cont.appendChild(h);

  const grupos = gruposDe(familia, informes); // Map(nivel → [{inf,bloque,a}])
  if (!grupos.size) {
    cont.appendChild(Object.assign(document.createElement('p'), { className: 'muted', textContent: `Sin datos de ${NOMBRE[familia]}.` }));
    return 0;
  }

  [...grupos.entries()].sort((a, b) => a[0].localeCompare(b[0])).forEach(([nivel, entradas], idx) => {
    entradas.sort((a, b) => ordenDe(a.inf) - ordenDe(b.inf));
    const estadoNivel = entradas
      .map((e) => filaDe(familia, e.inf, e.a, e.bloque).estado)
      .reduce((acc, s) => peorEstado(acc, s), 'na');

    const det = document.createElement('details'); det.className = 'pe-vp-acc'; det.open = idx === 0;
    const sum = document.createElement('summary'); sum.className = 'pe-vp-acc-sum';
    const niv = document.createElement('span'); niv.className = 'pe-fus-niv'; niv.textContent = nivel;
    sum.appendChild(niv); sum.appendChild(badgeEstado(estadoNivel));
    det.appendChild(sum);

    const body = document.createElement('div'); body.className = 'pe-vp-acc-body';
    const anios = [...new Set(entradas.map((e) => e.inf.ano).filter((a) => a != null))].sort((a, b) => a - b);
    const lblY = Object.assign(document.createElement('div'), { className: 'pe-vp-toolbar-lbl', textContent: 'Año (de este nivel)' });
    const yearbar = document.createElement('div'); yearbar.className = 'pe-vp-tabs';
    const content = document.createElement('div');
    const st = { year: 'all' };
    const render = () => {
      content.innerHTML = '';
      // Defensa en profundidad: si un nivel no se puede construir con los datos
      // actuales, muestra un aviso EN ESE nivel — NUNCA tumba el resto del panel
      // (antes una excepción en un nivel cortaba el bucle y ocultaba los demás).
      try {
        const sel = st.year === 'all' ? entradas : entradas.filter((e) => e.inf.ano === st.year);
        const card = st.year === 'all' ? cardResumen(familia, nivel, sel) : cardDetalle(familia, nivel, sel);
        // Tan δ — "Todos los años": además del resumen rango mín–máx, el DETALLE
        // COMPLETO de cada medición (toda sección, toda columna del informe, sin
        // comprimir ni dejar huecos) — pedido del director. Cada informe trae su
        // propia tabla self-consistente (no se fusionan secciones/unidades entre
        // informes → así no aparecen '—'). Se inserta ANTES del diagnóstico.
        if (familia === 'tand' && st.year === 'all') {
          const det = document.createElement('div');
          det.appendChild(Object.assign(document.createElement('div'), { className: 'pe-vp-toolbar-lbl', textContent: 'Detalle y evaluación por informe (todas las secciones)', style: 'margin:14px 0 2px' }));
          sel.forEach((e) => {
            const capn = document.createElement('div');
            capn.style.cssText = 'font-size:12px;font-weight:700;color:#334155;margin:12px 0 4px';
            capn.textContent = e.inf.label + (e.inf.config ? ' · ' + e.inf.config : '');
            det.appendChild(capn);
            det.appendChild(tablaDetalle(e.bloque, familia));
            // Evaluación conforme a norma de ESE informe/año (veredicto multi-norma
            // del propio ensayo) — pedido del director: una evaluación por cada año.
            det.appendChild(bloqueDiagnostico(familia, [filaDe(familia, e.inf, e.a, e.bloque)]));
          });
          const diag = card.querySelector('.pe-vp-diag');
          if (diag) card.insertBefore(det, diag); else card.appendChild(det);
        }
        const band = card.querySelector('.pe-fus-band'); if (band) band.remove(); // la banda ya es el encabezado del acordeón
        const wrap = document.createElement('div'); wrap.className = 'pe-fus'; wrap.appendChild(card);
        content.appendChild(wrap);
      } catch (e) {
        console.error('[Valores por prueba] no se pudo construir el nivel', nivel, e);
        content.innerHTML = '<p class="muted small">No se pudo construir la tabla de este nivel con los datos actuales.</p>';
      }
      [...yearbar.children].forEach((b) => b.classList.toggle('is-active', b.dataset.year === String(st.year)));
    };
    const mkY = (val, label) => {
      const b = document.createElement('button');
      b.className = 'pe-vp-tab pe-vp-tab-year'; b.dataset.year = String(val); b.textContent = label;
      b.onclick = () => { st.year = val; render(); };
      return b;
    };
    yearbar.appendChild(mkY('all', 'Todos los años'));
    anios.forEach((y) => yearbar.appendChild(mkY(y, String(y))));
    body.appendChild(lblY); body.appendChild(yearbar); body.appendChild(content);
    det.appendChild(body);
    render();
    cont.appendChild(det);
  });

  return grupos.size;
}
