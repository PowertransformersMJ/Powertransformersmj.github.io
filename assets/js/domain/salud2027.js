// Salud de Activos 2027 · dominio PURO (sin Firebase ni DOM) — `99 §248`.
// Proyecto APARTE con cerebro propio (repo PowertransformersMJ/salud-activos-2027, su docs/40 = la regla MO.00418).
// SGM solo ALOJA la sección: este archivo NO usa ni toca el motor de salud de SGM (`51`, domain/salud_activos.js).

/** Colección propia en el Firestore compartido (reglas: bloque salud2027_*, `99 §247`). */
export const COL_MUESTRAS = 'salud2027_muestras_aceite';
/** Alcance geográfico decidido por el Ingeniero (su 99 §6). */
export const ZONAS = Object.freeze(['BOLIVAR', 'OCCIDENTE']);
export const TIPOS = Object.freeze({ TX_Potencia: 'Potencia', TPT_Servicio: 'TPT de servicio', TX_Respaldo: 'Respaldo' });
/** Variables POR EQUIPO (CRG desde Cargabilidad SCADA, `99 §252`; EDAD desde la placa, `99 §255`; PYT del Excel, `99 §256`; FUR del Excel + 2-FAL nuevo, `99 §257`; HER del Excel del Ingeniero, `99 §259`). */
export const COL_EQUIPOS = 'salud2027_equipos';
/** Variables del índice que aún no tienen dato cargado (su docs/40 §2): ya están las 7 (`99 §259`). */
export const FALTAN = '';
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

/** Variable por equipo que trae un lote (por su cabecera): cada archivo trae UNA y solo toca sus campos (`99 §255`). */
export function variableLoteEquipos(filas) {
  if (!filas.length || !('matricula' in filas[0]) || 'reporte' in filas[0]) return null;
  return ['CRG', 'EDAD', 'PYT', 'FUR', 'HER', 'correccion_condicion'].find((v) => v in filas[0]) ?? null;
}

/** ¿El CSV es de variables por EQUIPO (CRG, EDAD, PYT, FUR o HER) y no de muestras de aceite? Por su cabecera. */
export const esLoteEquipos = (filas) => variableLoteEquipos(filas) != null;

/** Campos numéricos por equipo: vacío = null («sin dato», nunca 0). */
const NUM_EQUIPO = ['CRG', 'crg_pct', 'EDAD', 'edad_anos', 'ano_fab', 'edad_corte', 'PYT', 'FUR', 'fur_acumulado_ppb', 'HER', 'correccion_condicion'];

/** Equipo normalizado: notas enteras o null («sin dato»), números y zona en mayúsculas. Solo convierte los campos que el
 *  archivo TRAE: un lote de EDAD no debe dejar en null la CRG ya guardada (se guarda con merge, `99 §255`). */
export function normalizarEquipo(r) {
  const e = { ...r, zona: String(r.zona || '').toUpperCase() };
  for (const k of NUM_EQUIPO) if (k in r) e[k] = r[k] === '' || r[k] == null ? null : Number(r[k]);
  return e;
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

/** Filtros por nota (`99 §258`): cada variable con sus notas 1–5 y «sin dato»; se combinan entre sí y con el tipo. */
export const VARIABLES_FILTRO = Object.freeze(['DGA', 'ADFQ', 'EDAD', 'FUR', 'CRG', 'PYT', 'HER', 'Salud']);
export const OPCIONES_NOTA = Object.freeze(['1', '2', '3', '4', '5', 'sin']);
/** Nota de una variable como opción de filtro: la banda entera, o 'sin' si no hay dato. */
export const notaFiltro = (v) => { const b = banda(v); return b == null ? 'sin' : String(b); };
/** ¿Pasa los filtros de nota? `filtros` = { VAR: Set de opciones }; una variable sin opciones marcadas no filtra. */
export function pasaFiltroNotas(notas, filtros) {
  return VARIABLES_FILTRO.every((k) => !filtros?.[k]?.size || filtros[k].has(notaFiltro(notas?.[k])));
}

/** Pesos de la Tabla 10 del Anexo (su docs/40 §2; suman 100 %). */
export const PESOS = Object.freeze({ DGA: 0.35, EDAD: 0.30, ADFQ: 0.15, FUR: 0.05, CRG: 0.05, PYT: 0.05, HER: 0.05 });
export const ETIQUETA_CONDICION = Object.freeze({ 1: 'Muy bueno', 2: 'Bueno', 3: 'Medio', 4: 'Pobre', 5: 'Muy pobre' });

/** Índice de salud (su docs/40 §1 y §4; `99 §259`).
 *  HI = Σ peso × nota (cada nota es la ENTERA que se ve). Condición = HI SIEMPRE hacia arriba.
 *  Reclasificación que el documento manda: CRG en 5 ⇒ condición mínimo 4 (se dice por qué).
 *  Las que el documento deja a juicio del Profesional NO se aplican; van como aviso: FUR 4–5 y C2H2 en 5.
 *  Corrección de experto (`99 §260`): si el Ingeniero fijó la condición, manda la suya y se muestra su justificación.
 *  Sin las 7 variables no hay índice: devuelve qué falta. */
export function indiceSalud(notas, { c2h2, correccion } = {}) {
  const n = Object.fromEntries(Object.keys(PESOS).map((k) => [k, banda(notas?.[k])]));
  const faltan = Object.keys(PESOS).filter((k) => n[k] == null);
  if (faltan.length) return { hi: null, condicion: null, faltan, avisos: [], reclasificacion: '' };
  const hi = Object.entries(PESOS).reduce((s, [k, w]) => s + w * n[k], 0);
  const porPesos = banda(hi);
  let condicion = porPesos, reclasificacion = '';
  if (n.CRG === 5 && condicion < 4) { condicion = 4; reclasificacion = `CRG en 5 ⇒ mínimo 4 (por pesos: ${porPesos})`; }
  // Corrección de experto (Anexo §4; su docs/40 §4): el Profesional fija la condición con justificación escrita, siempre visible.
  if (correccion && banda(correccion.condicion) != null) {
    const antes = condicion; condicion = banda(correccion.condicion);
    reclasificacion = [reclasificacion, `Corrección del Ingeniero: ${antes} → ${condicion}. ${correccion.justificacion || ''}`.trim()]
      .filter(Boolean).join(' · ');
  }
  const avisos = [];
  if (n.FUR >= 4 && !correccion) avisos.push(`FUR ${n.FUR}: puede llevarse a ${n.FUR} a su juicio`);
  if (c2h2 === 5) avisos.push('C2H2 5: monitoreo intensivo');
  return { hi, condicion, faltan: [], avisos, reclasificacion, porPesos };
}
