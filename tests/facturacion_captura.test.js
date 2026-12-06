// Facturación · Actas por mes de los aliados (99 §245): la CAPTURA al pulsar «Generar» (ui/facturacion/captura_actas.js),
// con una ventana FALSA (las tres funciones del programa compilado) y repositorios inyectados. Lo que no se puede romper:
// «Generar» SIEMPRE descarga (el original va primero, una sola vez, aunque la captura falle, tarde o la regla niegue);
// los envoltorios devuelven el MISMO valor (la misma promesa); el simulacro no escribe NADA; nada se anula solo
// (respuesta 11.2 del Ingeniero) y lo Enviado o Aprobado espera su clic (11.3). Datos INVENTADOS: los .xlsx se arman con
// SheetJS con la forma de generateXLSX de cada programa; ninguna matrícula, OT, valor, lugar ni persona real.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { inflateRawSync } from 'node:zlib';
import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import { instalarCaptura, MODO_CAPTURA, modoDeCaptura, ErrorCaptura, TEXTOS_CAPTURA } from '../assets/js/ui/facturacion/captura_actas.js';
import { ErrorFacturacion } from '../assets/js/data/facturacion_generadores.js';
import { idActaAliado } from '../assets/js/domain/facturacion_actas_aliados.js';
import { huellaTextoWord } from '../assets/js/domain/facturacion_actas_aliados_lector.js';

const inflar = (d) => new Uint8Array(inflateRawSync(d));
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const TIEMPOS = { porActa: 2000, esperaExcel: 200, esperaFunciones: 0 };

// ── Archivos inventados ─────────────────────────────────────────────────────────────────────────────────────────
const EQ = { matricula: 'MAT-UNO', ot: '1001', items: [{ id: 1, qty: 1.46, precio: 1000.6 }, { id: 2, qty: 1, precio: 500 }] };
const libro = (aoa) => { const ws = XLSX.utils.aoa_to_sheet(aoa); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Resumen Acta'); return { ws, wb }; };
const bytesDe = (wb) => new Uint8Array(XLSX.write(wb, { bookType: 'xlsx', type: 'array' }));
/** El Excel de CDM G1 (un equipo; la matrícula y la OT en filas de arriba). */
function xlsxCdm({ eq = EQ, periodo = '2031-04' } = {}) {
  const meta = [['Acta FICTICIA', ''], ['', ''], ['Matrícula', eq.matricula], ['OT', Number(eq.ot)], ['Fecha del acta', '20/04/2031'],
    ['Fecha del servicio', '01/04/2031 - 15/04/2031'], ['Periodo (YYYY-MM)', periodo], ['Tipo de mantenimiento', 'Tipo ficticio'], ['Contrato', '4124000154 G1']];
  const aoa = [...meta, ['', ''], ['ItemID', 'Descripción', 'Unidad', 'Cantidad', 'Precio Unitario (COP)', 'Subtotal (COP)', 'OT']];
  for (const it of eq.items) aoa.push([it.id, 'Ítem ficticio', 'Und', it.qty, it.precio, null, Number(eq.ot)]);
  aoa.push(['', '', '', '', 'TOTAL', null, '']);
  return bytesDe(libro(aoa).wb);
}
/** El Excel de PLS-RCO (Matrícula, Subestación, OT, ItemID…; «Fecha de entrega» con raya; el TOTAL guardado). */
function xlsxPls(eqs) {
  const aoa = [['Acta FICTICIA PLS-RCO'], [], ['Contrato', '4125000143'], ['Fecha de entrega', '03/06/2031 – 20/06/2031'], ['Fecha del acta', '25/06/2031'],
    ['Periodo (AAAA-MM)', '2031-06'], [], ['Matrícula', 'Subestación', 'OT', 'ItemID', 'Descripción', 'Unidad', 'Cantidad', 'Precio Unitario (COP)', 'Subtotal (COP)']];
  const primera = aoa.length + 1; const subs = [];
  for (const e of eqs) for (const it of e.items) { aoa.push([e.matricula, 'SUB FICTICIA', e.ot, it.id, 'Ítem ficticio', 'UND', it.qty, it.precio, null]); subs.push(Math.round(Math.round(it.precio * 100) * it.qty)); }
  const ultima = aoa.length;
  aoa.push(['', '', '', '', '', '', '', 'TOTAL', null]);
  const { ws, wb } = libro(aoa);
  for (let r = primera; r <= ultima; r++) ws[`I${r}`] = { t: 'n', f: `ROUND(H${r}*G${r},2)`, v: subs[r - primera] / 100 };
  ws[`I${ultima + 1}`] = { t: 'n', f: `SUM(I${primera}:I${ultima})`, v: subs.reduce((a, b) => a + b, 0) / 100 };
  return { bytes: bytesDe(wb), totalCents: subs.reduce((a, b) => a + b, 0) };
}
async function docxFicticio(texto = 'word ficticio') {
  const z = new JSZip();
  z.file('word/document.xml', '<w:document><w:body>' + texto + '</w:body></w:document>');
  return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
/** Lo que devuelve generateDocx de CDM G1 con esos equipos: Σ Math.round(precio × cantidad). */
const totalCdm = (eqs) => eqs.reduce((s, t) => s + t.items.reduce((s2, it) => s2 + Math.round(it.precio * Number(it.qty)), 0), 0);
const PAYLOAD_CDM = { periodoStr: '2031-04', trafosFacturados: [EQ], fechaActaDDMMYYYY: '20/04/2031', fechaServicioDDMMYYYY: '01/04/2031 - 15/04/2031' };
const NOMBRE_CDM = 'Acta_MAT-UNO_2031-04';

// ── La ventana falsa: las tres funciones de nivel superior del programa compilado ─────────────────────────────────
/** `orden` lleva lo que pasa, en orden: 'descarga:<nombre>', 'repo:<método>'… */
async function ventana({ id = 'cdm-g1', total = totalCdm([EQ]), xlsx = xlsxCdm(), sin = [], orden = [] } = {}) {
  const docx = await docxFicticio();
  const win = {
    location: { search: '' },
    setTimeout: (f, ms) => setTimeout(f, ms),
    addEventListener() {},
    downloadBlob(blob, nombre) { orden.push('descarga:' + nombre); },
    async generateDocx() { return { blob: new Blob([docx]), total, totalCents: total }; },
    generateXLSX() { return new Blob([xlsx]); }
  };
  for (const n of sin) delete win[n];
  return { win, orden, gen: { id } };
}
/** Lo que hace el programa al pulsar «Generar»: Word, Excel y las dos descargas (APPLUS, CDM, TYS y Moto). */
async function generar(win, { payload = PAYLOAD_CDM, nombre = NOMBRE_CDM, descargas = ['docx', 'xlsx'] } = {}) {
  const r = await win.generateDocx(payload);
  const x = win.generateXLSX(payload);
  if (descargas.includes('docx')) win.downloadBlob(r.blob, nombre + '.docx');
  if (descargas.includes('xlsx')) win.downloadBlob(x, 'Resumen_' + nombre + '.xlsx');
  return { r, x };
}
/** Repositorios falsos que anotan cada llamada en `orden` (y en `llamadas`). */
const ESCRITURAS = ['guardar', 'guardarUt', 'cambiarEstado', 'anularAnterior', 'cambiarEstadoUt'];
function repos({ orden = [], porId = () => null, cruzables = () => [], guardar = (a) => a.id, guardarUt = (a) => a.id, existeUt = () => false, listar = () => ({ actas: [] }), cambiarEstado = () => undefined, anularAnterior = () => ({ enlazada: true }) } = {}) {
  const llamadas = [];
  const rec = (n, f) => async (...a) => { orden.push('repo:' + n); llamadas.push([n, ...a]); return f(...a); };
  return {
    llamadas,
    escrituras: () => llamadas.filter(([n]) => ESCRITURAS.includes(n)),
    aliados: { porId: rec('porId', porId), cruzables: rec('cruzables', cruzables), guardar: rec('guardar', guardar), cambiarEstado: rec('cambiarEstado', cambiarEstado), anularAnterior: rec('anularAnterior', anularAnterior), existeUt: rec('existeUt', existeUt), guardarUt: rec('guardarUt', guardarUt) },
    ut: { listar: rec('listar', listar), cambiarEstado: rec('cambiarEstadoUt', cambiarEstado) }
  };
}
const vistaMuda = () => ({ pintar() {} });
async function instalar({ win, gen, rp, modo = 'guardar', tiempos = {}, observar } = {}) {
  return instalarCaptura({ win, gen, modo, repos: { aliados: rp.aliados, ut: rp.ut }, vista: vistaMuda(), inflar, tiempos: { ...TIEMPOS, ...tiempos }, observar });
}
/** Deja correr el setTimeout de la descarga y espera a que la cola quede quieta. */
const listo = async (api) => { await pausa(15); await api.esperar(); };
/** Una acta vigente inventada que se cruza con la de CDM (mismo equipo, servicio que se cruza). */
const vigente = (extra = {}) => ({ id: 'f'.repeat(64), generador: 'cdm-g1', tipo: 'ACTA', nombre: 'Acta anterior FICTICIA', estado: 'preparada', periodo: '2031-04',
  servicioDesde: '2031-04-01', servicioHasta: '2031-04-15', equipos: [{ matricula: 'MAT-UNO', ot: '1001', items: [] }], ...extra });

describe('el modo: GUARDAR desde la publicación 2b (99 §245.9)', () => {
  test('MODO_CAPTURA es «guardar»; «?simulacro=1» lo fuerza a simulacro; un modo desconocido es simulacro', () => {
    assert.equal(MODO_CAPTURA, 'guardar');
    assert.equal(modoDeCaptura('', 'guardar'), 'guardar');
    assert.equal(modoDeCaptura('?id=cdm-g1&simulacro=1', 'guardar'), 'simulacro');
    assert.equal(modoDeCaptura('', 'otro'), 'simulacro');
    assert.equal(modoDeCaptura(), 'guardar');
    assert.equal(modoDeCaptura('?simulacro=1'), 'simulacro');
  });
});

describe('«Generar» siempre descarga: el original primero, una vez, pase lo que pase con la captura', () => {
  const casos = {
    'el repositorio lanza un error': { porId: () => { throw new ErrorFacturacion('red', 'Sin conexión.'); } },
    'la promesa de guardar nunca termina': { guardar: () => new Promise(() => {}) },
    'la regla niega': { guardar: () => { throw new ErrorFacturacion('sin_permiso', 'La base no aceptó.'); } }
  };
  for (const [que, rp] of Object.entries(casos)) {
    test(que, async () => {
      const { win, orden, gen } = await ventana();
      const r = repos({ orden, ...rp });
      const api = await instalar({ win, gen, rp: r, tiempos: { porActa: 80 } });
      await generar(win);
      assert.deepEqual(orden.slice(0, 2), ['descarga:' + NOMBRE_CDM + '.docx', 'descarga:Resumen_' + NOMBRE_CDM + '.xlsx'], 'las dos descargas, antes de cualquier cosa de SGM');
      await listo(api);
      assert.equal(orden.filter((x) => x.startsWith('descarga:')).length, 2, 'cada descarga UNA vez');
      assert.ok(orden.indexOf('descarga:Resumen_' + NOMBRE_CDM + '.xlsx') < orden.findIndex((x) => x.startsWith('repo:')));
      const [l] = api.lineas();
      assert.ok(['error', 'sinConfirmar'].includes(l.estado), l.estado + ': ' + l.texto);
      assert.ok(l.acciones.length >= 1 && /Reintentar|Revisar de nuevo/.test(l.acciones[0].etiqueta), l.acciones.map((a) => a.etiqueta).join(' | '));
      assert.doesNotMatch(l.texto + ' ' + l.nota, /recargue/i, 'ningún mensaje de la captura dice «recargue la página»');
    });
  }
});

describe('los envoltorios devuelven el MISMO valor y relanzan el mismo error', () => {
  test('la misma promesa de generateDocx, el mismo Blob de generateXLSX y lo mismo de downloadBlob', async () => {
    const promesa = Promise.resolve({ blob: new Blob(['x']), total: 1 });
    const blob = new Blob(['y']);
    const win = { location: { search: '' }, setTimeout, addEventListener() {}, downloadBlob: () => 'dev', generateDocx: () => promesa, generateXLSX: () => blob };
    await instalar({ win, gen: { id: 'cdm-g1' }, rp: repos() });
    assert.equal(win.generateDocx({}), promesa, 'la MISMA promesa (no otra que se resuelva igual)');
    assert.equal(win.generateXLSX({}), blob);
    assert.equal(win.downloadBlob(blob, 'a.xlsx'), 'dev');
  });
  test('si el original lanza (o su promesa falla), sale el MISMO error y no se captura nada', async () => {
    const e1 = new Error('docx roto'); const e2 = new Error('xlsx roto'); const e3 = new Error('descarga rota'); const e4 = new Error('docx asíncrono roto');
    let async = false;
    const win = {
      location: { search: '' }, setTimeout, addEventListener() {},
      downloadBlob: () => { throw e3; },
      generateDocx: () => { if (async) return Promise.reject(e4); throw e1; },
      generateXLSX: () => { throw e2; }
    };
    const api = await instalar({ win, gen: { id: 'cdm-g1' }, rp: repos() });
    assert.throws(() => win.generateDocx({}), (e) => e === e1);
    assert.throws(() => win.generateXLSX({}), (e) => e === e2);
    assert.throws(() => win.downloadBlob(new Blob(['z']), 'a.docx'), (e) => e === e3);
    async = true;
    await assert.rejects(win.generateDocx({}), (e) => e === e4);
    await listo(api);
    assert.deepEqual(api.lineas(), []);
    assert.equal(api.pendientes(), 0);
  });
  test('si ANOTAR falla, el Word, el Excel y las 2 descargas salen igual', async () => {
    const { win, orden, gen } = await ventana();
    const r = repos({ orden });
    const api = await instalar({ win, gen, rp: r, observar: () => { throw new Error('anotar roto'); } });
    const consola = console.error;
    const errores = [];
    console.error = (...a) => errores.push(a.join(' '));
    let docx; let x;
    try { ({ r: docx, x } = await generar(win)); } finally { console.error = consola; }
    assert.equal(errores.length, 4, 'cada anotación fallida queda en la consola (docx, xlsx y las 2 descargas)');
    assert.ok(docx.blob instanceof Blob && x instanceof Blob);
    assert.deepEqual(orden, ['descarga:' + NOMBRE_CDM + '.docx', 'descarga:Resumen_' + NOMBRE_CDM + '.xlsx']);
    await listo(api);
    assert.equal(r.llamadas.length, 0, 'sin anotar no se captura (y la descarga ya salió)');
  });
  test('la marca para comprobar desde fuera: window.__sgmCaptura y __sgmCapturaPendientes', async () => {
    const { win, gen } = await ventana();
    await instalar({ win, gen, rp: repos(), modo: 'simulacro' });
    assert.deepEqual({ ...win.__sgmCaptura }, { modo: 'simulacro', instalada: true, funciones: 3, generador: 'cdm-g1' });
    assert.equal(win.__sgmCapturaPendientes(), 0);
  });
});

describe('sin las funciones del programa: no se envuelve nada y avisa', () => {
  test('a un aliado le falta generateXLSX; a Aceite, downloadBlob; COMULSA no tiene generador', async () => {
    const { win, gen } = await ventana({ sin: ['generateXLSX'] });
    const antes = { d: win.downloadBlob, x: win.generateDocx };
    await assert.rejects(instalar({ win, gen, rp: repos() }), (e) => e instanceof ErrorCaptura && /generateXLSX/.test(e.message));
    assert.equal(win.downloadBlob, antes.d, 'la descarga queda la del programa');
    assert.equal(win.generateDocx, antes.x);
    assert.equal(win.__sgmCaptura, undefined);
    const ut = await ventana({ id: 'aceite-cidet-cdm', sin: ['downloadBlob'] });
    await assert.rejects(instalar({ win: ut.win, gen: ut.gen, rp: repos() }), ErrorCaptura);
    const otro = await ventana({ id: 'comulsa' });
    await assert.rejects(instalar({ win: otro.win, gen: otro.gen, rp: repos() }), ErrorCaptura);
  });
});

describe('aliados: qué se guarda al generar', () => {
  test('guarda el PAR una vez (Word y Excel, origen «generar», Preparada, el MISMO id de los datos); re-descargar no guarda otra vez', async () => {
    const { win, gen } = await ventana();
    const r = repos();
    const api = await instalar({ win, gen, rp: r });
    const { r: docx, x } = await generar(win);
    await listo(api);
    win.downloadBlob(docx.blob, NOMBRE_CDM + '.docx');
    win.downloadBlob(x, 'Resumen_' + NOMBRE_CDM + '.xlsx');
    await listo(api);
    const g = r.llamadas.filter(([n]) => n === 'guardar');
    assert.equal(g.length, 1, 'una sola vez');
    const a = g[0][1];
    assert.equal(a.origen, 'generar');
    assert.equal(a.estado, 'preparada');
    assert.equal(a.anular, null, 'nada se anula solo (11.2)');
    assert.ok(a.archivos.docx instanceof Uint8Array && a.archivos.xlsx instanceof Uint8Array);
    assert.equal(a.datos.generador, 'cdm-g1');
    assert.equal(a.datos.periodo, '2031-04');
    assert.equal(a.datos.totalCentavos, totalCdm([EQ]) * 100);
    // El sufijo del id: la huella del TEXTO del Word (1.ª revisión de 99 §245).
    assert.equal(a.id, await idActaAliado(a.datos, await huellaTextoWord('<w:document><w:body>word ficticio</w:body></w:document>')));
    assert.notEqual(a.id, await idActaAliado(a.datos, ''));
    const [l] = api.lineas();
    assert.equal(l.estado, 'guardada');
    assert.match(l.texto, /^Guardada en SGM «Acta_MAT-UNO_2031-04» · Abril 2031 · Preparada · \$ /);
    assert.equal(api.pendientes(), 0);
  });
  test('si el total no cuadra con el del Word, NO se guarda y lo dice (su archivo sí bajó)', async () => {
    const { win, gen } = await ventana({ total: totalCdm([EQ]) + 7 });
    const r = repos();
    const api = await instalar({ win, gen, rp: r });
    await generar(win);
    await listo(api);
    assert.equal(r.llamadas.length, 0, 'ni siquiera se lee la base');
    const [l] = api.lineas();
    assert.equal(l.estado, 'bloqueada');
    assert.match(l.texto, /no cuadra/);
    assert.match(l.nota, /sí se descargó/);
    assert.equal(api.pendientes(), 1, 'quedó sin guardar');
  });
  test('PLS-RCO: con «solo Word» guarda igual el par de su vista previa; una vista previa sin exportar no guarda nada', async () => {
    const eqs = [{ matricula: 'MAT-PLS', ot: 'PENDIENTE', items: [{ id: 3, qty: '1,5', precio: 1234.56 }] }];
    const { bytes, totalCents } = xlsxPls(eqs.map((e) => ({ ...e, items: e.items.map((i) => ({ ...i, qty: 1.5 })) })));
    const { win, gen } = await ventana({ id: 'pls-rco', xlsx: bytes, total: totalCents });
    const r = repos();
    const api = await instalar({ win, gen, rp: r });
    const payload = { trafos: eqs, fechaActaISO: '2031-06-25', fechaEntregaInicioISO: '2031-06-03', fechaEntregaFinISO: '2031-06-20' };
    await generar(win, { payload, nombre: 'Acta_PLSRCO_MAT-PLS_2031-06', descargas: [] });
    await listo(api);
    assert.equal(r.llamadas.length, 0, 'la vista previa sola no guarda');
    assert.deepEqual(api.lineas(), []);
    // «Exportar → solo Word» de esa vista previa (el programa no vuelve a generar).
    const ult = await generar(win, { payload, nombre: 'Acta_PLSRCO_MAT-PLS_2031-06', descargas: ['docx'] });
    assert.ok(ult.r.blob);
    await listo(api);
    const g = r.llamadas.filter(([n]) => n === 'guardar');
    assert.equal(g.length, 1, api.lineas().map((l) => l.texto).join(' | '));
    assert.ok(g[0][1].archivos.xlsx instanceof Uint8Array && g[0][1].archivos.xlsx.length === bytes.length, 'también el Excel');
    assert.equal(g[0][1].datos.totalCentavos, totalCents, 'los centavos de PLS-RCO');
    assert.equal(g[0][1].datos.equipos[0].ot, 'PENDIENTE');
  });
});

describe('qué hacer con lo ya guardado (respuestas 11.2 y 11.3 del Ingeniero)', () => {
  test('A: ya estaba (el mismo id) → no se guarda otra vez', async () => {
    const { win, gen } = await ventana();
    const r = repos({ porId: (id) => ({ id, nombre: NOMBRE_CDM, estado: 'enviada', generador: 'cdm-g1', tipo: 'ACTA' }) });
    const api = await instalar({ win, gen, rp: r });
    await generar(win);
    await listo(api);
    assert.equal(r.escrituras().length, 0);
    assert.equal(api.lineas()[0].estado, 'ya');
    assert.match(api.lineas()[0].texto, /Ya estaba guardada en SGM \(Enviada\)/);
  });
  test('B: guarda la nueva y OFRECE anular la anterior; solo la anula con su clic y su confirmación', async () => {
    const { win, gen } = await ventana();
    const r = repos({ cruzables: () => [vigente()] });
    const api = await instalar({ win, gen, rp: r });
    await generar(win);
    await listo(api);
    assert.deepEqual(r.escrituras().map(([n]) => n), ['guardar'], 'se guardó la nueva y NO se anuló nada');
    let [l] = api.lineas();
    assert.equal(l.estado, 'guardada');
    assert.deepEqual(l.acciones.map((a) => a.etiqueta), ['Anular «Acta anterior FICTICIA»']);
    l.acciones[0].hacer();
    [l] = api.lineas();
    assert.deepEqual(l.acciones.map((a) => a.etiqueta), ['Sí, anular «Acta anterior FICTICIA»', 'No'], 'pide confirmación');
    assert.equal(r.escrituras().length, 1, 'todavía nada');
    await l.acciones[0].hacer();
    await api.esperar();
    // [Anular «X»]: X pasa a Anulada y la nueva queda con «reemplaza a» = X, en UN lote (respuesta 11.2: «desde ese botón»).
    const anuladas = r.llamadas.filter(([n]) => n === 'anularAnterior');
    assert.equal(anuladas.length, 1);
    assert.equal(anuladas[0][1].anterior.id, 'f'.repeat(64));
    assert.equal(anuladas[0][1].nueva.id, r.llamadas.find(([n]) => n === 'guardar')[1].id, 'la nueva es la que se acaba de guardar');
    assert.equal(anuladas[0][1].nueva.generador, 'cdm-g1');
    assert.match(api.lineas()[0].nota, /quedó Anulada/);
  });
  test('«Sí, anular» dos veces con la cola ocupada: se anula UNA vez (1.ª revisión)', async () => {
    const { win, gen } = await ventana();
    let ocupada = null;
    const r = repos({ cruzables: () => [vigente()], porId: () => ocupada });
    const api = await instalar({ win, gen, rp: r });
    await generar(win);
    await listo(api);
    api.lineas()[0].acciones[0].hacer();
    const si = api.lineas()[0].acciones[0];
    assert.match(si.etiqueta, /^Sí, anular/);
    ocupada = new Promise((res) => setTimeout(() => res(null), 120));
    await generar(win);                       // otra generación ocupa la cola
    await pausa(20);
    si.hacer();
    assert.deepEqual(api.lineas().find((x) => x.nota && /Anulando/.test(x.nota)).acciones, [], 'mientras espera, sin botones');
    si.hacer();
    await pausa(300);
    await api.esperar();
    assert.equal(r.llamadas.filter(([n]) => n === 'anularAnterior').length, 1);
  });
  test('D con una Enviada SIN lista del mismo mes y el mismo total: se guarda, se marca posible duplicado y NO se ofrece anularla', async () => {
    const { win, gen } = await ventana();
    const total = totalCdm([EQ]) * 100;
    const r = repos({ cruzables: () => [vigente({ id: 'e'.repeat(64), estado: 'enviada', equipos: [], totalCentavos: total, nombre: 'Acta sin lista FICTICIA' })] });
    const api = await instalar({ win, gen, rp: r });
    await generar(win);
    await listo(api);
    assert.deepEqual(r.escrituras().map(([n]) => n), ['guardar']);
    const [l] = api.lineas();
    assert.equal(l.estado, 'guardada');
    assert.deepEqual(l.acciones, [], 'nada que anular: lo facturado no se ofrece');
    assert.match(l.nota, /posible duplicado/);
  });
  test('C: con una Enviada que se cruza, ESPERA su clic; «No guardar» no guarda; «Guardarla como Preparada» sí', async () => {
    const { win, gen } = await ventana();
    const r = repos({ cruzables: () => [vigente({ estado: 'enviada' })] });
    const api = await instalar({ win, gen, rp: r });
    await generar(win);
    await listo(api);
    assert.equal(r.escrituras().length, 0, 'no se guarda sola');
    let [l] = api.lineas();
    assert.equal(l.estado, 'espera');
    assert.match(l.texto, /Ya hay un acta Enviada con estos equipos/);
    assert.equal(api.pendientes(), 1);
    assert.equal(win.__sgmCapturaPendientes(), 1);
    assert.deepEqual(l.acciones.map((a) => a.etiqueta), ['Guardarla como Preparada', 'No guardar']);
    l.acciones[1].hacer();
    assert.equal(api.lineas()[0].estado, 'descartada');
    assert.equal(api.pendientes(), 0);
    // Otra generación (la misma acta) y esta vez «Guardarla como Preparada».
    const otra = await ventana();
    const r2 = repos({ cruzables: () => [vigente({ estado: 'aprobada' })] });
    const api2 = await instalar({ win: otra.win, gen: otra.gen, rp: r2 });
    await generar(otra.win);
    await listo(api2);
    [l] = api2.lineas();
    await l.acciones[0].hacer();
    await api2.esperar();
    assert.deepEqual(r2.escrituras().map(([n]) => n), ['guardar']);
    assert.equal(r2.escrituras()[0][1].anular, null);
    assert.equal(api2.lineas()[0].estado, 'guardada');
  });
});

describe('lo que queda pendiente (1.ª revisión de 99 §245)', () => {
  test('en SIMULACRO nada queda pendiente, ni mientras revisa (cerrar no dice «se está guardando»)', async () => {
    const { win, gen } = await ventana();
    let soltar;
    const r = repos({ porId: () => new Promise((res) => { soltar = () => res(null); }) });
    const api = await instalar({ win, gen, rp: r, modo: 'simulacro' });
    await generar(win);
    await pausa(30);
    assert.equal(api.lineas()[0].estado, 'trabajando');
    assert.equal(win.__sgmCapturaPendientes(), 0);
    soltar();
    await listo(api);
  });
  test('una «bloqueada» (no cuadra) tiene [Entendido]: deja de contar como pendiente', async () => {
    const { win, gen } = await ventana({ total: totalCdm([EQ]) + 7 });
    const api = await instalar({ win, gen, rp: repos() });
    await generar(win);
    await listo(api);
    let [l] = api.lineas();
    assert.equal(l.estado, 'bloqueada');
    assert.equal(api.pendientes(), 1);
    assert.deepEqual(l.acciones.map((a) => a.etiqueta), ['Entendido (la subo a mano)']);
    l.acciones[0].hacer();
    [l] = api.lineas();
    assert.equal(l.estado, 'descartada');
    assert.match(l.texto, /súbala en Facturación → Actas por mes/);
    assert.equal(api.pendientes(), 0);
  });
  test('vence → «Revisar de nuevo» sin conexión (No se guardó) → la escritura vieja llega DESPUÉS: la línea pasa a «Guardada»', async () => {
    const { win, gen } = await ventana();
    let soltar; let vez = 0;
    const r = repos({
      guardar: (a) => (++vez === 1 ? new Promise((res) => { soltar = () => res(a.id); }) : a.id),
      porId: () => { if (vez >= 1) throw new ErrorFacturacion('red', 'Sin conexión con la plataforma.'); return null; }
    });
    const api = await instalar({ win, gen, rp: r, tiempos: { porActa: 60 } });
    await generar(win);
    await listo(api);
    assert.equal(api.lineas()[0].estado, 'sinConfirmar');
    await api.lineas()[0].acciones[0].hacer();
    await api.esperar();
    assert.equal(api.lineas()[0].estado, 'error');
    soltar();
    await pausa(20);
    assert.equal(api.lineas()[0].estado, 'guardada');
    assert.equal(api.pendientes(), 0);
  });
  test('un error del navegador (en inglés) no sale tal cual en el panel', async () => {
    const { win, gen } = await ventana();
    const r = repos({ porId: () => { throw new TypeError('Cannot read properties of undefined'); } });
    const consola = console.error; console.error = () => {};
    let api;
    try {
      api = await instalar({ win, gen, rp: r });
      await generar(win);
      await listo(api);
    } finally { console.error = consola; }
    const [l] = api.lineas();
    assert.doesNotMatch(l.texto, /Cannot read/);
    assert.match(l.texto, /error inesperado del navegador/);
  });
});

describe('el tiempo de espera y el reintento con el MISMO id', () => {
  test('vence → «sin confirmar» (pendiente); «Revisar de nuevo» lee porId y, si no está, guarda con el MISMO id', async () => {
    const { win, gen } = await ventana();
    let vez = 0;
    const orden = [];
    const r = repos({ orden, guardar: (a) => (++vez === 1 ? new Promise(() => {}) : a.id) });
    const api = await instalar({ win, gen, rp: r, tiempos: { porActa: 60 } });
    await generar(win);
    await listo(api);
    let [l] = api.lineas();
    assert.equal(l.estado, 'sinConfirmar');
    assert.equal(l.texto, '«' + NOMBRE_CDM + '»: ' + TEXTOS_CAPTURA.sinConfirmar);
    assert.equal(api.pendientes(), 1);
    assert.deepEqual(l.acciones.map((a) => a.etiqueta), ['Revisar de nuevo']);
    const desde = orden.length;
    await l.acciones[0].hacer();
    await api.esperar();
    const despues = orden.slice(desde);
    assert.ok(despues.indexOf('repo:porId') >= 0 && despues.indexOf('repo:porId') < despues.indexOf('repo:guardar'), despues.join(' | '));
    const ids = r.llamadas.filter(([n]) => n === 'guardar').map(([, a]) => a.id);
    assert.equal(ids.length, 2);
    assert.equal(ids[0], ids[1], 'el MISMO id');
    [l] = api.lineas();
    assert.equal(l.estado, 'guardada');
    assert.equal(api.pendientes(), 0);
  });
  test('si lo que se intentó sí llegó, «Revisar de nuevo» dice que se guardó y no escribe otra vez', async () => {
    const { win, gen } = await ventana();
    let guardado = null;
    const r = repos({ guardar: (a) => { guardado = a; return new Promise(() => {}); }, porId: (id) => (guardado && id === guardado.id ? { id, nombre: NOMBRE_CDM, estado: 'preparada', generador: 'cdm-g1', tipo: 'ACTA' } : null) });
    const api = await instalar({ win, gen, rp: r, tiempos: { porActa: 60 } });
    await generar(win);
    await listo(api);
    assert.equal(api.lineas()[0].estado, 'sinConfirmar');
    await api.lineas()[0].acciones[0].hacer();
    await api.esperar();
    assert.equal(r.llamadas.filter(([n]) => n === 'guardar').length, 1);
    assert.equal(api.lineas()[0].estado, 'guardada');
  });
});

describe('el SIMULACRO no escribe NUNCA (y lo dice)', () => {
  test('aliado con otra Preparada que se cruza: dice qué guardaría y qué ofrecería; cero escrituras', async () => {
    const { win, gen } = await ventana();
    const r = repos({ cruzables: () => [vigente()] });
    const api = await instalarCaptura({ win, gen, repos: { aliados: r.aliados, ut: r.ut }, vista: vistaMuda(), inflar, tiempos: TIEMPOS, modo: 'simulacro' });
    assert.equal(api.modo, 'simulacro');
    await generar(win);
    await listo(api);
    assert.equal(r.escrituras().length, 0);
    const [l] = api.lineas();
    assert.equal(l.estado, 'simulacro');
    assert.match(l.texto, /^SIMULACRO \(no se guardó nada\): se guardaría «Acta_MAT-UNO_2031-04» · Abril 2031 · Preparada · \$ .* · 1 equipo\.$/);
    assert.match(l.nota, /ofrecería anular «Acta anterior FICTICIA»/);
    assert.deepEqual(l.acciones, [], 'sin botones que escriban');
    assert.equal(api.pendientes(), 0);
  });
  test('con «?simulacro=1» aunque el modo sea «guardar», y con una Enviada que se cruza', async () => {
    const { win, gen } = await ventana();
    win.location.search = '?id=cdm-g1&simulacro=1';
    const r = repos({ cruzables: () => [vigente({ estado: 'enviada' })] });
    const api = await instalar({ win, gen, rp: r, modo: 'guardar' });
    assert.equal(api.modo, 'simulacro');
    await generar(win);
    await listo(api);
    assert.equal(r.escrituras().length, 0);
    assert.match(api.lineas()[0].texto, /^SIMULACRO \(no se guardó nada\): no guardaría .* sin su clic/);
  });
});

// ── UT CIDET-CDM (Aceite): el .zip ──────────────────────────────────────────────────────────────────────────────
function xlsxUt({ depto, tipo }) {
  const meta = [['Acta FICTICIA – Contrato 4125000086', ''], ['', ''], ['Zona', 'ZONA UNO'], ['Departamento', depto], ['Fecha del acta', '20/04/2031'],
    ['Fecha del servicio', '01/04/2031 - 15/04/2031'], ['Periodo (YYYY-MM)', '2031-04'], ['Tipo de acta', tipo === 'CIDET' ? 'CIDET · análisis de aceite' : 'CDM · toma de muestras'],
    ['Contrato', '4125000086']];
  const aoa = [...meta, ['', ''], ['ItemID', 'Descripción', 'Unidad', 'Cantidad', 'Precio Unitario (COP)', 'Subtotal (COP)', 'OT', 'Matrícula']];
  aoa.push([1, 'Ítem ficticio', 'Und', 1, 1000, 1000, 1001, 'MAT-' + depto.replace(/\W/g, '') + '-' + tipo]);
  aoa.push(['', '', '', '', 'TOTAL', null, '', '']);
  return bytesDe(libro(aoa).wb);
}
const DEPTOS = ['DEPTO UNO', 'DEPTO DOS', 'DEPTO TRES'];
const nombreUt = (depto, tipo) => (tipo === 'CIDET' ? `ACTA DE CONCILIACIÓN ${depto} CIDET ABRIL 2031` : `ACTA DE CONCILIACIÓN CDM ${depto} ABRIL 2031`);
async function zipUt() {
  const z = new JSZip();
  for (const d of DEPTOS) for (const t of ['CIDET', 'CDM']) { z.file(nombreUt(d, t) + '.docx', await docxFicticio(d + t)); z.file(nombreUt(d, t) + '.xlsx', xlsxUt({ depto: d, tipo: t })); }
  return new Blob([await z.generateAsync({ type: 'uint8array' })]);
}
async function ventanaUt(orden = []) {
  const zip = await zipUt();
  const win = { location: { search: '' }, setTimeout, addEventListener() {}, downloadBlob(b, n) { orden.push('descarga:' + n); } };
  return { win, zip, gen: { id: 'aceite-cidet-cdm' } };
}

describe('UT CIDET-CDM (Aceite): solo el .zip, acta por acta, con su id fijo', () => {
  test('los Word y Excel sueltos (re-descargas) se ignoran; el .zip, una vez; 6 actas con 1 fallida → «Reintentar» intenta SOLO esa', async () => {
    const { win, zip, gen } = await ventanaUt();
    const fallar = nombreUt('DEPTO DOS', 'CDM');
    let fallo = true;
    const r = repos({ guardarUt: (a) => { if (a.previa.nombre === fallar && fallo) { fallo = false; throw new ErrorFacturacion('red', 'Sin conexión.'); } return a.id; } });
    const api = await instalar({ win, gen, rp: r });
    assert.equal(win.__sgmCaptura.funciones, 1, 'en Aceite solo se envuelve la descarga');
    win.downloadBlob(new Blob(['suelto']), nombreUt('DEPTO UNO', 'CIDET') + '.docx');
    win.downloadBlob(new Blob(['suelto']), nombreUt('DEPTO UNO', 'CIDET') + '.xlsx');
    win.downloadBlob(zip, 'ACTAS UT FICTICIAS.zip');
    win.downloadBlob(zip, 'ACTAS UT FICTICIAS.zip');
    await listo(api);
    const g = r.llamadas.filter(([n]) => n === 'guardarUt');
    assert.equal(g.length, 6, api.lineas().map((l) => l.estado + ' ' + l.texto).join('\n'));
    for (const [, a] of g) { assert.match(a.id, /^[A-Za-z0-9]{20}$/); assert.equal(a.estado, 'preparada'); assert.equal(a.anular, null); }
    const lineas = api.lineas().filter((l) => l.id);
    assert.equal(lineas.length, 6);
    assert.deepEqual(lineas.map((l) => l.estado).sort(), ['error', 'guardada', 'guardada', 'guardada', 'guardada', 'guardada']);
    assert.equal(api.pendientes(), 1);
    const mala = lineas.find((l) => l.estado === 'error');
    assert.equal(mala.nombre, fallar);
    assert.match(api.lineas().find((l) => l.estado === 'guardada').nota, /Actas por mes/);
    const idMala = g.find(([, a]) => a.previa.nombre === fallar)[1].id;
    await mala.acciones[0].hacer();
    await api.esperar();
    const g2 = r.llamadas.filter(([n]) => n === 'guardarUt');
    assert.equal(g2.length, 7, 'solo UNA más');
    assert.equal(g2[6][1].id, idMala, 'con el MISMO id');
    assert.ok(r.llamadas.some(([n, id]) => n === 'existeUt' && id === idMala), 'antes de reintentar, revisó si ya estaba');
    assert.equal(api.pendientes(), 0);
  });
  test('B en la UT (1.ª revisión): con una Preparada del MISMO departamento y equipo, guarda sin anular y OFRECE anularla; con su clic, una vez', async () => {
    const { win, zip, gen } = await ventanaUt();
    const { prepararRegistro } = await import('../assets/js/domain/facturacion_actas.js');
    const previas = await prepararRegistro([{ nombre: 'x.zip', bytes: new Uint8Array(await zip.arrayBuffer()) }], { inflar });
    const una = previas.actas.find((p) => p.nombre === nombreUt('DEPTO UNO', 'CDM'));
    // La anterior: otro Excel (otra huella), la misma UT, tipo, departamento y equipo, servicio que se cruza, Preparada.
    const anterior = { id: 'p'.repeat(20), generador: 'aceite-cidet-cdm', tipo: 'CDM', departamento: 'DEPTO UNO', nombre: 'Anterior UT FICTICIA', estado: 'preparada', huellaXlsx: 'z'.repeat(64),
      periodo: '2031-04', servicioDesde: '2031-04-01', servicioHasta: '2031-04-15', equipos: una.datos.equipos, total: 1 };
    const r = repos({ listar: () => ({ actas: [anterior] }) });
    const api = await instalar({ win, gen, rp: r });
    win.downloadBlob(zip, 'ACTAS UT FICTICIAS.zip');
    await listo(api);
    const g = r.llamadas.filter(([n]) => n === 'guardarUt');
    assert.equal(g.length, 6);
    for (const [, a] of g) assert.equal(a.anular, null, 'nada se anula solo (11.2)');
    assert.equal(r.escrituras().filter(([n]) => n === 'cambiarEstadoUt').length, 0);
    const l = api.lineas().find((x) => x.nombre === una.nombre);
    assert.equal(l.estado, 'guardada');
    assert.deepEqual(l.acciones.map((a) => a.etiqueta), ['Anular «Anterior UT FICTICIA»']);
    l.acciones[0].hacer();
    const si = api.lineas().find((x) => x.nombre === una.nombre).acciones[0];
    await si.hacer();
    await api.esperar();
    const anuladas = r.llamadas.filter(([n]) => n === 'cambiarEstadoUt');
    assert.equal(anuladas.length, 1);
    assert.equal(anuladas[0][1].id, anterior.id);
    assert.equal(anuladas[0][2], 'anulada');
    // Las demás actas del .zip (otro departamento o tipo) no ofrecen nada.
    assert.ok(api.lineas().filter((x) => x.id && x.nombre !== una.nombre).every((x) => !x.acciones.length));
  });
  test('la que ya está registrada (el mismo Excel) dice «Ya estaba guardada»; en simulacro, cero escrituras', async () => {
    const { win, zip, gen } = await ventanaUt();
    // Lo registrado: la CIDET de DEPTO UNO con la MISMA huella del Excel.
    const { prepararRegistro } = await import('../assets/js/domain/facturacion_actas.js');
    const previas = await prepararRegistro([{ nombre: 'x.zip', bytes: new Uint8Array(await zip.arrayBuffer()) }], { inflar });
    const una = previas.actas.find((p) => p.nombre === nombreUt('DEPTO UNO', 'CIDET'));
    const registrada = { id: 'r'.repeat(20), generador: 'aceite-cidet-cdm', tipo: 'CIDET', departamento: 'DEPTO UNO', nombre: una.nombre, estado: 'enviada', huellaXlsx: una.huellaXlsx,
      periodo: '2031-04', servicioDesde: '2031-04-01', servicioHasta: '2031-04-15', equipos: una.datos.equipos };
    const r = repos({ listar: () => ({ actas: [registrada] }) });
    const api = await instalar({ win, gen, rp: r, modo: 'simulacro' });
    win.downloadBlob(zip, 'ACTAS UT FICTICIAS.zip');
    await listo(api);
    assert.equal(r.escrituras().length, 0);
    const ls = api.lineas().filter((l) => l.nombre !== 'ACTAS UT FICTICIAS.zip');
    assert.equal(ls.length, 6);
    assert.match(ls.find((l) => l.nombre === una.nombre).texto, /Ya estaba guardada en SGM \(Enviada\)/);
    assert.equal(ls.filter((l) => l.estado === 'simulacro').length, 5);
    assert.ok(ls.filter((l) => l.estado === 'simulacro').every((l) => /^SIMULACRO \(no se guardó nada\): se guardaría «ACTA DE CONCILIACIÓN .*» · Abril 2031 · Preparada · \$ /.test(l.texto)));
  });
});
