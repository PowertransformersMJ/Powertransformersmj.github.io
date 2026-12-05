// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — FACTURACIÓN · actas por mes de los aliados: el modelo, la clave y las decisiones (99 §245)
// ──────────────────────────────────────────────────────────────────────────────
// Pedido del Ingeniero (99 §245): «necesito que las actas de conciliación que se generen en cada aliado estratégico se
// almacenen por mes en el módulo de producción». Decisiones suyas: «Solas y a mano» (al pulsar Generar en SGM y con un
// botón para subir las hechas fuera, y COMULSA, que no tiene generador); el mes es el MES DEL SERVICIO (el periodo que
// pone el generador); los aliados distintos de la UT, solo de aquí en adelante. Y sus respuestas a las 4 preguntas:
//   · 11.1 COMULSA: su contrato va fijo, en la regla y aquí (y en NUMEROS_TECNICOS de domain/facturacion_generadores.js).
//   · 11.2 «No, que me pregunte»: NADA se anula solo. Si se vuelve a generar un acta con los MISMOS equipos y la anterior
//     sigue Preparada (caso B), la nueva se GUARDA como Preparada y la pantalla OFRECE anular la anterior (un clic y su
//     confirmación). `reemplazaA` solo se llena cuando él elige anular la anterior en el mismo lote.
//   · 11.3 «Sí, que espere mi clic»: si ya hay una Enviada o Aprobada que se cruza (caso C), no se guarda hasta su clic.
//   · 11.4 El «ingeniero suministrado» de APPLUS se sube a mano solo con el Word, como BRIGADA.
// Las actas de los 6 aliados con generador y las de COMULSA van a una colección NUEVA, facturacion_actas_aliados (forma
// v2, regla «Facturación · Actas por mes de los aliados» de firestore.rules). Las de la UT CIDET-CDM siguen en
// facturacion_actas (forma v1 de 99 §244, sin cambios): aquí solo se LEEN para mostrarlas juntas (vistaActa).
//   · El id de un acta v2 es la HUELLA DE SUS DATOS más la del TEXTO de su Word (sin las marcas que el programa cambia
//     al azar en cada generación; al subir, la del archivo). Volver a descargar o a generar sin cambios da el MISMO id,
//     y la regla solo deja crear: la base niega la copia.
//   · El total que se guarda es el que IMPRIME el Word, en centavos (PLS-RCO tiene centavos de verdad).
// Puro: sin DOM ni Firebase (se prueba en Node con datos INVENTADOS). Archivo NUEVO (G-006): reutiliza por nombre solo
// lo que domain/facturacion_actas.js y domain/facturacion_generadores.js ya exportaban.
// ══════════════════════════════════════════════════════════════════════════════

import {
  GENERADOR_ACTAS, CONTRATO_ACTAS, VERSION_ACTA, ETIQUETA_TIPO, ESTADOS_AL_REGISTRAR, ETIQUETA_ESTADO, TOPES_ACTA, ErrorActa, codigo,
  normalizar, esIso, esPeriodo, seCruzan, huellaBytes, fechaDMA
} from './facturacion_actas.js';
import { generadorPorId } from './facturacion_generadores.js';

/** La colección NUEVA de los aliados (su subcolección de partes se llama como en 99 §244: SUB_PARTES_ACTA). */
export const COL_ACTAS_ALIADOS = 'facturacion_actas_aliados';
/** Versión de la FORMA del documento de un acta de aliado (la regla acepta solo esta al crear). */
export const VERSION_ACTA_ALIADO = 2;

/** El contrato de COMULSA (pregunta 11.1: «Sí», va fijo). No tiene generador en SGM: sus actas solo se suben a mano. */
export const CONTRATO_COMULSA = '4126000107';

const contratoDe = (id) => { const g = generadorPorId(id); return g ? g.contrato : ''; };

/**
 * Los 8 aliados de la pantalla «Actas por mes», en su orden. Los contratos de los 7 con generador salen de GENERADORES
 * (ya publicado); el de COMULSA es el de arriba. `coleccion`: dónde viven sus actas ('ut' = la de 99 §244).
 * `tipos`: los tipos de acta que admite la regla. `conGenerador`: si sus actas se capturan al pulsar Generar.
 */
export const ALIADOS_ACTAS = Object.freeze([
  Object.freeze({ id: GENERADOR_ACTAS, etiqueta: 'UT CIDET-CDM', contrato: CONTRATO_ACTAS, tipos: Object.freeze(['CIDET', 'CDM']), coleccion: 'ut', conGenerador: true }),
  Object.freeze({ id: 'applus', etiqueta: 'APPLUS', contrato: contratoDe('applus'), tipos: Object.freeze(['BRIGADA', 'PRUEBAS']), coleccion: 'aliados', conGenerador: true }),
  Object.freeze({ id: 'cdm-g1', etiqueta: 'CDM G1', contrato: contratoDe('cdm-g1'), tipos: Object.freeze(['ACTA']), coleccion: 'aliados', conGenerador: true }),
  Object.freeze({ id: 'tys-g2', etiqueta: 'TYS G2', contrato: contratoDe('tys-g2'), tipos: Object.freeze(['ACTA']), coleccion: 'aliados', conGenerador: true }),
  Object.freeze({ id: 'tys-g3', etiqueta: 'TYS G3', contrato: contratoDe('tys-g3'), tipos: Object.freeze(['ACTA']), coleccion: 'aliados', conGenerador: true }),
  Object.freeze({ id: 'moto', etiqueta: 'Mototransportamos', contrato: contratoDe('moto'), tipos: Object.freeze(['ACTA']), coleccion: 'aliados', conGenerador: true }),
  Object.freeze({ id: 'pls-rco', etiqueta: 'PLS-RCO', contrato: contratoDe('pls-rco'), tipos: Object.freeze(['ACTA']), coleccion: 'aliados', conGenerador: true }),
  Object.freeze({ id: 'comulsa', etiqueta: 'COMULSA', contrato: CONTRATO_COMULSA, tipos: Object.freeze(['ACTA']), coleccion: 'aliados', conGenerador: false })
]);
/** El aliado de un id, o null. */
export const aliadoPorId = (id) => ALIADOS_ACTAS.find((a) => a.id === id) || null;
/** El nombre corto de un aliado para la pantalla («APPLUS», «TYS G2»…); el id si no se conoce. */
export const etiquetaAliado = (id) => { const a = aliadoPorId(id); return a ? a.etiqueta : String(id || ''); };

/**
 * Las combinaciones «generador|contrato|tipo» que admite la regla (espejo EXACTO de su lista: una prueba lo amarra
 * leyendo firestore.rules). Cada una tiene exactamente dos «|»: no se puede fabricar otra uniendo textos.
 */
export const COMBINACIONES_ACTA = Object.freeze(ALIADOS_ACTAS.filter((a) => a.coleccion === 'aliados').flatMap((a) => a.tipos.map((t) => a.id + '|' + a.contrato + '|' + t)));

/** Cómo llegó el acta: al pulsar Generar en SGM, o subida a mano. Las v1 de la UT se muestran como «registro». */
export const ORIGENES = Object.freeze(['generar', 'subida']);
export const ETIQUETA_ORIGEN = Object.freeze({ generar: 'Generada en SGM', subida: 'Subida a mano', registro: 'Registrada (UT)' });
/** Con qué estado nace: lo capturado al generar, solo Preparada (la regla lo exige); lo subido, también Enviada o Aprobada. */
export const ESTADOS_AL_GENERAR = Object.freeze(['preparada']);
export const ESTADOS_AL_SUBIR = ESTADOS_AL_REGISTRAR;
/** Estados que ya cuentan como facturados (los suma «facturado» de cada mes). */
export const ESTADOS_FACTURADOS = Object.freeze(['enviada', 'aprobada']);

/** Topes (los mismos de la regla donde aplican). */
export const TOPES_ALIADO = Object.freeze({
  equipos: 150,                               // equipos por acta
  items: 40,                                  // ítems por equipo
  texto: 200,                                 // nombre del acta y matrícula
  detalle: 120,                               // «Mantenimiento predictivo», «Ingeniero suministrado»…
  ot: 40,                                     // la OT de un equipo, como texto
  parte: TOPES_ACTA.parte,                    // bytes por parte en Firestore (900 KB)
  partesPorArchivo: TOPES_ACTA.partesPorArchivo,  // ⇒ cada archivo ≤ 3,5 MB
  listado: 200,                               // actas por consulta (la regla: limit ≤ 200)
  ventanaMeses: 3                             // al capturar, se cruzan las actas del aliado en P−3…P+3
});

// ── Textos de la pantalla (sin jerga: el Ingeniero no programa) ─────────────────────────────────────────────────
export const TEXTOS_ACTAS_ALIADOS = Object.freeze({
  yaGuardada: 'Ya estaba guardada en SGM',
  anuladaComoVolver: 'Está Anulada: para que vuelva a contar, cámbiele el estado en Facturación → Actas por mes.',
  esperaClic: '¿La guarda igual como Preparada?',
  ofrecerAnular: '¿Anula la anterior?',
  posibleDuplicado: 'posible duplicado',
  wordPesado: 'El Word pesa más de 3,5 MB (lo más que SGM guarda de un archivo): avísele a Claude.',
  excelPesado: 'El Excel pesa más de 3,5 MB: avísele a Claude.',
  mesViejo: 'Lo acordado es cargar solo las actas de aquí en adelante. ¿Seguro que quiere cargar esta, de un mes anterior?'
});

// ── Ayudas ──────────────────────────────────────────────────────────────────────────────────────────────────────
const texto = (v) => (v == null ? '' : String(v));
const MESES_CAP = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
/** 'aaaa-mm' → «<Mes> <año>» con mayúscula inicial (para los mensajes y las cabeceras); '' si no es un periodo. */
export const textoMes = (p) => (esPeriodo(p) ? MESES_CAP[+p.slice(5, 7) - 1] + ' ' + p.slice(0, 4) : '');
/** Un periodo 'aaaa-mm' movido `n` meses (n puede ser negativo); '' si no es un periodo. */
export function sumarMeses(p, n) {
  if (!esPeriodo(p)) return '';
  const t = (+p.slice(0, 4)) * 12 + (+p.slice(5, 7) - 1) + Math.trunc(n);
  return String(Math.floor(t / 12)).padStart(4, '0') + '-' + String((t % 12) + 1).padStart(2, '0');
}
/** La ventana de periodos con que se cruzan las actas al capturar: {desde: P−n, hasta: P+n}. */
export const ventanaDe = (p, n = TOPES_ALIADO.ventanaMeses) => ({ desde: sumarMeses(p, -n), hasta: sumarMeses(p, n) });
/** ¿Un texto de una sola línea, de min a max caracteres? (como `matches('^.{min,max}$')` de la regla). */
const unaLinea = (v, min, max) => typeof v === 'string' && !/[\n\r\u2028\u2029\u0085]/.test(v) && v.length >= min && v.length <= max;
/** La OT como texto: «PENDIENTE» sigue igual; un número, sin decimales; lo vacío, «NaN» o 0, ''. */
export function textoOt(v) {
  if (typeof v === 'number') return Number.isFinite(v) && v !== 0 ? String(Math.round(v)) : '';
  const s = texto(v).replace(/\s+/g, ' ').trim();
  if (!s || /^nan$/i.test(s) || /^#/.test(s) || s === '0') return '';
  return s.length > TOPES_ALIADO.ot ? s.slice(0, TOPES_ALIADO.ot) : s;
}

// ── El total, con la regla de CADA aliado (la misma de su generateDocx) ─────────────────────────────────────────
/**
 * Cómo suma cada generador el total de su Word (medido en sus app.jsx):
 *   · 'porItem'   CDM G1 y la UT: Σ Math.round(precio × cantidad) (pesos enteros).
 *   · 'porPrecio' APPLUS, TYS G2/G3 y Moto: Σ Math.round(precio) × cantidad (la cantidad admite decimales, así que la
 *                 suma puede traer fracción); el Word imprime Math.round de esa suma.
 *   · 'centavos'  PLS-RCO: Σ Math.round(Math.round(precio × 100) × cantidad), en centavos (su totalCents).
 *   · null        COMULSA: no tiene generador; el total sale del Word o se teclea.
 */
export const REGLA_TOTAL = Object.freeze({
  [GENERADOR_ACTAS]: 'porItem', 'cdm-g1': 'porItem',
  applus: 'porPrecio', 'tys-g2': 'porPrecio', 'tys-g3': 'porPrecio', moto: 'porPrecio',
  'pls-rco': 'centavos', comulsa: null
});
const num = (v) => { const x = Number(v); return Number.isFinite(x) ? x : NaN; };
function sumaItems(regla, items) {
  let s = 0;
  for (const i of items || []) {
    const p = num(i.precio); const c = num(i.cantidad);
    if (regla === 'porItem') s += Math.round(p * c);
    else if (regla === 'porPrecio') s += Math.round(p) * c;
    else s += Math.round(Math.round(p * 100) * c);
  }
  return s;
}
/**
 * La suma TAL COMO la calcula el generador (pesos para 6, centavos para PLS-RCO), sin el redondeo final del Word: es la
 * que se compara con el `total`/`totalCents` que devuelve su generateDocx (revisión (a)). null si el aliado no tiene regla.
 */
export function sumaDelGenerador(generador, equipos) {
  const regla = REGLA_TOTAL[generador];
  if (!regla) return null;
  return (equipos || []).reduce((s, e) => s + sumaItems(regla, e && e.items), 0);
}
/** El total que IMPRIME el Word, en centavos (entero), con la regla del aliado; null si no tiene regla. */
export function totalCentavosDe(generador, equipos) {
  const regla = REGLA_TOTAL[generador];
  const s = sumaDelGenerador(generador, equipos);
  if (s == null || !Number.isFinite(s)) return null;
  return regla === 'centavos' ? Math.round(s) : Math.round(s) * 100;
}
/**
 * El subtotal de UN equipo en centavos, con la regla del aliado («Ver equipos»); null sin ítems o sin regla. Como su Word,
 * en pesos ENTEROS salvo PLS-RCO (1.ª revisión de 99 §245: APPLUS, TYS y Moto mostraban centavos que su Word no imprime).
 */
export function subtotalCentavosEquipo(generador, equipo) {
  const regla = REGLA_TOTAL[generador];
  if (!regla || !equipo || !Array.isArray(equipo.items) || !equipo.items.length) return null;
  const s = sumaItems(regla, equipo.items);
  if (!Number.isFinite(s)) return null;
  return regla === 'centavos' ? Math.round(s) : Math.round(s) * 100;
}

/** Pesos colombianos desde centavos: «$ 1.234» o, si hay centavos, «$ 12,50» (puntos de miles y coma decimal). */
export function formatoPesos(centavos) {
  if (typeof centavos !== 'number' || !Number.isFinite(centavos)) return '—';
  const c = Math.round(centavos);
  const a = Math.abs(c);
  const ent = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const dec = a % 100;
  return (c < 0 ? '−$ ' : '$ ') + ent + (dec ? ',' + String(dec).padStart(2, '0') : '');
}

// ── La clave del acta y su id ───────────────────────────────────────────────────────────────────────────────────
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const numClave = (v) => { const x = Number(v); return Number.isFinite(x) ? x : null; };
/**
 * El texto CANÓNICO de los datos de un acta: JSON en un orden fijo con el generador, el tipo, el periodo, el servicio,
 * el total en centavos y los equipos ordenados por su matrícula (codigo(): sin tildes, espacios ni signos), cada uno con
 * su OT y sus ítems [id, cantidad, precio] ordenados. No dependen del orden en que se agregaron equipos o ítems. No entran
 * el nombre, la fecha del acta ni el detalle: lo que distingue dos versiones del Word va en el SUFIJO del id (la huella del
 * TEXTO del Word al generar; la del archivo al subir). La OT sí entra.
 */
export function claveCanonica(datos) {
  const d = datos || {};
  const eqs = (d.equipos || []).map((e) => {
    const its = (e && e.items ? e.items : []).map((i) => [numClave(i.id), numClave(i.cantidad), numClave(i.precio)]);
    its.sort((a, b) => cmp(a[0], b[0]) || cmp(a[1], b[1]) || cmp(a[2], b[2]));
    return [codigo(e && e.matricula), textoOt(e && e.ot), its];
  });
  eqs.sort((a, b) => cmp(a[0], b[0]) || cmp(a[1], b[1]) || cmp(JSON.stringify(a[2]), JSON.stringify(b[2])));
  return JSON.stringify([texto(d.generador), texto(d.tipo), texto(d.periodo), texto(d.servicioDesde), texto(d.servicioHasta), numClave(d.totalCentavos), eqs]);
}
/**
 * El id de un acta v2: SHA-256 (64 hex) de 'v2|' + claveCanonica + '|' + sufijo. Al GENERAR, el sufijo es la huella del
 * TEXTO de su Word (huellaTextoWord del lector: sin las marcas internas que el programa cambia en cada generación), así
 * que volver a Generar sin cambios da el MISMO id (la base niega la copia) y corregir solo la fecha, el alcance o quién
 * firma da OTRO (caso B: se guarda y se ofrece anular la anterior; 1.ª revisión de 99 §245). Al SUBIR, la huella del
 * archivo: subir el mismo archivo dos veces también da el mismo id. Sin texto del Word, ''.
 */
export async function idActaAliado(datos, sufijo = '') {
  return huellaBytes(new TextEncoder().encode('v2|' + claveCanonica(datos) + '|' + texto(sufijo)));
}
export const esIdAliado = (id) => typeof id === 'string' && /^[0-9a-f]{64}$/.test(id);

// ── El documento que se guarda (forma EXACTA de la regla: 20 campos) ────────────────────────────────────────────
/** Lo que se revisa de unos datos antes de guardarlos (lo mismo que la regla, más el resto de equipos e ítems). */
function problemasDeDatos(datos, { origen } = {}) {
  const p = [];
  const d = datos || {};
  const a = aliadoPorId(d.generador);
  const sub = origen === 'subida';
  if (!a || a.coleccion !== 'aliados') p.push('El aliado del acta no es uno de los que se guardan aquí.');
  else {
    if (!a.tipos.includes(d.tipo)) p.push('El tipo de acta no es de ' + a.etiqueta + '.');
    if (!a.conGenerador && !sub) p.push('Las actas de ' + a.etiqueta + ' solo se suben a mano.');
  }
  if (!ORIGENES.includes(origen)) p.push('No se sabe cómo llegó el acta (generada o subida).');
  if (!unaLinea(d.detalle == null ? '' : d.detalle, 0, TOPES_ALIADO.detalle)) p.push('El detalle del acta es demasiado largo (o trae varias líneas).');
  if (!unaLinea(d.nombre, 1, TOPES_ALIADO.texto)) p.push('El nombre del acta falta, es demasiado largo o trae varias líneas.');
  if (!esIso(d.servicioDesde) || !esIso(d.servicioHasta)) p.push('Faltan las fechas del servicio (desde y hasta).');
  else if (d.servicioDesde > d.servicioHasta) p.push('La fecha del servicio termina antes de empezar.');
  else if (d.periodo !== d.servicioDesde.slice(0, 7) && d.periodo !== d.servicioHasta.slice(0, 7)) p.push('El mes del acta no es el del inicio ni el del fin del servicio.');
  if (!esIso(d.fechaActa)) p.push('Falta la fecha del acta.');
  if (!Number.isSafeInteger(d.totalCentavos) || d.totalCentavos < 0) p.push('El total del acta no es un valor válido.');
  const eqs = Array.isArray(d.equipos) ? d.equipos : null;
  if (!eqs) p.push('Faltan los equipos del acta.');
  else {
    if (eqs.length > TOPES_ALIADO.equipos) p.push('El acta trae ' + eqs.length + ' equipos: el tope es ' + TOPES_ALIADO.equipos + '.');
    if (!eqs.length && !sub) p.push('El acta no trae equipos.');
    for (const e of eqs) {
      if (!e || !unaLinea(e.matricula, 1, TOPES_ALIADO.texto)) { p.push('Un equipo del acta no tiene matrícula.'); break; }
      if (!unaLinea(e.ot == null ? '' : e.ot, 0, TOPES_ALIADO.ot)) { p.push('La OT del equipo ' + e.matricula + ' es demasiado larga.'); break; }
      const its = Array.isArray(e.items) ? e.items : null;
      if (!its) { p.push('El equipo ' + e.matricula + ' no trae su lista de ítems.'); break; }
      if (its.length > TOPES_ALIADO.items) { p.push('El equipo ' + e.matricula + ' trae ' + its.length + ' ítems: el tope es ' + TOPES_ALIADO.items + '.'); break; }
      if (!its.length && !sub) { p.push('El equipo ' + e.matricula + ' no trae ítems.'); break; }
      if (its.some((i) => !i || !Number.isSafeInteger(i.id) || i.id < 1 || !Number.isFinite(i.cantidad) || i.cantidad <= 0 || !Number.isFinite(i.precio) || i.precio < 0)) {
        p.push('Un ítem del equipo ' + e.matricula + ' no se entiende (ítem, cantidad o precio).'); break;
      }
    }
  }
  return p;
}
const metaArchivo = (a) => {
  if (!a) return null;
  const bytes = typeof a.bytes === 'number' ? a.bytes : a.tamano;
  return { huella: a.huella, bytes, partes: a.partes };
};
const archivoValido = (a) => !!(a && /^[0-9a-f]{64}$/.test(a.huella) && Number.isSafeInteger(a.partes) && a.partes >= 1 && a.partes <= TOPES_ALIADO.partesPorArchivo
  && Number.isSafeInteger(a.bytes) && a.bytes > (a.partes - 1) * TOPES_ALIADO.parte && a.bytes <= a.partes * TOPES_ALIADO.parte);

/**
 * El documento de un acta de aliado tal como se guarda (forma exacta de la regla: 20 campos).
 * @param {object} datos  {generador, tipo, detalle, periodo, servicioDesde, servicioHasta, fechaActa, nombre, equipos, totalCentavos}
 * @param {{archivos: {docx, xlsx?}, estado: string, origen: 'generar'|'subida', quien: {uid, nombre}, ts: any, reemplazaA?: string}} op
 *   archivos: cada uno {huella, bytes (número) o tamano, partes}; ts: la hora del servidor (serverTimestamp).
 */
export function documentoAliado(datos, { archivos, estado, origen, quien, ts, reemplazaA = '' } = {}) {
  const p = problemasDeDatos(datos, { origen });
  const docx = metaArchivo(archivos && archivos.docx);
  const xlsx = metaArchivo(archivos && archivos.xlsx);
  if (!archivoValido(docx)) p.push('Falta el Word del acta (o pesa más de 3,5 MB).');
  if (xlsx ? !archivoValido(xlsx) : origen !== 'subida') p.push('Falta el Excel del acta (o pesa más de 3,5 MB).');
  const permitidos = origen === 'subida' ? ESTADOS_AL_SUBIR : ESTADOS_AL_GENERAR;
  if (!permitidos.includes(estado)) p.push('Ese estado inicial no se permite aquí.');
  if (reemplazaA !== '' && !esIdAliado(reemplazaA)) p.push('El acta que reemplaza no es válida.');
  if (!quien || !quien.uid) p.push('No se sabe quién guarda el acta.');
  if (p.length) throw new ErrorActa('Esta acta no se puede guardar: ' + p[0].charAt(0).toLowerCase() + p[0].slice(1));
  const d = datos;
  const a = aliadoPorId(d.generador);
  return {
    v: VERSION_ACTA_ALIADO,
    generador: d.generador,
    contrato: a.contrato,
    tipo: d.tipo,
    detalle: d.detalle == null ? '' : d.detalle,
    periodo: d.periodo,
    servicioDesde: d.servicioDesde,
    servicioHasta: d.servicioHasta,
    fechaActa: d.fechaActa,
    nombre: d.nombre,
    equipos: d.equipos.map((e) => ({ matricula: e.matricula, ot: e.ot == null ? '' : e.ot, items: e.items.map((i) => ({ id: i.id, cantidad: i.cantidad, precio: i.precio })) })),
    totalCentavos: d.totalCentavos,
    archivos: xlsx ? { docx, xlsx } : { docx },
    origen,
    reemplazaA,
    estado,
    estadoEn: ts,
    estadoPor: { uid: quien.uid, nombre: quien.nombre },
    cargadoEn: ts,
    cargadoPor: { uid: quien.uid, nombre: quien.nombre }
  };
}

// ── Qué hacer al capturar (función pura; 99 §245 con las respuestas 11.2 y 11.3) ───────────────────────────────
/** El conjunto de matrículas (codigo()) de un acta. */
const matriculasDe = (a) => new Set((a && Array.isArray(a.equipos) ? a.equipos : []).map((e) => codigo(e && e.matricula)).filter(Boolean));
const mismoConjunto = (x, y) => x.size === y.size && [...x].every((m) => y.has(m));
const comparten = (x, y) => [...x].some((m) => y.has(m));
const resumenDe = (r) => ({ id: r.id, nombre: r.nombre, estado: r.estado, periodo: r.periodo, generador: r.generador, tipo: r.tipo });
/** El total en centavos de un acta v2 (totalCentavos) o v1 de la UT (total en pesos), o null. */
const centavosDeActa = (r) => (r && Number.isSafeInteger(r.totalCentavos) ? r.totalCentavos : (r && Number.isFinite(r.total) ? Math.round(r.total * 100) : null));

/**
 * Qué hacer con un acta recién generada (o subida), frente a lo ya guardado. Se revisa en el orden A → C → B → D → E:
 *   A  el id ya existe (en la UT: la misma huella del Excel): no se guarda; «Ya estaba guardada (<estado>)».
 *   C  alguna vigente Enviada o Aprobada se cruza: NO se guarda sola (11.3): espera su clic [Guardarla como Preparada].
 *   B  hay UNA sola vigente que se cruza, Preparada, con el MISMO conjunto de matrículas: se GUARDA como Preparada y se
 *      OFRECE anular la anterior (11.2: nada se anula solo).
 *   D  cruce parcial, varias que se cruzan, o una vigente SIN lista de equipos del mismo mes y el MISMO total (como la
 *      lista: posiblesDuplicadas): se guarda como Preparada y se marca «posible duplicado». Se ofrece anular SOLO las
 *      Preparadas; una Enviada o Aprobada sin lista va en `cruzadas` (la subida la muestra en «Reemplaza a», donde él la
 *      marca a mano) y nunca en `ofrecerAnular` (1.ª revisión de 99 §245: el panel no ofrece anular lo ya facturado).
 *   E  nada de lo anterior: se guarda como Preparada.
 * «Vigentes»: las no anuladas del mismo generador y tipo (en la UT, también del mismo departamento). «Se cruzan»: comparten
 * una matrícula y su servicio se cruza (seCruzan). Con el conjunto IDÉNTICO, un complemento de equipos olvidados nunca
 * parece la misma acta, y (X,Y) frente a (X,Z) tampoco.
 * @param {{id?: string, datos: object, existente?: object|null, registradas?: object[], ut?: boolean}} op
 *   existente: el acta guardada con ese id (o, en la UT, con ese Excel); registradas: las del aliado en la ventana P±3.
 * @returns {{caso: 'A'|'B'|'C'|'D'|'E', guardar: boolean, esperaClic: boolean, ofrecerAnular: object[], posibleDuplicado: boolean, mensaje: string, cruzadas?: object[]}}
 */
export function decidirCaptura({ id = '', datos, existente = null, registradas = [], ut = false } = {}) {
  const T = TEXTOS_ACTAS_ALIADOS;
  if (existente) {
    const est = ETIQUETA_ESTADO[existente.estado] || existente.estado || '';
    return {
      caso: 'A', guardar: false, esperaClic: false, ofrecerAnular: [], posibleDuplicado: false, existente: resumenDe(existente),
      mensaje: T.yaGuardada + (est ? ' (' + est + ')' : '') + '.' + (existente.estado === 'anulada' ? ' ' + T.anuladaComoVolver : '')
    };
  }
  const d = datos || {};
  const mias = matriculasDe(d);
  const vigentes = (registradas || []).filter((r) => r && r.estado !== 'anulada' && r.id !== id && r.generador === d.generador && r.tipo === d.tipo
    && (!ut || normalizar(r.departamento) === normalizar(d.departamento)));
  const cruzan = vigentes.filter((r) => seCruzan(d, r) && comparten(mias, matriculasDe(r)));
  const total = centavosDeActa(d);
  const sinLista = vigentes.filter((r) => !(Array.isArray(r.equipos) && r.equipos.length) && r.periodo === d.periodo && total != null
    && centavosDeActa(r) === total && !cruzan.includes(r));
  const lista = (rs) => rs.map((r) => '«' + r.nombre + '»' + (textoMes(r.periodo) ? ', ' + textoMes(r.periodo) : '')).join('; ');
  const firmes = cruzan.filter((r) => ESTADOS_FACTURADOS.includes(r.estado));
  if (firmes.length) {
    const est = ETIQUETA_ESTADO[firmes[0].estado];
    return {
      caso: 'C', guardar: false, esperaClic: true, ofrecerAnular: [], posibleDuplicado: true, cruzadas: firmes.map(resumenDe),
      mensaje: 'Ya hay un acta ' + est + ' con estos equipos (' + lista(firmes) + '). ' + T.esperaClic
    };
  }
  if (cruzan.length === 1 && cruzan[0].estado === 'preparada' && mismoConjunto(mias, matriculasDe(cruzan[0]))) {
    return {
      caso: 'B', guardar: true, esperaClic: false, ofrecerAnular: [resumenDe(cruzan[0])], posibleDuplicado: false,
      mensaje: 'Hay otra acta Preparada con los mismos equipos (' + lista(cruzan) + '). ' + T.ofrecerAnular
    };
  }
  if (cruzan.length || sinLista.length) {
    const todas = [...cruzan, ...sinLista];
    const facturadas = todas.filter((r) => ESTADOS_FACTURADOS.includes(r.estado));
    return {
      caso: 'D', guardar: true, esperaClic: false, ofrecerAnular: todas.filter((r) => !facturadas.includes(r)).map(resumenDe), posibleDuplicado: true,
      cruzadas: facturadas.map(resumenDe),
      mensaje: 'Puede ser la misma acta que ' + lista(todas) + ' (' + T.posibleDuplicado + '): revíselo.'
    };
  }
  return { caso: 'E', guardar: true, esperaClic: false, ofrecerAnular: [], posibleDuplicado: false, mensaje: '' };
}

// ── La lista: un solo modelo para las v1 (UT) y las v2 (aliados) ────────────────────────────────────────────────
const aMs = (t) => {
  if (t == null) return null;
  if (typeof t === 'number') return t;
  if (typeof t.toMillis === 'function') return t.toMillis();
  if (t instanceof Date) return t.getTime();
  return null;
};
/**
 * Un acta leída de cualquiera de las dos colecciones, en el modelo común de la pantalla. Las v1 (UT, 99 §244) pasan su
 * total en pesos a centavos (× 100), su origen es «registro» y son solo de consulta aquí (su estado se cambia en su
 * pestaña).
 */
export function vistaActa(doc) {
  if (!doc || typeof doc !== 'object') return null;
  const v1 = doc.v === VERSION_ACTA || (doc.v == null && doc.generador === GENERADOR_ACTAS);
  const base = {
    id: doc.id || '',
    v: v1 ? VERSION_ACTA : VERSION_ACTA_ALIADO,
    coleccion: v1 ? 'ut' : 'aliados',
    generador: v1 ? GENERADOR_ACTAS : texto(doc.generador),
    contrato: texto(doc.contrato),
    tipo: texto(doc.tipo),
    periodo: texto(doc.periodo),
    servicioDesde: texto(doc.servicioDesde),
    servicioHasta: texto(doc.servicioHasta),
    fechaActa: texto(doc.fechaActa),
    nombre: texto(doc.nombre),
    equipos: Array.isArray(doc.equipos) ? doc.equipos : [],
    archivos: doc.archivos || {},
    estado: texto(doc.estado),
    estadoPor: doc.estadoPor || null,
    cargadoPor: doc.cargadoPor || null,
    estadoEnMs: doc.estadoEnMs != null ? doc.estadoEnMs : aMs(doc.estadoEn),
    cargadoEnMs: doc.cargadoEnMs != null ? doc.cargadoEnMs : aMs(doc.cargadoEn)
  };
  base.etiqueta = etiquetaAliado(base.generador);
  if (v1) {
    return {
      ...base,
      detalle: ETIQUETA_TIPO[doc.tipo] || '',
      departamento: texto(doc.departamento),
      zona: texto(doc.zona),
      totalCentavos: Number.isFinite(doc.total) ? Math.round(doc.total * 100) : 0,
      origen: 'registro',
      reemplazaA: '',
      soloConsulta: true
    };
  }
  return {
    ...base,
    detalle: texto(doc.detalle),
    departamento: '',
    zona: '',
    totalCentavos: Number.isSafeInteger(doc.totalCentavos) ? doc.totalCentavos : 0,
    origen: texto(doc.origen),
    reemplazaA: texto(doc.reemplazaA),
    soloConsulta: false
  };
}

/**
 * Los ids de las «posibles duplicadas»: dos vigentes del mismo aliado y tipo (en la UT, del mismo departamento) que
 * comparten una matrícula y se cruzan en el servicio, o del mismo mes con el mismo total cuando una no tiene lista.
 */
export function posiblesDuplicadas(vistas) {
  const v = (vistas || []).filter((a) => a && a.estado !== 'anulada');
  const out = new Set();
  for (let i = 0; i < v.length; i++) {
    for (let j = i + 1; j < v.length; j++) {
      const a = v[i]; const b = v[j];
      if (a.generador !== b.generador || a.tipo !== b.tipo) continue;
      if (a.coleccion === 'ut' && normalizar(a.departamento) !== normalizar(b.departamento)) continue;
      const ma = matriculasDe(a); const mb = matriculasDe(b);
      const cruce = ma.size && mb.size && comparten(ma, mb) && seCruzan(a, b);
      const sinLista = (!ma.size || !mb.size) && a.periodo === b.periodo && a.totalCentavos === b.totalCentavos;
      if (cruce || sinLista) { out.add(a.id); out.add(b.id); }
    }
  }
  return out;
}

/**
 * Las actas agrupadas por MES DEL SERVICIO, el más reciente primero: [{periodo, mes, aliados, facturado, preparado,
 * anuladas, actas}]. Cada aliado del mes: {generador, etiqueta, facturado, preparado, anuladas, posiblesDuplicados,
 * actas}. Todo en centavos: «facturado» suma las Enviadas y Aprobadas; «preparado», las Preparadas; las anuladas no
 * suman. Dentro del mes, los aliados en el orden de ALIADOS_ACTAS y sus actas por tipo, departamento y nombre.
 */
export function agruparPorMes(vistas) {
  const lista = (vistas || []).filter(Boolean);
  const dup = posiblesDuplicadas(lista);
  const orden = new Map(ALIADOS_ACTAS.map((a, i) => [a.id, i]));
  const meses = new Map();
  for (const a of lista) {
    const p = esPeriodo(a.periodo) ? a.periodo : '';
    let m = meses.get(p);
    if (!m) { m = { periodo: p, mes: textoMes(p) || 'Sin mes', aliados: new Map(), facturado: 0, preparado: 0, anuladas: 0, actas: [] }; meses.set(p, m); }
    let g = m.aliados.get(a.generador);
    if (!g) { g = { generador: a.generador, etiqueta: etiquetaAliado(a.generador), facturado: 0, preparado: 0, anuladas: 0, posiblesDuplicados: 0, actas: [] }; m.aliados.set(a.generador, g); }
    g.actas.push(a); m.actas.push(a);
    const c = Number.isSafeInteger(a.totalCentavos) ? a.totalCentavos : 0;
    if (a.estado === 'anulada') { g.anuladas++; m.anuladas++; } else if (ESTADOS_FACTURADOS.includes(a.estado)) { g.facturado += c; m.facturado += c; } else { g.preparado += c; m.preparado += c; }
    if (dup.has(a.id)) g.posiblesDuplicados++;
  }
  const porActa = (x, y) => cmp(x.tipo, y.tipo) || String(x.departamento || '').localeCompare(String(y.departamento || ''), 'es') || String(x.nombre).localeCompare(String(y.nombre), 'es');
  return [...meses.values()]
    .map((m) => ({
      ...m,
      aliados: [...m.aliados.values()].map((g) => ({ ...g, actas: g.actas.sort(porActa) })).sort((x, y) => (orden.get(x.generador) ?? 99) - (orden.get(y.generador) ?? 99)),
      posiblesDuplicados: m.actas.filter((a) => dup.has(a.id)).map((a) => a.id)
    }))
    .sort((a, b) => (b.periodo || '').localeCompare(a.periodo || ''));
}

/** «dd/mm–dd/mm» del servicio de un acta (para la tarjeta). */
export const textoServicio = (a) => (a && esIso(a.servicioDesde) ? fechaDMA(a.servicioDesde).slice(0, 5) + '–' + fechaDMA(a.servicioHasta).slice(0, 5) : '—');
