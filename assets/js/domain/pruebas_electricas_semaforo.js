// ═══════════════════════════════════════════════════════════════
// PRUEBAS ELÉCTRICAS — semáforo normativo · dominio puro (sin DOM)
// ───────────────────────────────────────────────────────────────
// Los NÚMEROS de los criterios (UMBRALES) y los estados del semáforo. Qué norma
// respalda cada número, con cláusula y página, lo dice el catálogo de
// `pruebas_electricas_multinorma.js` (99 §285). Las dos normas del tablero:
//   · ANSI/NETA ATS-2025  · recepción en campo
//   · IEEE C57.152-2013   · diagnóstico en campo
// Un número sin respaldo en una de las dos no califica (o se rotula como lo que
// es: referencia de fabricante o práctica).
//
// Todas las funciones son puras: reciben input y devuelven un estado
// determinístico. Sin DOM, sin Firestore. Tests con node --test.
// ═══════════════════════════════════════════════════════════════

/* ─── Estados del semáforo (clases CSS heredadas del tablero) ──── */
// b-g = verde (dentro de norma) · dot g
// b-a = ámbar (vigilar / verificar) · dot a
// b-o = naranja (investigar) · dot o
// b-r = rojo (fuera de norma) · dot r
// b-n = neutral (sin dato tabulado / no medido) · dot n
export const ESTADOS = Object.freeze({
  VERDE:    { clase: 'b-g', dot: 'g', nivel: 0, etiqueta: 'dentro de norma' },
  AMBAR:    { clase: 'b-a', dot: 'a', nivel: 1, etiqueta: 'vigilar / verificar' },
  NARANJA:  { clase: 'b-o', dot: 'o', nivel: 2, etiqueta: 'investigar' },
  ROJO:     { clase: 'b-r', dot: 'r', nivel: 3, etiqueta: 'fuera de norma' },
  NEUTRAL:  { clase: 'b-n', dot: 'n', nivel: -1, etiqueta: 'sin dato tabulado' },
  // La prueba SÍ se hizo, pero ninguna norma le pone número: se muestra lo medido
  // y no entra al estado global (nivel -1).
  COMPARATIVO: { clase: 'b-n', dot: 'n', nivel: -1, etiqueta: 'sin límite normativo' }
});

/* ─── Umbrales (fuente de verdad de los números) ──────────────── */
// `ymax` es solo el tope del eje de las gráficas.
export const UMBRALES = Object.freeze({
  // Factor de potencia / tan δ (%) a 20 °C, aceite mineral < 230 kV.
  // NETA Tabla 100.3 (p. 236): 0.5 · IEEE Tabla 18 (p. 51): 0.5 normal, 1.0 servicio.
  tand: Object.freeze({
    guia: 0.5,         // > 0.5 → investigar (las dos normas)
    limite: 1.0,       // > 1.0 → fuera del límite de servicio (IEEE)
    guiaAlta: 0.4,     // IEEE Tabla 18: límite normal en transformadores de 230 kV o más
    kvAlta: 230,
    ymax: 1.6
  }),
  // Bujes: SIEMPRE contra su placa; ninguna de las dos da un FP absoluto.
  // NETA D.5 (p. 50): ±50 % del FP y ±5 % de la capacitancia · IEEE §7.3.3 (p. 60).
  bushing: Object.freeze({
    dfpPlacaPct: 50,
    dc1Pct: 5,
    fpRatioInvestigar: 1.5,
    fpRatioRetirar: 3
  }),
  // Corriente de excitación: diferencia entre las fases externas (IEEE p. 34).
  excitacion: Object.freeze({
    limite: 10,        // > 10 % → investigar
    ymax: 12
  }),
  // Relación de transformación: ±0.5 % (NETA D.3, p. 50 · IEEE §7.2.10.4, p. 33).
  relacion: Object.freeze({
    limite: 0.5,
    ymax: 0.6
  }),
  // Resistencia de devanados: desbalance entre fases (%).
  // NETA D.8 (p. 50): 2 · IEEE §7.2.7 (p. 28): 2, y hasta 5 «satisfactorio».
  resistencia: Object.freeze({
    limite: 2,
    satisfactorio: 5,
    ymax: 6
  }),
  // Resistencia de aislamiento (CC): NETA Tabla 100.5 (p. 240), devanado > 5 kV.
  // El mínimo por tensión lo da `minNetaGohm`. Índice de polarización: NETA D.2
  // (p. 50) ≥ 1.0 · IEEE §7.2.13.4 (p. 46–47).
  aislamiento: Object.freeze({
    minGohm: 5,
    ipMinimo: 1.0,
    ipPobre: 1.1,
    ipDudoso: 1.25,
    ymax: 6
  }),
  // Aislamiento del núcleo (MΩ): NETA D.11 (p. 50) ≥ 500 · IEEE Tabla 9 (p. 27).
  nucleo: Object.freeze({
    minMohm: 500,
    normalMohm: 100,
    investigarMohm: 10
  }),
  // Reactancia de dispersión: 3 % contra la placa y contra el promedio de las fases
  // (NETA D.10, p. 50 · IEEE §7.2.12.1.4, p. 41). `sinCambio`: frente al ensayo anterior,
  // hasta ±2 % no es significativo y más de ±3 % sí (IEEE §7.2.12.5, p. 44).
  reactancia: Object.freeze({ limite: 3, sinCambio: 2 }),
  // Collar caliente: 0.1 W = 100 mW (NETA D.5, p. 50 · IEEE §7.3.3, p. 60).
  collar: Object.freeze({
    limite: 100,       // > 100 mW → investigar
    ymax: 110
  }),
  // DRM · conmutador bajo carga. NI NETA NI IEEE fijan tiempos de transición: esta
  // ventana es una referencia de fabricante POR CONFIRMAR: se menciona, no califica.
  drm: Object.freeze({
    min: 40,
    max: 70,
    ymax: 80
  })
});

/* ─── Resistencia de aislamiento: mínimo de NETA para el transformador ──
 * ANSI/NETA ATS-2025, Tabla 100.5 (p. 240), columna de aislamiento LÍQUIDO, por
 * tensión nominal del DEVANADO. Son TRES filas: por encima de 5 kV el mínimo es el
 * mismo (5 GΩ) a 13.8 que a 110 kV. IEEE C57.152 no da mínimo por clase (p. 46).
 * La escalera de 15/20/25/30 GΩ que hubo aquí no está en ninguna de las dos ni en el
 * MO.00418 (99 §285). */
export const NETA_IR_MIN_GOHM = Object.freeze([
  { kv: 0.6, gohm: 0.1 }, { kv: 5, gohm: 1 }, { kv: Infinity, gohm: UMBRALES.aislamiento.minGohm }
]);

/** Mínimo NETA (GΩ) para la tensión nominal de un devanado (kV). null sin tensión. */
export function minNetaGohm(kv) {
  const v = typeof kv === 'string' ? Number(kv.replace(',', '.')) : kv;
  if (esNulo(v) || typeof v !== 'number') return null;
  return NETA_IR_MIN_GOHM.find((r) => v <= r.kv).gohm;
}

/* ─── Helpers internos ────────────────────────────────────────── */

function esNulo(v) {
  return v === null || v === undefined || v === '' ||
    (typeof v === 'number' && Number.isNaN(v));
}

/* ─── Calificadores por prueba (un solo valor → estado) ───────────
 * Resultado MÁS ESTRICTO de las dos normas cuando basta el valor medido. El
 * veredicto separado por norma lo da `evaluarMultiNorma`; un test vigila que las
 * dos vías no se separen. */

/** Factor de potencia / tan δ (%): ≤0.5 verde · 0.5–1.0 investigar · >1.0 fuera. */
export function calificarTanDelta(pct) {
  if (esNulo(pct)) return ESTADOS.NEUTRAL;
  if (pct > UMBRALES.tand.limite) return ESTADOS.ROJO;
  return pct > UMBRALES.tand.guia ? ESTADOS.NARANJA : ESTADOS.VERDE;
}

/** Excitación: diferencia entre fases externas (%); >10 investigar. */
export function calificarExcitacion(deltaPct) {
  if (esNulo(deltaPct)) return ESTADOS.NEUTRAL;
  return deltaPct > UMBRALES.excitacion.limite ? ESTADOS.NARANJA : ESTADOS.VERDE;
}

/** Relación de transformación: |Δ%| ≤ 0.5 dentro de norma; más, fuera. */
export function calificarRelacion(desviacionPct) {
  if (esNulo(desviacionPct)) return ESTADOS.NEUTRAL;
  return Math.abs(desviacionPct) > UMBRALES.relacion.limite ? ESTADOS.ROJO : ESTADOS.VERDE;
}

/**
 * Resistencia de devanados: desbalance entre fases (%). ≤2 verde · 2–5 investigar
 * (NETA) · >5 fuera (IEEE). Una lectura marcada como dudosa por el informe no puede
 * quedar en verde (posible error de digitación), pero la duda tampoco tapa un
 * desbalance que ya está para investigar o fuera.
 * @param {number} desbalancePct
 * @param {boolean} [flagVerificar=false]
 */
export function calificarResistencia(desbalancePct, flagVerificar = false) {
  if (desbalancePct > UMBRALES.resistencia.satisfactorio) return ESTADOS.ROJO;
  if (desbalancePct > UMBRALES.resistencia.limite) return ESTADOS.NARANJA;
  if (flagVerificar) return ESTADOS.AMBAR;
  return esNulo(desbalancePct) ? ESTADOS.NEUTRAL : ESTADOS.VERDE;
}

/** Resistencia de aislamiento (GΩ): bajo el mínimo de NETA → investigar. */
export function calificarAislamiento(gohm, minimo = UMBRALES.aislamiento.minGohm) {
  if (esNulo(gohm)) return ESTADOS.NEUTRAL;
  return gohm < minimo ? ESTADOS.NARANJA : ESTADOS.VERDE;
}

/** Collar caliente (mW): más de 100 → investigar. */
export function calificarCollar(mW) {
  if (esNulo(mW)) return ESTADOS.NEUTRAL;
  return mW > UMBRALES.collar.limite ? ESTADOS.NARANJA : ESTADOS.VERDE;
}

/**
 * DRM · tiempos de transición del conmutador (ms). Ninguna de las dos normas fija una
 * ventana, así que el número no da veredicto: siempre COMPARATIVO (NETA D.9 pide
 * comparar con el ensayo anterior y §7.12.3 con el de fábrica).
 * @param {number} tiempoMinMs extremo inferior de la ventana medida
 * @param {number} tiempoMaxMs extremo superior de la ventana medida
 */
export function calificarDrm(tiempoMinMs, tiempoMaxMs) {
  return (esNulo(tiempoMinMs) && esNulo(tiempoMaxMs)) ? ESTADOS.NEUTRAL : ESTADOS.COMPARATIVO;
}

/** ¿La ventana medida se sale de la referencia de fabricante (40–70 ms, por confirmar)? */
export function drmFueraDeReferencia(tiempoMinMs, tiempoMaxMs) {
  return [tiempoMinMs, tiempoMaxMs].filter((t) => !esNulo(t)).some((t) => t < UMBRALES.drm.min || t > UMBRALES.drm.max);
}

/* ─── Mapa de calificadores por clave de prueba ───────────────── */
export const CALIFICADORES = Object.freeze({
  tand: calificarTanDelta,
  excitacion: calificarExcitacion,
  relacion: calificarRelacion,
  resistencia: calificarResistencia,
  aislamiento: calificarAislamiento,
  collar: calificarCollar,
  drm: calificarDrm
});

/**
 * Estado global de un informe: el peor estado entre todas sus pruebas
 * (excluyendo las que no tienen veredicto: sin dato o comparativas).
 * @param {object} estados mapa { claveprueba: estado }
 * @returns {object} el estado de mayor nivel (peor) o NEUTRAL si vacío
 */
export function estadoGlobal(estados) {
  const todos = Object.values(estados || {});
  const vals = todos.filter((e) => e && e.nivel >= 0);
  if (!vals.length) return todos.includes(ESTADOS.COMPARATIVO) ? ESTADOS.COMPARATIVO : ESTADOS.NEUTRAL;
  return vals.reduce((peor, e) => (e.nivel > peor.nivel ? e : peor), vals[0]);
}
