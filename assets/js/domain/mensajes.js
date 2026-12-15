// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Mensajes (chat directo de SGM, `99 §266`) · REGLAS PURAS
// ──────────────────────────────────────────────────────────────────────────────
// Lo que no depende de la red ni de la pantalla: identificadores, topes, tipo de
// un archivo por sus BYTES, resumen del último mensaje, «nuevo» y «Visto», la
// fusión de la ventana en vivo con «Ver mensajes anteriores» y la forma EXACTA de
// cada documento que la capa de datos escribe (la regla de firestore.rules la
// valida campo por campo, así que aquí van esos campos, ni uno más).
//
// Modelo (especificación SPEC-CHAT, ADR §266):
//   chat_conv/{convId}                convId = uidA + '__' + uidB, con uidA < uidB (texto JS == reglas)
//     {miembros, nombres, creadoPor, creadoEn, actualizadoEn, ultimo, pendientePara, leido}  (8 campos)
//   chat_conv/{convId}/mensajes/{msgId}   {por, en, texto, adjuntos}  (4 campos; nunca update ni delete)
//   chat_acuerdos/{uid}__{versión}    {version, texto, en}  (3 campos; UN documento POR VERSIÓN del acuerdo:
//                                     idAcuerdo(uid) = uid + '__' + 'chat-acuerdo-v1')
//   Storage: chat/{convId}/{autor}/{msgId}/{archivoId}  (archivoId = 20 alfanuméricos; «_mini» = miniatura)
//
// Seguridad (comité §266): el tipo que DECLARA quien sube no decide nada. Todo se
// sube como application/octet-stream y la página lo vuelve a tipar al bajarlo por
// sus primeros bytes (tipoPorBytes): solo imagen raster o video conocidos se
// muestran; un SVG o un HTML NUNCA pasan por imagen.
// Sin Firebase, sin DOM. Archivo NUEVO a propósito (L-102).
// ══════════════════════════════════════════════════════════════════════════════

// `pareceDocumento` ya existía (publicado) en ordenes_items.js: se pide por su nombre (L-102).
import { pareceDocumento } from './ordenes_items.js';
import { ACUERDO_CHAT, MENSAJES_ERROR_CHAT } from './mensajes_textos.js';

// ── Colecciones y topes (los MISMOS literales que firestore.rules y storage.rules) ──
export const COL_CHAT = Object.freeze({
  conv: 'chat_conv',
  mensajes: 'mensajes',
  acuerdos: 'chat_acuerdos',
  usuarios: 'usuarios',
  storage: 'chat'
});

export const TOPES_CHAT = Object.freeze({
  texto: 4000,                 // caracteres de un mensaje
  adjuntos: 10,                // archivos por mensaje
  bytes: 100 * 1024 * 1024,    // 100 MiB por archivo
  mini: 512 * 1024,            // 512 KiB por miniatura
  listado: 50,                 // documentos por consulta (la regla exige limit <= 50)
  resumen: 140                 // tope del resumen en la regla
});

/** La página solo pone resumen si el texto cabe en 120 (margen bajo los 140 de la regla). */
export const RESUMEN_PAGINA = 120;
/** Nombre de un adjunto: 1 a 180 caracteres (la regla cuenta caracteres). */
export const TOPE_NOMBRE_ARCHIVO = 180;
/** Tipo declarado de un adjunto: ASCII imprimible, 0 a 100. */
export const TOPE_TIPO = 100;
/** Cuántos perfiles lee el administrador para elegir con quién conversar. */
export const TOPE_PERSONAS = 200;
/** Fotos: se redibujan (sin Exif ni GPS) a JPEG de lado mayor 2560 y calidad 0,85; miniatura JPEG de 640. */
export const FOTO_CHAT = Object.freeze({
  lado: 2560,
  calidad: 0.85,
  ladoMini: 640,
  calidadesMini: Object.freeze([0.8, 0.65, 0.5])
});

// ── Errores con código (la pantalla muestra `mensaje` tal cual) ────────────────
export class ErrorChat extends Error {
  /**
   * @param {'sin_permiso'|'no_existe'|'validacion'|'red'|'tiempo'|'indice'|'cuenta'|'cuota'|'cancelado'
   *   |'archivo'|'metadatos'|'acuerdo'|'desconocido'} codigo
   * @param {string} [mensaje]
   */
  constructor(codigo, mensaje) {
    super(mensaje || MENSAJES_ERROR_CHAT[codigo] || MENSAJES_ERROR_CHAT.desconocido);
    this.name = 'ErrorChat';
    this.codigo = codigo;
  }
}

/** Un error de Firebase (Firestore o Storage) → ErrorChat. Un ErrorChat pasa tal cual. */
export function errorChatDesde(e) {
  if (e instanceof ErrorChat) return e;
  const c = String((e && e.code) || '');
  const m = String((e && e.message) || '');
  if (c === 'permission-denied' || c === 'firestore/permission-denied' || c === 'storage/unauthorized') return new ErrorChat('sin_permiso');
  if (c === 'unauthenticated' || c === 'storage/unauthenticated') return new ErrorChat('cuenta');
  if (c === 'not-found' || c === 'storage/object-not-found') return new ErrorChat('no_existe');
  if (c === 'failed-precondition' && /index/i.test(m)) return new ErrorChat('indice');
  if (c === 'unavailable' || c === 'deadline-exceeded' || c === 'storage/retry-limit-exceeded'
    || c === 'storage/server-file-wrong-size' || c === 'storage/unknown') return new ErrorChat('red');
  if (c === 'resource-exhausted' || c === 'storage/quota-exceeded') return new ErrorChat('cuota');
  if (c === 'storage/canceled' || c === 'cancelled') return new ErrorChat('cancelado');
  if (c === 'storage/cannot-slice-blob') return new ErrorChat('archivo', 'El archivo cambió o ya no está disponible en el equipo. Vuelva a elegirlo.');
  return new ErrorChat('desconocido', MENSAJES_ERROR_CHAT.desconocido + (c ? ' (' + c + ')' : ''));
}

// ── Identificadores ────────────────────────────────────────────────────────────
const RE_UID = /^[A-Za-z0-9]{1,128}$/;
const RE_CONV = /^([A-Za-z0-9]{1,128})__([A-Za-z0-9]{1,128})$/;
const RE_ID20 = /^[A-Za-z0-9]{20}$/;
const RE_ARCHIVO = /^[A-Za-z0-9]{20}(_mini)?$/;

/** ¿Un uid que cabe en un id de conversación? (solo letras y dígitos: el '__' separa) */
export const esUid = (u) => typeof u === 'string' && RE_UID.test(u);
/** ¿Id de mensaje o de archivo? (20 letras o dígitos) */
export const esIdMsg = (m) => typeof m === 'string' && RE_ID20.test(m);
/** ¿Id de archivo en Storage? (20 letras o dígitos, con «_mini» opcional) */
export const esIdArchivo = (a) => typeof a === 'string' && RE_ARCHIVO.test(a);

/** ¿Id de conversación válido? 'uidA__uidB', los dos alfanuméricos y uidA < uidB. */
export function esIdConv(c) {
  if (typeof c !== 'string') return false;
  const m = RE_CONV.exec(c);
  return !!m && m[1] < m[2];
}

/** El id de la conversación de dos personas (el mismo sin importar el orden), o null si no se puede. */
export function idConversacion(a, b) {
  if (!esUid(a) || !esUid(b) || a === b) return null;
  return a < b ? a + '__' + b : b + '__' + a;
}

/** [uidA, uidB] de un id de conversación, o null. */
export function miembrosDe(convId) {
  if (!esIdConv(convId)) return null;
  const [a, b] = convId.split('__');
  return [a, b];
}

/** Los dos miembros de una conversación: por su id (manda) o, si no hay id, por su lista `miembros`. */
function miembrosDeConv(conv) {
  if (typeof conv === 'string') return miembrosDe(conv);
  if (!conv || typeof conv !== 'object') return null;
  if (typeof conv.id === 'string') return miembrosDe(conv.id);
  const m = conv.miembros;
  if (Array.isArray(m) && m.length === 2) return miembrosDe(m[0] + '__' + m[1]);
  return null;
}

/** El uid del OTRO miembro (conversación o id), o null si `uid` no es miembro. */
export function otroMiembro(conv, uid) {
  const m = miembrosDeConv(conv);
  if (!m || !esUid(uid)) return null;
  if (m[0] === uid) return m[1];
  if (m[1] === uid) return m[0];
  return null;
}

/** ¿`uid` es uno de los dos miembros? */
export const esMiembro = (conv, uid) => otroMiembro(conv, uid) !== null;

const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
/**
 * Id nuevo de 20 letras o dígitos con `crypto.getRandomValues` (sin sesgo: se descartan
 * los bytes ≥ 248 = 4 × 62). Sirve para mensajes y archivos.
 */
export function nuevoId(cripto = globalThis.crypto) {
  if (!cripto || typeof cripto.getRandomValues !== 'function') {
    throw new ErrorChat('desconocido', 'Este navegador no puede generar identificadores seguros. Actualícelo.');
  }
  let s = '';
  while (s.length < 20) {
    const r = cripto.getRandomValues(new Uint8Array(32));
    for (const x of r) if (x < 248 && s.length < 20) s += ABC[x % 62];
  }
  return s;
}

// ── Texto y nombres ────────────────────────────────────────────────────────────
/**
 * Resumen del último mensaje para la lista: el texto ENTERO si cabe en 120 (por unidades y por
 * puntos de código), si no ''. La regla solo acepta '' o el texto exacto del mensaje (≤ 140).
 */
export function resumenDe(texto) {
  const t = typeof texto === 'string' ? texto : '';
  return t.length <= RESUMEN_PAGINA && Array.from(t).length <= RESUMEN_PAGINA ? t : '';
}

/** El texto que se guarda: saltos de línea normalizados y sin espacios al principio ni al final. */
export function textoParaGuardar(texto) {
  return String(texto == null ? '' : texto).replace(/\r\n?/g, '\n').trim();
}

// Controles (\p{Cc}), los de ancho cero y de dirección del texto (U+200B–U+200F, U+202A–U+202E,
// U+2060–U+2069, U+FEFF) y las barras: un «Informe\u202Efdp.apk» no se disfraza de «Informekpa.pdf».
// Van ESCAPADOS (\uXXXX), nunca crudos: crudos, GitHub y el editor muestran la línea en otro orden del que corre
// (lo cuida tests/mensajes_reglas_estatico.test.js en todos los archivos del módulo).
const RE_NOMBRE_PROHIBIDO = /[\p{Cc}\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF/\\]/gu;
const RE_SUSTITUTO_SUELTO = /[\uD800-\uDFFF]/gu;   // con la bandera u, solo los sueltos (un par no cae aquí)

/** Nombre de archivo para guardar y mostrar: sin invisibles ni barras, ≤ 180 caracteres; vacío → «archivo». */
export function limpiarNombreArchivo(n) {
  const s = String(n == null ? '' : n).replace(RE_SUSTITUTO_SUELTO, '').replace(RE_NOMBRE_PROHIBIDO, '').trim();
  const corto = Array.from(s).slice(0, TOPE_NOMBRE_ARCHIVO).join('').trim();
  return corto || 'archivo';
}

/** El nombre de una foto redibujada: misma base, extensión .jpg, ≤ 180 caracteres. */
export function nombreComoJpeg(n) {
  const limpio = limpiarNombreArchivo(n);
  const base = limpio.replace(/\.[A-Za-z0-9]{1,5}$/, '');
  const corta = Array.from(base).slice(0, TOPE_NOMBRE_ARCHIVO - 4).join('').trim();
  return (corta || 'foto') + '.jpg';
}

/** El tipo que declaró el navegador, si es ASCII imprimible de 0 a 100; si no, ''. Solo informativo. */
export function tipoDeclarado(t) {
  return typeof t === 'string' && /^[ -~]{0,100}$/.test(t) ? t : '';
}

/** ¿El texto parece traer una cédula u otro documento de identidad? (aviso antes de enviar) */
export function pareceDocumentoEnTexto(texto) {
  return pareceDocumento(typeof texto === 'string' ? texto : '');
}

// ── Tipo por BYTES (nunca por la extensión ni por lo que declara quien sube) ───
const aU8 = (x) => (x instanceof Uint8Array ? x : x instanceof ArrayBuffer ? new Uint8Array(x)
  : ArrayBuffer.isView(x) ? new Uint8Array(x.buffer, x.byteOffset, x.byteLength) : new Uint8Array(Array.isArray(x) ? x : []));

// Marcas de «ftyp» (bytes 8..12) de video MP4 conocidas. Las de HEIF/HEIC/AVIF NO están: son imágenes.
const MARCAS_MP4 = new Set(['isom', 'iso2', 'iso3', 'iso4', 'iso5', 'iso6', 'mp41', 'mp42', 'mp71', 'avc1',
  'M4V ', 'M4VH', 'M4VP', 'dash', 'MSNV', 'XAVC']);
const MARCAS_HEIF = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1', 'avif', 'avis']);

const imagen = (mime, etiqueta) => ({ clase: 'imagen', mime, etiqueta });
const video = (mime, etiqueta) => ({ clase: 'video', mime, etiqueta });
const archivo = (etiqueta) => ({ clase: 'archivo', mime: 'application/octet-stream', etiqueta });

function lector(b) {
  const es = (off, ...v) => b.length >= off + v.length && v.every((x, i) => b[off + i] === x);
  const ascii = (off, n) => (b.length >= off + n ? String.fromCharCode(...b.subarray(off, off + n)) : '');
  return { es, ascii };
}

/**
 * Qué es un archivo por sus primeros bytes (bastan 64).
 * @param {Uint8Array|ArrayBuffer|number[]} u8
 * @returns {{clase:'imagen'|'video'|'archivo', mime:string, etiqueta:string}}
 *   imagen: JPEG, PNG, GIF87a/89a, WEBP · video: MP4 (marcas conocidas), MOV ('qt  '), WEBM ·
 *   todo lo demás (también SVG, HTML, HEIC y PDF): 'archivo' con 'application/octet-stream'.
 */
export function tipoPorBytes(u8) {
  const b = aU8(u8);
  const { es, ascii } = lector(b);
  if (es(0, 0xFF, 0xD8, 0xFF)) return imagen('image/jpeg', 'Imagen JPEG');
  if (es(0, 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)) return imagen('image/png', 'Imagen PNG');
  const gif = ascii(0, 6);
  if (gif === 'GIF87a' || gif === 'GIF89a') return imagen('image/gif', 'Imagen GIF');
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return imagen('image/webp', 'Imagen WEBP');
  if (ascii(4, 4) === 'ftyp') {
    const marca = ascii(8, 4);
    if (marca === 'qt  ') return video('video/quicktime', 'Video MOV');
    if (MARCAS_MP4.has(marca)) return video('video/mp4', 'Video MP4');
    if (MARCAS_HEIF.has(marca)) return archivo('Imagen HEIC (iPhone)');
    return archivo('Archivo de tipo desconocido');
  }
  if (es(0, 0x1A, 0x45, 0xDF, 0xA3)) return video('video/webm', 'Video WEBM');
  if (ascii(0, 5) === '%PDF-') return archivo('PDF');
  if (es(0, 0x50, 0x4B, 0x03, 0x04)) return archivo('Comprimido ZIP o documento de Office');
  if (es(0, 0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1)) return archivo('Documento de Office antiguo');
  return archivo('Archivo de tipo desconocido');
}

/**
 * ¿Es una foto que se REDIBUJA antes de enviarla (para quitarle Exif y GPS)? JPEG, PNG, WEBP y
 * HEIC/HEIF (si el navegador la puede abrir). El GIF no: se perdería la animación.
 */
export function esFotoRedibujable(u8) {
  const b = aU8(u8);
  const t = tipoPorBytes(b);
  if (t.mime === 'image/jpeg' || t.mime === 'image/png' || t.mime === 'image/webp') return true;
  const { ascii } = lector(b);
  return ascii(4, 4) === 'ftyp' && MARCAS_HEIF.has(ascii(8, 4));
}

// ── Pesos y errores antes de enviar ────────────────────────────────────────────
const MB = 1024 * 1024;
const coma = (n, dec) => n.toFixed(dec).replace('.', ',');

/** «85 MB», «1,2 MB», «640 KB», «12 B». */
export function pesoLegible(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v < 0) return '';
  if (v < 1024) return Math.round(v) + ' B';
  if (v < MB) return Math.max(1, Math.round(v / 1024)) + ' KB';
  const m = v / MB;
  return (m < 10 ? coma(m, 1) : String(Math.round(m))) + ' MB';
}

/** Peso de algo que pasa el tope: nunca «100 MB» si son 100,2 (sería un aviso que se contradice). */
function pesoSobreTope(n) {
  const m = n / MB;
  return (Math.round(m) <= TOPES_CHAT.bytes / MB ? coma(Math.ceil(m * 10) / 10, 1) : String(Math.round(m))) + ' MB';
}

/** «Reproducir · 85 MB» (el peso se ve antes de bajarlo). */
export function etiquetaReproducir(bytes) {
  const p = pesoLegible(bytes);
  return p ? 'Reproducir · ' + p : 'Reproducir';
}

const pareceVideo = (f) => /^video\//i.test(String((f && f.type) || '')) || /\.(mp4|m4v|mov|webm|3gp|mkv|avi)$/i.test(String((f && f.name) || ''));
const pareceFoto = (f) => /^image\//i.test(String((f && f.type) || '')) || /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(String((f && f.name) || ''));
const miles = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/**
 * Lo que impide enviar, en llano, o null si se puede.
 * @param {{texto?:string, archivos?:Array<{name?:string, size?:number, type?:string}>|FileList}} p
 *   (el texto se revisa tal cual lo guardaría textoParaGuardar)
 * @returns {string|null}
 */
export function errorEnvio({ texto, archivos } = {}) {
  const t = textoParaGuardar(texto);
  const l = archivos == null ? [] : Array.from(archivos);
  if (!t && !l.length) return 'Escriba un mensaje o adjunte un archivo.';
  if (t.length > TOPES_CHAT.texto) {
    return 'El mensaje tiene ' + miles(t.length) + ' caracteres; el máximo es ' + miles(TOPES_CHAT.texto) + '. Divídalo en dos mensajes.';
  }
  if (l.length > TOPES_CHAT.adjuntos) {
    return 'Puede enviar hasta ' + TOPES_CHAT.adjuntos + ' archivos por mensaje; eligió ' + l.length + '. Envíelos en dos mensajes.';
  }
  for (const f of l) {
    const n = Number(f && f.size);
    const nombre = limpiarNombreArchivo(f && f.name);
    if (!Number.isFinite(n) || n <= 0) return 'El archivo «' + nombre + '» está vacío (0 bytes): no se puede enviar.';
    if (n > TOPES_CHAT.bytes) {
      const cual = l.length > 1 ? ' (es «' + nombre + '»)' : '';
      if (pareceVideo(f)) return 'El video pesa ' + pesoSobreTope(n) + '; el máximo es 100 MB. Grábelo más corto o en 720p' + cual + '.';
      if (pareceFoto(f)) return 'La foto «' + nombre + '» pesa ' + pesoSobreTope(n) + '; el máximo es 100 MB.';
      return 'El archivo «' + nombre + '» pesa ' + pesoSobreTope(n) + '; el máximo es 100 MB. Compártalo partido o comprimido.';
    }
  }
  return null;
}

// ── Horas ──────────────────────────────────────────────────────────────────────
/** Marca de tiempo de Firestore (o número, Date, {seconds, nanoseconds}) → milisegundos, o null. */
export function aMs(t) {
  if (t == null) return null;
  if (typeof t === 'number') return Number.isFinite(t) ? t : null;
  if (t instanceof Date) return Number.isNaN(t.getTime()) ? null : t.getTime();
  if (typeof t.toMillis === 'function') return t.toMillis();
  if (typeof t.seconds === 'number') return t.seconds * 1000 + Math.floor((Number(t.nanoseconds) || 0) / 1e6);
  return null;
}

// ── «Nuevo» y «Visto» ──────────────────────────────────────────────────────────
const leidoDe = (conv, uid) => {
  const l = conv && conv.leido && typeof conv.leido === 'object' ? conv.leido[uid] : null;
  return l && typeof l === 'object' ? l : null;
};

/**
 * ¿`uid` tiene algo sin leer en la conversación? Hay último mensaje y su «leído» no apunta a él.
 * (Al enviar, la regla deja el leído del remitente en su propio mensaje: lo propio nunca es «nuevo».)
 */
export function hayNovedad(conv, uid) {
  if (!esMiembro(conv, uid)) return false;
  const u = conv.ultimo;
  if (!u || !esIdMsg(u.msgId)) return false;
  const l = leidoDe(conv, uid);
  return !l || l.msgId !== u.msgId;
}

/**
 * «Visto dd/mm hh:mm» del último mensaje propio: si el último de la conversación es de `uid` y el
 * otro ya lo leyó, {msgId, enMs} (cuándo lo leyó); si no, null.
 */
export function vistoPorOtro(conv, uid) {
  const otro = otroMiembro(conv, uid);
  const u = conv && conv.ultimo;
  if (!otro || !u || u.por !== uid || !esIdMsg(u.msgId)) return null;
  const l = leidoDe(conv, otro);
  if (!l || l.msgId !== u.msgId) return null;
  const enMs = l.enMs != null ? aMs(l.enMs) : aMs(l.en);
  return { msgId: u.msgId, enMs };
}

// ── Lectura: documentos → objetos de la pantalla ───────────────────────────────
const texto = (v) => (typeof v === 'string' ? v : '');

/**
 * Conversación leída → objeto de la pantalla, o null si el id no es válido.
 * Con `uid` agrega `otro: {uid, nombre}` y `novedad` (hayNovedad).
 * @returns {{id, miembros:[string,string], nombres:Object<string,string>, creadoPor:{uid,nombre}|null,
 *   creadoEnMs:number|null, actualizadoEnMs:number|null, ultimo:null|{msgId, por, resumen, enMs},
 *   pendientePara:string|null, leido:Object<string,{msgId:string, enMs:number|null}>,
 *   otro?:{uid:string, nombre:string}, novedad?:boolean}|null}
 */
export function normalizarConversacion(id, datos, uid) {
  const m = miembrosDe(id);
  if (!m) return null;
  const d = datos || {};
  const nombres = {};
  for (const x of m) nombres[x] = texto(d.nombres && d.nombres[x]);
  const u = d.ultimo && typeof d.ultimo === 'object' && esIdMsg(d.ultimo.msgId)
    ? { msgId: d.ultimo.msgId, por: texto(d.ultimo.por), resumen: texto(d.ultimo.resumen), enMs: aMs(d.ultimo.en) }
    : null;
  const leido = {};
  for (const x of m) {
    const l = d.leido && d.leido[x];
    if (l && typeof l === 'object' && esIdMsg(l.msgId)) leido[x] = { msgId: l.msgId, enMs: aMs(l.en) };
  }
  const conv = {
    id,
    miembros: m,
    nombres,
    creadoPor: d.creadoPor && typeof d.creadoPor === 'object' ? { uid: texto(d.creadoPor.uid), nombre: texto(d.creadoPor.nombre) } : null,
    creadoEnMs: aMs(d.creadoEn),
    actualizadoEnMs: aMs(d.actualizadoEn),
    ultimo: u,
    pendientePara: m.includes(d.pendientePara) ? d.pendientePara : null,
    leido
  };
  if (uid !== undefined) {
    const o = otroMiembro(conv, uid);
    conv.otro = o ? { uid: o, nombre: nombres[o] } : null;
    conv.novedad = hayNovedad(conv, uid);
  }
  return conv;
}

/**
 * Mensaje leído → objeto de la pantalla, o null si el id no es válido. Los adjuntos con id malo se
 * descartan y el nombre se vuelve a limpiar (defensa en profundidad: la regla ya lo exige).
 * @returns {{id, por:{uid,nombre}, enMs:number|null, texto:string,
 *   adjuntos:Array<{id,nombre,tipo,bytes,mini}>, pendiente:boolean}|null}
 */
export function normalizarMensaje(id, datos, pendiente = false) {
  if (!esIdMsg(id)) return null;
  const d = datos || {};
  const adjuntos = (Array.isArray(d.adjuntos) ? d.adjuntos : [])
    .filter((a) => a && typeof a === 'object' && esIdMsg(a.id))
    .map((a) => ({
      id: a.id,
      nombre: limpiarNombreArchivo(a.nombre),
      tipo: tipoDeclarado(a.tipo),
      bytes: Number.isFinite(Number(a.bytes)) ? Number(a.bytes) : 0,
      mini: a.mini === true
    }));
  return {
    id,
    por: { uid: texto(d.por && d.por.uid), nombre: texto(d.por && d.por.nombre) },
    enMs: aMs(d.en),
    texto: texto(d.texto),
    adjuntos,
    pendiente: pendiente === true
  };
}

// ── La ventana en vivo + «Ver mensajes anteriores» sin perder ninguno ──────────
const valores = (x) => (x instanceof Map ? [...x.values()] : Array.isArray(x) ? x : []);

/** Mensajes en orden de llegada (el más viejo primero); los que aún no tienen hora, al final. */
export function ordenarMensajes(lista) {
  const ms = (m) => (m && m.enMs != null && Number.isFinite(m.enMs) ? m.enMs : Infinity);
  return valores(lista).filter(Boolean).slice().sort((a, b) => (ms(a) - ms(b)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

const conHora = (m) => m && m.enMs != null && Number.isFinite(m.enMs);

/**
 * ¿La ventana en vivo NO se toca con lo ya cargado? Pasa si llegaron más de 50 mensajes mientras no
 * se escuchaba (pagehide, sin red mucho rato): la ventana viene LLENA (50) y su mensaje más viejo es
 * más NUEVO que el más nuevo confirmado de lo cargado antes. Entre las dos puede faltar un tramo
 * que nadie pediría nunca («anteriores» arranca del más viejo de TODO lo cargado).
 */
export function ventanaSinContacto(mapa, ventana) {
  const v = (ventana ? Array.from(ventana) : []).filter((m) => m && esIdMsg(m.id));
  if (v.length < TOPES_CHAT.listado) return false;   // no viene llena: trae todo lo que hay hasta el principio
  const horasV = v.filter(conHora).map((m) => m.enMs);
  const horasA = valores(mapa).filter((m) => m && m.pendiente === false && conHora(m)).map((m) => m.enMs);
  if (!horasV.length || !horasA.length) return false;
  return Math.min(...horasV) > Math.max(...horasA);
}

/**
 * Une mensajes en un Map por id SIN quitar nada: lo que sale de la ventana en vivo (los 50 más
 * nuevos) se conserva, y la ventana y las páginas de «anteriores» nunca se pisan. Si llega otra
 * vez un mensaje, se actualiza, salvo que la copia nueva diga «pendiente» y la guardada ya estaba
 * confirmada por el servidor (nunca se retrocede).
 * Con {ventana: true} (lo que entrega escucharMensajes): si la ventana viene llena y no se toca con lo
 * ya cargado (ventanaSinContacto), se DESCARTA lo viejo y queda solo la ventana (más los mensajes
 * locales que todavía no tienen hora): así «Ver mensajes anteriores» sigue desde el más viejo de la
 * ventana y no queda un hueco que nunca se pide. Lo descartado vuelve con «anteriores».
 * @param {Map<string,object>|null} mapa
 * @param {Iterable<object>} docs  mensajes normalizados
 * @param {{ventana?:boolean}} [opciones]
 * @returns {Map<string,object>} un Map NUEVO (el de entrada no cambia)
 */
export function fusionarMensajes(mapa, docs, opciones) {
  const ventana = !!opciones && typeof opciones === 'object' && opciones.ventana === true;
  let base = mapa instanceof Map ? mapa : new Map();
  if (ventana && ventanaSinContacto(base, docs)) {
    base = new Map([...base].filter(([, m]) => m && !conHora(m)));
  }
  const out = new Map(base);
  for (const m of docs ? Array.from(docs) : []) {
    if (!m || !esIdMsg(m.id)) continue;
    const previo = out.get(m.id);
    if (previo && previo.pendiente === false && m.pendiente === true) continue;
    out.set(m.id, m);
  }
  return out;
}

/** El mensaje confirmado más viejo (cursor de «Ver mensajes anteriores»), o null. */
export function masViejo(lista) {
  return ordenarMensajes(valores(lista).filter((m) => m && !m.pendiente && m.enMs != null))[0] || null;
}

// ── Storage ────────────────────────────────────────────────────────────────────
/**
 * Margen para decir que un archivo se subió DESPUÉS de enviado su mensaje. La página siempre sube
 * los archivos ANTES del lote del mensaje; la regla de Storage no puede impedir que el autor suba
 * más tarde un archivo que su mensaje describe y que nunca subió («rellenarlo», límite conocido de
 * storage.rules: comprobarlo sería un 3.er documento). Al bajarlo se compara su fecha de subida.
 */
export const MARGEN_ARCHIVO_TARDE_MS = 15 * 60 * 1000;

/**
 * ¿El archivo se subió más de 15 minutos DESPUÉS de la hora del mensaje? Para que la pantalla lo
 * marque «Archivo agregado después del envío (dd/mm hh:mm)» (textoArchivoAgregadoDespues).
 * @param {{enMs:number|null}|number|null} msg  el mensaje (o su hora en ms)
 * @param {number|string|Date|null} subidoEn  la fecha de subida que trae bajarArchivo (subidoEnMs)
 */
export function archivoAgregadoDespues(msg, subidoEn) {
  const en = aMs(msg && typeof msg === 'object' && !(msg instanceof Date) && typeof msg.toMillis !== 'function' ? msg.enMs : msg);
  const sub = typeof subidoEn === 'string' ? (Number.isNaN(Date.parse(subidoEn)) ? null : Date.parse(subidoEn)) : aMs(subidoEn);
  if (en == null || sub == null) return false;
  return sub - en > MARGEN_ARCHIVO_TARDE_MS;
}

/**
 * chat/{convId}/{autor}/{msgId}/{archivoId}, o null si algo no cuadra: el autor debe ser
 * miembro de la conversación y los ids con su forma (archivoId con «_mini» para la miniatura).
 */
export function rutaArchivo(convId, autor, msgId, archivoId) {
  if (!esMiembro(convId, autor) || !esIdMsg(msgId) || !esIdArchivo(archivoId)) return null;
  return COL_CHAT.storage + '/' + convId + '/' + autor + '/' + msgId + '/' + archivoId;
}

// ── Escritura: la forma EXACTA de cada documento (la valida la regla) ──────────
const quien = (yo) => ({ uid: String(yo.uid), nombre: typeof yo.nombre === 'string' ? yo.nombre : '' });

/**
 * chat_conv/{convId} al crearla (8 campos). `ts` = serverTimestamp() del SDK.
 * @param {{yo:{uid,nombre}, otro:{uid,nombre}, ts:any}} p
 */
export function documentoConversacion({ yo, otro, ts }) {
  const convId = idConversacion(yo && yo.uid, otro && otro.uid);
  if (!convId) throw new ErrorChat('validacion', 'No se puede crear una conversación con esa persona.');
  const a = quien(yo); const b = quien(otro);
  return {
    miembros: miembrosDe(convId),
    nombres: { [a.uid]: a.nombre, [b.uid]: b.nombre },
    creadoPor: a,
    creadoEn: ts,
    actualizadoEn: ts,
    ultimo: null,
    pendientePara: null,
    leido: {}
  };
}

/**
 * chat_conv/{convId}/mensajes/{msgId} (4 campos).
 * @param {{yo:{uid,nombre}, texto:string, adjuntos:Array<{id,nombre,tipo,bytes,mini}>, ts:any}} p
 */
export function documentoMensaje({ yo, texto: t, adjuntos, ts }) {
  return {
    por: quien(yo),
    en: ts,
    texto: typeof t === 'string' ? t : '',
    adjuntos: (adjuntos || []).map((a) => ({ id: a.id, nombre: a.nombre, tipo: a.tipo, bytes: a.bytes, mini: a.mini === true }))
  };
}

/**
 * El update (a) de la conversación, en el MISMO lote del mensaje: solo actualizadoEn, ultimo,
 * pendientePara y la clave PROPIA de leido (ruta 'leido.<uid>', así la del otro no se toca).
 * @param {{convId:string, yo:{uid}, msgId:string, texto:string, ts:any}} p
 */
export function cambioEnvio({ convId, yo, msgId, texto: t, ts }) {
  const otro = otroMiembro(convId, yo && yo.uid);
  if (!otro || !esIdMsg(msgId)) throw new ErrorChat('validacion', 'Esta conversación no es suya.');
  return {
    actualizadoEn: ts,
    ultimo: { msgId, por: yo.uid, resumen: resumenDe(t), en: ts },
    pendientePara: otro,
    ['leido.' + yo.uid]: { msgId, en: ts }
  };
}

/**
 * El update (b) «marcar leído», o null si no hay novedad: la clave propia de leido apunta al
 * último mensaje y, si el pendiente era yo, pendientePara vuelve a null (si era el otro, no se toca).
 */
export function cambioLeido(conv, uid, ts) {
  if (!hayNovedad(conv, uid)) return null;
  const c = { ['leido.' + uid]: { msgId: conv.ultimo.msgId, en: ts } };
  if (conv.pendientePara === uid) c.pendientePara = null;
  return c;
}

/**
 * Id del documento de aceptación: uno POR VERSIÓN del acuerdo (uid + '__' + versión). Así, cuando el
 * texto cambie (v2), la persona crea OTRO documento y no queda atrapada: el de v1 no se toca (la regla
 * no deja cambiarlo) y el de v2 nace aparte. null si el uid no sirve.
 */
export function idAcuerdo(uid, version = ACUERDO_CHAT.version) {
  if (!esUid(uid) || typeof version !== 'string' || !/^[a-z0-9-]{1,40}$/.test(version)) return null;
  return uid + '__' + version;
}

/** chat_acuerdos/{uid}__{versión} (3 campos): la versión y el texto EXACTO que la persona vio. */
export function documentoAcuerdo(ts, acuerdo = ACUERDO_CHAT) {
  return { version: acuerdo.version, texto: acuerdo.texto, en: ts };
}
