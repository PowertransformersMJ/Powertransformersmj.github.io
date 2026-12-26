// ══════════════════════════════════════════════════════════════
// PRUEBAS ELÉCTRICAS — Qué se midió en un bloque (o en un informe) · dominio puro
// ──────────────────────────────────────────────────────────────
// De las series y tablas que transcribió la IA saca el dato que las normas califican:
// la peor lectura de cada prueba y lo que hace falta para juzgarla (la placa del buje,
// el índice de polarización, la forma del patrón de excitación…). Lo usan la tarjeta
// de calificación, el detalle y los límites de las gráficas: una sola medición, un solo
// veredicto (99 §285).
//
// Lo que no se puede leer con seguridad (unidad desconocida, toma C2, lectura de 15 s)
// NO se adivina: queda sin dato. Funciones puras, sin DOM ni Firestore. node --test.
// ══════════════════════════════════════════════════════════════

import { metricaPrueba, contextoPrueba, evaluarMultiNorma, codigoSeccion, claveFila, filasCorregidas, marcaNucleo, conDuda } from './pruebas_electricas_multinorma.js';
import {
  llano, familiaPrueba, faseDe, devanadoDe, esNucleo, esIP, esDAR, esCapacitancia, factorGohm, minutosDe, tensionesKv,
  esFactorCorr, esLimiteNorma, esTope, esPrevio, deOtroEnsayo, anosDe, seriesDeHoy, sinLimites, valeSiEsUnica, sinNota, repiteSuCriterio, citaSuCriterio, deOtraFuente
} from './pruebas_electricas_rotulos.js';
import {
  limpio, sinToma, gruposDeFases, peorDesbalance, desbalancesPorDevanado, formaBloque, medirRelacion
} from './pruebas_electricas_fases.js';

const num = (v) => {
  if (v === '' || v == null || typeof v === 'boolean') return null;
  const n = Number(typeof v === 'string' ? v.trim().replace(',', '.') : v);
  return Number.isFinite(n) ? n : null;
};
const arr = (v) => (Array.isArray(v) ? v : []);
const mayor = (...v) => { const n = v.flat().map(num).filter((x) => x != null); return n.length ? Math.max(...n) : null; };
const menor = (...v) => { const n = v.flat().map(num).filter((x) => x != null); return n.length ? Math.min(...n) : null; };
const puntosDe = (b) => arr(b && b.series).flatMap((s) => arr(s && s.puntos).map((p) => ({ serie: String(s.nombre || ''), x: p && p.x, y: num(p && p.y), extra: (p && p.extra) || {}, p })));

// Serie que acompaña a la medición (temperatura, tensión, corriente, límite). Las palabras
// van al INICIO y las unidades entre paréntesis: «Tan δ @ 10 kV» y «FP a 20 °C» sí miden.
const RE_ACOMPANA = /^(temp|humedad|tension|voltaje|corriente|limite|(valor )?minim)|\(\s*(°\s*c|[kmµμu]?[av])\s*\)/;
const esAcompanante = (rotulo) => RE_ACOMPANA.test(llano(rotulo)) || esFactorCorr(rotulo);
// «Tensión 10 kV» acompaña si hay otra lectura; si es la única serie, es la lectura a esa tensión.
const sinAcompanantes = (series) => { const s = arr(series).filter((x) => x && !esAcompanante(x.nombre)); return s.some((x) => !esLimiteNorma(x.nombre) || citaSuCriterio(x.nombre)) ? s : arr(series).filter((x) => x && !esFactorCorr(x.nombre)); };

/* ─── Aislamiento: el GΩ y los índices (IP, DAR) no se mezclan ──── */

/** Factor a GΩ del bloque: su unidad o, si falta, la que diga el título entre paréntesis. */
function aGohm(b) {
  const f = factorGohm(b && b.unidad);
  if (f != null) return f;
  // La unidad puede venir en el nombre de las series («Aislamiento (GΩ)»), si todas dicen la misma.
  const entre = (t) => { const p = String(t || '').match(/\(([^)]*)\)\s*$/); return p ? factorGohm(p[1]) : null; };
  const dichos = new Set([b && b.unidad, ...arr(b && b.series).map((s) => s && s.nombre)].map(entre).filter((x) => x != null));
  if (dichos.size === 1) return [...dichos][0];
  if (String((b && b.unidad) || '').trim()) return f;
  const m = String((b && b.titulo) || '').match(/\(([^)]*)\)\s*$/);
  return m ? factorGohm(m[1]) : null;
}
/** Bloque que solo trae índices (IP, DAR): no tiene ohmios. */
const esBloqueIndice = (b) => aGohm(b) == null && [b && b.prueba, b && b.titulo].some((t) => esIP(t) || esDAR(t));

const RE_TIEMPO = /tiempo|time|minuto|segundo|\(\s*(s|seg|min)\s*\)/;
const RE_CON_MINUTOS = /\d\s*(min|minutos?|s|seg|segundos?)(?![a-z])/;
/** Minuto al que se tomó una lectura, si el informe lo dice (curva de megger), o null. */
function minutoDe(b, { serie, x }) {
  const eje = llano(b && b.eje_x);
  if (RE_CON_MINUTOS.test(llano(x))) return minutosDe(x);
  if (RE_TIEMPO.test(eje) && num(x) != null) {
    const xs = puntosDe(b).map((q) => num(q.x)).filter((v) => v != null);
    const enSegundos = /\(\s*(s|seg)|segundo/.test(eje) || (!/min/.test(eje) && Math.max(...xs) > 20);
    return minutosDe(x, enSegundos);
  }
  return RE_CON_MINUTOS.test(llano(serie)) ? minutosDe(serie) : null;
}

// Lecturas de resistencia de aislamiento de un bloque, en GΩ. Las normas hablan de la
// lectura de 1 minuto: la de 15 s o la de 10 min de una curva no se califican.
function lecturasGohm(b) {
  const f = aGohm(b);
  if (f == null) return [];
  // Primero se quita lo que no es una lectura de 1 minuto (IP, DAR, 10 min): no desplaza a ninguna.
  const vale = (s, p) => { const t = minutoDe(b, { serie: String(s.nombre || ''), x: p.x }); return ![s.nombre, p.x].some((r) => esIP(r) || esDAR(r)) && (t == null || Math.abs(t - 1) < 0.05); };
  const lecturas = arr(b.series).filter((s) => s && !esAcompanante(s.nombre)).map((s) => ({ ...s, puntos: arr(s.puntos).filter((p) => p && vale(s, p)) })).filter((s) => s.puntos.length);
  const ano = anoInforme(b), hoy = seriesDeHoy(b, sinLimites(lecturas));
  const A20 = (t) => /corr(?!ient)|20\s*°?\s*c(?![a-z])/.test(llano(t)) && !/(?<!\d)(?!20)\d+\s*°\s*c/.test(llano(t))
    && !deOtroEnsayo(t, ano) && !deOtraFuente(t) && !esTope(t) && !esFactorCorr(t) && !esIP(t) && !esDAR(t);
  const exA20 = (q) => { const k = Object.keys(q.extra).find((t) => A20(t) && num(q.extra[t]) != null && !repiteSuCriterio({ nombre: t, puntos: [{ y: q.extra[t] }] })); if (!k) return null; const m = k.match(/\(([^)]*)\)\s*$/); return num(q.extra[k]) * ((m && factorGohm(m[1])) || f) / f; };
  const puntos = puntosDe({ series: hoy });
  const conSerie = new Set(puntos.filter((q) => q.y != null && A20(q.serie)).map((q) => llano(q.x)));
  const crudos = puntos.filter((q) => A20(q.serie) || !conSerie.has(llano(q.x))).map((q) => { const y = exA20(q); return { ...q, y: y ?? q.y, a20: y != null || A20(q.serie) }; });
  return crudos.filter((q) => q.y != null)
    .map((q) => ({ rotulo: [q.serie, typeof q.x === 'number' ? '' : q.x].filter(Boolean).join(' · '), gohm: limpio(q.y * f), punto: q.p, ...(q.a20 ? { a20: true } : {}) }));
}
const rotuloConTitulo = (l, b) => (devanadoDe(l.rotulo) ? l.rotulo : [l.rotulo, devanadoDe(b.titulo)].filter(Boolean).join(' · '));

/** Aislamiento de los DEVANADOS que trae un bloque: [{rotulo, gohm, a20?}]; `a20`, ya corregido a 20 °C. */
export function lecturasAislamiento(b) {
  if (familiaPrueba(b) !== 'aislamiento' || esBloqueIndice(b)) return [];
  return lecturasGohm(b).filter((l) => !esNucleo(l.rotulo)).map((l) => ({ rotulo: rotuloConTitulo(l, b), gohm: l.gohm, ...(l.a20 ? { a20: true } : {}) }));
}

/** Aislamiento del NÚCLEO (MΩ, el menor) que trae un bloque, o null. */
export function nucleoMohm(b) {
  const familia = familiaPrueba(b);
  if (familia !== 'nucleo' && familia !== 'aislamiento') return null;
  // En ohmios a secas y sin decir «aislamiento» es la continuidad de la puesta a tierra.
  if (aGohm(b) === 1e-9 && !/aisl/.test(llano(`${b.prueba} ${b.titulo}`))) return null;
  const l = lecturasGohm(b).filter((q) => familia === 'nucleo' || esNucleo(q.rotulo));
  return menor(l.map((q) => limpio(q.gohm * 1000)));
}

/** El bloque de aislamiento solo con lo que se califica, en GΩ (sin IP, DAR ni núcleo). */
export function soloAislamiento(bloque) {
  const valen = new Map(esBloqueIndice(bloque) ? [] : lecturasGohm(bloque).filter((l) => !esNucleo(l.rotulo)).map((l) => [l.punto, l.gohm]));
  return {
    ...bloque,
    unidad: 'GΩ',
    series: arr(bloque && bloque.series)
      .map((s) => ({ ...s, puntos: arr(s.puntos).filter((p) => valen.has(p)).map((p) => ({ ...p, y: valen.get(p) })) }))
      .filter((s) => s.puntos.length)
  };
}

/** Peor (menor) índice de polarización que trae el informe, en series, extras o tablas. */
export function ipMinimo(bloques) {
  const vals = [];
  for (const b of arr(bloques).filter((x) => x && !x.evaluado && familiaPrueba(x) === 'aislamiento')) {
    const puntos = puntosDe(b);
    const conNombre = puntos.filter((q) => esIP(q.serie) || esIP(q.x));
    vals.push(...conNombre.map((q) => q.y));
    for (const q of puntos) for (const k of Object.keys(q.extra)) if (esIP(k)) vals.push(num(q.extra[k]));
    // Bloque aparte titulado «Índice de polarización», con series «Valor», «AT-T»…
    if (!conNombre.length && esBloqueIndice(b) && [b.prueba, b.titulo].some(esIP) && !esDAR(b.prueba)) {
      vals.push(...puntos.filter((q) => !esDAR(q.serie) && !esDAR(q.x) && !RE_CON_MINUTOS.test(llano(`${q.serie} ${q.x}`))).map((q) => q.y));
    }
    const cols = arr(b.tabla && b.tabla.columnas);
    cols.forEach((c, i) => { if (esIP(c)) for (const fila of arr(b.tabla.filas)) vals.push(num(arr(fila)[i])); });
  }
  return menor(vals.filter((v) => v > 0)); // un 0 es una casilla vacía, no un índice
}

/* ─── Collar caliente, siempre en mW ──────────────────────────── */
// Factor a mW de la unidad de potencia que diga un texto, o null si no dice ninguna. El
// orden importa: «milivatios» contiene «vatio».
const aMiliW = (texto) => {
  const t = llano(String(texto == null ? '' : texto).replace(/[µμ]/g, 'u'));
  if (/(^|[^a-z])uw(at+s?)?([^a-z]|$)|micro\s?(w|v)at/.test(t)) return 1e-3;
  if (/(^|[^a-z])mw(at+s?)?([^a-z]|$)|mil+i\s?(w|v)at/.test(t)) return 1;
  return /(^|[^a-z])w([^a-z]|$)|watt|vatio/.test(t) ? 1e3 : null;
};

/**
 * El bloque de collar con sus pérdidas en mW (sin la corriente de fuga). La unidad sale
 * del bloque, de la serie o del título. Sin ninguna son mW, que es como se le pide a la
 * IA; si el bloque declara otra cosa (µA, %), la serie no es una pérdida y se quita.
 */
export function soloCollar(bloque) {
  const unidad = String((bloque && bloque.unidad) || '').trim();
  const factor = (s) => aMiliW(unidad) ?? aMiliW(s.nombre) ?? aMiliW(bloque && bloque.titulo) ?? (unidad ? null : 1);
  return {
    ...bloque,
    unidad: 'mW',
    series: arr(bloque && bloque.series)
      .filter((s) => { const n = String((s && s.nombre) || ''); return s && !/[µμum]A(?![a-z])/.test(n) && !/corriente|current/i.test(n) && factor(s) != null; })
      .map((s) => { const f = factor(s); return f === 1 ? s : { ...s, puntos: arr(s.puntos).map((p) => (num(p.y) == null ? p : { ...p, y: limpio(num(p.y) * f) })) }; })
  };
}

/* ─── Factor de potencia de los devanados ─────────────────────── */

// ¿Es un factor de potencia? Fuera quedan la capacitancia, la corriente, los vatios, la
// placa, los límites y el factor de corrección. «Factor de pérdidas» sí lo es.
const esFP = (rotulo) => {
  const t = llano(rotulo).replace(/(factor|tangente|angulo) de perdidas?/g, 'fp');
  return !esCapacitancia(rotulo) && !RE_ACOMPANA.test(llano(rotulo)) && !esFactorCorr(t) && !(/limite/.test(t) && !valeSiEsUnica(rotulo))
    && !/^cap|corriente|perdida|watt|\((m?a|m?w)\)|placa|anterior/.test(t) && !(/nominal/.test(t) && !/tension|voltaje|kv/.test(t)); // «FP nominal» es el de placa
};
const anoInforme = (b) => num(b && b.informe && b.informe.ano);
// ¿Todo el bloque es de otro ensayo? Un título de «comparación con fábrica» no lo hace viejo
// si una de sus series lleva el año del informe, o si la otra serie es la de fábrica.
const bloqueDeOtroEnsayo = (b) => {
  const ano = anoInforme(b), a20 = arr(b && b.series).map((s) => String((s && s.nombre) || '')).filter((n) => esA20(n));
  if (!deOtroEnsayo(b && b.titulo, ano)) return false;
  const hoy = a20.filter((n) => !deOtroEnsayo(n, ano));
  return !hoy.length || (hoy.length === a20.length && !hoy.some((n) => ano != null && n.includes(String(ano))));
};
/** Los bloques con el año de su informe: sin él no se sabe qué rótulo es de un ensayo anterior. */
export const conAno = (bloques, ano) => arr(bloques).map((b) => (b && ano != null ? { ...b, informe: { ...b.informe, ano } } : b));
/** ¿El rótulo es de un factor de potencia ya corregido a 20 °C? */
export const esA20 = (rotulo) => { const t = sinNota(llano(rotulo)); return /corr(?!ient)|20\s*°?\s*c(?![a-z])/.test(t) && !esTope(rotulo) && esFP(rotulo) && !deOtraFuente(rotulo); };
// Sin «%» en ninguna parte y con todos sus valores por debajo de 0.05, es la tangente en
// absoluto (0.013 = 1.3 %), no un porcentaje: como «p.u.», no se adivina.
const enAbsoluto = (b, u) => {
  if (/%|10|‰/.test(u) || [b && b.titulo, ...arr(b && b.series).map((s) => s && s.nombre)].some((t) => /%/.test(String(t || '')))) return false;
  const v = arr(b && b.series).filter((s) => s && esFP(s.nombre || '')).flatMap((s) => arr(s.puntos)).map((p) => num(p && p.y)).filter((y) => y != null);
  return v.length > 0 && Math.max(...v.map(Math.abs)) < 0.05;
};
const RE_POR_UNIDAD = /^\(?\s*(p\.?\s?u\.?|por unidad|adimensional)\s*\)?$/;

/**
 * Las series del bloque que son factor de potencia de los devanados. Si el informe trae el
 * medido y el corregido a 20 °C (en otra serie o en el `extra` del punto), queda SOLO el
 * corregido: a esa temperatura dan su límite las dos normas. Cada serie que trae valores
 * corregidos queda marcada con `a20`. Las secciones que el informe corrigió en OTRO bloque
 * llegan en `b.informe.a20`. Con `crudas`, las lecturas sin corregir de esas secciones
 * no se quitan: vienen marcadas `sinCorregir` (se dibujan, no se califican).
 */
export function seriesFp(b, crudas = false) {
  const u = String((b && b.unidad) || '').trim();
  if (esCapacitancia(u) || /[mµ]?[AW]$/.test(u) || RE_POR_UNIDAD.test(llano(u)) || enAbsoluto(b, u)) return [];
  const lecturas = sinLimites(arr(b && b.series).filter((s) => s && esFP(s.nombre || '')));
  const corregidas = lecturas.filter((s) => esA20(s.nombre));
  const ano = anoInforme(b);
  const corHoy = (p) => Object.keys((p && p.extra) || {}).find((q) => esA20(q) && !deOtroEnsayo(q, ano) && num(p.extra[q]) != null && !repiteSuCriterio({ nombre: q, puntos: [{ y: p.extra[q] }] }));
  const conCor = (p) => corHoy(p) != null;
  const deHoy = corregidas.filter((s) => !deOtroEnsayo(s.nombre, ano));
  const conValor20 = [...deHoy.flatMap((s) => arr(s.puntos).filter((p) => p && num(p.y) != null)), ...lecturas.flatMap((s) => arr(s.puntos).filter(conCor))];
  const ya = new Set([...arr(b && b.informe && b.informe.a20), ...conValor20.map((p) => codigoSeccion(p.x))]);
  const vale = (p) => (conCor(p) && !deHoy.length) || !ya.has(codigoSeccion(p.x));
  const resto = lecturas.filter((s) => !corregidas.includes(s))
    .map((s) => ({ ...s, puntos: arr(s.puntos).filter((p) => p && (crudas || vale(p))).map((p) => (vale(p) ? p : { ...p, sinCorregir: true })) }))
    .filter((s) => s.puntos.length);
  return [...corregidas.map((s) => ({ ...s, a20: true })), ...resto.map((s) => {
    let a20 = false;
    const puntos = arr(s.puntos).map((p) => {
      const ex = (p && p.extra) || {};
      const k = corHoy(p);
      if (k == null || p.sinCorregir) return p;
      a20 = true;
      return { ...p, y: num(ex[k]), a20: true };
    });
    return { ...s, puntos, ...(a20 ? { a20 } : {}) };
  })];
}

/** Mayor FP (%) de HOY de un bloque; manda el corregido a 20 °C si lo trae. */
export const fpMaximo = (b) => mayor(seriesDeHoy(b, seriesFp(b)).flatMap((s) => arr(s.puntos).map((p) => p && p.y)));

/**
 * Todos los bloques de tan δ de UN informe en uno solo, con las series que se califican.
 * La misma tensión partida en dos bloques (AT en uno, MT/BT en otro) vuelve a ser una
 * serie; si dos series comparten sección, se distinguen con el título de su bloque. La
 * lectura sin corregir de una sección que el informe corrigió a otra tensión va aparte,
 * marcada `sinCorregir`: se dibuja, pero no se califica.
 * @param {Array} bloques  bloques de tan δ del informe
 * @param {number} [ano]  año del informe: lo rotulado con un año anterior es de otro ensayo
 * @returns {object|null}
 */
export function unirTand(bloques, ano = null) {
  const series = [], suyo = new Map();
  const secciones = (s) => new Set(s.puntos.map((p) => String(p.x)));
  const delInforme = conA20(conAno(bloques, ano));
  for (const b of delInforme) for (const s of seriesFp(b)) {
    const todo20 = !!s.a20 && esA20(s.nombre);
    const puntos = arr(s.puntos).filter(Boolean).map((p) => (todo20 ? { ...p, a20: true } : p));
    const igual = series.find((o) => o.nombre === s.nombre);
    if (igual && !puntos.some((p) => secciones(igual).has(String(p.x)))) { igual.puntos.push(...puntos); continue; }
    let nombre = igual ? `${s.nombre} · ${(b && b.titulo) || 'otro bloque'}` : s.nombre;
    for (let n = 2; series.some((o) => o.nombre === nombre); n += 1) nombre = `${s.nombre} (${n})`;
    series.push({ ...s, nombre, puntos }); suyo.set(nombre, s.nombre);
  }
  // La de fábrica o de otro año, si ya hay lectura de hoy, se dibuja sin calificarla. Lo dice
  // su propio nombre, no el título del bloque que se le añade cuando dos se llaman igual.
  const deHoy = new Set(seriesDeHoy({ informe: { ano }, eje_x: (arr(bloques)[0] || {}).eje_x }, series.map((s) => ({ ...s, nombre: suyo.get(s.nombre) ?? s.nombre }))).flatMap((s) => s.puntos));
  for (const s of series) s.puntos = s.puntos.map((p) => (deHoy.has(p) ? p : { ...p, deOtro: true }));
  const kvDe = (t) => { const m = llano(t).match(/(\d+(?:[.,]\d+)?)\s*kv/); return m ? num(m[1]) : null; };
  for (const b of delInforme) for (const s of seriesFp(b, true)) {
    const kv = kvDe(s.nombre);
    const puntos = s.puntos.filter((p) => {
      const suyas = p.sinCorregir ? series.filter((o) => o.puntos.some((q) => q.a20 && codigoSeccion(q.x) === codigoSeccion(p.x))).map((o) => kvDe(o.nombre)) : [];
      return kv != null && suyas.length && suyas.every((o) => o != null && o !== kv);
    });
    if (!puntos.length) continue;
    const igual = series.find((o) => o.nombre === s.nombre);
    if (igual) igual.puntos.push(...puntos); else series.push({ ...s, puntos });
  }
  return series.length ? { ...arr(bloques)[0], series } : null;
}

const puntosTandDeHoy = (bloques, ano) => arr((unirTand(bloques, ano) || {}).series).flatMap((s) => s.puntos.filter((p) => !p.deOtro && !p.sinCorregir));
/**
 * Con varios bloques de tan δ en el informe, cada uno sin las lecturas de otro ensayo que ya
 * tienen la de hoy en otro bloque: su fila de la tabla califica lo mismo que la tarjeta.
 * @returns {Map<object, object>} bloque → el mismo sin esas lecturas (solo los que cambian)
 */
export function tandSinOtroEnsayo(bloques, ano = null) {
  const bs = arr(bloques).filter((b) => familiaPrueba(b) === 'tand'), clave = (i, j, k) => `${i}|${j}|${k}`;
  if (bs.length < 2) return new Map();
  const marcados = bs.map((b, i) => ({ ...b, series: arr(b.series).map((s, j) => ({ ...s, puntos: arr(s && s.puntos).map((p, k) => (p ? { ...p, de: clave(i, j, k) } : p)) })) }));
  const fuera = new Set(arr((unirTand(marcados, ano) || {}).series).flatMap((s) => s.puntos.filter((p) => p.deOtro).map((p) => p.de)));
  return new Map(bs.map((b, i) => [b, { ...b, series: arr(b.series).map((s, j) => ({ ...s, puntos: arr(s && s.puntos).filter((_, k) => !fuera.has(clave(i, j, k))) })) }])
    .filter((_, i) => [...fuera].some((c) => c.startsWith(`${i}|`))));
}

// Secciones (CH, CHL…) que el bloque trae YA corregidas a 20 °C: el valor sin corregir
// que guardó el resumen del informe no debe volver a competir con ellas.
const seccionesA20 = (b) => seriesFp(b).filter((s) => s.a20 && !deOtroEnsayo(s.nombre, anoInforme(b)))
  .flatMap((s) => arr(s.puntos).filter((p) => p && num(p.y) != null && (p.a20 || esA20(s.nombre))).map((p) => codigoSeccion(p.x)));
// «% PF Corr.» que solo está en la tabla del informe: se lleva al `extra` de su sección.
function conTabla20(b) {
  const cols = arr(b && b.tabla && b.tabla.columnas), i = cols.findIndex((c) => esA20(c) && !deOtroEnsayo(c, anoInforme(b)));
  if (i < 0 || familiaPrueba(b) !== 'tand' || seriesFp(b).some((s) => s.a20)) return b;
  const filas = arr(b.tabla.filas).map(arr);
  const de = (x) => { const f = filas.filter((r) => r.some((c, j) => j !== i && llano(c) === llano(x))); return f.length === 1 ? num(f[0][i]) : null; };
  return { ...b, series: arr(b.series).map((s) => (!s || !esFP(s.nombre || '') ? s : { ...s, puntos: arr(s.puntos).map((p) => { const v = p && de(p.x); return v == null ? p : { ...p, extra: { ...p.extra, [cols[i]]: v } }; }) })) };
}
// Los bloques de tan δ de un informe, sabiendo cada uno qué secciones corrigió el otro (o
// las que ya decía `informe.a20`, si llega un bloque suelto).
// El bloque de fábrica o de otro año no corrige al de hoy (si solo hay de esos, sí cuentan).
function conA20(bloques) {
  const todos = arr(bloques).map(conTabla20), hoy = todos.filter((b) => !bloqueDeOtroEnsayo(b));
  const a20 = [...new Set((hoy.length ? hoy : todos).flatMap((b) => [...arr(b && b.informe && b.informe.a20), ...seccionesA20(b)]))];
  return todos.map((b) => ({ ...b, informe: { ...(b && b.informe), a20 } }));
}

/* ─── Bujes: cada uno contra SU placa ─────────────────────────── */
const soloC2 = (t) => /c2/i.test(String(t || '')) && !/c1/i.test(String(t || ''));

// Qué dice un rótulo de buje: FP o capacitancia, si es el valor de placa y si ya es una
// variación. «PF» en mayúsculas es factor de potencia; «pF», picofaradios.
const anoDe = (r) => Math.max(0, ...anosDe(String(r).replace(/((19|20)\d\d)\s*pF/g, '$1')));
// El límite, o el valor que repite la cifra que cita su rótulo: solo cuenta si no hay otra lectura.
const citaCriterio = (r) => esLimiteNorma(r) || sinNota(llano(r)) !== llano(r);
const esElLimite = (r, v) => (esTope(r) && !citaSuCriterio(r)) || repiteSuCriterio({ nombre: r, puntos: [{ y: v }] });
// De dos columnas iguales de años distintos, solo la más nueva; y si hay una sin año, esa,
// salvo que la otra lleve el año del informe.
const viejas = (rs, ano) => { const base = (r) => { const m = esLimiteNorma(r) ? null : magnitudBuje(r); return m ? m.mag + m.placa : ''; }; return new Set(rs.filter((r) => anoDe(r) && !(ano != null && anoDe(r) >= ano) && rs.some((o) => o !== r && base(o) && base(o) === base(r) && (!anoDe(o) || anoDe(o) > anoDe(r))))); };
function magnitudBuje(rotulo) {
  if (esFactorCorr(rotulo) || esPrevio(rotulo) || (esLimiteNorma(rotulo) && !valeSiEsUnica(rotulo))) return null; // multiplica al FP o lo limita: no es un FP
  const crudo = String(rotulo == null ? '' : rotulo);
  const farad = esCapacitancia(crudo) || /\(pf\)/.test(crudo) || /^cap/.test(llano(crudo));
  const t = sinNota(llano(crudo.replace(/[pnµμu]F(?![A-Za-z])|\(pf\)/g, ' ')));
  if (soloC2(crudo)) return null;
  const placa = /placa|nameplate|nominal|fabrica|factory|referencia|rated|(^|[^a-z])(np|nom|ref)([^a-z]|$)/.test(t);
  // «Límite de fábrica», «Ref. IEEE (límite 0.7 %)»: ni lectura ni placa.
  if (placa && (citaCriterio(rotulo) && (esLimiteNorma(rotulo) || !/placa|nominal|nameplate|fabrica|factory/.test(t)))) return null;
  const variacion = /[Δ∆]/.test(crudo.replace(/(tan|tg)\w*\s*[Δ∆]/gi, 'tan')) || /(^|[^a-z])(dif|desv|variac|delta|error)/.test(t.replace(/tan\s*delta/g, 'tan'));
  if (!farad && /(^|[^a-z])(tan\w*|tg|fp|f\.?\s?p\.?|pf|df|factor)([^a-z]|$)/.test(t)) return variacion ? null : { mag: 'fp', placa };
  if (farad || /(^|[^a-z0-9])(cap\w*|c1)([^a-z0-9]|$)/.test(t)) return { mag: variacion ? 'dcap' : 'cap', placa: placa && !variacion };
  return null;
}

/** Datos por buje de TODOS los bloques: [{fp:[], fpPlaca, cap, capPlaca, dcap}]. */
function leerBujes(bloques) {
  const bujes = new Map();
  arr(bloques).forEach((b, i) => {
    if (soloC2(b.titulo) || soloC2(b.prueba)) return;
    const dev = devanadoDe(b.titulo);
    const u = String(b.unidad || ''), deEste = new Set();
    const magY = esCapacitancia(u) ? 'cap' : (!u.trim() || /%|fp|tan|pf/i.test(u)) ? 'fp' : null;
    const fichaDe = (x) => {
      const r = llano(x);
      const base = /^[hxy]\d/.test(r) ? r : [dev || devanadoDe(x), r].join('|');
      // Mismo rótulo en otro bloque que ya trae su propio FP: son bujes distintos.
      let k = base;
      const previo = bujes.get(k);
      if (previo && previo.bloque !== i && !deEste.has(previo) && (previo.fp.length || previo.corregido.length) && magY === 'fp') k = `${base}#${i}`;
      if (!bujes.has(k)) bujes.set(k, { bloque: i, fp: [], corregido: [], caps: [], tope: [] });
      deEste.add(bujes.get(k));
      return bujes.get(k);
    };
    const anotar = (f, m, v, rotulo = '', columna = true) => {
      if (!m || v == null) return;
      // «Tan δ máx. (%)», «Cap. máx. (pF)»: solo cuenta si no hay otra lectura.
      if (!m.placa && (esElLimite(rotulo, v) || (columna && citaCriterio(rotulo)))) { f.tope.push([m, v]); return; }
      if (m.mag === 'fp') {
        if (m.placa) f.fpPlaca ??= v;
        else (/corr|20\s*°?\s*c(?![a-z])/.test(llano(rotulo)) && !deOtraFuente(rotulo) ? f.corregido : f.fp).push(v);
      } else if (m.mag === 'dcap') f.dcap ??= v;
      else if (m.placa) f.capPlaca ??= v;
      else f.caps.push([rotulo, v]);
    };
    const rotulos = [], ano = anoInforme(b), nombres = arr(b.series).map((q) => String(q.nombre || ''));
    const ajena = (n) => esPrevio(n) || esFactorCorr(n) || /^(temp|humedad)|\(\s*°\s*c\s*\)/.test(llano(n)) || (esLimiteNorma(n) && (!valeSiEsUnica(n) || /fabrica/.test(llano(n)))) || viejas(nombres, ano).has(n)
      || soloC2(n) || /(^|[^a-z])([mµμu]?a|m?w|k?v)\)|^k?v$|corriente|perdida/.test(llano(n));
    // «C1» a secas en un bloque de FP es el FP de C1, no su capacitancia.
    const magDe = (n) => {
      const dicha = magnitudBuje(n);
      return (dicha && !(dicha.mag === 'cap' && magY === 'fp' && !/cap/i.test(n) && !esCapacitancia(n)) && dicha) || (magY ? { mag: magY, placa: /placa|nominal|fabrica|nameplate|rated|(^|[^a-z])(np|nom)([^a-z]|$)/.test(llano(n)) } : null);
    };
    const leidas = arr(b.series).filter((s, _, t) => !ajena(String(s.nombre || '')) && !(t.length > 1 && repiteSuCriterio(s))).map((s) => { const n = String(s.nombre || ''), m = magDe(n); return { s, n, m, vieja: !!m && !m.placa && deOtroEnsayo(n, ano) }; });
    const deHoy = new Set(leidas.filter((l) => l.m && !l.m.placa && !l.vieja && (!esTope(l.n) || citaSuCriterio(l.n))).flatMap((l) => arr(l.s.puntos).filter((p) => p && num(p.y) != null).map((p) => `${l.m.mag}|${llano(p.x)}`)));
    for (const { s, n, m, vieja } of leidas) {
      for (const p of arr(s.puntos)) {
        if (soloC2(p.x)) continue;
        const f = fichaDe(p.x);
        if (vieja && deHoy.has(`${m.mag}|${llano(p.x)}`)) { // la placa del buje no envejece
          for (const k of Object.keys(p.extra || {})) { const q = magnitudBuje(k); if (q && q.placa) anotar(f, q, num(p.extra[k]), k); }
          continue;
        }
        if (!rotulos.some((r) => r.f === f)) rotulos.push({ r: llano(p.x), f });
        anotar(f, m, num(p.y), n, false);
        const v0 = viejas(Object.keys(p.extra || {}), ano);
        // «Tan δ 2019 a 20 °C» al lado de la de hoy es la del ensayo anterior (la placa sí vale).
        const deAntes = (k) => { const q = magnitudBuje(k); return !!q && !q.placa && !!m && !m.placa && q.mag === m.mag && num(p.y) != null && deOtroEnsayo(k, ano); };
        for (const k of Object.keys(p.extra || {})) if (!v0.has(k) && !deAntes(k)) anotar(f, magnitudBuje(k), num(p.extra[k]), k);
      }
    }
    // La tabla del informe completa lo que las series no traen (casi siempre, la placa).
    const v1 = viejas(arr(b.tabla && b.tabla.columnas), ano);
    const cols = arr(b.tabla && b.tabla.columnas).map((c) => (v1.has(c) ? null : magnitudBuje(c)));
    const filas = arr(b.tabla && b.tabla.filas).filter((f) => !arr(f).some(soloC2));
    if (!cols.some(Boolean)) return;
    const porPosicion = rotulos.length === filas.length;
    filas.forEach((fila, j) => {
      const celdas = arr(fila).map(llano);
      const hallado = rotulos.find((r) => r.r && celdas.includes(r.r)) || (porPosicion && !rotulos.some((r) => filas.some((q) => arr(q).map(llano).includes(r.r))) ? rotulos[j] : null);
      if (!hallado && rotulos.length) return;
      const rotulo = arr(fila).find((c, q) => !cols[q] && String(c).trim()) || `fila ${j}`;
      const f = hallado ? hallado.f : fichaDe(rotulo);
      const yaTieneFp = f.fp.length || f.corregido.length;
      cols.forEach((m, q) => { if (!(m && m.mag === 'fp' && !m.placa && yaTieneFp)) anotar(f, m, num(arr(fila)[q]), b.tabla.columnas[q]); });
    });
  });
  return [...bujes.values()].map((f) => {
    const tope = (mag) => f.tope.filter(([m]) => m.mag === mag).map(([, v]) => v);
    // Con varias capacitancias manda la que dice «medida»; si ninguna lo dice, la que más se aparta de la placa.
    const lejos = ([, v]) => Math.abs(v - (f.capPlaca ?? v)), dicha = f.caps.find(([r]) => /medid|actual|measured/.test(llano(r)));
    return { ...f, cap: (dicha || [...f.caps].sort((a, b) => lejos(b) - lejos(a))[0] || [])[1] ?? tope('cap')[0], dcap: f.dcap ?? tope('dcap')[0], fp: f.corregido.length ? f.corregido : f.fp.length ? f.fp : tope('fp') };
  });
}

/**
 * FP de bujes CANÓNICO a partir de los bloques de bushing/buje (ADR-013): el peor tan δ
 * medido y, contra la PLACA de cada buje, la peor desviación de FP y de capacitancia C1
 * (es como lo piden NETA e IEEE, 99 §285). Los campos contra placa solo salen si el
 * informe la trae; si la trae de unos bujes y de otros no, dice de cuántos falta. Puro y
 * portable: lo usan el shell y la Cloud Function. `null` si el informe no trae bujes.
 * @param {Array} bloques
 * @returns {{fp_max_pct:(number|null), dc1_max_pct:(number|null), dc1_aumento_max_pct?:number,
 *   dfp_placa_max_pct?:number, fp_ratio_placa_max?:number, bujes_sin_fp_placa?:number,
 *   bujes_sin_c1_placa?:number}|null}
 */
export function derivarBushing(bloques) {
  const bujes = leerBujes(arr(bloques).filter((b) => b && familiaPrueba(b) === 'bushing'))
    .map((f) => ({
      fp: mayor(f.fp),
      ratio: f.fpPlaca > 0 && f.fp.length ? f.fp.map((v) => v / f.fpPlaca) : null,
      dcap: f.capPlaca > 0 && f.cap != null ? (f.cap - f.capPlaca) / f.capPlaca * 100 : (f.dcap ?? null)
    })).filter((f) => f.fp != null || f.dcap != null);
  const fpMax = mayor(bujes.map((f) => f.fp));
  const ratios = bujes.flatMap((f) => f.ratio || []);
  const deltas = bujes.map((f) => f.dcap).filter((d) => d != null);
  if (fpMax == null && !deltas.length) return null;
  const sinFp = bujes.filter((f) => f.fp != null && !f.ratio).length;
  const sinC1 = bujes.filter((f) => f.dcap == null).length;
  return {
    fp_max_pct: fpMax != null ? +fpMax.toFixed(4) : null,
    dc1_max_pct: deltas.length ? +Math.max(...deltas.map(Math.abs)).toFixed(3) : null,
    ...(deltas.length ? { dc1_aumento_max_pct: +Math.max(...deltas).toFixed(3) } : {}),
    ...(ratios.length ? {
      dfp_placa_max_pct: +Math.max(...ratios.map((r) => Math.abs(r - 1) * 100)).toFixed(2),
      fp_ratio_placa_max: +Math.max(...ratios).toFixed(3)
    } : {}),
    ...(ratios.length && sinFp ? { bujes_sin_fp_placa: sinFp } : {}),
    ...(deltas.length && sinC1 ? { bujes_sin_c1_placa: sinC1 } : {})
  };
}

/* ─── Reactancia de dispersión / impedancia de cortocircuito ──── */

/** Diferencia % contra la placa y de cada fase contra el promedio de las tres. */
export function medirReactancia(b) {
  const esPlaca = (t) => /placa|nameplate|nominal|fabrica|garantiz/.test(sinToma(llano(t)));
  const rs = puntosDe(b).flatMap((q) => [q.serie, q.x]).map((t) => llano(t).replace(/\(.*|%/g, '').trim());
  const hayZ = rs.some((t) => /^(z|uk|zcc|ucc)$|impedan/.test(t)), sonRST = rs.includes('s') && rs.includes('t');
  const comp = (t) => { const n = llano(t).replace(/\(.*|%/g, '').trim(); return !sonRST && (/^(r|rcc)$|^resist/.test(n) || (hayZ && /^(x|xcc)$|^reactan/.test(n))); };
  const esDif = (t) => /[Δ∆]/.test(String(t)) || /(^|[^a-z])(dif|desv|variac|error)/.test(llano(t));
  const enPct = /%/.test((b && b.unidad) || '');
  // «Tensión de cortocircuito (%)» es la impedancia; «Tensión (V)», la del ensayo.
  const otraCosa = (t) => esAcompanante(t) && !/cort|imped|%|(^|[^a-z])(uk|u?cc|zcc)([^a-z]|$)/.test(llano(t));
  const medidas = seriesDeHoy(b, sinLimites(arr(b && b.series).filter((s) => s && !esPlaca(s.nombre) && !esDif(s.nombre) && !comp(s.nombre) && !otraCosa(s.nombre))));
  const puntos = puntosDe({ series: medidas }).filter((q) => q.y != null && !comp(q.x));
  const placaSerie = (x) => { const q = puntosDe(b).find((r) => esPlaca(r.serie) && !esDif(r.serie) && String(r.x) === String(x)); return q ? q.y : null; };
  const deExtra = (q, cumple) => { const k = Object.keys(q.extra).find((r) => cumple(r) && num(q.extra[r]) != null); return k == null ? null : { k, v: num(q.extra[k]) }; };
  const placaDe = (q) => {
    const e = deExtra(q, (k) => esPlaca(k) && !esDif(k));
    return e && (!/%/.test(e.k) || enPct) ? e.v : (placaSerie(q.x) ?? placaTabla(q.x));
  };
  // La placa también puede estar solo en la tabla del informe: en la fila de esa toma, o
  // en la única que hay.
  const iPlaca = arr(b && b.tabla && b.tabla.columnas).findIndex((c) => esPlaca(c) && !esDif(c) && (!/%/.test(c) || enPct));
  const placaTabla = (x) => {
    if (iPlaca < 0) return null;
    const filas = arr(b.tabla.filas).map(arr);
    const f = filas.find((r) => r.some((c, j) => j !== iPlaca && llano(c) === llano(x))) || (filas.length === 1 ? filas[0] : null);
    return f ? num(f[iPlaca]) : null;
  };
  const difPlaca = [], difPromedio = [];
  // El valor medido de cada toma, para compararlo con el ensayo anterior (IEEE §7.2.12.5).
  const valores = {};
  const par = devanadoDe(b && b.titulo) || devanadoDe(b && b.prueba);
  // Con la fase cuando la trae: el promedio de las tres puede tapar que una se movió (p. 42).
  const anotar = (x, dev, v, fase) => { valores[[par || dev, llano(x), llano(b && b.unidad), ...(fase ? [fase] : [])].join('|')] = limpio(v); };
  const enGrupo = new Set();
  const grupos = gruposDeFases({ ...b, series: medidas });
  for (const g of grupos.filter((q) => q.fases.length === 3)) {
    const prom = g.fases.reduce((a, f) => a + f.y, 0) / 3;
    if (!prom) continue;
    anotar(g.x, g.dev, prom);
    g.fases.forEach((f) => anotar(g.x, g.dev, f.y, f.fase || llano(f.nombre)));
    g.fases.forEach((f) => { enGrupo.add(f.punto); difPromedio.push(Math.abs(f.y - prom) / Math.abs(prom) * 100); });
    // El equivalente trifásico es el promedio de las tres fases: eso va contra la placa.
    const placa = g.fases.map((f) => placaDe({ x: f.punto.x, extra: f.punto.extra || {} })).find((v) => v);
    if (placa) difPlaca.push(Math.abs(prom - placa) / Math.abs(placa) * 100);
  }
  for (const q of puntos) {
    const dicho = deExtra(q, esDif);
    if (dicho) (/prom/.test(llano(dicho.k)) ? difPromedio : difPlaca).push(Math.abs(dicho.v));
    const placa = enGrupo.has(q.p) || faseDe(q.x) || faseDe(q.serie) ? null : placaDe(q);
    if (placa) difPlaca.push(Math.abs(q.y - placa) / Math.abs(placa) * 100);
    if (!enGrupo.has(q.p) && !faseDe(q.x) && !faseDe(q.serie)) anotar(q.x, devanadoDe(q.serie), q.y);
  }
  return { difPlaca: limpio(mayor(difPlaca)), difPromedio: limpio(mayor(difPromedio)), valores };
}

/* ─── Todo junto: bloque e informe se miden IGUAL ─────────────── */

/**
 * Lo que las normas califican, leído de un conjunto de bloques.
 * @param {Array} bloques
 * @returns {{medido:object, bushing:(object|null), ip_min:(number|null)}}
 */
export function medirBloques(bloques) {
  const bs = arr(bloques).filter((b) => b && !b.evaluado);
  const de = (f) => bs.filter((b) => familiaPrueba(b) === f);
  const medido = {};
  const poner = (k, o) => { if (Object.values(o).some((v) => v != null && (!Array.isArray(v) || v.length))) medido[k] = o; };
  const tand = conA20(de('tand'));
  // Con varios bloques se califica lo mismo que se dibuja: el del ensayo anterior no compite con el de hoy.
  poner('tand', { valor: tand.length > 1 ? mayor(puntosTandDeHoy(de('tand'), anoInforme(tand[0])).map((p) => p.y)) : mayor(tand.map(fpMaximo)), a20: tand.length ? tand[0].informe.a20 : [] });
  const exc = de('excitacion'), formas = exc.map(formaBloque).filter(Boolean);
  poner('excitacion', { valor: mayor(exc.map((b) => peorDesbalance('excitacion', b))), forma: formas.find((f) => f !== 'HLH') || formas[0] || null });
  const rel = de('relacion').map(medirRelacion);
  poner('relacion', { desviacion: mayor(rel.map((r) => r.desviacion)), entreFases: mayor(rel.map((r) => r.entreFases)), externas: mayor(rel.map((r) => r.externas)) });
  const porDevanado = {};
  for (const b of de('resistencia')) for (const [d, v] of Object.entries(desbalancesPorDevanado('resistencia', b))) porDevanado[d] = mayor(porDevanado[d], v);
  poner('resistencia', { porDevanado: Object.keys(porDevanado).length ? porDevanado : null });
  poner('aislamiento', { lecturas: bs.flatMap(lecturasAislamiento) });
  poner('nucleo', { mohm: menor(bs.map(nucleoMohm)) });
  const rea = de('reactancia').map(medirReactancia);
  poner('reactancia', { difPlaca: mayor(rea.map((r) => r.difPlaca)), difPromedio: mayor(rea.map((r) => r.difPromedio)) });
  // Sin placa ni tres fases no hay veredicto, pero el valor sirve para el próximo ensayo.
  const valores = Object.assign({}, ...rea.map((r) => r.valores));
  if (Object.keys(valores).length) medido.reactancia = { ...medido.reactancia, valores };
  poner('collar', { valor: mayor(de('collar').map(soloCollar).map((b) => puntosDe({ series: seriesDeHoy(b, sinLimites(sinAcompanantes(b.series))) }).map((q) => q.y)).flat()) });
  return { medido, bushing: derivarBushing(bs), ip_min: ipMinimo(bs) };
}

const conDatos = (o) => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v != null));

// Sección de tan δ que nombra un rótulo por devanados («AT-T» es CH). La de baja es CL en un
// equipo de dos devanados y CT en uno de tres.
const SECCION_DE = { AT: ['CH'], MT: ['CL'], BT: ['CT', 'CL'], 'AT/MT': ['CHL'], 'AT/BT': ['CHT', 'CHL'], 'MT/BT': ['CLT'] };
/** Código CH, CHL, CL, CLT, CT o CHT de un rótulo (CTH, CLH y CHX son los mismos), o ''. */
function seccionCanonica(rotulo) {
  const c = codigoSeccion(rotulo);
  if (!/^C[HLTXY]/.test(c)) return '';
  const l = c.slice(1).replace(/X/g, 'L').replace(/Y/g, 'T');
  return c.includes('+') ? c : `C${['H', 'L', 'T'].filter((x) => l.includes(x)).join('')}`;
}

/**
 * Los bloques sin las FILAS que una persona corrigió: en esas manda lo guardado, y las que
 * nadie tocó se siguen calificando. Una lectura que no dice de qué fila es también se
 * quita, porque podría ser justo la que se corrigió.
 */
function sinCorregidos(bloques, inf, kvs) {
  const propias = tensionesKv(inf && inf.identidad && inf.identidad.tensiones);
  const kv = propias.length ? propias : arr(kvs);
  const rotulosDe = (b) => [b && b.titulo, ...puntosDe(b).flatMap((q) => [q.serie, q.x])];
  const nombra = (ts, re) => ts.some((t) => re.test(llano(t)));
  const RE_MT = /(^|[^a-z0-9])(mt|media|secundario)(?![a-z0-9])/, RE_BT = /(^|[^a-z0-9])(bt|lv|baja|terciario|terc|y\d)(?![a-z0-9])/;
  return arr(bloques).map((b) => {
    const familia = familiaPrueba(b);
    // En un equipo de dos tensiones con AT, «X», «MT» y «BT» nombran el mismo devanado. Si
    // está rotulado MT–BT (13.8/0.48 kV) son los dos que hay.
    const guardados = arr(inf && inf[familia]).flatMap((r) => [r && r.devanado, r && r.asociado]);
    const conAT = [...guardados, ...arr(bloques).filter((o) => familiaPrueba(o) === familia).flatMap(rotulosDe)].some((t) => devanadoDe(t).includes('AT'));
    const tres = kv.length > 2 || (conAT && [guardados, ...arr(bloques).map(rotulosDe), arr(bloques).filter((o) => familiaPrueba(o) === familia).flatMap(rotulosDe)].some((ts) => nombra(ts, RE_MT) && nombra(ts, RE_BT)));
    const dos = !tres && conAT && kv.length !== 1;
    // El devanado también se puede decir con su tensión («13.8 kV») o con la letra (H, X, Y).
    const porTension = (t) => {
      if (kv.length < 2) return '';
      const n = [...String(t || '').matchAll(/\d+(?:[.,]\d+)?(?=[\d.,/\s-]*k?V)/gi)].map((m) => kv.findIndex((v) => Math.abs(num(m[0]) - v) <= v * 0.02)).filter((i) => i >= 0);
      return claveFila(n.map((i) => (i === 0 ? 'AT' : i === kv.length - 1 ? 'BT' : 'MT')).join('/'));
    };
    const porLetra = (t) => claveFila([...String(t || '').replace(/([HXATMB])\s+Y\s+(?=[HXAMB])/g, '$1 / ').matchAll(/(?<![A-Za-z0-9])[HXY](?![A-Za-z0-9])/g)].map((m) => ({ H: 'AT', X: 'MT', Y: 'BT' })[m[0]]).join('/'));
    const resuelve = (t) => claveFila(t) || porTension(t) || porLetra(t);
    const clave = (t) => { const c = resuelve(t); return dos ? c.replace('MT/BT', 'BT').replace('MT', 'BT') : c; };
    const filas = ['tand', 'relacion', 'resistencia', 'aislamiento'].includes(familia) ? filasCorregidas(inf, familia).filter(Boolean) : [];
    const nucleo = ['nucleo', 'aislamiento'].includes(familia) ? filasCorregidas(inf, 'nucleo').map((x) => (x ? 'nucleo:' + x : 'nucleo')) : [];
    if (!filas.length && !nucleo.length) return b;
    const corregidas = familia === 'tand' ? filas.map(seccionCanonica) : filas.map(clave);
    const partes = (c) => c.split('/'), dentro = (a, c) => partes(a).every((x) => partes(c).includes(x));
    const quitar = (s, p) => {
      const nombre = s.nombre || '', x = typeof p.x === 'number' ? '' : p.x;
      if (familia === 'tand') {
        const nombradas = (t) => [...new Set([...String(t || '').matchAll(/(?:^|[^A-Za-z])I?(C[HLTXY]{1,2})(?![A-Za-z])/g)].map((m) => seccionCanonica(m[1])).filter(Boolean))];
        const propia = [x, nombre].map((t) => seccionCanonica(t) || nombradas(t)[0]).find(Boolean);
        const dev = resuelve(x) || resuelve(nombre);
        // El título solo cuenta si la lectura no dice nada y él nombra UNA sección.
        const delTitulo = propia || dev ? [] : nombradas(b.titulo);
        const sec = propia || (delTitulo.length === 1 ? delTitulo[0] : '');
        if (sec) return corregidas.includes(sec);
        const dichas = (SECCION_DE[dev || resuelve(b.titulo)] || []).slice(0, tres ? 1 : 2);
        return !dichas.length || dichas.some((c) => corregidas.includes(c));
      }
      const rotulo = [nombre, x].filter(Boolean).join(' · ');
      // El núcleo es otra prueba, y cada pieza (núcleo, herrajes, yugo) otra lectura.
      if (familia === 'nucleo' || (familia === 'aislamiento' && esNucleo(rotulo))) {
        if (esNucleo(rotulo)) return nucleo.includes(marcaNucleo(rotulo));
        // La pieza la dice el título; si nombra varias, la lectura puede ser la de cualquiera.
        const piezas = marcaNucleo(b.titulo).replace(/^nucleo:?/, '').split('–').filter(Boolean);
        return nucleo.includes(marcaNucleo(b.titulo)) || (piezas.length > 1 && nucleo.some((n) => n === 'nucleo' || piezas.includes(n.slice(7))));
      }
      if (!filas.length) return false;
      let c = clave(rotulo) || clave(b.titulo) || clave(b.prueba);
      // «H1-H3» en un bloque titulado AT/BT: el par lo dice el título.
      if (familia === 'relacion' && !c.includes('/') && clave(b.titulo).includes('/') && dentro(c, clave(b.titulo))) c = clave(b.titulo);
      // «AT vs BT+Tierra» es la fila AT–Tierra; y «MT y BT» no dice de cuál de los dos es.
      if (familia === 'aislamiento' && c.includes('/') && /tierra|gnd|ground|\+\s*[tg]\b/.test(llano(rotulo)) && corregidas.includes(clave(rotulo.split(/(?:^|[^a-z])(?:vs|contra)[^a-z]|[-–]/i)[0]))) return true;
      if (familia === 'resistencia') return !c || corregidas.some((r) => dentro(r, c) || dentro(c, r));
      // De una relación puede faltar decir el otro devanado: «AT» puede ser AT/MT o AT/BT.
      return !c || corregidas.some((r) => r === c || (familia === 'relacion' && (dentro(c, r) || dentro(r, c))));
    };
    return { ...b, series: arr(b.series).map((s) => ({ ...s, puntos: arr(s && s.puntos).filter((p) => p && !quitar(s, p)) })).filter((s) => s.puntos.length) };
  });
}

/**
 * El informe con lo que se midió en todos sus bloques. El buje guardado cede ante el
 * recalculado (los informes viejos lo guardaron sin compararlo con la placa).
 * @param {object} inf  informe con campos canónicos
 * @param {Array} bloques
 * @param {number[]} [kvs]  tensiones de la unidad, si el informe no trae su placa
 */
export function completarInforme(inf, bloques, kvs = []) {
  const m = medirBloques(sinCorregidos(conAno(bloques, inf && inf.ano), inf, kvs));
  m.ip_min = ipMinimo(bloques); // «Editar datos» corrige los GΩ, no el índice
  const bushing = m.bushing || (inf && inf.bushing) ? { ...conDatos(inf && inf.bushing), ...conDatos(m.bushing) } : null;
  return { ...inf, medido: m.medido, ...(bushing ? { bushing } : {}), ...(m.ip_min != null ? { ip_min: m.ip_min } : {}) };
}

/**
 * Veredicto por norma de UN bloque, con la misma cuenta que la tarjeta del informe.
 * Lo que el informe trae repartido en otro bloque (el IP aparte, la placa del buje)
 * también cuenta: `conCriterios` lo adjunta como `bloque.informe`.
 * @param {object} bloque
 * @param {object} [base]  { minClase, kvs }
 * @returns {{familia:(string|null), valor:(number|null), ctx:object, mn:object}}
 */
export function medirBloque(bloque, base = {}) {
  const familia = (bloque && bloque.evaluado && bloque.evaluado.familia) || familiaPrueba(bloque);
  const resto = (bloque && bloque.informe) || {};
  const b = { ...(resto.kvs ? { kvs: resto.kvs } : {}), ...(resto.equipoNuevo ? { equipoNuevo: true } : {}), ...base };
  if (bloque && bloque.evaluado) { // gráfica de tendencia: se califica el informe vigente
    const { inf, valor, pendiente } = bloque.evaluado;
    const ctx = contextoPrueba(familia, inf, b);
    const mn = evaluarMultiNorma(familia, valor, ctx);
    // Lo leído sin IA y sin confirmar no sale en verde: igual que la tarjeta y el diagnóstico.
    return { familia, valor, ctx, mn: mn && { ...mn, consolidado: conDuda(familia, pendiente || inf, mn.consolidado) } };
  }
  const m = medirBloques([bloque]);
  const mini = {
    medido: m.medido,
    bushing: m.bushing ? { ...conDatos(resto.bushing), ...conDatos(m.bushing) } : null,
    ip_min: menor(m.ip_min, resto.ip_min)
  };
  const z = m.medido.reactancia;
  if (z && z.valores && resto.cambios) z.cambios = Object.fromEntries(Object.entries(resto.cambios).filter(([k]) => k in z.valores));
  const valor = metricaPrueba(familia, mini, b);
  const ctx = contextoPrueba(familia, mini, b);
  return { familia, valor, ctx, mn: evaluarMultiNorma(familia, valor, ctx) };
}

/** Contexto normativo de UN bloque (el equivalente a `contextoPrueba`). */
export const contextoBloque = (familia, bloque, base = {}) => medirBloque(bloque, base).ctx;
