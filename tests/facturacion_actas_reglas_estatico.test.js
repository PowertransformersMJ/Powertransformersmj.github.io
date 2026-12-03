// Facturación · Actas registradas de la UT CIDET-CDM (99 §244, 1.ª revisión) · revisión ESTÁTICA del bloque de reglas
// «Facturación · Actas» en firestore.rules: el PRESUPUESTO de lecturas de documentos (get/exists/getAfter/existsAfter),
// ≤ 10 por operación y ≤ 20 por lote (firebase.google.com/docs/firestore/security/rules-conditions, «Access call limits»).
// Al estilo de tests/odt_afinia_reglas_estatico.test.js: se cuenta en el PEOR caso (se expanden las funciones del bloque
// y las globales, todas las ramas, cada llamada distinta por su texto, sin suponer que get y exists del mismo documento
// se juntan) y el contador se verifica con mutaciones (L-144). Este bloque usa `let` dentro de sus funciones
// (facActaMeta, facActaParte): el lector los sustituye en el `return`, así cada parte del lote tiene SU ruta.
// El lote más grande que la página puede escribir: la meta + 4 partes del Word + 4 del Excel (TOPES_ACTA.partesPorArchivo).
// En el emulador, ese mismo lote se prueba en tests-rules/facturacion_actas.rules.test.js («el lote MÁXIMO»).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { TOPES_ACTA } from '../assets/js/domain/facturacion_actas.js';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REGLAS = readFileSync(resolve(RAIZ, 'firestore.rules'), 'utf8');
const INICIO = '// Facturación · Actas registradas de la UT CIDET-CDM';
const FIN = '// Facturación · generadores de actas';

function bloqueDe(texto) {
  const i = texto.indexOf(INICIO);
  const j = texto.indexOf(FIN, i);
  assert.ok(i > 0 && j > i, 'no encontré el bloque «Facturación · Actas» en firestore.rules');
  return texto.slice(i, j);
}
/** Sin comentarios de línea (en firestore.rules ninguna cadena lleva «//»). */
const sinComentarios = (t) => t.replace(/\/\/.*$/gm, '');

/* ── un lector mínimo del lenguaje de reglas (el de tests/odt_afinia_reglas_estatico.test.js, con `let`) ─────────── */
/** Índice del cierre que balancea la apertura en `i`, saltando cadenas '…'. */
function cierre(t, i, abre, cierra) {
  let prof = 0;
  for (let k = i; k < t.length; k++) {
    const c = t[k];
    if (c === "'") { k++; while (k < t.length && t[k] !== "'") { if (t[k] === '\\') k++; k++; } continue; }
    if (c === abre) prof++;
    else if (c === cierra && --prof === 0) return k;
  }
  throw new Error('sin cierre desde ' + t.slice(i, i + 40));
}
/** Parte en trozos de primer nivel por `sep` (fuera de paréntesis, corchetes, llaves y cadenas). */
function partir(t, sep) {
  const out = []; let prof = 0; let ini = 0;
  for (let k = 0; k < t.length; k++) {
    const c = t[k];
    if (c === "'") { k++; while (k < t.length && t[k] !== "'") { if (t[k] === '\\') k++; k++; } continue; }
    if ('([{'.includes(c)) prof++;
    else if (')]}'.includes(c)) prof--;
    else if (c === sep && prof === 0) { out.push(t.slice(ini, k).trim()); ini = k + 1; }
  }
  if (t.slice(ini).trim()) out.push(t.slice(ini).trim());
  return out;
}
/** Reemplaza identificadores sueltos (no propiedades, no dentro de cadenas) según `mapa`. */
function sustituir(t, mapa) {
  if (!Object.keys(mapa).length) return t;
  let out = ''; let k = 0;
  while (k < t.length) {
    const c = t[k];
    if (c === "'") { let f = k + 1; while (f < t.length && t[f] !== "'") { if (t[f] === '\\') f++; f++; } out += t.slice(k, f + 1); k = f + 1; continue; }
    const m = /^[A-Za-z_]\w*/.exec(t.slice(k));
    if (m && !/[\w.$]/.test(t[k - 1] || '')) {
      out += Object.hasOwn(mapa, m[0]) ? '(' + mapa[m[0]] + ')' : m[0];
      k += m[0].length; continue;
    }
    if (m) { out += m[0]; k += m[0].length; continue; }
    out += c; k++;
  }
  return out;
}
/**
 * El cuerpo de una función de reglas como UNA expresión: los `let` se sustituyen (en orden) en el `return`; los valores
 * de los `let` también se cuentan (por si uno no se usara en el return: el contador no supone que no se evalúa).
 */
function expresionDe(cuerpo) {
  const lets = {}; let ret = '';
  for (const s of partir(cuerpo, ';')) {
    const m = /^let\s+(\w+)\s*=\s*([\s\S]+)$/.exec(s);
    if (m) lets[m[1]] = sustituir(m[2], lets);
    else if (/^return\b/.test(s)) ret = sustituir(s.replace(/^return\s*/, ''), lets);
  }
  return [ret, ...Object.values(lets)].join(' && ');
}
/** Todas las funciones del archivo: nombre → { params, cuerpo } (cuerpo ya como expresión). */
function funcionesDe(texto) {
  const t = sinComentarios(texto); const mapa = new Map();
  const re = /function\s+(\w+)\s*\(([^)]*)\)\s*\{/g; let m;
  while ((m = re.exec(t))) {
    const ab = re.lastIndex - 1; const ce = cierre(t, ab, '{', '}');
    mapa.set(m[1], { params: m[2].split(',').map((s) => s.trim()).filter(Boolean), cuerpo: expresionDe(t.slice(ab + 1, ce)) });
  }
  return mapa;
}
const ACCESO = new Set(['get', 'exists', 'getAfter', 'existsAfter']);
const norm = (s) => s.replace(/\s+/g, '');
/** Llamadas de acceso a documentos que puede hacer `expr` (peor caso, todas las ramas), como claves de texto. */
function llamadas(expr, fns, prof = 0) {
  assert.ok(prof < 40, 'recursión demasiado profunda');
  const out = new Set();
  const t = expr;
  for (let k = 0; k < t.length; k++) {
    const c = t[k];
    if (c === "'") { k++; while (k < t.length && t[k] !== "'") { if (t[k] === '\\') k++; k++; } continue; }
    const m = /^([A-Za-z_]\w*)\s*\(/.exec(t.slice(k));
    if (!m || /[\w.$]/.test(t[k - 1] || '')) { if (m) k += m[1].length - 1; continue; }
    const ab = k + m[0].length - 1; const ce = cierre(t, ab, '(', ')');
    const args = partir(t.slice(ab + 1, ce), ',');
    const nombre = m[1];
    if (ACCESO.has(nombre)) out.add(nombre + '(' + norm(args[0]) + ')');
    if (fns.has(nombre)) {
      const f = fns.get(nombre);
      const mapa = Object.fromEntries(f.params.map((p, i) => [p, args[i]]));
      for (const x of llamadas(sustituir(f.cuerpo, mapa), fns, prof + 1)) out.add(x);
    }
    for (const a of args) for (const x of llamadas(a, fns, prof + 1)) out.add(x);
    k = ce;
  }
  return out;
}
/** Los `allow` del bloque: [{ ops, expr }]. */
const allowsDe = (bloque) => [...sinComentarios(bloque).matchAll(/allow\s+([\w, ]+):\s*if\s+([\s\S]*?);/g)].map((m) => ({ ops: m[1].trim(), expr: m[2].trim() }));
/** Une las llamadas de las operaciones de un lote; cada operación con sus variables de ruta fijadas. */
function llamadasDelLote(ops, fns, allows) {
  const total = new Set();
  for (const [expr, vars] of ops) {
    assert.ok(allows.some((a) => norm(a.expr) === norm(expr)), 'no está en el bloque: allow … if ' + expr);
    for (const x of llamadas(sustituir(expr, vars || {}), fns)) total.add(x);
  }
  return total;
}

const BLOQUE = bloqueDe(REGLAS);
const FNS = funcionesDe(REGLAS);
const ALLOWS = allowsDe(BLOQUE);
const META = 'facAdmin() && facActaMeta(id)';
const PARTE = 'facAdmin() && facActaParte(id, p)';
const PARTES = TOPES_ACTA.partesPorArchivo;
/** El lote MÁXIMO que arma la página: la meta y, de cada archivo, sus partes 0…(tope − 1). */
const loteMaximo = (parte = PARTE) => [[META], ...['docx', 'xlsx'].flatMap((t) => Array.from({ length: PARTES }, (_, k) => [parte, { p: `'${t}-${k}'` }]))];
const LOTE_MAXIMO = 15;

describe('presupuesto de lecturas de documentos del bloque «Facturación · Actas» (peor caso)', () => {
  test('se encontraron el bloque, sus reglas y sus funciones; el contador lee bien la base de sesión y los `let`', () => {
    assert.equal(ALLOWS.length, 8, 'allows: ' + ALLOWS.map((a) => a.ops).join(' | '));
    for (const n of ['facAdmin', 'facActaRuta', 'facActaParteRuta', 'facActaQuien', 'facActaMeta', 'facActaParte', 'facActaArchivo', 'facActaEquipo']) assert.ok(FNS.has(n), n);
    assert.equal(PARTES, 4, 'el tope de partes por archivo cambió: revise el lote máximo');
    // La base de sesión y rol (facAdmin): el perfil (exists + get) y /admins del arranque.
    assert.deepEqual([...llamadas('facAdmin()', FNS)].sort(), [
      'exists(/databases/$(database)/documents/admins/$(request.auth.uid))',
      'exists(/databases/$(database)/documents/usuarios/$(request.auth.uid))',
      'get(/databases/$(database)/documents/usuarios/$(request.auth.uid))'
    ]);
    // Los `let` de facActaParte se resuelven: dos partes distintas leen su parte ANTERIOR por rutas distintas.
    const a = llamadas(sustituir(PARTE, { p: "'docx-1'" }), FNS); const b = llamadas(sustituir(PARTE, { p: "'docx-2'" }), FNS);
    assert.ok([...a].some((x) => x.startsWith('existsAfter(') && x.includes("'docx-1'")), [...a].join(' | '));
    assert.notDeepEqual([...a].sort(), [...b].sort());
  });

  test('cada operación lee como máximo 10 (llamadas distintas por su texto)', () => {
    for (const a of ALLOWS) {
      const n = llamadas(a.expr, FNS).size;
      assert.ok(n <= 10, `«allow ${a.ops}: if ${a.expr.slice(0, 70)}» lee ${n}: ${[...llamadas(a.expr, FNS)].join(' | ')}`);
    }
  });

  test('las operaciones cuestan lo que dice el diseño: leer, listar y cambiar el estado 3; crear la meta 5; crear una parte 6', () => {
    const cuesta = (e) => llamadas(e, FNS).size;
    const de = (ops) => ALLOWS.filter((a) => a.ops === ops).map((a) => a.expr);
    assert.deepEqual(de('get').map(cuesta), [3, 3], 'get de la meta y de una parte');
    assert.deepEqual(de('list').map(cuesta), [3]);
    assert.deepEqual(de('update').map(cuesta), [3], 'el cambio de estado solo lee el perfil');
    assert.equal(cuesta(META), 5, 'la meta: base + existsAfter de la última parte de cada archivo');
    assert.equal(cuesta(PARTE), 6, 'una parte: base + getAfter y exists de la meta + existsAfter de la anterior');
    assert.deepEqual(de('delete').concat(de('list, update, delete')), ['false', 'false']);
  });

  test(`el lote MÁXIMO (meta + ${PARTES} partes del Word + ${PARTES} del Excel): ≤ 20 en total (hoy ${LOTE_MAXIMO})`, () => {
    const t = llamadasDelLote(loteMaximo(), FNS, ALLOWS);
    assert.ok(t.size <= 20, `${t.size} → ${[...t].join(' | ')}`);
    assert.equal(t.size, LOTE_MAXIMO, [...t].join(' | '));
  });

  test('mutación (L-144): con lecturas de más el contador SÍ pasa los topes', () => {
    // Una lectura por parte que dependa de SU nombre: 8 más en el lote máximo → 23 > 20.
    const anclaParte = "&& (k == 0 || existsAfter(facActaParteRuta(id, tipo + '-' + string(k - 1))));";
    const mut1 = REGLAS.replace(anclaParte, anclaParte.slice(0, -1) + " && !exists(facActaParteRuta(id, p + '-sombra'));");
    assert.notEqual(mut1, REGLAS, 'la mutación 1 no encontró su ancla');
    const t1 = llamadasDelLote(loteMaximo(), funcionesDe(mut1), allowsDe(bloqueDe(mut1)));
    assert.equal(t1.size, LOTE_MAXIMO + 2 * PARTES);
    assert.ok(t1.size > 20);
    // Seis lecturas nuevas en la meta: 11 > 10.
    const anclaMeta = "&& existsAfter(facActaParteRuta(id, 'xlsx-' + string(d.archivos.xlsx.partes - 1)));";
    const extra = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'].map((x) => `!exists(facActaRuta('${x}'))`).join(' && ');
    const mut2 = REGLAS.replace(anclaMeta, anclaMeta.slice(0, -1) + ' && ' + extra + ';');
    assert.notEqual(mut2, REGLAS, 'la mutación 2 no encontró su ancla');
    assert.equal(llamadas(META, funcionesDe(mut2)).size, 11);
    // Una lectura escondida en un `let` (sin usarse en el return) también se cuenta.
    const mut3 = REGLAS.replace('      let arch = getAfter(facActaRuta(id)).data.archivos[tipo];',
      '      let arch = getAfter(facActaRuta(id)).data.archivos[tipo];\n      let oculta = get(facActaRuta(p + \'-oculta\'));');
    assert.notEqual(mut3, REGLAS, 'la mutación 3 no encontró su ancla');
    assert.equal(llamadas(sustituir(PARTE, { p: "'docx-0'" }), funcionesDe(mut3)).size, 7);
  });
});
