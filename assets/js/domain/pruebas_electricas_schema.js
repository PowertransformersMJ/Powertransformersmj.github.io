// ══════════════════════════════════════════════════════════════
// PRUEBAS ELÉCTRICAS — schema de dominio (sanitizar / validar)
// ──────────────────────────────────────────────────────────────
// Modelo de datos del módulo "Mantenimiento Predictivo · Pruebas
// Eléctricas". El detalle de cada informe es EXHAUSTIVO y replica
// "tal cual" la estructura del tablero de referencia
// (Tablero Dinamico de Pruebas Electricas.html): cada prueba guarda
// sus mediciones por fase / sección / buje, con etiquetas de
// terminal reales, TAP y la calificación según los criterios
// normativos. NO se inventan datos: la captura es informe a informe.
//
// Estructura:
//   /pruebas_electricas/{unidadId}            → identidad de la unidad
//     · subcol /informes/{informeId}          → un informe por año/visita
//
// Cada informe contiene las mediciones crudas de las 6 pruebas:
//   1. Tangente δ        → por sección de aislamiento (CH/CHL/CL/…)
//   2. Corriente excit.  → por fase A/B/C del devanado AT (+ TAP)
//   3. Relación transf.  → filas por par de devanados (fases o global)
//   4. Resistencia dev.  → filas AT/MT/BT con fases en mΩ
//   5. Aislamiento (CC)  → por par de devanados / a tierra en GΩ
//   6. Collar / bujes    → pérdida máx + detalle por buje
//
// El semáforo y las gráficas de tendencia consumen estas estructuras.
// El PDF original vive en Firebase Storage; aquí se guarda solo la ref.
//
// Funciones puras, sin DOM ni Firestore. Testeable con node --test.
// ══════════════════════════════════════════════════════════════

import { UMBRALES, NETA_IR_MIN_GOHM, minNetaGohm } from './pruebas_electricas_semaforo.js';
import { esNucleo, tensionesKv, kvDevanado, devanadoDe } from './pruebas_electricas_rotulos.js';
import { evaluarMultiNorma, segmentarPorCuerpo } from './pruebas_electricas_multinorma.js';

const str = (v) => (v == null) ? '' : String(v).trim();
const num = (v) => {
  if (v === '' || v == null) return null;
  if (typeof v === 'string') v = v.replace(/,/g, '.');
  const n = +v;
  return Number.isFinite(n) ? n : null;
};
const bool = (v) => (v === true || v === 'true' || v === 1 || v === '1');
const int = (v) => {
  const n = num(v);
  return n == null ? null : Math.trunc(n);
};

/**
 * Familias de prueba que puede contener un informe. No todos los
 * números de serie reciben la misma batería: unos llevan el predictivo
 * completo (las 6 pruebas centradas en tan δ), otros solo DRM del
 * conmutador, otros relación (TTR) o resistencia óhmica de devanados.
 * El discriminador `tipo_prueba` del informe describe QUÉ se midió.
 */
export const TIPOS_PRUEBA = Object.freeze({
  PREDICTIVO_COMPLETO:   'predictivo_completo', // tan δ + excit + rel + res + aisl + collar
  TAN_DELTA:             'tan_delta',
  DRM_OLTC:              'drm_oltc',             // resistencia dinámica del conmutador
  RESISTENCIA_DEVANADOS: 'resistencia_devanados',
  TTR:                   'ttr',                  // relación de transformación
  MIXTO:                 'mixto'                 // combinación (p. ej. DRM + TTR + R)
});

const TIPOS_PRUEBA_SET = new Set(Object.values(TIPOS_PRUEBA));

/** Configuraciones de aislamiento para tan δ (códigos del tablero). */
export const CONFIGS_TAND = Object.freeze([
  { code: 'CH',  entre: 'AT ↔ tierra' },
  { code: 'CHL', entre: 'AT ↔ MT'     },
  { code: 'CL',  entre: 'MT ↔ tierra' },
  { code: 'CLT', entre: 'MT ↔ BT'     },
  { code: 'CT',  entre: 'BT ↔ tierra' },
  { code: 'CHT', entre: 'AT ↔ BT'     }
]);

/* ─── Criterio VERIFICABLE por prueba (fórmula + umbral + norma) ───
 * Lo muestra la tabla «Criterios de calificación» y cada bloque, para que se pueda
 * CONFIRMAR por qué una prueba recibe su veredicto. Aquí solo se escribe la fórmula:
 * los umbrales y las citas salen del catálogo multi-norma, separados por cuerpo
 * (`normas`), y así no puede haber dos versiones del mismo criterio (99 §285). */
const FORMULAS = Object.freeze({
  tand:        'FP % = pérdidas / (V·I) × 100, por sección de aislamiento, referido a 20 °C',
  bushing:     'FP del buje ÷ FP de placa · Δ% de capacitancia C1 = (medida − placa) / placa × 100',
  excitacion:  'Δ% = |I fase A − I fase C| / la mayor × 100 (fases externas)',
  relacion:    '%DIF = (relación medida − relación teórica) / relación teórica × 100',
  resistencia: 'Δ% entre fases = (R máx − R mín) / R promedio × 100, a la misma temperatura',
  aislamiento: 'R a 1 min, la menor de las conexiones · índice de polarización = R 10 min / R 1 min',
  nucleo:      'R núcleo–tierra a 500 V CC, en MΩ (con la puesta a tierra del núcleo desconectada)',
  reactancia:  'Δ% = |X medida − X de placa| / X de placa × 100 · por fase, contra el promedio de las tres',
  collar:      'Pérdida del collar caliente por buje (mW)',
  drm:         'Tiempo de transición del conmutador por paso (ms)'
});
/* El número que dibujan las curvas entre fases (`UMBRAL_DESBALANCE`) sale de estas cláusulas:
 * la línea cita solo su norma, no la de todos los criterios de la prueba. */
const CLAUSULAS_LIMITE = Object.freeze({
  excitacion: ['§7.2.11.1.1'], relacion: ['§7.2.2.D.3', '§7.2.10.4'], resistencia: ['§7.2.2.D.8', '§7.2.7']
});
const citaLimite = (cuerpos, key) => cuerpos.map((c) => [c, c.opticas.find((o) => (CLAUSULAS_LIMITE[key] || []).includes(o.clausula))])
  .filter(([, o]) => o).map(([c, o]) => `${c.nombre} ${o.clausula}, ${o.pagina}`).join(' · ');
const criterioNorma = (key) => {
  const cuerpos = segmentarPorCuerpo(evaluarMultiNorma(key, null));
  const cita = (o) => [o.clausula, o.pagina].filter(Boolean).join(', ');
  return Object.freeze({
    formula: FORMULAS[key],
    umbral: cuerpos.map((c) => `${c.id}: ${c.opticas.map((o) => o.umbral).join(' · ')}`).join(' — '),
    norma: cuerpos.filter((c) => c.opticas.some((o) => o.clausula))
      .map((c) => `${c.nombre} ${[...new Set(c.opticas.map(cita).filter(Boolean))].join('; ')}`).join(' · '),
    norma_limite: citaLimite(cuerpos, key),
    normas: cuerpos
  });
};
export const CRITERIOS_NORMA = Object.freeze(
  Object.fromEntries(Object.keys(FORMULAS).map((k) => [k, criterioNorma(k)]))
);

/* ─── Umbral de desbalance entre fases por familia (% MÁXIMO) ───────
 * Límite que dibujan las curvas por TAP. Es DOMINIO (no se delega a la IA): el
 * shell lo adjunta a cada bloque como `limite_desbalance`. */
export const UMBRAL_DESBALANCE = Object.freeze({
  excitacion: UMBRALES.excitacion.limite,
  relacion: UMBRALES.relacion.limite,
  resistencia: UMBRALES.resistencia.limite
});

/* ─── Mínimo de aislamiento y tensión de placa ───────────────────
 * Viven en el semáforo (números) y en los rótulos (lectura); se exportan también
 * desde aquí porque medio módulo los importa del esquema. */
export { NETA_IR_MIN_GOHM, minNetaGohm };

/** Tensión AT (kV, la mayor) de "110 / 34.5 / 13.8 kV" o "480 / 208 V". */
export const kvAT = (tensiones) => tensionesKv(tensiones)[0] ?? null;

/* ─── Etiqueta corta que se guarda con cada medición ─────────────
 * Es un rótulo del dato, NO el veredicto: el veredicto lo recalcula siempre el
 * motor multi-norma (L-36). Usa los mismos números para no contradecirlo. */

/** tan δ (%) → bueno | investigar | excesivo */
export function calificarTand(valor_pct) {
  const v = num(valor_pct);
  if (v == null) return 'n/d';
  if (v <= UMBRALES.tand.guia) return 'bueno';
  return v <= UMBRALES.tand.limite ? 'investigar' : 'excesivo';
}

/** diferencia entre fases externas (%) → normal | revisar */
export function calificarExcitacion(delta_pct) {
  const d = num(delta_pct);
  if (d == null) return 'n/d';
  return d <= UMBRALES.excitacion.limite ? 'normal' : 'revisar';
}

/** desviación de relación (%) → OK | fuera */
export function calificarRelacion(desviacion_pct) {
  const d = num(desviacion_pct);
  if (d == null) return 'n/d';
  return Math.abs(d) <= UMBRALES.relacion.limite ? 'OK' : 'fuera';
}

/** desbalance de resistencia (%) → OK | verificar */
export function calificarResistencia(delta_max_pct) {
  const d = num(delta_max_pct);
  if (d == null) return 'n/d';
  return d <= UMBRALES.resistencia.limite ? 'OK' : 'verificar';
}

/** aislamiento (GΩ) → OK | bajo, contra el mínimo de NETA de la unidad */
export function calificarAislamiento(gohm, minimo = UMBRALES.aislamiento.minGohm) {
  const v = num(gohm);
  if (v == null) return 'n/d';
  return v >= minimo ? 'OK' : 'bajo';
}

/** pérdida collar (mW) → OK | alto */
export function calificarCollar(mw) {
  const v = num(mw);
  if (v == null) return 'n/d';
  return v <= UMBRALES.collar.limite ? 'OK' : 'alto';
}

/* Referencia de fabricante POR CONFIRMAR para el tiempo de transición (ms): ni
 * NETA ni IEEE fijan una ventana. Fuera de ella se verifica, no se condena. */
export const DRM_TIEMPO_MS = Object.freeze({ min: UMBRALES.drm.min, max: UMBRALES.drm.max });

/** tiempo de transición DRM (ms) → OK | fuera */
export function calificarDrmTiempo(ms) {
  const v = num(ms);
  if (v == null) return 'n/d';
  return (v >= DRM_TIEMPO_MS.min && v <= DRM_TIEMPO_MS.max) ? 'OK' : 'fuera';
}

/**
 * Calificación global del DRM a partir de la ventana de tiempos de
 * transición medida (min/max). Si cualquier extremo cae fuera de
 * [40,70] ms (referencia de fabricante, no de norma) → 'fuera'; sin datos → 'n/d'.
 */
export function calificarDrm(tiempo_min_ms, tiempo_max_ms) {
  const lo = num(tiempo_min_ms);
  const hi = num(tiempo_max_ms);
  if (lo == null && hi == null) return 'n/d';
  const cLo = lo == null ? 'OK' : calificarDrmTiempo(lo);
  const cHi = hi == null ? 'OK' : calificarDrmTiempo(hi);
  return (cLo === 'OK' && cHi === 'OK') ? 'OK' : 'fuera';
}

/* ─── Identidad de la unidad ──────────────────────────────────── */

export function sanitizarUnidad(input) {
  const src = input || {};
  return {
    schema_version: 2,
    serie:        str(src.serie),
    fabricante:   str(src.fabricante),
    ano_fabricacion: int(src.ano_fabricacion),
    potencia:     str(src.potencia),       // ej. "22.5 / 30 MVA"
    tensiones:    str(src.tensiones),      // ej. "110/34.5/13.8 kV"
    grupo_conexion: str(src.grupo_conexion),
    refrigeracion: str(src.refrigeracion),
    frecuencia:   str(src.frecuencia),
    fases:        str(src.fases),          // ej. "3φ"
    cliente:      str(src.cliente),
    ubicacion:    str(src.ubicacion),
    subestacion:  str(src.subestacion),
    nomenclatura: sanitizarNomenclatura(src.nomenclatura),
    transformadorId: str(src.transformadorId) // FK opcional al inventario
  };
}

/**
 * Convención de devanados/fases/terminales (sección "Nomenclatura"
 * del tablero). Arreglo de filas por devanado.
 */
function sanitizarNomenclatura(input) {
  if (!Array.isArray(input)) return [];
  return input.map((r) => ({
    devanado:  str(r.devanado),    // AT / MT / BT
    rol:       str(r.rol),         // Primario / Secundario / Terciario
    tension:   str(r.tension),     // "110 kV"
    conexion:  str(r.conexion),    // "YN (estrella)"
    fase_a:    str(r.fase_a),
    fase_b:    str(r.fase_b),
    fase_c:    str(r.fase_c),
    neutro:    str(r.neutro)
  })).filter((r) => r.devanado);
}

export function validarUnidad(u) {
  const errs = [];
  const s = sanitizarUnidad(u);
  if (!s.serie) errs.push('La serie es obligatoria.');
  if (s.ano_fabricacion != null &&
      (s.ano_fabricacion < 1900 || s.ano_fabricacion > 2100)) {
    errs.push('Año de fabricación fuera de rango (1900–2100).');
  }
  return errs;
}

/* ─── Sanitizadores por prueba (detalle exhaustivo) ───────────── */

/** Fase individual con etiqueta de terminal real (ej. "H1–PN"). */
function sanitizarFase(f) {
  return {
    fase:      str(f.fase),       // A / B / C
    valor:     num(f.valor),
    term:      str(f.term),       // terminal(es) ej. "H1–PN", "r–s"
    verificar: bool(f.verificar)  // marca de dato a confirmar (§dato a verificar)
  };
}

/**
 * 1) Tangente δ — por sección de aislamiento. Cada entrada lleva su
 * código (CH/CHL/CL/CLT/CT/CHT), el aislamiento entre, el valor en %
 * y la calificación. NO es por fase: se mide por sección completa.
 */
function sanitizarTand(input) {
  if (!Array.isArray(input)) return [];
  return input.map((t) => {
    const code = str(t.code).toUpperCase();
    const cfg = CONFIGS_TAND.find((c) => c.code === code);
    const valor_pct = num(t.valor_pct);
    return {
      code,
      entre:     str(t.entre) || (cfg ? cfg.entre : ''),
      valor_pct,
      calif:     str(t.calif) || calificarTand(valor_pct)
    };
  }).filter((t) => t.code);
}

/**
 * 2) Corriente de excitación — por fase A/B/C del devanado AT,
 * referida al neutro, con TAP. El criterio es el desbalance entre
 * las dos fases externas (Δ ext.).
 */
function sanitizarExcitacion(input) {
  const src = input || {};
  const fases = Array.isArray(src.fases) ? src.fases.map(sanitizarFase) : [];
  const delta_ext_pct = num(src.delta_ext_pct ?? src.delta_pct);
  return {
    devanado:      str(src.devanado) || 'AT',
    ref:           str(src.ref),       // "N (H0)"
    tap:           str(src.tap),
    fases,
    delta_ext_pct,
    calif:         str(src.calif) || calificarExcitacion(delta_ext_pct)
  };
}

/**
 * 3) Relación de transformación — filas por par de devanados. Cada
 * fila reporta 3 fases o un valor global (ej. 2020 reporta global por
 * par). Calificada contra ±0.5%.
 */
function sanitizarRelacion(input) {
  if (!Array.isArray(input)) return [];
  return input.map((r) => {
    const fases = Array.isArray(r.fases) ? r.fases.map(sanitizarFase) : [];
    const desviacion_pct = num(r.desviacion_pct);
    return {
      devanado:       str(r.devanado) || 'AT',
      asociado:       str(r.asociado),      // "MT", "BT (Terc.)", "MT (YNyn0)"
      tap:            str(r.tap),
      fases,
      global:         num(r.global),        // valor global cuando no hay 3 fases
      global_term:    str(r.global_term),   // "H–X (global)"
      desviacion_pct,
      calif:          str(r.calif) || calificarRelacion(desviacion_pct)
    };
  }).filter((r) => r.devanado || r.asociado);
}

/**
 * 4) Resistencia de devanados — filas AT/MT/BT con fases en mΩ. El
 * criterio es el desbalance entre fases (NETA ≤ 2% · IEEE hasta 5%). Conserva la marca
 * `verificar` (§dato a verificar) y `no_medido`.
 */
function sanitizarResistencia(input) {
  if (!Array.isArray(input)) return [];
  return input.map((r) => {
    const fases = Array.isArray(r.fases) ? r.fases.map(sanitizarFase) : [];
    const delta_max_pct = num(r.delta_max_pct);
    const verificar = bool(r.verificar) || fases.some((f) => f.verificar);
    const no_medido = bool(r.no_medido);
    let calif = str(r.calif);
    if (!calif) {
      if (no_medido) calif = 'no medido';
      else if (verificar) calif = 'verificar';
      else calif = calificarResistencia(delta_max_pct);
    }
    return {
      ano_tap:       str(r.ano_tap),        // "2012 (7) mΩ", "2014 (8) corr."
      devanado:      str(r.devanado),
      conexion:      str(r.conexion),       // "fase–N", "fase–fase (Δ)"
      unidad:        str(r.unidad) || 'mΩ',
      fases,
      delta_max_pct,
      verificar,
      no_medido,
      calif
    };
  }).filter((r) => r.devanado);
}

/**
 * 5) Resistencia de aislamiento (CC) — por par de devanados / a
 * tierra en GΩ. El mínimo sale de la placa del informe (NETA Tabla 100.5); la fila del
 * núcleo se compara con el suyo (NETA D.11).
 */
function sanitizarAislamiento(input, tensiones) {
  if (!Array.isArray(input)) return [];
  const kvs = tensionesKv(tensiones);
  const rotulos = input.map((a) => [str(a.devanado), str(a.asociado)].join('-'));
  return input.map((a) => {
    const gohm = num(a.gohm);
    const rotulo = [str(a.devanado), str(a.asociado)].join('-');
    // Cada devanado, contra el mínimo de SU tensión; el núcleo tiene el suyo.
    const minimo = esNucleo(rotulo) ? UMBRALES.nucleo.minMohm / 1000
      : minNetaGohm(kvDevanado(devanadoDe(rotulo), kvs, rotulos)) ?? minNetaGohm(kvs[0]);
    return {
      devanado:  str(a.devanado),
      asociado:  str(a.asociado),     // "Tierra", "MT", "BT"
      gohm,
      calif:     str(a.calif) || calificarAislamiento(gohm, minimo ?? undefined)
    };
  }).filter((a) => a.devanado);
}

/**
 * 6) Collar caliente / bujes — pérdida máxima del año + detalle por
 * buje (I de salida µA + pérdida mW + fase + devanado). Límite 100 mW (NETA e IEEE).
 */
function sanitizarCollar(input) {
  const src = input || {};
  const bujes = Array.isArray(src.bujes) ? src.bujes.map((b) => {
    const mw = num(b.mw);
    return {
      buje:        str(b.buje),       // "H0", "X1", "Y3"
      fase:        str(b.fase),       // A / B / C / N
      fase_label:  str(b.fase_label), // "Fase A", "Neutro"
      devanado:    str(b.devanado),   // AT / MT / BT
      i_ua:        num(b.i_ua),
      mw,
      calif:       str(b.calif) || calificarCollar(mw)
    };
  }).filter((b) => b.buje) : [];
  let max_mw = num(src.max_mw);
  if (max_mw == null && bujes.length) {
    // Solo derivar max_mw si AL MENOS un buje trae mw real. Antes el reduce
    // arrancaba en 0 → con bujes sin mw (informe sin hot-collar, p.ej. PF C1)
    // devolvía 0 → "OK" falso. Sin mw real, max_mw queda null → n/d.
    const conMw = bujes.filter((b) => b.mw != null);
    max_mw = conMw.length ? conMw.reduce((mx, b) => (b.mw > mx ? b.mw : mx), 0) : null;
  }
  return {
    max_mw,
    calif: str(src.calif) || (max_mw != null ? calificarCollar(max_mw) : ''),
    bujes
  };
}

/**
 * 6b) Factor de potencia de BUJES (C1) — métrica canónica para que el FP de los
 * bujes aparezca DISCRIMINADO del FP del transformador en matriz/scorecard/
 * tendencia. Lo arma `derivarBushing` (medicion.js) desde el bloque "bushing": el peor
 * FP medido y, contra la PLACA, la peor variación de FP y de capacitancia. Los
 * campos contra placa son opcionales (99 §285): faltan si el informe no la trae.
 */
/**
 * Identidad/placa CONGELADA en el informe (no solo en la unidad): un transformador
 * MÓVIL de doble configuración (p.ej. serie 450108: AT en triángulo 63.5 kV Dyn1
 * vs AT en estrella 110 kV YNyn0) tiene PLACA distinta por despliegue. Guardar la
 * placa en cada informe permite evaluar cada ensayo contra SU clase de tensión
 * (aislamiento NETA por clase) sin que la última carga sobrescriba a las demás.
 * Subconjunto PLANO (sin arrays) → seguro para Firestore. Null si no hay datos.
 */
function sanitizarIdentidad(input) {
  const s = input || {};
  const out = {
    tensiones:       str(s.tensiones),
    grupo_conexion:  str(s.grupo_conexion),
    potencia:        str(s.potencia),
    fabricante:      str(s.fabricante),
    ano_fabricacion: int(s.ano_fabricacion),
    subestacion:     str(s.subestacion),
    ubicacion:       str(s.ubicacion),
    refrigeracion:   str(s.refrigeracion),
    frecuencia:      str(s.frecuencia),
    fases:           str(s.fases)
  };
  const algo = Object.values(out).some((v) => v != null && v !== '');
  return algo ? out : null;
}

function sanitizarBushing(input) {
  const src = input || {};
  const fp_max_pct = num(src.fp_max_pct);
  const dc1_max_pct = num(src.dc1_max_pct); // peor variación ABSOLUTA de capacitancia vs placa
  if (fp_max_pct == null && dc1_max_pct == null) return null;
  const out = { fp_max_pct, dc1_max_pct };
  for (const k of ['dc1_aumento_max_pct', 'dfp_placa_max_pct', 'fp_ratio_placa_max', 'bujes_sin_fp_placa', 'bujes_sin_c1_placa']) {
    const v = num(src[k]);
    if (v != null) out[k] = v;
  }
  return out;
}

/**
 * 7) DRM — Resistencia Dinámica del conmutador (OLTC). Guarda la
 * identidad del conmutador (fabricante, tipo, serial, posiciones,
 * operaciones, posición nominal, datos eléctricos), la ventana de
 * tiempos de transición (min/max en ms) y un detalle opcional por
 * fase/posición. NO se inventan números: cuando solo se conoce el
 * resumen (rango de tiempos), `transiciones[]` queda vacío.
 */
function sanitizarTransicionDrm(t) {
  const tiempo_ms = num(t.tiempo_ms);
  return {
    posicion:   str(t.posicion),     // "10→11", "11→12"
    fase:       str(t.fase),         // A / B / C
    tiempo_ms,
    sentido:    str(t.sentido),      // "subir" / "bajar"
    calif:      str(t.calif) || calificarDrmTiempo(tiempo_ms)
  };
}

function sanitizarDrm(input) {
  const src = input || {};
  const transiciones = Array.isArray(src.transiciones)
    ? src.transiciones.map(sanitizarTransicionDrm).filter((t) => t.tiempo_ms != null || t.posicion)
    : [];
  let tiempo_min_ms = num(src.tiempo_min_ms);
  let tiempo_max_ms = num(src.tiempo_max_ms);
  // Si hay detalle por transición pero no se dieron los extremos, derivarlos.
  const medidos = transiciones.map((t) => t.tiempo_ms).filter((v) => v != null);
  if (tiempo_min_ms == null && medidos.length) tiempo_min_ms = Math.min(...medidos);
  if (tiempo_max_ms == null && medidos.length) tiempo_max_ms = Math.max(...medidos);
  return {
    conmutador: {
      fabricante:   str(src.conmutador && src.conmutador.fabricante),   // "MR"
      tipo:         str(src.conmutador && src.conmutador.tipo),         // "V III 200 Y-76"
      serial:       str(src.conmutador && src.conmutador.serial),       // "145981"
      posiciones:   int(src.conmutador && src.conmutador.posiciones),   // 21
      operaciones:  int(src.conmutador && src.conmutador.operaciones),  // 383208
      pos_nominal:  int(src.conmutador && src.conmutador.pos_nominal),  // 11
      tension_ui_v: num(src.conmutador && src.conmutador.tension_ui_v), // 220
      corriente_iu_a: num(src.conmutador && src.conmutador.corriente_iu_a), // 322
      r_conmutacion_ohm: num(src.conmutador && src.conmutador.r_conmutacion_ohm) // 1.1
    },
    tiempo_min_ms,
    tiempo_max_ms,
    transiciones,
    calif: str(src.calif) || calificarDrm(tiempo_min_ms, tiempo_max_ms)
  };
}

// Relación (%), resistencia (%), aislamiento (GΩ) y collar (mW) leídos sin IA.
const sanitizarSinConfirmar = (s) => Object.fromEntries(['relacion', 'resistencia', 'aislamiento', 'collar']
  .map((k) => [k, num(s[k])]).filter(([, v]) => v != null));

/* ─── Informe individual (un año / una visita) ────────────────── */

/**
 * Deriva el tipo_prueba a partir de qué mediciones trae el informe,
 * cuando el origen no lo declara explícitamente. Un informe con las
 * 6 pruebas centradas en tan δ es 'predictivo_completo'; uno que solo
 * trae DRM es 'drm_oltc'; varias familias sin tan δ → 'mixto'.
 */
function inferirTipoPrueba(s) {
  const fams = [];
  if (s.tand.length) fams.push('tand');
  if (s.excitacion.fases.length || s.excitacion.delta_ext_pct != null) fams.push('exc');
  if (s.relacion.length) fams.push('rel');
  if (s.resistencia.length) fams.push('res');
  if (s.aislamiento.length) fams.push('aisl');
  if (s.collar.bujes.length || s.collar.max_mw != null) fams.push('collar');
  const tieneDrm = (s.drm.tiempo_min_ms != null || s.drm.tiempo_max_ms != null ||
                    s.drm.transiciones.length || s.drm.conmutador.serial);
  if (tieneDrm) fams.push('drm');
  if (!fams.length) return TIPOS_PRUEBA.PREDICTIVO_COMPLETO;
  if (fams.includes('tand')) return TIPOS_PRUEBA.PREDICTIVO_COMPLETO;
  if (fams.length === 1) {
    if (fams[0] === 'drm') return TIPOS_PRUEBA.DRM_OLTC;
    if (fams[0] === 'rel') return TIPOS_PRUEBA.TTR;
    if (fams[0] === 'res') return TIPOS_PRUEBA.RESISTENCIA_DEVANADOS;
  }
  return TIPOS_PRUEBA.MIXTO;
}

export function sanitizarInforme(input) {
  const src = input || {};
  const tand        = sanitizarTand(src.tand);
  const excitacion  = sanitizarExcitacion(src.excitacion);
  const relacion    = sanitizarRelacion(src.relacion);
  const resistencia = sanitizarResistencia(src.resistencia);
  const aislamiento = sanitizarAislamiento(src.aislamiento, src.identidad && src.identidad.tensiones);
  const collar      = sanitizarCollar(src.collar);
  const bushing     = sanitizarBushing(src.bushing);
  const identidad   = sanitizarIdentidad(src.identidad);
  const drm         = sanitizarDrm(src.drm);
  const tipoDecl = str(src.tipo_prueba).toLowerCase();
  const tipo_prueba = TIPOS_PRUEBA_SET.has(tipoDecl)
    ? tipoDecl
    : inferirTipoPrueba({ tand, excitacion, relacion, resistencia, aislamiento, collar, drm });
  return {
    schema_version: 2,
    unidadId:   str(src.unidadId),
    serie:      str(src.serie),
    ano:        int(src.ano),
    fecha:      str(src.fecha),          // dateLabel "23/08/2012"
    ejecutante: str(src.ejecutante),     // executor "Applus"
    equipo:     str(src.equipo ?? src.equipment), // "DOBLE M4100 · …"
    serie_en_pdf: str(src.serie_en_pdf), // serie detectada en el PDF (o '')
    tipo:       str(src.tipo) || 'informe', // base | informe
    tipo_prueba,                            // qué familia(s) de prueba contiene
    // ── mediciones por prueba (detalle exhaustivo) ──
    tand,
    excitacion,
    relacion,
    resistencia,
    aislamiento,
    collar,
    // Lo que una persona corrigió en «Editar datos» («collar», «resistencia:AT»…): su valor
    // manda sobre el de la IA.
    ...(Array.isArray(src.editados) ? { editados: [...new Set(src.editados.map(str).filter(Boolean))] } : {}),
    // Lo que leyó el lector local sin saber de qué devanado es: se muestra, no se califica.
    ...(src.sin_confirmar ? { sin_confirmar: sanitizarSinConfirmar(src.sin_confirmar) } : {}),
    ...(bushing ? { bushing } : {}),
    ...(identidad ? { identidad } : {}), // placa CONGELADA del informe (config móvil)
    drm,
    // ── PDF original (Firebase Storage o ruta del repo) ──
    pdf: {
      storagePath: str(src.pdf && src.pdf.storagePath),
      downloadURL: str(src.pdf && src.pdf.downloadURL),
      filename:    str(src.pdf && src.pdf.filename),
      size:        int(src.pdf && src.pdf.size),
      estado:      str(src.pdf && src.pdf.estado) || 'cargado'
    }
  };
}

export function validarInforme(inf) {
  const errs = [];
  const s = sanitizarInforme(inf);
  if (!s.serie) errs.push('La serie del informe es obligatoria.');
  if (s.ano == null) errs.push('El año del informe es obligatorio.');
  else if (s.ano < 1950 || s.ano > 2100) {
    errs.push('Año del informe fuera de rango (1950–2100).');
  }
  for (const t of s.tand) {
    if (t.valor_pct != null && t.valor_pct < 0) {
      errs.push(`tan δ ${t.code} no puede ser negativa.`);
    }
  }
  for (const a of s.aislamiento) {
    if (a.gohm != null && a.gohm < 0) {
      errs.push(`Aislamiento ${a.devanado}↔${a.asociado} no puede ser negativo.`);
    }
  }
  if (s.drm.tiempo_min_ms != null && s.drm.tiempo_min_ms < 0) {
    errs.push('El tiempo de transición DRM no puede ser negativo.');
  }
  if (s.drm.tiempo_min_ms != null && s.drm.tiempo_max_ms != null &&
      s.drm.tiempo_max_ms < s.drm.tiempo_min_ms) {
    errs.push('El tiempo máximo DRM no puede ser menor que el mínimo.');
  }
  return errs;
}

/**
 * Clave canónica de un número de serie: sin espacios ni guiones (incluye los
 * guiones Unicode \u2010-\u2015) y en mayúsculas. Dos formatos del MISMO serie
 * (`173523-15510` vs `17352315510`) colapsan a la misma clave → permite agrupar
 * informes del mismo transformador aunque se teclee con distinto formato.
 * NO se usa como docId (no rompe datos existentes): solo para COMPARAR.
 * @param {string} serie
 * @returns {string}
 */
export function normalizarSerie(serie) {
  return str(serie).replace(/[\s\u2010-\u2015-]/g, '').toUpperCase();
}

/**
 * Verifica que la serie detectada en el PDF coincide con la ingresada
 * por el usuario (paso 3 del flujo de carga del tablero original).
 * @param {string} serieIngresada serie tecleada antes de cargar
 * @param {string} textoPdf texto extraído del PDF
 * @returns {{coincide:boolean, serieIngresada:string, encontrada:boolean}}
 */
export function confirmarSerie(serieIngresada, textoPdf) {
  const serie = str(serieIngresada);
  const texto = str(textoPdf);
  if (!serie) return { coincide: false, serieIngresada: serie, encontrada: false };
  const encontrada = normalizarSerie(texto).includes(normalizarSerie(serie));
  return { coincide: encontrada, serieIngresada: serie, encontrada };
}

const ANO_MIN = 1950;
const ANO_MAX = 2100;

/** ¿es un año plausible para un informe? */
function anoValido(y) {
  return Number.isInteger(y) && y >= ANO_MIN && y <= ANO_MAX;
}

/** Convierte una fecha compacta (YYYYMMDD o YYMMDD) en {ano, fecha: 'DD/MM/AAAA'}, o null. */
function deFechaCompacta(digits) {
  let y, m, d;
  if (digits.length === 8) {
    y = +digits.slice(0, 4); m = +digits.slice(4, 6); d = +digits.slice(6, 8);
  } else if (digits.length === 6) {
    y = 2000 + +digits.slice(0, 2); m = +digits.slice(2, 4); d = +digits.slice(4, 6);
  } else {
    return null;
  }
  if (!anoValido(y) || m < 1 || m > 12 || d < 1 || d > 31) return null;
  return { ano: y, fecha: `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}` };
}

/**
 * Detecta el año del informe SIN pedírselo al usuario. Prioriza la
 * fecha compacta con la que arrancan los nombres de archivo del
 * tablero (YYMMDD o YYYYMMDD, ej. "130823-…" → 2013, "20250510 …" →
 * 2025) por ser determinista, y cae al texto del PDF (fechas
 * dd/mm/aaaa o aaaa-mm-dd, y como último recurso el año de 4 cifras
 * más reciente dentro del rango).
 * @param {{texto?:string, filename?:string}} src
 * @returns {{ano:number|null, fecha?:string, fuente:'filename'|'texto-fecha'|'texto-ano'|null}}
 *   `fecha` (DD/MM/AAAA) solo cuando la dice el nombre del archivo.
 */
export function detectarAno(src) {
  const filename = str(src && src.filename);
  const texto = str(src && src.texto);

  // 1) Fecha compacta al inicio del nombre de archivo.
  const mPref = filename.match(/^\s*(\d{6,8})/);
  if (mPref) {
    const f = deFechaCompacta(mPref[1]);
    if (f) return { ...f, fuente: 'filename' };
  }

  // 2) Fecha completa en el texto (dd/mm/aaaa, dd-mm-aaaa o aaaa-mm-dd).
  let m;
  const dmy = /\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})\b/g;
  while ((m = dmy.exec(texto))) {
    const y = +m[3];
    if (anoValido(y)) return { ano: y, fuente: 'texto-fecha' };
  }
  const ymd = /\b(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})\b/g;
  while ((m = ymd.exec(texto))) {
    const y = +m[1];
    if (anoValido(y)) return { ano: y, fuente: 'texto-fecha' };
  }

  // 3) Cualquier año de 4 cifras en rango: el más reciente.
  const sueltos = [];
  const re = /\b(19[5-9]\d|20\d\d|2100)\b/g;
  while ((m = re.exec(texto))) sueltos.push(+m[1]);
  if (sueltos.length) {
    return { ano: Math.max(...sueltos), fuente: 'texto-ano' };
  }

  return { ano: null, fuente: null };
}
