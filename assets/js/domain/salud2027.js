// Salud de Activos 2027 · dominio PURO (sin Firebase ni DOM) — `99 §248`.
// Proyecto APARTE con cerebro propio (repo PowertransformersMJ/salud-activos-2027, su docs/40 = la regla MO.00418).
// SGM solo ALOJA la sección: este archivo NO usa ni toca el motor de salud de SGM (`51`, domain/salud_activos.js).

/** Colección propia en el Firestore compartido (reglas: bloque salud2027_*, `99 §247`). */
export const COL_MUESTRAS = 'salud2027_muestras_aceite';
/** Alcance geográfico decidido por el Ingeniero (su 99 §6). */
export const ZONAS = Object.freeze(['BOLIVAR', 'OCCIDENTE']);
export const TIPOS = Object.freeze({ TX_Potencia: 'Potencia', TPT_Servicio: 'TPT de servicio', TX_Respaldo: 'Respaldo' });
/** Variables POR EQUIPO (CRG desde Cargabilidad SCADA, `99 §252`; luego EDAD, FUR, HER, PYT). Mismas reglas que las muestras. */
export const COL_EQUIPOS = 'salud2027_equipos';
/** Variables del índice que aún no tienen dato cargado (su docs/40 §2). */
export const FALTAN = 'EDAD, FUR, HER, PYT';
const NUMEROS = ['TDGC', 'n_tdgc', 'n_co', 'n_co2', 'n_c2h2', 'DGA', 'n_rd', 'n_ic', 'ADFQ'];

/** CSV con comillas dobles (como lo escribe Python csv). Devuelve una lista de objetos por cabecera. */
export function leerCSV(texto) {
  const filas = []; let fila = []; let campo = ''; let comillas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (comillas) {
      if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') comillas = false;
      else campo += c;
    } else if (c === '"') comillas = true;
    else if (c === ',') { fila.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i++;
      fila.push(campo); campo = '';
      if (fila.some((x) => x !== '')) filas.push(fila);
      fila = [];
    } else campo += c;
  }
  if (campo !== '' || fila.length) { fila.push(campo); if (fila.some((x) => x !== '')) filas.push(fila); }
  if (!filas.length) return [];
  const [cab, ...resto] = filas;
  return resto.map((f) => Object.fromEntries(cab.map((k, i) => [k, f[i] ?? ''])));
}

/** Una fila del CSV de calificación → muestra con números y zona en mayúsculas. */
export function normalizarMuestra(r) {
  const m = { ...r };
  for (const k of NUMEROS) m[k] = r[k] === '' || r[k] == null ? null : Number(r[k]);
  m.zona = String(r.xl_zona ?? r.zona ?? '').toUpperCase();
  return m;
}

/** ¿El CSV es de variables por EQUIPO (CRG) y no de muestras de aceite? Por su cabecera. */
export const esLoteEquipos = (filas) => !!(filas.length && 'matricula' in filas[0] && 'CRG' in filas[0] && !('reporte' in filas[0]));

/** Equipo normalizado: CRG entera o null («sin dato»), porcentaje numérico, zona en mayúsculas. */
export function normalizarEquipo(r) {
  const n = (v) => (v === '' || v == null ? null : Number(v));
  return { ...r, CRG: n(r.CRG), crg_pct: n(r.crg_pct), zona: String(r.zona || '').toUpperCase() };
}

/** Id del equipo: la matrícula sin «/» (Firestore no la admite en un id). Recargar ACTUALIZA, no duplica. */
export const idEquipo = (m) => String(m.matricula || '').trim().replace(/\//g, '_');

/** Id del documento: recargar el mismo certificado ACTUALIZA, no duplica. */
export const idMuestra = (m) => `${m.recepcion}_${m.reporte}`;

/** Dentro del alcance (sin zona = aún sin equipo: se muestra para no esconderlo). */
export const enAlcance = (m) => !m.zona || ZONAS.includes(m.zona);

/** Calificación entera 1..5 (también su color): SIEMPRE hacia arriba (decisión del Ingeniero, su 99 §3 y §9). null si no hay dato.
 *  Toda calificación se muestra ENTERA, sin decimales (`99 §248.9`). */
export function banda(v) {
  if (v == null || Number.isNaN(v)) return null;
  return Math.min(5, Math.max(1, Math.ceil(v - 1e-9)));
}

/** Alerta: DGA o ADFQ con banda 4–5, o acetileno en 5 (nota técnica del Anexo). */
export const enAlerta = (m) => (banda(m.DGA) ?? 0) >= 4 || (banda(m.ADFQ) ?? 0) >= 4 || m.n_c2h2 === 5;

/** Peor primero (DGA + ADFQ). */
export const ordenPeorPrimero = (a, b) => (b.DGA ?? 0) + (b.ADFQ ?? 0) - (a.DGA ?? 0) - (a.ADFQ ?? 0);
