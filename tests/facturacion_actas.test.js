// Facturación · actas registradas de la UT CIDET-CDM (99 §244): lectura de los archivos del generador de Aceite, vista
// previa de la carga, documento que se guarda, partes, lista por periodo; amarre con firestore.rules y revisión estática
// de la pantalla nueva. Datos INVENTADOS: el .xlsx se arma aquí con SheetJS con la MISMA forma que generateXLSX del
// generador (hoja «Resumen Acta», filas clave/valor, tabla de ítems, subtotal y TOTAL como fórmulas SIN valor guardado).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import * as A from '../assets/js/domain/facturacion_actas.js';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const leer = (...p) => readFileSync(join(RAIZ, ...p), 'utf8');
const inflar = (d) => new Uint8Array(inflateRawSync(d));
const sha = (b) => createHash('sha256').update(b).digest('hex');
/** ¿Este Node trae DecompressionStream con «deflate-raw» (el del navegador)? Si no (algún Node 20), se prueba solo con zlib. */
const HAY_FLUJOS = (() => { try { new DecompressionStream('deflate-raw'); return true; } catch (_) { return false; } })();

/** Un .xlsx inventado con la forma de generateXLSX del generador de Aceite. */
function xlsxActa({
  contrato = '4125000086', depto = 'DEPTO UNO', zona = 'ZONA UNO', fechaActa = '20/04/2031', servicio = '01/04/2031 - 15/04/2031',
  periodo = '2031-04', tipoActa = 'CIDET · análisis de aceite', hoja = 'Resumen Acta', sst = false, comprimir = false, totalGuardado = null,
  equipos = [
    { matricula: 'MAT-UNO', ot: '1001', items: [{ id: 1, cantidad: 1, precio: 1000 }, { id: 2, cantidad: 1, precio: 500.5 }] },
    { matricula: 'MAT-DOS', ot: '1002', items: [{ id: 1, cantidad: 2, precio: 1000 }] }
  ]
} = {}) {
  const meta = [[`Acta de Conciliación UNIÓN TEMPORAL CIDET CDM/AFINIA – Contrato ${contrato}`, ''], ['', ''], ['Matrícula', equipos[0].matricula],
    ['Subestación', 'SUB FICTICIA'], ['Zona', zona], ['Departamento', depto], ['Municipio', 'MUNI FICTICIO'], ['Cód. Municipio', 99999],
    ['OT', Number(equipos[0].ot)], ['Serial (SN)', 'SN-FICTICIA'], ['Potencia (MVA)', 5], ['Fecha del acta', fechaActa], ['Fecha del servicio', servicio],
    ['Periodo (YYYY-MM)', periodo], ['Tipo de acta', tipoActa], ['Contrato', contrato], ['Pedido', 'PEDIDO-FICTICIO'], ['Proveedor', 'PROVEEDOR FICTICIO'],
    ['NIT', 'NIT-FICTICIO'], ['', ''], ['Alcance', 'ALCANCE FICTICIO & <PRUEBA>']];
  const aoa = [...meta, ['', ''], ['ItemID', 'Descripción', 'Unidad', 'Cantidad', 'Precio Unitario (COP)', 'Subtotal (COP)', 'OT', 'Matrícula']];
  const primera = aoa.length + 1;
  for (const e of equipos) for (const it of e.items) aoa.push([it.id, 'Ítem ficticio ' + it.id, 'Und', it.cantidad, it.precio, Math.round(it.precio * it.cantidad), Number(e.ot), e.matricula]);
  const ultima = aoa.length;
  aoa.push(['', '', '', '', 'TOTAL', null, '', '']);
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  for (let r = primera; r <= ultima; r++) ws[XLSX.utils.encode_cell({ r: r - 1, c: 5 })] = { t: 'n', f: `E${r}*D${r}` };
  ws[XLSX.utils.encode_cell({ r: ultima, c: 5 })] = totalGuardado != null ? { t: 'n', v: totalGuardado, f: `SUM(F${primera}:F${ultima})` } : { t: 'n', f: `SUM(F${primera}:F${ultima})` };
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, hoja);
  return new Uint8Array(XLSX.write(wb, { bookType: 'xlsx', type: 'array', bookSST: sst, compression: comprimir }));
}
/** Un «Word» inventado: un ZIP cualquiera (la carga no lo abre: lo empareja, lo revisa por su firma y guarda sus bytes). */
async function docxFicticio(texto = 'word ficticio') {
  const z = new JSZip();
  z.file('word/document.xml', '<w:document>' + texto + '</w:document>');
  return z.generateAsync({ type: 'uint8array' });
}
async function zipDe(archivos, compression = 'STORE', fecha) {
  const z = new JSZip();
  for (const [n, b] of Object.entries(archivos)) z.file(n, b, fecha ? { date: fecha } : undefined);
  return z.generateAsync({ type: 'uint8array', compression });
}
/**
 * 99 §246.8: una hora en que la hora DOS de la cabecera del ZIP trae el byte 0x63 («c»): JSZip la guarda en UTC y la trae
 * los minutos …:03, :11, :19, :27, :35, :43, :51 y :59 en el segundo 6 o 7 (unos 16 s por hora).
 */
const HORA_CON_C = new Date(Date.UTC(2026, 11, 6, 0, 43, 6));
const NOMBRE_CIDET = 'ACTA DE CONCILIACIÓN DEPTO UNO CIDET ABRIL 2031';
const NOMBRE_CDM = 'ACTA DE CONCILIACIÓN CDM DEPTO UNO ABRIL 2031';

describe('nombres, fechas y formatos', () => {
  test('el nombre del acta del generador: tipo, departamento, mes, año y sufijo (también descompuesto en NFD)', () => {
    assert.deepEqual(A.leerNombreActa(NOMBRE_CIDET + '.xlsx'), { tipo: 'CIDET', departamento: 'DEPTO UNO', mes: 4, anio: 2031, periodo: '2031-04', sufijo: '' });
    assert.deepEqual(A.leerNombreActa(NOMBRE_CDM + ' COMPLEMENTO.docx'), { tipo: 'CDM', departamento: 'DEPTO UNO', mes: 4, anio: 2031, periodo: '2031-04', sufijo: 'COMPLEMENTO' });
    assert.equal(A.leerNombreActa(NOMBRE_CDM.normalize('NFD')).tipo, 'CDM');
    assert.equal(A.leerNombreActa('carpeta/' + NOMBRE_CIDET + '.xlsx').departamento, 'DEPTO UNO');
    assert.equal(A.leerNombreActa('Otro archivo cualquiera.xlsx'), null);
    assert.equal(A.nombreBase('x/y/' + NOMBRE_CIDET + '.XLSX'), NOMBRE_CIDET);
    assert.equal(A.extension('a.DOCX'), 'docx');
    assert.equal(A.extension('a.pdf'), '');
  });
  test('fechas de la hoja: «dd/mm/aaaa», el número de fecha de Excel y el servicio «desde - hasta»; inválidas → vacío', () => {
    assert.equal(A.fechaDeCelda('05/04/2031'), '2031-04-05');
    assert.equal(A.fechaDeCelda('31/02/2031'), '');
    assert.equal(A.fechaDeCelda(45000), '2023-03-15');
    assert.deepEqual(A.servicioDeCelda('01/04/2031 - 15/04/2031'), { desde: '2031-04-01', hasta: '2031-04-15' });
    assert.deepEqual(A.servicioDeCelda('01/04/2031 – 15/04/2031'), { desde: '2031-04-01', hasta: '2031-04-15' });
    assert.equal(A.servicioDeCelda('01/04/2031'), null);
    assert.equal(A.textoPeriodo('2031-04'), 'abril de 2031');
    assert.equal(A.fechaDMA('2031-04-05'), '05/04/2031');
    assert.equal(A.formatoCOP(1234567.6), '$ 1.234.568');
    assert.equal(A.formatoCOP(0), '$ 0');
    assert.equal(A.formatoCOP(null), '—');
  });
  test('textos del XML: entidades y los «_xHHHH_» de Excel', () => {
    assert.equal(A.desescaparXml('A &amp; B &lt;C&gt; &#209; &#x00D1; _x000D_'), 'A & B <C> Ñ Ñ \r');
  });
});

describe('ZIP propio (sin librerías): entradas, descompresión y control', () => {
  test('lee un ZIP guardado sin comprimir y uno comprimido (con la descompresión de zlib y con la de los flujos web)', async () => {
    const datos = { 'a.txt': 'hola '.repeat(200), 'carpeta/ñandú.txt': 'ÑANDÚ' };
    for (const c of ['STORE', 'DEFLATE']) {
      const z = await zipDe(datos, c);
      assert.ok(A.esZip(z));
      const es = A.entradasZip(z);
      assert.deepEqual(es.map((e) => e.nombre).filter((n) => !n.endsWith('/')), ['a.txt', 'carpeta/ñandú.txt']);
      for (const infl of HAY_FLUJOS ? [inflar, A.inflarConFlujos] : [inflar]) {
        const t = new TextDecoder().decode(await A.bytesDeEntrada(es.find((e) => e.nombre.endsWith('.txt') && e.nombre.includes('/')), { inflar: infl }));
        assert.equal(t, 'ÑANDÚ');
      }
    }
  });
  test('un byte cambiado se detecta (CRC); un ZIP cortado, uno cifrado o algo que no es ZIP se niegan con un mensaje claro', async () => {
    const z = await zipDe({ 'a.txt': 'contenido ficticio de prueba' });
    // 99 §246.8: la «c» se busca DESPUÉS de la cabecera local (30 bytes + nombre + extra), no en todo el ZIP: a HORA_CON_C
    // la primera «c» del ZIP es de la hora DOS, el cambio caía ahí, el CRC no lo veía y la prueba fallaba según la hora.
    const aEsaHora = await zipDe({ 'a.txt': 'contenido ficticio de prueba' }, 'STORE', HORA_CON_C);
    for (const [cuando, zz] of [['ahora', z], ['a HORA_CON_C', aEsaHora]]) {
      const cab = new DataView(zz.buffer, zz.byteOffset, zz.byteLength);
      const desde = 30 + cab.getUint16(26, true) + cab.getUint16(28, true);   // donde empieza el contenido
      const malo = zz.slice();
      const i = malo.indexOf(0x63, desde);                 // una «c» del contenido
      assert.ok(i >= desde && i < desde + cab.getUint32(18, true), cuando + ': la «c» es del contenido');
      malo[i] ^= 1;
      await assert.rejects(A.bytesDeEntrada(A.entradasZip(malo)[0], { inflar }), (e) => e instanceof A.ErrorActa && /dañado/.test(e.message), cuando);
    }
    assert.ok(aEsaHora.indexOf(0x63) < 30, 'a HORA_CON_C la primera «c» del ZIP está en la cabecera: el caso que fallaba');
    assert.throws(() => A.entradasZip(z.subarray(0, z.length - 10)), A.ErrorActa);
    assert.throws(() => A.entradasZip(new TextEncoder().encode('no soy un zip, solo texto de prueba')), A.ErrorActa);
    const cifrado = z.slice();
    const dv = new DataView(cifrado.buffer);
    for (let p = 0; p < cifrado.length - 4; p++) if (dv.getUint32(p, true) === 0x02014b50) dv.setUint16(p + 8, dv.getUint16(p + 8, true) | 1, true);
    assert.throws(() => A.entradasZip(cifrado), (e) => /clave/.test(e.message));
    assert.equal(A.crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  });
});

describe('el acta desde su .xlsx (la forma de generateXLSX)', () => {
  test('lee tipo, departamento (del NOMBRE), zona, periodo, servicio, fecha, equipos e ítems; el total se RECALCULA (las fórmulas no traen valor)', async () => {
    for (const variante of [{}, { sst: true }, { comprimir: true }, { sst: true, comprimir: true }]) {
      const r = await A.leerActaXlsx({ nombre: NOMBRE_CIDET + '.xlsx', bytes: xlsxActa(variante) }, { inflar });
      assert.deepEqual(r.bloqueos, [], JSON.stringify(variante));
      assert.deepEqual(r.avisos, []);
      assert.deepEqual(r.datos, {
        nombre: NOMBRE_CIDET, tipo: 'CIDET', departamento: 'DEPTO UNO', zona: 'ZONA UNO', periodo: '2031-04',
        servicioDesde: '2031-04-01', servicioHasta: '2031-04-15', fechaActa: '2031-04-20',
        equipos: [
          { matricula: 'MAT-UNO', ot: '1001', items: [{ id: 1, cantidad: 1, precio: 1000 }, { id: 2, cantidad: 1, precio: 500.5 }] },
          { matricula: 'MAT-DOS', ot: '1002', items: [{ id: 1, cantidad: 2, precio: 1000 }] }
        ],
        total: 1000 + 501 + 2000
      });
    }
  });
  test('la hoja de verdad trae las fórmulas sin valor (así se comprueba que el total no se pudo leer y se recalculó)', async () => {
    const { celdas } = await A.leerHojaXlsx(xlsxActa(), { inflar });
    const h = A.leerHojaActa(celdas);
    assert.equal(h.totalGuardado, null);
    const sub = [...celdas.values()].map((f) => f.get(6)).filter((v) => v === null);
    assert.ok(sub.length >= 4, 'subtotales y TOTAL como fórmulas sin valor');
  });
  test('avisos: el nombre dice otro departamento, otro tipo u otro periodo; ítems que no son del tipo; TOTAL escrito distinto; dos OT para un equipo', async () => {
    const x = xlsxActa({ depto: 'DEPTO DOS', tipoActa: 'CDM · toma de muestras', periodo: '2031-05', totalGuardado: 9,
      equipos: [{ matricula: 'MAT-UNO', ot: '1001', items: [{ id: 1, cantidad: 1, precio: 10 }] }, { matricula: 'MAT-UNO', ot: '1003', items: [{ id: 13, cantidad: 1, precio: 10 }] }] });
    const r = await A.leerActaXlsx({ nombre: NOMBRE_CIDET + '.xlsx', bytes: x }, { inflar });
    assert.deepEqual(r.bloqueos, []);
    assert.equal(r.datos.tipo, 'CDM');
    assert.equal(r.datos.departamento, 'DEPTO UNO');
    const t = r.avisos.join(' | ');
    for (const re of [/dice CIDET pero la fila «Tipo de acta» dice CDM/, /fila «Departamento» dice DEPTO DOS/, /periodo del acta es mayo de 2031/, /no son de ese tipo \(1\)/, /TOTAL escrito en el Excel/, /dos OT distintas/]) assert.match(t, re);
  });
  test('CIDET (99 §244.11): la fila «Departamento» es la del laboratorio; manda el nombre y no se avisa nada', async () => {
    const r = await A.leerActaXlsx({ nombre: NOMBRE_CIDET + '.xlsx', bytes: xlsxActa({ depto: 'DEPTO LABORATORIO' }) }, { inflar });
    assert.deepEqual(r.bloqueos, []);
    assert.deepEqual(r.avisos, []);
    assert.equal(r.datos.tipo, 'CIDET');
    assert.equal(r.datos.departamento, 'DEPTO UNO');
    // Sin un nombre del generador, la fila del laboratorio NO se toma como departamento de la CIDET.
    const sinNombre = await A.leerActaXlsx({ nombre: 'otra cosa.xlsx', bytes: xlsxActa({ depto: 'DEPTO LABORATORIO' }) }, { inflar });
    assert.match(sinNombre.bloqueos.join(' '), /No se sabe de qué departamento es el acta/);
    // En la CDM se sigue contrastando.
    const cdm = await A.leerActaXlsx({ nombre: 'ACTA DE CONCILIACIÓN CDM DEPTO UNO ABRIL 2031.xlsx', bytes: xlsxActa({ depto: 'DEPTO DOS', tipoActa: 'CDM · toma de muestras' }) }, { inflar });
    assert.match(cdm.avisos.join(' | '), /fila «Departamento» dice DEPTO DOS/);
  });
  test('bloqueos: otro contrato, sin la hoja del generador, sin fechas legibles, un archivo que no es Excel', async () => {
    const otro = await A.leerActaXlsx({ nombre: NOMBRE_CIDET, bytes: xlsxActa({ contrato: '4125000143' }) }, { inflar });
    assert.match(otro.bloqueos.join(' '), /contrato 4125000143, no del 4125000086/);
    const hoja = await A.leerActaXlsx({ nombre: NOMBRE_CIDET, bytes: xlsxActa({ hoja: 'Otra hoja' }) }, { inflar });
    assert.match(hoja.bloqueos.join(' '), /No es un acta del generador de Aceite/);
    assert.equal(hoja.datos, null);
    const fechas = await A.leerActaXlsx({ nombre: NOMBRE_CIDET, bytes: xlsxActa({ servicio: 'en abril', fechaActa: 'ayer' }) }, { inflar });
    assert.match(fechas.bloqueos.join(' '), /Fecha del servicio/);
    assert.match(fechas.bloqueos.join(' '), /Fecha del acta/);
    const nada = await A.leerActaXlsx({ nombre: NOMBRE_CIDET, bytes: await docxFicticio() }, { inflar });
    assert.match(nada.bloqueos.join(' '), /No se pudo leer el Excel/);
  });
  test('topes: más de 150 equipos o más de 20 ítems por equipo no se guardan', async () => {
    const muchos = Array.from({ length: 151 }, (_, i) => ({ matricula: 'M' + i, ot: '1', items: [{ id: 1, cantidad: 1, precio: 1 }] }));
    const r = await A.leerActaXlsx({ nombre: NOMBRE_CIDET, bytes: xlsxActa({ equipos: muchos }) }, { inflar });
    assert.match(r.bloqueos.join(' '), /151 equipos: el tope es 150/);
    const items = Array.from({ length: 21 }, () => ({ id: 1, cantidad: 1, precio: 1 }));
    const r2 = await A.leerActaXlsx({ nombre: NOMBRE_CIDET, bytes: xlsxActa({ equipos: [{ matricula: 'M', ot: '1', items }] }) }, { inflar });
    assert.match(r2.bloqueos.join(' '), /21 ítems: el tope es 20/);
  });
});

describe('registrar: emparejar, revisar contra lo registrado y armar lo que se guarda', () => {
  test('del .zip del generador: pares Word + Excel por nombre (sin las copias ocultas de macOS); lo demás se ignora con su motivo', async () => {
    const docx = await docxFicticio();
    const z = await zipDe({
      [NOMBRE_CIDET + '.docx']: docx, [NOMBRE_CIDET + '.xlsx']: xlsxActa(),
      [NOMBRE_CDM + '.docx']: docx, [NOMBRE_CDM + '.xlsx']: xlsxActa({ tipoActa: 'CDM · toma de muestras', equipos: [{ matricula: 'MAT-UNO', ot: '1001', items: [{ id: 13, cantidad: 1, precio: 7 }] }] }),
      ['__MACOSX/._' + NOMBRE_CIDET + '.docx']: 'basura', 'LEEME.txt': 'nada'
    }, 'DEFLATE');
    const r = await A.prepararRegistro([{ nombre: 'ACTAS FICTICIAS.zip', bytes: z }], { inflar });
    assert.deepEqual(r.actas.map((a) => [a.nombre, a.datos.tipo, a.bloqueos.length, a.docx.partes, a.xlsx.partes]), [[NOMBRE_CDM, 'CDM', 0, 1, 1], [NOMBRE_CIDET, 'CIDET', 0, 1, 1]]);
    assert.deepEqual(r.ignorados.map((x) => x.nombre), ['LEEME.txt']);
    assert.equal(r.actas[1].huellaXlsx, sha(r.actas[1].xlsx.bytes));
    assert.ok(r.actas.every(A.sePuedeGuardar));
  });
  test('sin su gemelo, dos veces el mismo Excel o un Word que no es Word: no se guardan', async () => {
    const x = xlsxActa();
    const r = await A.prepararRegistro([
      { nombre: NOMBRE_CIDET + '.xlsx', bytes: x },
      { nombre: NOMBRE_CDM + '.docx', bytes: await docxFicticio() },
      { nombre: 'COPIA.xlsx', bytes: x }, { nombre: 'COPIA.docx', bytes: new TextEncoder().encode('no soy word') }
    ], { inflar });
    const por = Object.fromEntries(r.actas.map((a) => [a.nombre, a.bloqueos.join(' | ')]));
    assert.match(por[NOMBRE_CIDET], /Le falta su Word/);
    assert.match(por[NOMBRE_CDM], /Le falta su Excel/);
    assert.match(por.COPIA, /misma acta que «/);
    assert.match(por.COPIA, /no es un archivo \.docx válido/);
    assert.ok(!r.actas.some(A.sePuedeGuardar));
    // Los textos de los bloqueos no repiten «no se guarda»: la pantalla ya los pone tras «No se guarda: » (2.ª revisión).
    for (const a of r.actas) for (const b of a.bloqueos) assert.doesNotMatch(b, /no se guarda/i, b);
  });
  test('contra lo registrado: (a) repetida → no se guarda; (c) equipo en otra acta NO anulada del MISMO tipo y servicio cruzado → aviso', async () => {
    const r = await A.prepararRegistro([{ nombre: NOMBRE_CIDET + '.xlsx', bytes: xlsxActa() }, { nombre: NOMBRE_CIDET + '.docx', bytes: await docxFicticio() }], { inflar });
    const p = r.actas[0];
    const base = { tipo: 'CIDET', servicioDesde: '2031-04-10', servicioHasta: '2031-04-30', equipos: [{ matricula: 'mat uno' }], estado: 'preparada', huellaXlsx: 'f'.repeat(64) };
    const [a] = A.revisarContraRegistro([p], [{ ...base, nombre: 'OTRA ACTA' }]);
    assert.match(a.avisos.join(' '), /El equipo mat uno ya está en el acta «OTRA ACTA» \(registrada, servicio 10\/04\/2031 a 30\/04\/2031\)/);
    assert.ok(A.sePuedeGuardar(a), 'el cruce es un aviso: lo decide el Ingeniero');
    assert.deepEqual(A.revisarContraRegistro([p], [{ ...base, nombre: 'CDM', tipo: 'CDM' }])[0].avisos, [], 'otro tipo: no es cruce (sale en las dos actas)');
    assert.deepEqual(A.revisarContraRegistro([p], [{ ...base, nombre: 'ANULADA', estado: 'anulada' }])[0].avisos, [], 'anulada: no cuenta');
    assert.deepEqual(A.revisarContraRegistro([p], [{ ...base, nombre: 'ANTES', servicioDesde: '2031-03-01', servicioHasta: '2031-03-31' }])[0].avisos, [], 'servicios que no se cruzan');
    const [rep] = A.revisarContraRegistro([p], [{ ...base, nombre: 'YA', huellaXlsx: p.huellaXlsx, estado: 'anulada' }]);
    assert.match(rep.bloqueos.join(' '), /Ya está registrada como «YA» \(el mismo Excel, hoy anulada\)\.$/);
    assert.ok(!A.sePuedeGuardar(rep));
  });
  test('(c) un cruce de UN solo día avisa: el primer y el último día del servicio cuentan (2.ª revisión de 99 §244)', async () => {
    // El acta de la carga tiene servicio 01/04/2031 a 15/04/2031.
    const r = await A.prepararRegistro([{ nombre: NOMBRE_CIDET + '.xlsx', bytes: xlsxActa() }, { nombre: NOMBRE_CIDET + '.docx', bytes: await docxFicticio() }], { inflar });
    const p = r.actas[0];
    const otra = (desde, hasta) => ({ tipo: 'CIDET', nombre: 'OTRA', servicioDesde: desde, servicioHasta: hasta, equipos: [{ matricula: 'MAT-UNO' }], estado: 'preparada', huellaXlsx: 'e'.repeat(64) });
    assert.match(A.revisarContraRegistro([p], [otra('2031-04-15', '2031-04-30')])[0].avisos.join(' '), /ya está en el acta «OTRA»/, 'comparten el 15/04 (su último día)');
    assert.match(A.revisarContraRegistro([p], [otra('2031-03-20', '2031-04-01')])[0].avisos.join(' '), /ya está en el acta «OTRA»/, 'comparten el 01/04 (su primer día)');
    assert.deepEqual(A.revisarContraRegistro([p], [otra('2031-04-16', '2031-04-30')])[0].avisos, [], 'el día siguiente al fin: no se cruzan');
    assert.deepEqual(A.revisarContraRegistro([p], [otra('2031-03-01', '2031-03-31')])[0].avisos, [], 'el día anterior al inicio: no se cruzan');
    const s = (desde, hasta) => ({ servicioDesde: desde, servicioHasta: hasta });
    assert.equal(A.seCruzan(s('2031-04-01', '2031-04-15'), s('2031-04-15', '2031-04-15')), true, 'un servicio de un día, en el último día del otro');
    assert.equal(A.seCruzan(s('2031-04-15', '2031-04-15'), s('2031-04-01', '2031-04-15')), true, 'en el otro orden');
    assert.equal(A.seCruzan(s('2031-04-01', '2031-04-15'), s('2031-04-16', '2031-04-16')), false);
  });
  test('el documento que se guarda: forma exacta (20 campos, la de la regla) y estado inicial de la lista', async () => {
    const r = await A.prepararRegistro([{ nombre: NOMBRE_CIDET + '.xlsx', bytes: xlsxActa() }, { nombre: NOMBRE_CIDET + '.docx', bytes: await docxFicticio() }], { inflar });
    const d = A.documentoActa(r.actas[0], { estado: 'enviada', quien: { uid: 'u1', nombre: 'Persona Ficticia' }, ts: 'TS' });
    assert.equal(Object.keys(d).length, 20);
    assert.equal(d.huellaXlsx, d.archivos.xlsx.huella);
    assert.deepEqual(d.archivos.docx, { huella: r.actas[0].docx.huella, bytes: r.actas[0].docx.tamano, partes: 1 });
    assert.equal(d.estadoEn, 'TS');
    assert.deepEqual(d.cargadoPor, d.estadoPor);
    assert.throws(() => A.documentoActa(r.actas[0], { estado: 'anulada', quien: { uid: 'u', nombre: '' }, ts: 1 }), A.ErrorActa);
    assert.throws(() => A.documentoActa({ ...r.actas[0], bloqueos: ['x'] }, { estado: 'preparada', quien: { uid: 'u', nombre: '' }, ts: 1 }), A.ErrorActa);
  });
  test('partes de ≤ 900 KB: llenas salvo la última; unirlas devuelve los mismos bytes; si falta una, error', () => {
    const b = new Uint8Array(2 * A.TOPES_ACTA.parte + 123).map((_, i) => i & 0xff);
    const ps = A.partesDeArchivo('docx', b);
    assert.deepEqual(ps.map((p) => [p.id, p.datos.length]), [['docx-0', A.TOPES_ACTA.parte], ['docx-1', A.TOPES_ACTA.parte], ['docx-2', 123]]);
    assert.deepEqual(A.unirPartesArchivo({ bytes: b.length, partes: 3 }, ps), b);
    assert.throws(() => A.unirPartesArchivo({ bytes: b.length, partes: 3 }, ps.slice(0, 2)), A.ErrorActa);
    assert.equal(A.partesPara(1), 1);
    assert.equal(A.partesPara(A.TOPES_ACTA.parte + 1), 2);
  });
  test('la lista por periodo: el más reciente primero; el total del mes no cuenta las anuladas', () => {
    const g = A.agruparPorPeriodo([
      { periodo: '2031-03', tipo: 'CIDET', departamento: 'B', nombre: 'x', total: 5, estado: 'preparada' },
      { periodo: '2031-04', tipo: 'CDM', departamento: 'A', nombre: 'y', total: 7, estado: 'aprobada' },
      { periodo: '2031-04', tipo: 'CIDET', departamento: 'A', nombre: 'z', total: 100, estado: 'anulada' }
    ]);
    assert.deepEqual(g.map((x) => [x.periodo, x.total, x.anuladas, x.actas.map((a) => a.nombre)]), [['2031-04', 7, 1, ['y', 'z']], ['2031-03', 5, 0, ['x']]]);
    assert.equal(A.subtotalEquipo({ items: [{ precio: 10.5, cantidad: 1 }, { precio: 3, cantidad: 2 }] }), 11 + 6);
  });
});

describe('amarre con firestore.rules (bloque «Facturación · Actas»)', () => {
  const R = leer('firestore.rules');
  const ini = R.indexOf('// Facturación · Actas registradas de la UT CIDET-CDM');
  const fin = R.indexOf('// Facturación · generadores', ini);
  const B = ini > 0 && fin > ini ? R.slice(ini, fin) : '';
  const sc = B.replace(/\/\/.*$/gm, '');
  test('existe, va ANTES del bloque de los generadores, cita 99 §244 y no usa allow read/write', () => {
    assert.ok(B.length > 2000, 'no encontré el bloque');
    assert.match(B, /99 §244/);
    assert.doesNotMatch(sc, /allow (read|write)/);
    assert.equal((R.match(/match \/facturacion_actas\/\{id\}/g) || []).length, 1);
  });
  test('las listas y los topes de la regla son los del dominio', () => {
    assert.match(sc, new RegExp("function facturacionActasCambia\\(d\\) \\{ return[^;]*\\bd\\.estado in \\[" + A.ESTADOS_ACTA.map((e) => `'${e}'`).join(', ') + '\\]'));
    assert.match(sc, new RegExp("d\\.estado in \\[" + A.ESTADOS_AL_REGISTRAR.map((e) => `'${e}'`).join(', ') + '\\]'));
    assert.match(sc, new RegExp("d\\.tipo in \\[" + A.TIPOS.map((e) => `'${e}'`).join(', ') + '\\]'));
    assert.match(sc, new RegExp(`d\\.generador == '${A.GENERADOR_ACTAS}' && d\\.contrato == '${A.CONTRATO_ACTAS}'`));
    assert.match(sc, new RegExp(`d\\.equipos\\.size\\(\\) <= ${A.TOPES_ACTA.equipos}`));
    assert.match(sc, new RegExp(`e\\.items\\.size\\(\\) <= ${A.TOPES_ACTA.items}`));
    assert.match(sc, new RegExp(`request\\.query\\.limit <= ${A.TOPES_ACTA.listado}`));
    assert.equal(A.TOPES_ACTA.parte, 900 * 1024);
    assert.match(sc, /a\.partes in \[1, 2, 3, 4\]/);
    assert.equal(A.TOPES_ACTA.partesPorArchivo, 4);
    assert.match(sc, /p\.matches\('\^\(docx\|xlsx\)-\[0-3\]\$'\)/);
    assert.match(sc, /d\.v == 1/);
    assert.equal(A.VERSION_ACTA, 1);
  });
  test('las claves de la meta en la regla son las del documento que arma la página', async () => {
    const m = /d\.keys\(\)\.hasOnly\(\[([^\]]*)\]\)/.exec(sc);
    assert.ok(m);
    const claves = [...m[1].matchAll(/'(\w+)'/g)].map((x) => x[1]).sort();
    const r = await A.prepararRegistro([{ nombre: NOMBRE_CIDET + '.xlsx', bytes: xlsxActa() }, { nombre: NOMBRE_CIDET + '.docx', bytes: await docxFicticio() }], { inflar });
    assert.deepEqual(claves, Object.keys(A.documentoActa(r.actas[0], { estado: 'preparada', quien: { uid: 'u', nombre: '' }, ts: 1 })).sort());
    assert.match(sc, /d\.size\(\) == 20/);
  });
  test('nada se borra ni se reescribe: la meta solo cambia el estado; las partes nunca cambian ni se listan', () => {
    assert.match(sc, /affectedKeys\(\)\.hasOnly\(\['estado', 'estadoEn', 'estadoPor'\]\)/);
    assert.match(sc, /allow delete: if false;/);
    assert.match(sc, /allow list, update, delete: if false;/);
    assert.match(sc, /!exists\(facActaRuta\(id\)\)/, 'una parte solo en el lote que crea la meta');
    assert.match(sc, /'504B0304'/, 'la firma ZIP en la primera parte');
  });
});

describe('la pantalla nueva y la página', () => {
  const html = leer('pages', 'facturacion.html');
  const ui = leer('assets', 'js', 'ui', 'facturacion', 'actas_cidet.js');
  const data = leer('assets', 'js', 'data', 'facturacion_actas.js');
  test('la página: dos pestañas (componente tabs.js y .tabs/.tab de AQUA), #facApp intacto y el módulo nuevo por import() en su try/catch', () => {
    assert.match(html, /<div role="tablist" class="tabs" aria-label="Secciones de Facturación" hidden>/);
    assert.match(html, /data-tab="generadores"[\s\S]*data-tab="actas-cidet"/);
    assert.match(html, /<div role="tabpanel" data-tab-panel="generadores"[^>]*>\s*<!--[^>]*-->\s*<div id="facApp" class="fac-raiz">/);
    assert.match(html, /<div role="tabpanel" data-tab-panel="actas-cidet"[^>]*hidden>\s*<div id="facActas" class="fac-raiz">/);
    assert.match(html, /try \{\s*const \{ montarActasCidet \} = await import\('\.\.\/assets\/js\/ui\/facturacion\/actas_cidet\.js'\);/);
    assert.match(html, /\(async \(\) => \{\s*try \{\s*const \{ initTabs \} = await import\('\.\.\/assets\/js\/ui\/tabs\.js'\);/, 'las pestañas no hacen esperar a Generadores');
    // 99 §245: la tercera pestaña («Actas por mes») también se monta solo al abrirla; la de la UT sigue igual.
    assert.match(html, /onShow: \(clave\) => \{ if \(clave === 'actas-cidet'\) montarActas\(\); if \(clave === 'actas-mes'\) montarActasMes\(\); if \(clave === 'ans'\) montarPestanaAns\(\); \}/, 'se monta (y lee Firestore) solo al abrir la pestaña');
    assert.match(html, /await import\('\.\.\/assets\/js\/ui\/facturacion\/app\.js'\)/);
  });
  test('99 §244 (2.ª revisión): el CSS de la página va con versión en la URL (?v=244 o mayor): el HTML nuevo trae su CSS nuevo', () => {
    // GitHub Pages sirve el CSS con 10 minutos de caché y F5 no lo renueva (solo vuelve a pedir el HTML). Sin versión, la
    // página nueva (pestañas, superficies) se pintaba con el CSS viejo de la caché y el texto de «Actas y pendientes»
    // quedaba sobre la foto de AQUA. Con ?v= el HTML nuevo pide OTRA dirección y trae el CSS nuevo; el HTML viejo sigue
    // con el suyo, que le corresponde. Precedente de la casa: mapa-colombia.css?v=198.
    const enlaces = [...html.matchAll(/<link rel="stylesheet" href="\.\.\/assets\/css\/facturacion\.css([^"]*)"\/?>/g)];
    assert.equal(enlaces.length, 1, 'un solo enlace al CSS de Facturación');
    const v = /^\?v=(\d+)$/.exec(enlaces[0][1]);
    assert.ok(v, 'el enlace al CSS lleva ?v=<número> (trae «' + enlaces[0][1] + '»)');
    assert.ok(Number(v[1]) >= 244, 'la versión es la de 99 §244 o una posterior');
  });
  test('la pantalla: bloquea a quien no es administrador ANTES de crear los repositorios; nada como HTML; sin confirm() nativo ni escuchas en vivo', () => {
    const bloqueo = ui.indexOf("rol !== 'admin'");
    const legacy = ui.indexOf('sesion.profile.legacy');
    for (const r of ['crearRepositorioActas()', 'crearRepositorioFacturacion()']) assert.ok(bloqueo > 0 && legacy > bloqueo && ui.indexOf(r) > legacy, r);
    assert.doesNotMatch(ui, /crearRepositorioCortes/, '99 §244.10: la pestaña ya no lee cortes de ODT');
    // Sin comentarios (los comentarios explican por qué NO se usa Storage ni getDownloadURL).
    for (const t of [ui, data].map((x) => x.replace(/^\s*(\/\/|\*|\/\*).*$/gm, ''))) {
      assert.doesNotMatch(t, /innerHTML|insertAdjacentHTML|outerHTML/);
      assert.doesNotMatch(t, /onSnapshot|getDownloadURL|firebase-storage|getStorage/);
    }
    assert.doesNotMatch(ui, /confirm\(/);
    // 2.ª revisión: «No se guarda: » + el porqué con minúscula inicial (sin repetir «no se guarda» ni mayúscula tras «:»).
    assert.match(ui, /'No se guarda: ' \+ minusculaInicial\(b\)/);
    assert.equal((ui.match(/No se guarda: /g) || []).length, 1);
    // 2.ª revisión: si cambiar el estado falla (la base pudo guardarlo igual), se relee la lista Y se recalculan los
    // pendientes con ella (si no, la lista diría «Anulada» y los pendientes la contarían como vigente).
    const cambio = ui.slice(ui.indexOf('async function cambiarEstado('), ui.indexOf('// ── B. Pendientes'));
    assert.ok(cambio.length > 200, 'encontré cambiarEstado');
    assert.match(cambio.slice(cambio.indexOf('} catch')), /await recargarActas\(\);\s*recalcular\(\);/);
    // 2.ª revisión: la matrícula no parte línea en las tablas (clase propia con nowrap). 99 §244.10: las 5 tablas de equipos
    // de los pendientes (sin acta, a medias, en acta preparada, en actas fuera y facturados) y la de equipos del acta la marcan.
    assert.match(leer('assets', 'css', 'facturacion.css'), /\.fac-raiz \.fac-tabla \.fac-matricula \{ white-space: nowrap; \}/);
    assert.equal((ui.match(/\{ 0: 'fac-matricula'/g) || []).length, 6);
    assert.match(ui, /data-fa/);
    assert.doesNotMatch(ui, /data-(reintentar|abrir|cargar|cerrar|guardar)\b/, 'nombres distintos de los de app.js');
  });
  test('el repositorio lee del SERVIDOR (sin conexión falla, no da una lista vacía) y toda consulta lleva limit', () => {
    assert.match(data, /getDocsFromServer/);
    assert.match(data, /getDocFromServer/);
    const consultas = data.match(/F\.query\([^;]*\)/g) || [];
    assert.ok(consultas.length >= 2);
    for (const q of consultas) assert.match(q, /F\.limit\(/, q);
  });
});
