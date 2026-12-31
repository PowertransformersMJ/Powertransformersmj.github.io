// ══════════════════════════════════════════════════════════════
// PRUEBAS ELÉCTRICAS — Tendencia temporal (multi-informe) · dominio puro
// ──────────────────────────────────────────────────────────────
// Un transformador acumula VARIOS informes en el tiempo (un código 450108 con
// ensayos de distintos meses/años). Esta capa agrega, por familia de prueba, el
// ESCALAR representativo de cada informe a lo largo del tiempo → una serie
// temporal por métrica, contra su umbral normativo. Revela degradación (p.ej. la
// tan δ subiendo informe a informe, o el aislamiento cayendo).
//
// DETERMINISTA: usa los campos canónicos ya extraídos por informe (los mismos
// que alimentan el scorecard, ver `ui/pruebas/semaforo.js#calificarPrueba`), NO
// depende de que la IA haga nada nuevo. Devuelve "bloques" con el MISMO contrato
// que el render genérico (`ui/pruebas/grafico-generico.js`) → se grafican igual.
//
// Funciones puras, sin DOM ni Firestore. Testeable con node --test.
// ══════════════════════════════════════════════════════════════

import { UMBRALES, ESTADOS } from './pruebas_electricas_semaforo.js';
import { evaluarMultiNorma, metricaPrueba, contextoPrueba, leidoSinConfirmar, conDuda } from './pruebas_electricas_multinorma.js';
import { conexion, POR_CONEXION } from './pruebas_electricas_conexion.js';
import { ordenarInformes, ordenInforme, etiquetaFecha, configInforme, mismaJornada, anoNoCuadra } from './pruebas_electricas_bloques.js';
import { tensionesKv } from './pruebas_electricas_rotulos.js';
import { recomendarPrueba, accionPrueba } from './pruebas_electricas_recomendaciones.js';

/* Escalar representativo de una prueba en UN informe: el MISMO del scorecard. */
const escalar = metricaPrueba;

/* Métricas tendenciables: una por familia, con su límite y dirección (invertir=true
 * cuando el límite es un MÍNIMO). Los números salen de UMBRALES. `limite: null` = la
 * norma no da un valor absoluto: el FP de un buje se juzga contra SU placa (99 §285).
 * `guia` = desde dónde las normas mandan a investigar, cuando es antes del límite. */
export const METRICAS_TENDENCIA = Object.freeze([
  { key: 'tand',        prueba: 'tand',        titulo: 'Tangente δ máxima',                 unidad: '%',  guia: UMBRALES.tand.guia, limite: UMBRALES.tand.limite },
  { key: 'bushing',     prueba: 'bushing',     titulo: 'FP de bujes (C1) máximo',           unidad: '%',  limite: null },
  { key: 'excitacion',  prueba: 'excitacion',  titulo: 'Desbalance de corriente de excitación', unidad: '%',  limite: UMBRALES.excitacion.limite },
  { key: 'relacion',    prueba: 'relacion',    titulo: 'Desviación de relación (máxima)',    unidad: '%',  limite: UMBRALES.relacion.limite },
  { key: 'resistencia', prueba: 'resistencia', titulo: 'Desbalance de resistencia (máximo)', unidad: '%',  limite: UMBRALES.resistencia.limite },
  { key: 'aislamiento', prueba: 'aislamiento', titulo: 'Aislamiento mínimo (1 min)',         unidad: 'GΩ', limite: UMBRALES.aislamiento.minGohm, invertir: true },
  { key: 'nucleo',      prueba: 'nucleo',      titulo: 'Aislamiento del núcleo (mínimo)',    unidad: 'MΩ', limite: UMBRALES.nucleo.minMohm, invertir: true },
  { key: 'reactancia',  prueba: 'reactancia',  titulo: 'Reactancia de dispersión (diferencia máxima con la placa o entre fases)', unidad: '%', limite: UMBRALES.reactancia.limite },
  { key: 'collar',      prueba: 'collar',      titulo: 'Collar caliente (pérdida máxima)',   unidad: 'mW', limite: UMBRALES.collar.limite }
]);

/* X temporal de un informe: usa el año; cae a la fecha textual si no hay año. */
function ejeX(inf) {
  if (anoNoCuadra(inf)) return Number(etiquetaFecha(inf.fecha, inf.ano).slice(-4)); // manda la fecha, como en el orden
  if (inf.ano != null) return inf.ano;
  if (inf.fecha) return String(inf.fecha);
  return '';
}

/* Rótulo ÚNICO por informe: el año; si se repite, la fecha; si también se repite, la
 * conexión. Con dos ensayos del mismo año, un solo rótulo escondía uno de los dos. */
function rotulosX(docs, todos) {
  const repetido = (xs) => (x) => xs.filter((o) => String(o) === String(x)).length > 1;
  const anos = docs.map(ejeX), r1 = repetido(anos);
  const fechas = anos.map((x, i) => (r1(x) ? etiquetaFecha(docs[i].fecha, docs[i].ano) : x)), r2 = repetido(fechas);
  const nombre = (inf) => [etiquetaFecha(inf.fecha, inf.ano), configInforme(inf)].filter(Boolean).join(' · ');
  // El «(2)» se cuenta por id entre TODOS los informes, como en la tabla: así nombra al mismo.
  return fechas.map((x, i) => {
    if (!r2(x)) return x;
    const k = nombre(docs[i]), v = todos.filter((o) => nombre(o) === k).map((o) => String(o.id)).sort().indexOf(String(docs[i].id));
    return v > 0 ? `${k} (${v + 1})` : k;
  });
}

/* Límite y guía de la métrica para ESTE informe: el aislamiento, el mínimo del devanado
 * que manda; la tan δ, la guía de su tensión (0.4 % desde 230 kV, IEEE Tabla 18). */
function limitesDe(m, ctx) {
  const u = UMBRALES.tand;
  return {
    limite: m.key === 'aislamiento' ? (ctx.minClase ?? m.limite) : m.limite,
    guia: m.key === 'tand' && ctx.kvAT >= u.kvAlta ? u.guiaAlta : (m.guia ?? null)
  };
}

const valoresReactancia = (inf) => (inf && inf.medido && inf.medido.reactancia && inf.medido.reactancia.valores) || {};

/* Con varios informes de la prueba el mismo día (estrella y delta), va de último el de peor
 * resultado: así el vigente es el mismo que enseñan la tarjeta y el estado de la unidad. */
function peorAlFinal(m, conDato, base) {
  const dias = [];
  for (const inf of conDato) {
    const dia = dias[dias.length - 1];
    if (dia && mismaJornada(dia[0], inf)) dia.push(inf); else dias.push([inf]);
  }
  const peso = (inf) => {
    const y = escalar(m.key, inf, base);
    return { inf, nivel: conDuda(m.key, inf, evaluarMultiNorma(m.key, y, contextoPrueba(m.key, inf, base)).consolidado).nivel, y: y == null ? -Infinity : (m.invertir ? -y : y) };
  };
  return dias.flatMap((dia) => (dia.length < 2 ? dia : dia.map(peso).sort((a, b) => a.nivel - b.nivel || (a.y < b.y ? -1 : a.y > b.y ? 1 : 0)).map((p) => p.inf)));
}
// Pasar de estrella a delta (móvil, cambio de tensión) mueve el valor sin que nada se dañe: solo se
// comparan ensayos de la misma conexión. Si un informe no la dice, se compara como siempre (99 §305).
function comparables(m, puntos, conDato) {
  const todos = unoPorDia(m, puntos, conDato);
  if (!POR_CONEXION.has(m.key) || !todos.length) return todos;
  const de = (inf) => conexion(configInforme(inf)), hoy = de(todos[todos.length - 1].inf);
  if (hoy === 'otra') return todos;
  const si = conDato.map((inf) => [hoy, 'otra'].includes(de(inf)));
  return unoPorDia(m, puntos.filter((_, i) => si[i]), conDato.filter((_, i) => si[i]));
}
// Un punto por día, el de peor VALOR: estrella y delta del mismo día no son una evolución, y
// uno en duda no puede tapar que el otro subió.
const unoPorDia = (m, puntos, conDato) => puntos.map((p, i) => ({ ...p, inf: conDato[i] })).filter((p) => p.y != null)
  .reduce((l, p) => {
    const u = l[l.length - 1];
    if (!u || !mismaJornada(u.inf, p.inf)) l.push(p);
    else if (m.invertir ? p.y <= u.y : p.y >= u.y) l[l.length - 1] = p;
    return l;
  }, []);

/* La serie de una métrica: los informes que la traen, sus puntos y el contexto vigente.
 * Con `todos` entra también la reactancia medida sin placa ni tres fases: no tiene número
 * que graficar (y = null), pero sí se compara con el ensayo anterior. */
function serieDe(m, docs, base, todos = false) {
  const conValor = (inf) => todos && ((m.key === 'reactancia' && Object.keys(valoresReactancia(inf)).length > 0)
    || evaluarMultiNorma(m.key, null, contextoPrueba(m.key, inf, base)).consolidado.nivel >= 0);
  const conDato = peorAlFinal(m, docs.filter((inf) => escalar(m.key, inf, base) != null || conValor(inf)), base);
  if (!conDato.length) return null;
  const x = rotulosX(conDato, docs);
  const vigente = conDato[conDato.length - 1];
  // Otro informe del mismo día, o uno más nuevo, trae esta prueba en duda (leída sin IA y sin
  // confirmar, por verificar, o con el detalle sin leer): el verde del vigente no vale.
  const iv = docs.indexOf(vigente);
  const pendiente = docs.find((inf, i) => inf !== vigente && (i > iv || mismaJornada(inf, vigente)) && conDuda(m.key, inf, ESTADOS.VERDE) !== ESTADOS.VERDE) || vigente;
  return {
    conDato, vigente, pendiente, ctx: contextoPrueba(m.key, vigente, base),
    puntos: conDato.map((inf, i) => { const y = escalar(m.key, inf, base); return { x: x[i], y: y == null ? null : +y.toFixed(4) }; })
  };
}


/* Reactancia: IEEE §7.2.12.5 (p. 44) compara el valor MEDIDO con el del ensayo anterior,
 * en la misma toma. Restar dos desviaciones contra la placa no es eso. Devuelve el mayor
 * cambio (%, con su signo) entre las tomas y fases que traen los dos informes, o null. */
function cambioReactancia(docs, i) {
  const c = Object.entries(cambiosReactancia(docs, i)).map(([k, o]) => ({ ...o, fase: k.split('|')[3] || null }));
  return c.length ? c.reduce((p, q) => (Math.abs(q.d) > Math.abs(p.d) ? q : p)) : null;
}
// La impedancia en % depende de la conexión: el móvil a 110 kV no se compara con él mismo a 66.
const kvDe = (inf) => tensionesKv(inf && inf.identidad && inf.identidad.tensiones)[0];
const mismaConexion = (a, b) => { const p = kvDe(a), q = kvDe(b); return p == null || q == null || Math.abs(p - q) <= 0.05 * Math.max(p, q); };
/** Cada medida del informe `i` contra la ÚLTIMA fecha anterior que la trae en la misma conexión: {clave: {d, desde}}.
 * Otro informe del mismo día no es el «ensayo anterior»; si esa fecha tiene dos, cuenta el mayor cambio. */
function cambiosReactancia(docs, i) {
  const b = valoresReactancia(docs[i]), out = {};
  for (const k of Object.keys(b)) {
    const sirve = docs.map((o, j) => j < i && !!valoresReactancia(o)[k] && !mismaJornada(o, docs[i]) && mismaConexion(o, docs[i]));
    const ultimo = sirve.lastIndexOf(true);
    for (let j = 0; j <= ultimo; j++) {
      if (!sirve[j] || !mismaJornada(docs[j], docs[ultimo])) continue;
      const d = +((b[k] / valoresReactancia(docs[j])[k] - 1) * 100).toFixed(2);
      if (!out[k] || Math.abs(d) > Math.abs(out[k].d)) out[k] = { d, desde: j };
    }
  }
  return out;
}

/**
 * Le anota a cada informe cuánto cambió su reactancia frente al ensayo anterior
 * (`medido.reactancia.cambios`), para que la tarjeta y el detalle lo califiquen igual que
 * la tendencia. Se hace en memoria, con los informes ya completados con sus bloques.
 */
export function anotarCambios(informes) {
  const con = ordenarInformes(informes).filter((inf) => Object.keys(valoresReactancia(inf)).length > 0);
  con.forEach((inf, i) => {
    const { cambios: _viejos, ...resto } = inf.medido.reactancia;
    const cambios = Object.fromEntries(Object.entries(cambiosReactancia(con, i)).map(([k, o]) => [k, o.d]));
    inf.medido = { ...inf.medido, reactancia: { ...resto, ...(Object.keys(cambios).length ? { cambios } : {}) } };
  });
}

/**
 * Construye los bloques de TENDENCIA (uno por métrica) a partir de los informes
 * de un transformador. Cada bloque es una serie temporal vs su umbral, en el
 * contrato del render genérico (mountBloques/renderBloque).
 * @param {Array} informes  informes del transformador (con campos canónicos)
 * @param {object} [base]  {minClase, kvs} mínimo NETA (GΩ) y tensiones de la unidad
 * @returns {Array} bloques graficables (vacío si no hay >=1 punto)
 */
export function bloquesTendencia(informes, base = {}) {
  const docs = ordenarInformes(informes);
  const nivel = (m, s) => conDuda(m.key, s.pendiente, evaluarMultiNorma(m.key, s.puntos[s.puntos.length - 1].y, s.ctx).consolidado).nivel;
  return METRICAS_TENDENCIA.map((m) => ({ m, s: serieDe(m, docs, base) })).filter((e) => e.s).map(({ m, s }) => {
    const { puntos, ctx } = s;
    // Un informe sin número que graficar (solo el índice de polarización, solo la C1 del buje)
    // también califica: si es peor, el resultado es el suyo, como en la tabla.
    const todos = serieDe(m, docs, base, true), manda = nivel(m, todos) > nivel(m, s) ? todos : s;
    const ultimo = manda.puntos[manda.puntos.length - 1];
    return {
      prueba: m.prueba,
      titulo: `Tendencia — ${m.titulo}`,
      unidad: m.unidad,
      eje_x: 'Informe (año)',
      grafica: 'linea',
      ...limitesDe(m, ctx),
      invertir: m.invertir === true,
      series: [{ nombre: m.titulo, puntos }],
      porDia: comparables(m, puntos, s.conDato).map(({ x, y }) => ({ x, y })),
      // Qué se califica en esta gráfica: el informe VIGENTE, con su contexto (la
      // placa del buje, la forma del patrón…), no el peor de la historia.
      evaluado: { inf: manda.vigente, pendiente: manda.pendiente, familia: m.key, valor: ultimo.y, rotulo: String(ultimo.x) }
    };
  });
}

/**
 * Resumen COMPACTO de la tendencia para alimentar a la IA (F3, narrativa). Solo
 * números ya extraídos (determinista) → la IA NO re-lee PDFs; redacta la lectura.
 * Cada métrica trae su umbral, dirección (invertir = límite es mínimo) y la serie
 * temporal {x,y}. Devuelve [] si no hay >=2 puntos en NINGUNA métrica (sin
 * tendencia que narrar). Función pura (sin DOM ni red).
 * @param {Array} informes
 * @param {object} [base]  lo mismo que `bloquesTendencia`
 * @returns {Array<{metrica:string, unidad:string, limite:(number|null), guia?:number, invertir:boolean, puntos:Array<{x:(number|string), y:number}>}>}
 */
export function resumenTendenciaParaIA(informes, base = {}) {
  const bloques = bloquesTendencia(informes, base);
  // La reactancia no se narra: su evolución se mide toma por toma contra el ensayo anterior
  // (IEEE §7.2.12.5), y estos puntos solo dicen cuánto se aparta de la placa.
  const conSerie = bloques.filter((b) => b.prueba !== 'reactancia')
    .map((b) => ({
      metrica: String(b.titulo).replace(/^Tendencia\s*—\s*/, ''),
      unidad: b.unidad || '',
      limite: b.limite,
      ...(b.guia != null ? { guia: b.guia } : {}),
      invertir: b.invertir === true,
      puntos: b.porDia
    }))
    .filter((m) => m.puntos.length);
  // Sin al menos una métrica con 2+ puntos no hay evolución que narrar.
  const hayTendencia = conSerie.some((m) => m.puntos.length >= 2);
  return hayTendencia ? conSerie : [];
}

/**
 * ANÁLISIS de tendencia de ALTO NIVEL: por métrica, la serie temporal + el
 * veredicto MULTI-NORMA del valor vigente + la recomendación de diagnóstico + la
 * dirección de la tendencia (empeora/mejora/estable) y el Δ vs el informe previo.
 * Es el insumo del diagnóstico de la unidad (no solo "una línea contra un umbral").
 * @param {Array} informes
 * @param {object} [ctx] {minClase, kvs} mínimo NETA de aislamiento (GΩ) y tensiones de la unidad
 * @returns {Array<object>}
 */
export function analisisTendencia(informes, ctx = {}) {
  const docs = ordenarInformes(informes);
  if (!docs.length) return [];
  const base = ctx || {};
  return METRICAS_TENDENCIA.map((m) => {
    const s = serieDe(m, docs, base, true);
    if (!s) return null;
    const { conDato, puntos, ctx: ctxVigente } = s;
    // Cambios AÑO A AÑO (todo el historial, no solo el último) + PROYECCIÓN de la
    // tendencia (ajuste lineal → años hasta cruzar el límite al ritmo actual).
    const reactancia = m.key === 'reactancia' ? conDato.map((_, i) => cambioReactancia(conDato, i)) : null;
    const medidos = reactancia && reactancia.map((c) => (c ? c.d : null));
    const ultimaFecha = conDato.filter((inf) => mismaJornada(inf, conDato[conDato.length - 1]));
    // El mayor cambio de los informes del último día, no solo el del vigente.
    const cambioHoy = reactancia && reactancia.slice(-ultimaFecha.length).reduce((p, c) => (c && (!p || Math.abs(c.d) >= Math.abs(p.d)) ? c : p), null);
    const conY = comparables(m, puntos, conDato), hoy = conY[conY.length - 1];
    const cambios = medidos ? cambiosMedidos(puntos, reactancia) : cambiosAnoAno(conY, m.invertir === true);
    const vigente = puntos[puntos.length - 1].y;
    const previo = hoy && conY.length > 1 && ultimaFecha.includes(hoy.inf) ? conY[conY.length - 2].y : null;
    const mn = evaluarMultiNorma(m.key, vigente, ctxVigente);
    // Igual que en la tarjeta: lo que se leyó sin IA y nadie confirmó no sale en verde.
    const estado = mn ? conDuda(m.key, s.pendiente, mn.consolidado) : null;
    // Solo se dice si explica el resultado: la duda de otro informe no le quita firmeza a un valor confirmado.
    const sinIA = (inf) => leidoSinConfirmar(inf, m.key) != null;
    const porConfirmar = sinIA(s.vigente) || (sinIA(s.pendiente) && estado !== mn.consolidado);
    // Cada criterio, con su peor resultado entre los informes del último día: igual que la tabla.
    const delDia = ultimaFecha.map((inf) => evaluarMultiNorma(m.key, escalar(m.key, inf, base), contextoPrueba(m.key, inf, base)).opticas);
    const opticas = mn ? mn.opticas.map((o, i) => delDia.map((l) => l[i]).reduce((a, b) => (b.estado.nivel > a.estado.nivel ? b : a), o)) : [];
    const { limite, guia } = limitesDe(m, ctxVigente);
    // La recta se ajusta contra el AÑO, no contra el rótulo (que puede ser una fecha).
    const porAno = conY.map((p) => ({ x: ejeX(p.inf), y: p.y }));
    const proyeccion = medidos ? proyeccionReactancia(cambioHoy, conDato.length - ultimaFecha.length + 1)
      : proyectarTendencia(porAno, limite, m.invertir === true, { estado, guia });
    const { sinCalculada } = ctxVigente;
    const recomendacion = recomendarPrueba(m.key, { estado, divergen: mn && mn.divergen, sinCalculada });
    let delta = null, deltaRel = null, tendencia = null;
    if (medidos) {
      delta = deltaRel = cambioHoy ? cambioHoy.d : null;
      if (delta != null) tendencia = Math.abs(delta) <= UMBRALES.reactancia.sinCambio ? 'estable' : 'empeora';
    } else if (previo != null) {
      delta = +(hoy.y - previo).toFixed(4);
      deltaRel = previo !== 0 ? +(delta / previo * 100).toFixed(2) : null; // % relativo informe→informe
      const estable = Math.abs(delta) <= Math.abs(previo) * 0.02; // ±2% relativo
      if (estable) tendencia = 'estable';
      else {
        const empeora = m.invertir ? (delta < 0) : (delta > 0); // aislamiento: bajar = empeorar
        tendencia = empeora ? 'empeora' : 'mejora';
      }
    }
    // Acción de mantenimiento CLASIFICADA (predictiva/preventiva/correctiva/
    // diagnóstica), sensible a la tendencia (verde que empeora fuerte → predictiva).
    const accion = accionPrueba(m.key, { estado, tendencia, delta: deltaRel, divergen: !!(mn && mn.divergen), sinCalculada });
    return {
      key: m.key, titulo: m.titulo, unidad: m.unidad, invertir: m.invertir === true,
      puntos, vigente, previo, delta, deltaRel, tendencia, cambios, proyeccion,
      estado, porConfirmar, divergen: !!(mn && mn.divergen), opticas,
      recomendacion, accion, relevante: accion.relevante,
      // Para dibujarla en el tiempo y ubicarla frente a su umbral (99 §305).
      limite: limite ?? null, guia: guia ?? null, ctx: ctxVigente,
      detalle: conDato.map((inf, i) => ({ ...puntos[i], orden: ordenInforme(etiquetaFecha(inf.fecha, inf.ano), inf.ano), config: configInforme(inf), hoy: ultimaFecha.includes(inf) })),
      previoMalo: previoMalo(m, conDato, puntos, ultimaFecha, base)
    };
  }).filter(Boolean);
}

// El último ensayo de OTRA fecha que mandaba investigar o estaba fuera de norma, o null. Si hoy
// cumple, esa lectura quedó sin explicar: la pantalla pide confirmarla (no cambia el veredicto).
function previoMalo(m, conDato, puntos, ultimaFecha, base) {
  for (let i = conDato.length - 1; i >= 0; i -= 1) {
    if (ultimaFecha.includes(conDato[i])) continue;
    const { consolidado } = evaluarMultiNorma(m.key, puntos[i].y, contextoPrueba(m.key, conDato[i], base));
    if (consolidado.nivel >= ESTADOS.NARANJA.nivel) return { x: puntos[i].x, y: puntos[i].y, estado: consolidado };
  }
  return null;
}

// Cambios de la reactancia medida entre informes seguidos (los que se pueden comparar).
// Un cambio, para arriba o para abajo, es posible movimiento: nunca una mejora.
function cambiosMedidos(puntos, medidos) {
  return medidos.map((c, i) => (c == null ? null : {
    de: puntos[c.desde].x, a: puntos[i].x, delta: c.d, deltaRel: c.d,
    dir: Math.abs(c.d) <= UMBRALES.reactancia.sinCambio ? 'estable' : 'empeora'
  })).filter(Boolean);
}
function proyeccionReactancia(cambio, n) {
  const { limite, sinCambio } = UMBRALES.reactancia;
  const d = cambio && cambio.d;
  const fase = cambio && cambio.fase ? ` (fase ${cambio.fase.toUpperCase()})` : '';
  const texto = n < 2 ? 'Un solo informe: aún no hay tendencia (solo una foto).'
    : d == null ? 'No se puede comparar con el ensayo anterior: ninguno anterior trae la misma toma y conexión.'
      : `Mayor cambio frente al ensayo anterior: ${d > 0 ? '+' : ''}${d}%${fase}. ` + (Math.abs(d) <= sinCambio ? 'No es significativo (IEEE C57.152, p. 44: hasta 2%).'
        : Math.abs(d) > limite ? 'IEEE C57.152 (p. 44) lo considera significativo: posible movimiento del devanado; confirmar con SFRA y con el mismo montaje.'
          : 'Está entre 2% y 3% (IEEE C57.152, p. 44); en la práctica conviene repetir la medición para confirmarlo.');
  return { texto, pendiente: null, anosACruzar: null, yaFuera: false };
}

/**
 * Cambios AÑO A AÑO de una serie: por cada par consecutivo, Δ absoluto y relativo
 * y la dirección (empeora/mejora/estable, ±2% relativo). `invertir`=true → bajar
 * es empeorar (aislamiento).
 * @returns {Array<{de:*, a:*, delta:number, deltaRel:(number|null), dir:string}>}
 */
export function cambiosAnoAno(puntos, invertir) {
  const out = [];
  const ps = Array.isArray(puntos) ? puntos : [];
  for (let i = 1; i < ps.length; i++) {
    const a = ps[i - 1], b = ps[i];
    const delta = +(b.y - a.y).toFixed(4);
    const deltaRel = a.y !== 0 ? +(delta / a.y * 100).toFixed(1) : null;
    const estable = Math.abs(deltaRel || 0) <= 2;
    const empeora = invertir ? (delta < 0) : (delta > 0);
    out.push({ de: a.x, a: b.x, delta, deltaRel, dir: estable ? 'estable' : (empeora ? 'empeora' : 'mejora') });
  }
  return out;
}

/**
 * PROYECCIÓN de la tendencia: ajuste lineal (mínimos cuadrados) sobre (año, valor)
 * → pendiente por año y, si se acerca al límite, ESTIMA cuántos años faltan para
 * cruzarlo al ritmo actual. Devuelve {texto, pendiente, anosACruzar, yaFuera}.
 * Pasar el umbral no siempre es estar «fuera de norma»: en casi todas las pruebas la
 * norma manda a INVESTIGAR. El texto sigue al veredicto (`estado`), no solo al número.
 * @param {Array<{x:*, y:number}>} puntos
 * @param {number|null} limite  límite normativo (null si no aplica)
 * @param {boolean} invertir    true = el límite es un MÍNIMO (bajar es malo)
 * @param {{estado?:object, guia?:number}} [opts]  veredicto vigente y umbral de «investigar»
 */
export function proyectarTendencia(puntos, limite, invertir, { estado = null, guia = null } = {}) {
  const ps = Array.isArray(puntos) ? puntos : [];
  if (ps.length < 2) return { texto: 'Un solo informe: aún no hay tendencia (solo una foto).', pendiente: null, anosACruzar: null, yaFuera: false };
  const xs = [], ys = [];
  ps.forEach((p, i) => { const x = Number(p.x); xs.push(Number.isFinite(x) ? x : i); ys.push(p.y); });
  const n = xs.length;
  const sx = xs.reduce((a, b) => a + b, 0), sy = ys.reduce((a, b) => a + b, 0);
  const sxx = xs.reduce((a, b) => a + b * b, 0), sxy = xs.reduce((a, b, i) => a + b * ys[i], 0);
  const den = n * sxx - sx * sx;
  if (den === 0) return { texto: 'Sin pendiente calculable.', pendiente: null, anosACruzar: null, yaFuera: false };
  const m = (n * sxy - sx * sy) / den;
  const ult = ys[ys.length - 1];
  const yaFuera = limite != null && (invertir ? ult < limite : ult > limite);
  const haciaLimite = invertir ? m < 0 : m > 0;
  let anosACruzar = null;
  if (limite != null && haciaLimite && Math.abs(m) > 1e-9 && !yaFuera) {
    const a = (limite - ult) / m;
    if (a >= 0) anosACruzar = +a.toFixed(1);
  }
  const nivel = estado && estado.nivel != null ? estado.nivel : (yaFuera ? 3 : -1);
  const pasoGuia = guia != null && (invertir ? ult < guia : ult > guia);
  const aGuia = guia != null && !pasoGuia && haciaLimite && Math.abs(m) > 1e-9 ? +((guia - ult) / m).toFixed(1) : null;
  const ritmo = `Al ritmo actual (~${Math.abs(+m.toFixed(3))}/año)`;
  let texto;
  if (limite == null) texto = 'Sin límite absoluto en la norma: se compara con la placa y con el ensayo anterior.';
  else if (nivel >= 3) texto = 'Ya fuera de norma — priorizar la acción correctiva.';
  else if (yaFuera || pasoGuia) {
    texto = 'Ya pasó el valor desde el que la norma manda a investigar: confirmar la medición y buscar la causa.'
      + (anosACruzar != null ? ` ${ritmo} llegaría al límite de ${limite} en ~${anosACruzar} año(s).` : '');
  } else if (aGuia != null) texto = `${ritmo} llegaría al valor de investigar (${guia}) en ~${aGuia} año(s) y al límite de ${limite} en ~${anosACruzar}.`;
  else if (anosACruzar != null) texto = `${ritmo} cruzaría el límite en ~${anosACruzar} año(s).`;
  else if (haciaLimite) texto = 'Se acerca lentamente al límite; mantener vigilancia.';
  else texto = 'Tendencia estable o favorable; sin proyección de cruce.';
  return { texto, pendiente: +m.toFixed(4), anosACruzar, yaFuera };
}
