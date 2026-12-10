// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Cargabilidad SCADA · horas que el PARQUE aún no cargó (dominio puro) · `99 §254` (corrige `§251`)
// ──────────────────────────────────────────────────────────────────────────────
// Pedido del Ingeniero (2026-12-09): «cada vez que hay un nuevo mes los datos que se corroboran pasan a ser provisionales».
// La cobertura de un mes a medias (diciembre con 8 de 31 días) se hundía porque contaba como «en servicio» los días que el
// SCADA aún no exporta. El periodo y el rango ya los descontaban (`horasNoCargadas`, `fuera`); la vista de UN mes, no.
// `§251` lo había arreglado en el resumen guardado, punto por punto (las horas finales sin archivo de CADA punto): eso
// también descontaba el hueco de un punto que DEJÓ de exportarse en un mes completo (Oriente → ENERGUA, sep-2026) y
// cambiaba su cifra. Aquí la regla vuelve a ser la del PARQUE: solo cuentan como no cargadas las horas de los días que el
// catálogo marca sin cargar (máscara `dias`), y solo en un mes que el catálogo da por incompleto.
// Funciones PURAS. Archivo NUEVO (L-102): solo importa exportaciones ya publicadas.
// ══════════════════════════════════════════════════════════════════════════════

import { horasMes, ventanaDeMes, mesesDelRango } from './scada_carga_series.js';

const H_MS = 3600 * 1000;

/**
 * Cobertura de un nivel en UN mes descontando las horas que el parque no cargó: n ÷ (horas en servicio − no cargadas).
 * Sin horas no cargadas, la cobertura guardada tal cual (un mes completo no cambia).
 * @param {{cob?: number|null, servicio?: number|null, i?: {n?: number}}|null} r  resumen del nivel (como lo guarda el importador)
 * @param {number} fuera  horas del mes que el parque aún no cargó
 * @returns {number|null}
 */
export function coberturaSinNoCargadas(r, fuera) {
  if (!r) return null;
  if (!(fuera > 0) || r.servicio == null || !r.i || !(r.i.n >= 0)) return r.cob != null ? r.cob : null;
  const n = r.i.n;
  const den = Math.max(n, r.servicio - fuera);
  return den > 0 ? n / den : null;
}

/**
 * Horas de la ventana [desdeMs, hastaMs) que caen en días que el parque aún no cargó (catálogo: máscara `dias` de un mes
 * incompleto). Es lo que el detalle de un equipo descuenta de su cobertura, como el periodo.
 * @param {{meses?: Object<string, {dias?: string, completo?: boolean}>}|null} catalogo
 * @param {number} desdeMs
 * @param {number} hastaMs
 * @returns {number}
 */
export function horasNoCargadasEnVentana(catalogo, desdeMs, hastaMs) {
  const meses = (catalogo && catalogo.meses) || {};
  let k = 0;
  for (const mes of mesesDelRango(desdeMs, hastaMs)) {
    const c = meses[mes];
    if (!c || c.completo || typeof c.dias !== 'string') continue;
    const w = ventanaDeMes(mes);
    const n = horasMes(mes);
    const a = Math.max(0, Math.round((desdeMs - w.desde) / H_MS));
    const b = Math.min(n, Math.round((hastaMs - w.desde) / H_MS));
    for (let h = a; h < b; h++) if (c.dias[Math.floor(h / 24)] !== '1') k++;
  }
  return k;
}
