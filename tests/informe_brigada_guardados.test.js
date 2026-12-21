// Informe Brigada · ARCHIVOS GUARDADOS (99 §272) · dominio PURO (assets/js/domain/informe_brigada_guardados.js):
// ids, rutas, tipos por los BYTES, nombres, fechas de Colombia, la meta (la regla escrita en JS) en las DOS
// direcciones, los planes, la tabla «Todos los informes» y los amarres con firestore.rules y storage.rules.
// Datos INVENTADOS (prefijos ib_/ibg_, matrícula T9-Z/Z-PRU). Bytes sintéticos.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { ErrorIBR, nuevoIdArchivo } from '../assets/js/domain/informe_brigada_rutas.js';
import JSZip from 'jszip';
import { normalizarActividad, errorActividad } from '../assets/js/domain/informe_brigada_actividad.js';
import {
  ESQUEMA_GUARDADO, COL_GUARDADOS, TIPO_SUBIDA, ORIGENES, ESTADOS_GUARDADO, TIPOS, TOPES_GUARDADOS, CLAVES_META, PATRONES,
  CLAVES_ORDEN_TODOS, nuevoIdGuardado, idGenerado, siguienteReemplazo, errorTitulo, normalizarTitulo, estadoPdf, esIdGuardado,
  rutaGuardado, esRutaGuardado, tipoPorBytes, motivoTipoInvalido, validarTamano, nombreLimpio, nombreDescarga, nombreGenerado,
  hoyColombia, fechaColombia, errorFecha, equipoRefDe, validarMeta, planSubido, planGenerado, planRetiro, documentoAGuardado,
  ordenarGuardados, filasTodos, filtrarTodos, ordenarTodos, resumenTodos, tamanoLegible, etiquetaFila, cambiarInformeEnTodos
} from '../assets/js/domain/informe_brigada_guardados.js';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const leer = (p) => readFileSync(resolve(RAIZ, p), 'utf8');
const H = 'ab'.repeat(32);
const H2 = 'cd'.repeat(32);
const HOY = '2026-12-18';
const MIB50 = 50 * 1024 * 1024;
const EQUIPO = { transformador_id: 'tx-prueba-1', matricula: 'T9-Z/Z-PRU', subestacion: 'Prueba Norte', serie: 'SERIE-PRUEBA-001' };
const esCodigo = (cod) => (e) => e instanceof ErrorIBR && e.codigo === cod;

/* ── bytes sintéticos ───────────────────────────────────────────────────────── */
const ascii = (t) => [...t].map((c) => c.charCodeAt(0));
const utf16 = (t) => [...t].flatMap((c) => [c.charCodeAt(0), 0]);
const relleno = (n) => new Array(n).fill(0x20);
const PDF = new Uint8Array(ascii('%PDF-1.7\n%ensayo\n%%EOF\n'));
const ZIP = [0x50, 0x4B, 0x03, 0x04];
const OLE = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];
const DOCX = new Uint8Array([...ZIP, ...relleno(26), ...ascii('[Content_Types].xml'), ...relleno(40), ...ascii('word/document.xml'), ...relleno(10)]);
const XLSX = new Uint8Array([...ZIP, ...relleno(26), ...ascii('xl/workbook.xml'), ...relleno(10)]);
const DOC = new Uint8Array([...OLE, ...relleno(500), ...utf16('Root Entry'), ...relleno(30), ...utf16('WordDocument'), ...relleno(30)]);
const XLS = new Uint8Array([...OLE, ...relleno(500), ...utf16('Workbook'), ...relleno(30)]);
const CIFRADO = new Uint8Array([...OLE, ...relleno(500), ...utf16('EncryptionInfo'), ...relleno(10), ...utf16('EncryptedPackage'), ...relleno(30)]);
const JPEG = new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, ...relleno(20)]);
const PNG = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, ...relleno(20)]);

/* ── planes base ────────────────────────────────────────────────────────────── */
const GID = 'g' + 'A1b2C3d4E5f6G7h8I9j0';
const AID = 'a' + 'Z9y8X7w6V5u4T3s2R1q0';
const baseSubido = (extra = {}) => planSubido({
  gid: GID, aid: AID, equipo: EQUIPO, tipo: 'pdf', nombre: 'Informe final.pdf', tamano: 1000, huella: H,
  titulo: 'Mantenimiento de rutina PSM.', fecha: '2026-12-01', nota: '  Nota de ensayo  ', hoy: HOY, ...extra
});
const INFORME = {
  id: 'ib_inf_1', estado: 'emitido', version: 1, actividad: 'Actualización y repotenciación del sistema de refrigeración.',
  equipo_ref: { ...EQUIPO }
};
const VERSION = { version: 1, huella: H2, en: '2026-12-18T04:30:00Z', emitidoPor: { uid: 'ib_editor', nombre: 'Editor Prueba' } };
const baseGenerado = (extra = {}) => planGenerado({ informe: INFORME, versionDoc: VERSION, aid: AID, huella: H, tamano: 2000, hoy: HOY, ...extra });
/** validarMeta de unos datos cambiados (gid del plan, salvo que se diga otro). */
const conCambio = (plan, cambios, gid = plan.gid) => validarMeta({ ...plan.datos, ...cambios }, { gid, hoy: HOY });

describe('1-3 · ids y rutas', () => {
  test('nuevoIdGuardado cumple el patrón de la regla; 1000 sin repetir', () => {
    const re = new RegExp(PATRONES.gidSubido);
    const vistos = new Set();
    for (let i = 0; i < 1000; i++) { const g = nuevoIdGuardado(); assert.match(g, re); vistos.add(g); }
    assert.equal(vistos.size, 1000);
  });

  test('idGenerado: base y reemplazos; lanza con id, versión o reemplazo inválidos', () => {
    assert.equal(idGenerado('ib_inf_1', 1), 'ib_inf_1_v1_pdf');
    assert.equal(idGenerado('ib_inf_1', 1, 2), 'ib_inf_1_v1_pdf_r2');
    assert.equal(idGenerado('ib_inf_1', 9999, 9), 'ib_inf_1_v9999_pdf_r9');
    assert.equal(idGenerado('x'.repeat(64), 1), 'x'.repeat(64) + '_v1_pdf');
    for (const [id, v, r] of [['a/b', 1, 0], ['x'.repeat(65), 1, 0], ['', 1, 0], ['ib_inf_1', 0, 0], ['ib_inf_1', 10000, 0],
      ['ib_inf_1', 1.5, 0], ['ib_inf_1', '1', 0], ['ib_inf_1', 1, -1], ['ib_inf_1', 1, 10], ['ib_inf_1', 1, 1.5]]) {
      assert.throws(() => idGenerado(id, v, r), esCodigo('validacion'), JSON.stringify([id, v, r]));
    }
    const re = new RegExp(PATRONES.gidGenerado);
    for (const g of ['ib_inf_1_v1_pdf', 'ib_inf_1_v1_pdf_r9', 'x'.repeat(64) + '_v9999_pdf']) assert.match(g, re);
    for (const g of ['ib_inf_1_v0_pdf', 'ib_inf_1_v1_pdf_r0', 'ib_inf_1_v1_pdf_r10', 'x'.repeat(65) + '_v1_pdf', 'ib_inf_1_v01_pdf']) assert.doesNotMatch(g, re);
  });

  test('siguienteReemplazo: sin metas, vigente, retirados en cadena, agotado; otra versión no cuenta', () => {
    const g = (version, reemplazo, estado = 'vigente') => ({ id: idGenerado('ib_inf_1', version, reemplazo), origen: 'generado', version, reemplazo, estado });
    assert.deepEqual(siguienteReemplazo([], 1), { reemplazo: 0 });
    const base = g(1, 0);
    assert.deepEqual(siguienteReemplazo([base], 1), { vigente: base });
    assert.deepEqual(siguienteReemplazo([g(1, 0, 'retirado')], 1), { reemplazo: 1 });
    assert.deepEqual(siguienteReemplazo([g(1, 0, 'retirado'), g(1, 1, 'retirado')], 1), { reemplazo: 2 });
    const r1 = g(1, 1);
    assert.deepEqual(siguienteReemplazo([g(1, 0, 'retirado'), r1], 1), { vigente: r1 });
    assert.deepEqual(siguienteReemplazo([g(1, 9, 'retirado'), g(1, 8, 'retirado')], 1), { agotado: true });
    assert.deepEqual(siguienteReemplazo([g(2, 0), g(2, 1, 'retirado')], 1), { reemplazo: 0 }, 'las de la versión 2 no cuentan para la 1');
    assert.deepEqual(siguienteReemplazo([{ ...g(1, 0), origen: 'subido' }], 1), { reemplazo: 0 }, 'un subido no cuenta');
  });

  test('esIdGuardado, rutaGuardado y esRutaGuardado', () => {
    assert.equal(esIdGuardado(GID), true);
    assert.equal(esIdGuardado('ib_inf_1_v1_pdf_r1'), true);
    for (const g of ['', 'g123', 'G' + 'a'.repeat(20), 'ib_inf_1_v1_pdf_r0', null, 7]) assert.equal(esIdGuardado(g), false, String(g));
    assert.equal(rutaGuardado(GID, AID), COL_GUARDADOS + '/' + GID + '/' + AID);
    assert.throws(() => rutaGuardado('x', AID), esCodigo('validacion'));
    assert.throws(() => rutaGuardado(GID, 'foto.pdf'), esCodigo('validacion'));
    const ruta = rutaGuardado(GID, AID);
    assert.equal(esRutaGuardado(ruta, GID), true);
    assert.equal(esRutaGuardado(ruta, 'g' + 'B'.repeat(20)), false, 'gid ajeno');
    assert.equal(esRutaGuardado(COL_GUARDADOS + '/' + GID + '/' + 'b'.repeat(21), GID), false, 'aid sin «a»');
    assert.equal(esRutaGuardado(COL_GUARDADOS + '/' + GID + '/a' + 'b'.repeat(19), GID), false, 'aid de 19');
    assert.equal(esRutaGuardado(COL_GUARDADOS + '/' + GID + '/' + AID + '/x', GID), false);
    assert.equal(esRutaGuardado('otra/' + GID + '/' + AID, GID), false);
  });
});

describe('4-6 · tipos por los BYTES, tamaño y nombres', () => {
  test('tipoPorBytes y motivoTipoInvalido (cada caso con su motivo en español)', () => {
    assert.equal(tipoPorBytes(PDF), 'pdf');
    assert.equal(tipoPorBytes(new Uint8Array(ascii('%PDF'))), null, '4 bytes no bastan');
    assert.equal(tipoPorBytes(DOCX), 'docx');
    assert.equal(tipoPorBytes(XLSX), null);
    assert.match(motivoTipoInvalido(XLSX), /comprimido/);
    assert.equal(tipoPorBytes(DOC), 'doc');
    assert.equal(tipoPorBytes(XLS), null);
    assert.match(motivoTipoInvalido(XLS), /no es Word/);
    assert.equal(tipoPorBytes(CIFRADO), null);
    assert.match(motivoTipoInvalido(CIFRADO), /protegido con contraseña/);
    assert.match(motivoTipoInvalido(JPEG), /imagen/);
    assert.match(motivoTipoInvalido(PNG), /imagen/);
    assert.equal(motivoTipoInvalido(new Uint8Array(0)), 'El archivo está vacío.');
    assert.equal(motivoTipoInvalido(new Uint8Array(ascii('hola, no soy un informe'))), 'Solo se cargan informes en PDF o en Word (.docx o .doc).');
    assert.equal(motivoTipoInvalido(PDF), null);
    // «WordDocument» en ASCII (no en UTF-16LE) no hace Word a un OLE.
    assert.equal(tipoPorBytes(new Uint8Array([...OLE, ...ascii('WordDocument')])), null);
    // El nombre puede estar al final del arreglo (búsqueda en TODO el archivo).
    assert.equal(tipoPorBytes(new Uint8Array([...ZIP, ...relleno(5000), ...ascii('word/document.xml')])), 'docx');
    assert.equal(tipoPorBytes(new Uint8Array([...ZIP, ...relleno(5000), ...ascii('word/document.xm')])), null);
  });

  test('DAT-5: un Word con macros (.docm) no pasa por .docx, con su propio motivo', () => {
    const DOCM = new Uint8Array([...ZIP, ...relleno(26), ...ascii('[Content_Types].xml'), ...relleno(40), ...ascii('word/document.xml'),
      ...relleno(30), ...ascii('word/vbaProject.bin'), ...relleno(10)]);
    assert.equal(tipoPorBytes(DOCM), null, 'servido como .docx, Word no lo abre');
    assert.match(motivoTipoInvalido(DOCM), /con macros \(\.docm\)/);
    assert.match(motivoTipoInvalido(DOCM), /como \.docx sin macros o como PDF/);
    assert.equal(tipoPorBytes(DOCX), 'docx', 'el .docx normal sigue pasando');
  });

  test('DAT-5: con un ZIP de verdad se miran las ENTRADAS (directorio central): un .zip que guarda un .docx no es Word', async () => {
    const zip = async (entradas, compresion = 'DEFLATE') => {
      const z = new JSZip();
      for (const [nombre, contenido] of entradas) z.file(nombre, contenido);
      return z.generateAsync({ type: 'uint8array', compression: compresion });
    };
    const docx = await zip([['[Content_Types].xml', '<Types/>'], ['_rels/.rels', '<Relationships/>'], ['word/document.xml', '<w:document/>']]);
    assert.equal(tipoPorBytes(docx), 'docx');
    assert.equal(motivoTipoInvalido(docx), null);
    // El .docx guardado SIN comprimir dentro de otro .zip: sus nombres se leen en los bytes, pero no son entradas.
    const envuelto = await zip([['Informe de ensayo.docx', docx], ['leame.txt', 'ensayo']], 'STORE');
    assert.equal(tipoPorBytes(envuelto), null, 'servido como .docx, Word no lo abre');
    assert.match(motivoTipoInvalido(envuelto), /comprimido/);
    const docm = await zip([['[Content_Types].xml', '<Types/>'], ['word/document.xml', '<w:document/>'], ['word/vbaProject.bin', 'macros']]);
    assert.equal(tipoPorBytes(docm), null);
    assert.match(motivoTipoInvalido(docm), /con macros \(\.docm\)/);
    // Un .docx de verdad que trae un .docm incrustado sigue siendo Word (sus entradas no son las del de afuera).
    const conDocmAdentro = await zip([['[Content_Types].xml', '<Types/>'], ['word/document.xml', '<w:document/>'],
      ['word/embeddings/Ensayo.docm', docm]], 'STORE');
    assert.equal(tipoPorBytes(conDocmAdentro), 'docx');
    const xlsx = await zip([['[Content_Types].xml', '<Types/>'], ['xl/workbook.xml', '<workbook/>']]);
    assert.equal(tipoPorBytes(xlsx), null);
    // Con un comentario de ZIP al final también se encuentra el directorio central.
    const conComentario = new Uint8Array(docx.length + 6);
    conComentario.set(docx);
    conComentario.set([6, 0], docx.length - 2);
    conComentario.set(ascii('ensayo'), docx.length);
    assert.equal(tipoPorBytes(conComentario), 'docx');
  });

  test('DAT-5: un Excel o PowerPoint antiguo con un Word INCRUSTADO no es Word (lo dice la clase de su raíz); un Word con un Excel adentro sí', () => {
    /** OLE mínimo: cabecera de 512 (sectores de 512, directorio en el sector 0), la raíz con su clase y el resto. */
    const ole = (clase, resto) => {
      const b = new Uint8Array(1024 + resto.length);
      b.set(OLE, 0);
      b.set([9, 0], 0x1E);                    // sectores de 2^9
      b.set([0, 0, 0, 0], 0x30);              // primer sector del directorio: 0 (en el byte 512)
      b.set(utf16('Root Entry'), 512);
      b.set([22, 0], 512 + 0x40);
      b[512 + 0x42] = 5;                      // tipo raíz
      b.set(clase, 512 + 0x50);
      b.set(resto, 1024);
      return b;
    };
    const guid = (d1, d2, d3, d4) => [d1 & 255, (d1 >>> 8) & 255, (d1 >>> 16) & 255, d1 >>> 24, d2 & 255, d2 >>> 8, d3 & 255, d3 >>> 8, ...d4];
    const OFFICE = [0xC0, 0, 0, 0, 0, 0, 0, 0x46];
    const EXCEL = guid(0x20820, 0, 0, OFFICE);       // Excel.Sheet.8
    const EXCEL95 = guid(0x20810, 0, 0, OFFICE);     // Excel.Sheet.5
    const POWERPOINT = guid(0x64818D10, 0x4F9B, 0x11CF, [0x86, 0xEA, 0x00, 0xAA, 0x00, 0xB9, 0x29, 0xE8]);   // PowerPoint.Show.8
    const WORD = guid(0x20906, 0, 0, OFFICE);        // Word.Document.8
    const conWord = [...relleno(40), ...utf16('WordDocument'), ...relleno(40)];
    for (const [nombre, clase] of [['xls', EXCEL], ['xls de Excel 95', EXCEL95], ['ppt', POWERPOINT]]) {
      const b = ole(clase, conWord);
      assert.equal(tipoPorBytes(b), null, nombre + ' con un Word incrustado');
      assert.match(motivoTipoInvalido(b), /no es Word/, nombre);
    }
    assert.equal(tipoPorBytes(ole(WORD, [...conWord, ...utf16('Workbook'), ...relleno(10)])), 'doc', 'Word con un Excel incrustado');
    assert.equal(tipoPorBytes(ole(new Array(16).fill(0), conWord)), 'doc', 'raíz sin clase (otros programas): sigue por «WordDocument»');
    assert.equal(tipoPorBytes(DOC), 'doc', 'cabecera ilegible: como antes');
  });

  test('DAT-6: lo que se llama .pdf o .doc y no lo es por dentro recibe un motivo que no contradice a la persona', () => {
    const GENERICO = 'Solo se cargan informes en PDF o en Word (.docx o .doc).';
    const pdfCon = (antes) => new Uint8Array([...antes, ...PDF]);
    for (const [nombre, antes] of [['BOM', [0xEF, 0xBB, 0xBF]], ['salto de línea', [0x0A]], ['espacio', [0x20]],
      ['cabecera HTTP', ascii('HTTP/1.1 200 OK\r\nContent-Type: application/pdf\r\n\r\n')], ['1000 bytes', relleno(1000)]]) {
      assert.equal(tipoPorBytes(pdfCon(antes)), null, nombre);
      assert.match(motivoTipoInvalido(pdfCon(antes)), /PDF trae datos de más antes de su encabezado/, nombre);
    }
    assert.equal(motivoTipoInvalido(pdfCon(relleno(2000))), GENERICO, 'más allá de 1024 bytes ya no se reconoce como PDF');
    const rtf = new Uint8Array(ascii('{\\rtf1\\ansi\\deff0 {\\fonttbl {\\f0 Arial;}} Informe de ensayo}'));
    assert.match(motivoTipoInvalido(rtf), /RTF \(texto enriquecido\), no un Word/);
    assert.match(motivoTipoInvalido(new Uint8Array([0xEF, 0xBB, 0xBF, ...ascii('{\\rtf1 x}')])), /RTF/, 'con BOM');
    for (const html of ['<html xmlns:w="urn:schemas-microsoft-com:office:word"><body>Informe</body></html>',
      '\r\n<!DOCTYPE html><html><body>x</body></html>', 'MIME-Version: 1.0\r\nContent-Type: multipart/related; boundary="x"\r\n',
      '<?xml version="1.0"?><?mso-application progid="Word.Document"?><w:wordDocument></w:wordDocument>']) {
      assert.match(motivoTipoInvalido(new Uint8Array(ascii(html))), /página web o un XML guardado con nombre de Word/, html.slice(0, 30));
    }
    assert.equal(motivoTipoInvalido(new Uint8Array(ascii('hola, no soy un informe'))), GENERICO, 'lo demás sigue con el motivo general');
  });

  test('validarTamano: 0, 1, 50 MiB y 50 MiB + 1 (sin reservar memoria)', () => {
    assert.deepEqual(validarTamano(0), ['El archivo está vacío.']);
    assert.deepEqual(validarTamano(1.5), ['El archivo está vacío.']);
    assert.deepEqual(validarTamano(1), []);
    assert.deepEqual(validarTamano(MIB50), []);
    assert.deepEqual(validarTamano(MIB50 + 1), ['El archivo pesa 50,1 MB; el máximo es 50 MB.'], 'DAT-7: «50,0» no explicaba el rechazo');
    assert.deepEqual(validarTamano(MIB50 + 52428), ['El archivo pesa 50,1 MB; el máximo es 50 MB.']);
    assert.deepEqual(validarTamano(MIB50 + 52429), ['El archivo pesa 50,1 MB; el máximo es 50 MB.']);
    assert.deepEqual(validarTamano(60 * 1024 * 1024), ['El archivo pesa 60,0 MB; el máximo es 50 MB.']);
    assert.equal(TOPES_GUARDADOS.archivo, MIB50);
  });

  test('nombreLimpio, nombreDescarga y nombreGenerado', () => {
    assert.equal(nombreLimpio('C:\\fakepath\\Informe.pdf', 'pdf'), 'Informe.pdf');
    assert.equal(nombreLimpio('carpeta/sub/Informe.pdf', 'pdf'), 'Informe.pdf');
    assert.equal(nombreLimpio('Informe\u202Efdp.apk', 'pdf'), 'Informefdp.apk.pdf');
    assert.equal(nombreLimpio('In\u200Bfor\uFEFFme\u0007 \u00ADfinal\u2066.pdf', 'pdf'), 'Informe final.pdf');
    assert.equal(nombreLimpio('Con\u2060unión.pdf', 'pdf'), 'Conunión.pdf');
    assert.equal(nombreLimpio('acta.docx', 'pdf'), 'acta.docx.pdf');
    assert.equal(nombreLimpio('acta.docx', 'doc'), 'acta.docx.doc', '.doc y .docx son distintos');
    assert.equal(nombreLimpio('acta.doc', 'docx'), 'acta.doc.docx');
    assert.equal(nombreLimpio('x.PDF', 'pdf'), 'x.PDF');
    assert.equal(nombreLimpio('  dos   espacios .pdf ', 'pdf'), 'dos espacios .pdf');
    assert.equal(nombreLimpio('e\u0301xito.pdf', 'pdf'), '\u00E9xito.pdf', 'NFC');
    const largo = nombreLimpio('a'.repeat(300) + '.pdf', 'pdf');
    assert.equal(largo.length, 180);
    assert.ok(largo.endsWith('.pdf'));
    const emojis = nombreLimpio('😀'.repeat(100) + '.pdf', 'pdf');
    assert.ok(emojis.length <= 180 && emojis.endsWith('.pdf'));
    assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(emojis), 'no deja una mitad de emoji');
    assert.equal(nombreLimpio('', 'pdf'), 'informe.pdf');
    assert.equal(nombreLimpio(null, 'docx'), 'informe.docx');
    assert.equal(nombreLimpio('\u202E\u200B', 'doc'), 'informe.doc');
    assert.equal(nombreLimpio('.pdf', 'pdf'), 'informe.pdf');
    // DAT-8: los invisibles que ya quita la actividad, la marca árabe, el unidor de grafemas y las etiquetas.
    assert.equal(nombreLimpio('Informe\u3164\u3164\u3164', 'pdf'), 'Informe.pdf');
    for (const c of ['\u3164', '\u115F', '\u1160', '\uFFA0', '\u180E', '\u061C', '\u034F', '\u{E0041}', '\u{E007F}']) {
      assert.equal(nombreLimpio(c + c, 'pdf'), 'informe.pdf', 'U+' + c.codePointAt(0).toString(16) + ': no se ve como «.pdf» solo');
      assert.equal(nombreLimpio('ac' + c + 'ta', 'doc'), 'acta.doc', 'U+' + c.codePointAt(0).toString(16));
    }
    // Lo que deja nombreLimpio siempre lo acepta la meta.
    for (const sucio of ['Informe\u202Efdp.apk', 'línea\nnueva\u0007.txt', '\u200E\u200F\u2066\u2069', 'ñ'.repeat(300), '😀'.repeat(200), 'ok.pdf']) {
      assert.deepEqual(conCambio(baseSubido(), { nombre: nombreLimpio(sucio, 'pdf') }), [], JSON.stringify(sucio));
    }
    assert.equal(nombreDescarga({ nombre: 'a:b*c?d"e<f>g|h.pdf', tipo: 'pdf' }), 'a_b_c_d_e_f_g_h.pdf');
    assert.equal(nombreDescarga({ nombre: 'Informe\u202Efdp.apk', tipo: 'pdf' }), 'Informefdp.apk.pdf');
    assert.equal(nombreGenerado('T9-Z/Z-PRU', 1), 'INFORME T9-Z_Z-PRU v1.pdf');
    assert.equal(nombreGenerado('T9-Z/Z-PRU', 12), 'INFORME T9-Z_Z-PRU v12.pdf');
  });

  test('PAN-7: sin Object.hasOwn (Safari < 15.4) se valida y se planea igual', () => {
    const original = Object.hasOwn;
    delete Object.hasOwn;
    try {
      assert.equal(typeof Object.hasOwn, 'undefined');
      assert.equal(baseSubido().gid, GID);
      assert.deepEqual(validarMeta(baseSubido().datos, { gid: GID, hoy: HOY }), []);
      assert.ok(conCambio(baseSubido(), { tipo: 'exe' }).some((e) => /Solo se guardan PDF o Word/.test(e)));
    } finally {
      Object.hasOwn = original;
    }
  });

  test('tamanoLegible', () => {
    assert.equal(tamanoLegible(12), '12 B');
    assert.equal(tamanoLegible(850 * 1024), '850 KB');
    assert.equal(tamanoLegible(Math.round(2.3 * 1024 * 1024)), '2,3 MB');
    assert.equal(tamanoLegible(-1), '');
  });
});

describe('7-8 · fechas de Colombia, equipo, título y estado del PDF', () => {
  test('fechaColombia y hoyColombia (UTC-5)', () => {
    assert.equal(fechaColombia('2026-12-18T04:30:00Z'), '2026-12-17');
    assert.equal(fechaColombia('2026-12-18T05:00:00Z'), '2026-12-18');
    assert.equal(fechaColombia({ seconds: Date.parse('2026-12-18T04:30:00Z') / 1000 }), '2026-12-17');
    assert.equal(fechaColombia({ toDate: () => new Date('2026-12-18T12:00:00Z') }), '2026-12-18');
    assert.equal(fechaColombia(new Date('2026-01-01T03:00:00Z')), '2025-12-31');
    assert.equal(fechaColombia('2026-12-05'), '2026-12-05', 'una fecha sola se deja igual');
    assert.equal(fechaColombia(null), '');
    assert.equal(fechaColombia('no es fecha'), '');
    assert.equal(hoyColombia(Date.parse('2026-12-18T04:59:59Z')), '2026-12-17');
    assert.equal(hoyColombia(Date.parse('2026-12-18T05:00:00Z')), '2026-12-18');
    assert.match(hoyColombia(), /^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/);
  });

  test('errorFecha: hoy sí; mañana futura; 30/02 y 29/02 de año no bisiesto no existen; formato', () => {
    const hoy = hoyColombia();
    const manana = new Date(Date.parse(hoy + 'T12:00:00Z') + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    assert.equal(errorFecha(hoy), null);
    assert.equal(errorFecha(manana), 'La fecha del informe no puede ser futura.');
    assert.equal(errorFecha('2026-12-19', { hoy: HOY }), 'La fecha del informe no puede ser futura.');
    assert.equal(errorFecha('2026-12-18', { hoy: HOY }), null);
    assert.equal(errorFecha('2026-02-30', { hoy: HOY }), 'Esa fecha no existe.');
    assert.equal(errorFecha('2026-04-31', { hoy: HOY }), 'Esa fecha no existe.');
    assert.equal(errorFecha('2026-02-29', { hoy: HOY }), 'Esa fecha no existe.', 'la regla lo deja pasar: aquí se frena');
    assert.equal(errorFecha('2024-02-29', { hoy: HOY }), null);
    assert.equal(errorFecha('2000-02-29', { hoy: HOY }), null);
    for (const f of ['1999-12-31', '18/12/2026', '2026-1-05', '', null, 2026 * 10000 + 1218]) {
      assert.equal(errorFecha(f, { hoy: HOY }), 'Escriba la fecha del informe (día, mes y año).', String(f));
    }
  });

  test('equipoRefDe: recorta, cuatro claves, sin matrícula lanza; usa `.equipo_ref` de normalizarEquipoRef', () => {
    const e = equipoRefDe({ transformador_id: ' tx-1 ', matricula: ' T9-Z/Z-PRU ', subestacion: ' Prueba ', serie: ' S-1 ', zona: 'X', salud: { numero: 3 } });
    assert.deepEqual(e, { transformador_id: 'tx-1', matricula: 'T9-Z/Z-PRU', subestacion: 'Prueba', serie: 'S-1' });
    assert.deepEqual(Object.keys(e), ['transformador_id', 'matricula', 'subestacion', 'serie']);
    assert.ok(!('errores' in e) && !('equipo_ref' in e));
    assert.deepEqual(equipoRefDe({ matricula: 'T9-Z/Z-PRU' }), { transformador_id: '', matricula: 'T9-Z/Z-PRU', subestacion: '', serie: '' });
    assert.throws(() => equipoRefDe({ transformador_id: 'tx-1' }), (x) => esCodigo('validacion')(x) && /no tiene matrícula/.test(x.message));
    assert.throws(() => equipoRefDe(null), esCodigo('validacion'));
    assert.throws(() => equipoRefDe({ matricula: 'M'.repeat(41) }), esCodigo('validacion'));
  });

  test('errorTitulo y normalizarTitulo son los de la actividad', () => {
    for (const t of ['  Cambio de  bujes ', 'ab', 'x'.repeat(201), 'Primera\nSegunda', 'Mantenimiento de rutina PSM.']) {
      assert.equal(errorTitulo(t), errorActividad(t), JSON.stringify(t));
      assert.equal(normalizarTitulo(t), normalizarActividad(t), JSON.stringify(t));
    }
  });

  test('estadoPdf: retirado, sin informe, anulado, versión anterior, en corrección y vigente', () => {
    const g = { version: 1, estado: 'vigente' };
    assert.deepEqual(estadoPdf({ ...g, estado: 'retirado' }, INFORME), { clave: 'retirado', texto: 'PDF retirado', clase: 'chip--danger' });
    assert.deepEqual(estadoPdf(g, null), { clave: 'sin_confirmar', texto: 'No se pudo confirmar el estado del informe', clase: 'chip--warn' });
    assert.deepEqual(estadoPdf(g, { estado: 'anulado', version: 1 }), { clave: 'anulado', texto: 'Informe anulado', clase: 'chip--danger' });
    assert.deepEqual(estadoPdf(g, { estado: 'emitido', version: 3 }), { clave: 'anterior', texto: 'Versión anterior: el informe ya va en la versión 3', clase: 'chip--warn' });
    assert.deepEqual(estadoPdf(g, { estado: 'borrador', version: 1 }), { clave: 'correccion', texto: 'Última versión emitida; el informe está en corrección', clase: 'chip--warn' });
    assert.deepEqual(estadoPdf(g, { estado: 'emitido', version: 1 }), { clave: 'vigente', texto: 'PDF de SGM · versión 1', clase: 'chip--success' });
    assert.equal(estadoPdf({ ...g, estado: 'retirado' }, { estado: 'anulado', version: 1 }).clave, 'retirado', 'retirado manda');
  });
});

describe('9 · validarMeta: la regla en JS, en las DOS direcciones', () => {
  test('los planes base pasan', () => {
    assert.deepEqual(validarMeta(baseSubido().datos, { gid: GID, hoy: HOY }), []);
    const g = baseGenerado();
    assert.deepEqual(validarMeta(g.datos, { gid: g.gid, hoy: HOY }), []);
    assert.deepEqual(validarMeta(baseSubido({ almacen: 'local' }).datos, { gid: GID, almacen: 'local', hoy: HOY }), []);
  });

  test('claves exactas, esquema, origen, tipo y almacén', () => {
    const p = baseSubido();
    const sinUna = { ...p.datos }; delete sinUna.nota;
    assert.notDeepEqual(validarMeta(sinUna, { gid: GID, hoy: HOY }), []);
    assert.notDeepEqual(conCambio(p, { otra: 1 }), []);
    assert.notDeepEqual(validarMeta({ ...p.datos, subidoPor: null, en: null }, { gid: GID, hoy: HOY }), [], 'subidoPor y en los pone el repositorio');
    assert.notDeepEqual(conCambio(p, { esquema: 'ibg@2' }), []);
    assert.notDeepEqual(conCambio(p, { origen: 'raro' }), []);
    assert.notDeepEqual(conCambio(p, { tipo: 'xls' }), []);
    assert.notDeepEqual(conCambio(p, { tipo: 'toString' }), [], 'nada de propiedades heredadas');
    assert.deepEqual(conCambio(p, { tipo: 'docx' }), []);
    assert.deepEqual(conCambio(p, { tipo: 'doc' }), []);
    assert.notDeepEqual(conCambio(p, { almacen: 'firestore' }), []);
    assert.notDeepEqual(validarMeta(p.datos, { gid: GID, almacen: 'local', hoy: HOY }), []);
  });

  test('nombre: 180 sí, 181 no, vacío no; controles y marcas invisibles no', () => {
    const p = baseSubido();
    assert.deepEqual(conCambio(p, { nombre: 'x'.repeat(176) + '.pdf' }), []);
    assert.notDeepEqual(conCambio(p, { nombre: 'x'.repeat(177) + '.pdf' }), []);
    assert.notDeepEqual(conCambio(p, { nombre: '' }), []);
    assert.notDeepEqual(conCambio(p, { nombre: 7 }), []);
    for (const c of ['\u202E', '\u200B', '\uFEFF', '\n', '\u0000', '\u007F', '\u0085', '\u00AD', '\u2060', '\u2066']) {
      assert.notDeepEqual(conCambio(p, { nombre: 'Informe' + c + '.pdf' }), [], 'U+' + c.codePointAt(0).toString(16));
    }
    assert.deepEqual(conCambio(p, { nombre: 'Informe final (v2).pdf' }), []);
  });

  test('PATRONES.nombreProhibido (RE2) y la página rechazan la MISMA muestra (un carácter de cada rango)', () => {
    // RE2 → JS: `(?s)` es la bandera s; `\x{…}` es `\u{…}`; matches() compara el texto entero.
    assert.ok(PATRONES.nombreProhibido.startsWith('(?s)'));
    const re2 = new RegExp('^(?:' + PATRONES.nombreProhibido.slice(4).replace(/\\x\{/g, '\\u{') + ')$', 'su');
    const MUESTRA = ['\u0000', '\u0009', '\u000A', '\u001F', '\u007F', '\u0080', '\u009F', '\u00AD', '\u200B', '\u200C', '\u200D', '\u200E', '\u200F',
      '\u202A', '\u202C', '\u202E', '\u2060', '\u2062', '\u2064', '\u2066', '\u2068', '\u2069', '\uFEFF'];
    for (const c of MUESTRA) {
      const n = 'Informe' + c + '.pdf';
      assert.equal(re2.test(n), true, 'la regla niega U+' + c.codePointAt(0).toString(16));
      assert.notDeepEqual(conCambio(baseSubido(), { nombre: n }), [], 'la página niega U+' + c.codePointAt(0).toString(16));
      assert.equal(re2.test(nombreLimpio(n, 'pdf')), false, 'y nombreLimpio lo quita');
    }
    // Con dos saltos de línea ANTES de la marca: sin (?s) la regla no la vería.
    assert.equal(re2.test('a\n\nb\u202E.pdf'), true);
    assert.equal(new RegExp('^(?:' + PATRONES.nombreProhibido.slice(4).replace(/\\x\{/g, '\\u{') + ')$', 'u').test('a\n\nb\u202E.pdf'), false, 'sin la bandera s no se ve (por eso va (?s))');
    for (const ok of ['Informe final (v2).pdf', 'Ñandú über Árbol.docx', '😀 informe.pdf', 'Acta 2\u00BA (copia).pdf']) {
      assert.equal(re2.test(ok), false, ok);
      assert.deepEqual(conCambio(baseSubido(), { nombre: ok }), [], ok);
    }
  });

  test('tamaño, huella, ruta y equipo', () => {
    const p = baseSubido();
    assert.deepEqual(conCambio(p, { tamano: MIB50 }), []);
    assert.notDeepEqual(conCambio(p, { tamano: MIB50 + 1 }), []);
    assert.notDeepEqual(conCambio(p, { tamano: 0 }), []);
    assert.notDeepEqual(conCambio(p, { tamano: 1.5 }), []);
    assert.notDeepEqual(conCambio(p, { huella: 'AB'.repeat(32) }), []);
    assert.notDeepEqual(conCambio(p, { huella: 'ab' }), []);
    assert.notDeepEqual(conCambio(p, { ruta: rutaGuardado('g' + 'X'.repeat(20), AID) }), [], 'ruta de otro gid');
    assert.notDeepEqual(conCambio(p, { ruta: COL_GUARDADOS + '/' + GID + '/foto.pdf' }), []);
    assert.notDeepEqual(conCambio(p, { equipo_ref: { transformador_id: 'tx', subestacion: 'x', serie: 'y' } }), []);
    assert.notDeepEqual(conCambio(p, { equipo_ref: { ...EQUIPO, matricula: '' } }), []);
    assert.notDeepEqual(conCambio(p, { equipo_ref: { ...EQUIPO, matricula: 'M'.repeat(41) } }), []);
    assert.notDeepEqual(conCambio(p, { equipo_ref: { ...EQUIPO, zona: 'X' } }), []);
    assert.deepEqual(conCambio(p, { equipo_ref: { transformador_id: 'tx', matricula: 'M'.repeat(40) } }), []);
  });

  test('SEG-1: subestación y serie con tope (las metas son livianas); sin ellas también sirve', () => {
    const conEquipo = (er) => conCambio(baseSubido(), { equipo_ref: er });
    assert.equal(TOPES_GUARDADOS.subestacion, 120);
    assert.equal(TOPES_GUARDADOS.serie, 80);
    assert.deepEqual(conEquipo({ ...EQUIPO, subestacion: 's'.repeat(120), serie: 'x'.repeat(80) }), []);
    assert.ok(conEquipo({ ...EQUIPO, subestacion: 's'.repeat(121) }).some((e) => /subestación/.test(e)));
    assert.ok(conEquipo({ ...EQUIPO, serie: 'x'.repeat(81) }).some((e) => /serie/.test(e)));
    assert.ok(conEquipo({ ...EQUIPO, serie: 'x'.repeat(900 * 1024) }).length > 0, 'la serie de 900 KB del hallazgo');
    assert.ok(conEquipo({ ...EQUIPO, subestacion: { a: [1, 2, 3] } }).some((e) => /subestación/.test(e)), 'un mapa no es texto');
    assert.ok(conEquipo({ ...EQUIPO, serie: 7 }).some((e) => /serie/.test(e)));
    assert.deepEqual(conEquipo({ transformador_id: 'tx-prueba-1', matricula: 'T9-Z/Z-PRU' }), [], 'sin subestación ni serie');
    assert.throws(() => baseSubido({ equipo: { ...EQUIPO, subestacion: 's'.repeat(121) } }), esCodigo('validacion'));
  });

  test('título: 3 y 200 sí; 2 y 201 no; dos líneas o espacios dobles no', () => {
    const p = baseSubido();
    assert.deepEqual(conCambio(p, { titulo: 'abc' }), []);
    assert.notDeepEqual(conCambio(p, { titulo: 'ab' }), []);
    assert.deepEqual(conCambio(p, { titulo: 'x'.repeat(200) }), []);
    assert.notDeepEqual(conCambio(p, { titulo: 'x'.repeat(201) }), []);
    assert.notDeepEqual(conCambio(p, { titulo: 'Primera línea\nSegunda línea' }), []);
    assert.notDeepEqual(conCambio(p, { titulo: 'Con  dos espacios' }), []);
    assert.notDeepEqual(conCambio(p, { titulo: ' Con espacio al lado' }), []);
  });

  test('nota, fecha, estado y retiro', () => {
    const p = baseSubido();
    assert.deepEqual(conCambio(p, { nota: 'n'.repeat(500) }), []);
    assert.notDeepEqual(conCambio(p, { nota: 'n'.repeat(501) }), []);
    assert.notDeepEqual(conCambio(p, { nota: null }), []);
    assert.notDeepEqual(conCambio(p, { fecha: '2026-12-19' }), [], 'futura (hoy = ' + HOY + ')');
    assert.deepEqual(conCambio(p, { fecha: HOY }), []);
    assert.notDeepEqual(conCambio(p, { fecha: '2026-02-30' }), []);
    assert.notDeepEqual(conCambio(p, { estado: 'retirado' }), []);
    assert.notDeepEqual(conCambio(p, { retiro: { motivo: 'x' } }), []);
  });

  test('subido: nada atado a un informe de SGM; gid con forma de subido', () => {
    const p = baseSubido();
    assert.notDeepEqual(conCambio(p, { informeId: 'ib_inf_1' }), []);
    assert.notDeepEqual(conCambio(p, { version: 1 }), []);
    assert.notDeepEqual(conCambio(p, { reemplazo: 1 }), []);
    assert.notDeepEqual(conCambio(p, { huellaVersion: H2 }), []);
    const g = 'ib_inf_1_v1_pdf';
    assert.notDeepEqual(conCambio(p, { ruta: rutaGuardado(g, AID) }, g), [], 'gid de generado con origen subido');
  });

  test('generado: solo PDF; gid que corresponda (también el reemplazo); reemplazo 0..9; huella de la versión', () => {
    const p = baseGenerado();
    assert.equal(p.gid, 'ib_inf_1_v1_pdf');
    assert.notDeepEqual(conCambio(p, { tipo: 'docx' }), []);
    assert.notDeepEqual(conCambio(p, { ruta: rutaGuardado('ib_inf_1_v2_pdf', AID) }, 'ib_inf_1_v2_pdf'), [], '…_v2_pdf con versión 1');
    const r1 = baseGenerado({ reemplazo: 1 });
    assert.equal(r1.gid, 'ib_inf_1_v1_pdf_r1');
    assert.deepEqual(validarMeta(r1.datos, { gid: r1.gid, hoy: HOY }), []);
    const g2 = 'ib_inf_1_v1_pdf_r2';
    assert.notDeepEqual(conCambio(r1, { ruta: rutaGuardado(g2, AID) }, g2), [], '_r2 con reemplazo 1');
    assert.notDeepEqual(conCambio(p, { reemplazo: 10 }), []);
    assert.notDeepEqual(conCambio(p, { reemplazo: -1 }), []);
    assert.notDeepEqual(conCambio(p, { version: 0 }), []);
    assert.notDeepEqual(conCambio(p, { version: 10000 }), []);
    assert.notDeepEqual(conCambio(p, { huellaVersion: '' }), []);
    assert.notDeepEqual(conCambio(p, { informeId: 'a/b' }), []);
    assert.notDeepEqual(conCambio(p, { ruta: rutaGuardado(GID, AID) }, GID), [], 'gid de subido con origen generado');
  });
});

describe('10-12 · planes y documento', () => {
  const ORDEN = CLAVES_META.filter((k) => k !== 'subidoPor' && k !== 'en');
  test('planSubido: claves en el orden de CLAVES_META; normaliza título, nota y nombre', () => {
    const p = baseSubido({ titulo: '  Mantenimiento   de rutina PSM. ', nombre: 'C:\\fakepath\\Informe\u202E final.pdf' });
    assert.deepEqual(Object.keys(p.datos), ORDEN);
    assert.equal(ORDEN.length, 18);
    assert.equal(p.ruta, COL_GUARDADOS + '/' + GID + '/' + AID);
    assert.equal(p.datos.titulo, 'Mantenimiento de rutina PSM.');
    assert.equal(p.datos.nota, 'Nota de ensayo');
    assert.equal(p.datos.nombre, 'Informe final.pdf');
    assert.equal(p.datos.reemplazo, 0);
    assert.equal(p.datos.almacen, 'storage');
    assert.deepEqual(p.datos.equipo_ref, EQUIPO);
    assert.throws(() => baseSubido({ titulo: 'ab' }), esCodigo('validacion'));
    assert.throws(() => baseSubido({ fecha: '2026-12-19' }), (e) => esCodigo('validacion')(e) && /futura/.test(e.message));
    assert.throws(() => baseSubido({ equipo: { transformador_id: 'tx' } }), esCodigo('validacion'));
    assert.throws(() => baseSubido({ gid: 'malo' }), esCodigo('validacion'));
    assert.throws(() => baseSubido({ tipo: 'xls' }), esCodigo('validacion'));
  });

  test('planGenerado: título y equipo tal cual, fecha de Bogotá, nombre del PDF, huella de la versión; anulado → estado', () => {
    const p = baseGenerado();
    assert.deepEqual(Object.keys(p.datos), ORDEN);
    assert.equal(p.datos.titulo, INFORME.actividad);
    assert.deepEqual(p.datos.equipo_ref, INFORME.equipo_ref);
    assert.deepEqual(Object.keys(p.datos.equipo_ref), Object.keys(INFORME.equipo_ref));
    assert.equal(p.datos.fecha, '2026-12-17', 'emitida a las 23:30 de Colombia');
    assert.equal(p.datos.nombre, 'INFORME T9-Z_Z-PRU v1.pdf');
    assert.equal(p.datos.huellaVersion, H2);
    assert.equal(p.datos.origen, 'generado');
    assert.equal(p.datos.tipo, 'pdf');
    assert.equal(p.datos.nota, '');
    assert.equal(p.datos.informeId, 'ib_inf_1');
    assert.equal(p.datos.version, 1);
    assert.equal(baseGenerado({ versionDoc: { ...VERSION, en: null } }).datos.fecha, HOY, 'sin fecha de emisión: hoy');
    assert.throws(() => baseGenerado({ informe: { ...INFORME, estado: 'anulado' } }), (e) => esCodigo('estado')(e) && /anulado/.test(e.message));
    assert.throws(() => baseGenerado({ reemplazo: 10 }), esCodigo('validacion'));
    assert.throws(() => baseGenerado({ informe: { ...INFORME, id: 'a/b' } }), esCodigo('validacion'));
    // Una actividad vieja que no cumple la regla de hoy no se «arregla» en silencio: el plan lo dice.
    assert.throws(() => baseGenerado({ informe: { ...INFORME, actividad: 'Con  dos espacios' } }), esCodigo('validacion'));
  });

  test('planRetiro', () => {
    assert.throws(() => planRetiro({ estado: 'retirado' }, 'Motivo suficientemente largo'), esCodigo('estado'));
    assert.throws(() => planRetiro({ estado: 'vigente' }, 'Motivo 9.'), esCodigo('validacion'));
    assert.throws(() => planRetiro({ estado: 'vigente' }, 'x'.repeat(501)), esCodigo('validacion'));
    assert.deepEqual(planRetiro({ estado: 'vigente' }, '  Motivo ok.  '), { motivo: 'Motivo ok.' });
    assert.deepEqual(planRetiro({ estado: 'vigente' }, 'x'.repeat(500)), { motivo: 'x'.repeat(500) });
  });

  test('documentoAGuardado con Timestamp falso ({ toDate }) y con { seconds }', () => {
    const datos = { ...baseSubido().datos, subidoPor: { uid: 'ib_editor', nombre: 'Editor Prueba', extra: 1 }, en: { toDate: () => new Date('2026-12-18T15:00:00Z') } };
    const g = documentoAGuardado(GID, datos);
    assert.deepEqual(Object.keys(g), ['id', ...CLAVES_META]);
    assert.equal(g.id, GID);
    assert.equal(g.en, '2026-12-18T15:00:00.000Z');
    assert.deepEqual(g.subidoPor, { uid: 'ib_editor', nombre: 'Editor Prueba' });
    assert.equal(g.retiro, null);
    const r = documentoAGuardado(GID, { ...datos, estado: 'retirado', retiro: { motivo: 'Motivo de ensayo', por: { uid: 'ib_admin', nombre: 'Admin' }, en: { seconds: 1, nanoseconds: 0 } }, en: { seconds: 2 } });
    assert.equal(r.estado, 'retirado');
    assert.deepEqual(r.retiro, { motivo: 'Motivo de ensayo', por: { uid: 'ib_admin', nombre: 'Admin' }, en: '1970-01-01T00:00:01.000Z' });
    assert.equal(r.en, '1970-01-01T00:00:02.000Z');
    const sinReemplazo = { ...datos }; delete sinReemplazo.reemplazo;
    assert.equal(documentoAGuardado(GID, sinReemplazo).reemplazo, 0);
    assert.equal(documentoAGuardado(GID, { ...datos, tamano: '15' }).tamano, 15);
    assert.equal(documentoAGuardado(GID, {}).estado, 'vigente');
    assert.deepEqual(documentoAGuardado(GID, {}).equipo_ref, { transformador_id: '', matricula: '', subestacion: '', serie: '' });
  });

  test('ordenarGuardados: más reciente primero; empate por id', () => {
    const l = [{ id: 'b', en: '2026-01-01T00:00:00Z' }, { id: 'c', en: '2026-02-01T00:00:00Z' }, { id: 'a', en: '2026-01-01T00:00:00Z' }, { id: 'd', en: null }];
    assert.deepEqual(ordenarGuardados(l).map((x) => x.id), ['c', 'a', 'b', 'd']);
    assert.deepEqual(l.map((x) => x.id), ['b', 'c', 'a', 'd'], 'no muta');
  });
});

describe('13 · «Todos los informes»: filas, filtros, orden y resumen', () => {
  const inf = (id, estado, version, extra = {}) => ({
    id, estado, version, actividad: 'Actividad ' + id, equipo_ref: { transformador_id: 'tx-' + id, matricula: 'T9-' + id, subestacion: 'Subestación Ñandú ' + id, serie: 'SER-' + id },
    actualizadoEn: '2026-12-1' + version + 'T10:00:00Z', actualizadoPor: { uid: 'ib_editor', nombre: 'Editor Prueba' }, ...extra
  });
  const INFS = [inf('ib_a', 'borrador', 0), inf('ib_b', 'emitido', 2), inf('ib_c', 'borrador', 1)];
  const g = (id, extra) => ({
    id, origen: 'subido', tipo: 'pdf', nombre: 'Archivo ' + id + '.pdf', tamano: 100, huella: H, almacen: 'storage', ruta: '', estado: 'vigente',
    equipo_ref: { transformador_id: 'tx-s', matricula: 'T9-S', subestacion: 'Sur', serie: 'SER-SUBIDO' }, titulo: 'Título de ' + id,
    fecha: '2026-12-01', nota: '', informeId: '', version: 0, reemplazo: 0, huellaVersion: '', retiro: null,
    subidoPor: { uid: 'ib_editor', nombre: 'Editor Prueba' }, en: '2026-12-05T10:00:00Z', ...extra
  });
  const GS = [
    g('gS1'), g('gS2', { estado: 'retirado', retiro: { motivo: 'Motivo de ensayo', por: null, en: null }, nombre: 'Retirado\u202E.pdf', en: '2026-12-06T10:00:00Z' }),
    g('ib_b_v1_pdf', { origen: 'generado', informeId: 'ib_b', version: 1, equipo_ref: INFS[1].equipo_ref, titulo: INFS[1].actividad, en: '2026-12-07T10:00:00Z' }),
    g('ib_b_v2_pdf', { origen: 'generado', informeId: 'ib_b', version: 2, equipo_ref: INFS[1].equipo_ref, titulo: INFS[1].actividad, en: '2026-12-08T10:00:00Z' }),
    g('ib_z_v1_pdf', { origen: 'generado', informeId: 'ib_z', version: 1, equipo_ref: { transformador_id: 'tx-z', matricula: 'T9-Z', subestacion: 'Lejana', serie: 'SER-Z' }, titulo: 'De un informe que no llegó', en: '2026-12-09T10:00:00Z' })
  ];
  const FILAS = filasTodos(INFS, GS);

  test('una fila por informe y por subido; el generado de la versión ACTUAL queda en `pdf`; el ausente va suelto', () => {
    assert.deepEqual(FILAS.map((f) => f.clave), ['i:ib_a', 'i:ib_b', 'i:ib_c', 'g:gS1', 'g:gS2', 'g:ib_z_v1_pdf']);
    const b = FILAS.find((f) => f.clave === 'i:ib_b');
    assert.equal(b.pdf.id, 'ib_b_v2_pdf');
    assert.deepEqual(b.pdfs.map((x) => [x.id, x.estadoPdf.clave]), [['ib_b_v2_pdf', 'vigente'], ['ib_b_v1_pdf', 'anterior']]);
    assert.deepEqual(b.estadoPdf, estadoPdf(b.pdf, INFS[1]));
    assert.equal(FILAS.find((f) => f.clave === 'i:ib_a').pdf, null);
    assert.equal(FILAS.find((f) => f.clave === 'i:ib_a').estadoPdf, null);
    const z = FILAS.find((f) => f.clave === 'g:ib_z_v1_pdf');
    assert.equal(z.clase, 'generado');
    assert.equal(z.estadoPdf.clave, 'sin_confirmar');
    assert.equal(z.meta.id, 'ib_z_v1_pdf');
    const s2 = FILAS.find((f) => f.clave === 'g:gS2');
    assert.equal(s2.nombre, 'Retirado.pdf', 'se pinta limpio (R1-14)');
    assert.equal(s2.fechaInforme, '2026-12-01');
    assert.equal(s2.fecha, '2026-12-01T17:00:00.000Z', 'se ordena por la fecha DEL INFORME (la que se ve), al mediodía de Colombia');
    for (const f of FILAS) for (const k of ['clave', 'clase', 'informeId', 'gid', 'matricula', 'subestacion', 'serie', 'titulo', 'estado', 'version',
      'fecha', 'fechaInforme', 'tipo', 'tamano', 'nombre', 'quien', 'pdf', 'pdfs', 'meta', 'nota', 'estadoPdf', 'buscar']) assert.ok(k in f, f.clave + ' sin ' + k);
  });

  test('DAT-1: «Fecha» ordena por lo que muestra la columna: un informe viejo subido hoy no queda arriba', () => {
    const viejo = g('g' + 'V'.repeat(20), { titulo: 'Informe viejo de 2024', fecha: '2024-03-10', en: '2026-12-18T14:00:00.000Z' });
    const nov = g('g' + 'N'.repeat(20), { titulo: 'Informe de noviembre', fecha: '2026-11-28', en: '2026-12-01T14:00:00.000Z' });
    const informe = inf('ib_q', 'emitido', 1, { actualizadoEn: '2026-12-15T15:00:00.000Z' });
    const desc = ordenarTodos(filasTodos([informe], [viejo, nov]), { clave: 'fecha', asc: false });
    assert.deepEqual(desc.map((f) => f.titulo), ['Actividad ib_q', 'Informe de noviembre', 'Informe viejo de 2024']);
    const asc = ordenarTodos(filasTodos([informe], [viejo, nov]), { clave: 'fecha', asc: true });
    assert.equal(asc[0].fechaInforme, '2024-03-10', 'buscando lo de 2024, sale primero');
    // Tres subidos al mismo equipo, en este orden de subida (el escenario de PAN-2).
    const tres = [['A', '2026-01-10', '2026-12-18T10:00:00Z'], ['B', '2025-06-01', '2026-12-18T11:00:00Z'], ['C', '2025-11-15', '2026-12-18T12:00:00Z']]
      .map(([k, fecha, en]) => g('g' + k.repeat(20), { fecha, en }));
    assert.deepEqual(ordenarTodos(filasTodos([], tres)).map((f) => f.fechaInforme), ['2026-01-10', '2025-11-15', '2025-06-01']);
    // Sin fecha legible: cuándo se subió (nunca se pierde la fila).
    assert.equal(filasTodos([], [g('g' + 'X'.repeat(20), { fecha: '', en: '2026-12-02T10:00:00Z' })])[0].fecha, '2026-12-02T10:00:00Z');
  });

  test('SEG-2: al volver de un informe se cambia SOLO ese informe y sus PDF (lo de «Cargar más» se queda)', () => {
    const viejo = inf('ib_q', 'borrador', 0);
    const otros = [inf('ib_p', 'emitido', 1), viejo, inf('ib_r', 'borrador', 0)];
    const pdfViejo = g('ib_q_v0x', { origen: 'generado', informeId: 'ib_q', version: 1 });
    const ajeno = g('ib_p_v1_pdf', { origen: 'generado', informeId: 'ib_p', version: 1 });
    const subido = g('gSUB');
    const datos = { informes: otros, guardados: [subido, ajeno, pdfViejo] };
    const emitido = inf('ib_q', 'emitido', 1, { actualizadoEn: '2026-12-20T10:00:00Z' });
    const pdfNuevo = g('ib_q_v1_pdf', { origen: 'generado', informeId: 'ib_q', version: 1 });
    const r = cambiarInformeEnTodos(datos, 'ib_q', emitido, [pdfNuevo]);
    assert.deepEqual(r.informes.map((x) => [x.id, x.estado]), [['ib_p', 'emitido'], ['ib_q', 'emitido'], ['ib_r', 'borrador']], 'en su lugar');
    assert.deepEqual(r.guardados.map((x) => x.id), ['gSUB', 'ib_p_v1_pdf', 'ib_q_v1_pdf'], 'los PDF de ese informe se cambian; los demás quedan');
    assert.equal(datos.informes[1], viejo, 'no muta');
    assert.equal(filasTodos(r.informes, r.guardados).find((f) => f.clave === 'i:ib_q').pdf.id, 'ib_q_v1_pdf');
    // Uno que no estaba (recién creado) entra; uno que ya no existe sale.
    assert.deepEqual(cambiarInformeEnTodos(datos, 'ib_nuevo', inf('ib_nuevo', 'borrador', 0), []).informes.map((x) => x.id),
      ['ib_nuevo', 'ib_p', 'ib_q', 'ib_r']);
    const sinQ = cambiarInformeEnTodos(datos, 'ib_q', null, []);
    assert.deepEqual(sinQ.informes.map((x) => x.id), ['ib_p', 'ib_r']);
    assert.deepEqual(sinQ.guardados.map((x) => x.id), ['gSUB', 'ib_p_v1_pdf']);
    // Un `informe` de otro id o un PDF ajeno en la respuesta no se cuelan.
    assert.deepEqual(cambiarInformeEnTodos(datos, 'ib_q', inf('ib_otro', 'borrador', 0), [ajeno]).informes.map((x) => x.id), ['ib_p', 'ib_r']);
    assert.deepEqual(cambiarInformeEnTodos({}, 'ib_q', null, null), { informes: [], guardados: [] });
  });

  test('SEG-3: la nota de un archivo va en la fila y en el buscador (la ve todo el equipo)', () => {
    const conNota = filasTodos([], [g('g' + 'T'.repeat(20), { nota: 'Revisión de campo con la cuadrilla Ñ' })]);
    assert.equal(conNota[0].nota, 'Revisión de campo con la cuadrilla Ñ');
    assert.deepEqual(filtrarTodos(conNota, { texto: 'cuadrilla n' }).map((f) => f.nota), ['Revisión de campo con la cuadrilla Ñ']);
    assert.equal(filasTodos([inf('ib_r', 'borrador', 0)], [])[0].nota, '', 'un informe de SGM no trae nota');
  });

  test('el PDF vigente de una versión vieja no es el `pdf` de un informe que ya va en otra; corrección', () => {
    const solo = filasTodos([inf('ib_b', 'emitido', 2)], [GS[2]]);
    assert.equal(solo[0].pdf, null);
    assert.equal(solo[0].pdfs[0].estadoPdf.clave, 'anterior');
    const corr = filasTodos([inf('ib_c', 'borrador', 1)], [g('ib_c_v1_pdf', { origen: 'generado', informeId: 'ib_c', version: 1 })]);
    assert.equal(corr[0].pdf.id, 'ib_c_v1_pdf');
    assert.equal(corr[0].estadoPdf.clave, 'correccion');
  });

  test('filtrarTodos: texto sin tildes, origen, estado y retirados', () => {
    const claves = (o) => filtrarTodos(FILAS, o).map((f) => f.clave);
    assert.deepEqual(claves({}), ['i:ib_a', 'i:ib_b', 'i:ib_c', 'g:gS1', 'g:ib_z_v1_pdf'], 'retirados fuera');
    assert.deepEqual(claves({ mostrarRetirados: true }), FILAS.map((f) => f.clave));
    assert.deepEqual(claves({ texto: 'ser-subido', mostrarRetirados: true }), ['g:gS1', 'g:gS2'], 'por serie');
    assert.deepEqual(claves({ texto: 'NANDU ib_b' }), ['i:ib_b'], 'por subestación sin tildes, cada palabra');
    assert.deepEqual(claves({ texto: 'titulo de gs1' }), ['g:gS1'], 'por título sin tildes');
    assert.deepEqual(claves({ origen: 'sgm' }), ['i:ib_a', 'i:ib_b', 'i:ib_c', 'g:ib_z_v1_pdf']);
    assert.deepEqual(claves({ origen: 'subidos', mostrarRetirados: true }), ['g:gS1', 'g:gS2']);
    assert.deepEqual(claves({ estado: 'borrador' }), ['i:ib_a']);
    assert.deepEqual(claves({ estado: 'correccion' }), ['i:ib_c']);
    assert.deepEqual(claves({ estado: 'emitido' }), ['i:ib_b']);
    assert.deepEqual(claves({ estado: 'anulado' }), []);
  });

  test('ordenarTodos: por cada clave, en los dos sentidos; empate por la clave de la fila; no muta', () => {
    assert.deepEqual(CLAVES_ORDEN_TODOS, ['fecha', 'equipo', 'titulo', 'estado', 'origen']);
    const porFecha = ordenarTodos(FILAS).map((f) => f.clave);
    assert.equal(porFecha[0], 'i:ib_b', 'actualizado el 12 (lo más reciente)');
    assert.deepEqual(ordenarTodos(FILAS, { clave: 'fecha', asc: true }).map((f) => f.clave)[0], 'g:gS1');
    assert.deepEqual(ordenarTodos(FILAS, { clave: 'equipo', asc: true }).map((f) => f.matricula), ['T9-ib_a', 'T9-ib_b', 'T9-ib_c', 'T9-S', 'T9-S', 'T9-Z']);
    const porOrigen = ordenarTodos(FILAS, { clave: 'origen', asc: true }).map((f) => etiquetaFila(f).origen);
    assert.deepEqual(porOrigen, [...porOrigen].sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' })));
    for (const k of CLAVES_ORDEN_TODOS) assert.equal(ordenarTodos(FILAS, { clave: k }).length, FILAS.length);
    assert.deepEqual(FILAS.map((f) => f.clave)[0], 'i:ib_a', 'no muta');
    const empate = ordenarTodos([{ clave: 'b', fecha: 'x' }, { clave: 'a', fecha: 'x' }]).map((f) => f.clave);
    assert.deepEqual(empate, ['a', 'b']);
  });

  test('resumenTodos y etiquetaFila', () => {
    assert.deepEqual(resumenTodos(FILAS), { informes: 3, subidos: 2, generados: 3, retirados: 1 });
    assert.deepEqual(etiquetaFila(FILAS[1]), { origen: 'Armado en SGM', estado: 'v2 emitido', clase: 'chip--success' });
    assert.deepEqual(etiquetaFila(FILAS[0]), { origen: 'Armado en SGM', estado: 'borrador', clase: 'chip--warn' });
    assert.deepEqual(etiquetaFila(FILAS[2]), { origen: 'Armado en SGM', estado: 'v1 · en corrección', clase: 'chip--warn' });
    assert.deepEqual(etiquetaFila(FILAS[3]), { origen: 'Subido', estado: 'Vigente', clase: 'chip--success' });
    assert.deepEqual(etiquetaFila(FILAS[4]), { origen: 'Subido', estado: 'Retirado', clase: 'chip--danger' });
    assert.deepEqual(etiquetaFila(FILAS[5]), { origen: 'PDF de SGM', estado: 'No se pudo confirmar el estado del informe', clase: 'chip--warn' });
    assert.deepEqual(etiquetaFila({ clase: 'informe', estado: 'anulado', version: 1 }).clase, 'chip--danger');
  });
});

describe('14 · amarres con firestore.rules y storage.rules (el texto exacto)', () => {
  const FS = leer('firestore.rules');
  const ST = leer('storage.rules');
  const ENCABEZADO = 'Archivos guardados del Informe Brigada';
  const bloque = (t, fin) => {
    const i = t.indexOf(ENCABEZADO);
    const j = t.indexOf(fin, i);
    assert.ok(i > 0 && j > i, 'no encontré el bloque de archivos guardados');
    return t.slice(i, j);
  };
  const BF = bloque(FS, 'match /informes_brigada_bin');
  const BS = bloque(ST, '// ── Resto');
  const lit = (p) => "'" + p.replace(/\\/g, '\\\\') + "'";
  const linea = (b, texto) => b.split('\n').some((l) => l.trim() === texto);

  test('un solo bloque en cada archivo', () => {
    assert.equal(FS.split(ENCABEZADO).length, 2);
    assert.equal(ST.split(ENCABEZADO).length, 2);
  });

  test('ibgClaves() = CLAVES_META (orden incluido); esquema; tipos; colección', () => {
    const m = /function ibgClaves\(\) \{\s*return \[([^\]]*)\];/.exec(BF);
    assert.ok(m);
    assert.deepEqual([...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]), [...CLAVES_META]);
    assert.ok(BF.includes(`d.esquema == '${ESQUEMA_GUARDADO}'`));
    const t = /d\.tipo in \[([^\]]*)\]/.exec(BF);
    assert.deepEqual([...t[1].matchAll(/'([^']+)'/g)].map((x) => x[1]), Object.keys(TIPOS));
    assert.ok(BF.includes(`match /${COL_GUARDADOS}/{gid} {`));
    assert.ok(BS.includes(`match /${COL_GUARDADOS}/{gid}/{aid} {`));
    assert.ok(BF.includes(`'^${COL_GUARDADOS}/' + gid + '`));
    assert.deepEqual(ORIGENES, ['subido', 'generado']);
    assert.deepEqual(ESTADOS_GUARDADO, ['vigente', 'retirado']);
    for (const o of ORIGENES) assert.ok(BF.includes(`d.origen == '${o}'`), o);
    for (const e of ESTADOS_GUARDADO) assert.ok(BF.includes(`'${e}'`), e);
  });

  test('los patrones aparecen LITERALES (con las barras dobles del archivo de reglas)', () => {
    for (const k of ['gidSubido', 'fecha', 'nombreProhibido']) assert.ok(BF.includes(lit(PATRONES[k])), 'Firestore: ' + k);
    // En Firestore el aid va al final del patrón de la ruta: '…/' + gid + '/a[A-Za-z0-9]{20}$'.
    assert.ok(BF.includes("'/" + PATRONES.aid.slice(1) + "')"), 'Firestore: aid dentro de la ruta');
    for (const k of ['gidSubido', 'gidGenerado', 'aid']) assert.ok(BS.includes(lit(PATRONES[k])), 'Storage: ' + k);
    // El id de informe del generado es el de las reglas del informe.
    assert.ok(BF.includes("d.informeId.matches('^[A-Za-z0-9_-]{1,64}$')"));
  });

  test('topes en la línea exacta', () => {
    assert.equal(50 * 1024 * 1024, TOPES_GUARDADOS.archivo);
    assert.ok(linea(BF, '&& d.tamano is int && d.tamano >= 1 && d.tamano <= 50 * 1024 * 1024'));
    assert.ok(linea(BS, '&& request.resource.size >= 1 && request.resource.size <= 50 * 1024 * 1024'));
    assert.ok(linea(BF, `return n is string && n.size() >= 1 && n.size() <= ${TOPES_GUARDADOS.nombre}`));
    assert.ok(linea(BF, `&& d.nota is string && d.nota.size() <= ${TOPES_GUARDADOS.nota}`));
    // SEG-1: subestación y serie con tope en la meta (los mismos que errorEquipoRef de validarMeta).
    assert.ok(linea(BF, `return e.get('subestacion', '') is string && e.get('subestacion', '').size() <= ${TOPES_GUARDADOS.subestacion}`));
    assert.ok(linea(BF, `&& e.get('serie', '') is string && e.get('serie', '').size() <= ${TOPES_GUARDADOS.serie};`));
    assert.ok(linea(BF, '&& ibrEquipoRef(d.equipo_ref) && ibgEquipoLiviano(d.equipo_ref)'));
    // SEG-4: en Storage, solo la huella como metadato propio.
    assert.ok(linea(BS, "&& request.resource.metadata.keys().hasOnly(['huella', 'firebaseStorageDownloadTokens']);"));
    assert.ok(linea(BF, `&& d.version is int && d.version >= 1 && d.version <= ${TOPES_GUARDADOS.versionMax}`));
    assert.ok(linea(BF, `&& d.reemplazo is int && d.reemplazo >= 0 && d.reemplazo <= ${TOPES_GUARDADOS.reemplazos}`));
    assert.ok(linea(BF, `allow list: if isTeamMember() && request.query.limit <= ${TOPES_GUARDADOS.lista};`));
    assert.ok(linea(BF, `&& request.resource.data.retiro.motivo.size() >= ${TOPES_GUARDADOS.motivoMin} && request.resource.data.retiro.motivo.size() <= ${TOPES_GUARDADOS.motivoMax}`));
    assert.ok(linea(BS, `&& request.resource.contentType == '${TIPO_SUBIDA}'`));
    assert.ok(TOPES_GUARDADOS.deEquipo <= TOPES_GUARDADOS.lista && TOPES_GUARDADOS.deInforme <= TOPES_GUARDADOS.lista && TOPES_GUARDADOS.porHuella <= TOPES_GUARDADOS.lista);
    assert.ok(TOPES_GUARDADOS.informesPagina <= 200, 'la regla de informes_brigada deja limit <= 200');
    assert.equal(TOPES_GUARDADOS.tituloMin, 3);
    assert.equal(TOPES_GUARDADOS.tituloMax, 200);
  });

  test('nadie borra; Storage no lista, no cambia ni borra; nada abierto a todos', () => {
    assert.ok(linea(BF, 'allow delete: if false;'));
    assert.ok(linea(BS, 'allow list, update, delete: if false;'));
    assert.ok(!/allow read/.test(BS), 'en Storage `read` incluye listar');
    assert.ok(!/if true/.test(BF + BS));
    assert.ok(!/timestamp\.date/.test(BF));
  });
});
