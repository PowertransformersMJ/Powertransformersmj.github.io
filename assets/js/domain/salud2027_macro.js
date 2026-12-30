// Salud de Activos 2027 · macroactividades por equipo (`ADR-268`). Fuente: MO.00418.DE-GAC Anexo 01 Ed. 02, §4.3
// (págs. 17–18) y sus notas técnicas (§4). Criterio del Ingeniero «base + dirigidas»: cada equipo recibe el seguimiento de
// su condición y, además, SOLO las actividades del Anexo que dispara la variable que lo afecta. Cada actividad dice por qué.
// Tres criterios que el Anexo no dice explícitos los aprobó el Ingeniero en la vista previa del 2026-12-14:
// DGA 3 → muestreo trimestral; hallazgo en fotos con HER 1 → reparación de componentes; la EDAD actúa por la condición.
// Archivo nuevo (L-102): no toca el dominio de `salud2027.js`.

import { banda } from './salud2027.js';

export const SEGUIMIENTO = Object.freeze({
  1: Object.freeze({ por: 'Seguimiento PSM (condición 1)', que: 'Muestreo de aceite · Pruebas eléctricas · Inspección ocular detallada (1 vez al mes) · Inspección termográfica · Diagnóstico de sistema de puesta a tierra' }),
  2: Object.freeze({ por: 'Seguimiento trimestral (condición 2 a 5)', que: 'Inspección termográfica · Verificación de sistemas de enfriamiento · Verificación de indicadores de temperatura · Inspección ocular detallada (2 veces al mes) · Pruebas eléctricas · Evaluación de DPS' }),
});

const POR_CONDICION = Object.freeze({
  3: 'Mantenimiento preventivo OLTC-NLTC',
  4: 'Mantenimiento OLTC con despiece · Pintura parcial',
  5: 'Pintura total · Retrofit de protecciones mecánicas y tableros · Regeneración de aislamientos · Propuesta a Plan de inversión (PI) · Mantenimiento OLTC con despiece',
});

const pct = (v) => `${(Math.round(v * 10) / 10).toFixed(1).replace('.', ',')} %`;

/**
 * Macroactividades de un equipo.
 * @param {object} notas  {DGA, ADFQ, EDAD, FUR, CRG, PYT, HER} 1..5; con decimales disparan por su entero más cercano (ADR-301)
 * @param {object} o      {condicion (1..5, ya con reclasificación y corrección), c2h2 (sub-nota 1..5), crgPct, hallazgo}
 * @returns {Array<{por:string, que:string}>}  [] si no hay condición (faltan variables).
 */
export function macroactividades(notas, { condicion, c2h2, crgPct, hallazgo } = {}) {
  const c = Number(condicion);
  if (!(c >= 1 && c <= 5)) return [];
  const n = Object.fromEntries(Object.entries(notas || {}).map(([k, v]) => [k, banda(v)]));
  const a = [c === 1 ? SEGUIMIENTO[1] : SEGUIMIENTO[2]];
  if (Number(c2h2) === 5) a.push({ por: 'C2H2 en 5', que: 'Monitoreo intensivo: muestreo de aceite semanal las primeras cuatro semanas y luego quincenal; salud mínimo 4 desde la detección (Anexo §4.1)' });
  if (n.DGA >= 4) a.push({ por: `DGA ${n.DGA}`, que: 'Inspección de parte activa · Muestreo de aceite para seguir la tendencia de gases' });
  else if (n.DGA === 3) a.push({ por: 'DGA 3', que: 'Muestreo de aceite trimestral para evaluar la tendencia de gases' });
  if (n.ADFQ >= 4) a.push({ por: `ADFQ ${n.ADFQ}`, que: 'Regeneración de aceite · Secado de la parte activa' });
  else if (n.ADFQ >= 2) a.push({ por: `ADFQ ${n.ADFQ}`, que: 'Secado del aceite · Recuperación de aislamientos (regeneración de aceite en frío y/o en caliente)' });
  if (n.FUR >= 4) a.push({ por: `FUR ${n.FUR}`, que: 'Propuesta a Plan de inversión (PI): fin de vida del papel (Anexo §4)' });
  const p = crgPct == null || crgPct === '' ? null : Number(crgPct);
  const conPct = (k) => (p != null && !Number.isNaN(p) ? `CRG ${k} (${pct(p)})` : `CRG ${k}`);
  if (n.CRG === 5) {
    a.push({ por: conPct(5), que: 'Plan de mitigación por sobrecarga mayor al 100 % y hasta 110 % · Repotenciación de unidad de transformación · Movimiento estratégico de transformadores' +
      (p != null && p > 110 ? ' · Aumento de capacidad de transformación (supera el 110 %)' : '') });
  } else if (n.CRG === 4) {
    a.push({ por: conPct(4), que: 'Plan de mitigación por sobrecarga formulado y con fecha (refrigeración forzada, traslado de carga o de unidades, repotenciación) · Propuesta de aumento de capacidad al Plan de inversión (PI)' });
  }
  const h = String(hallazgo || '').trim();
  if (n.HER >= 2) a.push({ por: `HER ${n.HER}`, que: 'Corrección de fugas de aceite por accesorios y componentes' + (h ? ` — hallazgo: «${h}»` : '') });
  else if (h) a.push({ por: 'Hallazgo en fotos (HER 1)', que: `Reemplazo o reparación de componentes defectuosos — «${h}»` });
  if (n.PYT >= 4) a.push({ por: `PYT ${n.PYT}`, que: 'Retrofit de protecciones mecánicas y tableros' });
  else if (n.PYT >= 2) a.push({ por: `PYT ${n.PYT}`, que: 'Actualización de tablero' });
  if (POR_CONDICION[c]) a.push({ por: `Condición ${c}`, que: POR_CONDICION[c] });
  return a;
}
