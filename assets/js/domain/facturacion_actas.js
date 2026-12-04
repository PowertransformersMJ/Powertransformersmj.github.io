// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — FACTURACIÓN · actas registradas de la UT CIDET-CDM: lectura de los archivos (99 §244)
// ──────────────────────────────────────────────────────────────────────────────
// Pedido del Ingeniero (99 §244): «¿dónde puedo apreciar las actas que se generaron …? ¿y cuáles son los equipos que
// hacen falta por facturar?» → «Sí, agrégalo». SGM no guardaba las actas: aquí se LEEN las que arma el generador de
// Aceite (UT CIDET-CDM, contrato 4125000086) para registrarlas en Firestore (facturacion_actas, solo administradores con
// perfil; bloque «Facturación · Actas» de firestore.rules).
//   · Entrada: el .zip que descarga el generador (pares .docx + .xlsx) o los pares sueltos. El .zip y el .xlsx se leen
//     con un lector propio de ZIP (sin librerías de terceros: el .xlsx lo elige el administrador, pero igual se lee sin
//     ejecutar nada); lo comprimido se descomprime con la función `inflar` que da quien llama (en el navegador, el
//     DecompressionStream del propio navegador: `inflarConFlujos`; en Node, zlib). Cada entrada se comprueba con su CRC.
//   · Del .xlsx se lee la hoja «Resumen Acta» que arma generateXLSX del generador: filas clave/valor (Zona,
//     Departamento, Fecha del acta, Fecha del servicio «dd/mm/aaaa - dd/mm/aaaa», Periodo, Tipo de acta, Contrato…),
//     luego la cabecera ItemID | Descripción | Unidad | Cantidad | Precio Unitario | Subtotal | OT | Matrícula y una fila
//     por equipo × ítem, hasta la fila TOTAL. El subtotal y el TOTAL son FÓRMULAS sin valor guardado: el total se
//     RECALCULA con la regla del acta (Math.round(precio × cantidad) por ítem, como calcularTotalActa del generador).
//     NO se guardan ni la descripción de los ítems, ni el pedido, ni el NIT, ni el alcance: no hacen falta.
//   · El departamento del acta es el del NOMBRE del archivo («ACTA DE CONCILIACIÓN <DEPTO> CIDET <MES> <AÑO>» o «ACTA DE
//     CONCILIACIÓN CDM <DEPTO> <MES> <AÑO>», con un sufijo opcional como «COMPLEMENTO»), contrastado con la fila
//     Departamento: si no coinciden, aviso.
//   · El Word y el Excel de un acta se emparejan por su nombre base. Los dos se guardan tal cual (bytes en partes de
//     ≤ 900 KB, en Firestore: Storage no entrega descargas al navegador en producción, 99 §100 / L-29) con su huella
//     SHA-256, que se vuelve a comprobar al abrirlos.
// Puro: sin DOM ni Firebase (se prueba en Node con datos INVENTADOS). Archivo NUEVO (G-006 / L-102). En el repo PÚBLICO
// no se escribe ningún dato real: departamentos, matrículas, OT, valores y fechas salen de los archivos.
// ══════════════════════════════════════════════════════════════════════════════

/** Colección de Firestore y su subcolección de partes (firestore.rules, bloque «Facturación · Actas»). */
export const COL_ACTAS = 'facturacion_actas';
export const SUB_PARTES_ACTA = 'partes';
/** El único generador cuyas actas se registran aquí, y su contrato. */
export const GENERADOR_ACTAS = 'aceite-cidet-cdm';
export const CONTRATO_ACTAS = '4125000086';
/** La hoja que arma generateXLSX del generador de Aceite. */
export const HOJA_ACTA = 'Resumen Acta';
/** Versión de la FORMA del documento del acta (la regla acepta solo esta al crear). */
export const VERSION_ACTA = 1;

/** Los ítems de cada tipo de acta (TIPOS_ACTA del generador de Aceite). */
export const ITEMS_POR_TIPO = Object.freeze({
  CIDET: Object.freeze([1, 2, 3, 4, 5, 6, 7, 8, 12]),
  CDM: Object.freeze([9, 10, 11, 13, 14])
});
export const TIPOS = Object.freeze(['CIDET', 'CDM']);
export const ETIQUETA_TIPO = Object.freeze({ CIDET: 'CIDET · análisis de aceite', CDM: 'CDM · toma de muestras' });

/** Estados de un acta registrada (la regla usa esta MISMA lista: prueba de amarre en tests/facturacion_actas.test.js). */
export const ESTADOS_ACTA = Object.freeze(['preparada', 'enviada', 'aprobada', 'anulada']);
/** Con qué estado se puede registrar (anularla es un cambio posterior). */
export const ESTADOS_AL_REGISTRAR = Object.freeze(['preparada', 'enviada', 'aprobada']);
export const ETIQUETA_ESTADO = Object.freeze({ preparada: 'Preparada', enviada: 'Enviada', aprobada: 'Aprobada', anulada: 'Anulada' });

/** Topes (los mismos de la regla donde aplican). */
export const TOPES_ACTA = Object.freeze({
  equipos: 150,               // equipos por acta
  items: 20,                  // ítems por equipo
  texto: 200,                 // textos del acta (nombre, departamento, zona, matrícula)
  ot: 40,                     // la OT de un equipo, como texto
  parte: 900 * 1024,          // bytes por parte en Firestore (un documento admite 1 MiB)
  partesPorArchivo: 4,        // ⇒ cada archivo ≤ 3,5 MB (el Word más grande medido ronda 0,8 MB)
  zipBytes: 64 * 1024 * 1024, // el .zip elegido
  xmlBytes: 16 * 1024 * 1024, // cada pieza XML del Excel, ya descomprimida
  entradasZip: 400,           // entradas de un .zip
  actasPorCarga: 40,          // actas en una misma carga
  listado: 200                // actas por consulta (la regla: limit ≤ 200)
});
export const MIME_ACTA = Object.freeze({
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
});

export class ErrorActa extends Error {
  constructor(mensaje) { super(mensaje); this.name = 'ErrorActa'; }
}

// ── Textos y fechas ─────────────────────────────────────────────────────────────────────────────────────────────
const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
const texto = (v) => (v == null ? '' : String(v));
/** Sin tildes, en mayúsculas y con espacios simples. */
export const normalizar = (v) => texto(v).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
/** Solo letras y cifras, sin tildes y en mayúsculas (para comparar matrículas y códigos escritos de muchas formas). */
export const codigo = (v) => normalizar(v).replace(/[^A-Z0-9]/g, '');
/** Clave de una etiqueta de la hoja: sin tildes, en minúsculas, solo letras, cifras y espacios simples. */
const etiqueta = (v) => normalizar(v).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const recortar = (v, n = TOPES_ACTA.texto) => { const s = texto(v).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n) : s; };

const RE_ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
export const esIso = (v) => typeof v === 'string' && RE_ISO.test(v) && isoDe(+v.slice(0, 4), +v.slice(5, 7), +v.slice(8, 10)) === v;
export const esPeriodo = (v) => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
/** Año, mes y día → 'aaaa-mm-dd'; '' si no es una fecha real. */
function isoDe(a, m, d) {
  if (!(a >= 1900 && a <= 2999) || !(m >= 1 && m <= 12) || !(d >= 1)) return '';
  const dias = [31, (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
  if (d > dias) return '';
  return a + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
}
const RE_DMA = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
/** «dd/mm/aaaa» (o el número de serie de fecha de Excel, si alguien guardó el archivo en Excel) → 'aaaa-mm-dd', o ''. */
export function fechaDeCelda(v) {
  if (typeof v === 'number' && Number.isFinite(v) && v > 1 && v < 3e6) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
    return isoDe(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  const m = RE_DMA.exec(texto(v).trim());
  return m ? isoDe(+m[3], +m[2], +m[1]) : '';
}
/** «dd/mm/aaaa - dd/mm/aaaa» → {desde, hasta} en 'aaaa-mm-dd', o null. */
export function servicioDeCelda(v) {
  const m = /^(\d{1,2}\/\d{1,2}\/\d{4})\s*[-–—]\s*(\d{1,2}\/\d{1,2}\/\d{4})$/.exec(texto(v).trim());
  if (!m) return null;
  const desde = fechaDeCelda(m[1]); const hasta = fechaDeCelda(m[2]);
  return desde && hasta ? { desde, hasta } : null;
}
/** 'aaaa-mm-dd' → 'dd/mm/aaaa' (para mostrar); '—' si no hay. */
export const fechaDMA = (iso) => (esIso(iso) ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '—');
/** 'aaaa-mm' → «<mes> de <año>» (para mostrar). */
export function textoPeriodo(p) {
  if (!esPeriodo(p)) return 'sin periodo';
  return MESES[+p.slice(5, 7) - 1].toLowerCase() + ' de ' + p.slice(0, 4);
}
/** Pesos colombianos sin decimales y con punto de miles: «$ 1.234». */
export function formatoCOP(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
  const r = Math.round(n);
  const s = String(Math.abs(r)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (r < 0 ? '−$ ' : '$ ') + s;
}

// ── Nombre del archivo ─────────────────────────────────────────────────────────────────────────────────────────
const RE_NOMBRE = new RegExp('^ACTA DE CONCILIACION (?:CDM (.+?)|(.+?) CIDET) (' + MESES.join('|') + ') ((?:19|20)\\d{2})(?: (.*))?$');
/** El nombre sin la extensión ni la carpeta, en NFC (macOS entrega a veces los nombres descompuestos). */
export function nombreBase(nombre) {
  const n = texto(nombre).normalize('NFC').split(/[\\/]/).pop().trim();
  return n.replace(/\.(docx|xlsx|zip)$/i, '').trim();
}
/** La extensión que importa aquí: 'docx' | 'xlsx' | 'zip' | ''. */
export function extension(nombre) {
  const m = /\.(docx|xlsx|zip)$/i.exec(texto(nombre).trim());
  return m ? m[1].toLowerCase() : '';
}
/**
 * Lo que dice el nombre de un acta del generador: {tipo, departamento, mes (1-12), anio, periodo, sufijo}, o null si no
 * tiene esa forma (nombreActa del generador, con un sufijo opcional como «COMPLEMENTO»).
 */
export function leerNombreActa(nombre) {
  const m = RE_NOMBRE.exec(normalizar(nombreBase(nombre)));
  if (!m) return null;
  const mes = MESES.indexOf(m[3]) + 1;
  return {
    tipo: m[1] != null ? 'CDM' : 'CIDET',
    departamento: (m[1] != null ? m[1] : m[2]).trim(),
    mes,
    anio: +m[4],
    periodo: m[4] + '-' + String(mes).padStart(2, '0'),
    sufijo: (m[5] || '').trim()
  };
}

// ── ZIP (lector propio, sin librerías) ─────────────────────────────────────────────────────────────────────────
/** ¿Empieza con la firma de un ZIP («PK\x03\x04»)? (.docx, .xlsx y .zip lo son). */
export const esZip = (b) => !!b && b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;

let TABLA_CRC = null;
/** CRC-32 (el de ZIP). */
export function crc32(bytes) {
  if (!TABLA_CRC) {
    TABLA_CRC = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; TABLA_CRC[n] = c >>> 0; }
  }
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = TABLA_CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function nombreDeEntrada(b, utf8) {
  if (utf8) return new TextDecoder('utf-8').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (_) { return Array.from(b, (x) => String.fromCharCode(x)).join(''); }
}

/**
 * Las entradas de un ZIP: [{nombre, metodo, crc, tamano, comprimido, datos}] (datos: los bytes tal como están en el
 * archivo, sin descomprimir). Lanza ErrorActa si el archivo no es un ZIP legible, si está cifrado o es ZIP64.
 */
export function entradasZip(bytes, { max = TOPES_ACTA.entradasZip } = {}) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 22) throw new ErrorActa('El archivo no es un .zip válido (está vacío o cortado).');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let fin = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { fin = i; break; }
  }
  if (fin < 0) throw new ErrorActa('El archivo no es un .zip válido (no se encontró su índice): puede estar cortado.');
  const n = dv.getUint16(fin + 10, true);
  const tamIndice = dv.getUint32(fin + 12, true);
  const iniIndice = dv.getUint32(fin + 16, true);
  if (n === 0xffff || iniIndice === 0xffffffff) throw new ErrorActa('El .zip es de un formato extendido (ZIP64) que esta página no lee.');
  if (n > max) throw new ErrorActa('El .zip trae demasiados archivos (' + n + ').');
  if (iniIndice + tamIndice > fin) throw new ErrorActa('El .zip está dañado (su índice no cuadra).');
  const out = [];
  let p = iniIndice;
  for (let k = 0; k < n; k++) {
    if (p + 46 > fin || dv.getUint32(p, true) !== 0x02014b50) throw new ErrorActa('El .zip está dañado (una entrada de su índice no se lee).');
    const flags = dv.getUint16(p + 8, true);
    const metodo = dv.getUint16(p + 10, true);
    const crc = dv.getUint32(p + 16, true);
    const comprimido = dv.getUint32(p + 20, true);
    const tamano = dv.getUint32(p + 24, true);
    const ln = dv.getUint16(p + 28, true); const le = dv.getUint16(p + 30, true); const lc = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const nombre = nombreDeEntrada(bytes.subarray(p + 46, p + 46 + ln), (flags & 0x800) !== 0).normalize('NFC');
    if (flags & 1) throw new ErrorActa('El .zip está protegido con clave: descárguelo otra vez del generador.');
    if (local + 30 > bytes.length || dv.getUint32(local, true) !== 0x04034b50) throw new ErrorActa('El .zip está dañado (no se encuentra «' + nombre + '»).');
    const ini = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    if (ini + comprimido > bytes.length) throw new ErrorActa('El .zip está cortado («' + nombre + '» no está completo).');
    out.push({ nombre, metodo, crc, tamano, comprimido, datos: bytes.subarray(ini, ini + comprimido) });
    p += 46 + ln + le + lc;
  }
  return out;
}

/**
 * Los bytes de una entrada, descomprimidos y comprobados (tamaño y CRC).
 * @param {object} e  de entradasZip
 * @param {{inflar?: (datos: Uint8Array) => Promise<Uint8Array>|Uint8Array, max?: number}} [op]
 */
export async function bytesDeEntrada(e, { inflar, max = TOPES_ACTA.zipBytes } = {}) {
  if (e.tamano > max) throw new ErrorActa('«' + e.nombre + '» es demasiado grande.');
  let datos;
  if (e.metodo === 0) datos = e.datos;
  else if (e.metodo === 8) {
    if (typeof inflar !== 'function') throw new ErrorActa('No se puede descomprimir «' + e.nombre + '» en este navegador.');
    datos = await inflar(e.datos);
    if (!(datos instanceof Uint8Array)) datos = new Uint8Array(datos);
  } else throw new ErrorActa('«' + e.nombre + '» usa una compresión que esta página no lee.');
  if (datos.length !== e.tamano || crc32(datos) !== e.crc) throw new ErrorActa('«' + e.nombre + '» está dañado (no cuadra con su código de control).');
  return datos;
}

/** Descomprimir con el DecompressionStream del navegador (o de Node ≥ 20). */
export async function inflarConFlujos(datos) {
  if (typeof DecompressionStream !== 'function') throw new ErrorActa('Este navegador no puede abrir archivos comprimidos: actualícelo o use Chrome.');
  const flujo = new Blob([datos]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(flujo).arrayBuffer());
}

// ── XLSX (solo lo necesario: la hoja «Resumen Acta») ───────────────────────────────────────────────────────────
const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
/** Texto de un XML: entidades y los «_xHHHH_» con que Excel escribe caracteres de control. */
export function desescaparXml(s) {
  return texto(s)
    .replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|amp|lt|gt|quot|apos);/g, (_, e) => {
      if (e[0] !== '#') return ENTIDADES[e];
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/_x([0-9A-Fa-f]{4})_/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}
const atributos = (s) => { const o = {}; for (const m of texto(s).matchAll(/([\w:]+)\s*=\s*"([^"]*)"/g)) o[m[1]] = desescaparXml(m[2]); return o; };
/** Los textos <t> de un trozo de XML, unidos (sin las lecturas fonéticas <rPh>). */
const textosT = (s) => texto(s).replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').match(/<t\b[^>]*>[\s\S]*?<\/t>/g)?.map((t) => desescaparXml(t.replace(/^<t\b[^>]*>|<\/t>$/g, ''))).join('') || '';
/** «AB12» → {fila: 12, col: 27} (col desde 1). */
function posicion(ref) {
  const m = /^([A-Z]{1,3})(\d{1,7})$/.exec(texto(ref));
  if (!m) return null;
  let col = 0;
  for (const ch of m[1]) col = col * 26 + (ch.charCodeAt(0) - 64);
  return { fila: +m[2], col };
}

/**
 * Las celdas de una hoja: Map(fila → Map(col → valor)). Valor: texto, número, booleano o null (una fórmula sin valor
 * guardado, como el subtotal y el TOTAL del generador).
 */
export function celdasDeHoja(xml, compartidos = []) {
  const filas = new Map();
  let n = 0;
  for (const m of texto(xml).matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    if (++n > 2e5) throw new ErrorActa('La hoja del Excel es demasiado grande para un acta.');
    const a = atributos(m[1]);
    const pos = posicion(a.r);
    if (!pos) continue;
    const cuerpo = m[2] || '';
    const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(cuerpo);
    let valor = null;
    if (a.t === 's') valor = v ? texto(compartidos[+v[1]]) : null;
    else if (a.t === 'inlineStr') valor = textosT(cuerpo);
    else if (a.t === 'str' || a.t === 'e' || a.t === 'd') valor = v ? desescaparXml(v[1]) : (a.t === 'str' && !/<f\b/.test(cuerpo) ? '' : null);
    else if (a.t === 'b') valor = v ? v[1].trim() === '1' : null;
    else if (v && v[1].trim() !== '') { const x = Number(v[1]); valor = Number.isFinite(x) ? x : desescaparXml(v[1]); }
    let fila = filas.get(pos.fila);
    if (!fila) { fila = new Map(); filas.set(pos.fila, fila); }
    fila.set(pos.col, valor);
  }
  return filas;
}

/** Ruta dentro del ZIP de un destino de relación («worksheets/sheet1.xml» o «/xl/worksheets/sheet1.xml»). */
function rutaDestino(base, destino) {
  const d = texto(destino);
  const partes = (d.startsWith('/') ? d.slice(1) : base + d).split('/');
  const out = [];
  for (const p of partes) { if (p === '..') out.pop(); else if (p && p !== '.') out.push(p); }
  return out.join('/');
}

/**
 * La hoja `nombreHoja` de un .xlsx: {celdas, hojas} (hojas: los nombres de todas). Lanza ErrorActa si no es un .xlsx
 * legible o si no trae esa hoja.
 */
export async function leerHojaXlsx(bytes, { inflar, nombreHoja = HOJA_ACTA } = {}) {
  if (!esZip(bytes)) throw new ErrorActa('No es un archivo de Excel (.xlsx).');
  const entradas = entradasZip(bytes);
  const porNombre = new Map(entradas.map((e) => [e.nombre, e]));
  const xml = async (ruta) => {
    const e = porNombre.get(ruta);
    if (!e) return null;
    return new TextDecoder('utf-8').decode(await bytesDeEntrada(e, { inflar, max: TOPES_ACTA.xmlBytes }));
  };
  const libro = await xml('xl/workbook.xml');
  if (libro == null) throw new ErrorActa('No es un archivo de Excel (.xlsx): no trae su libro.');
  const hojas = [...libro.matchAll(/<sheet\b([^>]*?)\/?>/g)].map((m) => atributos(m[1]));
  const hoja = hojas.find((h) => h.name === nombreHoja);
  if (!hoja) {
    const e = new ErrorActa('El Excel no trae la hoja «' + nombreHoja + '» que arma el generador de Aceite.');
    e.sinHoja = true;
    throw e;
  }
  const rels = (await xml('xl/_rels/workbook.xml.rels')) || '';
  const rid = hoja['r:id'] || Object.entries(hoja).find(([k]) => /:id$/.test(k))?.[1];
  const rel = [...rels.matchAll(/<Relationship\b([^>]*?)\/?>/g)].map((m) => atributos(m[1])).find((r) => r.Id === rid);
  const ruta = rel ? rutaDestino('xl/', rel.Target) : 'xl/worksheets/sheet1.xml';
  const hojaXml = await xml(ruta);
  if (hojaXml == null) throw new ErrorActa('El Excel está incompleto: falta la hoja «' + nombreHoja + '».');
  const sst = await xml('xl/sharedStrings.xml');
  const compartidos = sst ? [...sst.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g)].map((m) => textosT(m[1] || '')) : [];
  return { celdas: celdasDeHoja(hojaXml, compartidos), hojas: hojas.map((h) => h.name) };
}

// ── El acta, desde la hoja ─────────────────────────────────────────────────────────────────────────────────────
const vacia = (v) => v == null || (typeof v === 'string' && v.trim() === '');
const textoCelda = (v) => (v == null ? '' : typeof v === 'number' ? (Number.isInteger(v) ? String(v) : String(v)) : texto(v).trim());

/**
 * Lo que trae la hoja «Resumen Acta»: {etiquetas, equipos, total, totalGuardado, avisos, errores}.
 *   · etiquetas: {clave → valor} de las filas clave/valor de arriba (clave sin tildes y en minúsculas).
 *   · equipos: [{matricula, ot, items:[{id, cantidad, precio}]}] en el orden del acta.
 *   · total: recalculado (Math.round(precio × cantidad) por ítem); totalGuardado: el de la celda TOTAL si Excel lo
 *     dejó escrito (el generador no lo deja), o null.
 */
export function leerHojaActa(celdas) {
  const avisos = []; const errores = [];
  const filas = [...celdas.keys()].sort((a, b) => a - b);
  const valor = (f, c) => { const x = celdas.get(f); return x ? x.get(c) : undefined; };
  const iCab = filas.find((f) => etiqueta(valor(f, 1)) === 'itemid');
  if (iCab == null) return { etiquetas: {}, equipos: [], total: 0, totalGuardado: null, avisos, errores: ['No se encontró la tabla de ítems (la fila «ItemID»).'] };
  const etiquetas = {};
  for (const f of filas) {
    if (f >= iCab) break;
    const k = etiqueta(valor(f, 1));
    if (k && !(k in etiquetas)) etiquetas[k] = valor(f, 2);
  }
  // Columnas por su encabezado (no por su letra).
  const cab = celdas.get(iCab);
  const col = {};
  for (const [c, v] of cab) {
    const k = etiqueta(v);
    if (k === 'itemid') col.id = c;
    else if (k.startsWith('cantidad')) col.cantidad = c;
    else if (k.startsWith('precio')) col.precio = c;
    else if (k.startsWith('subtotal')) col.subtotal = c;
    else if (k === 'ot') col.ot = c;
    else if (k.startsWith('matricula')) col.matricula = c;
  }
  const faltan = ['id', 'cantidad', 'precio', 'ot', 'matricula'].filter((k) => !col[k]);
  if (faltan.length) return { etiquetas, equipos: [], total: 0, totalGuardado: null, avisos, errores: ['La tabla de ítems no trae las columnas que arma el generador (ItemID, Cantidad, Precio Unitario, OT y Matrícula).'] };
  const equipos = [];
  const porMatricula = new Map();
  let total = 0; let totalGuardado = null; let hayTotal = false;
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
    const id = Number(fila.get(col.id)); const cantidad = Number(fila.get(col.cantidad)); const precio = Number(fila.get(col.precio));
    const matricula = recortar(textoCelda(fila.get(col.matricula)));
    const ot = recortar(textoCelda(fila.get(col.ot)), TOPES_ACTA.ot);
    if (!Number.isInteger(id) || id < 1 || id > 99 || !Number.isFinite(cantidad) || cantidad <= 0 || !Number.isFinite(precio) || precio < 0 || !matricula) {
      errores.push('La fila ' + f + ' de la tabla de ítems no se entiende (ítem, cantidad, precio o matrícula).');
      continue;
    }
    let eq = porMatricula.get(matricula);
    if (!eq) { eq = { matricula, ot, items: [] }; porMatricula.set(matricula, eq); equipos.push(eq); }
    else if (ot && eq.ot && ot !== eq.ot) avisos.push('El equipo ' + matricula + ' trae dos OT distintas en el acta (' + eq.ot + ' y ' + ot + '): se registra con la primera.');
    eq.items.push({ id, cantidad, precio });
    total += Math.round(precio * cantidad);
  }
  if (!hayTotal) avisos.push('La tabla de ítems no termina en la fila TOTAL del generador: se leyó hasta el final de la hoja.');
  if (!equipos.length && !errores.length) errores.push('El acta no trae ningún ítem.');
  return { etiquetas, equipos, total, totalGuardado, avisos, errores };
}

/** El valor de una etiqueta que empieza por `prefijo` (las de la hoja llevan a veces «(YYYY-MM)» o «(MVA)»). */
const deEtiqueta = (etq, prefijo) => { const k = Object.keys(etq).find((x) => x === prefijo || x.startsWith(prefijo + ' ')); return k ? etq[k] : undefined; };
/** «A / B» → ['A', 'B'] normalizados. */
const listaUnica = (v) => textoCelda(v).split('/').map(normalizar).filter(Boolean);

/**
 * Un acta leída de su .xlsx (y el nombre de su archivo): {datos, avisos, bloqueos}. `datos` (null si hay bloqueos de
 * lectura): {nombre, tipo, departamento, zona, periodo, servicioDesde, servicioHasta, fechaActa, equipos, total}.
 * Bloqueos (no se guarda): no es del generador de Aceite, otro contrato, sin fechas legibles, topes. Los textos de los
 * bloqueos no repiten «no se guarda»: la pantalla los pone tras «No se guarda: » (2.ª revisión de 99 §244).
 */
export async function leerActaXlsx({ nombre, bytes }, { inflar } = {}) {
  const avisos = []; const bloqueos = [];
  const nom = leerNombreActa(nombre);
  let hoja;
  try {
    hoja = await leerHojaXlsx(bytes, { inflar });
  } catch (e) {
    if (e instanceof ErrorActa) {
      bloqueos.push(e.sinHoja ? 'No es un acta del generador de Aceite (UT CIDET-CDM): ' + e.message.charAt(0).toLowerCase() + e.message.slice(1) : 'No se pudo leer el Excel: ' + e.message.charAt(0).toLowerCase() + e.message.slice(1));
      return { datos: null, avisos, bloqueos };
    }
    throw e;
  }
  const h = leerHojaActa(hoja.celdas);
  avisos.push(...h.avisos);
  if (h.errores.length) {
    bloqueos.push(...h.errores.map((x) => 'No es un acta del generador de Aceite que se pueda leer: ' + x.charAt(0).toLowerCase() + x.slice(1)));
    return { datos: null, avisos, bloqueos };
  }
  const etq = h.etiquetas;
  const contrato = textoCelda(deEtiqueta(etq, 'contrato'));
  if (!contrato) bloqueos.push('No es un acta del generador de Aceite: no trae la fila «Contrato».');
  else if (contrato.replace(/\D/g, '') !== CONTRATO_ACTAS) bloqueos.push('El acta es del contrato ' + contrato + ', no del ' + CONTRATO_ACTAS + ' (UT CIDET-CDM): aquí solo se registran las actas del generador de Aceite.');
  // Tipo: el de la fila «Tipo de acta» («CIDET · …» / «CDM · …»), contrastado con el nombre.
  const tipoFila = normalizar(deEtiqueta(etq, 'tipo de acta'));
  let tipo = tipoFila.startsWith('CIDET') ? 'CIDET' : tipoFila.startsWith('CDM') ? 'CDM' : '';
  if (!tipo && nom) tipo = nom.tipo;
  if (!tipo) bloqueos.push('No se sabe si el acta es CIDET o CDM: ni la fila «Tipo de acta» ni el nombre del archivo lo dicen.');
  else if (nom && nom.tipo !== tipo) avisos.push('El nombre del archivo dice ' + nom.tipo + ' pero la fila «Tipo de acta» dice ' + tipo + ': se registra como ' + tipo + '.');
  // Departamento: el del NOMBRE, contrastado con la fila. En la CIDET la fila «Departamento» es la del laboratorio, no la
  // de los equipos (99 §244.11): manda el nombre y la fila no se contrasta ni sirve de respaldo.
  const deptosFila = tipo === 'CIDET' ? [] : listaUnica(deEtiqueta(etq, 'departamento'));
  let departamento = nom ? nom.departamento : '';
  if (!nom) avisos.push('El nombre del archivo no tiene la forma de los del generador («ACTA DE CONCILIACIÓN …»): el departamento sale de la fila «Departamento».');
  if (!departamento && deptosFila.length === 1) departamento = deptosFila[0];
  if (!departamento) bloqueos.push('No se sabe de qué departamento es el acta (ni el nombre ni la fila «Departamento» lo dicen).');
  else if (deptosFila.length && !deptosFila.includes(normalizar(departamento))) avisos.push('El nombre del archivo dice ' + departamento + ' pero la fila «Departamento» dice ' + deptosFila.join(' / ') + ': revíselo.');
  // Fechas.
  const servicio = servicioDeCelda(deEtiqueta(etq, 'fecha del servicio'));
  if (!servicio) bloqueos.push('No se pudo leer la fila «Fecha del servicio» (se espera «dd/mm/aaaa - dd/mm/aaaa»).');
  else if (servicio.desde > servicio.hasta) bloqueos.push('La fecha del servicio termina antes de empezar.');
  const fechaActa = fechaDeCelda(deEtiqueta(etq, 'fecha del acta'));
  if (!fechaActa) bloqueos.push('No se pudo leer la fila «Fecha del acta» (se espera «dd/mm/aaaa»).');
  let periodo = textoCelda(deEtiqueta(etq, 'periodo'));
  if (!esPeriodo(periodo)) periodo = servicio ? servicio.desde.slice(0, 7) : (nom ? nom.periodo : '');
  if (!esPeriodo(periodo)) bloqueos.push('No se sabe de qué periodo es el acta.');
  else if (nom && nom.periodo !== periodo) avisos.push('El nombre del archivo dice ' + textoPeriodo(nom.periodo) + ' pero el periodo del acta es ' + textoPeriodo(periodo) + '.');
  // Ítems del tipo y topes.
  if (tipo) {
    const ajenos = [...new Set(h.equipos.flatMap((e) => e.items.map((i) => i.id)).filter((id) => !ITEMS_POR_TIPO[tipo].includes(id)))];
    if (ajenos.length) avisos.push('El acta ' + tipo + ' trae ítems que no son de ese tipo (' + ajenos.join(', ') + ').');
  }
  if (h.equipos.length > TOPES_ACTA.equipos) bloqueos.push('El acta trae ' + h.equipos.length + ' equipos: el tope es ' + TOPES_ACTA.equipos + '.');
  const conMuchos = h.equipos.find((e) => e.items.length > TOPES_ACTA.items);
  if (conMuchos) bloqueos.push('El equipo ' + conMuchos.matricula + ' trae ' + conMuchos.items.length + ' ítems: el tope es ' + TOPES_ACTA.items + '.');
  if (h.totalGuardado != null && Math.round(h.totalGuardado) !== h.total) avisos.push('El TOTAL escrito en el Excel (' + formatoCOP(h.totalGuardado) + ') no es el recalculado (' + formatoCOP(h.total) + '): se registra el recalculado.');
  const datos = {
    nombre: recortar(nombreBase(nombre)),
    tipo,
    departamento: recortar(departamento),
    zona: recortar(listaUnica(deEtiqueta(etq, 'zona')).join(' / ')),
    periodo,
    servicioDesde: servicio ? servicio.desde : '',
    servicioHasta: servicio ? servicio.hasta : '',
    fechaActa,
    equipos: h.equipos,
    total: h.total
  };
  return { datos, avisos, bloqueos };
}

// ── Registrar: emparejar, leer, revisar ────────────────────────────────────────────────────────────────────────
/** SHA-256 en hexadecimal (minúsculas) de unos bytes. */
export async function huellaBytes(bytes) {
  const d = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** Cuántas partes de ≤ TOPES_ACTA.parte ocupa un archivo de `n` bytes. */
export const partesPara = (n) => Math.max(1, Math.ceil(n / TOPES_ACTA.parte));

/** Lo que entra de un .zip: los .docx y .xlsx (sin las copias ocultas de macOS); lo demás se ignora. */
const esOculto = (nombre) => /(^|\/)__MACOSX\//.test(nombre) || /(^|\/)\._/.test(nombre) || /(^|\/)\.DS_Store$/.test(nombre);

/**
 * Prepara una carga: de los archivos elegidos (.zip del generador o pares .docx + .xlsx) a una vista previa por acta.
 * @param {Array<{nombre: string, bytes: Uint8Array}>} archivos
 * @param {{inflar?: Function}} [op]
 * @returns {Promise<{actas: object[], ignorados: Array<{nombre, motivo}>}>}  cada acta: {clave, nombre, datos, docx,
 *   xlsx, huellaXlsx, avisos, bloqueos}; docx/xlsx: {nombre, bytes (Uint8Array), tamano, huella, partes} o null.
 */
export async function prepararRegistro(archivos, { inflar } = {}) {
  const ignorados = [];
  const sueltos = [];
  for (const a of archivos || []) {
    const ext = extension(a.nombre);
    if (ext === 'zip') {
      if (!esZip(a.bytes)) { ignorados.push({ nombre: a.nombre, motivo: 'no es un .zip válido' }); continue; }
      if (a.bytes.length > TOPES_ACTA.zipBytes) { ignorados.push({ nombre: a.nombre, motivo: 'es demasiado grande' }); continue; }
      let entradas;
      try { entradas = entradasZip(a.bytes); } catch (e) { if (!(e instanceof ErrorActa)) throw e; ignorados.push({ nombre: a.nombre, motivo: e.message }); continue; }
      for (const e of entradas) {
        if (e.nombre.endsWith('/') || esOculto(e.nombre)) continue;
        const x = extension(e.nombre);
        if (x !== 'docx' && x !== 'xlsx') { ignorados.push({ nombre: e.nombre, motivo: 'no es un Word (.docx) ni un Excel (.xlsx)' }); continue; }
        try { sueltos.push({ nombre: e.nombre.split('/').pop(), bytes: await bytesDeEntrada(e, { inflar, max: TOPES_ACTA.parte * TOPES_ACTA.partesPorArchivo }) }); } catch (err) {
          if (!(err instanceof ErrorActa)) throw err;
          ignorados.push({ nombre: e.nombre, motivo: err.message });
        }
      }
    } else if (ext === 'docx' || ext === 'xlsx') sueltos.push(a);
    else ignorados.push({ nombre: a.nombre, motivo: 'no es un .zip, un Word (.docx) ni un Excel (.xlsx)' });
  }
  // Emparejar por nombre base (sin distinguir mayúsculas).
  const pares = new Map();
  for (const s of sueltos) {
    const base = nombreBase(s.nombre);
    const k = base.toUpperCase();
    let p = pares.get(k);
    if (!p) { p = { clave: k, nombre: base, docx: null, xlsx: null, repetidos: [] }; pares.set(k, p); }
    const x = extension(s.nombre);
    if (p[x]) p.repetidos.push(x); else p[x] = s;
  }
  if (pares.size > TOPES_ACTA.actasPorCarga) throw new ErrorActa('Eligió ' + pares.size + ' actas: cargue como mucho ' + TOPES_ACTA.actasPorCarga + ' a la vez.');
  const actas = [];
  for (const p of pares.values()) {
    const avisos = []; const bloqueos = [];
    if (p.repetidos.length) bloqueos.push('Vienen dos archivos con el mismo nombre (' + p.repetidos.map((x) => '.' + x).join(', ') + '): elija solo uno de cada uno.');
    const archivo = async (x, s) => {
      if (!s) return null;
      const b = s.bytes;
      if (!esZip(b)) bloqueos.push('El ' + (x === 'docx' ? 'Word' : 'Excel') + ' no es un archivo .' + x + ' válido.');
      const n = partesPara(b.length);
      if (n > TOPES_ACTA.partesPorArchivo) bloqueos.push('El ' + (x === 'docx' ? 'Word' : 'Excel') + ' pesa demasiado para guardarlo (más de ' + TOPES_ACTA.partesPorArchivo + ' partes de 900 KB).');
      return { nombre: s.nombre, bytes: b, tamano: b.length, huella: await huellaBytes(b), partes: n };
    };
    const docx = await archivo('docx', p.docx);
    const xlsx = await archivo('xlsx', p.xlsx);
    if (!docx) bloqueos.push('Le falta su Word (.docx) gemelo, con el mismo nombre.');
    if (!xlsx) bloqueos.push('Le falta su Excel (.xlsx) gemelo, con el mismo nombre (de ahí salen los equipos y el total).');
    let datos = null;
    if (xlsx && esZip(xlsx.bytes)) {
      const r = await leerActaXlsx({ nombre: p.nombre, bytes: xlsx.bytes }, { inflar });
      datos = r.datos; avisos.push(...r.avisos); bloqueos.push(...r.bloqueos);
    }
    actas.push({ clave: p.clave, nombre: p.nombre, datos, docx, xlsx, huellaXlsx: xlsx ? xlsx.huella : '', avisos, bloqueos });
  }
  // La misma acta dos veces en la selección (mismo Excel con otro nombre).
  const vistas = new Map();
  for (const a of actas) {
    if (!a.huellaXlsx) continue;
    if (vistas.has(a.huellaXlsx)) a.bloqueos.push('Es la misma acta que «' + vistas.get(a.huellaXlsx) + '» (el mismo Excel).');
    else vistas.set(a.huellaXlsx, a.nombre);
  }
  actas.sort((x, y) => x.nombre.localeCompare(y.nombre, 'es'));
  return { actas, ignorados };
}

/** ¿Se cruzan dos servicios (desde–hasta, 'aaaa-mm-dd')? */
export const seCruzan = (a, b) => !!(a && b && esIso(a.servicioDesde) && esIso(b.servicioDesde) && a.servicioDesde <= b.servicioHasta && b.servicioDesde <= a.servicioHasta);

/**
 * Revisa una carga contra lo ya registrado (y contra sí misma): (a) ya registrada (misma huella del .xlsx, en cualquier
 * estado) → bloqueo; (c) un equipo que ya está en otra acta NO anulada del MISMO tipo cuyo servicio se cruza → aviso
 * (puede ser legítimo: lo decide el Ingeniero). Del mismo tipo porque un equipo sale normalmente en las DOS actas de su
 * servicio (la CIDET del laboratorio y la CDM de la toma de muestras): eso no es un cruce.
 * @param {object[]} previas     de prepararRegistro
 * @param {object[]} registradas documentos de facturacion_actas (con `nombre`, `tipo`, `estado`, `huellaXlsx`, …)
 * @returns {object[]} las mismas actas con sus avisos y bloqueos completados (copias)
 */
export function revisarContraRegistro(previas, registradas) {
  const reg = (registradas || []).filter(Boolean);
  const porHuella = new Map(reg.map((r) => [r.huellaXlsx, r]));
  const vigentes = reg.filter((r) => r.estado !== 'anulada');
  return (previas || []).map((p, i) => {
    const avisos = [...p.avisos]; const bloqueos = [...p.bloqueos];
    const ya = p.huellaXlsx && porHuella.get(p.huellaXlsx);
    if (ya) bloqueos.push('Ya está registrada como «' + ya.nombre + '» (el mismo Excel' + (ya.estado === 'anulada' ? ', hoy anulada' : '') + ').');
    if (p.datos && !ya) {
      const otras = [...vigentes.map((r) => ({ r, de: 'registrada' })), ...previas.filter((q, j) => j !== i && q.datos && !q.bloqueos.length).map((q) => ({ r: { ...q.datos }, de: 'en esta carga' }))];
      const mias = new Set(p.datos.equipos.map((e) => codigo(e.matricula)));
      for (const { r, de } of otras) {
        if (r.tipo !== p.datos.tipo || !seCruzan(p.datos, r)) continue;
        const comunes = (r.equipos || []).map((e) => e.matricula).filter((m) => mias.has(codigo(m)));
        if (!comunes.length) continue;
        avisos.push(`${comunes.length === 1 ? 'El equipo ' + comunes[0] + ' ya está' : comunes.length + ' equipos (' + comunes.slice(0, 5).join(', ') + (comunes.length > 5 ? '…' : '') + ') ya están'} en el acta «${r.nombre}» (${de}, servicio ${fechaDMA(r.servicioDesde)} a ${fechaDMA(r.servicioHasta)}), que se cruza con esta. Puede ser legítimo (por ejemplo, un complemento): revíselo antes de guardar.`);
      }
    }
    return { ...p, avisos, bloqueos };
  });
}

/** ¿Se puede guardar esta acta de la vista previa? */
export const sePuedeGuardar = (p) => !!(p && p.datos && p.docx && p.xlsx && !p.bloqueos.length);

/**
 * El documento del acta tal como se guarda (forma exacta de la regla: 20 campos).
 * @param {object} p  acta de la vista previa (sePuedeGuardar)
 * @param {{estado: string, quien: {uid, nombre}, ts: any}} op  ts: la hora del servidor (serverTimestamp)
 */
export function documentoActa(p, { estado, quien, ts }) {
  if (!sePuedeGuardar(p)) throw new ErrorActa('Esta acta no se puede guardar: revise sus avisos.');
  if (!ESTADOS_AL_REGISTRAR.includes(estado)) throw new ErrorActa('Elija con qué estado se registra el acta.');
  const d = p.datos;
  const arch = (a) => ({ huella: a.huella, bytes: a.tamano, partes: a.partes });
  return {
    v: VERSION_ACTA,
    generador: GENERADOR_ACTAS,
    contrato: CONTRATO_ACTAS,
    tipo: d.tipo,
    departamento: d.departamento,
    zona: d.zona,
    periodo: d.periodo,
    servicioDesde: d.servicioDesde,
    servicioHasta: d.servicioHasta,
    fechaActa: d.fechaActa,
    nombre: d.nombre,
    total: d.total,
    equipos: d.equipos.map((e) => ({ matricula: e.matricula, ot: e.ot, items: e.items.map((i) => ({ id: i.id, cantidad: i.cantidad, precio: i.precio })) })),
    archivos: { docx: arch(p.docx), xlsx: arch(p.xlsx) },
    huellaXlsx: p.xlsx.huella,
    estado,
    estadoEn: ts,
    estadoPor: { uid: quien.uid, nombre: quien.nombre },
    cargadoEn: ts,
    cargadoPor: { uid: quien.uid, nombre: quien.nombre }
  };
}

/** Las partes de un archivo: [{id: '<tipo>-<k>', k, tipo, datos: Uint8Array}] (todas de TOPES_ACTA.parte, salvo la última). */
export function partesDeArchivo(tipo, bytes) {
  const out = [];
  const n = partesPara(bytes.length);
  for (let k = 0; k < n; k++) out.push({ id: tipo + '-' + k, k, tipo, datos: bytes.subarray(k * TOPES_ACTA.parte, Math.min(bytes.length, (k + 1) * TOPES_ACTA.parte)) });
  return out;
}

/**
 * Une las partes leídas de un archivo y comprueba que estén todas y del tamaño anotado (la huella la comprueba quien
 * llama, con huellaBytes). Lanza ErrorActa si falta algo.
 * @param {{bytes:number, partes:number}} meta   archivos[tipo] del acta
 * @param {Array<{k:number, datos:Uint8Array}>} partes
 */
export function unirPartesArchivo(meta, partes) {
  const n = meta && Number.isInteger(meta.partes) ? meta.partes : 0;
  const porK = new Map((partes || []).map((p) => [p.k, p.datos]));
  const out = new Uint8Array(meta && Number.isInteger(meta.bytes) ? meta.bytes : 0);
  let o = 0;
  for (let k = 0; k < n; k++) {
    const d = porK.get(k);
    if (!(d instanceof Uint8Array) || o + d.length > out.length) throw new ErrorActa('El archivo guardado está incompleto: no se puede abrir.');
    out.set(d, o); o += d.length;
  }
  if (!n || o !== out.length) throw new ErrorActa('El archivo guardado está incompleto: no se puede abrir.');
  return out;
}

// ── Lista de actas registradas ─────────────────────────────────────────────────────────────────────────────────
/**
 * Las actas agrupadas por periodo, el más reciente primero: [{periodo, actas, total, anuladas}]. El total del mes no
 * cuenta las anuladas. Dentro del mes: por tipo, departamento y nombre.
 */
export function agruparPorPeriodo(actas) {
  const grupos = new Map();
  for (const a of actas || []) {
    const p = esPeriodo(a.periodo) ? a.periodo : '';
    let g = grupos.get(p);
    if (!g) { g = { periodo: p, actas: [], total: 0, anuladas: 0 }; grupos.set(p, g); }
    g.actas.push(a);
    if (a.estado === 'anulada') g.anuladas++;
    else g.total += Number.isFinite(a.total) ? a.total : 0;
  }
  const orden = (a, b) => String(a.tipo).localeCompare(String(b.tipo)) || String(a.departamento).localeCompare(String(b.departamento), 'es') || String(a.nombre).localeCompare(String(b.nombre), 'es');
  return [...grupos.values()].map((g) => ({ ...g, actas: g.actas.sort(orden) })).sort((a, b) => (b.periodo || '').localeCompare(a.periodo || ''));
}

/** El subtotal de un equipo del acta (la regla del acta: Math.round(precio × cantidad) por ítem). */
export const subtotalEquipo = (e) => (e && Array.isArray(e.items) ? e.items.reduce((s, i) => s + Math.round(Number(i.precio) * Number(i.cantidad)), 0) : 0);
