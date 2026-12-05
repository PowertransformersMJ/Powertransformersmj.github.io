// Facturación (99 §240): NINGÚN dato real de los generadores de actas puede quedar en el repo PÚBLICO. Quedan públicos
// solo (la misma lista y su porqué están en la cabecera de domain/facturacion_generadores.js): los números de contrato,
// los nombres de los contratistas, la razón social del contratante (CARIBEMAR / AFINIA), los nombres cortos de servicio
// de las tarjetas y la «firma» con que se reconoce el archivo, la geografía que es LÓGICA del programa (decisiones del
// Ingeniero), y los rótulos fijos de las plantillas y el vocabulario genérico del oficio con que el programa arma sus
// fórmulas (VOCABULARIO_COMUN, abajo).
//   · POR FORMA (siempre, también en CI): los archivos públicos del módulo no traen NIT, cédulas, valores con puntos de
//     miles, números largos, series de placa, plantillas o imágenes en base64, los datos del generador escritos, ni
//     (99 §240) códigos con forma de matrícula (T<n>-…/…-<letras>, también en minúsculas, pegados a «_» o con un guion de
//     más o de menos; desde r4 también las de puesta a tierra, el móvil con su subestación y «T-<letras><n>»; desde r5,
//     también pegadas a letras o cifras al final), fechas
//     (también aaaa-mm-dd, dd-mm-aaaa y dd.mm.aaaa) o periodos de actas (también «Abril-<año>», «abril/<año>»), ni
//     cantidades de filas de ejemplo (domain/facturacion_generadores.js: literalesPorForma). La fecha de las notas de SGM
//     (FECHAS_DE_NOTAS) se exceptúa solo en el CÓDIGO del módulo, nunca en los programas publicados (99 §240 r4).
//   · POR DATO (en el computador del Ingeniero, donde están los originales): se leen los 7 HTML originales del repo
//     local `generadores-actas-afinia` (o de SGM_FACTURACION_ORIGEN) y se sacan sus datos como lo hace la página. Se
//     buscan en TODO lo que git rastrea o vería (lo nuevo no ignorado) los datos PRIVADOS: los que el programa trae
//     escritos con tipo «privado» en marcas.json (nombres, cédulas, NIT, pedidos, valores, OT…), el firmante y el
//     representante del contrato y trozos de las plantillas e imágenes. En los archivos del MÓDULO se buscan además
//     TODOS los textos que el programa trae escritos con tipo «acta» (fechas, periodos, matrículas, alcances,
//     descripciones del catálogo con sus cantidades…) y los datos de NEGOCIO del bloque de datos (OT, series y TODAS las
//     matrículas de las listas de transformadores, precios, datos administrativos del contrato): SGM ya publica algunos por su cuenta en otros
//     módulos (p. ej. matrículas y subestaciones del parque, el contrato 4125000143 en Contratos) y eso no es de este
//     módulo. Además (99 §240, revisión r2), en los archivos del módulo: las DESCRIPCIONES del catálogo de los 7 (enteras
//     y su núcleo, lo que va antes del primer paréntesis) y los TROZOS de cada texto de tipo «acta» (2 o 3 palabras
//     significativas seguidas, las primeras palabras y, si es una sola palabra, esa palabra), sin tildes ni mayúsculas,
//     también partidos entre dos líneas de un comentario. Un trozo hecho SOLO de palabras de VOCABULARIO_COMUN (las
//     fórmulas con que el programa arma el alcance y el vocabulario del oficio) no es un dato. Si aparece uno, falla
//     diciendo el archivo y QUÉ dato es (nunca el valor). Sin los originales (en CI) esta parte se salta con un aviso; los
//     valores NO se guardan en ningún lado (ni huellas): salen del original.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join, sep } from 'node:path';
import { GENERADORES, rutasPublicadas, literalesPorForma } from '../assets/js/domain/facturacion_generadores.js';
import { extraerBloques, leerBloqueDatos, extraerDatosGenerador } from '../assets/js/domain/facturacion_carga.js';
import { leerTablaMarcas } from '../assets/js/domain/facturacion_marcas.js';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const git = (args) => execFileSync('git', ['-c', 'core.quotePath=false', ...args], { cwd: RAIZ, maxBuffer: 256 * 1024 * 1024 }).toString();

/** Los archivos PÚBLICOS del módulo (las pruebas usan datos inventados a propósito y no entran aquí). */
function archivosDelModulo() {
  const out = [];
  const recorrer = (d) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) recorrer(p); else out.push(p); } };
  recorrer(join(RAIZ, 'assets', 'facturacion'));
  recorrer(join(RAIZ, 'assets', 'js', 'ui', 'facturacion'));
  for (const f of ['assets/js/domain/facturacion_generadores.js', 'assets/js/domain/facturacion_carga.js', 'assets/js/domain/facturacion_marcas.js',
    'assets/js/domain/facturacion_recuerdo.js', 'assets/js/data/facturacion_generadores.js', 'assets/css/facturacion.css', 'pages/facturacion.html', 'pages/facturacion-generador.html',
    'scripts/facturacion-programa.mjs', 'scripts/facturacion-babel.mjs',
    // 99 §244: «Actas y pendientes · UT CIDET-CDM» (lo de ui/facturacion/ ya entra arriba).
    'assets/js/domain/facturacion_actas.js', 'assets/js/domain/facturacion_pendientes.js', 'assets/js/data/facturacion_actas.js',
    // 99 §244.8: «Descargar Excel» (la pantalla, ui/facturacion/actas_excel.js, ya entra arriba).
    'assets/js/domain/facturacion_actas_excel.js',
    // 99 §244.10: los pendientes sin ODT, sus zonas y catálogo, y su Excel (la pantalla, ui/facturacion/actas_excel_inventario.js,
    // ya entra arriba).
    'assets/js/domain/facturacion_zonas_ut.js', 'assets/js/domain/facturacion_pendientes_inventario.js',
    'assets/js/domain/facturacion_actas_excel_inventario.js',
    // 99 §245: «Actas por mes de los aliados» (la pantalla, la subida y la captura, en ui/facturacion/, ya entran arriba).
    'assets/js/domain/facturacion_actas_aliados.js', 'assets/js/domain/facturacion_actas_aliados_lector.js',
    'assets/js/data/facturacion_actas_aliados.js']) out.push(join(RAIZ, f));
  return out;
}

/**
 * ¿Es un programa publicado (o sus estilos o su tabla), que sale de un original? (99 §240 r4: ahí no vale ninguna
 * excepción de las notas de SGM; en el resto, el CÓDIGO del módulo, sí.)
 */
const esProgramaPublicado = (p) => p.startsWith(join(RAIZ, 'assets', 'facturacion') + sep);

describe('por FORMA: los archivos públicos del módulo', () => {
  test('ninguno trae algo con forma de dato privado', () => {
    const hallazgos = [];
    const archivos = archivosDelModulo();
    assert.ok(archivos.filter(esProgramaPublicado).length >= 21, 'los 7 programas, sus estilos y sus tablas, revisados sin excepciones');
    for (const p of archivos) {
      for (const x of literalesPorForma(readFileSync(p, 'utf8'), { codigoDelModulo: !esProgramaPublicado(p) })) hallazgos.push(`${p.slice(RAIZ.length + 1)}:${x.linea}:${x.columna} ${x.tipo} «${x.muestra}»`);
    }
    assert.deepEqual(hallazgos, []);
  });
  test('la revisión por forma sí ve una matrícula, una fecha y un periodo de acta (inventados) si alguien los escribe', () => {
    const tipos = literalesPorForma('// Ej. T9-Q/Q-ZZZ del 09/09/1999, periodo de septiembre de 1999').map((x) => x.tipo);
    assert.deepEqual([...new Set(tipos)].sort(), ['fecha', 'matrícula de transformador', 'periodo']);
    // 99 §240 r3: también «TR_» + matrícula, en minúsculas, con un guion de más o de menos, fechas ISO, con guiones o
    // puntos, y periodos con guion o «/».
    const r3 = literalesPorForma(['`TR_T9-Q/Q-ZZZ`', "'t9-q/q-zzz'", 'T9-Q-Q/Q-ZZZZ', 'T9Q/Q-ZZZ', "'1999-09-09'", '09-09-1999', '09.09.1999',
      'Septiembre-1999', 'septiembre/1999', 'marzo-1999'].join('\n')).map((x) => x.tipo);
    assert.deepEqual(r3, [...Array(4).fill('matrícula de transformador'), ...Array(3).fill('fecha'), ...Array(3).fill('periodo')]);
    // 99 §240 r4: las de puesta a tierra, el móvil con su subestación y «T-<letras><n>» (inventadas).
    const r4 = literalesPorForma(['TPT9-QQQ99.9', 'QQQQ9-ZZZ99,9', 'TPT9Q-Q/Q-ZZZ99,9', 'TRAFO-MOVIL QQQ 999/99.9/99.9', 'T-QQQ99'].join('\n')).map((x) => x.tipo);
    assert.deepEqual(r4, Array(5).fill('matrícula de transformador'));
    // 99 §240 r5: también pegadas a letras o cifras al final (inventadas).
    const r5 = literalesPorForma(['TPT9-QQQ99.9KV', 'T-QQQ99A', 'T9-Q/Q-ZZZKV', 'TRAFO-MOVIL QQQ 999/99KV'].join('\n')).map((x) => x.tipo);
    assert.deepEqual(r5, Array(4).fill('matrícula de transformador'));
  });
});

// ── POR DATO ───────────────────────────────────────────────────────────────────────────────────────────────────
function carpetaOriginales() {
  if (process.env.SGM_FACTURACION_ORIGEN) return process.env.SGM_FACTURACION_ORIGEN;
  let base = RAIZ;
  try { base = dirname(git(['rev-parse', '--path-format=absolute', '--git-common-dir']).trim()); } catch (_) { /* sin git */ }
  return resolve(base, '..', 'generadores-actas-afinia');
}
const ORIGEN = carpetaOriginales();
const HAY_ORIGINALES = GENERADORES.every((g) => existsSync(join(ORIGEN, g.archivo)));

/**
 * Lo que SGM ya publicaba ANTES de este módulo y coincide con un dato privado marcado en un programa (no es fuga del
 * módulo): la serie de placa de un transformador del grupo 3 que el CHANGELOG cita desde antes (la plantilla de TYS G3
 * la trae como ejemplo). Cada excepción: generador, clave de la marca y archivo exacto.
 */
const PREEXISTENTES = [{ gen: 'tys-g3', que: 'dato privado 10 del programa', ruta: 'CHANGELOG.md' }];

/**
 * La «matrícula» RESPALDO de la lista de transformadores no es un dato: es el TIPO de un trafo de respaldo (sin matrícula
 * propia), que los 7 programas usan como lógica (p. ej. en el ejemplo del campo de subestación).
 */
const MATRICULAS_LOGICA = ['RESPALDO'];

const sinTildes = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '');
const normal = (s) => sinTildes(s).toLowerCase().replace(/\s+/g, ' ');

/**
 * Los datos de un original: [{que, valor, alcance}] (el valor solo vive en memoria). Se dejan fuera los de una sola
 * palabra sin cifras (nombres de pila o claves internas: demasiado comunes para buscarlos en todo el repo).
 */
function datosPrivados(g) {
  const b = extraerBloques(readFileSync(join(ORIGEN, g.archivo), 'utf8'));
  const r = rutasPublicadas(g.id);
  const tabla = leerTablaMarcas(readFileSync(join(RAIZ, r.marcas), 'utf8'), g.id);
  const ex = extraerDatosGenerador(b, { programa: readFileSync(join(RAIZ, r.programa), 'utf8'), estilos: readFileSync(join(RAIZ, r.estilos), 'utf8'), tabla });
  assert.deepEqual([...ex.faltan, ...ex.choques], [], `${g.id}: el original y el programa publicado no cuadran`);
  assert.deepEqual(Object.keys(ex.extra).sort(), Object.keys(tabla.tipos).sort(), `${g.id}: cada dato con su tipo en marcas.json`);
  // Los privados, en TODO el repo; los textos de actas anteriores y del catálogo (TODOS los que se movieron), en el módulo.
  const out = Object.entries(ex.extra).map(([k, v]) => tabla.tipos[k] === 'acta'
    ? { que: `texto de acta ${k} del programa`, valor: v, alcance: 'modulo' }
    : { que: `dato privado ${k} del programa`, valor: v, alcance: 'repo' });
  const d = leerBloqueDatos(b.datos);
  const c = d.contrato || {};
  for (const k of ['nit', 'codigoProveedor', 'centroCosto', 'reservaPresupuestal', 'cuentaContable', 'pedido', 'comunicacion']) {
    if (typeof c[k] === 'string') out.push({ que: `contrato.${k}`, valor: c[k], alcance: 'modulo' });
  }
  if (typeof c.representanteLegal === 'string') out.push({ que: 'contrato.representanteLegal', valor: c.representanteLegal, alcance: 'repo' });
  if (c.firmanteContratista) {
    out.push({ que: 'contrato.firmanteContratista.nombre', valor: c.firmanteContratista.nombre, alcance: 'repo' });
    out.push({ que: 'contrato.firmanteContratista.cc', valor: c.firmanteContratista.cc, alcance: 'repo' });
  }
  for (const o of d.ots || []) {
    if (String(o.ot).replace(/\D/g, '').length >= 8) out.push({ que: 'OT de los transformadores', valor: String(o.ot), alcance: 'modulo' });
    if (String(o.sn || '').length >= 6) out.push({ que: 'serie de un transformador', valor: String(o.sn), alcance: 'modulo' });
  }
  // 99 §240 r3: TODAS las matrículas de las listas de transformadores (OT y, en Aceite, los de puesta a tierra), con o sin
  // cifras (tal cual, sin tildes ni mayúsculas, y también pegadas a «TR_»), salvo la palabra RESPALDO (MATRICULAS_LOGICA).
  for (const o of [...(d.ots || []), ...(d.tpts || [])]) {
    const m = typeof o.matricula === 'string' ? o.matricula.trim() : '';
    if (m.length >= 4 && !MATRICULAS_LOGICA.includes(m)) out.push({ que: 'matrícula de un transformador', valor: m, alcance: 'modulo', siempre: true });
  }
  for (const it of d.catalogo || []) {
    if (String(it.precio).replace(/\D/g, '').length >= 6) out.push({ que: 'precio del catálogo', valor: String(it.precio), alcance: 'modulo' });
  }
  // Un trozo del MEDIO de cada plantilla o imagen en base64 (si alguien sube la plantilla, aparece).
  const b64 = (v, que) => { if (typeof v === 'string' && v.length > 400) { const i = Math.floor(v.length / 2) & ~3; out.push({ que, valor: v.slice(i, i + 48), alcance: 'repo' }); } };
  for (const [k, v] of Object.entries(d)) b64(v, 'plantilla o imagen ' + k);
  if (d.membrete) for (const [k, v] of Object.entries(d.membrete)) b64(v, 'membrete.' + k);
  return out.filter((x) => typeof x.valor === 'string' && (x.siempre || (x.valor.length >= 5 && (/\d/.test(x.valor) || /\s/.test(x.valor.trim())))));
}

/** Lo que git rastrea o vería (nuevo y no ignorado), solo texto. */
function textosDelRepo() {
  const rutas = git(['ls-files', '-z', '--cached', '--others', '--exclude-standard']).split('\0').filter(Boolean);
  const out = [];
  for (const r of rutas) {
    let buf;
    try { buf = readFileSync(join(RAIZ, r)); } catch (_) { continue; }      // borrado en el árbol de trabajo
    if (buf.length > 16 * 1024 * 1024 || buf.subarray(0, 8000).includes(0)) continue;   // binario
    out.push({ ruta: r, texto: buf.toString('utf8') });
  }
  return out;
}

// ── Trozos de los textos de actas y descripciones del catálogo (99 §240, revisión r2) ─────────────────────────────
const STOP = new Set('de del la las los el en por con y o a al para sin un una su sus que se es lo le e x no si'.split(' '));
/**
 * Palabras genéricas del oficio que los programas usan como LÓGICA: las fórmulas del alcance («MANTENIMIENTO SOBRE
 * TRANSFORMADOR DE POTENCIA, ACCIONES CORRECTIVAS MAYORES …», «Traslado de transformador»), el nombre corto del servicio de
 * APPLUS en su tarjeta («Brigada de mantenimiento …»), nombres comunes del oficio («toma de muestra», «puesta a tierra»,
 * «físico-químico», «días calendario»; y, en Aceite, «mano de obra» y «material», que el programa calcula solo por
 * muestra) y la razón social del contratante (pública). Un trozo hecho SOLO de estas palabras no es un dato. Sumar una
 * palabra aquí es una DECISIÓN que se revisa: vocabulario del oficio, nunca un nombre, un lugar de un acta, una fecha, una
 * cifra ni una palabra propia de una descripción del catálogo. (Cada una hace falta: sin ella la prueba marca una fórmula
 * o un texto de la lógica del programa. 99 §240 r3: el objeto largo del contrato de APPLUS ya va como marca, así que
 * sus palabras salieron de la lista.)
 */
const VOCABULARIO_COMUN = new Set([
  'mantenimiento', 'sobre', 'transformador', 'transformadores', 'potencia', 'acciones', 'correctivas', 'mayor', 'mayores',
  'traslado', 'brigada', 'toma', 'muestra', 'puesta', 'tierra', 'fisico', 'quimico', 'dias', 'calendario', 'afinia',
  'mano', 'obra', 'material'
]);
/** Texto sin tildes ni mayúsculas, solo palabras (las marcas cuentan como un corte; «_» une, como en un nombre). */
const comoPalabras = (s) => ' ' + String(s).replace(/__SGM_DATO_\d{2,3}__/g, ' # ').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9_#]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
const significativa = (w) => w.length >= 4 && !STOP.has(w) && /[a-z]/.test(w);
/** Los trozos de un texto: 2 o 3 palabras significativas seguidas, las primeras palabras y, si es una sola, esa. */
function trozosDe(v) {
  const w = comoPalabras(v).trim().split(' ').filter(Boolean);
  const out = new Set();
  for (let i = 0; i < w.length; i++) {
    if (!significativa(w[i])) continue;
    let n = 1;
    for (let j = i + 1; j < w.length && n < 3 && j - i <= 5; j++) if (significativa(w[j])) { n++; out.add(w.slice(i, j + 1).join(' ')); }
  }
  let n = 0;
  for (let j = 0; j < w.length; j++) { if (significativa(w[j])) n++; if (n === 2) { out.add(w.slice(0, j + 1).join(' ')); break; } }
  if (w.length === 1 && w[0].length >= 6 && /[a-z]/.test(w[0])) out.add(w[0]);
  return [...out].filter((t) => t.split(' ').some((x) => significativa(x) && !VOCABULARIO_COMUN.has(x)));
}
/** Lo que se busca en el módulo por trozos: [{que, gen, trozos}] (los trozos solo viven en memoria). */
function trozosDelGenerador(g) {
  const b = extraerBloques(readFileSync(join(ORIGEN, g.archivo), 'utf8'));
  const r = rutasPublicadas(g.id);
  const tabla = leerTablaMarcas(readFileSync(join(RAIZ, r.marcas), 'utf8'), g.id);
  const ex = extraerDatosGenerador(b, { programa: readFileSync(join(RAIZ, r.programa), 'utf8'), estilos: readFileSync(join(RAIZ, r.estilos), 'utf8'), tabla });
  const out = [];
  for (const [k, v] of Object.entries(ex.extra)) if (tabla.tipos[k] === 'acta') out.push({ que: `un trozo del texto de acta ${k}`, gen: g.id, trozos: trozosDe(v) });
  for (const it of leerBloqueDatos(b.datos).catalogo || []) {
    const d = String(it.desc || '');
    const formas = [comoPalabras(d).trim(), comoPalabras(d.split('(')[0]).trim()].filter((x) => x.split(' ').length >= 2 && x.length >= 12);
    out.push({ que: `la descripción del ítem ${it.id} del catálogo`, gen: g.id, trozos: [...new Set(formas)] });
  }
  return out;
}

describe('por DATO: los datos privados de los 7 originales no están en el repo', () => {
  test('en ningún archivo que git rastrea o vería', { skip: HAY_ORIGINALES ? false : `sin los originales en ${ORIGEN} (normal en CI): solo corre la revisión por forma` }, () => {
    const buscados = [];
    for (const g of GENERADORES) for (const x of datosPrivados(g)) buscados.push({ ...x, gen: g.id });
    assert.ok(buscados.length >= 100, 'se esperaban muchos datos que buscar: ' + buscados.length);
    assert.ok(buscados.filter((x) => x.que.startsWith('texto de acta')).length >= 100, 'y todos los textos de actas que se movieron (99 §240)');
    assert.ok(buscados.filter((x) => x.que === 'matrícula de un transformador').length >= 1400, 'y TODAS las matrículas de las listas de transformadores de los 7 (99 §240 r3)');
    // Cada valor se busca tal cual y sin tildes/mayúsculas; los de cifras, también como solo cifras (≥ 8) entre no cifras.
    const porTexto = buscados.map((x) => ({ ...x, n: normal(x.valor), cifras: /[a-z]/i.test(x.valor) ? null : x.valor.replace(/\D/g, '') }));
    const hallazgos = new Set();
    for (const { ruta, texto } of textosDelRepo()) {
      const t = normal(texto);
      const conCifras = new Set(texto.match(/\d{8,}/g) || []);
      const delModulo = /facturacion/.test(ruta);
      for (const x of porTexto) {
        if (x.alcance === 'modulo' && !delModulo) continue;
        if (PREEXISTENTES.some((e) => e.gen === x.gen && e.que === x.que && e.ruta === ruta)) continue;
        if (texto.includes(x.valor) || t.includes(x.n) || (x.cifras && x.cifras.length >= 8 && conCifras.has(x.cifras))) {
          hallazgos.add(`${ruta}: ${x.que} (${x.gen})`);
        }
      }
    }
    assert.deepEqual([...hallazgos], [], 'datos reales de los generadores en el repo público');
  });
  test('99 §240: en los archivos del módulo, ni trozos de los textos de actas ni descripciones del catálogo (enteras o su núcleo)', { skip: HAY_ORIGINALES ? false : `sin los originales en ${ORIGEN} (normal en CI)` }, () => {
    const buscados = GENERADORES.flatMap(trozosDelGenerador);
    assert.ok(buscados.filter((x) => x.que.startsWith('la descripción')).length >= 100, 'las descripciones de los 7 catálogos');
    assert.ok(buscados.reduce((n, x) => n + x.trozos.length, 0) >= 500, 'muchos trozos que buscar');
    const textos = archivosDelModulo().map((p) => ({ ruta: p.slice(RAIZ.length + 1), t: comoPalabras(readFileSync(p, 'utf8')) }));
    const hallazgos = new Set();
    for (const x of buscados) for (const tr of x.trozos) for (const { ruta, t } of textos) if (t.includes(' ' + tr + ' ')) hallazgos.add(`${ruta}: ${x.que} (${x.gen})`);
    assert.deepEqual([...hallazgos], [], 'trozos de textos de actas o del catálogo en el módulo público');
  });
  test('99 §240: la búsqueda por trozos sí ve un trozo partido entre dos líneas de un comentario (inventado)', () => {
    const t = comoPalabras('// la fila de ejemplo dice «Lavado\n// Ficticio Especial» y sigue');
    assert.ok(trozosDe('Lavado Ficticio Especial de Prueba').some((tr) => t.includes(' ' + tr + ' ')));
    assert.deepEqual(trozosDe('MANTENIMIENTO SOBRE TRANSFORMADOR DE POTENCIA, ACCIONES CORRECTIVAS MAYORES'), [], 'una fórmula del programa no es un dato');
  });
});
