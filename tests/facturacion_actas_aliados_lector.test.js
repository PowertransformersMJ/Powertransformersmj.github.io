// Facturación · Actas por mes de los aliados (99 §245): lo que se LEE (domain/facturacion_actas_aliados_lector.js) — la
// hoja «Resumen Acta» de los aliados en sus 4 formas (la 4.ª, 99 §246), los datos de una generación desde el payload, las revisiones del
// dinero y del mes (a–f), el total del Word, el emparejado de la subida y el formulario sin Excel. Datos INVENTADOS: los
// .xlsx se arman aquí con SheetJS con la MISMA forma que generateXLSX de cada programa (filas clave/valor, tabla de
// ítems y TOTAL), con matrículas, OT, valores y fechas ficticios.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import * as L from '../assets/js/domain/facturacion_actas_aliados_lector.js';
import { totalCentavosDe, idActaAliado, documentoAliado } from '../assets/js/domain/facturacion_actas_aliados.js';
import { leerHojaXlsx, TOPES_ACTA } from '../assets/js/domain/facturacion_actas.js';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const leer = (...p) => readFileSync(join(RAIZ, ...p), 'utf8');
const inflar = (d) => new Uint8Array(inflateRawSync(d));

const EQ = [
  { matricula: 'MAT-UNO', ot: '1001', items: [{ id: 1, qty: 1.46, precio: 1000.6 }, { id: 2, qty: 1, precio: 500 }] },
  { matricula: 'MAT-DOS', ot: '1002', items: [{ id: 3, qty: 2, precio: 250 }] }
];
const libro = (aoa) => { const ws = XLSX.utils.aoa_to_sheet(aoa); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Resumen Acta'); return { ws, wb }; };
const bytesDe = (wb) => new Uint8Array(XLSX.write(wb, { bookType: 'xlsx', type: 'array' }));

/** Forma (1): UN equipo (CDM G1, TYS, Moto, APPLUS de un trafo): la matrícula y la OT en filas de arriba; sin columna Matrícula. */
function xlsxUnEquipo({ contrato = '4124000154 G1', periodo = '2031-04', servicio = '01/04/2031 - 15/04/2031', fechaActa = '20/04/2031', detalle = 'Tipo ficticio', filaDetalle = 'Tipo de mantenimiento', eq = EQ[0], ot = Number(eq.ot) } = {}) {
  const meta = [['Acta de Conciliación FICTICIA – Contrato ' + contrato, ''], ['', ''], ['Matrícula', eq.matricula], ['Subestación', 'SUB FICTICIA'], ['Zona', 'ZONA FICTICIA'],
    ['OT', ot], ['Fecha del acta', fechaActa], ['Fecha del servicio', servicio], ['Periodo (YYYY-MM)', periodo], [filaDetalle, detalle], ['Contrato', contrato], ['', ''], ['Alcance', 'ALCANCE FICTICIO']];
  const aoa = [...meta, ['', ''], ['ItemID', 'Descripción', 'Unidad', 'Cantidad', 'Precio Unitario (COP)', 'Subtotal (COP)', 'OT']];
  const primera = aoa.length + 1;
  for (const it of eq.items) aoa.push([it.id, 'Ítem ficticio', 'Und', it.qty, it.precio, null, ot]);
  const ultima = aoa.length;
  aoa.push(['', '', '', '', 'TOTAL', null, '']);
  const { ws, wb } = libro(aoa);
  for (let r = primera; r <= ultima; r++) ws[XLSX.utils.encode_cell({ r: r - 1, c: 5 })] = { t: 'n', f: `E${r}*D${r}` };
  ws[XLSX.utils.encode_cell({ r: ultima, c: 5 })] = { t: 'n', f: `SUM(F${primera}:F${ultima})` };
  return bytesDe(wb);
}
/** Forma (2): APPLUS con varios equipos: «Tipo de acta» dos veces, la tabla empieza por Matrícula y Subestación. */
function xlsxApplusVarios({ tipo = 'Applus Brigada de Mantenimiento', periodo = '2031-05', servicio = '26/04/2031 - 22/05/2031', contrato = '4124000150', equipos = EQ } = {}) {
  const meta = [['Acta FICTICIA – ' + tipo, ''], ['', ''], ['Tipo de acta', tipo + ' (multi-transformador)'], ['Cantidad de transformadores', equipos.length],
    ['Fecha del acta', '25/05/2031'], ['Fecha del servicio', servicio], ['Periodo (YYYY-MM)', periodo], ['Tipo de acta', tipo], ['Contrato', contrato], ['', ''], ['Alcance', 'ALCANCE FICTICIO']];
  const aoa = [...meta, ['', ''], ['Matrícula', 'Subestación', 'ItemID', 'Descripción', 'Unidad', 'Cantidad', 'Precio Unitario (COP)', 'Subtotal (COP)', 'OT']];
  for (const e of equipos) for (const it of e.items) aoa.push([e.matricula, 'SUB FICTICIA', it.id, 'Ítem ficticio', 'Und', it.qty, it.precio, null, Number(e.ot)]);
  aoa.push(['', '', '', '', '', '', 'TOTAL', null, '']);
  return bytesDe(libro(aoa).wb);
}
/**
 * Forma (4), 99 §246: CDM G1, TYS o Moto con VARIOS equipos: las columnas de un equipo y, después, Matrícula, Subestación,
 * Municipio y Cód. Municipio; el subtotal ESCRITO con la cuenta de su Word (`subtotal`) y el TOTAL =SUM con su valor.
 */
function xlsxVariosCdm({ contrato = '4124000154 G1', periodo = '2031-04', servicio = '01/04/2031 - 15/04/2031', equipos = EQ, subtotal = (it) => Math.round(it.precio * it.qty) } = {}) {
  const meta = [['Acta de Conciliación FICTICIA – Contrato ' + contrato, ''], ['', ''], ['Cantidad de transformadores', equipos.length], ['Zona', 'ZONA FICTICIA'],
    ['Departamento', 'DEPTO FICTICIO'], ['Fecha del acta', '20/04/2031'], ['Fecha del servicio', servicio], ['Periodo (YYYY-MM)', periodo],
    ['Tipo de mantenimiento', 'Tipo ficticio'], ['Contrato', contrato], ['Proveedor', 'PROVEEDOR FICTICIO'], ['', ''], ['Alcance', 'ALCANCE FICTICIO']];
  const aoa = [...meta, ['', ''], ['ItemID', 'Descripción', 'Unidad', 'Cantidad', 'Precio Unitario (COP)', 'Subtotal (COP)', 'OT', 'Matrícula', 'Subestación', 'Municipio', 'Cód. Municipio']];
  const primera = aoa.length + 1;
  let total = 0;
  for (const e of equipos) for (const it of e.items) { const sub = subtotal(it); total += sub; aoa.push([it.id, 'Ítem ficticio', 'Und', it.qty, it.precio, sub, Number(e.ot), e.matricula, 'SUB FICTICIA', 'MUNICIPIO FICTICIO', 99999]); }
  const ultima = aoa.length;
  aoa.push(['', '', '', '', 'TOTAL', null, '', '', '', '', '']);
  const { ws, wb } = libro(aoa);
  ws[XLSX.utils.encode_cell({ r: ultima, c: 5 })] = { t: 'n', v: total, f: `SUM(F${primera}:F${ultima})` };
  return bytesDe(wb);
}
/** Forma (3): PLS-RCO: «Fecha de entrega» con raya «–», «Periodo (AAAA-MM)», OT «PENDIENTE» y el TOTAL con su valor guardado. */
function xlsxPls({ totalCents, periodo = '2031-06', entrega = '03/06/2031 – 20/06/2031', contrato = '4125000143', equipos = [{ ...EQ[0], ot: 'PENDIENTE' }, EQ[1]] } = {}) {
  const aoa = [['Acta FICTICIA PLS-RCO – Contrato ' + contrato], [], ['Contrato', contrato], ['Orden de pedido', 'PENDIENTE'], ['Fecha de entrega', entrega],
    ['Fecha del acta', '25/06/2031'], ['Periodo (AAAA-MM)', periodo], ['Nº transformadores', equipos.length], ['Alcance (final)', 'ALCANCE FICTICIO'], [],
    ['Matrícula', 'Subestación', 'OT', 'ItemID', 'Descripción', 'Unidad', 'Cantidad', 'Precio Unitario (COP)', 'Subtotal (COP)']];
  const primera = aoa.length + 1; const subs = [];
  for (const e of equipos) for (const it of e.items) { aoa.push([e.matricula, 'SUB FICTICIA', e.ot, it.id, 'Ítem ficticio', 'UND', it.qty, Math.round(it.precio * 100) / 100, null]); subs.push(Math.round(Math.round(it.precio * 100) * it.qty)); }
  const ultima = aoa.length;
  aoa.push(['', '', '', '', '', '', '', 'TOTAL', null]);
  const { ws, wb } = libro(aoa);
  for (let r = primera; r <= ultima; r++) ws[`I${r}`] = { t: 'n', f: `ROUND(H${r}*G${r},2)`, v: subs[r - primera] / 100 };
  ws[`I${ultima + 1}`] = { t: 'n', f: `SUM(I${primera}:I${ultima})`, v: (totalCents ?? subs.reduce((a, b) => a + b, 0)) / 100 };
  return bytesDe(wb);
}
const resumenDe = async (bytes) => L.leerResumenAliado((await leerHojaXlsx(bytes, { inflar })).celdas);
async function docxFicticio(texto = 'word ficticio') {
  const z = new JSZip();
  z.file('word/document.xml', '<w:document><w:body>' + texto + '</w:body></w:document>');
  return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
/** Lo que devolvería generateDocx de cada programa con estos equipos (su misma regla). */
const totalApplus = (eqs) => eqs.reduce((s, t) => s + t.items.reduce((s2, it) => s2 + Math.round(it.precio) * Number(it.qty), 0), 0);
const totalCdm = (eqs) => eqs.reduce((s, t) => s + t.items.reduce((s2, it) => s2 + Math.round(it.precio * Number(it.qty)), 0), 0);
const totalPls = (eqs) => eqs.reduce((s, t) => s + t.items.reduce((s2, it) => s2 + Math.round(Math.round(it.precio * 100) * L.cantidadDe(it.qty)), 0), 0);

describe('la hoja «Resumen Acta» de los aliados, en sus 4 formas', () => {
  test('(1) un equipo: la matrícula y la OT de las filas de arriba; el contrato «… G1» da sus 10 cifras', async () => {
    const r = await resumenDe(xlsxUnEquipo());
    assert.deepEqual(r.errores, []);
    assert.equal(r.conColumnaMatricula, false);
    assert.deepEqual(r.equipos, [{ matricula: 'MAT-UNO', ot: '1001', items: [{ id: 1, cantidad: 1.46, precio: 1000.6 }, { id: 2, cantidad: 1, precio: 500 }] }]);
    assert.equal(r.totalGuardado, null, 'el subtotal y el TOTAL son fórmulas sin valor guardado');
    assert.equal(L.contratoDeCelda('4124000154 G1'), '4124000154');
    assert.equal(L.contratoDeCelda('41240001541'), '', 'once cifras seguidas no son un contrato');
  });
  test('la OT «NaN» (Number de un texto) o vacía pasa a texto vacío', async () => {
    const r = await resumenDe(xlsxUnEquipo({ ot: Number('PENDIENTE') }));
    assert.equal(r.equipos[0].ot, '');
    const s = await resumenDe(xlsxUnEquipo({ ot: '' }));
    assert.equal(s.equipos[0].ot, '');
  });
  test('(2) APPLUS con varios equipos: la cabecera con ItemID en otra columna, la columna Matrícula y el primer «Tipo de acta»', async () => {
    const r = await resumenDe(xlsxApplusVarios());
    assert.deepEqual(r.errores, []);
    assert.equal(r.conColumnaMatricula, true);
    assert.deepEqual(r.equipos.map((e) => [e.matricula, e.ot, e.items.length]), [['MAT-UNO', '1001', 2], ['MAT-DOS', '1002', 1]]);
  });
  test('(3) PLS-RCO: «Fecha de entrega –», la OT «PENDIENTE» como texto y el TOTAL guardado', async () => {
    const r = await resumenDe(xlsxPls());
    assert.deepEqual(r.errores, []);
    assert.equal(r.equipos[0].ot, 'PENDIENTE');
    assert.equal(Math.round(r.totalGuardado * 100), totalPls(EQ));
  });
  test('(4) CDM, TYS o Moto con varios equipos (99 §246): la columna Matrícula después de la OT y el TOTAL guardado', async () => {
    const r = await resumenDe(xlsxVariosCdm());
    assert.deepEqual(r.errores, []);
    assert.equal(r.conColumnaMatricula, true);
    assert.deepEqual(r.equipos, [
      { matricula: 'MAT-UNO', ot: '1001', items: [{ id: 1, cantidad: 1.46, precio: 1000.6 }, { id: 2, cantidad: 1, precio: 500 }] },
      { matricula: 'MAT-DOS', ot: '1002', items: [{ id: 3, cantidad: 2, precio: 250 }] }
    ]);
    assert.equal(r.totalGuardado, totalCdm(EQ));
    assert.equal(totalCentavosDe('cdm-g1', r.equipos), totalCdm(EQ) * 100);
  });
  test('sin la tabla de ítems o sin matrícula: errores en palabras', () => {
    assert.match(L.leerResumenAliado(new Map([[1, new Map([[1, 'Contrato'], [2, 'x']])]])).errores[0], /ItemID/);
    const sinMat = new Map([[1, new Map([[1, 'ItemID'], [2, 'Cantidad'], [3, 'Precio Unitario']])], [2, new Map([[1, 1], [2, 1], [3, 1]])]]);
    assert.match(L.leerResumenAliado(sinMat).errores[0], /Matrícula/);
  });
});

describe('captura: los datos de una generación (del payload y del Excel) y las revisiones (a)–(f)', () => {
  const nombreCdm = 'Acta_MAT-UNO_2031-04';
  const payloadCdm = { periodoStr: '2031-04', trafosFacturados: [EQ[0]], fechaActaDDMMYYYY: '20/04/2031', fechaServicioDDMMYYYY: '01/04/2031 - 15/04/2031' };
  async function caso({ generador = 'cdm-g1', payload = payloadCdm, docx, xlsx = xlsxUnEquipo(), nombre = nombreCdm, textoWord } = {}) {
    const resumen = await resumenDe(xlsx);
    const r = L.datosDeGeneracion({ generador, payload, docx, resumen, nombre });
    const v = L.revisarGeneracion({ generador, datos: r.datos || r.borrador, docx, resumen, nombre, textoWord });
    return { ...r, rev: v, resumen };
  }
  test('CDM G1 (un equipo): los equipos del PAYLOAD, el servicio, el mes y el detalle del Excel; el total del Word × 100; pasa (a)–(e)', async () => {
    const r = await caso({ docx: { total: totalCdm([EQ[0]]) } });
    assert.deepEqual(r.bloqueos, []);
    assert.deepEqual(r.rev.bloqueos, []);
    assert.deepEqual(r.datos, {
      generador: 'cdm-g1', tipo: 'ACTA', detalle: 'Tipo ficticio', periodo: '2031-04', servicioDesde: '2031-04-01', servicioHasta: '2031-04-15', fechaActa: '2031-04-20',
      nombre: nombreCdm, equipos: [{ matricula: 'MAT-UNO', ot: '1001', items: [{ id: 1, cantidad: 1.46, precio: 1000.6 }, { id: 2, cantidad: 1, precio: 500 }] }], totalCentavos: totalCdm([EQ[0]]) * 100
    });
    // Y se puede guardar tal cual (la forma de la regla).
    const d = documentoAliado(r.datos, { archivos: { docx: { huella: 'a'.repeat(64), bytes: 10, partes: 1 }, xlsx: { huella: 'b'.repeat(64), bytes: 10, partes: 1 } }, estado: 'preparada', origen: 'generar', quien: { uid: 'u', nombre: '' }, ts: 1 });
    assert.equal(d.totalCentavos, r.datos.totalCentavos);
    assert.match(await idActaAliado(r.datos), /^[0-9a-f]{64}$/);
  });
  test('CDM con VARIOS equipos: el Excel trae solo el primero, pero se guardan TODOS los del payload', async () => {
    const r = await caso({ payload: { ...payloadCdm, trafosFacturados: EQ }, docx: { total: totalCdm(EQ) }, nombre: 'Acta_MAT-UNO+1_2031-04' });
    assert.deepEqual(r.rev.bloqueos, []);
    assert.equal(r.datos.equipos.length, 2);
    assert.equal(r.datos.totalCentavos, totalCdm(EQ) * 100);
  });
  test('CDM con VARIOS equipos y el Excel de 99 §246 (todos los equipos): pasa (a)–(e); la primera matrícula sale de la columna', async () => {
    const r = await caso({ payload: { ...payloadCdm, trafosFacturados: EQ }, docx: { total: totalCdm(EQ) }, xlsx: xlsxVariosCdm(), nombre: 'Acta_MAT-UNO+1_2031-04' });
    assert.deepEqual(r.bloqueos, []);
    assert.deepEqual(r.rev.bloqueos, []);
    assert.deepEqual([r.datos.equipos.length, r.datos.totalCentavos, r.datos.detalle], [2, totalCdm(EQ) * 100, 'Tipo ficticio']);
    const otra = await caso({ payload: { ...payloadCdm, trafosFacturados: [EQ[1], EQ[0]] }, docx: { total: totalCdm(EQ) }, xlsx: xlsxVariosCdm(), nombre: 'Acta_MAT-DOS+1_2031-04' });
    assert.ok(otra.rev.bloqueos.some((b) => /primer equipo del Excel \(MAT-UNO\)/.test(b)), otra.rev.bloqueos.join(' | '));
  });
  test('APPLUS Brigada con cantidad 1,46: el total es Math.round(Σ) × 100 y el mes es el del FIN del servicio', async () => {
    const payload = { tipoActa: 'brigada', periodoStr: '2031-05', trafosFacturados: EQ };
    const r = await caso({ generador: 'applus', payload, docx: { total: totalApplus(EQ) }, xlsx: xlsxApplusVarios(), nombre: 'Acta_Applus_Brigada_MAT-UNO+1_2031-05' });
    assert.deepEqual(r.rev.bloqueos, []);
    assert.equal(r.datos.tipo, 'BRIGADA');
    assert.equal(r.datos.detalle, 'Applus Brigada de Mantenimiento');
    assert.notEqual(totalApplus(EQ) % 1, 0, 'el ejemplo da fracción');
    assert.equal(r.datos.totalCentavos, Math.round(totalApplus(EQ)) * 100);
    assert.equal(r.datos.totalCentavos, totalCentavosDe('applus', r.datos.equipos));
    // APPLUS Pruebas: el mes es el del INICIO.
    const p = await caso({ generador: 'applus', payload: { ...payload, tipoActa: 'pruebas', periodoStr: '2031-04' }, docx: { total: totalApplus(EQ) }, xlsx: xlsxApplusVarios({ tipo: 'Applus Pruebas Eléctricas', periodo: '2031-04' }), nombre: 'Acta_Applus_Pruebas_MAT-UNO+1_2031-04' });
    assert.deepEqual(p.rev.bloqueos, []);
    assert.equal(p.datos.tipo, 'PRUEBAS');
  });
  test('PLS-RCO: los equipos de payload.trafos (cantidades con coma), el total en centavos y el TOTAL guardado del Excel', async () => {
    const trafos = [{ ...EQ[0], ot: 'PENDIENTE', items: [{ id: 1, qty: '1,5', precio: 1000.55 }] }, EQ[1]];
    const tc = totalPls(trafos);
    const r = await caso({ generador: 'pls-rco', payload: { trafos, fechaActaISO: '2031-06-25', fechaEntregaInicioISO: '2031-06-03', fechaEntregaFinISO: '2031-06-20' }, docx: { totalCents: tc }, xlsx: xlsxPls({ equipos: trafos }), nombre: 'Acta_PLSRCO_MAT-UNO+1_2031-06' });
    assert.deepEqual(r.rev.bloqueos, []);
    assert.equal(r.datos.totalCentavos, tc);
    assert.notEqual(tc % 100, 0, 'con centavos');
    assert.deepEqual(r.datos.equipos[0], { matricula: 'MAT-UNO', ot: 'PENDIENTE', items: [{ id: 1, cantidad: 1.5, precio: 1000.55 }] });
    assert.equal(r.datos.detalle, '');
    // (a) el TOTAL guardado del Excel distinto: bloquea.
    const mal = await caso({ generador: 'pls-rco', payload: { trafos }, docx: { totalCents: tc }, xlsx: xlsxPls({ equipos: trafos, totalCents: tc + 1 }), nombre: 'Acta_PLSRCO_MAT-UNO+1_2031-06' });
    assert.ok(mal.rev.bloqueos.some((b) => /TOTAL del Excel/.test(b)), mal.rev.bloqueos.join(' | '));
  });
  test('(a) el total del Word no cuadra con los equipos: NO se guarda', async () => {
    const r = await caso({ docx: { total: totalCdm([EQ[0]]) + 1 } });
    assert.ok(r.rev.bloqueos.some((b) => /no cuadra con el del Word/.test(b)), r.rev.bloqueos.join(' | '));
  });
  test('(b) el mes del Excel distinto del nombre, o que no es el del inicio del servicio: NO se guarda', async () => {
    const r = await caso({ docx: { total: totalCdm([EQ[0]]) }, nombre: 'Acta_MAT-UNO_2031-05' });
    assert.ok(r.rev.bloqueos.some((b) => /no es el del nombre/.test(b)), r.rev.bloqueos.join(' | '));
    const s = await caso({ docx: { total: totalCdm([EQ[0]]) }, xlsx: xlsxUnEquipo({ servicio: '01/03/2031 - 15/04/2031' }) });
    assert.ok(s.rev.bloqueos.some((b) => /del inicio del servicio/.test(b)), s.rev.bloqueos.join(' | '));
  });
  test('(c) el contrato de otro aliado y (d) otra primera matrícula: NO se guarda', async () => {
    const r = await caso({ docx: { total: totalCdm([EQ[0]]) }, xlsx: xlsxUnEquipo({ contrato: '4124000155 G2' }) });
    assert.ok(r.rev.bloqueos.some((b) => /no es el de CDM G1/.test(b)), r.rev.bloqueos.join(' | '));
    const s = await caso({ docx: { total: totalCdm([EQ[0]]) }, xlsx: xlsxUnEquipo({ eq: { ...EQ[0], matricula: 'MAT-OTRA' } }) });
    assert.ok(s.rev.bloqueos.some((b) => /primer equipo del Excel/.test(b)), s.rev.bloqueos.join(' | '));
  });
  test('(e) los topes: 151 equipos, 41 ítems, un Word de más de 4 partes', async () => {
    const muchos = Array.from({ length: 151 }, (_, i) => ({ matricula: i ? 'MAT-' + i : 'MAT-UNO', ot: '', items: [{ id: 1, qty: 1, precio: 1 }] }));
    const r = await caso({ payload: { ...payloadCdm, trafosFacturados: muchos }, docx: { total: 151 } });
    assert.ok(r.rev.bloqueos.some((b) => /151 equipos/.test(b)), r.rev.bloqueos.join(' | '));
    const items = [{ ...EQ[0], items: Array.from({ length: 41 }, () => ({ id: 1, qty: 1, precio: 1 })) }];
    const s = await caso({ payload: { ...payloadCdm, trafosFacturados: items }, docx: { total: 41 } });
    assert.ok(s.rev.bloqueos.some((b) => /41 ítems/.test(b)), s.rev.bloqueos.join(' | '));
    const resumen = await resumenDe(xlsxUnEquipo());
    const d = L.datosDeGeneracion({ generador: 'cdm-g1', payload: payloadCdm, docx: { total: totalCdm([EQ[0]]) }, resumen, nombre: nombreCdm }).datos;
    const w = L.revisarGeneracion({ generador: 'cdm-g1', datos: d, docx: { total: totalCdm([EQ[0]]) }, resumen, nombre: nombreCdm, bytes: { docx: 4 * TOPES_ACTA.parte + 1, xlsx: 100 } });
    assert.ok(w.bloqueos.some((b) => /3,5 MB/.test(b)), w.bloqueos.join(' | '));
  });
  test('(f) el «Total facturado» del Word distinto solo AVISA; sin él, también solo avisa', async () => {
    const t = totalCdm([EQ[0]]);
    const ok = await caso({ docx: { total: t }, textoWord: '<w:t>Total facturado mes de abril de 2031   $ ' + String(t).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ' SIN IVA</w:t>' });
    assert.deepEqual([ok.rev.bloqueos, ok.rev.avisos], [[], []]);
    const otro = await caso({ docx: { total: t }, textoWord: '<w:t>Total, facturado mes de abril de 2031</w:t><w:t>$ 9.999 SIN IVA</w:t>' });
    assert.deepEqual(otro.rev.bloqueos, []);
    assert.match(otro.rev.avisos.join(' '), /El Word dice \$ 9\.999/);
    const sin = await caso({ docx: { total: t }, textoWord: '<w:t>sin rótulo</w:t>' });
    assert.deepEqual(sin.rev.bloqueos, []);
    assert.match(sin.rev.avisos.join(' '), /No se pudo leer un solo «Total facturado»/);
  });
  test('sin Excel legible o sin total del generador: no hay datos (bloqueo en palabras)', async () => {
    const r = L.datosDeGeneracion({ generador: 'cdm-g1', payload: payloadCdm, docx: {}, resumen: L.leerResumenAliado(new Map()), nombre: nombreCdm });
    assert.equal(r.datos, null);
    assert.ok(r.bloqueos.some((b) => /Excel/.test(b)) && r.bloqueos.some((b) => /total del Word/.test(b)), r.bloqueos.join(' | '));
    assert.match(L.datosDeGeneracion({ generador: 'aceite-cidet-cdm' }).bloqueos[0], /no guarda/);
  });
});

describe('el Word: su texto y su total', () => {
  test('totalDelWord: con el rótulo (y centavos, como PLS-RCO); sin él, null', () => {
    assert.deepEqual(L.totalDelWord('<w:t>Total, facturado mes noviembre de 2031 $ 1.234.567 SIN IVA</w:t>'), { centavos: 123456700 });
    assert.deepEqual(L.totalDelWord('<w:p><w:t>TOTAL FACTURADO</w:t></w:p><w:p><w:t>$ 1.234,5</w:t></w:p>'), { centavos: 123450 });
    assert.deepEqual(L.totalDelWord('<w:t>Total facturado $1234</w:t>'), { centavos: 123400 });
    assert.equal(L.totalDelWord('<w:t>Valor $ 1.000</w:t>'), null);
    assert.equal(L.totalDelWord(''), null);
  });
  test('totalDelWord (1.ª revisión de 99 §245): la tabla repite el monto a los dos lados de «SIN IVA»; si no son el mismo, null (él lo escribe)', () => {
    const fila = (a, b) => '<w:tc><w:p><w:r><w:t>Total, facturado mes de abril de 2031</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>$ ' + a
      + '</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>SIN IVA</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>$ ' + b + '</w:t></w:r></w:p></w:tc>'
      + '<w:p><w:r><w:t>Valores responsables: $ 5.000</w:t></w:r></w:p>';
    assert.deepEqual(L.totalDelWord(fila('9.641.630,04', '9.641.630,04')), { centavos: 964163004 }, 'los dos iguales (152 de 153 Word reales)');
    assert.equal(L.totalDelWord(fila('14.508.749,02', '9.641.630,04')), null, 'distintos (1 de 153): antes leía el primero');
    assert.deepEqual(L.totalDelWord('<w:t>Total facturado $ 1.000 y luego $ 2.000</w:t>'), null, 'sin «SIN IVA», dos montos distintos cerca: null');
  });
  test('textoDelWord y huellaTextoWord: el texto que se ve, sin los w14:paraId que el programa cambia al azar; otra fecha = otra huella', async () => {
    const word = (id, fecha) => '<w:p w14:paraId="' + id + '" w14:textId="' + id + '"><w:r><w:t xml:space="preserve">Fecha del acta: ' + fecha + '</w:t></w:r></w:p><w:p><w:r><w:t>Alcance &amp; firma</w:t></w:r></w:p>';
    assert.equal(L.textoDelWord(word('1A2B3C4D', '20/04/2031')), 'Fecha del acta: 20/04/2031 Alcance & firma');
    const h = await L.huellaTextoWord(word('1A2B3C4D', '20/04/2031'));
    assert.match(h, /^[0-9a-f]{64}$/);
    assert.equal(await L.huellaTextoWord(word('7E6F5A4B', '20/04/2031')), h, 'volver a Generar sin cambios: la MISMA huella');
    assert.notEqual(await L.huellaTextoWord(word('1A2B3C4D', '21/04/2031')), h, 'otra fecha del acta: otra huella');
    assert.equal(await L.huellaTextoWord(''), '');
    // Con la huella como sufijo, el id cambia con el texto y no con las marcas al azar.
    const dd = { generador: 'cdm-g1', tipo: 'ACTA', periodo: '2031-04', servicioDesde: '2031-04-01', servicioHasta: '2031-04-15', totalCentavos: 100, equipos: [] };
    assert.equal(await idActaAliado(dd, await L.huellaTextoWord(word('AAAAAAAA', 'x'))), await idActaAliado(dd, await L.huellaTextoWord(word('BBBBBBBB', 'x'))));
    assert.notEqual(await idActaAliado(dd, await L.huellaTextoWord(word('AAAAAAAA', 'x'))), await idActaAliado(dd, await L.huellaTextoWord(word('AAAAAAAA', 'y'))));
  });
  test('revisarAliadoDelWord (1.ª revisión de 99 §245): el contrato de OTRO aliado bloquea; sin el suyo, solo avisa; con el suyo, nada', () => {
    const w = (t) => '<w:p><w:r><w:t>' + t + '</w:t></w:r></w:p>';
    assert.deepEqual(L.contratosDelWord(w('Contrato 4124000150 y otra vez 4124000150; código 41240001501; número 1.234.567.890')), ['4124000150']);
    assert.deepEqual(L.revisarAliadoDelWord('applus', w('Contrato No. 4124000150')), { bloqueos: [], avisos: [] });
    const otro = L.revisarAliadoDelWord('applus', w('Contrato No. 4124000154 G1'));
    assert.equal(otro.bloqueos.length, 1);
    assert.match(otro.bloqueos[0], /contrato 4124000154 \(CDM G1\), no del de APPLUS \(4124000150\)/);
    // Una plantilla vieja con un contrato que no es de ningún aliado, o sin contrato: solo se avisa.
    for (const t of ['Contrato No. 4123000999', 'sin número']) {
      const r = L.revisarAliadoDelWord('moto', w(t));
      assert.deepEqual(r.bloqueos, [], t);
      assert.match(r.avisos.join(' '), /no trae el número de contrato de Mototransportamos \(4125000067\)/, t);
    }
    assert.deepEqual(L.revisarAliadoDelWord('comulsa', w('Contrato 4126000107')), { bloqueos: [], avisos: [] });
    assert.deepEqual(L.revisarAliadoDelWord('comulsa', ''), { bloqueos: [], avisos: [] }, 'sin Word legible no dice nada (ya lo bloquea «no es un .docx válido»)');
  });
  test('xmlDelWord lee word/document.xml de un .docx (comprimido), y da "" si no es un Word', async () => {
    const x = await L.xmlDelWord(await docxFicticio('<w:t>Total facturado $ 7</w:t>'), { inflar });
    assert.deepEqual(L.totalDelWord(x), { centavos: 700 });
    assert.equal(await L.xmlDelWord(new Uint8Array([1, 2, 3]), { inflar }), '');
  });
});

describe('subida a mano', () => {
  const b = (n) => new Uint8Array([0x50, 0x4b, 0x03, 0x04, n]);
  test('emparejarSubida quita «Resumen_» y « (2)», no distingue mayúsculas y salta ~$, .DS_Store y lo que no es Word ni Excel', () => {
    const r = L.emparejarSubida([
      { nombre: 'Acta_MAT-UNO_2031-04.docx', bytes: b(1) }, { nombre: 'Resumen_Acta_MAT-UNO_2031-04 (2).xlsx', bytes: b(2) },
      { nombre: 'ACTA FICTICIA COMULSA.docx', bytes: b(3) }, { nombre: '~$Acta_MAT-UNO_2031-04.docx', bytes: b(4) }, { nombre: '.DS_Store', bytes: b(5) },
      { nombre: 'soporte.pdf', bytes: b(6) }, { nombre: 'acta_mat-uno_2031-04.docx', bytes: b(7) }
    ]);
    assert.deepEqual(r.pares.map((p) => [p.nombre, !!p.docx, !!p.xlsx, p.repetidos]), [['ACTA FICTICIA COMULSA', true, false, []], ['Acta_MAT-UNO_2031-04', true, true, ['docx']]]);
    assert.deepEqual(r.ignorados.map((x) => x.nombre), ['soporte.pdf']);
    assert.equal(L.baseSubida('Resumen_Acta_X_2031-04 (3).xlsx'), 'Acta_X_2031-04');
    assert.equal(L.periodoDelNombre('Resumen_Acta_X+2_2031-04 (3).xlsx'), '2031-04');
    assert.equal(L.nombreConVarios('Acta_X+2_2031-04.docx'), true);
    assert.equal(L.nombreConVarios('Acta_X_2031-04.docx'), false);
  });
  test('con Excel completo: equipos, servicio, mes y total del Excel; contrato de otro aliado o total distinto del Word BLOQUEAN; CDM con «+N» pide el formulario', async () => {
    const ok = L.datosDeSubida({ generador: 'applus', resumen: await resumenDe(xlsxApplusVarios()), nombre: 'Acta_Applus_Brigada_MAT-UNO+1_2031-05.docx', totalWord: { centavos: Math.round(totalApplus(EQ)) * 100 } });
    assert.deepEqual(ok.bloqueos, []);
    assert.deepEqual([ok.datos.tipo, ok.datos.periodo, ok.datos.servicioHasta, ok.datos.equipos.length, ok.datos.totalCentavos], ['BRIGADA', '2031-05', '2031-05-22', 2, Math.round(totalApplus(EQ)) * 100]);
    const otro = L.datosDeSubida({ generador: 'cdm-g1', resumen: await resumenDe(xlsxUnEquipo({ contrato: '4125000067' })), nombre: 'Acta_MAT-UNO_2031-04.xlsx' });
    assert.ok(otro.bloqueos.some((x) => /no del de CDM G1/.test(x)), otro.bloqueos.join(' | '));
    const word = L.datosDeSubida({ generador: 'cdm-g1', resumen: await resumenDe(xlsxUnEquipo()), nombre: 'Acta_MAT-UNO_2031-04.xlsx', totalWord: { centavos: 1 } });
    assert.ok(word.bloqueos.some((x) => /no es el del Word/.test(x)), word.bloqueos.join(' | '));
    const varios = L.datosDeSubida({ generador: 'moto', resumen: await resumenDe(xlsxUnEquipo({ contrato: '4125000067' })), nombre: 'Acta_MAT-UNO+3_2031-04.xlsx' });
    assert.equal(varios.necesitaFormulario, true);
    const pls = L.datosDeSubida({ generador: 'pls-rco', resumen: await resumenDe(xlsxPls()), nombre: 'Acta_PLSRCO_MAT-UNO+1_2031-06.docx', totalWord: { centavos: totalPls(EQ) } });
    assert.deepEqual(pls.bloqueos, []);
    assert.equal(pls.datos.totalCentavos, totalPls(EQ));
    assert.equal(L.datosDeSubida({ generador: 'comulsa' }).necesitaFormulario, true);
  });
  test('99 §246: CDM, TYS o Moto con «+N» y el Excel nuevo (con la columna Matrícula) se leen del Excel; el de antes pide el formulario', async () => {
    const cdm = L.datosDeSubida({ generador: 'cdm-g1', resumen: await resumenDe(xlsxVariosCdm()), nombre: 'Acta_MAT-UNO+1_2031-04.xlsx', totalWord: { centavos: totalCdm(EQ) * 100 } });
    assert.equal(cdm.necesitaFormulario, false);
    assert.deepEqual(cdm.bloqueos, []);
    assert.deepEqual([cdm.datos.equipos.length, cdm.datos.totalCentavos, cdm.datos.periodo, cdm.datos.servicioDesde], [2, totalCdm(EQ) * 100, '2031-04', '2031-04-01']);
    const porPrecio = (it) => Math.round(it.precio) * it.qty;
    for (const [generador, contrato] of [['tys-g2', '4124000155 G2'], ['tys-g3', '4124000156 G3'], ['moto', '4125000067']]) {
      const r = L.datosDeSubida({ generador, resumen: await resumenDe(xlsxVariosCdm({ contrato, subtotal: porPrecio })), nombre: 'Acta_MAT-UNO+1_2031-04.xlsx', totalWord: { centavos: Math.round(totalApplus(EQ)) * 100 } });
      assert.deepEqual([r.necesitaFormulario, r.bloqueos, r.datos && r.datos.equipos.length], [false, [], 2], generador);
    }
    const mal = L.datosDeSubida({ generador: 'cdm-g1', resumen: await resumenDe(xlsxVariosCdm()), nombre: 'Acta_MAT-UNO+1_2031-04.xlsx', totalWord: { centavos: 1 } });
    assert.ok(mal.bloqueos.some((x) => /no es el del Word/.test(x)), mal.bloqueos.join(' | '));
    const viejo = L.datosDeSubida({ generador: 'cdm-g1', resumen: await resumenDe(xlsxUnEquipo()), nombre: 'Acta_MAT-UNO+1_2031-04.xlsx' });
    assert.equal(viejo.necesitaFormulario, true);
    assert.match(viejo.bloqueos[0], /solo el primer equipo/);
  });
  test('sin Excel (formulario): COMULSA y el ingeniero suministrado de APPLUS (BRIGADA, sin equipo); las matrículas quedan sin ítems', () => {
    const c = L.datosSinExcel({ generador: 'comulsa', servicioDesde: '2031-08-01', servicioHasta: '2031-08-31', fechaActa: '2031-09-02', nombre: 'ACTA FICTICIA', totalCentavos: 123400, matriculas: 'MAT-UNO, mat uno\nMAT-DOS' });
    assert.deepEqual(c.bloqueos, []);
    assert.deepEqual(c.datos.equipos, [{ matricula: 'MAT-UNO', ot: '', items: [] }, { matricula: 'MAT-DOS', ot: '', items: [] }]);
    assert.equal(c.datos.tipo, 'ACTA');
    assert.equal(c.datos.periodo, '2031-08');
    const s = L.datosSinExcel({ generador: 'applus', tipo: 'BRIGADA', detalle: 'Ingeniero suministrado', servicioDesde: '2031-04-26', servicioHasta: '2031-05-22', fechaActa: '2031-05-25', nombre: 'Acta suministrado', totalCentavos: 500000, sinEquipo: true });
    assert.deepEqual(s.bloqueos, []);
    assert.deepEqual([s.datos.equipos, s.datos.periodo, s.datos.detalle], [[], '2031-05', 'Ingeniero suministrado']);
    // Y se pueden guardar como subida (Excel opcional, sin equipos).
    assert.equal(documentoAliado(s.datos, { archivos: { docx: { huella: 'a'.repeat(64), bytes: 10, partes: 1 } }, estado: 'aprobada', origen: 'subida', quien: { uid: 'u', nombre: '' }, ts: 1 }).equipos.length, 0);
    const mal = L.datosSinExcel({ generador: 'applus', servicioDesde: '2031-05-22', servicioHasta: '2031-04-26', periodo: '2031-07', nombre: '' });
    assert.equal(mal.datos, null);
    for (const re of [/tipo/, /termina antes/, /fecha del acta/, /total/, /nombre/, /matrículas/]) assert.ok(mal.bloqueos.some((x) => re.test(x)), String(re) + ' ' + mal.bloqueos.join(' | '));
    assert.match(L.datosSinExcel({ generador: 'aceite-cidet-cdm' }).bloqueos[0], /Elija el aliado/);
    assert.equal(L.periodoPropuesto('applus', 'PRUEBAS', '2031-04-26', '2031-05-22'), '2031-04');
    assert.equal(L.esMesViejo('2031-01', '2031-04-10'), true);
    assert.equal(L.esMesViejo('2031-03', '2031-04-10'), false);
  });
});

describe('los perfiles de captura son los de los programas publicados (assets/facturacion/<id>/app.jsx)', () => {
  test('cada programa arma su payload con la clave de equipos del perfil y su generateDocx devuelve el total que lee el perfil', () => {
    for (const [id, p] of Object.entries(L.PERFILES_CAPTURA)) {
      const js = leer('assets', 'facturacion', id, 'app.jsx');
      assert.match(js, new RegExp('\\b' + p.equipos + '\\b'), id + ': payload.' + p.equipos);
      if (p.total === 'total') assert.match(js, /return \{ blob: outBlob, total \};/, id);
      else assert.match(js, /return \{ blob, totalCents: contenido\.totalCents/, id);
      assert.match(js, new RegExp(p.filaServicio === 'fecha de entrega' ? "\\['Fecha de entrega'" : "\\['Fecha del servicio'"), id);
      if (p.filaDetalle) assert.match(js, new RegExp("\\['" + p.filaDetalle.charAt(0).toUpperCase() + p.filaDetalle.slice(1)), id);
      assert.match(js, /'Periodo \((YYYY|AAAA)-MM\)'/, id);
    }
    assert.match(leer('assets', 'facturacion', 'applus', 'app.jsx'), /tipoActa === 'pruebas'/);
    assert.deepEqual(Object.keys(L.PERFILES_CAPTURA).sort(), ['applus', 'cdm-g1', 'moto', 'pls-rco', 'tys-g2', 'tys-g3']);
  });
});
