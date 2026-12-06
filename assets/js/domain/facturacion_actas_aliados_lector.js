// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — FACTURACIÓN · actas por mes de los aliados: qué se LEE de cada generador y de cada archivo (99 §245)
// ──────────────────────────────────────────────────────────────────────────────
// Pedido del Ingeniero (99 §245): las actas de conciliación de cada aliado, guardadas por MES DEL SERVICIO, «solas y a
// mano». Aquí se arma lo que se guarda:
//   · Al pulsar Generar (captura): los equipos salen del PAYLOAD que el programa le pasa a generateDocx/generateXLSX
//     (nunca del Excel: el de CDM G1, TYS y Moto traía solo el primer equipo hasta 99 §246); el servicio, el mes, la fecha del acta,
//     el contrato y el detalle salen de la hoja «Resumen Acta» del Excel que arma el mismo programa; el total, del que
//     devuelve su generateDocx (lo que IMPRIME el Word). Antes de guardar se revisa que todo cuadre (revisarGeneracion).
//   · Al subir a mano: los Word y Excel se emparejan por su nombre (sin «Resumen_» ni el « (2)» del navegador). Con un
//     Excel completo, los equipos y el total salen de él; sin Excel (COMULSA, el ingeniero suministrado de APPLUS) o con
//     un Excel incompleto, de un formulario: las matrículas sin ítems (nunca se inventa un ítem con el total).
//     99 §246: el Excel de CDM G1, TYS y Moto con varios equipos trae ahora la columna «Matrícula» y TODOS los equipos:
//     ese se lee como el de APPLUS; el de antes (sin esa columna y con «+N» en el nombre) sigue pidiendo el formulario.
// Los perfiles de cada programa (qué claves del payload se leen) se midieron en assets/facturacion/<id>/app.jsx: una
// prueba estática los fija. Puro: sin DOM ni Firebase (se prueba en Node con datos INVENTADOS). Archivo NUEVO (G-006).
// ══════════════════════════════════════════════════════════════════════════════

import {
  ErrorActa, normalizar, codigo, esIso, esPeriodo, fechaDeCelda, servicioDeCelda, nombreBase, extension, esZip, entradasZip,
  bytesDeEntrada, partesPara, desescaparXml, huellaBytes, TOPES_ACTA
} from './facturacion_actas.js';
import {
  ALIADOS_ACTAS, aliadoPorId, TOPES_ALIADO, TEXTOS_ACTAS_ALIADOS, REGLA_TOTAL, sumaDelGenerador, totalCentavosDe, textoOt, formatoPesos,
  sumarMeses, textoMes
} from './facturacion_actas_aliados.js';

/**
 * Qué lee la captura de cada programa (medido en sus app.jsx; una prueba estática lo fija):
 *   · equipos    la clave del payload con TODOS los equipos y sus ítems ({matricula, ot, items:[{id, qty, precio}]})
 *   · total      lo que devuelve su generateDocx: `total` (pesos) o `totalCents` (PLS-RCO)
 *   · tipo       BRIGADA/PRUEBAS en APPLUS (de payload.tipoActa); ACTA en los demás
 *   · periodo    de qué fecha del servicio sale el mes: el FIN en APPLUS Brigada, el inicio en los demás
 *   · filas      los rótulos de la hoja «Resumen Acta» (sin tildes, en minúsculas): servicio y detalle
 *   · excelSoloPrimerEquipo  CDM G1, TYS y Moto: su Excel de ANTES de 99 §246 (sin columna «Matrícula») trae solo el primer
 *                            equipo y no sirve para subir «+N»; el de ahora trae esa columna y todos los equipos
 */
export const PERFILES_CAPTURA = Object.freeze({
  applus: Object.freeze({ equipos: 'trafosFacturados', total: 'total', tipo: (p) => (p && p.tipoActa === 'pruebas' ? 'PRUEBAS' : 'BRIGADA'), periodoDel: (tipo) => (tipo === 'BRIGADA' ? 'fin' : 'inicio'), filaServicio: 'fecha del servicio', filaDetalle: 'tipo de acta', excelSoloPrimerEquipo: false }),
  'cdm-g1': Object.freeze({ equipos: 'trafosFacturados', total: 'total', tipo: () => 'ACTA', periodoDel: () => 'inicio', filaServicio: 'fecha del servicio', filaDetalle: 'tipo de mantenimiento', excelSoloPrimerEquipo: true }),
  'tys-g2': Object.freeze({ equipos: 'trafosFacturados', total: 'total', tipo: () => 'ACTA', periodoDel: () => 'inicio', filaServicio: 'fecha del servicio', filaDetalle: 'tipo de mantenimiento', excelSoloPrimerEquipo: true }),
  'tys-g3': Object.freeze({ equipos: 'trafosFacturados', total: 'total', tipo: () => 'ACTA', periodoDel: () => 'inicio', filaServicio: 'fecha del servicio', filaDetalle: 'tipo de mantenimiento', excelSoloPrimerEquipo: true }),
  moto: Object.freeze({ equipos: 'trafosFacturados', total: 'total', tipo: () => 'ACTA', periodoDel: () => 'inicio', filaServicio: 'fecha del servicio', filaDetalle: 'tipo de mantenimiento', excelSoloPrimerEquipo: true }),
  'pls-rco': Object.freeze({ equipos: 'trafos', total: 'totalCents', tipo: () => 'ACTA', periodoDel: () => 'inicio', filaServicio: 'fecha de entrega', filaDetalle: null, excelSoloPrimerEquipo: false })
});
/** Los rótulos de detalle que se quitan del de APPLUS con varios equipos (su hoja dice «… (multi-transformador)»). */
const SUFIJO_MULTI = /\s*\(multi-transformador\)\s*$/i;

// ── Ayudas ──────────────────────────────────────────────────────────────────────────────────────────────────────
const texto = (v) => (v == null ? '' : String(v));
const etiqueta = (v) => normalizar(v).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const vacia = (v) => v == null || (typeof v === 'string' && v.trim() === '');
const textoCelda = (v) => (v == null ? '' : typeof v === 'number' ? String(v) : texto(v).trim());
const recortar = (v, n) => { const s = texto(v).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n) : s; };
/** El valor de una fila cuyo rótulo es `prefijo` o empieza por él («periodo» vale para «Periodo (YYYY-MM)»). */
const deEtiqueta = (etq, prefijo) => { if (!prefijo) return undefined; const k = Object.keys(etq || {}).find((x) => x === prefijo || x.startsWith(prefijo + ' ')); return k ? etq[k] : undefined; };
/** Una cantidad del generador (número, o texto con coma decimal en PLS-RCO) → número; NaN si no se entiende. */
export function cantidadDe(v) {
  if (typeof v === 'number') return v;
  const s = texto(v).trim();
  if (!/^(\d+([.,]\d*)?|[.,]\d+)$/.test(s)) return NaN;
  return Number(s.replace(',', '.'));
}
/** Las 10 cifras del contrato de una fila («… G1» incluido), o ''. */
export const contratoDeCelda = (v) => { const m = /(?<!\d)(\d{10})(?!\d)/.exec(texto(v)); return m ? m[1] : ''; };
/** El mes «_AAAA-MM» al final del nombre que pone el generador, o ''. */
export const periodoDelNombre = (nombre) => { const m = /_(\d{4}-(?:0[1-9]|1[0-2]))$/.exec(baseSubida(nombre)); return m ? m[1] : ''; };
/** ¿El nombre dice que el acta tiene más equipos que el primero («<matrícula>+N_»)? */
export const nombreConVarios = (nombre) => /\+\d+_\d{4}-\d{2}$/.test(baseSubida(nombre));

// ── El Excel «Resumen Acta» de los aliados (sus 3 formas) ───────────────────────────────────────────────────────
/**
 * Lo que trae la hoja «Resumen Acta» de un aliado: {etiquetas, equipos, totalGuardado, conColumnaMatricula, avisos,
 * errores}. Las 3 formas: (1) un equipo: la tabla empieza por ItemID y la matrícula va en una fila de arriba; (2) varios
 * equipos (APPLUS): la tabla empieza por Matrícula y Subestación e ItemID queda en otra columna; (3) PLS-RCO: Matrícula,
 * Subestación, OT, ItemID… y el subtotal y el TOTAL con su valor guardado. La cabecera se busca en CUALQUIER columna y las
 * columnas por su rótulo. El total NO se recalcula aquí: depende de la regla del aliado (totalCentavosDe).
 * @param {Map<number, Map<number, any>>} celdas  de celdasDeHoja / leerHojaXlsx (domain/facturacion_actas.js)
 */
export function leerResumenAliado(celdas) {
  const avisos = []; const errores = [];
  const filas = [...(celdas || new Map()).keys()].sort((a, b) => a - b);
  const valor = (f, c) => { const x = celdas.get(f); return x ? x.get(c) : undefined; };
  const iCab = filas.find((f) => [...celdas.get(f).values()].some((v) => etiqueta(v) === 'itemid'));
  const vacio = { etiquetas: {}, equipos: [], totalGuardado: null, conColumnaMatricula: false, avisos, errores };
  if (iCab == null) { errores.push('No se encontró la tabla de ítems (la fila «ItemID»).'); return vacio; }
  const etiquetas = {};
  for (const f of filas) {
    if (f >= iCab) break;
    const k = etiqueta(valor(f, 1));
    if (k && !(k in etiquetas)) etiquetas[k] = valor(f, 2);
  }
  const col = {};
  for (const [c, v] of celdas.get(iCab)) {
    const k = etiqueta(v);
    if (k === 'itemid') col.id = c;
    else if (k.startsWith('cantidad')) col.cantidad = c;
    else if (k.startsWith('precio')) col.precio = c;
    else if (k.startsWith('subtotal')) col.subtotal = c;
    else if (k === 'ot') col.ot = c;
    else if (k.startsWith('matricula')) col.matricula = c;
  }
  if (!col.id || !col.cantidad || !col.precio) { errores.push('La tabla de ítems no trae las columnas que arma el generador (ItemID, Cantidad y Precio Unitario).'); return { ...vacio, etiquetas }; }
  const matArriba = recortar(textoCelda(deEtiqueta(etiquetas, 'matricula')), TOPES_ALIADO.texto);
  const otArriba = textoOt(deEtiqueta(etiquetas, 'ot'));
  if (!col.matricula && !matArriba) { errores.push('El Excel no dice de qué equipo es (ni la columna ni la fila «Matrícula»).'); return { ...vacio, etiquetas }; }
  const equipos = []; const porMatricula = new Map();
  let totalGuardado = null; let hayTotal = false;
  for (const f of filas) {
    if (f <= iCab) continue;
    const fila = celdas.get(f);
    if ([...fila.values()].some((v) => etiqueta(v) === 'total')) {
      hayTotal = true;
      const t = col.subtotal ? fila.get(col.subtotal) : null;
      if (typeof t === 'number' && Number.isFinite(t)) totalGuardado = t;
      break;
    }
    if ([...fila.values()].every(vacia)) continue;
    const id = Number(fila.get(col.id)); const cantidad = cantidadDe(fila.get(col.cantidad)); const precio = Number(fila.get(col.precio));
    const matricula = col.matricula ? recortar(textoCelda(fila.get(col.matricula)), TOPES_ALIADO.texto) : matArriba;
    const ot = col.ot ? textoOt(fila.get(col.ot)) : otArriba;
    if (!Number.isSafeInteger(id) || id < 1 || !Number.isFinite(cantidad) || cantidad <= 0 || !Number.isFinite(precio) || precio < 0 || !matricula) {
      errores.push('La fila ' + f + ' de la tabla de ítems no se entiende (ítem, cantidad, precio o matrícula).');
      continue;
    }
    let eq = porMatricula.get(codigo(matricula));
    if (!eq) { eq = { matricula, ot, items: [] }; porMatricula.set(codigo(matricula), eq); equipos.push(eq); }
    eq.items.push({ id, cantidad, precio });
  }
  if (!hayTotal) avisos.push('La tabla de ítems no termina en la fila TOTAL del generador: se leyó hasta el final de la hoja.');
  if (!equipos.length && !errores.length) errores.push('El acta no trae ningún ítem.');
  return { etiquetas, equipos, totalGuardado, conColumnaMatricula: !!col.matricula, matriculaArriba: matArriba, avisos, errores };
}

/** El servicio, el mes, la fecha del acta, el contrato y el detalle de las filas de arriba de la hoja. */
function filasDeArriba(generador, etiquetas) {
  const perfil = PERFILES_CAPTURA[generador];
  const etq = etiquetas || {};
  const servicio = servicioDeCelda(deEtiqueta(etq, perfil ? perfil.filaServicio : 'fecha del servicio'));
  const detalle = perfil && perfil.filaDetalle ? recortar(textoCelda(deEtiqueta(etq, perfil.filaDetalle)).replace(SUFIJO_MULTI, ''), TOPES_ALIADO.detalle) : '';
  return {
    servicio,
    periodo: textoCelda(deEtiqueta(etq, 'periodo')),
    fechaActa: fechaDeCelda(deEtiqueta(etq, 'fecha del acta')),
    contrato: contratoDeCelda(deEtiqueta(etq, 'contrato')),
    detalle,
    tipoFila: normalizar(deEtiqueta(etq, 'tipo de acta'))
  };
}

// ── Captura al pulsar Generar ───────────────────────────────────────────────────────────────────────────────────
/** El servicio del payload, si el Excel no lo trae (APPLUS, CDM, TYS, Moto: «dd/mm/aaaa - dd/mm/aaaa»; PLS-RCO: ISO). */
function servicioDelPayload(p) {
  if (!p) return null;
  if (esIso(p.fechaEntregaInicioISO) && esIso(p.fechaEntregaFinISO)) return { desde: p.fechaEntregaInicioISO, hasta: p.fechaEntregaFinISO };
  return servicioDeCelda(p.fechaServicioDDMMYYYY);
}
/** Los equipos del payload con la forma que se guarda: {matricula, ot (texto), items:[{id, cantidad, precio}]}. */
function equiposDelPayload(generador, payload) {
  const perfil = PERFILES_CAPTURA[generador];
  const lista = perfil && payload && Array.isArray(payload[perfil.equipos]) ? payload[perfil.equipos] : [];
  return lista.map((t) => ({
    matricula: recortar(t && t.matricula, TOPES_ALIADO.texto),
    ot: textoOt(t && t.ot),
    items: (t && Array.isArray(t.items) ? t.items : []).map((i) => ({ id: Number(i && i.id), cantidad: cantidadDe(i && i.qty), precio: Number(i && i.precio) }))
  }));
}
/** El nombre del acta desde el nombre del archivo: sin la extensión, sin «Resumen_» ni el « (2)» del navegador. */
export function baseSubida(nombre) {
  return nombreBase(nombre).replace(/\s*\(\d{1,3}\)$/, '').replace(/^resumen_/i, '').trim();
}

/**
 * Los datos de un acta recién generada en SGM: {datos, avisos, bloqueos}. `datos` (null si no se puede): {generador,
 * tipo, detalle, periodo, servicioDesde, servicioHasta, fechaActa, nombre, equipos, totalCentavos}.
 * @param {{generador: string, payload: object, docx: {total?: number, totalCents?: number}, resumen: object|null, nombre: string}} op
 *   docx: lo que devolvió su generateDocx; resumen: leerResumenAliado del Excel de la misma generación.
 */
export function datosDeGeneracion({ generador, payload, docx, resumen, nombre } = {}) {
  const avisos = []; const bloqueos = [];
  const perfil = PERFILES_CAPTURA[generador];
  if (!perfil) return { datos: null, avisos, bloqueos: ['Este generador no guarda sus actas aquí.'] };
  if (!resumen || (resumen.errores && resumen.errores.length)) {
    bloqueos.push('No se pudo leer el Excel del acta' + (resumen && resumen.errores && resumen.errores.length ? ': ' + resumen.errores[0].charAt(0).toLowerCase() + resumen.errores[0].slice(1) : '.'));
  }
  const f = filasDeArriba(generador, resumen ? resumen.etiquetas : {});
  const servicio = f.servicio || servicioDelPayload(payload);
  if (!servicio) bloqueos.push('No se pudo leer la fecha del servicio.');
  const fechaActa = f.fechaActa || fechaDeCelda(payload && payload.fechaActaDDMMYYYY) || (payload && esIso(payload.fechaActaISO) ? payload.fechaActaISO : '');
  if (!fechaActa) bloqueos.push('No se pudo leer la fecha del acta.');
  const periodo = esPeriodo(f.periodo) ? f.periodo : texto(payload && payload.periodoStr);
  if (!esPeriodo(periodo)) bloqueos.push('No se sabe de qué mes es el acta.');
  const tipo = perfil.tipo(payload);
  const valorTotal = docx ? docx[perfil.total] : undefined;
  const totalCentavos = perfil.total === 'totalCents' ? (Number.isSafeInteger(valorTotal) ? valorTotal : NaN) : (Number.isFinite(valorTotal) ? Math.round(valorTotal) * 100 : NaN);
  if (!Number.isFinite(totalCentavos)) bloqueos.push('El generador no devolvió el total del Word.');
  const datos = {
    generador,
    tipo,
    detalle: f.detalle,
    periodo,
    servicioDesde: servicio ? servicio.desde : '',
    servicioHasta: servicio ? servicio.hasta : '',
    fechaActa,
    nombre: recortar(baseSubida(nombre), TOPES_ALIADO.texto),
    equipos: equiposDelPayload(generador, payload),
    totalCentavos
  };
  return { datos: bloqueos.length ? null : datos, borrador: datos, avisos, bloqueos };
}

/**
 * Las revisiones del dinero y del mes antes de guardar lo capturado (99 §245, punto 4.4). Si una falla, NO se guarda
 * (bloqueo; su archivo sí bajó): (a) la suma de los equipos con la regla del aliado es el total que devolvió
 * generateDocx (diferencia < 0,005; en PLS-RCO, totalCents y el TOTAL guardado del Excel); (b) el mes de la fila es el del
 * `_AAAA-MM` del nombre y el del fin del servicio (APPLUS Brigada) o el de su inicio (los demás); (c) el contrato de la
 * fila es el del aliado; (d) la primera matrícula del payload es la del Excel; (e) topes de equipos, ítems y partes.
 * (f) solo aviso: el «Total facturado … $ n» del Word, si aparece, es el total que se guarda.
 * @param {{generador, datos, docx, resumen, nombre, bytes?: {docx?: number, xlsx?: number}, textoWord?: string}} op
 */
export function revisarGeneracion({ generador, datos, docx, resumen, nombre, bytes = {}, textoWord } = {}) {
  const avisos = []; const bloqueos = [];
  const perfil = PERFILES_CAPTURA[generador];
  const a = aliadoPorId(generador);
  if (!perfil || !a || !datos) return { avisos, bloqueos: ['No hay datos del acta para revisar.'] };
  // (a) el dinero
  const suma = sumaDelGenerador(generador, datos.equipos);
  const delWord = docx ? Number(docx[perfil.total]) : NaN;
  if (suma == null || !Number.isFinite(suma) || !Number.isFinite(delWord) || Math.abs(suma - delWord) >= 0.005) {
    bloqueos.push('El total de los equipos (' + (Number.isFinite(suma) ? formatoPesos(REGLA_TOTAL[generador] === 'centavos' ? suma : suma * 100) : '—') + ') no cuadra con el del Word (' + (Number.isFinite(delWord) ? formatoPesos(perfil.total === 'totalCents' ? delWord : delWord * 100) : '—') + ').');
  } else if (datos.totalCentavos !== totalCentavosDe(generador, datos.equipos)) {
    bloqueos.push('El total que se guardaría no es el que imprime el Word.');
  }
  if (perfil.total === 'totalCents' && resumen && typeof resumen.totalGuardado === 'number' && Math.round(resumen.totalGuardado * 100) !== datos.totalCentavos) {
    bloqueos.push('El TOTAL del Excel (' + formatoPesos(Math.round(resumen.totalGuardado * 100)) + ') no cuadra con el del Word (' + formatoPesos(datos.totalCentavos) + ').');
  }
  // (b) el mes
  const delNombre = periodoDelNombre(nombre);
  if (!esPeriodo(datos.periodo)) bloqueos.push('No se sabe de qué mes es el acta.');
  else {
    if (delNombre !== datos.periodo) bloqueos.push('El mes del Excel (' + textoMes(datos.periodo) + ') no es el del nombre del archivo (' + (textoMes(delNombre) || 'sin mes') + ').');
    const ref = perfil.periodoDel(datos.tipo) === 'fin' ? datos.servicioHasta : datos.servicioDesde;
    if (!esIso(ref) || ref.slice(0, 7) !== datos.periodo) bloqueos.push('El mes del acta no es el ' + (perfil.periodoDel(datos.tipo) === 'fin' ? 'del fin' : 'del inicio') + ' del servicio.');
  }
  if (!esIso(datos.servicioDesde) || !esIso(datos.servicioHasta) || datos.servicioDesde > datos.servicioHasta) bloqueos.push('Las fechas del servicio no se entienden.');
  // (c) el contrato
  const fila = filasDeArriba(generador, resumen ? resumen.etiquetas : {});
  if (fila.contrato !== a.contrato) bloqueos.push('El contrato del Excel (' + (fila.contrato || 'sin contrato') + ') no es el de ' + a.etiqueta + ' (' + a.contrato + ').');
  // (d) la primera matrícula
  const delExcel = resumen ? (resumen.conColumnaMatricula ? (resumen.equipos[0] && resumen.equipos[0].matricula) : resumen.matriculaArriba) : '';
  const primera = datos.equipos[0] && datos.equipos[0].matricula;
  if (delExcel && codigo(delExcel) !== codigo(primera)) bloqueos.push('El primer equipo del Excel (' + delExcel + ') no es el del generador (' + (primera || 'ninguno') + ').');
  // (e) topes
  if (!datos.equipos.length) bloqueos.push('El acta no trae equipos.');
  if (datos.equipos.length > TOPES_ALIADO.equipos) bloqueos.push('El acta trae ' + datos.equipos.length + ' equipos: el tope es ' + TOPES_ALIADO.equipos + '.');
  const sinItems = datos.equipos.find((e) => !e.items.length);
  if (sinItems) bloqueos.push('El equipo ' + sinItems.matricula + ' no trae ítems.');
  const muchos = datos.equipos.find((e) => e.items.length > TOPES_ALIADO.items);
  if (muchos) bloqueos.push('El equipo ' + muchos.matricula + ' trae ' + muchos.items.length + ' ítems: el tope es ' + TOPES_ALIADO.items + '.');
  const raro = datos.equipos.find((e) => e.items.some((i) => !Number.isSafeInteger(i.id) || i.id < 1 || !Number.isFinite(i.cantidad) || i.cantidad <= 0 || !Number.isFinite(i.precio) || i.precio < 0));
  if (raro) bloqueos.push('Un ítem del equipo ' + raro.matricula + ' no se entiende (ítem, cantidad o precio).');
  if (Number.isFinite(bytes.docx) && partesPara(bytes.docx) > TOPES_ALIADO.partesPorArchivo) bloqueos.push(TEXTOS_ACTAS_ALIADOS.wordPesado);
  if (Number.isFinite(bytes.xlsx) && partesPara(bytes.xlsx) > TOPES_ALIADO.partesPorArchivo) bloqueos.push(TEXTOS_ACTAS_ALIADOS.excelPesado);
  // (f) solo aviso
  if (textoWord != null) {
    const w = totalDelWord(textoWord);
    if (!w) avisos.push('No se pudo leer un solo «Total facturado» en el Word: se guarda el total del generador.');
    else if (w.centavos !== datos.totalCentavos) avisos.push('El Word dice ' + formatoPesos(w.centavos) + ' y el generador ' + formatoPesos(datos.totalCentavos) + ': revíselo.');
  }
  return { avisos, bloqueos };
}

// ── El Word ─────────────────────────────────────────────────────────────────────────────────────────────────────
/** El texto de word/document.xml de un .docx (sin ejecutar nada), o '' si no se puede leer. */
export async function xmlDelWord(bytes, { inflar } = {}) {
  if (!esZip(bytes)) return '';
  try {
    const e = entradasZip(bytes).find((x) => x.nombre === 'word/document.xml');
    if (!e) return '';
    return new TextDecoder('utf-8').decode(await bytesDeEntrada(e, { inflar, max: TOPES_ACTA.xmlBytes }));
  } catch (err) {
    if (err instanceof ErrorActa) return '';
    throw err;
  }
}
/** El texto que se VE de un word/document.xml: sin etiquetas ni atributos (ni los w14:paraId al azar), una línea. */
export const textoDelWord = (xml) => desescaparXml(texto(xml).replace(/<w:tab\/>|<\/w:p>/g, ' ').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
/**
 * La huella SHA-256 del texto que se VE del Word ('' sin texto): el sufijo del id de un acta GENERADA (idActaAliado).
 * Los programas cambian al azar los w14:paraId y w14:textId en cada generación; el texto no (no usan la fecha de hoy):
 * volver a Generar sin cambios da la misma huella, y corregir la fecha, el alcance o quién firma da otra.
 */
export async function huellaTextoWord(xml) {
  const t = textoDelWord(xml);
  return t ? huellaBytes(new TextEncoder().encode(t)) : '';
}
const RE_MONTO = /\$\s*(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d{1,2}))?(?!\d)/g;
/**
 * El total que IMPRIME el Word, en centavos: {centavos}, del rótulo «Total facturado …» / «Total, facturado …» con su
 * «$ n» (puntos de miles y, si hay, coma con centavos). La tabla de los Word reales repite el monto a los dos lados de
 * «SIN IVA» («… $ A SIN IVA $ B»): se toman TODOS los montos del rótulo hasta el que sigue a «SIN IVA» (sin «SIN IVA»,
 * los de 160 caracteres) y, si no son uno solo, null: él lo escribe y lo revisa (1.ª revisión de 99 §245: medido en 156
 * Word reales, 152 con A = B y 1 con A ≠ B, que antes se leía mal). null si no aparece (solo se avisa; no bloquea).
 * @param {string} xml  word/document.xml (o su texto)
 */
export function totalDelWord(xml) {
  const t = textoDelWord(xml);
  const m = /total,?\s*facturado/i.exec(t);
  if (!m) return null;
  const resto = t.slice(m.index + m[0].length);
  const k = resto.search(/sin\s*iva/i);
  let tramo = resto.slice(0, 160);
  if (k >= 0 && k <= 200) {
    const tras = /^sin\s*iva\s*(?:\$\s*(?:\d{1,3}(?:\.\d{3})*|\d+)(?:,\d{1,2})?(?!\d))?/i.exec(resto.slice(k));
    tramo = resto.slice(0, k + tras[0].length);
  }
  const montos = new Set();
  for (const x of tramo.matchAll(RE_MONTO)) {
    const pesos = Number(x[1].replace(/\./g, ''));
    if (!Number.isSafeInteger(pesos)) return null;
    montos.add(pesos * 100 + (x[2] ? Number((x[2] + '0').slice(0, 2)) : 0));
  }
  return montos.size === 1 ? { centavos: [...montos][0] } : null;
}
/** Los números de contrato (10 cifras que empiezan por 41) que trae el texto del Word, sin repetir. */
export const contratosDelWord = (xml) => [...new Set(textoDelWord(xml).match(/(?<!\d)41\d{8}(?!\d)/g) || [])];
/**
 * ¿El Word es del aliado elegido? (1.ª revisión de 99 §245: sin Excel, el formulario no lo revisaba). Medido en los Word
 * reales de 2026: cada uno trae el contrato de su aliado, uno que no es de ningún aliado (plantillas viejas de Moto) o
 * ninguno; NINGUNO trae solo el de otro aliado. Por eso: el contrato de OTRO aliado y no el suyo BLOQUEA; sin el suyo,
 * solo se avisa. {bloqueos, avisos}.
 */
export function revisarAliadoDelWord(generador, xml) {
  const a = aliadoPorId(generador);
  const cs = contratosDelWord(xml);
  if (!a || !cs.length) return { bloqueos: [], avisos: a && texto(xml) ? ['El Word no trae el número de contrato de ' + a.etiqueta + ' (' + a.contrato + '): revise que sea de ese aliado.'] : [] };
  if (cs.includes(a.contrato)) return { bloqueos: [], avisos: [] };
  const otro = ALIADOS_ACTAS.find((x) => x.id !== a.id && cs.includes(x.contrato));
  if (otro) return { bloqueos: ['El Word es del contrato ' + otro.contrato + ' (' + otro.etiqueta + '), no del de ' + a.etiqueta + ' (' + a.contrato + '): revise el aliado elegido.'], avisos: [] };
  return { bloqueos: [], avisos: ['El Word no trae el número de contrato de ' + a.etiqueta + ' (' + a.contrato + '): revise que sea de ese aliado.'] };
}

// ── Subida a mano ───────────────────────────────────────────────────────────────────────────────────────────────
const saltar = (nombre) => { const n = texto(nombre).split(/[\\/]/).pop(); return /^~\$/.test(n) || /^\._/.test(n) || n === '.DS_Store'; };
/**
 * Empareja los archivos elegidos: el Word y el Excel de un acta por su nombre base (sin «Resumen_», sin el « (2)» que
 * agrega el navegador, sin distinguir mayúsculas). Se saltan los «~$…» (bloqueos de Office), los .DS_Store y todo lo que
 * no sea .docx ni .xlsx. {pares: [{clave, nombre, docx, xlsx, repetidos}], ignorados: [{nombre, motivo}]}.
 * @param {Array<{nombre: string, bytes: Uint8Array}>} archivos
 */
export function emparejarSubida(archivos) {
  const ignorados = [];
  const pares = new Map();
  for (const a of archivos || []) {
    if (!a || saltar(a.nombre)) continue;
    const x = extension(a.nombre);
    if (x !== 'docx' && x !== 'xlsx') { ignorados.push({ nombre: texto(a && a.nombre), motivo: 'no es un Word (.docx) ni un Excel (.xlsx)' }); continue; }
    const base = baseSubida(a.nombre);
    const k = base.toUpperCase();
    let p = pares.get(k);
    if (!p) { p = { clave: k, nombre: base, docx: null, xlsx: null, repetidos: [] }; pares.set(k, p); }
    if (p[x]) p.repetidos.push(x); else p[x] = a;
  }
  return { pares: [...pares.values()].sort((x, y) => x.nombre.localeCompare(y.nombre, 'es')), ignorados };
}

/**
 * Los datos de un acta subida CON su Excel completo (APPLUS, PLS-RCO, o un solo equipo sin «+N»): {datos, avisos,
 * bloqueos, necesitaFormulario}. Los equipos, el servicio, el mes y el contrato salen del Excel; el contrato de otro
 * aliado BLOQUEA; el total se recalcula con la regla del aliado y, si el Word lo trae y no coincide, BLOQUEA. Con
 * `necesitaFormulario` (CDM, TYS o Moto con «+N» y un Excel de antes de 99 §246, sin columna «Matrícula»: trae solo el
 * primer equipo) la pantalla pide el formulario. El de ahora (con la columna) se lee del Excel, como el de APPLUS.
 * @param {{generador: string, resumen: object, nombre: string, totalWord?: {centavos}|null}} op
 */
export function datosDeSubida({ generador, resumen, nombre, totalWord = null } = {}) {
  const avisos = []; const bloqueos = [];
  const perfil = PERFILES_CAPTURA[generador];
  const a = aliadoPorId(generador);
  if (!perfil || !a) return { datos: null, avisos, bloqueos: ['Las actas de este aliado se suben sin Excel (con el formulario).'], necesitaFormulario: true };
  if (perfil.excelSoloPrimerEquipo && nombreConVarios(nombre) && !(resumen && resumen.conColumnaMatricula)) {
    return { datos: null, avisos, bloqueos: ['Su Excel trae solo el primer equipo: escriba las matrículas en el formulario.'], necesitaFormulario: true };
  }
  if (!resumen || resumen.errores.length) return { datos: null, avisos, bloqueos: ['No se pudo leer el Excel' + (resumen && resumen.errores.length ? ': ' + resumen.errores[0].charAt(0).toLowerCase() + resumen.errores[0].slice(1) : '.')], necesitaFormulario: false };
  avisos.push(...resumen.avisos);
  const f = filasDeArriba(generador, resumen.etiquetas);
  if (f.contrato !== a.contrato) bloqueos.push('El Excel es del contrato ' + (f.contrato || '(sin contrato)') + ', no del de ' + a.etiqueta + ' (' + a.contrato + ').');
  const tipo = generador === 'applus' ? (/PRUEBAS|PREDICTIV/.test(f.tipoFila) ? 'PRUEBAS' : 'BRIGADA') : 'ACTA';
  if (!f.servicio) bloqueos.push('No se pudo leer la fecha del servicio del Excel.');
  else if (f.servicio.desde > f.servicio.hasta) bloqueos.push('La fecha del servicio termina antes de empezar.');
  const ref = f.servicio ? (perfil.periodoDel(tipo) === 'fin' ? f.servicio.hasta : f.servicio.desde) : '';
  const periodo = esPeriodo(f.periodo) ? f.periodo : (ref ? ref.slice(0, 7) : '');
  if (!esPeriodo(periodo)) bloqueos.push('No se sabe de qué mes es el acta.');
  else if (f.servicio && periodo !== f.servicio.desde.slice(0, 7) && periodo !== f.servicio.hasta.slice(0, 7)) bloqueos.push('El mes del Excel no es el del inicio ni el del fin del servicio.');
  if (!f.fechaActa) bloqueos.push('No se pudo leer la fecha del acta del Excel.');
  const totalCentavos = totalCentavosDe(generador, resumen.equipos);
  if (totalWord && totalWord.centavos !== totalCentavos) bloqueos.push('El total del Excel (' + formatoPesos(totalCentavos) + ') no es el del Word (' + formatoPesos(totalWord.centavos) + ').');
  else if (!totalWord) avisos.push('No se encontró el total en el Word: se guarda el del Excel (' + formatoPesos(totalCentavos) + ').');
  if (perfil.total === 'totalCents' && typeof resumen.totalGuardado === 'number' && Math.round(resumen.totalGuardado * 100) !== totalCentavos) {
    bloqueos.push('El TOTAL escrito en el Excel no es la suma de sus ítems.');
  }
  const datos = {
    generador, tipo, detalle: f.detalle, periodo,
    servicioDesde: f.servicio ? f.servicio.desde : '', servicioHasta: f.servicio ? f.servicio.hasta : '',
    fechaActa: f.fechaActa, nombre: recortar(baseSubida(nombre), TOPES_ALIADO.texto), equipos: resumen.equipos, totalCentavos
  };
  return { datos: bloqueos.length ? null : datos, borrador: datos, avisos, bloqueos, necesitaFormulario: false };
}

/** El mes que se propone en el formulario: el del FIN del servicio en APPLUS Brigada, el del inicio en los demás. */
export function periodoPropuesto(generador, tipo, desde, hasta) {
  const ref = generador === 'applus' && tipo === 'BRIGADA' ? hasta : desde;
  return esIso(ref) ? ref.slice(0, 7) : '';
}
/** ¿El mes es anterior al mes pasado? (decisión 3: de aquí en adelante; la pantalla pide confirmar). `hoy`: 'aaaa-mm-dd'. */
export const esMesViejo = (periodo, hoy) => esPeriodo(periodo) && esIso(hoy) && periodo < sumarMeses(hoy.slice(0, 7), -1);

/**
 * Los datos de un acta subida SIN Excel completo (COMULSA siempre; el ingeniero suministrado de APPLUS; CDM, TYS o Moto
 * con «+N»; o solo el Word), desde el formulario: {datos, avisos, bloqueos}. Las matrículas quedan con `items: []`; «sin
 * equipo» da `equipos: []`. Nunca se inventa un ítem con el total.
 * @param {{generador, tipo?, detalle?, servicioDesde, servicioHasta, periodo?, fechaActa, nombre, totalCentavos, matriculas?: string|string[], sinEquipo?: boolean}} f
 */
export function datosSinExcel(f = {}) {
  const avisos = []; const bloqueos = [];
  const a = aliadoPorId(f.generador);
  if (!a || a.coleccion !== 'aliados') return { datos: null, avisos, bloqueos: ['Elija el aliado del acta.'] };
  const tipo = a.tipos.length === 1 ? a.tipos[0] : f.tipo;
  if (!a.tipos.includes(tipo)) bloqueos.push('Elija el tipo del acta (' + a.tipos.join(' o ') + ').');
  const desde = texto(f.servicioDesde); const hasta = texto(f.servicioHasta);
  if (!esIso(desde) || !esIso(hasta)) bloqueos.push('Escriba las fechas del servicio (desde y hasta).');
  else if (desde > hasta) bloqueos.push('La fecha del servicio termina antes de empezar.');
  const periodo = esPeriodo(f.periodo) ? f.periodo : periodoPropuesto(a.id, tipo, desde, hasta);
  if (esIso(desde) && esIso(hasta) && periodo !== desde.slice(0, 7) && periodo !== hasta.slice(0, 7)) bloqueos.push('El mes del acta debe ser el del inicio o el del fin del servicio.');
  if (!esIso(f.fechaActa)) bloqueos.push('Escriba la fecha del acta.');
  if (!Number.isSafeInteger(f.totalCentavos) || f.totalCentavos < 0) bloqueos.push('Escriba el total del acta.');
  const nombre = recortar(f.nombre, TOPES_ALIADO.texto);
  if (!nombre) bloqueos.push('Escriba el nombre del acta.');
  const lista = Array.isArray(f.matriculas) ? f.matriculas : texto(f.matriculas).split(/[\n,;]+/);
  const vistas = new Set();
  const equipos = [];
  for (const m of lista) {
    const mat = recortar(m, TOPES_ALIADO.texto);
    if (!mat || vistas.has(codigo(mat))) continue;
    vistas.add(codigo(mat));
    equipos.push({ matricula: mat, ot: '', items: [] });
  }
  if (f.sinEquipo) { if (equipos.length) avisos.push('Marcó «sin equipo»: no se guardan las matrículas escritas.'); equipos.length = 0; }
  else if (!equipos.length) bloqueos.push('Escriba las matrículas o marque «sin equipo».');
  if (equipos.length > TOPES_ALIADO.equipos) bloqueos.push('Son ' + equipos.length + ' equipos: el tope es ' + TOPES_ALIADO.equipos + '.');
  const datos = {
    generador: a.id, tipo, detalle: recortar(f.detalle, TOPES_ALIADO.detalle), periodo, servicioDesde: desde, servicioHasta: hasta,
    fechaActa: texto(f.fechaActa), nombre, equipos, totalCentavos: f.totalCentavos
  };
  return { datos: bloqueos.length ? null : datos, borrador: datos, avisos, bloqueos };
}
