// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Cargabilidad SCADA · SUMA DE CIRCUITOS DESDE UN MES (dominio puro) · 2026-12-26
// ──────────────────────────────────────────────────────────────────────────────
// La medida propia de un transformador deja de llegar a mitad de año y, desde ese mes, su nivel se mide con la suma de los
// circuitos de su barra. NO es un «cambio de medida» (`scada_carga_cambio_medida.js`): allí cambia la CONFIGURACIÓN de la
// estación y el periodo mira solo la vigente; aquí es la MISMA corriente, medida aguas abajo, y el año sigue siendo uno.
// Decisión del Ingeniero (2026-12-26): `decision.suma[nivel].desde = 'AAAA-MM'` = el PRIMER mes con la suma. Sin `desde`, la
// suma rige en todos los meses, como siempre. Para un mes anterior, la fila «del mes» es la misma sin esa suma: así todo lo
// que recibe una fila (componerResumen, calcularEquipo, derivadosDelMes…) sirve igual. Sin `desde`, la MISMA fila (`===`).
// Funciones PURAS. Archivo NUEVO a propósito (L-102): sin importaciones.
// ══════════════════════════════════════════════════════════════════════════════

const RX_MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const esMes = (m) => typeof m === 'string' && RX_MES.test(m);

/** El primer mes en que rige la suma de un nivel ('AAAA-MM'), o null si rige siempre. */
export function desdeSuma(sumaNivel) {
  return sumaNivel && esMes(sumaNivel.desde) ? sumaNivel.desde : null;
}

/**
 * La fila tal como mide en un mes: sin los niveles cuya suma empieza después. Sin ninguno (o sin mes válido) devuelve la
 * MISMA fila. No muta nada y nunca se guarda: la homologación conserva la fila base.
 */
export function filaSumaDelMes(fila, mes) {
  const suma = fila && fila.decision && fila.decision.suma;
  if (!suma || typeof suma !== 'object' || !esMes(mes)) return fila;
  const rigen = Object.entries(suma).filter(([, s]) => { const d = desdeSuma(s); return !d || mes >= d; });
  if (rigen.length === Object.keys(suma).length) return fila;
  const { suma: _fuera, ...resto } = fila.decision;   // eslint-disable-line no-unused-vars
  return { ...fila, decision: rigen.length ? { ...resto, suma: Object.fromEntries(rigen) } : resto };
}

/** Los meses de una lista en que rige la suma de un nivel. */
export function mesesConSuma(sumaNivel, meses) {
  const d = desdeSuma(sumaNivel);
  return d ? (meses || []).filter((m) => m >= d) : (meses || []);
}

/** « desde nov-2026» para los rótulos; vacío si rige siempre. */
export function textoDesdeSuma(sumaNivel) {
  const d = desdeSuma(sumaNivel);
  return d ? ' desde ' + MESES_CORTOS[Number(d.slice(5, 7)) - 1] + '-' + d.slice(0, 4) : '';
}

/** Lo que impide guardar el `desde` de un nivel (vacío = se puede). */
export function erroresDesdeSuma(sumaNivel, etiqueta) {
  return sumaNivel && sumaNivel.desde !== undefined && !esMes(sumaNivel.desde)
    ? ['El mes desde el que rige la suma de ' + etiqueta + ' va como AAAA-MM.'] : [];
}
