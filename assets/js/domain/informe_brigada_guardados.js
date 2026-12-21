// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Informe Brigada · ARCHIVOS GUARDADOS (99 §272) · dominio puro
// ──────────────────────────────────────────────────────────────────────────────
// Pedido del Ingeniero (2026-12-18): guardar en la plataforma (1) los informes
// hechos por fuera (PDF o Word) de cada equipo y (2) el PDF que SGM arma de cada
// versión EMITIDA. Una META por archivo en Firestore (informes_brigada_guardados/
// {gid}) y los bytes en Storage (informes_brigada_guardados/{gid}/{aid}).
//
// Aquí vive lo que se sabe SIN red ni pantalla, para que lo usen igual el
// repositorio de la nube (data/informes_brigada_guardados.js), el local en
// memoria (data/informes_brigada_guardados_local.js) y las pantallas:
//   · ids, rutas, tipos por BYTES (nunca por la extensión) y topes;
//   · la meta exacta que exigen las reglas (validarMeta es la regla en JS);
//   · los planes de escritura (subido, generado, retiro) y la tabla «Todos».
// Las MISMAS constantes están en firestore.rules y storage.rules (bloque
// «Archivos guardados del Informe Brigada»): una prueba las amarra.
//
// Archivo NUEVO (L-102): ninguno de los archivos que importa gana exportaciones.
// Puro y síncrono: sin red, sin DOM. Se prueba con `node --test`.
// ══════════════════════════════════════════════════════════════════════════════

import { ErrorIBR, esHuella, esIdInforme, idAleatorio, normalizarEquipoRef, aIso } from './informe_brigada_rutas.js';
import { normalizarActividad, errorActividad } from './informe_brigada_actividad.js';
import { plano, etiquetaEstado } from './informe_brigada_listado.js';
import { matriculaArchivo } from './informe_brigada_formato.js';

// ── Identidad y colección ─────────────────────────────────────────────────────
export const ESQUEMA_GUARDADO = 'ibg@1';
export const COL_GUARDADOS = 'informes_brigada_guardados';   // colección de Firestore y carpeta de Storage
/** Todo se sube así: nada se sirve como HTML ni SVG; la página vuelve a tipar por los bytes. */
export const TIPO_SUBIDA = 'application/octet-stream';
export const ORIGENES = Object.freeze(['subido', 'generado']);
export const ESTADOS_GUARDADO = Object.freeze(['vigente', 'retirado']);
export const TIPOS = Object.freeze({
  pdf: Object.freeze({ mime: 'application/pdf', ext: '.pdf', etiqueta: 'PDF' }),
  docx: Object.freeze({ mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ext: '.docx', etiqueta: 'Word' }),
  doc: Object.freeze({ mime: 'application/msword', ext: '.doc', etiqueta: 'Word 97-2003' })
});
// El tope de 50 MB se escribe SIEMPRE como producto (el número suelto tiene 8 dígitos y choca con la guardia de N.º).
export const TOPES_GUARDADOS = Object.freeze({
  archivo: 50 * 1024 * 1024, nombre: 180, tituloMin: 3, tituloMax: 200, nota: 500, motivoMin: 10, motivoMax: 500,
  lista: 200, informesPagina: 50, deEquipo: 50, deInforme: 50, porHuella: 10, versionMax: 9999, reemplazos: 9,
  // Subestación y serie de la meta (SEG-1): las metas son LIVIANAS («Todos» baja 200 por página). Los mismos en ibgEquipoLiviano.
  subestacion: 120, serie: 80
});
/** Claves de la meta en Firestore, en el MISMO orden que `ibgClaves()` de las reglas. */
export const CLAVES_META = Object.freeze(['esquema', 'origen', 'tipo', 'nombre', 'tamano', 'huella', 'almacen', 'ruta',
  'equipo_ref', 'titulo', 'fecha', 'nota', 'informeId', 'version', 'reemplazo', 'huellaVersion', 'estado', 'retiro',
  'subidoPor', 'en']);
/** Texto EXACTO de las reglas (una prueba los amarra; en el archivo de reglas las barras van dobles). */
export const PATRONES = Object.freeze({
  gidSubido: '^g[A-Za-z0-9]{20}$',
  gidGenerado: '^[A-Za-z0-9_-]{1,64}_v[1-9][0-9]{0,3}_pdf(_r[1-9])?$',   // solo Storage (Firestore arma el gid exacto)
  aid: '^a[A-Za-z0-9]{20}$',
  fecha: '^20[0-9]{2}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$',
  nombreProhibido: '(?s).*[\\p{Cc}\\x{00AD}\\x{200B}-\\x{200F}\\x{202A}-\\x{202E}\\x{2060}-\\x{2064}\\x{2066}-\\x{2069}\\x{FEFF}].*'
});
/** Claves por las que se ordena la tabla «Todos los informes». */
export const CLAVES_ORDEN_TODOS = Object.freeze(['fecha', 'equipo', 'titulo', 'estado', 'origen']);

// ── Expresiones en JavaScript (las mismas de arriba) ──────────────────────────
const RE_GID_SUBIDO = new RegExp(PATRONES.gidSubido);
const RE_GID_GENERADO = new RegExp(PATRONES.gidGenerado);
const RE_AID = new RegExp(PATRONES.aid);
const RE_FECHA = new RegExp(PATRONES.fecha);
/** El conjunto de `nombreProhibido` (RE2 `\x{…}` → JS `\u{…}`), para buscar UN carácter. */
const RE_NOMBRE_PROHIBIDO = /[\p{Cc}\u{00AD}\u{200B}-\u{200F}\u{202A}-\u{202E}\u{2060}-\u{2064}\u{2066}-\u{2069}\u{FEFF}]/u;
const RE_NOMBRE_PROHIBIDO_G = new RegExp(RE_NOMBRE_PROHIBIDO.source, 'gu');
/**
 * Otros que no se ven y que solo QUITA la página (la regla no los nombra; quitar de más es seguro): los rellenos coreanos y
 * el separador mongol que ya quita la actividad (informe_brigada_actividad.js), la marca de letra árabe U+061C, el
 * unidor de grafemas U+034F y las etiquetas U+E0000–U+E007F. Sin esto, un nombre podía verse como «.pdf» solo.
 */
const RE_NOMBRE_INVISIBLE_G = /[\u{034F}\u{061C}\u{115F}\u{1160}\u{180E}\u{3164}\u{FFA0}\u{E0000}-\u{E007F}]/gu;
const PREFIJO = COL_GUARDADOS + '/';

const str = (v) => (v == null ? '' : String(v));
const entero = (v) => (Number.isInteger(v) ? v : (Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0));
const autorDe = (p) => (p && p.uid ? { uid: str(p.uid), nombre: str(p.nombre) } : null);
const mb = (n) => (n / 1048576).toFixed(1).replace('.', ',');
/** Megas redondeados HACIA ARRIBA (50 MiB + 1 B dice «50,1», no «50,0»: el número explica el rechazo). */
const mbArriba = (n) => (Math.ceil((n / 1048576) * 10) / 10).toFixed(1).replace('.', ',');
/** ¿Es una clave propia del objeto? (Como la función nueva de 2022, que pide Safari 15.4; esta corre en cualquier navegador.) */
const propio = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// ══════════════════════════════════════════════════════════════════════════════
// Ids y rutas
// ══════════════════════════════════════════════════════════════════════════════

/** Id de un archivo subido: 'g' + 20 [A-Za-z0-9]. */
export const nuevoIdGuardado = () => 'g' + idAleatorio(20);

const esEnteroEntre = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;

/** Id del PDF generado de una versión: '<informeId>_v<n>_pdf' y, si es un reemplazo (A10), + '_r<k>'. */
export function idGenerado(informeId, version, reemplazo = 0) {
  if (!esIdInforme(informeId)) throw new ErrorIBR('validacion', 'Identificador de informe inválido.');
  if (!esEnteroEntre(version, 1, TOPES_GUARDADOS.versionMax)) throw new ErrorIBR('validacion', 'Número de versión inválido.');
  if (!esEnteroEntre(reemplazo, 0, TOPES_GUARDADOS.reemplazos)) throw new ErrorIBR('validacion', 'Número de reemplazo inválido.');
  return `${informeId}_v${version}_pdf` + (reemplazo >= 1 ? `_r${reemplazo}` : '');
}

/**
 * Qué toca con el PDF generado de una versión, según los que ya hay (los de `listarDeInforme`):
 * alguno vigente → { vigente: meta }; ninguno → { reemplazo: 0 }; todos retirados → { reemplazo: max + 1 };
 * con el 9 ya retirado → { agotado: true } (A10: a lo sumo 10 por versión).
 */
export function siguienteReemplazo(metas, version) {
  const deVersion = (Array.isArray(metas) ? metas : [])
    .filter((m) => m && m.origen === 'generado' && entero(m.version) === Number(version));
  if (!deVersion.length) return { reemplazo: 0 };
  const vigente = deVersion.find((m) => m.estado !== 'retirado');
  if (vigente) return { vigente };
  const max = Math.max(...deVersion.map((m) => entero(m.reemplazo)));
  if (max >= TOPES_GUARDADOS.reemplazos) return { agotado: true };
  return { reemplazo: max + 1 };
}

/** ¿Es un id de archivo guardado (subido o generado)? */
export const esIdGuardado = (gid) => typeof gid === 'string' && (RE_GID_SUBIDO.test(gid) || RE_GID_GENERADO.test(gid));

/** Ruta del archivo (la MISMA en la meta y en Storage). */
export function rutaGuardado(gid, aid) {
  if (!esIdGuardado(gid)) throw new ErrorIBR('validacion', 'Identificador de archivo guardado inválido.');
  if (typeof aid !== 'string' || !RE_AID.test(aid)) throw new ErrorIBR('validacion', 'Identificador de archivo inválido.');
  return PREFIJO + gid + '/' + aid;
}

/** ¿La ruta es la de ESE gid, con un aid bien formado? */
export function esRutaGuardado(ruta, gid) {
  if (typeof ruta !== 'string' || typeof gid !== 'string' || !gid) return false;
  const base = PREFIJO + gid + '/';
  return ruta.startsWith(base) && RE_AID.test(ruta.slice(base.length));
}

// ══════════════════════════════════════════════════════════════════════════════
// Tipos por BYTES (la regla no ve los bytes: lo decide la página)
// ══════════════════════════════════════════════════════════════════════════════

const empiezaCon = (b, sec) => b.length >= sec.length && sec.every((x, i) => b[i] === x);
const ES_PDF = [0x25, 0x50, 0x44, 0x46, 0x2D];                               // %PDF-
const ES_ZIP = [0x50, 0x4B, 0x03, 0x04];
const ES_OLE = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];
const ES_JPEG = [0xFF, 0xD8, 0xFF];
const ES_PNG = [0x89, 0x50, 0x4E, 0x47];
const ascii = (t) => [...t].map((c) => c.charCodeAt(0));
const utf16le = (t) => [...t].flatMap((c) => [c.charCodeAt(0), 0]);
const WORD_DOCUMENT_XML = ascii('word/document.xml');
/** Las macros de un Word: solo las trae un .docm (con este nombre de entrada, que en un ZIP no va comprimido). */
const WORD_MACROS = ascii('word/vbaProject.bin');
const WORD_DOCUMENT = utf16le('WordDocument');
const ENCRYPTED_PACKAGE = utf16le('EncryptedPackage');
/** El encabezado de un PDF puede venir tras basura (Acrobat lo abre si está en los primeros 1024 bytes). */
const PDF_DESPLAZADO = 1024;

/** ¿`b` contiene la secuencia `sec` en cualquier parte? (indexOf del primer byte y comparación del resto). */
function contiene(b, sec) {
  const n = sec.length;
  let i = b.indexOf(sec[0]);
  while (i !== -1 && i + n <= b.length) {
    let k = 1;
    while (k < n && b[i + k] === sec[k]) k++;
    if (k === n) return true;
    i = b.indexOf(sec[0], i + 1);
  }
  return false;
}
const comoBytes = (bytes) => (bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []));
const u16 = (b, i) => b[i] | (b[i + 1] << 8);
const u32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
const LATIN1 = new TextDecoder('latin1');

/**
 * Los nombres de las entradas de un ZIP, leídos de su DIRECTORIO CENTRAL (al final del archivo), o null si no se puede
 * leer (truncado, ZIP64 o sin directorio): entonces se decide por el contenido, como antes. Así un .zip que GUARDA
 * adentro un .docx (sin comprimir) ya no pasa por Word: sus entradas son «x.docx», no «word/document.xml» (DAT-5).
 */
function entradasZip(b) {
  const ultimo = b.length - 22;
  for (let i = ultimo; i >= 0 && i >= ultimo - 0xFFFF; i--) {
    if (b[i] !== 0x50 || b[i + 1] !== 0x4B || b[i + 2] !== 0x05 || b[i + 3] !== 0x06) continue;
    if (i + 22 + u16(b, i + 20) > b.length) continue;   // el comentario del ZIP no cabe: no es el final de verdad
    const n = u16(b, i + 10);
    const ini = u32(b, i + 16);
    if (n === 0xFFFF || ini === 0xFFFFFFFF || ini + u32(b, i + 12) > i) return null;
    const nombres = [];
    let p = ini;
    for (let k = 0; k < n; k++) {
      if (p + 46 > i || u32(b, p) !== 0x02014B50) return null;
      const largo = u16(b, p + 28);
      nombres.push(LATIN1.decode(b.subarray(p + 46, p + 46 + largo)));
      p += 46 + largo + u16(b, p + 30) + u16(b, p + 32);
    }
    return nombres;
  }
  return null;
}

/** ¿Es un Word .docx? null = no es un ZIP de Word; 'macros' = es un .docm (Word no lo abre renombrado a .docx). */
function claseZipWord(b) {
  if (!empiezaCon(b, ES_ZIP)) return null;
  const nombres = entradasZip(b);
  const documento = nombres ? nombres.includes('word/document.xml') : contiene(b, WORD_DOCUMENT_XML);
  if (!documento) return null;
  const macros = nombres ? nombres.includes('word/vbaProject.bin') : contiene(b, WORD_MACROS);
  return macros ? 'macros' : 'docx';
}

/**
 * La clase (CLSID) de la raíz de un archivo OLE, en hex tal como va en el archivo, o '' si no se puede leer. Un Excel o
 * un PowerPoint antiguo con un Word INCRUSTADO también contiene «WordDocument» (en su carpeta del objeto): su raíz dice
 * qué es el archivo. Un Word con un Excel incrustado sigue siendo Word (DAT-5).
 */
function claseRaizOle(b) {
  if (!empiezaCon(b, ES_OLE) || b.length < 512) return '';
  const corrimiento = u16(b, 0x1E);
  if (corrimiento !== 9 && corrimiento !== 12) return '';
  const sector = u32(b, 0x30);
  if (sector >= 0xFFFFFFFA) return '';
  const p = (sector + 1) * (1 << corrimiento);   // primera entrada del directorio = la raíz
  if (p + 0x60 > b.length || b[p + 0x42] !== 5) return '';
  return [...b.subarray(p + 0x50, p + 0x60)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
/**
 * Raíces de Office que NO son Word (la clase en el orden de bytes del archivo): Excel 97-2003 (Excel.Sheet.8),
 * Excel 5/95 (Excel.Sheet.5) y PowerPoint 97-2003 (PowerPoint.Show.8). Un Word lleva la de Word.Document.8; otros
 * programas a veces la dejan en ceros: por eso se descarta lo conocido y no se exige la de Word.
 */
const OLE_NO_WORD = new Set([
  '2008020000000000c000000000000046',
  '1008020000000000c000000000000046',
  '108d81649b4fcf1186ea00aa00b929e8'
]);

/** 'pdf' | 'docx' | 'doc' | null, por el contenido. */
export function tipoPorBytes(bytes) {
  const b = comoBytes(bytes);
  if (empiezaCon(b, ES_PDF)) return 'pdf';
  if (claseZipWord(b) === 'docx') return 'docx';
  if (empiezaCon(b, ES_OLE) && contiene(b, WORD_DOCUMENT) && !OLE_NO_WORD.has(claseRaizOle(b))) return 'doc';
  return null;
}

/** Por qué no sirve el archivo (en español llano), o null si es PDF o Word. */
export function motivoTipoInvalido(bytes) {
  const b = comoBytes(bytes);
  if (!b.length) return 'El archivo está vacío.';
  if (tipoPorBytes(b)) return null;
  if (claseZipWord(b) === 'macros') {
    return 'Es un Word con macros (.docm): guárdelo como .docx sin macros o como PDF y cárguelo de nuevo.';
  }
  if (empiezaCon(b, ES_ZIP)) return 'Es un archivo comprimido (ZIP, Excel o similar), no un Word (.docx).';
  if (empiezaCon(b, ES_OLE)) {
    if (contiene(b, ENCRYPTED_PACKAGE)) return 'El Word está protegido con contraseña: guárdelo sin protección y cárguelo de nuevo.';
    return 'Es un archivo antiguo de Office que no es Word (por ejemplo Excel .xls o PowerPoint .ppt).';
  }
  if (empiezaCon(b, ES_JPEG) || empiezaCon(b, ES_PNG)) return 'Es una imagen: cargue el PDF o el Word del informe.';
  // Lo que se llama .pdf o .doc pero no lo es por dentro: un mensaje que no contradiga a la persona.
  if (contiene(b.subarray(0, PDF_DESPLAZADO + ES_PDF.length), ES_PDF)) {
    return 'El PDF trae datos de más antes de su encabezado: vuelva a guardarlo (o imprímalo como PDF) y cárguelo de nuevo.';
  }
  // Los primeros 512 bytes como texto, sin la marca de orden de bytes de UTF-8 (EF BB BF) ni espacios al inicio.
  const inicio = new TextDecoder('latin1').decode(b.subarray(0, 512)).replace(/^\u00EF\u00BB\u00BF/, '').trimStart();
  if (inicio.startsWith('{\\rtf')) {
    return 'Es un documento RTF (texto enriquecido), no un Word: ábralo en Word y guárdelo como .docx o como PDF.';
  }
  // Lo que exportan como «Word» algunos sistemas: una página web (HTML o MHTML) o el XML de Word 2003.
  if (/^(mime-version:|<!doctype html|<\?xml)|<html[\s>]/i.test(inicio)) {
    return 'Es una página web o un XML guardado con nombre de Word: ábralo en Word y guárdelo como .docx o como PDF.';
  }
  return 'Solo se cargan informes en PDF o en Word (.docx o .doc).';
}

/** Errores del tamaño (vacío = sirve). */
export function validarTamano(tamano) {
  if (!Number.isInteger(tamano) || tamano < 1) return ['El archivo está vacío.'];
  if (tamano > TOPES_GUARDADOS.archivo) return [`El archivo pesa ${mbArriba(tamano)} MB; el máximo es 50 MB.`];
  return [];
}

// ══════════════════════════════════════════════════════════════════════════════
// Nombres de archivo
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Nombre para guardar y pintar: sin ruta, sin controles ni marcas invisibles o de dirección (disfrazan la
 * extensión: «Informe‮fdp.apk»), en NFC, sin espacios dobles, con la extensión de su tipo REAL y ≤ 180.
 */
export function nombreLimpio(nombre, tipo) {
  const ext = (TIPOS[tipo] && TIPOS[tipo].ext) || '';
  let s = str(nombre).split(/[\\/]/).pop();
  s = s.replace(RE_NOMBRE_PROHIBIDO_G, '').replace(RE_NOMBRE_INVISIBLE_G, '').normalize('NFC').replace(/\s+/g, ' ').trim();
  if (ext && !s.toLowerCase().endsWith(ext)) s = s + ext;
  let base = ext ? s.slice(0, s.length - ext.length) : s;
  const fin = ext ? s.slice(s.length - ext.length) : '';
  if (!base.trim()) return 'informe' + ext;
  const max = TOPES_GUARDADOS.nombre - fin.length;
  if (base.length > max) {
    base = base.slice(0, max);
    if (/[\uD800-\uDBFF]$/.test(base)) base = base.slice(0, -1);   // no partir una letra de dos unidades
    base = base.replace(/\s+$/, '');
  }
  return base + fin;
}

/** Nombre para descargar (sin los caracteres que Windows no admite). */
export const nombreDescarga = (meta) => nombreLimpio(meta && meta.nombre, meta && meta.tipo).replace(/[/\\:*?"<>|]/g, '_');

/** Nombre del PDF de una versión: «INFORME T9-Z_Z-PRU v1.pdf». */
export const nombreGenerado = (matricula, version) => 'INFORME ' + matriculaArchivo(matricula) + ' v' + version + '.pdf';

// ══════════════════════════════════════════════════════════════════════════════
// Fechas (en Colombia: UTC-5 sin horario de verano, como odtHoyBogota de las reglas)
// ══════════════════════════════════════════════════════════════════════════════

const FMT_BOGOTA = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' });

/** Hoy en Colombia, 'AAAA-MM-DD'. */
export const hoyColombia = (ahora = Date.now()) => FMT_BOGOTA.format(new Date(ahora));

/** ISO, Date, Timestamp o {seconds} → 'AAAA-MM-DD' en Colombia ('' si no se lee). Una fecha sola se deja igual. */
export function fechaColombia(valor) {
  if (typeof valor === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(valor)) return valor;
  const iso = aIso(valor);
  if (!iso) return '';
  const t = Date.parse(iso);
  return Number.isFinite(t) ? FMT_BOGOTA.format(new Date(t)) : '';
}

const DIAS_MES = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const bisiesto = (a) => (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0;

/** null si la fecha del informe sirve; si no, qué falla. La regla deja pasar el 29/02 de cualquier año: aquí se frena. */
export function errorFecha(f, { hoy = hoyColombia() } = {}) {
  if (typeof f !== 'string' || !RE_FECHA.test(f)) return 'Escriba la fecha del informe (día, mes y año).';
  const a = Number(f.slice(0, 4));
  const m = Number(f.slice(5, 7));
  const d = Number(f.slice(8, 10));
  if (d > DIAS_MES[m - 1] || (m === 2 && d === 29 && !bisiesto(a))) return 'Esa fecha no existe.';
  if (f > hoy) return 'La fecha del informe no puede ser futura.';
  return null;
}

// ══════════════════════════════════════════════════════════════════════════════
// Equipo, título y estado del PDF
// ══════════════════════════════════════════════════════════════════════════════

/** La identidad del equipo, como la escribe «Nuevo informe» (selector.js) y la exige `ibrEquipoRef`. */
export function equipoRefDe(equipo) {
  const e = equipo && typeof equipo === 'object' ? equipo : {};
  const { equipo_ref, errores } = normalizarEquipoRef({
    transformador_id: String(e.transformador_id || '').trim(),
    matricula: String(e.matricula || '').trim(),
    subestacion: String(e.subestacion || '').trim(),
    serie: String(e.serie || '').trim()
  });
  if (!equipo_ref.matricula) throw new ErrorIBR('validacion', 'El transformador no tiene matrícula.');
  if (errores.length) throw new ErrorIBR('validacion', errores.join(' '));
  return equipo_ref;
}

/** El título del archivo sigue la regla de la actividad del informe (una línea, 3 a 200). */
export const errorTitulo = (t) => errorActividad(t);
export const normalizarTitulo = (t) => normalizarActividad(t);

/** Cómo se pinta un PDF generado según su informe (R1-3): { clave, texto, clase }. */
export function estadoPdf(meta, informe) {
  const m = meta || {};
  const n = entero(m.version);
  if (m.estado === 'retirado') return { clave: 'retirado', texto: 'PDF retirado', clase: 'chip--danger' };
  if (!informe) return { clave: 'sin_confirmar', texto: 'No se pudo confirmar el estado del informe', clase: 'chip--warn' };
  const vi = entero(informe.version);
  if (informe.estado === 'anulado') return { clave: 'anulado', texto: 'Informe anulado', clase: 'chip--danger' };
  if (n < vi) return { clave: 'anterior', texto: 'Versión anterior: el informe ya va en la versión ' + vi, clase: 'chip--warn' };
  if (informe.estado === 'borrador' && n === vi) {
    return { clave: 'correccion', texto: 'Última versión emitida; el informe está en corrección', clase: 'chip--warn' };
  }
  return { clave: 'vigente', texto: 'PDF de SGM · versión ' + n, clase: 'chip--success' };
}

// ══════════════════════════════════════════════════════════════════════════════
// La meta: la regla de firestore.rules (ibgMeta, ibgSubido, ibgFormaGenerado) escrita en JS
// ══════════════════════════════════════════════════════════════════════════════

const CLAVES_DATOS = CLAVES_META.filter((k) => k !== 'subidoPor' && k !== 'en');
const CLAVES_EQUIPO = ['transformador_id', 'matricula', 'subestacion', 'serie'];

function errorEquipoRef(e) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return 'Falta la identidad del equipo.';
  const k = Object.keys(e);
  if (!k.every((x) => CLAVES_EQUIPO.includes(x)) || !k.includes('transformador_id') || !k.includes('matricula')) {
    return 'La identidad del equipo no tiene la forma esperada.';
  }
  if (typeof e.matricula !== 'string' || e.matricula.length < 1 || e.matricula.length > 40) return 'La matrícula del equipo falta o es demasiado larga.';
  if (typeof e.transformador_id !== 'string' || e.transformador_id.length > 128) return 'El identificador del transformador es demasiado largo.';
  if (propio(e, 'subestacion') && (typeof e.subestacion !== 'string' || e.subestacion.length > TOPES_GUARDADOS.subestacion)) {
    return 'El nombre de la subestación del equipo es demasiado largo (máximo ' + TOPES_GUARDADOS.subestacion + ' caracteres).';
  }
  if (propio(e, 'serie') && (typeof e.serie !== 'string' || e.serie.length > TOPES_GUARDADOS.serie)) {
    return 'La serie del equipo es demasiado larga (máximo ' + TOPES_GUARDADOS.serie + ' caracteres).';
  }
  return null;
}

/**
 * Errores de la meta (vacío = la regla la aceptaría, salvo lo que depende de otros documentos: quién emitió,
 * el informe y la versión). `datos` = las 18 claves del plan (sin subidoPor ni en).
 */
export function validarMeta(datos, { gid, almacen = 'storage', hoy } = {}) {
  const d = datos && typeof datos === 'object' ? datos : {};
  const e = [];
  const claves = Object.keys(d);
  if (claves.length !== CLAVES_DATOS.length || !CLAVES_DATOS.every((k) => claves.includes(k))) e.push('La meta no tiene las claves esperadas.');
  if (d.esquema !== ESQUEMA_GUARDADO) e.push('Esquema de la meta desconocido.');
  if (!ORIGENES.includes(d.origen)) e.push('Origen del archivo desconocido.');
  if (!propio(TIPOS, d.tipo)) e.push('Solo se guardan PDF o Word (.docx o .doc).');
  if (typeof d.nombre !== 'string' || d.nombre.length < 1 || d.nombre.length > TOPES_GUARDADOS.nombre) e.push('El nombre del archivo debe tener de 1 a 180 caracteres.');
  else if (RE_NOMBRE_PROHIBIDO.test(d.nombre)) e.push('El nombre del archivo tiene caracteres invisibles o de control.');
  e.push(...validarTamano(d.tamano));
  if (!esHuella(d.huella)) e.push('Falta la huella del archivo.');
  if (d.almacen !== almacen) e.push('Almacén del archivo inválido.');
  if (!esRutaGuardado(d.ruta, gid)) e.push('La ruta del archivo no corresponde a su identificador.');
  const eq = errorEquipoRef(d.equipo_ref);
  if (eq) e.push(eq);
  const et = errorActividad(d.titulo);
  if (et) e.push(et.replace('La actividad', 'El título').replace('la actividad', 'el título'));
  else if (d.titulo !== normalizarActividad(d.titulo)) e.push('El título tiene espacios sobrantes o marcas invisibles.');
  const ef = errorFecha(d.fecha, { hoy: hoy || hoyColombia() });
  if (ef) e.push(ef);
  if (typeof d.nota !== 'string' || d.nota.length > TOPES_GUARDADOS.nota) e.push('La nota admite máximo 500 caracteres.');
  if (d.estado !== 'vigente') e.push('Un archivo nuevo entra vigente.');
  if (d.retiro !== null) e.push('Un archivo nuevo no trae retiro.');
  if (d.origen === 'subido') {
    if (typeof gid !== 'string' || !RE_GID_SUBIDO.test(gid)) e.push('Identificador de archivo subido inválido.');
    if (d.informeId !== '' || d.version !== 0 || d.reemplazo !== 0 || d.huellaVersion !== '') e.push('Un archivo subido no va atado a un informe de SGM.');
  } else if (d.origen === 'generado') {
    if (d.tipo !== 'pdf') e.push('El archivo que arma SGM es un PDF.');
    if (!esIdInforme(d.informeId)) e.push('Identificador de informe inválido.');
    if (!esEnteroEntre(d.version, 1, TOPES_GUARDADOS.versionMax)) e.push('Número de versión inválido.');
    if (!esEnteroEntre(d.reemplazo, 0, TOPES_GUARDADOS.reemplazos)) e.push('Número de reemplazo inválido.');
    let esperado = null;
    try { esperado = idGenerado(d.informeId, d.version, d.reemplazo); } catch (_) { /* ya se dijo arriba */ }
    if (gid !== esperado) e.push('El identificador no corresponde al informe, la versión y el reemplazo.');
    if (!esHuella(d.huellaVersion)) e.push('Falta la huella de la versión.');
  }
  return e;
}

/** Los datos en el orden de CLAVES_META (sin subidoPor ni en: los pone el repositorio). */
function enOrden(x) {
  const out = {};
  for (const k of CLAVES_DATOS) out[k] = x[k];
  return out;
}

/** Plan de un informe hecho por fuera: { gid, aid, ruta, datos }. Lanza ErrorIBR('validacion'). */
export function planSubido({ gid, aid, equipo, tipo, nombre, tamano, huella, titulo, fecha, nota = '', almacen = 'storage', hoy } = {}) {
  const ruta = rutaGuardado(gid, aid);
  const datos = enOrden({
    esquema: ESQUEMA_GUARDADO, origen: 'subido', tipo, nombre: nombreLimpio(nombre, tipo), tamano, huella, almacen, ruta,
    equipo_ref: equipoRefDe(equipo), titulo: normalizarActividad(titulo), fecha, nota: str(nota).trim(),
    informeId: '', version: 0, reemplazo: 0, huellaVersion: '', estado: 'vigente', retiro: null
  });
  const errores = validarMeta(datos, { gid, almacen, hoy });
  if (errores.length) throw new ErrorIBR('validacion', errores.join(' '));
  return { gid, aid, ruta, datos };
}

/**
 * Plan del PDF de una versión EMITIDA: { gid, aid, ruta, datos }. Quién puede guardarlo (A15) lo deciden la regla
 * y el repositorio. Título y equipo van TAL CUAL los tiene el informe: la regla los compara por igualdad.
 */
export function planGenerado({ informe, versionDoc, aid, huella, tamano, reemplazo = 0, almacen = 'storage', hoy } = {}) {
  const inf = informe || {};
  const v = versionDoc || {};
  if (inf.estado === 'anulado') throw new ErrorIBR('estado', 'El informe está anulado: su PDF no se guarda.');
  const n = v.version;
  const gid = idGenerado(inf.id, n, reemplazo);
  const ruta = rutaGuardado(gid, aid);
  const er = inf.equipo_ref && typeof inf.equipo_ref === 'object' ? { ...inf.equipo_ref } : inf.equipo_ref;
  const datos = enOrden({
    esquema: ESQUEMA_GUARDADO, origen: 'generado', tipo: 'pdf',
    nombre: nombreLimpio(nombreGenerado(er && er.matricula, n), 'pdf'), tamano, huella, almacen, ruta,
    equipo_ref: er, titulo: inf.actividad, fecha: fechaColombia(v.en) || hoy || hoyColombia(), nota: '',
    informeId: inf.id, version: n, reemplazo, huellaVersion: v.huella, estado: 'vigente', retiro: null
  });
  const errores = validarMeta(datos, { gid, almacen, hoy });
  if (errores.length) throw new ErrorIBR('validacion', errores.join(' '));
  return { gid, aid, ruta, datos };
}

/** Retirar (solo un admin, con motivo): { motivo }. */
export function planRetiro(meta, motivo) {
  if (!meta || meta.estado !== 'vigente') throw new ErrorIBR('estado', 'Ese archivo ya estaba retirado.');
  const m = str(motivo).trim();
  if (m.length < TOPES_GUARDADOS.motivoMin || m.length > TOPES_GUARDADOS.motivoMax) {
    throw new ErrorIBR('validacion', `Escriba el motivo del retiro (${TOPES_GUARDADOS.motivoMin} a ${TOPES_GUARDADOS.motivoMax} caracteres).`);
  }
  return { motivo: m };
}

/** Documento de Firestore (o del modo local) → Guardado. */
export function documentoAGuardado(id, d) {
  const x = d || {};
  const r = x.retiro && typeof x.retiro === 'object' ? x.retiro : null;
  return {
    id: str(id),
    esquema: str(x.esquema),
    origen: str(x.origen),
    tipo: str(x.tipo),
    nombre: str(x.nombre),
    tamano: entero(x.tamano),
    huella: str(x.huella),
    almacen: str(x.almacen),
    ruta: str(x.ruta),
    equipo_ref: normalizarEquipoRef(x.equipo_ref).equipo_ref,
    titulo: str(x.titulo),
    fecha: str(x.fecha),
    nota: str(x.nota),
    informeId: str(x.informeId),
    version: entero(x.version),
    reemplazo: entero(x.reemplazo),
    huellaVersion: str(x.huellaVersion),
    estado: x.estado === 'retirado' ? 'retirado' : 'vigente',
    retiro: r ? { motivo: str(r.motivo), por: autorDe(r.por), en: aIso(r.en) } : null,
    subidoPor: autorDe(x.subidoPor),
    en: aIso(x.en)
  };
}

/** Más reciente primero (por `en`), luego por id. */
export function ordenarGuardados(lista) {
  return [...(Array.isArray(lista) ? lista : [])].sort((a, b) => String(b.en || '').localeCompare(String(a.en || ''))
    || String(a.id || '').localeCompare(String(b.id || '')));
}

// ══════════════════════════════════════════════════════════════════════════════
// «Todos los informes»: informes de SGM + archivos subidos + PDF generados
// ══════════════════════════════════════════════════════════════════════════════

const porVersionDesc = (a, b) => (entero(b.version) - entero(a.version)) || (entero(b.reemplazo) - entero(a.reemplazo));

/**
 * Clave de orden «Fecha» de un archivo: la fecha DEL INFORME, que es la que se ve en la columna (DAT-1). Como ISO
 * (mediodía de Colombia) para compararla con la `actualizadoEn` de los informes; sin fecha legible, cuándo se subió.
 */
function fechaOrdenArchivo(g) {
  const f = str(g.fecha);
  if (RE_FECHA.test(f)) {
    const t = Date.parse(f + 'T12:00:00-05:00');
    if (Number.isFinite(t)) return new Date(t).toISOString();
  }
  return str(g.en);
}

/** Una fila por informe y por subido; cada generado se cuelga de su informe (o va suelto si su informe no llegó). */
export function filasTodos(informes, guardados) {
  const infs = (Array.isArray(informes) ? informes : []).filter((x) => x && x.id);
  const gs = (Array.isArray(guardados) ? guardados : []).filter(Boolean);
  const porId = new Map(infs.map((x) => [x.id, x]));
  const generados = new Map();
  for (const g of gs) {
    if (g.origen !== 'generado' || !porId.has(g.informeId)) continue;
    if (!generados.has(g.informeId)) generados.set(g.informeId, []);
    generados.get(g.informeId).push(g);
  }
  const filas = [];
  for (const inf of infs) {
    const er = inf.equipo_ref || {};
    const propios = (generados.get(inf.id) || []).slice().sort(porVersionDesc);
    const pdf = propios.find((g) => g.estado === 'vigente' && entero(g.version) === entero(inf.version) && entero(inf.version) > 0) || null;
    const quien = (inf.actualizadoPor && inf.actualizadoPor.nombre) || (inf.creadoPor && inf.creadoPor.nombre) || '';
    filas.push({
      clave: 'i:' + inf.id, clase: 'informe', informeId: inf.id, gid: '',
      matricula: str(er.matricula), subestacion: str(er.subestacion), serie: str(er.serie),
      titulo: str(inf.actividad), estado: str(inf.estado) || 'borrador', version: entero(inf.version),
      fecha: str(inf.actualizadoEn || inf.creadoEn), fechaInforme: '',
      tipo: '', tamano: 0, nombre: '', quien,
      pdf, pdfs: propios.map((g) => ({ ...g, estadoPdf: estadoPdf(g, inf) })), meta: null, nota: '',
      estadoPdf: pdf ? estadoPdf(pdf, inf) : null,
      buscar: plano([er.matricula, er.subestacion, er.serie, inf.actividad, quien].join(' '))
    });
  }
  for (const g of gs) {
    if (g.origen === 'generado' && porId.has(g.informeId)) continue;
    if (g.origen !== 'subido' && g.origen !== 'generado') continue;
    const er = g.equipo_ref || {};
    const nombre = nombreLimpio(g.nombre, g.tipo);
    const quien = (g.subidoPor && g.subidoPor.nombre) || '';
    filas.push({
      clave: 'g:' + g.id, clase: g.origen, informeId: str(g.informeId), gid: g.id,
      matricula: str(er.matricula), subestacion: str(er.subestacion), serie: str(er.serie),
      titulo: str(g.titulo), estado: g.estado === 'retirado' ? 'retirado' : 'vigente', version: entero(g.version),
      fecha: fechaOrdenArchivo(g), fechaInforme: str(g.fecha),
      tipo: str(g.tipo), tamano: entero(g.tamano), nombre, quien,
      pdf: null, pdfs: [], meta: g, nota: str(g.nota),
      estadoPdf: g.origen === 'generado' ? estadoPdf(g, null) : null,
      // La nota la escribe quien sube y la ve todo el equipo (SEG-3): se pinta y se busca.
      buscar: plano([er.matricula, er.subestacion, er.serie, g.titulo, nombre, quien, g.nota].join(' '))
    });
  }
  return filas;
}

/**
 * «Todos» al volver de un informe (SEG-2): en vez de releer las dos primeras páginas (hasta 50 informes COMPLETOS y
 * 200 metas) y perder lo traído con «Cargar más», se cambia SOLO ese informe y sus PDF generados.
 * `informe` null = ya no existe (sale de la lista); uno que no estaba (recién creado) entra. `pdfs` = lo que devuelve
 * `listarDeInforme(informeId)`. Puro: devuelve listas nuevas { informes, guardados }.
 */
export function cambiarInformeEnTodos({ informes, guardados } = {}, informeId, informe, pdfs) {
  const infs = (Array.isArray(informes) ? informes : []).filter(Boolean);
  const nuevo = informe && informe.id === informeId ? informe : null;
  const estaba = infs.some((x) => x.id === informeId);
  const listaInf = estaba
    ? infs.flatMap((x) => (x.id !== informeId ? [x] : (nuevo ? [nuevo] : [])))
    : (nuevo ? [nuevo, ...infs] : infs);
  const propios = (Array.isArray(pdfs) ? pdfs : []).filter((g) => g && g.informeId === informeId);
  const ids = new Set(propios.map((g) => g.id));
  const otros = (Array.isArray(guardados) ? guardados : [])
    .filter((g) => g && !ids.has(g.id) && !(g.origen === 'generado' && g.informeId === informeId));
  return { informes: listaInf, guardados: [...otros, ...propios] };
}

const esRetirada = (f) => f.clase !== 'informe' && f.estado === 'retirado';

/** Filtra la tabla. `estado` (borrador, correccion, emitido, anulado) deja solo informes. */
export function filtrarTodos(filas, { texto = '', origen = 'todos', estado = '', mostrarRetirados = false } = {}) {
  const palabras = plano(texto).split(' ').filter(Boolean);
  return (Array.isArray(filas) ? filas : []).filter((f) => {
    if (!f) return false;
    if (origen === 'sgm' && f.clase === 'subido') return false;
    if (origen === 'subidos' && f.clase !== 'subido') return false;
    if (!mostrarRetirados && esRetirada(f)) return false;
    if (estado) {
      if (f.clase !== 'informe') return false;
      if (estado === 'borrador' && !(f.estado === 'borrador' && f.version === 0)) return false;
      if (estado === 'correccion' && !(f.estado === 'borrador' && f.version > 0)) return false;
      if ((estado === 'emitido' || estado === 'anulado') && f.estado !== estado) return false;
      if (!['borrador', 'correccion', 'emitido', 'anulado'].includes(estado)) return false;
    }
    for (const p of palabras) if (!String(f.buscar || '').includes(p)) return false;
    return true;
  });
}

/** Cómo se dice el origen y el estado de una fila (con la clase del chip). */
export function etiquetaFila(fila) {
  const f = fila || {};
  if (f.clase === 'informe') {
    const clase = f.estado === 'emitido' ? 'chip--success' : f.estado === 'anulado' ? 'chip--danger' : 'chip--warn';
    return { origen: 'Armado en SGM', estado: etiquetaEstado(f.estado, f.version), clase };
  }
  if (f.clase === 'generado') {
    const e = f.estadoPdf || estadoPdf(f.meta, null);
    return { origen: 'PDF de SGM', estado: e.texto, clase: e.clase };
  }
  return f.estado === 'retirado'
    ? { origen: 'Subido', estado: 'Retirado', clase: 'chip--danger' }
    : { origen: 'Subido', estado: 'Vigente', clase: 'chip--success' };
}

function valorOrden(f, clave) {
  switch (clave) {
    case 'equipo': return f.matricula || null;
    case 'titulo': return f.titulo || null;
    case 'estado': return etiquetaFila(f).estado || null;
    case 'origen': return etiquetaFila(f).origen || null;
    default: return f.fecha || null;
  }
}

/** Ordena sin mutar; los vacíos van al final en cualquier sentido; desempate por la clave de la fila. */
export function ordenarTodos(filas, { clave = 'fecha', asc = false } = {}) {
  const k = CLAVES_ORDEN_TODOS.includes(clave) ? clave : 'fecha';
  const sentido = asc ? 1 : -1;
  return (Array.isArray(filas) ? filas.slice() : []).sort((a, b) => {
    const x = valorOrden(a, k);
    const y = valorOrden(b, k);
    if (x == null && y != null) return 1;
    if (y == null && x != null) return -1;
    if (x != null && y != null) {
      const r = String(x).localeCompare(String(y), 'es', { sensitivity: 'base', numeric: true });
      if (r !== 0) return r * sentido;
    }
    return String(a.clave).localeCompare(String(b.clave));
  });
}

/** Cuántos hay de cada cosa en las filas: { informes, subidos, generados, retirados }. */
export function resumenTodos(filas) {
  const r = { informes: 0, subidos: 0, generados: 0, retirados: 0 };
  for (const f of (Array.isArray(filas) ? filas : [])) {
    if (!f) continue;
    if (f.clase === 'informe') {
      r.informes += 1;
      for (const p of (f.pdfs || [])) { r.generados += 1; if (p.estado === 'retirado') r.retirados += 1; }
    } else {
      if (f.clase === 'subido') r.subidos += 1; else r.generados += 1;
      if (f.estado === 'retirado') r.retirados += 1;
    }
  }
  return r;
}

/** '12 B', '850 KB', '2,3 MB'. */
export function tamanoLegible(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v < 0) return '';
  if (v < 1024) return Math.round(v) + ' B';
  if (v < 1048576) return Math.round(v / 1024) + ' KB';
  return mb(v) + ' MB';
}
