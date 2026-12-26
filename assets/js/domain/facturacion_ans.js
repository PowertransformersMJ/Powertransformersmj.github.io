// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — FACTURACIÓN · ANS: las actas de acuerdos de nivel de servicio, por contratista y por mes (99 §283)
// ──────────────────────────────────────────────────────────────────────────────
// Pedido del Ingeniero (99 §283): en Facturación, un segmento aparte llamado «ANS», asociado a cada contratista y a cada
// mes. Cada ANS es un Word («ACTA DE ACUERDOS ANS CONTRATO No. … MES DE …»). Aquí se lee:
//   · el contrato y el mes, del TÍTULO del Word (no del nombre del archivo, que a veces trae otro número de contrato);
//     el año, de «mes de <mes> del <año>» (el que más se repite). Él los confirma o corrige antes de guardar;
//   · la evaluación de cada aspecto («R/: Evaluación: …») y los trabajos del mes, para verlos sin abrir el Word;
//   · los avisos: lo que el propio Word dice distinto (otro mes, otro año, otro contrato en el nombre del archivo).
// Nunca se guardan sueltos los nombres ni las identificaciones de quienes firman: quedan solo dentro del Word.
// Puro: sin DOM ni Firebase (se prueba en Node con datos INVENTADOS). Archivo NUEVO (G-006).
// ══════════════════════════════════════════════════════════════════════════════

import {
  ErrorActa, normalizar, esPeriodo, esZip, entradasZip, bytesDeEntrada, inflarConFlujos, desescaparXml, huellaBytes, nombreBase, TOPES_ACTA
} from './facturacion_actas.js';
import { ALIADOS_ACTAS, etiquetaAliado, textoMes, sumarMeses } from './facturacion_actas_aliados.js';

export const COL_ANS = 'facturacion_ans';
/** Versión de la FORMA del documento (la regla acepta solo esta al crear). */
export const VERSION_ANS = 1;
/** El contrato anterior de Mototransportamos: sus ANS son de este contrato, no del que usa hoy el generador. */
export const CONTRATO_MOTO_ANTERIOR = '4123000105';

/** Los contratos que admite el segmento: los de «Actas por mes» más el anterior de Mototransportamos. */
export const CONTRATOS_ANS = Object.freeze(ALIADOS_ACTAS.flatMap((a) => [
  Object.freeze({ aliado: a.id, contrato: a.contrato }),
  ...(a.id === 'moto' ? [Object.freeze({ aliado: 'moto', contrato: CONTRATO_MOTO_ANTERIOR })] : [])
]));
/** «aliado|contrato», espejo EXACTO de la lista de la regla (una prueba lo amarra). */
export const COMBINACIONES_ANS = Object.freeze(CONTRATOS_ANS.map((c) => c.aliado + '|' + c.contrato));
export const aliadoDeContrato = (contrato) => { const c = CONTRATOS_ANS.find((x) => x.contrato === contrato); return c ? c.aliado : ''; };
export const etiquetaContrato = (contrato) => { const a = aliadoDeContrato(contrato); return a ? etiquetaAliado(a) + ' · ' + contrato : String(contrato || ''); };

export const ESTADOS_ANS = Object.freeze(['vigente', 'anulada']);
export const TOPES_ANS = Object.freeze({ evaluaciones: 12, trabajos: 40, avisos: 12, texto: 200, parrafo: 2000, archivos: 60, bytes: TOPES_ACTA.parte * TOPES_ACTA.partesPorArchivo, listado: 200 });

const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
const RE_MES = '(' + MESES.join('|') + ')';
const numMes = (m) => String(MESES.indexOf(m) + 1).padStart(2, '0');
const enMinuscula = (m) => String(m).toLowerCase();
const recortar = (t, n) => (t.length > n ? t.slice(0, n - 1) + '…' : t);

/** Los párrafos del Word, sin repetir el texto de los cuadros (Word los guarda dos veces) y sin los vacíos. */
export function parrafosDeXml(xml) {
  return String(xml || '').replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, '').split('</w:p>')
    .map((p) => [...p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(?:tab|br)\b[^>]*\/>/g)].map((m) => (m[1] == null ? ' ' : desescaparXml(m[1]))).join('').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

/**
 * Lo que dicen los párrafos de un ANS y el nombre de su archivo.
 * @returns {{contrato: string, periodo: string, evaluaciones: Array<{aspecto: string, evaluacion: string}>, trabajos: string[], avisos: string[], esAns: boolean}}
 */
export function leerParrafosAns(parrafos, nombre = '') {
  const ps = parrafos || [];
  const avisos = [];
  const titulo = normalizar(ps.find((p) => /ACTA DE ACUERDOS ANS/.test(normalizar(p))) || '');
  const contratoTitulo = (/(?<!\d)(\d{10})(?!\d)/.exec(titulo) || [])[1] || '';
  const contrato = aliadoDeContrato(contratoTitulo) ? contratoTitulo : '';
  if (titulo && !contratoTitulo) avisos.push('El título del Word no dice el contrato.');
  if (contratoTitulo && !contrato) avisos.push('El contrato ' + contratoTitulo + ' del título no es de los contratistas de SGM.');
  const mes = (new RegExp('MES DE ' + RE_MES + '\\b').exec(titulo) || [])[1] || '';
  const todo = normalizar(ps.join(' \n '));

  // El año: el que más acompaña al mes del título; con empate, el primero que aparece.
  const cuentas = new Map(); const otrosMeses = new Set();
  for (const m of todo.matchAll(new RegExp('MES DE ' + RE_MES + '\\b(?:\\s*(?:DEL|DE|EL)?\\s*(20\\d{2}))?', 'g'))) {
    if (mes && m[1] !== mes) otrosMeses.add(m[1]);
    if (m[1] === mes && m[2]) cuentas.set(m[2], (cuentas.get(m[2]) || 0) + 1);
  }
  const anios = [...cuentas].sort((a, b) => b[1] - a[1]).map((x) => x[0]);
  const periodo = mes && anios.length ? anios[0] + '-' + numMes(mes) : '';
  if (titulo && !mes) avisos.push('El título del Word no dice el mes.');
  if (mes && !anios.length) avisos.push('El Word no dice el año de ' + enMinuscula(mes) + '.');
  if (otrosMeses.size) avisos.push('El Word es de ' + enMinuscula(mes) + ', pero en el texto también dice «mes de ' + [...otrosMeses].map(enMinuscula).join('», «mes de ') + '».');
  if (anios.length > 1) avisos.push('El Word trae más de un año para ' + enMinuscula(mes) + ': ' + anios.join(' y ') + '. Se tomó ' + anios[0] + '.');

  const deArchivo = normalizar(nombre);
  const contratoArchivo = (/(?<!\d)(\d{10})(?!\d)/.exec(deArchivo) || [])[1] || '';
  const mesArchivo = (new RegExp('MES DE ' + RE_MES + '\\b').exec(deArchivo) || [])[1] || '';
  if (contratoTitulo && contratoArchivo && contratoArchivo !== contratoTitulo) avisos.push('El nombre del archivo dice contrato ' + contratoArchivo + ' y el Word dice ' + contratoTitulo + '.');
  if (mes && mesArchivo && mesArchivo !== mes) avisos.push('El nombre del archivo dice ' + enMinuscula(mesArchivo) + ' y el Word dice ' + enMinuscula(mes) + '.');

  // La evaluación: cada «R/: Evaluación: …», con el último rótulo («…:») que la antecede.
  const evaluaciones = []; let aspecto = '';
  for (const p of ps) {
    const r = /^R\/?\s*:?\s*(?:Evaluaci[oó]n\s*:)?\s*(.+)$/i.exec(p);
    if (/^R\//i.test(p) && r) evaluaciones.push({ aspecto: recortar(aspecto || 'Aspecto', TOPES_ANS.texto), evaluacion: recortar(r[1].trim(), TOPES_ANS.parrafo) });
    else if (/:$/.test(p) && p.length <= TOPES_ANS.texto && !/^(aspectos para evaluar|consideraciones)\s*:$/i.test(p)) aspecto = p.replace(/\s*:$/, '');
  }
  // Los trabajos: de «…en la siguiente subestación:» a las firmas (la raya o «Por CARIBEMAR…»).
  const ini = ps.findIndex((p) => /SIGUIENTES?\s+SUBESTACION(ES)?\s*:?$/.test(normalizar(p)));
  const trabajos = [];
  if (ini >= 0) for (const p of ps.slice(ini + 1)) { if (/^_{4,}/.test(p) || /^POR (CARIBEMAR|EL CONTRATISTA)/.test(normalizar(p))) break; trabajos.push(recortar(p, TOPES_ANS.parrafo)); }
  if (titulo && !evaluaciones.length) avisos.push('No se encontró la evaluación en el Word: ábralo para verla.');
  if (titulo && !trabajos.length) avisos.push('No se encontró la lista de trabajos en el Word: ábralo para verla.');
  return {
    esAns: !!titulo, contrato, periodo, avisos: avisos.slice(0, TOPES_ANS.avisos).map((a) => recortar(a, 300)),
    evaluaciones: evaluaciones.slice(0, TOPES_ANS.evaluaciones), trabajos: trabajos.slice(0, TOPES_ANS.trabajos)
  };
}

/** Lee un Word de ANS: lo de leerParrafosAns más {nombre, bytes, huella}. Lanza ErrorActa si no es un ANS. */
export async function leerAns({ nombre, bytes }, { inflar = inflarConFlujos } = {}) {
  if (!/\.docx$/i.test(nombre || '') || !esZip(bytes)) throw new ErrorActa('No es un Word (.docx) válido.');
  if (bytes.length > TOPES_ANS.bytes) throw new ErrorActa('Pesa más de 3,5 MB (lo más que SGM guarda de un archivo).');
  const e = entradasZip(bytes).find((x) => x.nombre === 'word/document.xml');
  if (!e) throw new ErrorActa('No es un Word (.docx) válido.');
  const xml = new TextDecoder().decode(await bytesDeEntrada(e, { inflar, max: TOPES_ACTA.xmlBytes }));
  const r = leerParrafosAns(parrafosDeXml(xml), nombre);
  if (!r.esAns) throw new ErrorActa('No es un acta de ANS (no dice «ACTA DE ACUERDOS ANS»).');
  return { ...r, nombre: recortar(nombreBase(nombre).replace(/\s+/g, ' ').trim(), TOPES_ANS.texto), bytes, huella: await huellaBytes(bytes) };
}

/** El id de un ANS: la huella de «contrato|mes|huella del Word» (la regla lo vuelve a calcular). El mismo Word en el mismo mes es el MISMO id. */
export const idAns = ({ contrato, periodo, huella }) => huellaBytes(new TextEncoder().encode(contrato + '|' + periodo + '|' + huella));

/** El documento que se guarda (15 campos). */
export function documentoAns(a, { archivo, quien, ts, reemplazaA = '' }) {
  const aliado = aliadoDeContrato(a.contrato);
  if (!aliado) throw new ErrorActa('Elija el contratista de «' + a.nombre + '».');
  if (!esPeriodo(a.periodo)) throw new ErrorActa('Elija el mes de «' + a.nombre + '».');
  const yo = { uid: quien.uid, nombre: quien.nombre };
  return {
    v: VERSION_ANS, aliado, contrato: a.contrato, periodo: a.periodo, nombre: a.nombre,
    evaluaciones: a.evaluaciones.map((e) => ({ aspecto: e.aspecto, evaluacion: e.evaluacion })), trabajos: [...a.trabajos], avisos: [...a.avisos],
    archivos: { docx: archivo }, reemplazaA, estado: 'vigente', estadoEn: ts, estadoPor: yo, cargadoEn: ts, cargadoPor: yo
  };
}

/** Las vigentes del mismo contrato y mes (lo que una nueva reemplazaría). */
export const vigentesDe = (lista, { contrato, periodo }) => (lista || []).filter((x) => x.estado === 'vigente' && x.contrato === contrato && x.periodo === periodo);

/**
 * El cuadro de un año: una fila por contrato con ANS (de cualquier año) y 12 meses. Cada mes: {periodo, ans, falta}.
 * `falta`: sin ANS vigente entre el primer y el último mes que ese contrato sí tiene.
 */
export function cuadroDelAnio(lista, anio) {
  const vig = (lista || []).filter((x) => x.estado === 'vigente');
  return CONTRATOS_ANS.map((c) => {
    const suyos = vig.filter((x) => x.contrato === c.contrato);
    if (!suyos.length) return null;
    const ps = suyos.map((x) => x.periodo).sort();
    const meses = MESES.map((_, i) => {
      const periodo = anio + '-' + String(i + 1).padStart(2, '0');
      const ans = suyos.find((x) => x.periodo === periodo) || null;
      return { periodo, ans, falta: !ans && periodo > ps[0] && periodo < ps[ps.length - 1] };
    });
    return { ...c, etiqueta: etiquetaAliado(c.aliado), meses, primero: ps[0], ultimo: ps[ps.length - 1] };
  }).filter(Boolean);
}
/** Los meses sin ANS entre el primero y el último de cada contrato, en todos los años: [{contrato, etiqueta, periodos}]. */
export function mesesSinAns(lista) {
  return cuadroDelAnio(lista, '2000').map((f) => {
    const periodos = [];
    for (let p = f.primero; p < f.ultimo; p = sumarMeses(p, 1)) if (!vigentesDe(lista, { contrato: f.contrato, periodo: p }).length) periodos.push(p);
    return { contrato: f.contrato, etiqueta: f.etiqueta, periodos };
  }).filter((f) => f.periodos.length);
}
/** Los años con ANS, el más reciente primero. */
export const aniosDe = (lista) => [...new Set((lista || []).map((x) => x.periodo.slice(0, 4)))].sort().reverse();
/** Las ANS por mes, el más reciente primero; en cada mes, en el orden de los contratistas y la vigente antes que las anuladas. */
export function agruparAns(lista) {
  const orden = (x) => CONTRATOS_ANS.findIndex((c) => c.contrato === x.contrato) * 2 + (x.estado === 'vigente' ? 0 : 1);
  const grupos = new Map();
  for (const x of lista || []) { if (!grupos.has(x.periodo)) grupos.set(x.periodo, []); grupos.get(x.periodo).push(x); }
  return [...grupos].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([periodo, ans]) => ({ periodo, mes: textoMes(periodo), ans: ans.sort((a, b) => orden(a) - orden(b)) }));
}
