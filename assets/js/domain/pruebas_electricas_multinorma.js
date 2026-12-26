// ══════════════════════════════════════════════════════════════
// PRUEBAS ELÉCTRICAS — Evaluación MULTI-NORMA · dominio puro
// ──────────────────────────────────────────────────────────────
// FUENTE ÚNICA de los criterios del tablero (99 §285). Cada criterio pertenece a
// UN cuerpo normativo (NETA o IEEE) y dice su cláusula y su página impresa, para
// que en pantalla se vean SEPARADOS y se puedan buscar en el papel:
//   · NETA → ANSI/NETA ATS-2025: especificación de RECEPCIÓN en campo.
//   · IEEE → IEEE C57.152-2013: guía de DIAGNÓSTICO en campo (nuevo o en servicio).
// Lo que ninguna de las dos trae NO califica: se muestra como comparativo.
//
// Para cada prueba devuelve:
//   · `opticas`: el veredicto de cada criterio, con su norma, cláusula y página,
//   · `consolidado`: el PEOR (el más estricto manda),
//   · `divergen`: si un cuerpo acepta el valor y el otro no.
//
// El veredicto sale del VALOR medido contra la NORMA — nunca del texto del informe
// ni de la IA (L-36). Funciones puras, sin DOM ni Firestore. node --test.
// ══════════════════════════════════════════════════════════════

import { ESTADOS, UMBRALES, minNetaGohm } from './pruebas_electricas_semaforo.js';
import { faseDe, devanadoDe, esNucleo, tensionesKv, kvDevanado, llano } from './pruebas_electricas_rotulos.js';

const num = (v) => (typeof v === 'number' && Number.isFinite(v)) ? v : null;

/* ─── Los dos cuerpos normativos del tablero ──────────────────── */
export const CUERPOS = Object.freeze({
  NETA: Object.freeze({ id: 'NETA', nombre: 'ANSI/NETA ATS-2025', alcance: 'recepción en campo' }),
  IEEE: Object.freeze({ id: 'IEEE', nombre: 'IEEE C57.152-2013', alcance: 'diagnóstico en campo' })
});
export const ORDEN_CUERPOS = Object.freeze(['NETA', 'IEEE']);

/* ─── Calificadores por criterio ──────────────────────────────── */

// Valor MÁXIMO: investigar al pasar `inv`; fuera de norma al pasar `bad`
// (sin `bad`, la norma solo manda a investigar).
const maximo = (inv, bad) => (v) => {
  v = num(v);
  if (v == null) return ESTADOS.NEUTRAL;
  if (bad != null && v > bad) return ESTADOS.ROJO;
  return v > inv ? ESTADOS.NARANJA : ESTADOS.VERDE;
};

// Lo mismo, sobre un dato del contexto; `falta` explica por qué no se pudo calificar.
const delContexto = (dato, calificar) => (v, ctx) => {
  const d = num(dato(ctx));
  return d == null ? ESTADOS.NEUTRAL : calificar(d);
};
const medido = (dato, unidad, falta) => (v, ctx) => {
  const d = num(dato(ctx));
  if (d != null) return `medido: ${+d.toFixed(2)}${unidad}`;
  return hayMedida(v, ctx) ? falta : null;
};
const hayMedida = (v, ctx) => num(v) != null || num(ctx.entreFasesPct) != null || num(ctx.difPlacaPct) != null || num(ctx.difPromedioPct) != null || num(ctx.cambioPct) != null;

// Dato que la norma EXIGE para poder calificar (el valor de placa del buje). Si la
// prueba se hizo y falta ese dato —en todos los bujes o en alguno—, el resultado es
// «verificar», nunca un verde.
const conPlaca = (dato, sinPlaca, calificar) => (v, ctx) => {
  const d = num(dato(ctx));
  if (d == null) return hayBuje(v, ctx) ? ESTADOS.AMBAR : ESTADOS.NEUTRAL;
  const e = calificar(d);
  return e === ESTADOS.VERDE && num(ctx[sinPlaca]) > 0 ? ESTADOS.AMBAR : e;
};
const hayBuje = (v, ctx) => num(v) != null || num(ctx.dc1MaxPct) != null || num(ctx.fpRatioPlacaMax) != null;
const notaPlaca = (dato, sinPlaca, que, siHay = null) => (v, ctx) => {
  if (num(dato(ctx)) == null) return hayBuje(v, ctx) ? `el informe no trae ${que} de placa` : siHay;
  const n = num(ctx[sinPlaca]);
  return n > 0 ? `${n} ${n === 1 ? 'buje' : 'bujes'} sin ${que} de placa` : siHay;
};

// Aumento de capacitancia CON signo; un informe viejo solo guardó el valor absoluto.
const aumentoC1 = (ctx) => (num(ctx.dc1AumentoMaxPct) ?? num(ctx.dc1MaxPct));

const minimoAislamiento = (ctx) => (num(ctx.minClase) ?? UMBRALES.aislamiento.minGohm);

// IEEE Tabla 18: el límite normal baja a 0.4 % en transformadores de 230 kV o más.
const guiaIEEE = (ctx) => (num(ctx.kvAT) >= UMBRALES.tand.kvAlta ? UMBRALES.tand.guiaAlta : UMBRALES.tand.guia);

// Relación contra la calculada (o la placa): sin ese dato no se califica, se dice.
const contraCalculada = (v, ctx) => (ctx.sinCalculada ? ESTADOS.NEUTRAL
  : maximo(UMBRALES.relacion.limite, UMBRALES.relacion.limite)(v));
const notaCalculada = (nota) => (v, ctx) => (ctx.sinCalculada ? 'el informe no trae la relación teórica ni la desviación' : nota);

const rangoAislamiento = (min) => (min >= UMBRALES.aislamiento.minGohm ? ' (devanado de más de 5 kV)'
  : min >= 1 ? ' (devanado de 601 V a 5 kV)' : ' (devanado de hasta 600 V)');

// Equipo NUEVO: IEEE no evalúa su aislamiento con el índice de polarización (p. 47) y le
// pide otro mínimo al núcleo (Tabla 9, p. 27).
const siEnServicio = (evaluar) => (v, ctx) => (ctx.equipoNuevo ? ESTADOS.NEUTRAL : evaluar(v, ctx));

// Sin valor medido (tabla general de criterios) no se habla de «el informe».
const notaIP = (v, ctx) => (num(ctx.ipMin) != null ? `medido: ${ctx.ipMin}`
  : num(v) != null ? 'el informe no trae este índice' : null);

const optica = (cuerpo, clausula, pagina, umbral, evaluar = null, nota = null) =>
  Object.freeze({ cuerpo, clausula, pagina, umbral, evaluar, nota });

/* ─── Catálogo de criterios por prueba ────────────────────────────
 * Sin `evaluar` ⇒ criterio comparativo o que la norma no cuantifica: da contexto,
 * no entra al veredicto. Los números viven en UMBRALES (semáforo). */
export const CRITERIOS_MULTINORMA = Object.freeze({
  tand: [
    optica('NETA', '§7.2.2.D.4 · Tabla 100.3', 'p. 50 y 236', 'FP a 20 °C ≤ 0.5% (aceite mineral)',
      maximo(UMBRALES.tand.guia, null), 'si el fabricante no publica otro valor · éster natural ≤ 1.0%'),
    optica('IEEE', '§7.2.14.8 · Tabla 18', 'p. 51',
      (ctx) => `≤ ${guiaIEEE(ctx)}% normal · ${guiaIEEE(ctx)}–1.0% investigar · > 1.0% fuera del límite de servicio`,
      (v, ctx) => maximo(guiaIEEE(ctx), UMBRALES.tand.limite)(v),
      (v, ctx) => `${num(ctx.kvAT) >= UMBRALES.tand.kvAlta ? 'aceite mineral, 230 kV o más, a 20 °C' : 'aceite mineral, a 20 °C · desde 230 kV el normal baja a 0.4%'} · éster natural: hasta 1.0%, nuevo o en servicio`),
    optica('IEEE', '§7.2.14.1.2', 'p. 48', 'Capacitancia del devanado frente al primer ensayo: hasta 5% de cambio · 5–10% investigar · más de 10%, no regresar a servicio',
      null, 'hay que compararla a mano, con el mismo esquema de medida')
  ],
  bushing: [
    optica('NETA', '§7.2.2.D.5', 'p. 50', 'FP: investigar si se aparta más de 50% de la placa',
      conPlaca((c) => c.dfpPlacaMaxPct, 'sinFpPlaca', maximo(UMBRALES.bushing.dfpPlacaPct, null)),
      notaPlaca((c) => c.dfpPlacaMaxPct, 'sinFpPlaca', 'FP')),
    optica('NETA', '§7.2.2.D.5', 'p. 50', 'Capacitancia: investigar si se aparta más de 5% de la placa',
      conPlaca((c) => c.dc1MaxPct, 'sinC1Placa', maximo(UMBRALES.bushing.dc1Pct, null)),
      notaPlaca((c) => c.dc1MaxPct, 'sinC1Placa', 'capacitancia C1')),
    optica('IEEE', '§7.3.3', 'p. 60', 'FP: desde 1.5 veces el inicial, ensayar más seguido o retirar · 3 veces, retirar de servicio',
      conPlaca((c) => c.fpRatioPlacaMax, 'sinFpPlaca', (r) => (r >= UMBRALES.bushing.fpRatioRetirar ? ESTADOS.ROJO
        : r >= UMBRALES.bushing.fpRatioInvestigar ? ESTADOS.NARANJA : ESTADOS.VERDE)),
      notaPlaca((c) => c.fpRatioPlacaMax, 'sinFpPlaca', 'FP', 'se toma la placa como valor inicial')),
    optica('IEEE', '§7.3.3', 'p. 60', 'Capacitancia: investigar si AUMENTA 5% o más sobre la placa',
      conPlaca(aumentoC1, 'sinC1Placa', (d) => (d >= UMBRALES.bushing.dc1Pct ? ESTADOS.NARANJA : ESTADOS.VERDE)),
      notaPlaca(aumentoC1, 'sinC1Placa', 'capacitancia C1'))
  ],
  excitacion: [
    optica('NETA', '§7.2.2.D.6', 'p. 50', 'Patrón de núcleo de 3 columnas: dos corrientes similares y una menor',
      (v, ctx) => {
        if (num(v) == null || !ctx.forma) return ESTADOS.NEUTRAL;
        if (v > UMBRALES.excitacion.limite) return ESTADOS.NARANJA;
        return ctx.forma === 'HLH' ? ESTADOS.VERDE : ESTADOS.AMBAR;
      },
      (v, ctx) => [
        'NETA no da porcentaje: «similares» se mide con el 10% de IEEE',
        ctx.forma && ctx.forma !== 'HLH' ? 'patrón distinto del típico: confirmar tipo de núcleo y conexión del ensayo (IEEE p. 39)' : null,
        num(v) != null && !ctx.forma ? 'faltan las corrientes por fase para ver el patrón' : null
      ].filter(Boolean).join(' · ')),
    optica('IEEE', '§7.2.11.1.1', 'p. 34', 'Núcleo de 3 columnas: investigar si las fases externas difieren más de 10%',
      maximo(UMBRALES.excitacion.limite, null), 'no aplica igual a núcleos acorazados o de 5 columnas · una diferencia menor también puede venir del núcleo')
  ],
  relacion: [
    optica('NETA', '§7.2.2.D.3', 'p. 50', '± 0.5% de la relación calculada', contraCalculada, notaCalculada(null)),
    optica('NETA', '§7.2.2.D.3', 'p. 50', '± 0.5% entre bobinas adyacentes (fases de la misma toma)',
      delContexto((c) => c.entreFasesPct, maximo(UMBRALES.relacion.limite, UMBRALES.relacion.limite)),
      medido((c) => c.entreFasesPct, '%', 'faltan las relaciones medidas por fase')),
    optica('IEEE', '§7.2.10.4', 'p. 33', '± 0.5% de la tensión de placa, en todas las tomas', contraCalculada,
      notaCalculada('en un devanado de baja con tomas, una desviación igual en las tres fases puede ser de diseño')),
    optica('IEEE', '§7.2.10.4', 'p. 33', 'Fases externas: no más de 0.5% de diferencia entre sí',
      delContexto((c) => c.externasPct, maximo(UMBRALES.relacion.limite, UMBRALES.relacion.limite)),
      medido((c) => c.externasPct, '%', 'faltan las relaciones de las fases A y C'))
  ],
  resistencia: [
    optica('NETA', '§7.2.2.D.8', 'p. 50', '≤ 2% entre fases',
      maximo(UMBRALES.resistencia.limite, null), 'NETA también admite compararla con el ensayo anterior, corregida a la misma temperatura: eso hay que hacerlo a mano'),
    optica('NETA', '§7.12.3.D.3', 'p. 145', 'Con cambiador bajo carga: consultar al fabricante si varía más de 1% entre devanados adyacentes'),
    optica('IEEE', '§7.2.7', 'p. 28', '≤ 2% entre fases · hasta 5%, usualmente satisfactorio',
      (v) => {
        v = num(v);
        if (v == null) return ESTADOS.NEUTRAL;
        if (v > UMBRALES.resistencia.satisfactorio) return ESTADOS.ROJO;
        return v > UMBRALES.resistencia.limite ? ESTADOS.AMBAR : ESTADOS.VERDE;
      })
  ],
  aislamiento: [
    // Casi ningún informe registra la temperatura del ensayo: sin el valor corregido, el
    // GΩ se compara como fue medido. En caliente la lectura es MENOR que a 20 °C (Tabla 100.14, factor > 1),
    // así que comparar sin corregir es el lado exigente; en frío (< 20 °C) es al revés.
    optica('NETA', '§7.2.2.D.2 · Tabla 100.5', 'p. 50 y 240',
      (ctx) => `≥ ${minimoAislamiento(ctx)} GΩ${rangoAislamiento(minimoAislamiento(ctx))}`,
      (v, ctx) => {
        v = num(v);
        if (v == null) return ESTADOS.NEUTRAL;
        return v < minimoAislamiento(ctx) ? ESTADOS.NARANJA : ESTADOS.VERDE;
      }, (v, ctx) => (num(v) != null && num(v) === minimoAislamiento(ctx) ? 'la lectura está justo en el mínimo · ' : '')
        + `si el fabricante no publica otro valor · lectura ${ctx.a20 ? 'corregida a 20 °C por el informe' : 'sin corregir a 20 °C'}`),
    optica('NETA', '§7.2.2.D.2', 'p. 50', 'Índice de polarización ≥ 1.0',
      (v, ctx) => (num(ctx.ipMin) == null ? ESTADOS.NEUTRAL
        : ctx.ipMin < UMBRALES.aislamiento.ipMinimo ? ESTADOS.ROJO : ESTADOS.VERDE),
      (v, ctx) => notaIP(v, ctx)),
    optica('IEEE', '§7.2.13.3', 'p. 46', 'Sin mínimo por clase de tensión: comparar con fábrica o con el ensayo anterior'),
    optica('IEEE', '§7.2.13.4', 'p. 46–47', 'Índice de polarización: < 1.0 peligroso · hasta 1.1 pobre · hasta 1.25 dudoso · hasta 2.0 regular · más, bueno',
      siEnServicio((v, ctx) => {
        const ip = num(ctx.ipMin);
        if (ip == null) return ESTADOS.NEUTRAL;
        if (ip < UMBRALES.aislamiento.ipMinimo) return ESTADOS.ROJO;
        if (ip <= UMBRALES.aislamiento.ipPobre) return ESTADOS.NARANJA;
        return ip <= UMBRALES.aislamiento.ipDudoso ? ESTADOS.AMBAR : ESTADOS.VERDE;
      }),
      (v, ctx) => (ctx.equipoNuevo ? 'equipo nuevo: IEEE no usa este índice' : [notaIP(v, ctx), 'no aplica a transformadores nuevos'].filter(Boolean).join(' · ')))
  ],
  // Aislamiento del NÚCLEO a tierra, en MΩ. No es el de los devanados (Tabla 100.5).
  nucleo: [
    optica('NETA', '§7.2.2.D.11', 'p. 50', '≥ 500 MΩ a 500 V CC, y comparable con el valor de fábrica',
      (v) => { v = num(v); return v == null ? ESTADOS.NEUTRAL : v < UMBRALES.nucleo.minMohm ? ESTADOS.NARANJA : ESTADOS.VERDE; }),
    optica('IEEE', '§7.2.6.2 · Tabla 9', 'p. 27',
      (ctx) => (ctx.equipoNuevo ? 'Equipo nuevo: más de 500 MΩ' : 'En servicio: > 100 MΩ normal · 10–100 indica deterioro · < 10 investigar'),
      (v, ctx) => {
        v = num(v);
        if (v == null) return ESTADOS.NEUTRAL;
        if (ctx.equipoNuevo) return v > UMBRALES.nucleo.minMohm ? ESTADOS.VERDE : ESTADOS.NARANJA;
        if (v < UMBRALES.nucleo.investigarMohm) return ESTADOS.NARANJA;
        return v <= UMBRALES.nucleo.normalMohm ? ESTADOS.AMBAR : ESTADOS.VERDE;
      }, (v, ctx) => (ctx.equipoNuevo ? 'por debajo, consultar al fabricante' : 'equipo nuevo: más de 500 MΩ; por debajo, consultar al fabricante'))
  ],
  // Reactancia de dispersión / impedancia de cortocircuito (%).
  reactancia: [
    optica('NETA', '§7.2.2.D.10', 'p. 50', 'Equivalente trifásico: investigar si se aparta más de 3% de la placa',
      delContexto((c) => c.difPlacaPct, maximo(UMBRALES.reactancia.limite, null)),
      medido((c) => c.difPlacaPct, '%', 'el informe no trae la impedancia de placa')),
    optica('NETA', '§7.2.2.D.10', 'p. 50', 'Cada fase: a no más de 3% del promedio de las tres',
      delContexto((c) => c.difPromedioPct, maximo(UMBRALES.reactancia.limite, null)),
      medido((c) => c.difPromedioPct, '%', 'faltan las tres lecturas por fase')),
    optica('IEEE', '§7.2.12.1.4', 'p. 41', 'Equivalente trifásico: dentro de 3% de la placa',
      delContexto((c) => c.difPlacaPct, maximo(UMBRALES.reactancia.limite, null)),
      medido((c) => c.difPlacaPct, '%', 'el informe no trae la impedancia de placa')),
    optica('IEEE', '§7.2.12.1.4', 'p. 41', 'Cada fase: dentro de 3% del promedio de las tres',
      delContexto((c) => c.difPromedioPct, maximo(UMBRALES.reactancia.limite, null)),
      medido((c) => c.difPromedioPct, '%', 'faltan las tres lecturas por fase')),
    optica('IEEE', '§7.2.12.5', 'p. 44', 'Frente al ensayo anterior: hasta 2% de cambio no es significativo · más de 3%, posible movimiento del devanado',
      delContexto((c) => c.cambioPct, (d) => (d > UMBRALES.reactancia.limite ? ESTADOS.NARANJA : d > UMBRALES.reactancia.sinCambio ? ESTADOS.AMBAR : ESTADOS.VERDE)),
      medido((c) => c.cambioPct, '%', 'no hay un ensayo anterior en la misma toma y conexión'))
  ],
  collar: [
    optica('NETA', '§7.2.2.D.5', 'p. 50', 'Investigar por encima de 0.1 W (100 mW)', maximo(UMBRALES.collar.limite, null)),
    optica('IEEE', '§7.3.3', 'p. 60', 'Límite aceptable: 0.1 W (100 mW)', maximo(UMBRALES.collar.limite, null))
  ],
  // Pruebas COMPARATIVAS: ninguna de las dos normas da un número que las apruebe.
  drm: [
    optica('NETA', '§7.2.2.D.9', 'p. 50', 'Comparar con el ensayo anterior; no fija tiempos'),
    optica('NETA', '§7.12.3.D.5', 'p. 145', 'Cambiador bajo carga: comparar con el ensayo de fábrica'),
    optica('IEEE', null, null, 'Sin criterio para esta prueba')
  ],
  sfra: [
    optica('NETA', '§7.2.2.D.7', 'p. 50', 'Comparar con la huella de fábrica y con el ensayo anterior'),
    optica('IEEE', 'Anexo F', 'p. 93', 'Comparar con la huella de referencia; sin límite numérico')
  ],
  dfr: [
    optica('NETA', '§7.2.2.D.13', 'p. 51', 'Comparar con el ensayo anterior y con los límites publicados de humedad del papel'),
    optica('IEEE', 'Anexo G', 'p. 97–100', 'Estima la humedad del papel por modelo; sin límite numérico')
  ]
});

// Qué mide cada criterio, donde una prueba califica más de una magnitud: que NETA pida más
// GΩ y que IEEE acepte el índice de polarización no es una contradicción entre normas.
const MAGNITUDES = Object.freeze({ aislamiento: ['gohm', 'ip', 'gohm', 'ip'], reactancia: ['placa', 'fases', 'placa', 'fases', 'cambio'] });

const citar = (o) => (o.clausula ? `${CUERPOS[o.cuerpo].nombre} ${o.clausula}` : CUERPOS[o.cuerpo].nombre);
const evaluable = (o) => o.estado && o.estado.nivel >= 0;
const peorDe = (ops) => ops.reduce((peor, o) => (o.estado.nivel > peor.nivel ? o.estado : peor), ops[0].estado);

/**
 * Evalúa la métrica peor-caso de una prueba contra TODOS sus criterios.
 * @param {string} familia  una clave de CRITERIOS_MULTINORMA
 * @param {number|null} valor  métrica peor-caso (null = solo los criterios, sin veredicto)
 * @param {object} [ctx]  lo que arma `contextoPrueba` (mínimo de aislamiento, datos de placa del buje, forma del patrón, IP)
 * @returns {{opticas:Array, consolidado:object, divergen:boolean}|null}
 */
export function evaluarMultiNorma(familia, valor, ctx = {}) {
  const defs = CRITERIOS_MULTINORMA[familia];
  if (!defs) return null;
  const c = ctx || {};
  const opticas = defs.map((d) => ({
    cuerpo: d.cuerpo,
    clausula: d.clausula,
    pagina: d.pagina,
    norma: citar(d),
    evaluable: !!d.evaluar, // false = la norma no da un número: solo compara
    umbral: (typeof d.umbral === 'function') ? d.umbral(c) : d.umbral,
    estado: d.evaluar ? d.evaluar(valor, c) : ESTADOS.NEUTRAL,
    nota: ((typeof d.nota === 'function') ? d.nota(valor, c) : d.nota) || null
  }));
  // Solo los criterios con veredicto real (nivel ≥ 0) entran al consolidado.
  const evaluables = opticas.filter(evaluable);
  const consolidado = evaluables.length ? peorDe(evaluables) : ESTADOS.NEUTRAL;
  const magnitud = (o) => (MAGNITUDES[familia] || [])[opticas.indexOf(o)] || familia;
  // Divergen cuando un cuerpo ACEPTA (verde o vigilar) y el otro NO (investigar o
  // fuera) y los dos miran la misma magnitud: dos matices del mismo rechazo no son una
  // divergencia, y aceptar otra magnitud tampoco.
  const seContradicen = (ops) => new Set(ORDEN_CUERPOS.map((id) => ops.filter((o) => o.cuerpo === id))
    .filter((suyas) => suyas.length).map((suyas) => peorDe(suyas).nivel < ESTADOS.NARANJA.nivel)).size > 1;
  const divergen = seContradicen(evaluables)
    && [...new Set(evaluables.map(magnitud))].some((m) => seContradicen(evaluables.filter((o) => magnitud(o) === m)));
  return { opticas, consolidado, divergen };
}

/**
 * Separa una evaluación por cuerpo normativo: el veredicto de cada uno es el peor
 * de SUS criterios (NEUTRAL si solo da criterios comparativos o falta el dato).
 * @param {{opticas:Array}|null} ev  salida de `evaluarMultiNorma`
 * @returns {Array<{id:string, nombre:string, alcance:string, estado:object, opticas:Array}>}
 */
export function segmentarPorCuerpo(ev) {
  const opticas = (ev && ev.opticas) || [];
  return ORDEN_CUERPOS.map((id) => {
    const suyas = opticas.filter((o) => o.cuerpo === id);
    const evaluables = suyas.filter(evaluable);
    return { ...CUERPOS[id], opticas: suyas, estado: evaluables.length ? peorDe(evaluables) : ESTADOS.NEUTRAL };
  });
}

/**
 * Cuántas mediciones cumplen el criterio de cada cuerpo, y cuántas no.
 * @param {Array<{opticas:Array}>} evs  salidas de `evaluarMultiNorma`
 * @returns {Array<{id,nombre,alcance,opticas,total,cumplen,vigilar,investigar,fuera}>}
 */
export function conteoPorCuerpo(evs) {
  const lista = (evs || []).filter(Boolean).map(segmentarPorCuerpo);
  return ORDEN_CUERPOS.map((id, i) => {
    const suyos = lista.map((c) => c[i]);
    const n = (e) => suyos.filter((c) => c.estado === e).length;
    const conDato = suyos.filter((c) => c.estado.nivel >= 0).length;
    return {
      ...CUERPOS[id], opticas: suyos.length ? suyos[0].opticas : [], total: conDato,
      cumplen: n(ESTADOS.VERDE), vigilar: n(ESTADOS.AMBAR), investigar: n(ESTADOS.NARANJA), fuera: n(ESTADOS.ROJO)
    };
  });
}

/* ─── Excitación: diferencia entre externas y forma del patrón ─── */

/** {A,B,C} a partir de rótulos «Fase A», «B», «H1-H0»… y sus valores (mismo orden). */
export function fasesABC(nombres, valores) {
  const out = {};
  (nombres || []).forEach((n, i) => { const f = faseDe(n); if (f) out[f] = num(valores[i]); });
  return out;
}

/**
 * Diferencia % entre las dos fases EXTERNAS (A y C), sobre la mayor, como la
 * reportan los laboratorios. IEEE no dice contra cuál dividir. Si NINGUNA fase viene
 * rotulada usa las dos corrientes mayores (la central es la menor en 3 columnas); si
 * vienen rotuladas y falta A o C, no se puede calcular: nunca se compara la central.
 * @param {{A?:number,B?:number,C?:number}} fases
 * @param {Array<number>} [valores]  corrientes sin rótulo de fase
 * @returns {number|null}
 */
export function deltaExternas(fases, valores = []) {
  let a = num(fases && fases.A), c = num(fases && fases.C);
  if (a == null || c == null) {
    if (fases && ['A', 'B', 'C'].some((f) => num(fases[f]) != null)) return null;
    const v = valores.map(num).filter((x) => x != null).sort((x, y) => y - x);
    [a, c] = [v[0] ?? null, v[1] ?? null];
  }
  if (a == null || c == null) return null;
  const mayor = Math.max(Math.abs(a), Math.abs(c));
  return mayor ? Math.abs(a - c) / mayor * 100 : null;
}

/**
 * Forma del patrón de excitación según la fase central (B). Sin rótulo de fase se
 * mira si la corriente que se aparta de las otras dos es la menor o la mayor.
 * 'HLH' = una menor · 'LHL' = una mayor · 'similares' = sin fase distinta.
 * @returns {('HLH'|'LHL'|'similares'|null)}
 */
export function formaExcitacion(fases, valores = []) {
  const A = num(fases && fases.A), B = num(fases && fases.B), C = num(fases && fases.C);
  if (A != null && B != null && C != null) {
    if (B < A && B < C) return 'HLH';
    return (B > A && B > C) ? 'LHL' : 'similares';
  }
  const v = valores.map(num).filter((x) => x != null).sort((x, y) => y - x);
  if (v.length !== 3) return null;
  const arriba = v[0] - v[1], abajo = v[1] - v[2];
  if (arriba === abajo) return 'similares';
  return abajo > arriba ? 'HLH' : 'LHL';
}

/* ─── Aislamiento: cada lectura contra el mínimo de SU devanado ── */

/**
 * La lectura de aislamiento MÁS comprometida: la que queda más cerca de su mínimo (o
 * más por debajo). NETA fija el mínimo por la tensión de cada devanado (Tabla 100.5):
 * 0.9 GΩ en uno de 480 V cumple de sobra aunque el de 34.5 kV pida 5. Entre dos
 * devanados manda el de mayor tensión.
 * @param {Array<{rotulo:string, gohm:number}>} lecturas
 * @param {{kvs?:number[], minClase?:number}} [base]  tensiones de placa y mínimo general
 * @returns {{valor:(number|null), minClase:(number|null), a20?:boolean}}  `a20`: esa
 *   lectura ya viene corregida a 20 °C
 */
export function peorAislamiento(lecturas, base = {}) {
  const general = num(base.minClase) ?? minNetaGohm((base.kvs || [])[0]);
  const rotulos = (lecturas || []).map((l) => (l && l.rotulo) || '');
  let peor = null;
  for (const l of lecturas || []) {
    const g = num(l && l.gohm);
    if (g == null) continue;
    const min = minNetaGohm(kvDevanado(devanadoDe(l.rotulo), base.kvs, rotulos)) ?? general;
    const razon = g / (min ?? UMBRALES.aislamiento.minGohm);
    if (!peor || razon < peor.razon) peor = { razon, valor: g, minClase: min, a20: !!l.a20 };
  }
  return peor ? { valor: peor.valor, minClase: peor.minClase, a20: peor.a20 } : { valor: null, minClase: general };
}

/* ─── Contexto de la evaluación a partir del informe ──────────────
 * `inf` trae los campos canónicos. Si además trae `medido` (lo que
 * `completarInforme` leyó de TODAS las tomas y series de los bloques), los dos se
 * combinan: el veredicto de la tarjeta es el mismo que el del detalle. */

const lista = (v) => (Array.isArray(v) ? v.filter(Boolean) : []);
const extremo = (fn, ...v) => { const n = v.flat().map(num).filter((x) => x != null); return n.length ? fn(...n) : null; };
const mayor = (...v) => extremo(Math.max, ...v);
const menor = (...v) => extremo(Math.min, ...v);
// Lo que una PERSONA corrigió en «Editar datos» manda sobre lo que leyó la IA. La marca
// dice la prueba («collar») o la fila («resistencia:AT», «tand:CH»): con la prueba entera
// solo cuenta lo guardado; con la fila, `completarInforme` ya quitó esa lectura y las
// demás se siguen calificando.
const medidoDe = (inf, key) => (inf && inf.medido && (key === 'nucleo' || !lista(inf.editados).includes(key)) && inf.medido[key]) || {};
// Informes corregidos a mano ANTES de que existiera esa marca: no se sabe qué prueba se
// tocó, así que entre el valor guardado y el leído por la IA manda el PEOR. «previo» lo
// recuerda cuando el informe se vuelve a editar.
export const EDICION_PREVIA = 'previo';
export const corregidoSinMarca = (inf) => !!(inf && inf.pdf && inf.pdf.estado === 'procesado')
  && (!Array.isArray(inf.editados) || inf.editados.includes(EDICION_PREVIA));

/** Devanado o par de una fila, sin importar el orden («MT-AT» y «AT/MT» son la misma). */
export const claveFila = (rotulo) => { const d = devanadoDe(rotulo).split('/'); return ['AT', 'MT', 'BT'].filter((x) => d.includes(x)).join('/'); };

/** Qué se corrigió a mano de una prueba: ['AT'], ['CH']…, [''] si fue entera, [] si nada. */
export const filasCorregidas = (inf, key) => lista(inf && inf.editados).map(String)
  .filter((e) => e === key || e.startsWith(`${key}:`)).map((e) => e.slice(key.length + 1));
/** ¿Alguien corrigió esta prueba, entera o en alguna fila? */
export const pruebaCorregida = (inf, key) => filasCorregidas(inf, key).length > 0;

/**
 * Lo que el lector local leyó SIN IA de una prueba y nadie ha confirmado: ni verde ni rojo,
 * por verificar. Un número suelto que no se sabe de qué devanado es viene en `sin_confirmar`;
 * la tan δ y la excitación, en su sitio, con el PDF en estado «extraido».
 * @returns {number|null}  el valor por confirmar (el peor, si son varias secciones)
 */
export function leidoSinConfirmar(inf, key) {
  const suelto = num(((inf && inf.sin_confirmar) || {})[key]);
  if (suelto != null || !(inf && inf.pdf && inf.pdf.estado === 'extraido')) return suelto;
  const dichas = filasCorregidas(inf, key);
  if (key === 'excitacion') return dichas.length ? null : deltaExcitacion(inf.excitacion);
  return key === 'tand' ? mayor(lista(inf.tand).filter((t) => !dichas.includes('') && !dichas.includes(codigoSeccion(t.code))).map((t) => t.valor_pct)) : null;
}

/** El estado con su duda: lo leído sin IA y sin confirmar, lo marcado «verificar» por el informe, o un detalle que no se pudo leer, no sale en verde. */
export function conDuda(key, inf, estado) {
  const duda = !!(inf && inf.sin_detalle) || leidoSinConfirmar(inf, key) != null || (key === 'resistencia' && lista(inf && inf.resistencia).some((r) => r.verificar));
  return duda && estado && estado.nivel < ESTADOS.AMBAR.nivel ? ESTADOS.AMBAR : estado;
}

const PIEZAS_NUCLEO = [['núcleo', /nucle|(^|[^a-z])core/], ['herrajes', /herraje|clamp/], ['yugo', /yugo|yoke/], ['bastidor', /bastidor|frame/]];
/** Marca de una lectura del núcleo: «nucleo» es la del núcleo a tierra; las otras piezas, «nucleo:herrajes»… */
export function marcaNucleo(rotulo) {
  const t = llano(rotulo), p = PIEZAS_NUCLEO.filter(([, re]) => re.test(t)).map(([n]) => n);
  return !p.length || (p.length === 1 && p[0] === 'núcleo') ? 'nucleo' : `nucleo:${p.join('–')}`;
}

// Cada dato del formulario con la marca que le toca. Una fila que no dice de qué devanado
// es marca la prueba entera. El núcleo se escribe en la lista del aislamiento, pero es
// otra prueba. «Verificar» no cambia el valor: no cuenta como corrección.
// Una letra sola en la casilla «Devanado» es el devanado (P/S/T o H/X/Y); en «Asociado»,
// la «T» es tierra.
const LETRA_DEV = { P: 'AT', H: 'AT', PRIM: 'AT', S: 'MT', X: 'MT', SEC: 'MT', Y: 'BT', TER: 'BT' };
const letraDev = (d) => { const t = String(d == null ? '' : d).trim(); return LETRA_DEV[t.toUpperCase().replace(/\.$/, '')] || t; };
const devFormulario = (d) => (/^\s*t\s*$/i.test(String(d)) ? 'BT' : letraDev(d));
const parFormulario = (r) => claveFila([devFormulario(r.devanado), letraDev(r.asociado)].filter(Boolean).join('-'));
function datosFormulario(m) {
  const fila = (key, f, valor, v) => {
    const c = parFormulario(f);
    // Con devanado, lo que cuenta es el valor: «MT» y «MT (YNyn0)» son la misma fila.
    return { marca: c ? `${key}:${c}` : key, valor, v: c ? v : [f.devanado, f.asociado, v] };
  };
  const suelto = (marca, valor) => ({ marca, valor, v: valor });
  return [
    ...Object.entries(m.tand || {}).map(([c, v]) => suelto(`tand:${codigoSeccion(c)}`, v)),
    suelto('excitacion', m.excitacion_delta), suelto('collar', m.collar_mw),
    ...lista(m.relacion).map((r) => fila('relacion', r, r.desviacion_pct, r.desviacion_pct)),
    ...lista(m.resistencia).map((r) => fila('resistencia', r, r.no_medido || r.delta_max_pct, [r.delta_max_pct, !!r.no_medido])),
    ...lista(m.aislamiento).map((a) => (esNucleo([a.devanado, a.asociado].filter(Boolean).join('-'))
      ? suelto(marcaNucleo([a.devanado, a.asociado].filter(Boolean).join('-')), a.gohm) : fila('aislamiento', a, a.gohm, a.gohm))),
    { marca: 'drm', valor: m.drmOn, v: [m.drm_min, m.drm_max] }
  ].filter((d) => d.valor != null && d.valor !== false && String(d.valor).trim() !== '')
    .map((d) => ({ marca: d.marca, id: JSON.stringify([d.marca, d.v]) }));
}

// Pruebas cuyo dato se escribe entero en el formulario.
const DEL_FORMULARIO = ['tand', 'excitacion', 'collar', 'relacion', 'resistencia', 'aislamiento'];

// La relación «AT» que solo ganó su otro devanado («AT/MT») sigue siendo la misma fila: se
// compara ya con su nombre nuevo, para no marcar como corregidas todas las de AT.
function mismasRelaciones(antes, ahora) {
  const clave = parFormulario;
  const renombradas = new Map();
  const relacion = antes.map((r) => {
    const n = r.i == null ? null : ahora.find((x) => x.i === r.i), v = clave(r), w = n ? clave(n) : '';
    if (!v || v.includes('/') || !w.split('/').includes(v) || w === v) return r;
    renombradas.set(`relacion:${v}`, `relacion:${w}`);
    return { ...r, devanado: n.devanado, asociado: n.asociado };
  });
  return { relacion, renombradas };
}

/**
 * Lo que una persona acaba de corregir en «Editar datos», comparando el formulario antes y
 * después (valores nuevos, cambiados o borrados), más lo que ya estaba marcado.
 * @param {object} inf  informe que se editó
 * @param {object} antes  formulario recién abierto
 * @param {object} ahora  formulario al guardar
 * @param {{confirmar?:boolean}} [opts]  la persona dio por buenos TODOS los valores escritos
 * @returns {string[]}  «collar», «tand:CH», «relacion:AT/MT»…
 */
export function pruebasEditadas(inf, antes, ahora, { confirmar = false } = {}) {
  const { relacion, renombradas } = mismasRelaciones(lista(antes.relacion), lista(ahora.relacion));
  const a = datosFormulario({ ...antes, relacion }), b = datosFormulario(ahora);
  const sinPar = (x, y) => x.filter((d) => !y.some((e) => e.id === d.id));
  // Al confirmar, lo que está en blanco también es una respuesta: ya no se toma del PDF.
  const leidas = inf && inf.medido;
  const enteras = !confirmar ? [] : DEL_FORMULARIO.filter((k) => (leidas && leidas[k]) || b.some((d) => d.marca.split(':')[0] === k));
  const nuevas = [...sinPar(a, b), ...(confirmar ? b : sinPar(b, a))].map((d) => d.marca).filter((q) => !enteras.includes(q.split(':')[0]));
  const previas = lista(inf && inf.editados).filter((e) => !(confirmar && (e === EDICION_PREVIA || enteras.includes(String(e).split(':')[0])))).map((e) => renombradas.get(e) || e);
  return [...new Set([...(corregidoSinMarca(inf) && !confirmar ? [EDICION_PREVIA] : []), ...previas, ...enteras, ...nuevas])];
}

/** Código de la sección de aislamiento de un rótulo («CH (AT–T)» → «CH»). */
export function codigoSeccion(rotulo) {
  const t = String(rotulo == null ? '' : rotulo).toUpperCase().replace(/\s+/g, '');
  const m = t.match(/^C[HLTXY]{1,2}(\+C?[HLTXY]{1,2})*(?![A-Z])/);
  return m ? m[0] : t;
}

/**
 * ¿Es la recepción de un equipo nuevo? Ni la norma ni el informe lo dicen: aquí se toma
 * como nuevo si se ensayó el año en que se fabricó o el siguiente. El año de fabricación
 * sale de la placa del informe o, si no la trae, de la ficha de la unidad.
 */
export function esEquipoNuevo(inf, anoUnidad = null) {
  const hecho = num(inf && inf.identidad && inf.identidad.ano_fabricacion) ?? num(anoUnidad), ensayo = num(inf && inf.ano);
  return hecho != null && ensayo != null && ensayo - hecho >= 0 && ensayo - hecho <= 1;
}
// «AT–Tierra (CH)», «ICH» o «AT–T» son la sección CH que guarda el informe. La de baja es CT
// en un equipo de tres devanados y CL en uno de dos. Una combinada («CH+CHL») no es ninguna.
const SECCION = { AT: 'CH', MT: 'CL', BT: 'CT', 'AT/MT': 'CHL', 'AT/BT': 'CHT', 'MT/BT': 'CLT' };
function seccionDicha(rotulo, tres) {
  const t = String(rotulo || '');
  if (t.includes('+')) return '';
  const m = t.match(/(?:^|[^A-Z])I?(CHL|CLT|CHT|CH|CL|CT)(?![A-Z])/);
  const c = m ? m[1] : SECCION[claveFila(t)] || '';
  return m || tres ? c : c.replace('T', 'L');
}

const valoresDe = (fases) => lista(fases).map((f) => num(f.valor));
const limpiar = (v) => (v == null ? null : +v.toFixed(6));

// Excitación guardada en el informe. Los informes viejos traen la diferencia entre las
// dos corrientes MAYORES, que no es lo que pide IEEE: si coincide con esa cuenta, se
// rehace con las externas; si no, manda la peor (la guardada puede ser de otra toma).
function deltaExcitacion(exc) {
  const fases = lista(exc && exc.fases), v = valoresDe(fases);
  const dicho = num(exc && exc.delta_ext_pct);
  const externas = deltaExternas(fasesABC(fases.map((f) => f.fase || f.term), v), v);
  if (externas == null || dicho == null) return dicho ?? limpiar(externas);
  const dosMayores = deltaExternas({}, v);
  return dosMayores != null && Math.abs(dicho - dosMayores) < 0.05 ? limpiar(externas) : limpiar(Math.max(dicho, externas));
}

// Desbalance de una fila de resistencia: el del informe, o el de sus fases si es mayor.
export function deltaResistencia(fila) {
  const v = valoresDe(fila.fases).filter((x) => x != null);
  const prom = v.reduce((a, b) => a + b, 0) / (v.length || 1);
  return mayor(num(fila.delta_max_pct), v.length >= 2 && prom ? limpiar((Math.max(...v) - Math.min(...v)) / Math.abs(prom) * 100) : null);
}

const filasAislamiento = (inf) => lista(inf && inf.aislamiento)
  .map((a) => ({ rotulo: [a.devanado, a.asociado].filter(Boolean).join('-'), gohm: num(a.gohm) }));
function lecturasDevanados(inf) {
  const leidas = lista(medidoDe(inf, 'aislamiento').lecturas);
  // La fila guardada es la medida; si el informe trae ese devanado corregido a 20 °C, cede.
  const a20 = corregidoSinMarca(inf) ? [] : leidas.filter((l) => l.a20).map((l) => claveFila(l.rotulo)).filter(Boolean);
  return [...filasAislamiento(inf).filter((l) => !esNucleo(l.rotulo) && !a20.includes(claveFila(l.rotulo))), ...leidas];
}
const tensionesDe = (inf, base) => {
  const propias = tensionesKv(inf && inf.identidad && inf.identidad.tensiones);
  return propias.length ? propias : ((base && base.kvs) || []);
};

/** Contexto normativo del buje a partir del campo canónico `bushing`. */
export function contextoBuje(b) {
  const s = b || {};
  return {
    dfpPlacaMaxPct: num(s.dfp_placa_max_pct),
    fpRatioPlacaMax: num(s.fp_ratio_placa_max),
    dc1MaxPct: num(s.dc1_max_pct),
    dc1AumentoMaxPct: num(s.dc1_aumento_max_pct),
    sinFpPlaca: num(s.bujes_sin_fp_placa) || 0,
    sinC1Placa: num(s.bujes_sin_c1_placa) || 0
  };
}

/**
 * Todo lo que la evaluación necesita además del valor, en UN solo sitio: matriz,
 * tarjeta de calificación y tendencia califican igual porque lo arman aquí.
 * @param {string} key  prueba
 * @param {object} inf  informe con sus campos canónicos
 * @param {{minClase?:number, kvs?:number[], anoUnidad?:number}} [base]  mínimo NETA (GΩ),
 *   tensiones y año de fabricación de la unidad; mandan los de la placa del propio informe
 */
export function contextoPrueba(key, inf, base = {}) {
  const kvs = tensionesDe(inf, base);
  const ctx = { ...base, kvs, kvAT: kvs[0] ?? null };
  if (esEquipoNuevo(inf, base && base.anoUnidad)) ctx.equipoNuevo = true;
  const medido = medidoDe(inf, key);
  if (key === 'bushing') return { ...ctx, ...contextoBuje(inf && inf.bushing) };
  if (key === 'aislamiento') {
    const peor = peorAislamiento(lecturasDevanados(inf), ctx);
    ctx.minClase = peor.minClase;
    if (peor.a20) ctx.a20 = true;
    ctx.ipMin = num(inf && inf.ip_min); // sale de los bloques del informe (`ipMinimo`)
  }
  if (key === 'excitacion') {
    const fases = lista(inf && inf.excitacion && inf.excitacion.fases), valores = valoresDe(fases);
    // «Editar datos» solo cambia la diferencia: la forma del patrón sigue siendo la leída.
    ctx.forma = ((inf && inf.medido && inf.medido.excitacion) || {}).forma || formaExcitacion(fasesABC(fases.map((f) => f.fase || f.term), valores), valores);
  }
  if (key === 'relacion') {
    const filas = lista(inf && inf.relacion);
    const entre = filas.map((r) => valoresDe(r.fases).filter((x) => x != null)).filter((v) => v.length >= 2)
      .map((v) => { const b = Math.min(...v.map(Math.abs)); return b ? limpiar((Math.max(...v) - Math.min(...v)) / b * 100) : null; });
    const externas = filas.map((r) => fasesABC(lista(r.fases).map((f) => f.fase || f.term), valoresDe(r.fases)))
      .map((f) => { const b = Math.min(Math.abs(num(f.A)), Math.abs(num(f.C))); return num(f.A) != null && num(f.C) != null && b ? limpiar(Math.abs(f.A - f.C) / b * 100) : null; });
    ctx.entreFasesPct = mayor(entre, medido.entreFases);
    ctx.externasPct = mayor(externas, medido.externas);
    ctx.sinCalculada = mayor(filas.map((r) => r.desviacion_pct), medido.desviacion) == null
      && (ctx.entreFasesPct != null || ctx.externasPct != null);
  }
  if (key === 'reactancia') {
    ctx.difPlacaPct = num(medido.difPlaca); ctx.difPromedioPct = num(medido.difPromedio);
    // Cambio frente al ensayo anterior (IEEE §7.2.12.5): lo pone `anotarCambios`.
    ctx.cambio = Object.values(medido.cambios || {}).reduce((p, d) => (p == null || Math.abs(d) > Math.abs(p) ? d : p), null);
    ctx.cambioPct = ctx.cambio == null ? null : Math.abs(ctx.cambio);
  }
  return ctx;
}

/**
 * Métrica peor-caso de una prueba (la misma que alimenta la tarjeta y la tendencia).
 * @param {string} key  familia
 * @param {object} inf  informe con campos canónicos
 * @param {object} [base]  lo mismo que `contextoPrueba`
 * @returns {number|null}
 */
export function metricaPrueba(key, inf, base = {}) {
  if (!inf) return null;
  const medido = medidoDe(inf, key);
  switch (key) {
    case 'tand': {
      // Una sección que el informe ya trae corregida a 20 °C no vuelve a contar sin corregir.
      const tres = lista(inf.tand).some((t) => /T/.test(codigoSeccion(t.code)));
      const a20 = corregidoSinMarca(inf) ? [] : lista(medido.a20).flatMap((c) => [c, seccionDicha(c, tres)]);
      return mayor(lista(inf.tand).filter((t) => !a20.includes(codigoSeccion(t.code))).map((t) => t.valor_pct), medido.valor);
    }
    case 'bushing':
      return num(inf.bushing && inf.bushing.fp_max_pct);
    case 'excitacion':
      return corregidoSinMarca(inf) ? mayor(medido.valor, deltaExcitacion(inf.excitacion)) : num(medido.valor) ?? deltaExcitacion(inf.excitacion);
    case 'relacion': {
      const contra = mayor(lista(inf.relacion).map((r) => (num(r.desviacion_pct) == null ? null : Math.abs(r.desviacion_pct))), medido.desviacion);
      return contra ?? contextoPrueba('relacion', inf, base).entreFasesPct;
    }
    case 'resistencia': {
      // Lo que se midió en todas las tomas de un devanado reemplaza al resumen guardado.
      const porDev = medido.porDevanado || {};
      const filas = lista(inf.resistencia).filter((r) => !r.no_medido)
        .filter((r) => corregidoSinMarca(inf) || porDev[devanadoDe(r.devanado)] == null || !devanadoDe(r.devanado));
      return mayor(filas.map(deltaResistencia), Object.values(porDev));
    }
    case 'aislamiento':
      return peorAislamiento(lecturasDevanados(inf), { ...base, kvs: tensionesDe(inf, base) }).valor;
    case 'nucleo':
      return menor(filasAislamiento(inf).filter((l) => l.gohm != null && esNucleo(l.rotulo)).map((l) => limpiar(l.gohm * 1000)), medido.mohm);
    case 'reactancia':
      return mayor(medido.difPlaca, medido.difPromedio);
    case 'collar':
      return mayor(inf.collar && inf.collar.max_mw, medido.valor);
    default:
      return null;
  }
}
