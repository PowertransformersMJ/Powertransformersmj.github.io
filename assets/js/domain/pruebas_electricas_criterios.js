// ══════════════════════════════════════════════════════════════
// PRUEBAS ELÉCTRICAS — Adjunta a cada bloque su criterio normativo · dominio puro
// ──────────────────────────────────────────────────────────────
// La IA que lee el informe puede traer un `limite`, una `guia` o un
// `limite_desbalance`. Nada de eso manda: los límites que se dibujan y califican
// son los del catálogo multi-norma (NETA / IEEE). Aquí se sustituyen, y lo que las
// dos normas no fijan se queda SIN línea, o rotulado como «del informe» (99 §285).
//
// Funciones puras, sin DOM ni Firestore. node --test.
// ══════════════════════════════════════════════════════════════

import { UMBRALES } from './pruebas_electricas_semaforo.js';
import { CRITERIOS_NORMA, UMBRAL_DESBALANCE, minNetaGohm } from './pruebas_electricas_schema.js';
import { familiaPrueba, factorGohm, tensionesKv } from './pruebas_electricas_rotulos.js';
import { medirBloques, medirBloque, soloCollar } from './pruebas_electricas_medicion.js';

/** Familia del catálogo de un bloque (o de su clave), o null si no tiene criterio. */
export function familiaCriterio(prueba, titulo = '') {
  const f = familiaPrueba(prueba, titulo);
  return f && CRITERIOS_NORMA[f] ? f : null;
}

/** Criterio verificable (fórmula + umbral + norma) de un bloque, o null. */
export function criterioDe(prueba) {
  const f = familiaCriterio(prueba);
  return f ? CRITERIOS_NORMA[f] : null;
}

/** Mínimo de aislamiento (GΩ) de NETA; sin tensión de placa, el de más de 5 kV. */
export const minimoAislamiento = (kv) => minNetaGohm(kv) ?? UMBRALES.aislamiento.minGohm;

const aKvs = (kv) => (Array.isArray(kv) ? kv : typeof kv === 'number' ? [kv] : tensionesKv(kv));

/**
 * Copia de `data` con el criterio y los límites de norma en cada bloque (no muta).
 * @param {{bloques:Array}} data
 * @param {number|number[]|string|null} kv  tensiones nominales del informe: la de AT,
 *   todas (kV) o el texto de la placa
 * @param {{equipoNuevo?:boolean}} [opts]  recepción de un equipo nuevo (`esEquipoNuevo`)
 */
export function conCriterios(data, kv, { equipoNuevo = false, ano = null, cambios = null } = {}) {
  const conAno = (b) => (b && ano != null ? { ...b, informe: { ...b.informe, ano } } : b);
  const bloques = ((data && data.bloques) || []).map(conAno);
  const kvs = aKvs(kv);
  // Lo que otro bloque del MISMO informe aporta a este: el IP aparte, la placa del buje.
  const { bushing, ip_min, medido } = medirBloques(bloques);
  const a20 = (medido.tand && medido.tand.a20) || [];
  const informe = { kvs, ...(equipoNuevo ? { equipoNuevo: true } : {}), ...(bushing ? { bushing } : {}), ...(ip_min != null ? { ip_min } : {}), ...(a20.length ? { a20 } : {}), ...(ano != null ? { ano } : {}), ...(cambios ? { cambios } : {}) };
  return { ...data, bloques: bloques.map((b) => (b ? conCriterio({ ...b, informe }) : b)) };
}

function conCriterio(b) {
  const familia = familiaCriterio(b);
  // Prueba sin número en NETA ni en IEEE: la línea que traiga es del informe.
  if (!familia || familia === 'drm') {
    return {
      ...b,
      ...(familia ? { criterio: CRITERIOS_NORMA[familia] } : {}),
      ...(b.limite != null ? { limite_origen: 'informe' } : {})
    };
  }
  const out = { ...b, criterio: CRITERIOS_NORMA[familia], limite: null, guia: null };
  if (familia === 'tand') {
    out.limite = UMBRALES.tand.limite;
    // La tendencia de un solo trazo también lleva la guía (0.5 %; 0.4 desde 230 kV, IEEE).
    out.guia = b.informe.kvs[0] >= UMBRALES.tand.kvAlta ? UMBRALES.tand.guiaAlta : UMBRALES.tand.guia;
  } else if (familia === 'collar') {
    Object.assign(out, soloCollar(b), { limite: UMBRALES.collar.limite, guia: null });
  } else if (familia === 'aislamiento' || familia === 'nucleo') {
    const f = factorGohm(b.unidad);
    if (f != null) { // un bloque de índices (IP, DAR) no lleva el mínimo en GΩ
      const { valor, ctx } = medirBloque(b);
      const min = familia === 'nucleo' ? UMBRALES.nucleo.minMohm / 1000 : (ctx.minClase ?? UMBRALES.aislamiento.minGohm);
      const gohm = familia === 'nucleo' && valor != null ? valor / 1000 : valor;
      if (familia === 'aislamiento') out.min_neta = min;
      out.limite = +(min / f).toPrecision(12);
      out.invertir = true; // el límite es un MÍNIMO (mayor es mejor)
      if (gohm != null && gohm < min) out.calif = 'investigar';
    }
  } else if (UMBRAL_DESBALANCE[familia] != null) {
    // Excitación, relación y resistencia: se califica el desbalance, no el valor.
    if (b.evaluado) out.limite = b.limite ?? null;
    if ((b.series || []).length >= 2 || b.grafica === 'barra') out.limite_desbalance = UMBRAL_DESBALANCE[familia];
  }
  // Bujes y reactancia se juzgan contra SU placa: no hay una línea que dibujar.
  return out;
}
