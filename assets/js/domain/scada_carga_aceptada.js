// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Cargabilidad SCADA · CIFRA PROVISIONAL ACEPTADA COMO FIRME (dominio puro) · 2027-01-02
// ──────────────────────────────────────────────────────────────────────────────
// Decisión del Ingeniero (2027-01-02): «acéptalos todos como dato firme de cargabilidad». Se marca en la decisión de la
// homologación: `decision.cifra_aceptada = { desde: 'AAAA-MM', hasta: 'AAAA-MM', fecha: 'AAAA-MM-DD' }`. Un mes, un periodo o
// un rango cuyo ÚLTIMO mes cae en esa ventana sale firme aunque la regla lo deje provisional; lo que venga después se vuelve
// a evaluar con sus datos. La cifra NO cambia y el motivo no se pierde: va en `aceptada.motivos`, a la vista. No da cifra a
// quien no la tiene, y un mes que no se pudo LEER no se acepta (es un fallo de conexión, no una medida).
// Sin la marca, nada cambia. Funciones PURAS. Archivo NUEVO (L-102): sin importaciones.
// ══════════════════════════════════════════════════════════════════════════════

const RX_MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const esMes = (m) => typeof m === 'string' && RX_MES.test(m);

/** La aceptación que rige en un mes, o null. */
export function cifraAceptada(fila, mes) {
  const d = fila && fila.decision;
  const a = d && d.tipo === 'usar' ? d.cifra_aceptada : null;
  if (!a || !esMes(a.desde) || !esMes(a.hasta) || !esMes(mes) || mes < a.desde || mes > a.hasta) return null;
  return { desde: a.desde, hasta: a.hasta, fecha: typeof a.fecha === 'string' ? a.fecha : null };
}

/** «Aceptada como firme por el Ingeniero · <motivos>»; vacío si la fila no trae aceptación. */
export function textoAceptada(x) {
  const a = x && x.aceptada;
  return a ? ['Aceptada como firme por el Ingeniero', ...(a.motivos || [])].join(' · ') : '';
}

/** Cómo llaman los textos del detalle a la cifra que la regla deja provisional. */
export function rotuloProvisional(x) {
  return x && x.aceptada ? 'cifra aceptada por el Ingeniero' : 'cifra provisional';
}
