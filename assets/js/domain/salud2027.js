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

/** Nota ENTERA 1..5: el entero MÁS CERCANO (3,5 → 4). Es la que se muestra, colorea, filtra y entra al índice (ADR-303).
 *  DGA y ADFQ se guardan con el decimal de su fórmula para que el detalle enseñe el paso. null si no hay dato. */
export function banda(v) {
  const x = v == null || v === '' ? NaN : Number(v); // un texto «4» vale 4 (no «40.5»)
  return Number.isNaN(x) ? null : Math.min(5, Math.max(1, Math.floor(x + 0.5 + 1e-9)));
}

/** Resultado de la fórmula de una nota, antes de redondear: «1,45», «3». Solo para el detalle. '' si no hay dato. */
export const textoNota = (v) => (v == null || Number.isNaN(v) ? '' : String(Math.round(v * 100) / 100).replace('.', ','));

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

/** Pesos AHP de la Ed. 03 del Anexo (D-09 de su `99 §27`; suman 100 %). Reemplazan la Tabla 10 de la Ed. 02 (su `99 §30`). */
export const PESOS = Object.freeze({ DGA: 0.26, FUR: 0.26, ADFQ: 0.14, CRG: 0.14, EDAD: 0.08, HER: 0.07, PYT: 0.05 });
export const ETIQUETA_CONDICION = Object.freeze({ 1: 'Muy bueno', 2: 'Bueno', 3: 'Medio', 4: 'Pobre', 5: 'Muy pobre' });
/** Orden de las columnas de la tabla (y del «falta …»): no depende del orden de los pesos. */
const ORDEN_VARIABLES = Object.freeze(['DGA', 'ADFQ', 'EDAD', 'FUR', 'CRG', 'PYT', 'HER']);
/** Piso por gases combustibles muy altos (D-14): TDGC + CO + C2H2 por encima de este valor ⇒ condición mínimo 4. */
export const PISO_GASES_PPM = 4630;

/** Por encima de esta carga (%) el equipo va a condición 5 (Anexo Ed. 03 §4.1.3, ADR-301). */
export const CARGA_CONDICION_5 = 110;

/** Condición desde el HI: al entero MÁS CERCANO (D-09: < 1,5 → 1 … ≥ 4,5 → 5). */
export function condicionCercana(hi) {
  if (hi == null || Number.isNaN(hi)) return null;
  return Math.min(5, Math.max(1, Math.floor(hi + 0.5 + 1e-9)));
}

/** ppm de un valor del certificado («6,7», «<0,1», 244): un «<» (bajo el límite del laboratorio) cuenta 0. null si no hay dato. */
export function ppm(v) {
  if (v == null || v === '') return null;
  const t = String(v).trim();
  if (t.startsWith('<')) return 0;
  const x = Number(t.replace('>', '').replace(',', '.'));
  return Number.isNaN(x) ? null : x;
}

/** Gases combustibles de la muestra para el piso D-14: TDGC + CO + C2H2 (ppm). null si falta alguno. */
export function gasesCombustibles(m) {
  const g = [ppm(m?.TDGC), ppm(m?.CO), ppm(m?.C2H2)];
  return g.includes(null) ? null : g[0] + g[1] + g[2];
}

/** Índice de salud con la Ed. 03 del Anexo (ADR-297, ADR-301 y ADR-303; su `99 §30`, `§35` y `§36`).
 *  HI = Σ peso × nota ENTERA (DGA y ADFQ se redondean antes, al más cercano). Condición = HI al entero MÁS CERCANO.
 *  Reclasificaciones (solo llevan a una condición más severa): CRG en 5 ⇒ mínimo 4; carga > 110 % ⇒ 5;
 *  TDGC + CO + C2H2 > 4 630 ppm ⇒ mínimo 4; FUR en 4 ⇒ mínimo 4 y en 5 ⇒ 5; C2H2 en 5 ⇒ mínimo 4.
 *  Corrección de experto (`99 §260`): si el Ingeniero fijó la condición, manda la suya y se muestra su justificación.
 *  Sin las 7 variables no hay índice: devuelve qué falta. */
export function indiceSalud(notas, { c2h2, correccion, gases, crgPct } = {}) {
  const n = Object.fromEntries(ORDEN_VARIABLES.map((k) => [k, banda(notas?.[k])]));
  const faltan = ORDEN_VARIABLES.filter((k) => n[k] == null); // mismo orden que las columnas de la tabla
  if (faltan.length) return { hi: null, condicion: null, faltan, avisos: [], reclasificacion: '' };
  const hi = Object.entries(PESOS).reduce((s, [k, w]) => s + w * n[k], 0);
  const porPesos = condicionCercana(hi);
  let condicion = porPesos;
  const motivos = [];
  const llevarA = (minimo, texto) => {
    if (condicion >= minimo) return;
    condicion = minimo;
    motivos.push(`${texto} ⇒ ${minimo === 5 ? 'condición 5' : `mínimo ${minimo}`} (por pesos: ${porPesos})`);
  };
  const pct = crgPct == null || crgPct === '' ? null : Number(crgPct);
  if (pct != null && pct > CARGA_CONDICION_5) llevarA(5, `Carga ${pct.toLocaleString('es-CO', { maximumFractionDigits: 1 })} % > ${CARGA_CONDICION_5} %`);
  if (n.FUR >= 4) llevarA(n.FUR, `FUR en ${n.FUR}`);
  if (n.CRG === 5) llevarA(4, 'CRG en 5');
  if (gases != null && gases > PISO_GASES_PPM) llevarA(4, `Gases combustibles ${Math.round(gases).toLocaleString('es-CO')} ppm > 4.630`);
  if (c2h2 === 5) llevarA(4, 'C2H2 en 5');
  let reclasificacion = motivos.join(' · ');
  // Corrección de experto (Anexo §4; su docs/40 §4): el Profesional fija la condición con justificación escrita, siempre visible.
  if (correccion && banda(correccion.condicion) != null) {
    const antes = condicion; condicion = banda(correccion.condicion);
    reclasificacion = [reclasificacion, `Corrección del Ingeniero: ${antes} → ${condicion}. ${correccion.justificacion || ''}`.trim()]
      .filter(Boolean).join(' · ');
  }
  const avisos = [];
  if (c2h2 === 5) avisos.push('C2H2 5: monitoreo intensivo');
  return { hi, condicion, faltan: [], avisos, reclasificacion, porPesos };
}
