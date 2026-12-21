// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Firma de ODT Afinia · «POR SUBSANAR» · SEGUIMIENTO (dominio PURO)
// ──────────────────────────────────────────────────────────────────────────────
// Pedido del Ingeniero (2026-12-21): «contabilices los pendientes por subsanar por ODT, es decir si son 3 ODT en el
// indicador aparezcan 3; si cada ODT tiene varios pendientes genera un indicador aparte … y la trazabilidad de cuando
// fueron subsanadas». Maqueta aprobada con su «Sí, constrúyela así».
//   · indicadoresObs: cada ODT cuenta UNA vez (abiertas, resueltas, registradas); los PUNTOS van aparte (pendientes,
//     subsanados por verificar, verificados) y la mediana de días entre registrar y resolver.
//   · porContratista: lo mismo repartido por contratista (el contratista sale del último corte de Indicadores; la obs
//     no lo guarda).
//   · textoSeguimiento: la línea de cada tarjeta. Una ODT RESUELTA ya no dice «Pendientes 3»: dice cuándo se resolvió.
//   · resueltasOrdenadas: la trazabilidad de las ODT resueltas (registrada, resuelta, días, cómo y por quién).
//   · lineaDeTiempo: los pasos de UN punto (registro, cada cambio del rastro y, si la ODT se resolvió sin que el punto
//     se verificara, ese cierre) y cuántos días lleva pendiente.
// Sin Firebase, sin DOM, sin red. Archivo NUEVO a propósito (L-102): a su vecino de antes (odt_afinia_obs.js) solo le
// pide nombres que ya existían.
// ══════════════════════════════════════════════════════════════════════════════

import { ESTADOS_OBS, ESTADOS_PUNTO, contar, estaAbierta, rastroOrdenado } from './odt_afinia_obs.js';

/** Un día en milisegundos (escrito como producto: el repo público no lleva literales de 8 cifras). */
export const DIA_MS = 24 * 60 * 60 * 1000;
/** Contratista de una ODT que no está en el corte de Indicadores. */
export const SIN_CONTRATISTA = 'Sin dato en el corte';

const esMs = (x) => typeof x === 'number' && Number.isFinite(x);
const num = (n) => Number(n || 0).toLocaleString('es-CO');
const plural = (n, uno, varios) => num(n) + ' ' + (n === 1 ? uno : varios);
const resueltaEnMs = (o) => (o && o.resolucion && esMs(o.resolucion.enMs) ? o.resolucion.enMs : null);
const esResuelta = (o) => !!o && o.estado === ESTADOS_OBS.RESUELTA;

/** Días completos entre dos instantes (ms), o null si falta alguno o el segundo es anterior. */
export function diasEntre(desdeMs, hastaMs) {
  if (!esMs(desdeMs) || !esMs(hastaMs) || hastaMs < desdeMs) return null;
  return Math.floor((hastaMs - desdeMs) / DIA_MS);
}

/** Mediana de una lista de números (null si está vacía). */
export function mediana(xs) {
  const v = (xs || []).filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/**
 * Los indicadores de la lista que ve la sesión. Cada ODT cuenta una vez; los puntos se cuentan aparte.
 * @param {object[]} lista  obs con su `resumen`, `creadoEnMs` y, si se resolvió, `resolucion.enMs`
 */
export function indicadoresObs(lista) {
  const out = {
    odtsAbiertas: 0, odtsResueltas: 0, odtsRegistradas: 0,
    puntosPendientes: 0, puntosPorVerificar: 0, puntosVerificados: 0, puntosRegistrados: 0,
    puntosResueltosSinVerificar: 0, medianaDiasResolucion: null
  };
  const dias = [];
  for (const o of lista || []) {
    if (!o) continue;
    const c = contar(o);
    out.odtsRegistradas++;
    out.puntosRegistrados += c.total;
    if (estaAbierta(o)) {
      out.odtsAbiertas++;
      out.puntosPendientes += c.pendientes;
      out.puntosPorVerificar += c.subsanados;
      out.puntosVerificados += c.verificados;
    } else if (esResuelta(o)) {
      out.odtsResueltas++;
      out.puntosResueltosSinVerificar += c.total - c.verificados;
      const d = diasEntre(o.creadoEnMs, resueltaEnMs(o));
      if (d !== null) dias.push(d);
    }
  }
  out.medianaDiasResolucion = mediana(dias);
  return out;
}

/**
 * Los indicadores por contratista. `empresaDe(nro)` da el contratista del último corte (o '' si no está).
 * @returns {Array<{contratista:string, odtsAbiertas:number, puntosPendientes:number, odtsResueltas:number, puntosResueltas:number}>}
 *          ordenado por nombre, con «Sin dato en el corte» al final
 */
export function porContratista(lista, empresaDe) {
  const filas = new Map();
  for (const o of lista || []) {
    if (!o || !(estaAbierta(o) || esResuelta(o))) continue;
    const e = (typeof empresaDe === 'function' && String(empresaDe(o.nro) || '').trim()) || SIN_CONTRATISTA;
    if (!filas.has(e)) filas.set(e, { contratista: e, odtsAbiertas: 0, puntosPendientes: 0, odtsResueltas: 0, puntosResueltas: 0 });
    const f = filas.get(e); const c = contar(o);
    if (estaAbierta(o)) { f.odtsAbiertas++; f.puntosPendientes += c.pendientes; } else { f.odtsResueltas++; f.puntosResueltas += c.total; }
  }
  return [...filas.values()].sort((a, b) => ((a.contratista === SIN_CONTRATISTA) - (b.contratista === SIN_CONTRATISTA)) || a.contratista.localeCompare(b.contratista, 'es'));
}

/**
 * La línea de seguimiento de una tarjeta. `fecha(ms)` da el texto de una fecha (la pantalla le pasa fechaHora).
 * ABIERTA: «Pendientes 3 · Subsanados por verificar 0 · Verificados 0 · registrada el … · lleva 6 días en la lista».
 * RESUELTA: «Resuelta el … , 12 días después de registrada · 3 puntos: ninguno verificado».
 */
export function textoSeguimiento(o, ahoraMs, fecha = (ms) => new Date(ms).toISOString()) {
  const c = contar(o);
  if (esResuelta(o)) {
    const en = resueltaEnMs(o);
    const d = diasEntre(o.creadoEnMs, en);
    return 'Resuelta' + (en !== null ? ' el ' + fecha(en) : '') + (d !== null ? ', ' + plural(d, 'día', 'días') + ' después de registrada' : '')
      + ' · ' + plural(c.total, 'punto', 'puntos') + ': ' + (c.verificados === 0 ? 'ninguno verificado' : num(c.verificados) + ' verificado' + (c.verificados === 1 ? '' : 's'));
  }
  const base = 'Pendientes ' + c.pendientes + ' · Subsanados por verificar ' + c.subsanados + ' · Verificados ' + c.verificados;
  if (!esMs(o && o.creadoEnMs)) return base;
  const d = diasEntre(o.creadoEnMs, ahoraMs);
  return base + ' · registrada el ' + fecha(o.creadoEnMs) + (d !== null ? ' · lleva ' + plural(d, 'día', 'días') + ' en la lista' : '');
}

/** Cómo se resolvió una ODT: con todos sus puntos verificados, cerrada en Afinia (lo dice la nota) o por decisión. */
export function comoSeResolvio(o) {
  const c = contar(o);
  if (c.total > 0 && c.verificados === c.total) return 'Puntos verificados';
  const nota = String((o && o.resolucion && o.resolucion.nota) || '');
  return /afinia/i.test(nota) ? 'Cerrada en Afinia' : 'Dada por resuelta';
}

/**
 * La trazabilidad de las ODT resueltas, la más recientemente resuelta primero.
 * @returns {Array<{id, nro, subestacion, puntos, verificados, registradaMs, resueltaMs, dias, como, por, nota}>}
 */
export function resueltasOrdenadas(lista) {
  return (lista || []).filter(esResuelta).map((o) => {
    const c = contar(o); const r = o.resolucion || {};
    const resueltaMs = resueltaEnMs(o);
    return {
      id: o.id, nro: o.nro, subestacion: o.subestacion || '', puntos: c.total, verificados: c.verificados,
      registradaMs: esMs(o.creadoEnMs) ? o.creadoEnMs : null, resueltaMs, dias: diasEntre(o.creadoEnMs, resueltaMs),
      como: comoSeResolvio(o), por: (r.por && r.por.nombre) || '', nota: typeof r.nota === 'string' ? r.nota : ''
    };
  }).sort((a, b) => (b.resueltaMs || 0) - (a.resueltaMs || 0));
}

/**
 * Los pasos de un punto, en orden: [{tipo:'registro'|'cambio'|'resuelta', enMs, por, entrada?}] y, si el punto sigue
 * PENDIENTE en una ODT abierta, cuántos días lleva así (`diasPendiente`; si no, null). `entrada` es la del rastro, tal
 * cual (la pantalla la escribe con su texto de siempre). Si la ODT se resolvió y el punto no quedó verificado, el
 * último paso lo dice.
 */
export function lineaDeTiempo(punto, obs, ahoraMs) {
  const pasos = [];
  if (punto) {
    pasos.push({ tipo: 'registro', enMs: esMs(punto.creadoEnMs) ? punto.creadoEnMs : null, por: (punto.creadoPor && punto.creadoPor.nombre) || '' });
    for (const e of rastroOrdenado(punto)) pasos.push({ tipo: 'cambio', enMs: esMs(e.enMs) ? e.enMs : null, por: (e.por && e.por.nombre) || '', entrada: e });
  }
  const estado = punto && punto.estado;
  if (punto && esResuelta(obs) && estado !== ESTADOS_PUNTO.VERIFICADO) {
    const r = obs.resolucion || {};
    pasos.push({ tipo: 'resuelta', enMs: resueltaEnMs(obs), por: (r.por && r.por.nombre) || '', estado });
  }
  let ultimoPendienteMs = punto && esMs(punto.creadoEnMs) ? punto.creadoEnMs : null;
  for (const p of pasos) if (p.tipo === 'cambio' && p.entrada && p.entrada.a === ESTADOS_PUNTO.PENDIENTE && esMs(p.enMs)) ultimoPendienteMs = p.enMs;
  const diasPendiente = punto && estaAbierta(obs) && estado === ESTADOS_PUNTO.PENDIENTE ? diasEntre(ultimoPendienteMs, ahoraMs) : null;
  return { pasos, diasPendiente };
}

/** Texto del paso que cierra la línea de un punto cuya ODT se resolvió sin verificarlo. */
export function textoPasoResuelta(paso) {
  return paso && paso.estado === ESTADOS_PUNTO.SUBSANADO
    ? 'La ODT se dio por resuelta con este punto subsanado y sin verificar'
    : 'La ODT se dio por resuelta con este punto sin subsanar';
}
