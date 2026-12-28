// ══════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Pruebas Eléctricas · Componente Semáforo
// ──────────────────────────────────────────────────────────────
// Renderiza la "Calificación global por prueba y año" (matriz del
// tablero) calculando CADA celda con el dominio puro
// (pruebas_electricas_semaforo.js). NO contiene reglas de negocio:
// solo presentación. Cambia de "datos hard-codeados" a "calificación
// derivada de los informes Firestore en vivo".
//
// Cada celda usa las clases del tablero original:
//   <span class="cellbox b-X"><span class="dot x"></span>texto</span>
// donde b-X / dot x vienen de ESTADOS (clase + dot) del dominio.
// ══════════════════════════════════════════════════════════════

import {
  ESTADOS,
  UMBRALES,
  calificarDrm,
  drmFueraDeReferencia,
  estadoGlobal
} from '../../domain/pruebas_electricas_semaforo.js';
import {
  evaluarMultiNorma, metricaPrueba, contextoPrueba, segmentarPorCuerpo, leidoSinConfirmar
} from '../../domain/pruebas_electricas_multinorma.js';
import { minNetaGohm, kvAT } from '../../domain/pruebas_electricas_schema.js';
import { ordenarInformes, informeVigente, informesVigentes, informesSinDia, ordenInforme, etiquetaFecha } from '../../domain/pruebas_electricas_bloques.js';
import { esc, insigniaCuerpo } from './normas-html.js';

// Mínimo NETA de aislamiento de un informe: prioriza la placa CONGELADA del propio
// informe (config móvil — cada despliegue su tensión), y cae a `opts.minNeta` (kv
// de la unidad) si el informe no trae identidad.
function minNetaDe(inf, opts) {
  if (inf && inf.identidad && inf.identidad.tensiones) {
    const m = minNetaGohm(kvAT(inf.identidad.tensiones));
    if (m != null) return m;
  }
  return (opts && typeof opts.minNeta === 'number') ? opts.minNeta : null;
}

/* ─── Definición de filas de la matriz (orden del tablero) ──────
 * El criterio de cada fila NO se escribe aquí: sale del catálogo multi-norma. */
const FILAS = [
  { key: 'tand',        label: 'Tangente δ (devanados)' },
  { key: 'bushing',     label: 'Factor de potencia de bujes (C1)' },
  { key: 'excitacion',  label: 'Corriente de excitación' },
  { key: 'relacion',    label: 'Relación de transformación' },
  { key: 'resistencia', label: 'Resistencia de devanados' },
  { key: 'aislamiento', label: 'Resistencia de aislamiento (CC)' },
  { key: 'nucleo',      label: 'Aislamiento del núcleo', soloConDato: true },
  { key: 'reactancia',  label: 'Reactancia de dispersión', soloConDato: true },
  { key: 'collar',      label: 'Collar caliente / bujes' },
  { key: 'drm',         label: 'DRM · conmutador (OLTC)' }
];

/* ─── Calificación de un informe por tipo de prueba ───────────── */
// Devuelve { estado, texto, cuerpos }. `estado` es el CONSOLIDADO (el más estricto
// de los criterios NETA e IEEE) sobre la métrica peor-caso — NUNCA la calificación
// textual del laboratorio/IA (L-36 / ADR-012). `cuerpos` es lo mismo separado por
// norma (`segmentarPorCuerpo`). `enDuda`: falta confirmar el dato, leer su detalle o tener
// con qué compararlo; ese resultado no puede borrar uno malo de antes (`maloSinRepetir`).
// Hasta 3 decimales: 0.504 no puede salir como «0.50» al lado de un «investigar».
const cifra = (v) => String(+v.toFixed(3));
export const UNIDAD_LEIDO = { tand: '%', excitacion: '%', relacion: '%', resistencia: '%', aislamiento: ' GΩ', collar: ' mW' };
function textoBuje(m, ctx) {
  const partes = [];
  if (ctx.fpRatioPlacaMax != null) partes.push(`FP ${ctx.fpRatioPlacaMax.toFixed(2)}× la placa`);
  else partes.push(m == null ? 'sin FP' : `${cifra(m)}% · sin FP de placa`);
  if (ctx.sinFpPlaca) partes.push(`${ctx.sinFpPlaca} sin FP de placa`);
  if (ctx.dc1MaxPct == null) partes.push('sin C1 de placa');
  else if (ctx.dc1MaxPct > UMBRALES.bushing.dc1Pct) partes.push(`ΔC1 ${ctx.dc1MaxPct.toFixed(1)}%`);
  if (ctx.sinC1Placa) partes.push(`${ctx.sinC1Placa} sin C1 de placa`);
  return partes.join(' · ');
}
// La relación puede cumplir contra la calculada y no entre fases: se dice cuál falló.
function textoRelacion(m, ctx) {
  if (m > UMBRALES.relacion.limite && !ctx.sinCalculada) return `${cifra(m)}%`;
  return `${cifra(Math.max(ctx.entreFasesPct ?? 0, ctx.externasPct ?? 0))}% entre fases`;
}
// Más de 3 % contra la placa o entre fases, o un cambio frente al ensayo anterior (IEEE, p. 44).
function textoReactancia(m, ctx) {
  const { limite, sinCambio } = UMBRALES.reactancia;
  const cambio = ctx.cambioPct > sinCambio ? `cambió ${ctx.cambio > 0 ? '+' : ''}${cifra(ctx.cambio)}% desde el ensayo anterior` : null;
  return [m != null && (m > limite || !cambio) ? `${cifra(m)}%` : null, cambio].filter(Boolean).join(' · ');
}
function textoMetrica(key, m, estado, ctx) {
  if (estado === ESTADOS.VERDE) return 'OK';
  if (key === 'bushing') return textoBuje(m, ctx);
  if (key === 'relacion') return textoRelacion(m, ctx);
  if (key === 'nucleo') return `${cifra(m)} MΩ`;
  if (key === 'aislamiento') return [m != null ? `${cifra(m)}GΩ` : null, ctx.ipMin != null ? `IP ${ctx.ipMin}` : null].filter(Boolean).join(' · ');
  if (key === 'collar') return `${cifra(m)}mW`;
  if (key === 'reactancia') return textoReactancia(m, ctx);
  return `${cifra(m)}%${key === 'excitacion' && ctx.forma && ctx.forma !== 'HLH' ? ' · patrón atípico' : ''}`;
}

function calificarPrueba(key, inf, opts = {}) {
  if (!inf) return { estado: ESTADOS.NEUTRAL, texto: 'n/d', cuerpos: segmentarPorCuerpo(evaluarMultiNorma(key, null)) };
  const base = { minClase: minNetaDe(inf, opts), anoUnidad: opts.anoUnidad ?? null, ...(opts.kvs ? { kvs: opts.kvs } : {}) };
  const ctx = contextoPrueba(key, inf, base);
  const m = metricaPrueba(key, inf, base);
  const mn = evaluarMultiNorma(key, m, ctx);
  const cuerpos = segmentarPorCuerpo(mn);
  // DRM: ni NETA ni IEEE fijan tiempos. Se muestra lo medido contra la referencia
  // del fabricante, sin veredicto de norma.
  if (key === 'drm') {
    const d = inf.drm || {};
    if (d.tiempo_min_ms == null && d.tiempo_max_ms == null) return { estado: ESTADOS.NEUTRAL, texto: 'n/d', cuerpos };
    const e = calificarDrm(d.tiempo_min_ms, d.tiempo_max_ms);
    const lo = d.tiempo_min_ms, hi = d.tiempo_max_ms;
    const ms = (lo != null && hi != null && lo !== hi)
      ? `${lo.toFixed(0)}–${hi.toFixed(0)}ms`
      : `${(hi ?? lo).toFixed(0)}ms`;
    const { min, max } = UMBRALES.drm;
    return { estado: e, texto: drmFueraDeReferencia(lo, hi) ? `${ms} · fuera de la referencia ${min}–${max} ms (por confirmar)` : ms, cuerpos };
  }
  const estado = (mn && mn.consolidado) ? mn.consolidado : ESTADOS.NEUTRAL;
  // Lectura marcada `verificar` por el informe/IA (posible error de digitación): nunca
  // un verde, pero la duda tampoco tapa un desbalance que ya hay que investigar.
  if (key === 'resistencia' && Array.isArray(inf.resistencia) && inf.resistencia.some((r) => r && r.verificar)) {
    return estado.nivel > ESTADOS.AMBAR.nivel
      ? { estado, texto: `${textoMetrica(key, m, estado, ctx)} · dato por verificar`, cuerpos, enDuda: true }
      : { estado: ESTADOS.AMBAR, texto: 'verificar', cuerpos, enDuda: true };
  }
  // Lo que leyó el lector local sin IA no aprueba una prueba hasta que alguien lo confirme.
  const leido = leidoSinConfirmar(inf, key);
  if (leido != null && estado.nivel < ESTADOS.AMBAR.nivel) return { estado: ESTADOS.AMBAR, texto: `se leyó ${cifra(leido)}${UNIDAD_LEIDO[key]} sin IA, confírmalo en «Editar datos»`, cuerpos, enDuda: true };
  if (estado === ESTADOS.NEUTRAL) return { estado, texto: 'n/d', cuerpos };
  // Sin el detalle (tomas, bujes, núcleo) el resumen solo no aprueba una prueba.
  if (inf.sin_detalle && estado.nivel < ESTADOS.AMBAR.nivel) return { estado: ESTADOS.AMBAR, texto: 'falta leer el detalle del informe', cuerpos, enDuda: true };
  // Se midió, pero falta con qué compararlo: la placa del buje (su único ámbar) o de la
  // reactancia, la relación calculada, o los GΩ cuando solo vino el índice de polarización.
  const sinReferencia = key === 'bushing' ? estado === ESTADOS.AMBAR : key === 'relacion' ? ctx.sinCalculada : ['reactancia', 'aislamiento'].includes(key) && m == null;
  const enDuda = leido != null || !!inf.sin_detalle || (estado.nivel <= ESTADOS.AMBAR.nivel && sinReferencia);
  return { estado, texto: textoMetrica(key, m, estado, ctx), cuerpos, ...(enDuda ? { enDuda } : {}) };
}

// Criterio de una fila en una línea por norma (el principal de cada una).
function criterioFila(key, minNeta, kvs) {
  return segmentarPorCuerpo(evaluarMultiNorma(key, null, { minClase: minNeta, kvAT: (kvs || [])[0] ?? null }))
    .map((c) => `<div class="mn-linea">${insigniaCuerpo(c.id)} ${esc(c.opticas[0].umbral)}</div>`).join('');
}

function cellHtml(estado, texto) {
  return `<span class="cellbox ${estado.clase}"><span class="dot ${estado.dot}"></span>${esc(texto)}</span>`;
}

/**
 * Renderiza la matriz de calificación a partir de los informes.
 * @param {HTMLElement} cont contenedor (.matrix)
 * @param {Array} informes informes de la unidad (se ordenan por fecha)
 */
export function renderMatriz(cont, informes, opts = {}) {
  if (!cont) return;
  const docs = ordenarInformes(informes);
  const anos = docs.map((d) => d.ano);
  const head = `<tr><th>Tipo de prueba</th>${anos.map((a) => `<th>${a}</th>`).join('')}<th>Criterio</th></tr>`;
  const minNeta = (opts && typeof opts.minNeta === 'number') ? opts.minNeta : null;
  // Núcleo y reactancia se hacen poco: su fila sale solo si algún informe las trae.
  const filas = FILAS.filter((f) => !f.soloConDato || docs.some((inf) => calificarPrueba(f.key, inf, opts).estado.nivel >= 0));
  const body = filas.map((fila) => {
    const celdas = docs.map((inf) => {
      const { estado, texto } = calificarPrueba(fila.key, inf, opts);
      return `<td>${cellHtml(estado, texto)}</td>`;
    }).join('');
    return `<tr><td class="cfg">${fila.label}</td>${celdas}<td class="muted small mn-crit">${criterioFila(fila.key, minNeta, opts && opts.kvs)}</td></tr>`;
  }).join('');
  cont.innerHTML = `<table><thead>${head}</thead><tbody>${body}</tbody></table>`;
}

/**
 * Estado global de UN informe (peor prueba). Mismo criterio que la matriz:
 * califica cada FILA con `calificarPrueba` y reduce con `estadoGlobal`.
 * @param {object} inf un informe con sus campos canónicos
 * @returns {object} estado del dominio (clase/dot/nivel/etiqueta)
 */
export function estadoInforme(inf, opts = {}) {
  if (!inf) return ESTADOS.NEUTRAL;
  const estados = {};
  FILAS.forEach((f) => { estados[f.key] = calificarPrueba(f.key, inf, opts).estado; });
  return estadoGlobal(estados);
}

/**
 * Lo malo que nadie repitió (decisión del Ingeniero, 99 §287): las pruebas que la última
 * jornada no midió (o midió en duda) y cuyo último resultado, de una fecha anterior, mandaba
 * investigar o estaba fuera de norma. No dice cómo está la unidad hoy, pero le quita el verde. Un resultado
 * en duda no borra uno malo de antes; si él mismo es malo, avisa y se dice que está en duda.
 * Los informes sin día que se avisan aparte (`informesSinDia`) no entran: ni acusan ni limpian.
 * @param {Array} informes
 * @param {object|function(object):object} [opts] lo que pide `calificarPrueba`, o cómo sacarlo de cada informe
 * @returns {Map<string, {inf:object, estado:object, texto:string, enDuda:boolean}>} por prueba, el peor de ese día
 */
export function maloSinRepetir(informes, opts = {}) {
  const jornada = informesVigentes(informes), sinDia = informesSinDia(informes), malo = new Map();
  const antes = ordenarInformes(informes).filter((inf) => !jornada.includes(inf) && !sinDia.includes(inf)).reverse();
  const ver = (key, inf) => ({ inf, ...calificarPrueba(key, inf, typeof opts === 'function' ? opts(inf) : opts) });
  const cuenta = (r) => r.estado.nivel > ESTADOS.AMBAR.nivel || (r.estado.nivel >= 0 && !r.enDuda);
  const cuando = (inf) => ordenInforme(etiquetaFecha(inf.fecha, inf.ano), inf.ano);
  for (const { key } of jornada.length ? FILAS : []) {
    if (jornada.some((inf) => cuenta(ver(key, inf)))) continue;
    const firmes = antes.map((inf) => ver(key, inf)).filter(cuenta);
    const [peor] = firmes.filter((r) => cuando(r.inf) === cuando(firmes[0].inf)).sort((a, b) => b.estado.nivel - a.estado.nivel || !!a.enDuda - !!b.enDuda);
    if (peor && peor.estado.nivel > ESTADOS.AMBAR.nivel) malo.set(key, { inf: peor.inf, estado: peor.estado, texto: peor.texto, enDuda: !!peor.enDuda });
  }
  return malo;
}

/**
 * Estado global de la unidad (para el chip): la peor prueba de TODOS los informes de la
 * última jornada. Es el mismo que muestra la tabla de calificación.
 * @param {Array} informes
 * @param {object} [opts] {minNeta} mínimo NETA de aislamiento de la unidad
 * @returns {object} estado del dominio
 */
export function estadoVigente(informes, opts = {}) {
  const jornada = informesVigentes(informes), estado = estadoGlobal(jornada.map((inf) => estadoInforme(inf, opts)));
  // Si falta leer uno de los del día, o quedó algo malo sin repetir, los demás no bastan para un verde.
  const dudoso = () => jornada.some((inf) => inf.sin_detalle) || maloSinRepetir(informes, opts).size > 0;
  return estado.nivel >= 0 && estado.nivel < ESTADOS.AMBAR.nivel && dudoso() ? ESTADOS.AMBAR : estado;
}

/**
 * Cronología de informes para la franja-timeline de la pestaña Tendencia.
 * Cada nodo lleva su estado global (peor prueba) y un marcador de vigente: los de la
 * última jornada que califican algo.
 * Función pura (sin DOM): ordena por fecha ascendente.
 * @param {Array} informes
 * @returns {Array<{ano:(number|null), fecha:(string|null), estado:object, vigente:boolean}>}
 */
export function lineaTiempoInformes(informes, opts = {}) {
  const docs = ordenarInformes(informes);
  const vigente = informeVigente(docs), jornada = informesVigentes(docs);
  return docs.map((inf) => {
    const estado = estadoInforme(inf, opts);
    return {
      ano: (inf.ano != null) ? inf.ano : null,
      fecha: inf.fecha ? String(inf.fecha) : null,
      estado,
      vigente: inf === vigente || (estado.nivel >= 0 && jornada.includes(inf))
    };
  });
}

export { calificarPrueba };
