// Informe Brigada · PDF guardado (99 §272) · cargador VERIFICADO de pdf-lib (ui/informe-brigada/cargador-pdf.js).
// Es COPIA del de la Firma de ODT (ui/odt-afinia/comun.js), no importación: estas pruebas lo amarran a la
// misma constante de ODT y al archivo vendorizado, y comprueban que con otros bytes NO importa nada.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import * as M from '../assets/js/ui/informe-brigada/cargador-pdf.js';
import { PDF_LIB } from '../assets/js/domain/odt_afinia_rutas.js';

const { PDF_LIB_IBR, cargarPdfLib } = M;
const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RUTA_CARGADOR = resolve(RAIZ, 'assets/js/ui/informe-brigada/cargador-pdf.js');
const FUENTE = readFileSync(RUTA_CARGADOR, 'utf8');
const VENDOR = new Uint8Array(readFileSync(resolve(RAIZ, PDF_LIB_IBR.ruta)));
const sha = (b) => createHash('sha256').update(b).digest('hex');
const respuesta = (bytes, ok = true) => ({ ok, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });
/** Piezas inyectadas que anotan lo que se les pide. */
function espias({ bytes = VENDOR, ok = true, modulo = { PDFDocument: function PDFDocument() {} }, falla = null } = {}) {
  const r = { pedidos: [], creadas: [], importadas: [], revocadas: [] };
  r.fetchFn = async (url, opciones) => { r.pedidos.push({ url, opciones }); return respuesta(bytes, ok); };
  r.crearUrl = (blob) => { r.creadas.push(blob); return 'blob:ib-prueba-' + r.creadas.length; };
  r.importar = async (u) => { r.importadas.push(u); if (falla) throw falla; return modulo; };
  r.revocarUrl = (u) => { r.revocadas.push(u); };
  return r;
}

describe('la huella fijada', () => {
  test('PDF_LIB_IBR = PDF_LIB de la Firma de ODT (misma versión, ruta y SHA-256), congelada', () => {
    assert.deepEqual({ ...PDF_LIB_IBR }, { ...PDF_LIB });
    assert.ok(Object.isFrozen(PDF_LIB_IBR));
    assert.equal(PDF_LIB_IBR.version, '1.17.1');
  });
  test('la SHA-256 del archivo vendorizado es la fijada', () => {
    assert.equal(sha(VENDOR), PDF_LIB_IBR.sha256);
  });
  test('la URL relativa del cargador apunta a ESE archivo', () => {
    assert.match(FUENTE, /new URL\('\.\.\/\.\.\/\.\.\/vendor\/pdf-lib-1\.17\.1\.esm\.min\.js', import\.meta\.url\)/);
    const destino = new URL('../../../vendor/pdf-lib-1.17.1.esm.min.js', pathToFileURL(RUTA_CARGADOR));
    assert.equal(fileURLToPath(destino), resolve(RAIZ, PDF_LIB_IBR.ruta));
  });
});

describe('cargarPdfLib con piezas inyectadas', () => {
  test('con OTROS bytes: rechaza («no es el fijado», código compositor) y NO importa ni crea URL', async () => {
    const otros = VENDOR.slice(); otros[100] ^= 0x01;
    const e = espias({ bytes: otros });
    await assert.rejects(cargarPdfLib(e), (err) => /no es el fijado/.test(err.message) && err.codigo === 'compositor');
    assert.equal(e.importadas.length, 0);
    assert.equal(e.creadas.length, 0);
  });
  test('con los bytes buenos: pide el vendorizado con force-cache, importa la URL creada de ESOS bytes y la revoca', async () => {
    const e = espias();
    const mod = await cargarPdfLib(e);
    assert.equal(typeof mod.PDFDocument, 'function');
    assert.equal(e.pedidos.length, 1);
    assert.match(e.pedidos[0].url, /assets\/vendor\/pdf-lib-1\.17\.1\.esm\.min\.js$/);
    assert.deepEqual(e.pedidos[0].opciones, { cache: 'force-cache' });
    assert.equal(e.creadas.length, 1);
    assert.equal(sha(new Uint8Array(await e.creadas[0].arrayBuffer())), PDF_LIB_IBR.sha256, 'el Blob lleva los bytes comprobados');
    assert.equal(e.creadas[0].type, 'text/javascript');
    assert.deepEqual(e.importadas, ['blob:ib-prueba-1']);
    assert.deepEqual(e.revocadas, ['blob:ib-prueba-1']);
  });
  test('la URL se revoca aunque el import falle', async () => {
    const e = espias({ falla: new Error('import roto') });
    await assert.rejects(cargarPdfLib(e), /import roto/);
    assert.deepEqual(e.revocadas, ['blob:ib-prueba-1']);
  });
  test('un módulo sin PDFDocument se rechaza', async () => {
    await assert.rejects(cargarPdfLib(espias({ modulo: { otraCosa: 1 } })), (err) => /no cargó/.test(err.message) && err.codigo === 'compositor');
    await assert.rejects(cargarPdfLib(espias({ modulo: null })), /no cargó/);
  });
  test('si la descarga falla, rechaza sin importar', async () => {
    const e = espias({ ok: false });
    await assert.rejects(cargarPdfLib(e), (err) => /No se pudo descargar/.test(err.message) && err.codigo === 'compositor');
    assert.equal(e.importadas.length, 0);
    const caida = espias();
    caida.fetchFn = async () => { throw new TypeError('sin red'); };
    await assert.rejects(cargarPdfLib(caida), /sin red/);
  });
  test('con piezas inyectadas no hay caché (cada llamada vuelve a comprobar)', async () => {
    const e = espias();
    const a = cargarPdfLib(e);
    const b = cargarPdfLib(e);
    assert.notEqual(a, b);
    await Promise.all([a, b]);
    assert.equal(e.pedidos.length, 2);
  });
  test('carga REAL del vendorizado (los bytes del disco, importados de verdad)', async () => {
    const e = espias();
    e.crearUrl = () => pathToFileURL(resolve(RAIZ, PDF_LIB_IBR.ruta)).href;
    e.importar = (u) => import(u);
    const mod = await cargarPdfLib(e);
    const doc = await mod.PDFDocument.create({ updateMetadata: false });
    doc.addPage([612, 792]);
    assert.equal(doc.getPageCount(), 1);
  });
});

describe('caché del módulo (sin inyectar)', () => {
  test('mientras está en curso devuelve la MISMA promesa; un fallo no queda pegado', async () => {
    // En node, fetch de un file:// falla: sirve para ver que el fallo no se queda en la caché.
    const p1 = cargarPdfLib();
    const p2 = cargarPdfLib();
    assert.equal(p1, p2);
    await assert.rejects(p1);
    const p3 = cargarPdfLib();
    assert.notEqual(p3, p1, 'después de un fallo se vuelve a intentar');
    await assert.rejects(p3);
  });
});

describe('es una copia, no una importación', () => {
  test('importa SOLO huellaHex de domain/fichas_adjunto.js y exporta solo PDF_LIB_IBR y cargarPdfLib', () => {
    const imports = [...FUENTE.matchAll(/^import\s[^;]*;/gm)].map((m) => m[0]);
    assert.deepEqual(imports, ["import { huellaHex } from '../../domain/fichas_adjunto.js';"]);
    assert.ok(!/odt-afinia|odt_afinia|comun\.js/.test(FUENTE.replace(/^\/\/.*$/gm, '')), 'no trae nada del módulo ODT');
    assert.deepEqual(Object.keys(M).sort(), ['PDF_LIB_IBR', 'cargarPdfLib']);
  });
});
