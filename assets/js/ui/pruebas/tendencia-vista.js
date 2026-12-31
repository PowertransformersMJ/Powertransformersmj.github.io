// ══════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Pruebas Eléctricas · pestaña Tendencia (HTML y SVG)
// ──────────────────────────────────────────────────────────────
// Cuatro vistas, de lo general a lo particular (99 §305): el parque, el
// transformador, la tangente δ por sección y la tabla de umbrales. Solo hay
// presentación: qué se dibuja lo arma `domain/pruebas_electricas_vista.js`.
// Devuelve texto HTML ya escapado; no toca el DOM.
// ══════════════════════════════════════════════════════════════

import { UMBRALES as U } from '../../domain/pruebas_electricas_semaforo.js';
import { evaluarMultiNorma, segmentarPorCuerpo } from '../../domain/pruebas_electricas_multinorma.js';
import { ACCION_CORTA, lineasDe, cambiosDe, barrasUmbral } from '../../domain/pruebas_electricas_vista.js';
import { esc, criteriosPorNormaHtml } from './normas-html.js';

const cifra = (v) => String(+Number(v).toFixed(3));
const conUnidad = (v, u) => `${cifra(v)}${u === '%' ? '%' : ` ${u}`}`;

// Color por conexión (no por orden): si falta una, la otra no cambia de color.
const COLOR = { valor: '#257de0', delta: '#257de0', estrella: '#d9551a', otra: '#6b5bb5' };
const ZONA = { g: '#a7d7b5', a: '#f0dc8c', o: '#f6c08f', r: '#eea3a3' };
const ICONO = { g: '✓', a: '?', o: '▲', r: '✕', n: '·' };
const FAMILIAS = [
  ['tand', 'Tangente δ'], ['bushing', 'FP de bujes'], ['excitacion', 'Excitación'], ['relacion', 'Relación'], ['resistencia', 'R. devanados'],
  ['aislamiento', 'R. aislamiento'], ['nucleo', 'Núcleo'], ['reactancia', 'Reactancia'], ['collar', 'Collar']
];

/* ─── La curva ────────────────────────────────────────────────── */

/** Los años que comparten todas las gráficas de la unidad, para poder leerlas juntas. */
export function rangoDe(series) {
  const t = series.flatMap((s) => s.puntos.map((p) => p.t));
  if (!t.length) return null;
  const a = Math.min(...t), b = Math.max(...t), m = Math.max((b - a) * 0.06, 0.25);
  return [a - m, b + m];
}

/**
 * Curva en el tiempo real (no una casilla por informe), con la zona que la norma manda mirar.
 * @param {Array} series  salida de `lineasDe`
 * @param {{rango:number[], unidad:string, limite?:number, guia?:number, invertir?:boolean, ymax?:number, rotulo?:string}} o
 */
export function curvaSvg(series, { rango, unidad, limite = null, guia = null, invertir = false, ymax = null, rotulo = '', ancho = 500 }) {
  const W = ancho, H = 190, L = 44, R = 62, T = 14, B = 26, ys = series.flatMap((s) => s.puntos.map((p) => p.y));
  if (!ys.length || !rango) return '';
  const alto = Math.max(...ys), techo = ymax ?? (Math.max(alto * 1.12, (limite ?? 0) * 1.15, (guia ?? 0) * 1.3) || 1);
  const x = (t) => L + (t - rango[0]) / (rango[1] - rango[0]) * (W - L - R), y = (v) => H - B - v / techo * (H - T - B);
  const o = [`<svg class="tv-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`${rotulo}: ${series.map((s) => `${s.nombre} ${s.puntos.map((p) => `${p.x} ${conUnidad(p.y, unidad)}`).join(', ')}`).join(' · ')}`)}">`];
  const desde = guia ?? limite;
  if (desde != null) {
    const yl = y(desde);
    o.push(invertir ? `<rect x="${L}" y="${yl.toFixed(1)}" width="${W - L - R}" height="${(H - B - yl).toFixed(1)}" class="tv-zona"></rect>`
      : `<rect x="${L}" y="${T}" width="${W - L - R}" height="${(yl - T).toFixed(1)}" class="tv-zona"></rect>`);
  }
  const a0 = Math.ceil(rango[0]), a1 = Math.floor(rango[1]), paso = Math.max(1, Math.ceil((a1 - a0 + 1) / (W / 70)));
  for (let a = a0; a <= a1; a += paso) o.push(`<line x1="${x(a).toFixed(1)}" x2="${x(a).toFixed(1)}" y1="${T}" y2="${H - B}" class="tv-guia"></line><text x="${x(a).toFixed(1)}" y="${H - 9}" class="tv-ax" text-anchor="middle">${a}</text>`);
  o.push(`<line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" class="tv-base"></line><text x="${L - 6}" y="${H - B + 4}" class="tv-ax" text-anchor="end">0</text><text x="${L - 6}" y="${T + 8}" class="tv-ax" text-anchor="end">${cifra(+techo.toPrecision(3))}</text>`);
  const raya = (v, t) => o.push(`<line x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" class="tv-lim"></line><text x="${L + 4}" y="${(y(v) - 4).toFixed(1)}" class="tv-limt">${esc(t)}</text>`);
  if (guia != null) raya(guia, `investigar desde ${guia}`);
  if (limite != null) raya(limite, invertir ? `mínimo ${limite}` : `límite ${limite}`);
  const fin = series.map((s) => ({ s, p: s.puntos[s.puntos.length - 1] })).sort((p, q) => y(p.p.y) - y(q.p.y));
  let previo = -99;
  for (const f of fin) { f.ty = Math.max(y(f.p.y) + 4, previo + 13); previo = f.ty; }
  if (previo > H - 6) fin.forEach((f, i) => { f.ty = Math.min(f.ty, H - 6 - 13 * (fin.length - 1 - i)); });
  for (const s of series) {
    const c = COLOR[s.id] || COLOR.valor;
    if (s.puntos.length > 1) o.push(`<polyline points="${s.puntos.map((p) => `${x(p.t).toFixed(1)},${y(p.y).toFixed(1)}`).join(' ')}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round"></polyline>`);
    for (const p of s.puntos) o.push(`<circle cx="${x(p.t).toFixed(1)}" cy="${y(p.y).toFixed(1)}" r="4.5" fill="${c}" stroke="#fff" stroke-width="2"><title>${esc(`${series.length > 1 ? `${s.nombre} · ` : ''}${p.x}: ${conUnidad(p.y, unidad)}`)}</title></circle>`);
  }
  for (const f of fin) o.push(`<text x="${(x(f.p.t) + 9).toFixed(1)}" y="${f.ty.toFixed(1)}" class="tv-val">${cifra(f.p.y)}</text>`);
  return `${o.join('')}</svg>`;
}

const leyendaHtml = (series) => (series.length > 1
  ? `<p class="tv-ley">${series.map((s) => `<span><i style="background:${COLOR[s.id]}"></i>${esc(s.nombre)}</span>`).join('')}</p>` : '');

/** Curva mínima de una celda: solo la forma. */
function chispa(lineas) {
  const todos = lineas.flatMap((l) => l.puntos);
  if (todos.length < 2) return todos.length ? '<small>un solo dato</small>' : '';
  const t0 = Math.min(...todos.map((p) => p.t)), t1 = Math.max(...todos.map((p) => p.t)), y0 = Math.min(...todos.map((p) => p.y)), y1 = Math.max(...todos.map((p) => p.y));
  const x = (t) => (6 + (t1 > t0 ? (t - t0) / (t1 - t0) : 1) * 70).toFixed(1), y = (v) => (19 - (y1 > y0 ? (v - y0) / (y1 - y0) : 0.5) * 14).toFixed(1);
  return `<svg class="tv-chispa" viewBox="0 0 82 24" aria-hidden="true">${lineas.map((l) => {
    const u = l.puntos[l.puntos.length - 1], c = COLOR[l.id] || COLOR.valor;
    return `<polyline points="${l.puntos.map((p) => `${x(p.t)},${y(p.y)}`).join(' ')}" fill="none" stroke="${c}" stroke-width="1.6"></polyline><circle cx="${x(u.t)}" cy="${y(u.y)}" r="2.8" fill="${c}"></circle>`;
  }).join('')}</svg>`;
}

/* ─── El valor frente a su umbral ─────────────────────────────── */

function barraHtml(b) {
  const W = 500, x = (v) => 10 + Math.min(v, b.tope) / b.tope * (W - 20), q = x(b.valor), der = q > W - 90;
  return `${b.nombre ? `<p class="tv-bn">${esc(b.nombre)}</p>` : ''}<svg class="tv-svg" viewBox="0 0 ${W} 56" role="img" aria-label="${esc(`${b.nombre || 'Umbral'}: ${cifra(b.valor)}${b.unidad} · ${b.zonas.map((z) => z.texto).join(', ')}`)}">`
    + b.zonas.map((z) => {
      const ancho = x(z.hasta) - x(z.desde);
      return `<rect x="${(x(z.desde) + 1).toFixed(1)}" y="21" width="${Math.max(ancho - 2, 1).toFixed(1)}" height="12" rx="3" fill="${ZONA[z.nivel]}"></rect>`
        + (ancho > z.texto.length * 5.6 ? `<text x="${(x(z.desde) + ancho / 2).toFixed(1)}" y="49" class="tv-ax" text-anchor="middle">${esc(z.texto)}</text>` : '');
    }).join('')
    + `<path d="M${q.toFixed(1)} 20 l-6 -8 h12 z" class="tv-marca"></path><line x1="${q.toFixed(1)}" x2="${q.toFixed(1)}" y1="19" y2="35" class="tv-marca"></line>`
    + `<text x="${(q + (der ? -9 : 9)).toFixed(1)}" y="12" class="tv-val" text-anchor="${der ? 'end' : 'start'}">${cifra(b.valor)}${esc(b.unidad)}</text></svg>`;
}

/* ─── La tarjeta de una prueba ────────────────────────────────── */

const claseDir = (d) => (d === 'empeora' ? 'b-r' : d === 'mejora' ? 'b-g' : 'b-n');
const flecha = (d) => (d === 'empeora' ? '▲' : d === 'mejora' ? '▼' : '→');

function marcaTendencia(m) {
  if (m.tendencia == null) return '<span class="pe-diag-trend b-n">sin histórico</span>';
  // El signo dice hacia dónde fue el valor; el color, si eso es bueno o malo.
  const d = m.delta ? ` ${m.delta > 0 ? '+' : ''}${cifra(m.delta)}${m.key === 'reactancia' ? '%' : m.unidad === '%' ? '%' : ` ${esc(m.unidad)}`}` : '';
  return `<span class="pe-diag-trend ${claseDir(m.tendencia)}">${m.tendencia}${d}</span>`;
}

/** Una prueba completa: valor, curva, umbral, calificación por norma y acción. */
export function tarjetaHtml(m, rango) {
  const lineas = lineasDe(m), barras = barrasUmbral(m), a = m.accion, estado = m.estado;
  const ultimo = m.puntos[m.puntos.length - 1];
  const cambios = cambiosDe(m, lineas).filter((l) => l.cambios.length).map((l) => `<p class="tv-cambios">Entre ensayos${l.nombre ? ` en ${esc(l.nombre)}` : ''}: ${l.cambios.map((c) => `<span class="badge ${claseDir(c.dir)}">${esc(c.de)} a ${esc(c.a)} ${flecha(c.dir)}${c.deltaRel != null ? ` ${c.deltaRel > 0 ? '+' : ''}${esc(c.deltaRel)}%` : ''}</span>`).join(' ')}</p>`).join('');
  const curva = curvaSvg(lineas, { rango, unidad: m.unidad, limite: m.limite, guia: m.guia, invertir: m.invertir, rotulo: m.titulo });
  return `<article class="tv-card" data-prueba="${esc(m.key)}"><div class="tv-cab"><h4>${esc(m.titulo)}</h4> <span class="badge ${estado ? estado.clase : 'b-n'}">${esc(estado ? estado.etiqueta : 'sin dato')}</span></div>`
    + `<p class="tv-inf">informe ${esc(ultimo.x)} · resultado: ${esc(estado ? estado.etiqueta : 'sin dato')}${m.porConfirmar ? ' · <b>leído sin IA, sin confirmar</b>' : ''}</p>`
    + `<p class="tv-num">${m.vigente != null ? `<b>${esc(conUnidad(m.vigente, m.unidad))}</b> ` : ''}${marcaTendencia(m)}</p>`
    + leyendaHtml(lineas) + (curva || '<p class="muted small">El informe no trae un valor que se pueda graficar.</p>')
    + (m.limite == null && curva ? '<p class="muted small">Se califica contra la placa de cada buje: la norma no da un límite fijo.</p>' : '')
    + cambios + (m.proyeccion ? `<p class="tv-proy"><b>Proyección:</b> ${esc(m.proyeccion.texto)}</p>` : '')
    + (barras.length ? `<h5>Umbral</h5>${barras.map(barraHtml).join('')}` : '')
    + `<h5>Calificación por norma</h5>${criteriosPorNormaHtml(segmentarPorCuerpo(m))}`
    + (m.divergen ? '<p class="mn-div">Una norma acepta el valor y la otra no: manda la más estricta.</p>' : '')
    + `<div class="tv-acc ${esc(a.clase)}"><b>Acción ${esc(a.etiqueta.toLowerCase())}</b><p>${esc(a.texto || m.recomendacion)}</p></div></article>`;
}

/* ─── El transformador ────────────────────────────────────────── */

/** Los ensayos en su fecha real; los del mismo día van uno encima del otro. */
export function cronologiaHtml(nodos, rango) {
  const con = nodos.filter((n) => n.t != null);
  if (con.length < 2 || !rango) return '';
  const W = 1100, x = (t) => 30 + (t - rango[0]) / (rango[1] - rango[0]) * (W - 60), pila = new Map();
  const puntos = con.map((n) => { const k = pila.get(n.t) || 0; pila.set(n.t, k + 1); return { ...n, k }; });
  const H = 62 + Math.max(...puntos.map((p) => p.k)) * 17, y0 = H - 32, a0 = Math.ceil(rango[0]), a1 = Math.floor(rango[1]), paso = Math.max(1, Math.ceil((a1 - a0 + 1) / 12));
  const marcas = [];
  for (let a = a0; a <= a1; a += paso) marcas.push(`<line x1="${x(a).toFixed(1)}" x2="${x(a).toFixed(1)}" y1="${y0 - 7}" y2="${y0 + 7}" class="tv-base"></line><text x="${x(a).toFixed(1)}" y="${H - 6}" class="tv-ax" text-anchor="middle">${a}</text>`);
  return `<div class="tv-panel"><h4>Ensayos cargados</h4><div class="tv-cronow"><svg class="tv-svg tv-crono" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(con.map((n) => `${n.rotulo}: ${n.estado.etiqueta}`).join(', '))}"><line x1="30" x2="${W - 30}" y1="${y0}" y2="${y0}" class="tv-base"></line>${marcas.join('')}`
    + puntos.map((p) => `<circle cx="${x(p.t).toFixed(1)}" cy="${y0 - p.k * 17}" r="${p.vigente ? 8 : 6.5}" class="tv-dot-${esc(p.estado.dot)}"><title>${esc(`${p.rotulo} · ${p.estado.etiqueta}${p.vigente ? ' · vigente' : ''}`)}</title></circle>`).join('')
    + `</svg></div><p class="tv-ley">${[['g', 'dentro de norma'], ['a', 'vigilar'], ['o', 'investigar'], ['r', 'fuera de norma'], ['n', 'sin número en la norma']].filter(([d]) => con.some((n) => n.estado.dot === d)).map(([d, t]) => `<span><i class="tv-pt tv-fondo-${d}"></i>${t}</span>`).join('')}</p></div>`;
}

const tipoHtml = (a) => `<b class="tv-tipo tv-${esc(a.tipo)}">${esc(a.etiqueta)}</b>`;

export function planHtml(plan) {
  return `<div class="tv-panel"><h4>Plan de acción sugerido</h4><div class="tblwrap"><table class="tv-tabla tv-plan"><thead><tr><th scope="col">Tipo</th><th scope="col">Prueba</th><th scope="col">Qué hacer</th><th scope="col">Por qué</th></tr></thead><tbody>`
    + plan.map((a) => `<tr><td>${tipoHtml(a)}</td><td><b>${esc(a.prueba)}</b></td><td>${esc(a.que)}</td><td class="muted">${esc(a.por)}</td></tr>`).join('')
    + '</tbody></table></div><p class="muted small">Sale de los ensayos cargados en SGM. Es la sugerencia del tablero apoyada en las normas: ni NETA ATS ni IEEE C57.152 fijan cada cuánto repetir las pruebas eléctricas.</p></div>';
}

/** Tangente δ sección por sección, todas con la misma escala. */
export function seccionesHtml(secciones, rango, guia) {
  if (!secciones.length) return '';
  const techo = Math.max(...secciones.flatMap((s) => s.puntos.map((p) => p.y))) * 1.12;
  const ymax = Math.max(techo, guia * 1.3);
  return `<section class="tv-secciones"><h3>Tangente δ, sección por sección</h3><p class="muted small">Todas con la misma escala, primero la más alta. Es el valor a la mayor tensión de cada ensayo; corregido a 20 °C cuando el informe lo trae.</p><div class="tv-grid tv-grid3">`
    + secciones.map((s) => {
      const a = s.puntos[0], b = s.puntos[s.puntos.length - 1];
      return `<article class="tv-card"><div class="tv-cab"><h4>${esc(s.code)} <small>${esc(s.nombre)}</small></h4><b>${s.puntos.length > 1 ? `${cifra(a.y)} → ` : ''}${cifra(b.y)}%</b></div>`
        + curvaSvg([{ id: 'valor', nombre: s.code, puntos: s.puntos }], { rango, unidad: '%', guia, ymax, ancho: 340, rotulo: `Tangente δ ${s.code}` }) + '</article>';
    }).join('') + '</div></section>';
}

/* ─── El parque ───────────────────────────────────────────────── */

const RESULTADOS = [['3', 'fuera de norma'], ['2', 'investigar'], ['1', 'vigilar / verificar'], ['0', 'dentro de norma']];

const opcion = (v, t, actual) => `<option value="${esc(v)}"${String(actual) === String(v) ? ' selected' : ''}>${esc(t)}</option>`;

function celda(p) {
  if (!p) return '<td class="tv-sin">sin medir</td>';
  const d = p.estado ? p.estado.dot : 'n';
  return `<td title="${esc(p.estado ? p.estado.etiqueta : '')}"><span class="tv-cel"><i class="tv-ic tv-ic-${esc(d)}" aria-hidden="true">${ICONO[d] || '·'}</i><span class="sr-only">${esc(p.estado ? p.estado.etiqueta : 'sin dato')}</span> <b>${p.valor != null ? esc(conUnidad(p.valor, p.unidad)) : 'sin valor'}</b></span>${chispa(p.lineas)}</td>`;
}

/**
 * La tabla del parque.
 * @param {Array<{serie:string, subestacion:string, carga:string, fila?:object}>} unidades  ya ordenadas;
 *   `carga`: 'lista' | 'leyendo' | 'fallo'
 * @param {{sub:string, prueba:string, res:string}} filtro
 * @param {string|null} activa  serie abierta
 */
export function parqueHtml(unidades, filtro, activa) {
  const listas = unidades.filter((u) => u.carga === 'lista'), leyendo = unidades.filter((u) => u.carga === 'leyendo').length, fallo = unidades.filter((u) => u.carga === 'fallo');
  const estadoDe = (u) => (filtro.prueba ? (u.pruebas[filtro.prueba] || {}).estado : u.estado);
  const pasan = listas.map((u) => ({ ...u, ...u.fila, subestacion: u.subestacion })).filter((u) => (!filtro.sub || u.subestacion === filtro.sub) && (!filtro.prueba || u.pruebas[filtro.prueba]) && (filtro.res === '' || String((estadoDe(u) || {}).nivel) === filtro.res));
  // El núcleo y la reactancia se miden poco: su columna sale solo si alguna unidad las trae.
  const columnas = FAMILIAS.filter(([k]) => (filtro.prueba ? k === filtro.prueba : !['nucleo', 'reactancia'].includes(k) || listas.some((u) => u.fila.pruebas[k])));
  const subs = [...new Set(unidades.map((u) => u.subestacion).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const filas = pasan.map((u) => `<tr class="${u.serie === activa ? 'is-activa' : ''}"><th scope="row"><button type="button" class="tv-abrir" data-tv-serie="${esc(u.serie)}">${esc(u.serie)}</button><small>${esc([u.subestacion, u.ultimo ? `último ${u.ultimo}` : 'sin informes'].filter(Boolean).join(' · '))}</small></th>`
    + columnas.map(([k]) => celda(u.pruebas[k])).join('')
    + `<td class="tv-ac">${u.accion ? `${tipoHtml(u.accion)}<small>${u.accion.key ? `${esc(u.accion.prueba)}: ` : ''}${esc(u.accion.que)}</small>` : '<small>sin pruebas calificables</small>'}</td></tr>`).join('');
  return '<div class="tv-filtros">'
    + `<label>Subestación <select data-tv-f="sub">${opcion('', 'todas', filtro.sub)}${subs.map((s) => opcion(s, s, filtro.sub)).join('')}</select></label>`
    + `<label>Prueba <select data-tv-f="prueba">${opcion('', 'todas', filtro.prueba)}${FAMILIAS.map(([k, t]) => opcion(k, t, filtro.prueba)).join('')}</select></label>`
    + `<label>Resultado <select data-tv-f="res">${opcion('', 'todos', filtro.res)}${RESULTADOS.map(([k, t]) => opcion(k, t, filtro.res)).join('')}</select></label>`
    + `<span class="muted small">${leyendo ? `Leyendo ${leyendo} de ${unidades.length} transformadores…` : `${pasan.length} de ${unidades.length} transformadores cargados`}</span></div>`
    + (fallo.length ? `<p class="tv-aviso">No se pudo leer: ${esc(fallo.map((u) => u.serie).join(', '))}. Revisa la conexión y vuelve a abrir la pestaña.</p>` : '')
    + (filas ? `<div class="tblwrap"><table class="tv-tabla tv-parque"><thead><tr><th scope="col">Transformador</th>${columnas.map(([, t]) => `<th scope="col">${esc(t)}</th>`).join('')}<th scope="col">Acción sugerida</th></tr></thead><tbody>${filas}</tbody></table></div>`
      + '<p class="tv-ley tv-leyp"><span><i class="tv-ic tv-ic-g">✓</i>dentro de norma</span><span><i class="tv-ic tv-ic-a">?</i>vigilar o verificar</span><span><i class="tv-ic tv-ic-o">▲</i>investigar</span><span><i class="tv-ic tv-ic-r">✕</i>fuera de norma</span></p>'
      : (leyendo ? '' : `<p class="muted small">${unidades.length ? 'Ningún transformador cumple esos filtros.' : 'Todavía no hay transformadores cargados.'}</p>`));
}

/* ─── Umbrales y acciones por norma ───────────────────────────── */

const NADA = 'sin valor en la norma';
const LIMITES = {
  tand: [`hasta ${U.tand.guia}% (${U.tand.guiaAlta}% desde ${U.tand.kvAlta} kV)`, `más de ${U.tand.guia}% y hasta ${U.tand.limite}%`, `más de ${U.tand.limite}%`],
  bushing: ['cerca de la placa', `FP a más de ${U.bushing.dfpPlacaPct}% o capacitancia a más de ${U.bushing.dc1Pct}% de la placa`, `FP de ${U.bushing.fpRatioRetirar} veces la placa`],
  excitacion: [`externas hasta ${U.excitacion.limite}%`, `más de ${U.excitacion.limite}%`, NADA],
  relacion: [`hasta ${U.relacion.limite}%`, 'no aplica', `más de ${U.relacion.limite}%`],
  resistencia: [`hasta ${U.resistencia.limite}%`, `más de ${U.resistencia.limite}% y hasta ${U.resistencia.satisfactorio}%`, `más de ${U.resistencia.satisfactorio}%`],
  aislamiento: [`${U.aislamiento.minGohm} GΩ o más (devanado de más de 5 kV)`, `menos de ${U.aislamiento.minGohm} GΩ`, 'índice de polarización menor de 1'],
  nucleo: [`${U.nucleo.minMohm} MΩ o más`, `menos de ${U.nucleo.minMohm} MΩ (IEEE, en servicio: normal desde ${U.nucleo.normalMohm})`, NADA],
  reactancia: [`hasta ${U.reactancia.limite}% de la placa`, `más de ${U.reactancia.limite}%`, NADA],
  collar: [`hasta ${U.collar.limite} mW`, `más de ${U.collar.limite} mW`, NADA]
};

const fuentes = (key) => segmentarPorCuerpo(evaluarMultiNorma(key, null))
  .map((c) => { const p = [...new Set(c.opticas.map((o) => o.pagina).filter(Boolean))]; return p.length ? `${c.id} ${p.join(', ')}` : `${c.id}: sin criterio`; }).join(' · ');

export function umbralesHtml() {
  const filas = FAMILIAS.map(([k, t]) => {
    const [n, i, f] = LIMITES[k], a = ACCION_CORTA[k];
    return `<tr><th scope="row">${esc(t)}</th><td class="tv-zg">${esc(n)}</td><td class="tv-zo">${esc(i)}</td><td class="tv-zr">${esc(f)}</td><td>${esc(i === 'no aplica' ? 'no aplica' : a.investigar)}</td><td>${esc(a.rechaza)}</td><td class="muted small">${esc(fuentes(k))}</td></tr>`;
  }).join('') + ['sfra', 'drm', 'dfr'].map((k) => `<tr><th scope="row">${k.toUpperCase()}</th><td colspan="3">sin número en la norma: se compara la curva</td><td colspan="2">Comparar con fábrica y con el ensayo anterior.</td><td class="muted small">${esc(fuentes(k))}</td></tr>`).join('');
  return `<div class="tblwrap"><table class="tv-tabla tv-umbrales"><thead><tr><th scope="col">Prueba</th><th scope="col">Normal</th><th scope="col">Investigar</th><th scope="col">Fuera de norma</th><th scope="col">Acción al investigar</th><th scope="col">Acción fuera de norma</th><th scope="col">Página</th></tr></thead><tbody>${filas}</tbody></table></div>`;
}
