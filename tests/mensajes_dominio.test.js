// Mensajes (chat directo de SGM, `99 §266`) · reglas puras (domain/mensajes.js y domain/mensajes_textos.js).
// Repo público: uids, nombres y números inventados.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import {
  COL_CHAT, TOPES_CHAT, RESUMEN_PAGINA, FOTO_CHAT, ErrorChat, errorChatDesde,
  esUid, esIdMsg, esIdArchivo, esIdConv, idConversacion, miembrosDe, otroMiembro, esMiembro, nuevoId,
  resumenDe, textoParaGuardar, limpiarNombreArchivo, nombreComoJpeg, tipoDeclarado, pareceDocumentoEnTexto,
  tipoPorBytes, esFotoRedibujable, pesoLegible, etiquetaReproducir, errorEnvio, aMs, hayNovedad, vistoPorOtro,
  normalizarConversacion, normalizarMensaje, ordenarMensajes, fusionarMensajes, masViejo, rutaArchivo,
  documentoConversacion, documentoMensaje, cambioEnvio, cambioLeido, documentoAcuerdo, idAcuerdo,
  ventanaSinContacto, archivoAgregadoDespues, MARGEN_ARCHIVO_TARDE_MS
} from '../assets/js/domain/mensajes.js';
import {
  ACUERDO_CHAT, AVISO_FIJO, ESTADO_PAGINA, TEXTOS_CHAT, TEXTOS_CHAT_APROBADOS, MENSAJES_ERROR_CHAT,
  fechaHoraCorta, fechaHoraLarga, textoVisto, textoArchivoAgregadoDespues
} from '../assets/js/domain/mensajes_textos.js';
import { MUESTRAS } from './mensajes_dobles.js';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const leer = (r) => readFileSync(resolve(RAIZ, r), 'utf8');
const A = 'msjAdmin1';
const T = 'msjTecnico1';
const C = 'msjAdmin1__msjTecnico1';
const ID = (c) => c.repeat(20);

describe('identificadores', () => {
  test('idConversacion: el mismo id sin importar el orden; uidA < uidB como el texto de JS', () => {
    assert.equal(idConversacion(A, T), C);
    assert.equal(idConversacion(T, A), C);
    assert.equal(idConversacion('B', 'a'), 'B__a', 'mayúsculas antes que minúsculas (ASCII), igual que en las reglas');
  });
  test('idConversacion: consigo mismo, con guion bajo, vacío o raro → null', () => {
    for (const [a, b] of [[A, A], ['msj_admin', T], ['', T], [A, null], [A, 'x'.repeat(129)], [A, 'ñandú'], [A, 'a/b']]) {
      assert.equal(idConversacion(a, b), null, a + ' · ' + b);
    }
  });
  test('esIdConv y miembrosDe: exigen el orden y dos uids alfanuméricos', () => {
    assert.equal(esIdConv(C), true);
    assert.deepEqual(miembrosDe(C), [A, T]);
    for (const c of ['msjTecnico1__msjAdmin1', 'a__a', 'a__b__c', 'a___b', '__b', 'a__', 'a_b__c', 'a__b ', 12, null]) {
      assert.equal(esIdConv(c), false, String(c));
      assert.equal(miembrosDe(c), null, String(c));
    }
  });
  test('otroMiembro / esMiembro: por id, por conversación (manda el id) o por la lista miembros', () => {
    assert.equal(otroMiembro(C, A), T);
    assert.equal(otroMiembro(C, T), A);
    assert.equal(otroMiembro(C, 'msjTercero1'), null);
    assert.equal(otroMiembro({ id: C, miembros: ['x', 'y'] }, A), T, 'manda el id, no lo que diga el documento');
    assert.equal(otroMiembro({ miembros: [A, T] }, T), A);
    assert.equal(otroMiembro({ miembros: [T, A] }, T), null, 'una lista desordenada no es una conversación válida');
    assert.equal(esMiembro(C, A), true);
    assert.equal(esMiembro(C, ''), false);
  });
  test('nuevoId: 20 letras o dígitos, distintos, con crypto.getRandomValues', () => {
    const vistos = new Set();
    for (let i = 0; i < 500; i++) { const id = nuevoId(); assert.match(id, /^[A-Za-z0-9]{20}$/); vistos.add(id); }
    assert.equal(vistos.size, 500);
    let llamadas = 0;
    const cripto = { getRandomValues(u) { llamadas += 1; for (let i = 0; i < u.length; i++) u[i] = i % 2 ? 255 : 61; return u; } };
    const id = nuevoId(cripto);
    assert.equal(id, '9'.repeat(20), 'los bytes ≥ 248 se descartan (sin sesgo)');
    assert.ok(llamadas >= 1);
    assert.throws(() => nuevoId({}), ErrorChat);
    assert.ok(esIdMsg(nuevoId()) && esIdArchivo(nuevoId() + '_mini'));
    assert.equal(esIdArchivo(ID('a') + '_MINI'), false);
    assert.equal(esIdMsg(ID('a') + 'b'), false);
    assert.equal(esUid('abc_d'), false);
  });
});

describe('texto, resumen y nombres', () => {
  test('resumenDe: el texto entero si cabe en 120 (unidades y puntos de código); si no, vacío', () => {
    assert.equal(RESUMEN_PAGINA, 120);
    assert.equal(resumenDe('hola'), 'hola');
    assert.equal(resumenDe('ñ'.repeat(120)), 'ñ'.repeat(120));
    assert.equal(resumenDe('a'.repeat(121)), '');
    assert.equal(resumenDe('😀'.repeat(60)), '😀'.repeat(60), '60 emojis = 120 unidades');
    assert.equal(resumenDe('😀'.repeat(61)), '', '61 emojis = 122 unidades: no cabe');
    assert.equal(resumenDe(''), '');
    assert.equal(resumenDe(null), '');
    assert.ok(TOPES_CHAT.resumen >= RESUMEN_PAGINA, 'margen bajo el tope de la regla');
  });
  test('textoParaGuardar: normaliza saltos y quita espacios de los bordes', () => {
    assert.equal(textoParaGuardar('  hola\r\nmundo\r  '), 'hola\nmundo');
    assert.equal(textoParaGuardar(null), '');
    assert.equal(textoParaGuardar('  \n'), '', 'un espacio duro solo también es vacío');
  });
  test('limpiarNombreArchivo: sin controles, sin caracteres de dirección ni de ancho cero, sin barras', () => {
    assert.equal(limpiarNombreArchivo('Informe\u202Efdp.apk'), 'Informefdp.apk');
    for (const ch of ['\u200E', '\u200F', '\u202A', '\u202B', '\u202C', '\u202D', '\u2066', '\u2067', '\u2068', '\u2069', '\u200B', '\uFEFF', '\u0000', '\u0007', '\u007F', '\u0085', '/', '\\']) {
      assert.equal(limpiarNombreArchivo('a' + ch + 'b.pdf'), 'ab.pdf', 'U+' + ch.codePointAt(0).toString(16));
    }
    assert.equal(limpiarNombreArchivo('carpeta/sub\\foto.jpg'), 'carpetasubfoto.jpg');
    assert.equal(limpiarNombreArchivo('  acta final.pdf  '), 'acta final.pdf');
    assert.equal(limpiarNombreArchivo(''), 'archivo');
    assert.equal(limpiarNombreArchivo('\u202E\u200F'), 'archivo');
    assert.equal(limpiarNombreArchivo(undefined), 'archivo');
    assert.equal(limpiarNombreArchivo('a\uD800b'), 'ab', 'un sustituto suelto se quita');
  });
  test('limpiarNombreArchivo: corta a 180 caracteres sin partir un emoji', () => {
    const largo = '😀'.repeat(200);
    const r = limpiarNombreArchivo(largo);
    assert.equal(Array.from(r).length, 180);
    assert.equal(r, '😀'.repeat(180));
    assert.equal(Array.from(limpiarNombreArchivo('x'.repeat(500))).length, 180);
  });
  test('lo que queda pasa la expresión de la regla (sin \\p{Cc}, ni dirección, ni barras, 1 a 180)', () => {
    const re = /^[^\p{Cc}\u200E\u200F\u202A-\u202E\u2066-\u2069/\\]{1,180}$/u;
    for (const n of ['Informe\u202Efdp.apk', '', '/', 'a'.repeat(300), 'foto\u0000.jpg', 'Acta № 3 (versión final).xlsx']) {
      assert.match(limpiarNombreArchivo(n), re, JSON.stringify(n));
    }
  });
  test('nombreComoJpeg: misma base con .jpg y ≤ 180', () => {
    assert.equal(nombreComoJpeg('IMG_0001.HEIC'), 'IMG_0001.jpg');
    assert.equal(nombreComoJpeg('captura.png'), 'captura.jpg');
    assert.equal(nombreComoJpeg('sin extension'), 'sin extension.jpg');
    assert.equal(nombreComoJpeg(''), 'archivo.jpg');
    assert.equal(Array.from(nombreComoJpeg('z'.repeat(400) + '.jpeg')).length, 180);
  });
  test('tipoDeclarado: solo ASCII imprimible de 0 a 100 (si no, vacío)', () => {
    assert.equal(tipoDeclarado('image/jpeg'), 'image/jpeg');
    assert.equal(tipoDeclarado(''), '');
    assert.equal(tipoDeclarado('text/html\u0000'), '');
    assert.equal(tipoDeclarado('x'.repeat(101)), '');
    assert.equal(tipoDeclarado('imagen/ñ'), '');
    assert.equal(tipoDeclarado(undefined), '');
  });
  test('pareceDocumentoEnTexto usa pareceDocumento de ordenes_items.js', () => {
    assert.equal(pareceDocumentoEnTexto('Le paso la CC 1234567 del técnico'), true);
    assert.equal(pareceDocumentoEnTexto('cédula de ciudadanía 7654321'), true);
    assert.equal(pareceDocumentoEnTexto('El trafo de 13,8 KV quedó listo a las 3'), false);
    assert.equal(pareceDocumentoEnTexto(null), false);
    assert.match(leer('assets/js/domain/mensajes.js'), /import \{ pareceDocumento \} from '\.\/ordenes_items\.js';/);
  });
});

describe('tipo por BYTES (nunca por lo declarado)', () => {
  const casos = [
    ['jpeg', MUESTRAS.jpeg(), 'imagen', 'image/jpeg'],
    ['jpeg con Exif', MUESTRAS.jpegConExif(), 'imagen', 'image/jpeg'],
    ['png', MUESTRAS.png(), 'imagen', 'image/png'],
    ['gif87a', MUESTRAS.gif87(), 'imagen', 'image/gif'],
    ['gif89a', MUESTRAS.gif89(), 'imagen', 'image/gif'],
    ['webp', MUESTRAS.webp(), 'imagen', 'image/webp'],
    ['mp4 isom', MUESTRAS.mp4('isom'), 'video', 'video/mp4'],
    ['mp4 mp42', MUESTRAS.mp4('mp42'), 'video', 'video/mp4'],
    ['mov', MUESTRAS.mov(), 'video', 'video/quicktime'],
    ['webm', MUESTRAS.webm(), 'video', 'video/webm'],
    ['heic', MUESTRAS.heic(), 'archivo', 'application/octet-stream'],
    ['pdf', MUESTRAS.pdf(), 'archivo', 'application/octet-stream'],
    ['html', MUESTRAS.html(), 'archivo', 'application/octet-stream'],
    ['svg', MUESTRAS.svg(), 'archivo', 'application/octet-stream'],
    ['ftyp desconocido', MUESTRAS.mp4('zzzz'), 'archivo', 'application/octet-stream'],
    ['vacío', new Uint8Array(0), 'archivo', 'application/octet-stream'],
    ['GIF sin versión', new Uint8Array([0x47, 0x49, 0x46, 0x38]), 'archivo', 'application/octet-stream']
  ];
  for (const [nombre, bytes, clase, mime] of casos) {
    test(nombre + ' → ' + clase + ' ' + mime, () => {
      const t = tipoPorBytes(bytes);
      assert.deepEqual(Object.keys(t).sort(), ['clase', 'etiqueta', 'mime']);
      assert.equal(t.clase, clase);
      assert.equal(t.mime, mime);
      assert.ok(t.etiqueta.length > 2);
    });
  }
  test('SVG y HTML NUNCA pasan como imagen; el políglota «JPEG + HTML» solo como image/jpeg', () => {
    assert.notEqual(tipoPorBytes(MUESTRAS.svg()).clase, 'imagen');
    assert.notEqual(tipoPorBytes(MUESTRAS.html()).clase, 'imagen');
    assert.equal(tipoPorBytes(MUESTRAS.jpegConHtml()).mime, 'image/jpeg');
    assert.equal(tipoPorBytes(new TextEncoder().encode('<?xml version="1.0"?><svg/>')).clase, 'archivo');
  });
  test('etiquetas: PDF, HEIC, video MP4 y desconocido', () => {
    assert.equal(tipoPorBytes(MUESTRAS.pdf()).etiqueta, 'PDF');
    assert.equal(tipoPorBytes(MUESTRAS.heic()).etiqueta, 'Imagen HEIC (iPhone)');
    assert.equal(tipoPorBytes(MUESTRAS.mp4()).etiqueta, 'Video MP4');
    assert.equal(tipoPorBytes(MUESTRAS.html()).etiqueta, 'Archivo de tipo desconocido');
  });
  test('acepta Uint8Array, ArrayBuffer, vista de otro tamaño o lista', () => {
    const j = MUESTRAS.jpeg();
    assert.equal(tipoPorBytes(j.buffer).mime, 'image/jpeg');
    assert.equal(tipoPorBytes(new DataView(j.buffer)).mime, 'image/jpeg');
    assert.equal(tipoPorBytes([0xFF, 0xD8, 0xFF, 0xE0]).mime, 'image/jpeg');
    assert.equal(tipoPorBytes(null).clase, 'archivo');
  });
  test('esFotoRedibujable: JPEG, PNG, WEBP y HEIC sí; GIF, video, PDF y HTML no', () => {
    for (const b of [MUESTRAS.jpeg(), MUESTRAS.png(), MUESTRAS.webp(), MUESTRAS.heic()]) assert.equal(esFotoRedibujable(b), true);
    for (const b of [MUESTRAS.gif89(), MUESTRAS.mp4(), MUESTRAS.mov(), MUESTRAS.pdf(), MUESTRAS.html(), MUESTRAS.svg()]) assert.equal(esFotoRedibujable(b), false);
  });
});

describe('antes de enviar: errorEnvio y pesos', () => {
  const f = (name, size, type = '') => ({ name, size, type });
  test('vacío (también solo espacios) → pide escribir o adjuntar', () => {
    assert.equal(errorEnvio({ texto: '', archivos: [] }), 'Escriba un mensaje o adjunte un archivo.');
    assert.equal(errorEnvio({ texto: '   \n ' }), 'Escriba un mensaje o adjunte un archivo.');
    assert.equal(errorEnvio({}), 'Escriba un mensaje o adjunte un archivo.');
  });
  test('texto: 4000 pasa; 4001 no, con la cuenta', () => {
    assert.equal(errorEnvio({ texto: 'a'.repeat(4000) }), null);
    assert.equal(errorEnvio({ texto: 'a'.repeat(4001) }), 'El mensaje tiene 4.001 caracteres; el máximo es 4.000. Divídalo en dos mensajes.');
  });
  test('10 archivos pasan; 11 no', () => {
    const diez = Array.from({ length: 10 }, (_, i) => f('a' + i + '.pdf', 10));
    assert.equal(errorEnvio({ archivos: diez }), null);
    assert.match(errorEnvio({ archivos: [...diez, f('b.pdf', 1)] }), /hasta 10 archivos por mensaje; eligió 11/);
  });
  test('archivo de 0 B → vacío', () => {
    assert.equal(errorEnvio({ archivos: [f('nada.txt', 0)] }), 'El archivo «nada.txt» está vacío (0 bytes): no se puede enviar.');
  });
  test('video de 140 MB → «El video pesa 140 MB; el máximo es 100 MB…»', () => {
    const MB = 1024 * 1024;
    assert.equal(errorEnvio({ archivos: [f('VID_0001.mp4', 140 * MB, 'video/mp4')] }),
      'El video pesa 140 MB; el máximo es 100 MB. Grábelo más corto o en 720p.');
    assert.match(errorEnvio({ archivos: [f('a.pdf', 5), f('VID.MOV', 140 * MB)] }), /^El video pesa 140 MB; el máximo es 100 MB\. Grábelo más corto o en 720p \(es «VID\.MOV»\)\.$/);
    assert.equal(errorEnvio({ archivos: [f('justo.mp4', 100 * MB, 'video/mp4')] }), null, '100 MiB exactos pasan');
    assert.match(errorEnvio({ archivos: [f('borde.mp4', 100 * MB + 1, 'video/mp4')] }), /pesa 100,1 MB; el máximo es 100 MB/, 'nunca «pesa 100 MB; el máximo es 100 MB»');
    assert.match(errorEnvio({ archivos: [f('grande.zip', 300 * MB)] }), /^El archivo «grande\.zip» pesa 300 MB; el máximo es 100 MB\./);
    assert.match(errorEnvio({ archivos: [f('foto.jpg', 101 * MB, 'image/jpeg')] }), /^La foto «foto\.jpg» pesa 101 MB/);
  });
  test('texto con archivo: el texto puede ir vacío', () => {
    assert.equal(errorEnvio({ texto: '', archivos: [f('a.pdf', 3)] }), null);
  });
  test('pesoLegible y etiquetaReproducir', () => {
    assert.equal(pesoLegible(12), '12 B');
    assert.equal(pesoLegible(640 * 1024), '640 KB');
    assert.equal(pesoLegible(1.24 * 1024 * 1024), '1,2 MB');
    assert.equal(pesoLegible(85 * 1024 * 1024), '85 MB');
    assert.equal(pesoLegible(-1), '');
    assert.equal(etiquetaReproducir(85 * 1024 * 1024), 'Reproducir · 85 MB');
    assert.equal(etiquetaReproducir(undefined), 'Reproducir');
  });
});

describe('«nuevo», «Visto» y horas', () => {
  const conv = (extra) => ({ id: C, miembros: [A, T], ...extra });
  const u1 = ID('m');
  test('aMs: número, Date, toMillis, {seconds, nanoseconds} y null', () => {
    assert.equal(aMs(5), 5);
    assert.equal(aMs(new Date(7)), 7);
    assert.equal(aMs({ toMillis: () => 9 }), 9);
    assert.equal(aMs({ seconds: 2, nanoseconds: 5e6 }), 2005);
    assert.equal(aMs(null), null);
    assert.equal(aMs('x'), null);
  });
  test('hayNovedad: hay último y mi leído no apunta a él', () => {
    assert.equal(hayNovedad(conv({ ultimo: null }), T), false, 'sin mensajes no hay novedad');
    assert.equal(hayNovedad(conv({ ultimo: { msgId: u1, por: A }, leido: {} }), T), true);
    assert.equal(hayNovedad(conv({ ultimo: { msgId: u1, por: A }, leido: { [T]: { msgId: u1 } } }), T), false);
    assert.equal(hayNovedad(conv({ ultimo: { msgId: u1, por: A }, leido: { [A]: { msgId: u1 } } }), A), false, 'lo propio no es nuevo');
    assert.equal(hayNovedad(conv({ ultimo: { msgId: u1, por: A }, leido: { [T]: { msgId: ID('v') } } }), T), true, 'leyó uno viejo');
    assert.equal(hayNovedad(conv({ ultimo: { msgId: u1, por: A } }), 'msjTercero1'), false, 'un tercero nunca');
  });
  test('vistoPorOtro: solo si el último es mío y el otro lo leyó', () => {
    const en = { toMillis: () => Date.UTC(2026, 11, 14, 15, 30) };
    assert.deepEqual(vistoPorOtro(conv({ ultimo: { msgId: u1, por: A }, leido: { [T]: { msgId: u1, en } } }), A), { msgId: u1, enMs: Date.UTC(2026, 11, 14, 15, 30) });
    assert.equal(vistoPorOtro(conv({ ultimo: { msgId: u1, por: A }, leido: { [T]: { msgId: ID('v'), en } } }), A), null, 'leyó uno anterior');
    assert.equal(vistoPorOtro(conv({ ultimo: { msgId: u1, por: T }, leido: { [A]: { msgId: u1, en } } }), A), null, 'el último es del otro');
    assert.equal(vistoPorOtro(conv({ ultimo: null }), A), null);
    const n = normalizarConversacion(C, { ultimo: { msgId: u1, por: A, resumen: '', en }, leido: { [T]: { msgId: u1, en } } }, A);
    assert.equal(vistoPorOtro(n, A).enMs, Date.UTC(2026, 11, 14, 15, 30), 'sirve con la conversación normalizada');
  });
  test('fechas en la hora de Colombia: «Visto dd/mm hh:mm»', () => {
    const ms = Date.UTC(2026, 11, 14, 3, 5);   // 22:05 del 13/12 en Bogotá
    assert.equal(fechaHoraCorta(ms), '13/12 22:05');
    assert.equal(fechaHoraLarga(ms), '13/12/2026 22:05');
    assert.equal(textoVisto(ms), 'Visto 13/12 22:05');
    assert.equal(textoVisto(null), '');
    assert.equal(fechaHoraCorta(NaN), '');
  });
});

describe('lectura: conversaciones y mensajes', () => {
  test('normalizarConversacion: forma de la pantalla, con otro y novedad', () => {
    const ts = { toMillis: () => 1000 };
    const c = normalizarConversacion(C, {
      miembros: [A, T], nombres: { [A]: 'Admin Prueba', [T]: 'Técnico Prueba', intruso: 'x' }, creadoPor: { uid: A, nombre: 'Admin Prueba' },
      creadoEn: ts, actualizadoEn: ts, ultimo: { msgId: ID('q'), por: A, resumen: 'hola', en: ts }, pendientePara: T, leido: { [A]: { msgId: ID('q'), en: ts } }
    }, T);
    assert.deepEqual(c, {
      id: C, miembros: [A, T], nombres: { [A]: 'Admin Prueba', [T]: 'Técnico Prueba' }, creadoPor: { uid: A, nombre: 'Admin Prueba' },
      creadoEnMs: 1000, actualizadoEnMs: 1000, ultimo: { msgId: ID('q'), por: A, resumen: 'hola', enMs: 1000 }, pendientePara: T,
      leido: { [A]: { msgId: ID('q'), enMs: 1000 } }, otro: { uid: A, nombre: 'Admin Prueba' }, novedad: true
    });
    assert.equal(normalizarConversacion('malo', {}), null);
    assert.equal(normalizarConversacion(C, { pendientePara: 'otro' }).pendientePara, null, 'pendientePara solo puede ser un miembro');
  });
  test('normalizarMensaje: descarta adjuntos con id malo y vuelve a limpiar el nombre', () => {
    const m = normalizarMensaje(ID('a'), {
      por: { uid: A, nombre: 'Admin Prueba' }, en: { toMillis: () => 5 }, texto: 'hola',
      adjuntos: [{ id: ID('b'), nombre: 'x\u202Ey.pdf', tipo: 'application/pdf', bytes: 9, mini: false }, { id: '../x', nombre: 'malo' }, null]
    }, true);
    assert.deepEqual(m, { id: ID('a'), por: { uid: A, nombre: 'Admin Prueba' }, enMs: 5, texto: 'hola',
      adjuntos: [{ id: ID('b'), nombre: 'xy.pdf', tipo: 'application/pdf', bytes: 9, mini: false }], pendiente: true });
    assert.equal(normalizarMensaje('corto', {}), null);
  });
});

describe('la ventana en vivo + «Ver mensajes anteriores» no pierde mensajes', () => {
  const id = (i) => ('m' + String(i).padStart(3, '0')).padEnd(20, 'x');
  const msg = (i, extra = {}) => ({ id: id(i), por: { uid: A, nombre: 'Admin Prueba' }, enMs: i * 1000, texto: 'n' + i, adjuntos: [], pendiente: false, ...extra });
  const rango = (a, b) => Array.from({ length: b - a + 1 }, (_, k) => msg(a + k));

  test('m50 sigue ahí cuando la ventana se corre (caso exacto del comité)', () => {
    // 100 mensajes: la ventana en vivo trae los 50 más nuevos (51..100); «anteriores» trae 1..50.
    let mapa = fusionarMensajes(new Map(), rango(51, 100));
    mapa = fusionarMensajes(mapa, rango(1, 50));
    assert.equal(mapa.size, 100);
    // Llega el 101: la ventana pasa a 52..101; el 51 YA NO está en ninguna de las dos listas.
    mapa = fusionarMensajes(mapa, rango(52, 101));
    assert.equal(mapa.size, 101);
    assert.ok(mapa.has(id(51)), 'el mensaje que salió de la ventana se conserva');
    const orden = ordenarMensajes(mapa).map((m) => m.texto);
    assert.deepEqual(orden, Array.from({ length: 101 }, (_, k) => 'n' + (k + 1)));
    assert.equal(masViejo(mapa).id, id(1));
  });
  test('fusionar no cambia el mapa de entrada; un confirmado no vuelve a «pendiente»', () => {
    const a = fusionarMensajes(null, [msg(1, { pendiente: true })]);
    const b = fusionarMensajes(a, [msg(1, { pendiente: false })]);
    assert.equal(a.get(id(1)).pendiente, true, 'el de entrada no cambió');
    assert.equal(b.get(id(1)).pendiente, false);
    const c = fusionarMensajes(b, [msg(1, { pendiente: true })]);
    assert.equal(c.get(id(1)).pendiente, false);
    assert.equal(fusionarMensajes(c, [{ id: 'malo' }, null]).size, 1);
  });
  test('ordenarMensajes: los que aún no tienen hora van al final; masViejo ignora pendientes', () => {
    const l = ordenarMensajes([msg(3), msg(9, { enMs: null, pendiente: true }), msg(1)]);
    assert.deepEqual(l.map((m) => m.texto), ['n1', 'n3', 'n9']);
    assert.equal(masViejo([msg(0, { pendiente: true }), msg(5)]).texto, 'n5');
    assert.equal(masViejo([]), null);
  });
});

describe('rutas de Storage', () => {
  test('chat/{convId}/{autor}/{msgId}/{archivoId}', () => {
    assert.equal(rutaArchivo(C, A, ID('m'), ID('f')), 'chat/' + C + '/' + A + '/' + ID('m') + '/' + ID('f'));
    assert.equal(rutaArchivo(C, T, ID('m'), ID('f') + '_mini'), 'chat/' + C + '/' + T + '/' + ID('m') + '/' + ID('f') + '_mini');
  });
  test('null si el autor no es miembro o un id no cuadra', () => {
    assert.equal(rutaArchivo(C, 'msjTercero1', ID('m'), ID('f')), null);
    assert.equal(rutaArchivo('zz__T', 'T', ID('m'), ID('f')), null, 'zz__T no está en orden (T < zz)');
    assert.equal(rutaArchivo(C, A, '../x', ID('f')), null);
    assert.equal(rutaArchivo(C, A, ID('m'), ID('f') + '_otro'), null);
    assert.equal(rutaArchivo(C, A, ID('m'), 'a/b'), null);
  });
});

describe('escritura: la forma EXACTA de cada documento', () => {
  const TS = { marca: 1 };
  test('conversación: 8 campos, miembros en orden, nombres de los perfiles', () => {
    const d = documentoConversacion({ yo: { uid: T, nombre: 'Técnico Prueba' }, otro: { uid: A, nombre: 'Admin Prueba' }, ts: TS });
    assert.deepEqual(Object.keys(d).sort(), ['actualizadoEn', 'creadoEn', 'creadoPor', 'leido', 'miembros', 'nombres', 'pendientePara', 'ultimo']);
    assert.deepEqual(d.miembros, [A, T]);
    assert.deepEqual(d.nombres, { [A]: 'Admin Prueba', [T]: 'Técnico Prueba' });
    assert.deepEqual(d.creadoPor, { uid: T, nombre: 'Técnico Prueba' });
    assert.equal(d.creadoEn, TS); assert.equal(d.actualizadoEn, TS);
    assert.equal(d.ultimo, null); assert.equal(d.pendientePara, null); assert.deepEqual(d.leido, {});
    assert.throws(() => documentoConversacion({ yo: { uid: A }, otro: { uid: A }, ts: TS }), ErrorChat);
  });
  test('mensaje: 4 campos; adjuntos de 5 campos exactos', () => {
    const d = documentoMensaje({ yo: { uid: A, nombre: 'Admin Prueba', esAdmin: true }, texto: 'hola', ts: TS,
      adjuntos: [{ id: ID('f'), nombre: 'a.pdf', tipo: 'application/pdf', bytes: 3, mini: false, blob: 'no va' }] });
    assert.deepEqual(Object.keys(d).sort(), ['adjuntos', 'en', 'por', 'texto']);
    assert.deepEqual(d.por, { uid: A, nombre: 'Admin Prueba' });
    assert.deepEqual(Object.keys(d.adjuntos[0]).sort(), ['bytes', 'id', 'mini', 'nombre', 'tipo']);
  });
  test('update (a) al enviar: actualizadoEn, ultimo (4), pendientePara = el otro y SOLO mi clave de leido', () => {
    const c = cambioEnvio({ convId: C, yo: { uid: T }, msgId: ID('m'), texto: 'listo', ts: TS });
    assert.deepEqual(c, {
      actualizadoEn: TS,
      ultimo: { msgId: ID('m'), por: T, resumen: 'listo', en: TS },
      pendientePara: A,
      ['leido.' + T]: { msgId: ID('m'), en: TS }
    });
    assert.equal(cambioEnvio({ convId: C, yo: { uid: A }, msgId: ID('m'), texto: 'x'.repeat(121), ts: TS }).ultimo.resumen, '');
    assert.throws(() => cambioEnvio({ convId: C, yo: { uid: 'msjTercero1' }, msgId: ID('m'), texto: '', ts: TS }), ErrorChat);
  });
  test('update (b) marcar leído: solo si hay novedad; pendientePara a null solo si era yo', () => {
    const base = { id: C, ultimo: { msgId: ID('m'), por: A }, leido: {}, pendientePara: T };
    assert.deepEqual(cambioLeido(base, T, TS), { ['leido.' + T]: { msgId: ID('m'), en: TS }, pendientePara: null });
    assert.deepEqual(cambioLeido({ ...base, pendientePara: A }, T, TS), { ['leido.' + T]: { msgId: ID('m'), en: TS } }, 'si el pendiente es el otro, no se toca');
    assert.equal(cambioLeido({ ...base, leido: { [T]: { msgId: ID('m') } } }, T, TS), null, 'leído sin novedad: nada');
    assert.equal(cambioLeido({ ...base, ultimo: null }, T, TS), null);
  });
  test('acuerdo: 3 campos con la versión y el texto exacto', () => {
    assert.deepEqual(documentoAcuerdo(TS), { version: 'chat-acuerdo-v1', texto: ACUERDO_CHAT.texto, en: TS });
    const V2 = { version: 'chat-acuerdo-v2', texto: 'Otro texto de prueba.' };
    assert.deepEqual(documentoAcuerdo(TS, V2), { version: 'chat-acuerdo-v2', texto: 'Otro texto de prueba.', en: TS });
  });
  test('acuerdo POR VERSIÓN: el id es uid + «__» + versión (otra versión = otro documento)', () => {
    assert.equal(idAcuerdo(T), 'msjTecnico1__chat-acuerdo-v1');
    assert.equal(idAcuerdo(T, 'chat-acuerdo-v2'), 'msjTecnico1__chat-acuerdo-v2');
    assert.notEqual(idAcuerdo(T, 'chat-acuerdo-v2'), idAcuerdo(T));
    for (const malo of ['msj_tec', '', null, 'a/b']) assert.equal(idAcuerdo(malo), null, String(malo));
    assert.equal(idAcuerdo(T, 'v2/../x'), null);
  });
});

describe('errores en llano', () => {
  test('errorChatDesde: códigos de Firestore y de Storage', () => {
    const e = (code, message = '') => Object.assign(new Error(message), { code });
    const casos = [['permission-denied', 'sin_permiso'], ['storage/unauthorized', 'sin_permiso'], ['not-found', 'no_existe'],
      ['storage/object-not-found', 'no_existe'], ['unavailable', 'red'], ['storage/retry-limit-exceeded', 'red'],
      ['resource-exhausted', 'cuota'], ['storage/quota-exceeded', 'cuota'], ['storage/canceled', 'cancelado'],
      ['unauthenticated', 'cuenta'], ['storage/cannot-slice-blob', 'archivo']];
    for (const [code, codigo] of casos) assert.equal(errorChatDesde(e(code)).codigo, codigo, code);
    assert.equal(errorChatDesde(e('failed-precondition', 'The query requires an index')).codigo, 'indice');
    const otro = errorChatDesde(e('raro'));
    assert.equal(otro.codigo, 'desconocido');
    assert.match(otro.message, /\(raro\)$/);
    const propio = new ErrorChat('validacion', 'x');
    assert.equal(errorChatDesde(propio), propio);
  });
  test('cada código tiene su mensaje en llano', () => {
    for (const [k, v] of Object.entries(MENSAJES_ERROR_CHAT)) { assert.ok(v.length > 10, k); assert.equal(new ErrorChat(k).message, v); }
  });
});

describe('textos (borrador del Ingeniero)', () => {
  test('acuerdo v1: versión, 100 a 4000 caracteres y los puntos que pide la especificación', () => {
    assert.equal(ACUERDO_CHAT.version, 'chat-acuerdo-v1');
    assert.ok(ACUERDO_CHAT.titulo.length > 5);
    const t = ACUERDO_CHAT.texto;
    assert.ok(t.length >= 100 && t.length <= 4000, String(t.length));
    for (const frase of ['coordinar el trabajo del contrato de mantenimiento de transformadores de potencia con AFINIA',
      'Solo esas dos personas', 'ningún otro usuario ni administrador', 'fotos, videos y archivos', 'la fecha, la hora y quién los envió',
      '«Visto»', 'no se borra ni se edita', 'cédulas, datos de salud ni fotos de personas', 'sin la ubicación GPS',
      '«Enviar fotos como archivo original»', 'Los videos pueden llevar el lugar donde se grabaron', 'escriba al administrador de SGM']) {
      assert.ok(t.includes(frase), 'falta: ' + frase);
    }
    assert.ok(Object.isFrozen(ACUERDO_CHAT));
  });
  test('publicada (99 §269: se entra por el botón de abajo a la derecha), borrador marcado, aviso fijo y textos de la pantalla', () => {
    assert.equal(ESTADO_PAGINA, 'publicado');
    assert.equal(TEXTOS_CHAT_APROBADOS, true, 'el Ingeniero aprobó el acuerdo y el aviso fijo el 2026-12-14');
    assert.match(AVISO_FIJO, /no se borra/);
    assert.match(AVISO_FIJO, /cédulas/);
    assert.equal(TEXTOS_CHAT.listaVacia, 'Todavía no tiene conversaciones. Aquí verá los mensajes que le envíe el administrador.');
    assert.equal(TEXTOS_CHAT.sinConexion, 'Sin conexión: no se pudo revisar.');
    assert.equal(TEXTOS_CHAT.casillaOriginal, 'Enviar fotos como archivo original (puede llevar la ubicación GPS)');
    assert.equal(TEXTOS_CHAT.noCierre, 'No cierre ni cambie de aplicación mientras se envía.');
    for (const v of Object.values(TEXTOS_CHAT)) assert.ok(typeof v === 'string' && v.length && !/null|undefined/.test(v));
  });
  test('topes iguales a los de las reglas y la foto (2560 · 0,85 · miniatura 640)', () => {
    assert.deepEqual({ ...TOPES_CHAT }, { texto: 4000, adjuntos: 10, bytes: 100 * 1024 * 1024, mini: 512 * 1024, listado: 50, resumen: 140 });
    assert.equal(FOTO_CHAT.lado, 2560); assert.equal(FOTO_CHAT.calidad, 0.85); assert.equal(FOTO_CHAT.ladoMini, 640);
    assert.deepEqual({ ...COL_CHAT }, { conv: 'chat_conv', mensajes: 'mensajes', acuerdos: 'chat_acuerdos', usuarios: 'usuarios', storage: 'chat' });
  });
});

describe('estático: archivos nuevos del dominio y los datos', () => {
  const MIOS = ['assets/js/domain/mensajes.js', 'assets/js/domain/mensajes_textos.js', 'assets/js/data/mensajes.js', 'tests/mensajes_dobles.js'];
  test('cabecera L-102 y sin innerHTML, getDownloadURL, window.open, confirm( ni createObjectURL', () => {
    for (const f of MIOS.slice(0, 3)) assert.match(leer(f), /Archivo NUEVO a propósito \(L-102\)/, f);
    for (const f of MIOS) {
      const t = leer(f).replace(/\/\/.*$/gm, '');
      for (const prohibido of ['innerHTML', 'insertAdjacentHTML', 'outerHTML', 'getDownloadURL', 'window.open', 'confirm(', 'alert(', 'createObjectURL', '.print(']) {
        if (f === 'tests/mensajes_dobles.js' && prohibido === 'alert(') continue;   // las muestras de HTML malicioso lo traen a propósito
        assert.ok(!t.includes(prohibido), f + ' contiene ' + prohibido);
      }
    }
  });
  test('el dominio es puro: sin Firebase, sin DOM, sin red', () => {
    for (const f of MIOS.slice(0, 2)) {
      const t = leer(f).replace(/\/\/.*$/gm, '');
      assert.ok(!/gstatic|firebase|document\.|window\.|fetch\(|import\(/.test(t), f);
    }
  });
  test('los datos cargan el SDK de la MISMA URL que firebase-init.js', () => {
    const init = leer('assets/js/firebase-init.js');
    const datos = leer('assets/js/data/mensajes.js');
    for (const m of ['firestore', 'storage']) {
      const url = new RegExp('https://www\\.gstatic\\.com/firebasejs/([0-9.]+)/firebase-' + m + '\\.js');
      assert.equal(url.exec(datos)[1], url.exec(init)[1], m);
    }
  });
  test('ninguna escucha sin limit y el doble no importa nada de Node', () => {
    const datos = leer('assets/js/data/mensajes.js');
    const escuchas = [...datos.matchAll(/F\.onSnapshot\(/g)].length;
    assert.equal(escuchas, 2);
    for (const bloque of datos.split('F.onSnapshot(').slice(0, -1)) {
      const consulta = bloque.slice(bloque.lastIndexOf('F.query('));
      assert.match(consulta, /F\.limit\(TOPES_CHAT\.listado\)/);
    }
    assert.ok(!/from ['"]node:|require\(/.test(leer('tests/mensajes_dobles.js')));
  });
  test('repo público: sin correos reales, sin apellidos del equipo y sin números de 8 a 10 cifras; NFC', () => {
    // Los apellidos se leen de la guardia (molde de tests/informe_brigada_datos_estatico.test.js): aquí no se escriben.
    const fuente = /const SOSPECHOSO = \/\(([^)]*)\)\/i;/.exec(leer('scripts/guardia-firmas.mjs'));
    const GENERICAS = new Set(['firma', 'signature', '\\bsign', 'firmas-equipo']);
    const apellidos = fuente ? fuente[1].split('|').filter((x) => !GENERICAS.has(x)) : [];
    assert.ok(apellidos.length >= 4, 'la lista de apellidos se pudo leer de la guardia');
    const sinTildes = (x) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    for (const f of [...MIOS, 'tests/mensajes_dominio.test.js', 'tests/mensajes_datos.test.js']) {
      const t = leer(f);
      assert.ok(!apellidos.some((x) => sinTildes(t).includes(x)), f + ' nombra a alguien del equipo');
      assert.ok(!/\b\d{8,10}\b/.test(t), f + ' trae un número de 8 a 10 cifras');
      for (const m of t.matchAll(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g)) assert.match(m[0], /@prueba\.test$/, f + ': ' + m[0]);
      assert.equal(t, t.normalize('NFC'), f + ' no está en NFC');
    }
  });
});

describe('datos-2 · la ventana en vivo llena y SIN contacto con lo cargado no deja un hueco en el hilo', () => {
  const id = (i) => ('m' + String(i).padStart(3, '0')).padEnd(20, 'x');
  const msg = (i, extra = {}) => ({ id: id(i), por: { uid: A, nombre: 'Admin Prueba' }, enMs: i * 1000, texto: 'n' + i, adjuntos: [], pendiente: false, ...extra });
  const rango = (a, b) => Array.from({ length: b - a + 1 }, (_, k) => msg(a + k));
  const textos = (m) => ordenarMensajes(m).map((x) => x.texto);

  test('cargados 1..60; pausa; llegan 70 más: la ventana 81..130 reemplaza lo viejo y «anteriores» sigue desde el 81 (no se pierden 61..80)', () => {
    let mapa = fusionarMensajes(new Map(), rango(11, 60), { ventana: true });
    mapa = fusionarMensajes(mapa, rango(1, 10));
    const local = msg(999, { enMs: null, pendiente: true });   // uno propio que todavía no tiene hora
    mapa = fusionarMensajes(mapa, [local]);
    assert.equal(ventanaSinContacto(mapa, rango(81, 130)), true);
    mapa = fusionarMensajes(mapa, rango(81, 130), { ventana: true });
    assert.equal(masViejo(mapa).id, id(81), 'sin el arreglo, el cursor sería el 1 y del 61 al 80 nunca se pedirían');
    assert.deepEqual(textos(mapa), [...rango(81, 130).map((x) => x.texto), 'n999'], 'el local sin hora se conserva');
    // «Ver mensajes anteriores» desde el 81 trae 31..80: el hilo queda seguido.
    mapa = fusionarMensajes(mapa, rango(31, 80));
    assert.deepEqual(textos(mapa).slice(0, -1), rango(31, 130).map((x) => x.texto));
  });

  test('si la ventana SÍ se toca con lo cargado (llega uno nuevo) o no viene llena: no se descarta nada', () => {
    let mapa = fusionarMensajes(new Map(), rango(51, 100), { ventana: true });
    mapa = fusionarMensajes(mapa, rango(1, 50));
    mapa = fusionarMensajes(mapa, rango(52, 101), { ventana: true });
    assert.equal(mapa.size, 101, 'el 51 y los anteriores siguen');
    const pocos = fusionarMensajes(fusionarMensajes(new Map(), rango(1, 10)), rango(200, 230), { ventana: true });
    assert.equal(pocos.size, 41, 'una ventana de 31 no viene llena: trae todo lo que hay, no hay hueco');
  });

  test('una página de «anteriores» (sin {ventana:true}) nunca descarta; ventanaSinContacto: empate o sin horas, no', () => {
    const mapa = fusionarMensajes(new Map(), rango(1, 10));
    assert.equal(fusionarMensajes(mapa, rango(100, 149)).size, 60);
    assert.equal(fusionarMensajes(mapa, rango(100, 149), null).size, 60, 'un tercer argumento raro no rompe');
    assert.equal(ventanaSinContacto(fusionarMensajes(new Map(), rango(1, 51)), rango(51, 100)), false, 'el 51 está en las dos: se tocan');
    assert.equal(ventanaSinContacto(new Map(), rango(100, 149)), false, 'nada cargado');
    assert.equal(ventanaSinContacto(mapa, rango(100, 148)), false, '49: no viene llena');
    assert.equal(ventanaSinContacto(fusionarMensajes(new Map(), [msg(1, { pendiente: true })]), rango(100, 149)), false,
      'lo cargado que no está confirmado no cuenta');
  });
});

describe('reglas-1 · archivo «agregado después del envío» (fecha de subida > hora del mensaje + 15 min)', () => {
  const en = Date.UTC(2026, 11, 14, 15, 0);
  test('archivoAgregadoDespues: más de 15 minutos después, sí; hasta 15, antes o sin fecha, no', () => {
    assert.equal(MARGEN_ARCHIVO_TARDE_MS, 15 * 60 * 1000);
    const m = { enMs: en };
    assert.equal(archivoAgregadoDespues(m, en + MARGEN_ARCHIVO_TARDE_MS + 1), true);
    assert.equal(archivoAgregadoDespues(m, en + MARGEN_ARCHIVO_TARDE_MS), false, 'justo 15 min: no');
    assert.equal(archivoAgregadoDespues(m, en - 5000), false, 'lo normal: se sube ANTES del lote');
    assert.equal(archivoAgregadoDespues(m, null), false);
    assert.equal(archivoAgregadoDespues({ enMs: null }, en), false);
    assert.equal(archivoAgregadoDespues(en, new Date(en + 3600 * 1000).toISOString()), true, 'acepta la hora suelta y la fecha ISO de Storage');
    assert.equal(archivoAgregadoDespues(m, 'no es fecha'), false);
  });
  test('textoArchivoAgregadoDespues: «Archivo agregado después del envío (dd/mm hh:mm)» en hora de Colombia', () => {
    assert.equal(textoArchivoAgregadoDespues(Date.UTC(2026, 11, 16, 13, 7)), 'Archivo agregado después del envío (16/12 08:07)');
    assert.equal(textoArchivoAgregadoDespues(null), 'Archivo agregado después del envío');
  });
});

describe('textos nuevos de la revisión (sin «Recargue» donde recargar pierde el mensaje)', () => {
  test('esperando, cancelar, sin señal, freno, reemplazado', () => {
    assert.equal(TEXTOS_CHAT.esperandoConexion, 'Esperando conexión…');
    assert.match(TEXTOS_CHAT.cancelarEnvio, /^Cancelar/);
    for (const k of ['envioCancelado', 'sinSenalArchivos', 'noAceptoMensaje']) {
      assert.match(TEXTOS_CHAT[k], /«Reintentar»/, k);
      assert.doesNotMatch(TEXTOS_CHAT[k], /[Rr]ecargue/, k);
    }
    assert.match(TEXTOS_CHAT.noAceptoMensaje, /avise al administrador/);
    assert.match(TEXTOS_CHAT.envioReemplazado, /versión nueva/);
  });
});

describe('pulido R1 · el texto de una negativa que NO es el freno (recargar sí ayuda; se pierde lo escrito)', () => {
  test('pide copiar lo escrito, recargar y avisar; trato de «usted»; distinto del de «Reintentar»', () => {
    const t = TEXTOS_CHAT.noAceptoRecargar;
    assert.equal(t, 'La plataforma no aceptó el mensaje. Copie lo que escribió, recargue la página e intente de nuevo; si vuelve a fallar, avise al administrador.');
    assert.match(t, /Copie lo que escribió/);
    assert.match(t, /recargue la página/);
    assert.match(t, /avise al administrador/);
    assert.doesNotMatch(t, /\b(copia|recarga|intenta|avisa)\b/, 'sin tuteo');
    assert.notEqual(t, TEXTOS_CHAT.noAceptoMensaje);
    assert.doesNotMatch(TEXTOS_CHAT.noAceptoMensaje, /[Rr]ecargue/, 'el del freno sigue sin «Recargue»');
  });
});

describe('C2-doc · los dos límites conocidos quedan escritos en la cabecera de data/mensajes.js y del bloque de storage.rules', () => {
  const leerRaiz = (f) => readFileSync(resolve(RAIZ, f), 'utf8');
  test('archivos sin mensaje tras recargar, y sin cuota por persona (alerta de presupuesto + medición del bucket)', () => {
    const datos = leerRaiz('assets/js/data/mensajes.js');
    const cabecera = datos.slice(0, datos.indexOf('import {'));
    const reglas = leerRaiz('storage.rules');
    const i = reglas.indexOf('// ── Mensajes · chat directo de SGM (99 §266) ──');
    const bloque = reglas.slice(i, reglas.indexOf('function chatPerfilSt()', i));
    for (const [nombre, t] of [['data/mensajes.js', cabecera], ['storage.rules', bloque]]) {
      const llano = t.replace(/\n\s*\/\/\s*/g, ' ');
      assert.match(llano, /LÍMITES CONOCIDOS/, nombre);
      assert.match(llano, /Archivos sin mensaje[\s\S]*recarga[\s\S]*nadie lo ve[\s\S]*nadie lo borra[\s\S]*cuesta/i, nombre);
      assert.match(llano, /Sin cuota por persona[\s\S]*100 MiB[\s\S]*alerta de presupuesto de Google Cloud[\s\S]*Ingeniero[\s\S]*medición del tamaño del bucket/, nombre);
    }
  });
});
