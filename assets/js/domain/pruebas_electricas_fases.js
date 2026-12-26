// ══════════════════════════════════════════════════════════════
// PRUEBAS ELÉCTRICAS — Comparación entre fases de un bloque · dominio puro
// ──────────────────────────────────────────────────────────────
// Excitación, relación y resistencia se juzgan por cuánto se separan las fases. Eso
// solo tiene sentido DENTRO del mismo devanado y la misma toma. Los informes lo traen
// de muchas formas (una serie por fase, una por devanado, barras sueltas «MT-A»…);
// aquí se arman los grupos UNA vez, y de ahí salen la tabla, la gráfica y el
// veredicto, que por eso no se pueden contradecir (99 §285).
//
// Funciones puras, sin DOM ni Firestore. node --test.
// ══════════════════════════════════════════════════════════════

import { deltaExternas, fasesABC, formaExcitacion } from './pruebas_electricas_multinorma.js';
import { llano, faseDe, parDe, devanadoDe, restoDe, familiaPrueba, esCapacitancia, seriesDeHoy, sinLimites, deOtroEnsayo } from './pruebas_electricas_rotulos.js';

const num = (v) => {
  if (v === '' || v == null || typeof v === 'boolean') return null;
  const n = Number(typeof v === 'string' ? v.replace(',', '.') : v);
  return Number.isFinite(n) ? n : null;
};
const arr = (v) => (Array.isArray(v) ? v : []);
// Sin residuos de coma flotante: 0.5000000001 no es «más de 0.5».
export const limpio = (v) => (v == null ? null : +v.toFixed(6));

// Series que NO son una lectura de fase: valores de referencia, desviaciones y las
// magnitudes que la acompañan (potencia, tensión aplicada, temperatura del ensayo).
const RE_REFERENCIA = /teoric|theor|calculad|calculated|nameplate|expected|(^|[^a-z])calc([^a-z]|$)|placa|nominal|fabrica|referencia|(^|[^a-z])ref([^a-z]|$)|anterior|promedio|limite|desv|(^|[^a-z])dif|%/;
const RE_ACOMPANA = /\(kv\)|\(\s*°\s*c\s*\)|tension aplicada|^(temp|humedad|tension|voltaje)|^corriente (de (prueba|ensayo|inyec)|inyectada|aplicada)/;
const RE_POTENCIA = /perdid|(^|[^a-z])loss(es)?([^a-z]|$)|potencia|watt|vatio|\(\s*[mk]w\s*\)|(^|[^a-z])p\s*[-:,]?\s*w([^a-z]|$)|(fase|phase)\s*[abc123]\s*[-,]?\s*[mk]?w([^a-z]|$)/;
const suelta = (l) => new RegExp(`(^|[^a-z])${l}([^a-z]|$)`);
const [CON_U, CON_V, CON_W] = ['u', 'v', 'w'].map(suelta);
// Una «W» es la TERCERA FASE cuando otras series se llaman U y V; si no, son vatios.
function esPotencia(n, otros) {
  const hay = (re, no) => otros.some((o) => re.test(o) && !(no && no.test(o)));
  if (/(^|[^a-z0-9])[1-4]w[12]?(?![a-z0-9])/.test(n) && hay(/(^|[^a-z0-9])[1-4]u/) && hay(/(^|[^a-z0-9])[1-4]v/)) return false; // bornes 1U/1V/1W
  if (RE_POTENCIA.test(n)) return true;
  if (/\(\s*w\s*\)/.test(n)) return !(hay(/\(\s*u\s*\)/) && hay(/\(\s*v\s*\)/));
  if (!CON_W.test(n) || /^w$|(fase|phase|ph)\s*[-:.]?\s*w(?![a-z])/.test(n)) return false;
  return !(hay(CON_U, CON_V) && hay(CON_V, CON_U));
}
// «Fase A (TAP nominal)» es una medida hecha en esa toma, no un valor de placa.
export const sinToma = (n) => n.replace(/(tap|toma|posicion|pos|derivacion|corriente|tension|voltaje|potencia)\.?\s*(\w+\s*)?nominal/g, ' ');
const esLectura = (nombre, otros) => {
  const n = sinToma(llano(nombre));
  return !RE_REFERENCIA.test(n) && !RE_ACOMPANA.test(n) && !esPotencia(n, otros) && !esCapacitancia(nombre);
};

/** Las series que son la medida de hoy (si ninguna se reconoce como medida, todas). */
function seriesMedidas(bloque) {
  const todas = arr(bloque && bloque.series).filter((s) => arr(s && s.puntos).length);
  const otros = todas.map((s) => llano(s.nombre));
  const lecturas = todas.filter((s) => esLectura(s.nombre, otros));
  // Si todo es de fábrica o del ensayo anterior, cuenta; pero no su desviación ni su límite.
  const ano = num(bloque && bloque.informe && bloque.informe.ano), porFase = new Set(todas.map((s) => faseDe(s.nombre) || parDe(s.nombre)).filter(Boolean)).size >= 2;
  const ajena = (s) => { const t = llano(s.nombre); return /desv|(^|[^a-z])dif|%|limite/.test(t) || (/^promedio/.test(t) && porFase); };
  const hayHoy = enPct(bloque) || todas.some((s) => !ajena(s) && !deOtroEnsayo(s.nombre, ano));
  const deOtro = lecturas.length ? lecturas : hayHoy ? [] : todas.filter((s) => esLectura(llano(s.nombre).replace(/fabrica|anterior/g, ' '), otros));
  return seriesDeHoy(bloque, deOtro.length ? deOtro : todas);
}

/**
 * Lecturas comparables entre sí: mismo devanado, misma toma, una por fase.
 * @param {object} bloque
 * @returns {Array<{dev:string, x:*, fases:Array<{fase:(string|null), nombre:string, y:number, punto:object}>}>}
 */
export function gruposDeFases(bloque) {
  const series = seriesMedidas(bloque);
  const ns = series.map((s) => llano(s.nombre)), cor = (t) => /corregid|corrected|referid|\d\s*°\s*c/.test(t);
  const varias = series.length > 1 && !(ns.some(cor) && !ns.every(cor)) && !ns.every((t) => /(^|[^a-z])(tap|toma|pos\w*)\.?\s*\d/.test(t));
  // El nombre de la serie dice la fase solo si las series son fases DISTINTAS: una sola
  // serie llamada «R» es la resistencia, no la fase R.
  const faseSerie = (s) => faseDe(s.nombre) || parDe(s.nombre);
  const seriesSonFases = new Set(series.map(faseSerie).filter(Boolean)).size >= 2;
  // Entre dos fases (AB) se mide casi el doble que de fase a neutro (A): no se comparan.
  const entre = (t) => (parDe(t) ? 'par' : '');
  const grupos = new Map();
  for (const s of series) {
    const nombre = String(s.nombre == null ? '' : s.nombre);
    const faseS = seriesSonFases ? faseSerie(s) : null;
    if (seriesSonFases && !faseS) continue; // una serie que acompaña a las fases no es otra fase
    for (const p of arr(s.puntos)) {
      const y = num(p && p.y);
      if (y == null) continue;
      const x = String(p.x == null ? '' : p.x);
      const faseX = typeof p.x === 'number' ? null : (faseDe(x) || parDe(x));
      const dev = devanadoDe(nombre) || (typeof p.x === 'number' ? '' : devanadoDe(x));
      let clave;
      // «MT - Fase A» con x = «MT-A»: el eje repite la fase, no es una toma distinta.
      const toma = faseS && faseX ? restoDe(x) : x;
      if (faseS) clave = [dev, restoDe(nombre), toma, entre(nombre)];
      else if (faseX) clave = [dev, llano(nombre), restoDe(x), entre(x)];
      else if (varias) clave = [dev, '', x];
      else continue; // una sola serie sin fases: son tomas, no se comparan entre sí
      const k = clave.join('|');
      const resto = restoDe(x).replace(/\bdev\d\b/g, ' ').trim(); // el borne IEC no es una toma
      if (!grupos.has(k)) grupos.set(k, { dev, x: faseX ? (resto || dev || 'todas') : p.x, fases: [] });
      grupos.get(k).fases.push({ fase: faseDe(faseS ? nombre : faseX ? x : ''), nombre: faseS || !faseX ? nombre : x, y, punto: p });
    }
  }
  return [...grupos.values()].filter((g) => g.fases.length >= 2);
}

/* ─── Desbalance entre fases: UNA fórmula para tabla, gráfica y veredicto ─── */

/**
 * Desbalance % entre las fases de una misma medición, según la prueba:
 *   · excitación  → diferencia entre las fases EXTERNAS, sobre la mayor (IEEE p. 34)
 *   · resistencia → (máx − mín) / promedio: qué tanto se separan las fases entre sí,
 *     que es lo que piden NETA (p. 50) e IEEE (p. 28)
 *   · relación    → (máx − mín) / mín: cuánto se aparta una bobina de la vecina, que es
 *     lo que limita NETA D.3 (p. 50)
 * @returns {number|null}
 */
export function desbalanceFases(prueba, nombres, valores) {
  const v = arr(valores).map(num).filter((x) => x != null);
  if (v.length < 2) return null;
  const familia = familiaPrueba(prueba);
  if (familia === 'excitacion') return limpio(deltaExternas(fasesABC(nombres, arr(valores).map(num)), v));
  const max = Math.max(...v), min = Math.min(...v);
  const base = familia === 'relacion' ? Math.min(...v.map(Math.abs)) : Math.abs(v.reduce((a, b) => a + b, 0) / v.length);
  return base ? limpio((max - min) / base * 100) : null;
}
// Bloque que ya no grafica la lectura: trae el desbalance en %, o los vatios.
const enPct = (bloque) => /%/.test((bloque && bloque.unidad) || '');
const enVatios = (bloque) => /^\s*[mk]?w(att|$|[^a-z])/i.test((bloque && bloque.unidad) || '');
const mayorAbs = (bloque) => {
  const v = seriesMedidas(bloque).flatMap((s) => arr(s.puntos)).map((p) => num(p && p.y)).filter((y) => y != null).map(Math.abs);
  return v.length ? Math.max(...v) : null;
};
const deltaGrupo = (familia, g) => desbalanceFases(familia, g.fases.map((f) => f.nombre), g.fases.map((f) => f.y));

/**
 * Peor desbalance cuando las fases vienen como ÍTEMS sueltos («MT-A», «MT-B»…,
 * «BT-X0X1»…): se compara dentro de cada DEVANADO, nunca entre devanados.
 * @param {string} prueba
 * @param {Array<{label:*, value:*}>} items
 * @returns {number|null}
 */
export function desbalancePorDevanado(prueba, items) {
  return peorDesbalance(prueba, { series: [{ nombre: '', puntos: arr(items).map((it) => ({ x: String(it.label == null ? '' : it.label), y: it.value })) }] });
}

/** Mayor desbalance de un bloque, entre todas sus tomas y devanados, o null. */
export function peorDesbalance(prueba, bloque) {
  if (enVatios(bloque)) return null;
  if (enPct(bloque) && familiaPrueba(prueba) !== 'relacion') return mayorAbs(bloque);
  const d = gruposDeFases(bloque).map((g) => deltaGrupo(prueba, g)).filter((x) => x != null);
  return d.length ? Math.max(...d) : null;
}

/** Mayor desbalance por devanado: { AT: 1.2, MT: 0.4 }. */
export function desbalancesPorDevanado(prueba, bloque) {
  const out = {};
  if (enPct(bloque)) {
    const d = mayorAbs(bloque);
    return d == null ? out : { [devanadoDe(bloque.titulo) || '']: d };
  }
  for (const g of gruposDeFases(bloque)) {
    const d = deltaGrupo(prueba, g);
    const dev = g.dev || devanadoDe(bloque && bloque.titulo) || '';
    if (d != null && (out[dev] == null || d > out[dev])) out[dev] = d;
  }
  return out;
}

/** Desbalance en cada posición del eje X (el peor, si hay varios devanados). */
export function desbalancePorToma(prueba, bloque) {
  const out = new Map();
  for (const g of gruposDeFases(bloque)) {
    const d = deltaGrupo(prueba, g), k = String(g.x);
    if (d != null && (!out.has(k) || d > out.get(k).y)) out.set(k, { x: g.x, y: d });
  }
  return [...out.values()];
}

/** Forma del patrón de excitación de un bloque: 'HLH' solo si TODAS las tomas lo son. */
export function formaBloque(bloque) {
  const formas = gruposDeFases(bloque).map((g) => {
    const vals = g.fases.map((f) => f.y);
    return formaExcitacion(fasesABC(g.fases.map((f) => f.nombre), vals), vals);
  }).filter(Boolean);
  return formas.length ? (formas.find((f) => f !== 'HLH') || 'HLH') : null;
}

/* ─── Relación: desviación contra la calculada ────────────────── */

// «%DIF», «Desviación (%)», «% Error», «Δ%»… NO «Diferencia de fase (min)», que es un
// ángulo, ni «Variación de tensión (%)», que es la toma, ni la desviación contra el promedio.
const RE_DESV = /(^|[^a-z])(dif|diferencia|desv|desviacion|error|err)([^a-z]|$)/;
const RE_DESV_PCT = /[δ∆]|(^|[^a-z])(dev|deviation|variac\w*|dif\w*|desv\w*)([^a-z]|$)/;
const RE_OTRA = /angul|minut|\(min\)|grados|\bma\b|tension|voltaje|\(k?v\)|prom|anterior|previo/;
const sinFase = (t) => t.replace(/(fase|phase|ph)\s*[-:.]?\s*[abcrstuvw123](?![a-z0-9])/g, ' ');
function esDesviacion(k) {
  const t = sinFase(llano(k));
  return (RE_DESV.test(t) || (/%/.test(t) && RE_DESV_PCT.test(t))) && !/fase/.test(t) && !RE_OTRA.test(t);
}
const RE_TEORICA = /teor|theor|calculad|calculated|(^|[^a-z])calc([^a-z]|$)|esperad|expected|^(nominal|placa)$|(^|[^a-z])(rel|relac\w*|ratio|ttr)([^a-z].*)?[^a-z](placa|nominal|nameplate)|(nominal|nameplate|rated) ratio/;
const RE_NO_TEORICA = /volt|corriente|current|potencia|limite|minim|maxim|medid|measured/;
const esTeorica = (k) => { const t = sinToma(llano(k).replace(/(rel\w*|ratio)\.? de (tension|voltaje)\w*/, 'relacion')).trim(); return RE_TEORICA.test(t) && !RE_OTRA.test(t) && !RE_NO_TEORICA.test(t); };

/**
 * La relación teórica y el %DIF a veces no vienen en el punto sino en una serie aparte o
 * en la tabla del informe: se llevan al `extra` del punto de su toma y su fase, que es
 * donde los buscan el veredicto y la gráfica. No muta; devuelve solo las series medidas.
 */
export function conAcompanantes(bloque) {
  const series = arr(bloque && bloque.series);
  if (enPct(bloque)) return bloque;
  const tipo = (n) => (esDesviacion(n) ? '%DIF' : esTeorica(n) ? 'Relación teórica' : null);
  const aparte = series.filter((s) => tipo(s && s.nombre)), propias = series.filter((s) => !tipo(s && s.nombre));
  const cols = arr(bloque && bloque.tabla && bloque.tabla.columnas).map((c, i) => ({ i, n: c, t: tipo(c) }));
  const filas = arr(bloque && bloque.tabla && bloque.tabla.filas).map(arr);
  if (!propias.length || (!aparte.length && !cols.some((c) => c.t))) return bloque;
  const cabe = (rotulo, s, p) => { // ¿el acompañante es de la misma fase y devanado?
    const f = faseDe(rotulo) || faseDe(sueltaFinal(rotulo)), mia = faseDe(s.nombre) || (typeof p.x === 'string' ? faseDe(p.x) : null);
    const d = devanadoDe(rotulo), mio = devanadoDe(s.nombre);
    return (!f || !mia || f === mia) && (!d || !mio || d === mio);
  };
  // La fila de la tabla: la que tiene la toma del punto en su columna de posición (o la primera).
  const iPos = Math.max(0, cols.findIndex((c) => /tap|toma|posic|^pos/.test(llano(c.n)) && !c.t));
  const enTabla = (t, s, p) => {
    const de = filas.filter((f) => llano(f[iPos]) === llano(p.x));
    const v = [...new Set(cols.filter((c) => c.t === t && cabe(c.n, s, p)).flatMap((c) => de.map((f) => num(f[c.i]))).filter((x) => x != null))];
    return v.length === 1 ? v[0] : null; // varias filas para la misma toma: no se adivina
  };
  return {
    ...bloque,
    series: propias.map((s) => ({
      ...s,
      puntos: arr(s.puntos).map((p) => {
        if (!p || desviacionPunto(p) != null) return p;
        const extra = {};
        for (const t of ['%DIF', 'Relación teórica']) {
          const a = aparte.filter((q) => tipo(q.nombre) === t && cabe(q.nombre, s, p))
            .map((q) => arr(q.puntos).find((r) => String(r && r.x) === String(p.x))).find((r) => r && num(r.y) != null);
          const v = a ? num(a.y) : enTabla(t, s, p);
          if (v != null) extra[t] = v;
        }
        return Object.keys(extra).length ? { ...p, extra: { ...(p.extra || {}), ...extra } } : p;
      })
    }))
  };
}
const sueltaFinal = (r) => (String(r == null ? '' : r).match(/[^A-Za-z]([ABC])\s*$/) || [])[1] || ''; // «%DIF A»

/** Clave `extra` con la desviación que YA reporta el informe de relación, o null. */
export function claveDesviacion(series) {
  for (const s of arr(series)) for (const p of arr(s.puntos)) {
    const k = Object.keys((p && p.extra) || {}).find((x) => esDesviacion(x) && num(p.extra[x]) != null);
    if (k) return k;
  }
  return null;
}

/** Desviación % de un punto de relación contra la calculada: la del informe o la derivada. */
export function desviacionPunto(p) {
  const ex = (p && p.extra) || {};
  const k = Object.keys(ex).find((x) => esDesviacion(x) && num(ex[x]) != null);
  if (k) return num(ex[k]);
  const t = Object.keys(ex).find((x) => esTeorica(x) && num(ex[x]));
  const y = num(p && p.y);
  return (t && y != null) ? limpio((y - num(ex[t])) / Math.abs(num(ex[t])) * 100) : null;
}

/**
 * Todo lo que piden las dos normas de una relación de transformación (%):
 * contra la calculada, entre bobinas de la misma toma y entre las fases externas.
 * @returns {{desviacion:(number|null), entreFases:(number|null), externas:(number|null)}}
 */
export function medirRelacion(bloque) {
  const mayor = (a) => { const v = a.filter((x) => x != null); return v.length ? Math.max(...v) : null; };
  const grupos = gruposDeFases(bloque);
  if (enPct(bloque)) { // el bloque ya grafica la desviación
    const series = sinLimites(arr(bloque.series));
    const dif = (a, b) => (a == null || b == null ? null : limpio(Math.abs(a - b)));
    return {
      desviacion: mayor(seriesDeHoy(bloque, series.length ? series : arr(bloque.series)).flatMap((s) => arr(s.puntos)).map((p) => { const d = num(p && p.y); return d == null ? null : Math.abs(d); })),
      entreFases: mayor(grupos.map((g) => { const v = g.fases.map((f) => f.y); return dif(Math.max(...v), Math.min(...v)); })),
      externas: mayor(grupos.map((g) => { const f = fasesABC(g.fases.map((q) => q.nombre), g.fases.map((q) => q.y)); return dif(num(f.A), num(f.C)); }))
    };
  }
  return {
    desviacion: mayor(seriesMedidas(conAcompanantes(bloque)).flatMap((s) => arr(s.puntos)).map((p) => { const d = desviacionPunto(p); return d == null ? null : Math.abs(d); })),
    entreFases: mayor(grupos.map((g) => deltaGrupo('relacion', g))),
    externas: mayor(grupos.map((g) => entreExternas(fasesABC(g.fases.map((f) => f.nombre), g.fases.map((f) => f.y)))))
  };
}
/** Diferencia % entre las fases A y C de una relación, sobre la menor. */
export function entreExternas(f) {
  const a = num(f && f.A), c = num(f && f.C);
  const base = a == null || c == null ? 0 : Math.min(Math.abs(a), Math.abs(c));
  return base ? limpio(Math.abs(a - c) / base * 100) : null;
}

/**
 * Desviación de CADA fase por toma, para dibujarla. En relación, contra la calculada;
 * si el informe no la trae (y siempre en resistencia), contra el promedio de su grupo.
 * @returns {{modo:('informe'|'teorica'|'promedio'), clave:(string|null), series:Array}}
 */
export function desviacionPorFase(bloque) {
  const conDatos = familiaPrueba(bloque) === 'relacion' ? conAcompanantes(bloque) : bloque;
  const series = arr(conDatos && conDatos.series);
  const punto = (p, y) => ({ x: p.x, y, ...(p.verificar ? { verificar: true } : {}) });
  if (familiaPrueba(bloque) === 'relacion') {
    const con = series.map((s) => ({
      nombre: s.nombre, color: s.color,
      puntos: arr(s.puntos).map((p) => { const d = desviacionPunto(p); return d == null ? null : punto(p, limpio(d)); }).filter(Boolean)
    }));
    if (con.some((s) => s.puntos.length)) {
      const clave = claveDesviacion(series);
      return { modo: clave ? 'informe' : 'teorica', clave, series: con };
    }
  }
  const grupos = gruposDeFases(conDatos);
  const promedio = new Map();
  for (const g of grupos) {
    const m = g.fases.reduce((a, f) => a + f.y, 0) / g.fases.length;
    if (m) g.fases.forEach((f) => promedio.set(f.punto, m));
  }
  return {
    modo: 'promedio', clave: null,
    series: series.map((s) => ({
      nombre: s.nombre, color: s.color,
      puntos: arr(s.puntos).filter((p) => promedio.has(p))
        .map((p) => { const m = promedio.get(p); return punto(p, +((num(p.y) - m) / Math.abs(m) * 100).toFixed(3)); })
    }))
  };
}
