// Facturación · Actas por mes de los aliados (99 §245) · revisión ESTÁTICA del bloque de reglas «Facturación · Actas por
// mes de los aliados» en firestore.rules: el PRESUPUESTO de lecturas de documentos (get/exists/getAfter/existsAfter),
// ≤ 10 por operación y ≤ 20 por lote (firebase.google.com/docs/firestore/security/rules-conditions, «Access call
// limits»), y que el bloque NUEVO no toque ni repita las anclas del bloque §244 (sus pruebas lo leen por texto).
// El contador es un CLON del de tests/facturacion_actas_reglas_estatico.test.js (99 §244; ese archivo registra sus
// pruebas al importarlo, así que no se puede importar): se cuenta en el PEOR caso (se expanden las funciones del bloque,
// las de §244 que este reutiliza y las globales, todas las ramas, cada llamada distinta por su texto) y se verifica con
// mutaciones (L-144). El lote más grande que la página puede escribir: la meta + 4 partes del Word + 4 del Excel + el
// paso a Anulada de la que reemplaza (solo si él lo eligió). En el emulador, ese mismo lote se prueba en
// tests-rules/facturacion_actas_aliados.rules.test.js («el lote MÁXIMO»).
// Las otras partes de la revisión estática de 99 §245 van en sus propios describe: los 7 PROGRAMAS publicados compilados
// con el MISMO Babel 7.25.0 de la página (scripts/facturacion-babel.mjs, con su huella SRI; en CI falla, no se salta) —
// downloadBlob, generateDocx y generateXLSX en el nivel superior y solo LLAMADAS, nunca pasadas como valor: así la captura
// las puede envolver—, la PÁGINA (tercera pestaña, carga perezosa, filtro de la UT) y las pantallas nuevas.
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { TOPES_ALIADO } from '../assets/js/domain/facturacion_actas_aliados.js';
import { GENERADORES, rutasPublicadas } from '../assets/js/domain/facturacion_generadores.js';
import { cargarBabel } from '../scripts/facturacion-babel.mjs';
import { ventanaInicial, textoSumas, MESES_VENTANA } from '../assets/js/ui/facturacion/actas_por_mes.js';
import { centavosDeTexto, textoDeCentavos, nombreNeutro, actaGuardable, anularDe, avisosDelLote } from '../assets/js/ui/facturacion/actas_subida.js';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REGLAS = readFileSync(resolve(RAIZ, 'firestore.rules'), 'utf8');
const INICIO = '// Facturación · Actas por mes de los aliados';
const FIN = '// Facturación · Actas registradas de la UT CIDET-CDM';

function bloqueDe(texto) {
  const i = texto.indexOf(INICIO);
  const j = texto.indexOf(FIN, i);
  assert.ok(i > 0 && j > i, 'no encontré el bloque «Actas por mes de los aliados» (antes del de §244) en firestore.rules');
  return texto.slice(i, j);
}
/** Sin comentarios de línea (en firestore.rules ninguna cadena lleva «//»). */
const sinComentarios = (t) => t.replace(/\/\/.*$/gm, '');

/* ── el lector mínimo del lenguaje de reglas (clon del de tests/facturacion_actas_reglas_estatico.test.js) ────────── */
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
function expresionDe(cuerpo) {
  const lets = {}; let ret = '';
  for (const s of partir(cuerpo, ';')) {
    const m = /^let\s+(\w+)\s*=\s*([\s\S]+)$/.exec(s);
    if (m) lets[m[1]] = sustituir(m[2], lets);
    else if (/^return\b/.test(s)) ret = sustituir(s.replace(/^return\s*/, ''), lets);
  }
  return [ret, ...Object.values(lets)].join(' && ');
}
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
const allowsDe = (bloque) => [...sinComentarios(bloque).matchAll(/allow\s+([\w, ]+):\s*if\s+([\s\S]*?);/g)].map((m) => ({ ops: m[1].trim(), expr: m[2].trim() }));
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
const META = 'facAdmin() && facAliMeta(id)';
const PARTE = 'facAdmin() && facAliParte(id, p)';
const ANULAR = ALLOWS.find((a) => a.ops === 'update').expr;
const PARTES = TOPES_ALIADO.partesPorArchivo;
/** El lote MÁXIMO: la meta, de cada archivo sus partes 0…(tope − 1) y el paso a Anulada de la que reemplaza. */
const loteMaximo = (parte = PARTE) => [[META], ...['docx', 'xlsx'].flatMap((t) => Array.from({ length: PARTES }, (_, k) => [parte, { p: `'${t}-${k}'` }])), [ANULAR, { id: "'reemplazada'" }]];
const LOTE_MAXIMO = 16;

describe('99 §245 · presupuesto de lecturas de documentos del bloque «Actas por mes de los aliados» (peor caso)', () => {
  test('se encontraron el bloque, sus reglas y sus funciones (las suyas y las de §244 que reutiliza)', () => {
    assert.equal(ALLOWS.length, 8, 'allows: ' + ALLOWS.map((a) => a.ops).join(' | '));
    for (const n of ['facAdmin', 'facAliRuta', 'facAliParteRuta', 'facAliMeta', 'facAliParte', 'facAliEquipo', 'facAliAnuladaAqui', 'facAliEstado', 'facAliEnlace',
      'facActaQuien', 'facActaFecha', 'facActaArchivo']) assert.ok(FNS.has(n), n);
    assert.equal(PARTES, 4, 'el tope de partes por archivo cambió: revise el lote máximo');
    assert.deepEqual([...llamadas('facAdmin()', FNS)].sort(), [
      'exists(/databases/$(database)/documents/admins/$(request.auth.uid))',
      'exists(/databases/$(database)/documents/usuarios/$(request.auth.uid))',
      'get(/databases/$(database)/documents/usuarios/$(request.auth.uid))'
    ]);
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

  test('las operaciones cuestan lo que dice el diseño: leer y listar 3; cambiar el estado o el «reemplaza a» 4; crear la meta 6; crear una parte 6', () => {
    const cuesta = (e) => llamadas(e, FNS).size;
    const de = (ops) => ALLOWS.filter((a) => a.ops === ops).map((a) => a.expr);
    assert.deepEqual(de('get').map(cuesta), [3, 3], 'get de la meta y de una parte');
    assert.deepEqual(de('list').map(cuesta), [3]);
    // El cambio de estado lee el perfil; el «reemplaza a» de después (respuesta 11.2), también la anterior en el lote.
    assert.deepEqual(de('update').map(cuesta), [4], 'el perfil + getAfter de la que se anula en el lote');
    assert.equal(cuesta(META), 6, 'la meta: base + existsAfter de la última parte de cada archivo + getAfter de la que reemplaza');
    assert.ok(cuesta(META) <= 6, 'la meta lee ≤ 6');
    assert.equal(cuesta(PARTE), 6, 'una parte: base + getAfter y exists de la meta + existsAfter de la anterior');
    assert.deepEqual(de('delete').concat(de('list, update, delete')), ['false', 'false']);
  });

  test(`el lote MÁXIMO (meta + ${PARTES} partes del Word + ${PARTES} del Excel + la anulación): ≤ 17 y ≤ 20 en total (hoy ${LOTE_MAXIMO})`, () => {
    const t = llamadasDelLote(loteMaximo(), FNS, ALLOWS);
    assert.ok(t.size <= 17, `${t.size} → ${[...t].join(' | ')}`);
    assert.ok(t.size <= 20);
    assert.equal(t.size, LOTE_MAXIMO, [...t].join(' | '));
  });
  test('el lote de [Anular «X»] del panel (respuesta 11.2): la anterior a Anulada + el «reemplaza a» de la nueva: ≤ 5', () => {
    const t = llamadasDelLote([[ANULAR, { id: "'anterior'" }], [ANULAR, { id: "'nueva'" }]], FNS, ALLOWS);
    assert.ok(t.size <= 5, `${t.size} → ${[...t].join(' | ')}`);
  });

  test('mutación (L-144): con lecturas de más el contador SÍ pasa los topes', () => {
    const anclaParte = "&& (k == 0 || existsAfter(facAliParteRuta(id, tipo + '-' + string(k - 1))));";
    const mut1 = REGLAS.replace(anclaParte, anclaParte.slice(0, -1) + " && !exists(facAliParteRuta(id, p + '-sombra'));");
    assert.notEqual(mut1, REGLAS, 'la mutación 1 no encontró su ancla');
    const t1 = llamadasDelLote(loteMaximo(), funcionesDe(mut1), allowsDe(bloqueDe(mut1)));
    assert.equal(t1.size, LOTE_MAXIMO + 2 * PARTES);
    assert.ok(t1.size > 20);
    const anclaMeta = '&& facAliAnuladaAqui(getAfter(facAliRuta(d.reemplazaA)).data, d.generador)));';
    const extra = ['m1', 'm2', 'm3', 'm4', 'm5'].map((x) => `!exists(facAliRuta('${x}'))`).join(' && ');
    const mut2 = REGLAS.replace(anclaMeta, anclaMeta.slice(0, -1) + ' && ' + extra + ';');
    assert.notEqual(mut2, REGLAS, 'la mutación 2 no encontró su ancla');
    assert.equal(llamadas(META, funcionesDe(mut2)).size, 11);
    const mut3 = REGLAS.replace('      let arch = getAfter(facAliRuta(id)).data.archivos[tipo];',
      '      let arch = getAfter(facAliRuta(id)).data.archivos[tipo];\n      let oculta = get(facAliRuta(p + \'-oculta\'));');
    assert.notEqual(mut3, REGLAS, 'la mutación 3 no encontró su ancla');
    assert.equal(llamadas(sustituir(PARTE, { p: "'docx-0'" }), funcionesDe(mut3)).size, 7);
  });
});

describe('99 §245 · el bloque nuevo y el de §244 no se pisan', () => {
  const sc = sinComentarios(BLOQUE);
  test('va ANTES del bloque §244 y después del de SCADA; el bloque §244 sigue entre su cabecera y la de los generadores', () => {
    const i245 = REGLAS.indexOf(INICIO); const i244 = REGLAS.indexOf(FIN); const iGen = REGLAS.indexOf('// Facturación · generadores de actas');
    assert.ok(REGLAS.indexOf('match /scada_homologacion_registro/{id}') < i245 && i245 < i244 && i244 < iGen);
    assert.match(BLOQUE, /99 §245/);
    assert.doesNotMatch(sc, /allow (read|write)/);
    assert.equal((REGLAS.match(/match \/facturacion_actas_aliados\/\{id\}/g) || []).length, 1);
    // La expresión de tests/facturacion_actas.test.js (§244) sigue encontrando UN solo match de su colección.
    assert.equal((REGLAS.match(/match \/facturacion_actas\/\{id\}/g) || []).length, 1);
  });
  test('el bloque nuevo NO contiene las anclas de las pruebas de §244 (cada una sigue apareciendo UNA vez en el archivo)', () => {
    const anclas = [
      "&& existsAfter(facActaParteRuta(id, 'xlsx-' + string(d.archivos.xlsx.partes - 1)));",
      "&& (k == 0 || existsAfter(facActaParteRuta(id, tipo + '-' + string(k - 1))));",
      '    function facActaRuta(id)',
      '      let arch = getAfter(facActaRuta(id)).data.archivos[tipo];',
      '// Facturación · Actas registradas de la UT CIDET-CDM',
      '// Facturación · generadores'
    ];
    for (const a of anclas) {
      assert.equal(BLOQUE.split(a).length, 1, 'el bloque nuevo repite el ancla de §244 «' + a + '»');
      assert.equal(REGLAS.split(a).length, 2, 'el ancla de §244 «' + a + '» ya no aparece una sola vez');
    }
    // Y no redefine ninguna función de §244 ni de los generadores (reutiliza las suyas).
    for (const f of ['facAdmin', 'facHex', 'facActaFecha', 'facActaQuien', 'facActaArchivo', 'facActaEquipo', 'facActaMeta', 'facActaParte']) {
      assert.equal((REGLAS.match(new RegExp('function ' + f + '\\(', 'g')) || []).length, 1, f);
      assert.doesNotMatch(sc, new RegExp('function ' + f + '\\('), f);
    }
  });
  test('nada se borra ni se reescribe: la meta solo cambia el estado; las partes nunca cambian ni se listan', () => {
    assert.match(sc, /affectedKeys\(\)\.hasOnly\(\['estado', 'estadoEn', 'estadoPor'\]\)/);
    assert.match(sc, /allow delete: if false;/);
    assert.match(sc, /allow list, update, delete: if false;/);
    assert.match(sc, /!exists\(facAliRuta\(id\)\)/, 'una parte solo en el lote que crea la meta');
    assert.match(sc, /'504B0304'/, 'la firma ZIP en la primera parte');
  });
});

describe('99 §245 · el repositorio (data/facturacion_actas_aliados.js) lee del SERVIDOR, con limit, y escribe en UN lote', () => {
  const data = readFileSync(resolve(RAIZ, 'assets/js/data/facturacion_actas_aliados.js'), 'utf8');
  const codigo = data.replace(/^\s*(\/\/|\*|\/\*).*$/gm, '');
  test('sin conexión falla (nunca una lista vacía que no sabe): getDocsFromServer/getDocFromServer; toda consulta lleva limit', () => {
    assert.match(codigo, /getDocsFromServer/);
    assert.match(codigo, /getDocFromServer/);
    const consultas = codigo.match(/F\.query\([^;]*\)/g) || [];
    assert.ok(consultas.length >= 2, 'listarMeses y la huella de la UT');
    for (const q of consultas) assert.match(q, /F\.limit\(/, q);
  });
  test('nada de Storage, enlaces de descarga ni escuchas en vivo; cada guardado es UN lote (meta, partes y la anulación elegida)', () => {
    assert.doesNotMatch(codigo, /onSnapshot|getDownloadURL|firebase-storage|getStorage|innerHTML/);
    assert.equal((codigo.match(/F\.writeBatch\(/g) || []).length, 3, 'guardar, guardarUt y anularAnterior');
    assert.equal((codigo.match(/lote\.commit\(\)/g) || []).length, 3);
    assert.doesNotMatch(codigo, /deleteDoc|\.delete\(/, 'nada se borra');
    // La anulación solo si él la eligió: el lote la agrega SOLO con `anular` (respuesta 11.2 del Ingeniero).
    assert.equal((codigo.match(/if \(anular\) lote\.update\(/g) || []).length, 2);
    // [Anular «X»] del panel: la anterior a Anulada y, si la nueva todavía no reemplaza a ninguna, su «reemplaza a».
    assert.match(codigo, /async anularAnterior\(\{ nueva, anterior \}\)/);
    assert.match(codigo, /if \(enlazar\) lote\.update\(F\.doc\(d, COL_ACTAS_ALIADOS, nueva\.id\), \{ reemplazaA: anterior\.id \}\);/);
    assert.doesNotMatch(codigo, /deshacer|reemplazadaPor/, 'sin código muerto (1.ª revisión de 99 §245)');
  });
});

// ── Los 7 programas: lo que la captura envuelve (99 §245, punto 4.2) ───────────────────────────────────────────────
let babel = null;
let sinBabel = '';
before(async () => { try { babel = await cargarBabel(); } catch (e) { sinBabel = e.message; } });
const conBabel = (t) => {
  if (babel) return true;
  if (process.env.CI) assert.fail('En CI hace falta Babel 7.25.0 para compilar los programas: ' + sinBabel);
  t.skip('sin Babel 7.25.0 (' + sinBabel + '): fuera de CI se salta');
  return false;
};
/** Recorre un árbol de Babel: f(nodo, padre, clave). */
function recorrer(n, padre, clave, f) {
  if (!n || typeof n.type !== 'string') return;
  f(n, padre, clave);
  for (const k of Object.keys(n)) {
    if (k === 'loc' || k === 'extra' || /Comments$/.test(k)) continue;
    const v = n[k];
    if (Array.isArray(v)) { for (const x of v) if (x && typeof x.type === 'string') recorrer(x, n, k, f); } else if (v && typeof v.type === 'string') recorrer(v, n, k, f);
  }
}
/** Un uso permitido: llamarla, o el nombre en su propia declaración (o el de una propiedad, que no es la función). */
const usoPermitido = (padre, clave) => (padre.type === 'CallExpression' && clave === 'callee')
  || ((padre.type === 'FunctionDeclaration' || padre.type === 'FunctionExpression') && clave === 'id')
  || (padre.type === 'VariableDeclarator' && clave === 'id')
  || (padre.type === 'MemberExpression' && clave === 'property' && !padre.computed)
  || ((padre.type === 'ObjectProperty' || padre.type === 'ObjectMethod') && clave === 'key' && !padre.computed);

describe('99 §245 · los 7 programas publicados, compilados como en la página (Babel 7.25.0, presets react y env)', () => {
  for (const g of GENERADORES) {
    const nombres = g.id === 'aceite-cidet-cdm' ? ['downloadBlob'] : ['downloadBlob', 'generateDocx', 'generateXLSX'];
    test(g.id + ': ' + nombres.join(', ') + ' quedan en el NIVEL SUPERIOR (propiedades de window) y solo se LLAMAN', (t) => {
      if (!conBabel(t)) return;
      const p = readFileSync(resolve(RAIZ, rutasPublicadas(g.id).programa), 'utf8');
      // Las mismas opciones que usa Babel standalone con <script type="text/babel"> sin data-presets (montaje.js).
      const r = babel.Babel.transform(p, {
        filename: 'app.jsx', presets: ['react', 'env'], plugins: ['transform-class-properties', 'transform-object-rest-spread', 'transform-flow-strip-types'],
        ast: true, code: false, comments: false
      });
      const cuerpo = r.ast.program.body;
      for (const n of nombres) {
        const arriba = cuerpo.filter((s) => (s.type === 'FunctionDeclaration' && s.id && s.id.name === n)
          || (s.type === 'VariableDeclaration' && s.kind === 'var' && s.declarations.some((d) => d.id.type === 'Identifier' && d.id.name === n)));
        assert.equal(arriba.length, 1, g.id + ': «' + n + '» debe declararse UNA vez en el nivel superior (function o var: queda en window)');
      }
      const malos = []; const declaraciones = {};
      recorrer(r.ast.program, null, null, (nodo, padre, clave) => {
        if (nodo.type !== 'Identifier' || !nombres.includes(nodo.name)) return;
        if (!padre || !usoPermitido(padre, clave)) malos.push(nodo.name + ' como ' + (padre ? padre.type + '.' + clave : 'raíz'));
        if (padre && ((padre.type === 'FunctionDeclaration' && clave === 'id') || (padre.type === 'VariableDeclarator' && clave === 'id'))) declaraciones[nodo.name] = (declaraciones[nodo.name] || 0) + 1;
      });
      assert.deepEqual(malos, [], g.id + ': solo se LLAMAN (nunca se pasan como valor ni se guardan en otra variable)');
      for (const n of nombres) assert.equal(declaraciones[n], 1, g.id + ': «' + n + '» no se vuelve a declarar más adentro (taparía la de window)');
    });
  }
});

// ── La página y las pantallas nuevas ──────────────────────────────────────────────────────────────────────────────
const leerRepo = (...p) => readFileSync(resolve(RAIZ, ...p), 'utf8');
const sinComentariosJs = (t) => t.replace(/^\s*(\/\/|\*|\/\*).*$/gm, '');

describe('99 §245 · la página: la tercera pestaña «Actas por mes» y el filtro de la UT', () => {
  const html = leerRepo('pages', 'facturacion.html');
  test('la pestaña, su panel oculto y su módulo por import() en su try/catch, la PRIMERA vez que se abre (y relee al mostrarse)', () => {
    assert.match(html, /<button type="button" role="tab" class="tab" data-tab="actas-mes" id="facTabActasMes">Actas por mes<\/button>/);
    assert.match(html, /data-tab="generadores"[\s\S]*data-tab="actas-cidet"[\s\S]*data-tab="actas-mes"/, 'la tercera, después de las de 99 §244');
    assert.match(html, /<div role="tabpanel" data-tab-panel="actas-mes"[^>]*hidden>\s*<div id="facActasMes" class="fac-raiz">/);
    assert.match(html, /try \{\s*const \{ montarActasPorMes \} = await import\('\.\.\/assets\/js\/ui\/facturacion\/actas_por_mes\.js'\);/);
    assert.match(html, /onShow: \(clave\) => \{ if \(clave === 'actas-cidet'\) montarActas\(\); if \(clave === 'actas-mes'\) montarActasMes\(\); if \(clave === 'ans'\) montarPestanaAns\(\); \}/);
    assert.match(html, /vista\.refrescar\(\)/, 'las siguientes veces vuelve a leer');
  });
  test('la pestaña de la UT filtra por su generador (defensa: la regla v1 ya solo admite la UT)', () => {
    const ui = leerRepo('assets', 'js', 'ui', 'facturacion', 'actas_cidet.js');
    assert.match(ui, /st\.actas = r\.actas\.filter\(\(a\) => a\.generador === GENERADOR_ACTAS\); st\.actasLeidasEn = r\.leidoEnMs;/);
    assert.match(ui, /import \{\s*GENERADOR_ACTAS,/);
  });
});

describe('99 §245 · las pantallas nuevas (Actas por mes, la subida y la captura)', () => {
  const mes = leerRepo('assets', 'js', 'ui', 'facturacion', 'actas_por_mes.js');
  const sub = leerRepo('assets', 'js', 'ui', 'facturacion', 'actas_subida.js');
  const cap = leerRepo('assets', 'js', 'ui', 'facturacion', 'captura_actas.js');
  test('nada como HTML, sin escuchas en vivo, sin Storage ni enlaces de descarga, sin confirm() nativo', () => {
    for (const t of [mes, sub, cap].map(sinComentariosJs)) {
      assert.doesNotMatch(t, /innerHTML|insertAdjacentHTML|outerHTML|document\.write/);
      assert.doesNotMatch(t, /onSnapshot|getDownloadURL|firebase-storage|getStorage/);
      assert.doesNotMatch(t, /confirm\(/);
    }
  });
  test('«Actas por mes» dice cómo llegan las actas SEGÚN el modo de la captura (en simulacro no se guardan solas)', () => {
    assert.match(mes, /import \{ MODO_CAPTURA \} from '\.\/captura_actas\.js';/);
    assert.match(mes, /MODO_CAPTURA === 'guardar'\s*\?/);
    assert.match(mes, /NO se guardan solas: está en SIMULACRO/);
    assert.doesNotMatch(sinComentariosJs(mes), /Recargue/, 'recargar Facturación cierra el generador abierto');
  });
  test('«Actas por mes» bloquea a quien no es administrador ANTES de crear los repositorios; la subida va por import() al pulsar', () => {
    const bloqueo = mes.indexOf("rol !== 'admin'"); const legacy = mes.indexOf('sesion.profile.legacy');
    for (const r of ['crearRepositorioAliados()', 'crearRepositorioActas()']) assert.ok(bloqueo > 0 && legacy > bloqueo && mes.indexOf(r) > legacy, r);
    assert.match(mes, /await import\('\.\/actas_subida\.js'\)/);
    assert.doesNotMatch(mes, /from '\.\/actas_subida\.js'/, 'la subida no se importa por nombre (archivo aparte, por import())');
    assert.match(mes, /data-am/); assert.match(sub, /data-su/);
    assert.doesNotMatch(mes + sub, /data-(fa|reintentar|abrir|cargar|cerrar|guardar)\b/, 'nombres distintos de los de app.js y actas_cidet.js');
    // La UT es solo de consulta aquí: su estado se cambia en su pestaña.
    assert.match(mes, /if \(!a\.soloConsulta\) \{/);
    // La subida guarda con las funciones que prueba «la subida (1.ª revisión)»: solo lo guardable y solo lo que él marcó.
    assert.match(sub, /const guardable = actaGuardable;/);
    assert.match(sub, /const anular = anularDe\(a\);/);
    assert.equal((sinComentariosJs(sub).match(/opciones\[0\]/g) || []).length, 0, 'nunca la primera opción sin que él la marque');
    assert.match(sub, /if \(noGuardar\.has\(a\.k\)\) \{/, 'dos que reemplazan a la misma: la segunda no se guarda');
  });
  test('la captura: el original PRIMERO y su valor INTACTO; MODO_CAPTURA = guardar (2b, 99 §245.9); ningún mensaje dice «recargue»; no navega la página de arriba', () => {
    assert.match(cap, /export const MODO_CAPTURA = 'guardar';/);
    for (const n of ['downloadBlob', 'generateDocx', 'generateXLSX']) {
      const i = cap.indexOf('win.' + n + ' = function ');
      assert.ok(i > 0, n);
      // El cuerpo del envoltorio (el de la descarga va al nivel de la función; los otros dos, dentro de «if (!esUt)»).
      const cuerpo = cap.slice(i, cap.indexOf(n === 'downloadBlob' ? '\n  };' : '\n    };', i));
      const llamada = cuerpo.indexOf('orig.' + n + '.apply(this, args)');
      assert.ok(llamada > 0 && llamada < cuerpo.indexOf('anotar('), n + ': el original va antes de anotar');
      assert.match(cuerpo, /\n\s*return (r|b);\s*$/, n + ': devuelve lo del original');
    }
    assert.match(cap, /programar\(\(\) => \{ try \{ recibirDescarga\(args\[0\], args\[1\]\);/, 'lo de SGM corre DESPUÉS de la descarga (setTimeout 0)');
    const textos = [...cap.matchAll(/'([^'\\]*(?:\\.[^'\\]*)*)'/g)].map((m) => m[1]).join(' | ');
    assert.doesNotMatch(textos, /recargue|recargar la página/i);
    assert.doesNotMatch(sinComentariosJs(cap), /_top|window\.top|parent\.location|top\.location/);
    assert.match(cap, /window\.__sgmCaptura|win\.__sgmCaptura = Object\.freeze/);
    assert.match(cap, /win\.__sgmCapturaPendientes = \(\) => pendientes\(\);/);
  });
  test('el panel de la captura (1.ª revisión): DEBAJO de las ventanas de los programas y con «Ocultar» siempre a la vista', () => {
    const z = [...cap.matchAll(/z-index:(\d+)/g)].map((m) => Number(m[1]));
    assert.ok(z.length >= 2 && z.every((n) => n < 1000), 'z-index ' + z.join(', ') + ': los modales de los programas usan 1000–1200');
    let vistos = 0;
    for (const g of GENERADORES) {
      const css = leerRepo('assets', 'facturacion', g.id, 'estilos.css') + leerRepo('assets', 'facturacion', g.id, 'app.jsx');
      const modales = [...css.matchAll(/position:\s*'?fixed'?[^}\n]{0,80}?z(?:Index|-index):\s*(\d+)/g)].map((m) => Number(m[1]));
      vistos += modales.length;
      for (const n of modales) assert.ok(n > Math.max(...z), g.id + ': una ventana con z-index ' + n + ' quedaría debajo del panel');
    }
    assert.ok(vistos >= GENERADORES.length, 'la prueba sí encontró las ventanas de los programas (' + vistos + ')');
    assert.doesNotMatch(cap, /plegar\.hidden =/, '«Ocultar» no se esconde');
    assert.match(cap, /plegar\.setAttribute\('aria-expanded'/);
    assert.match(cap, /\['sinConfirmar', 'error', 'descartada'\]\.includes\(l\.estado\)/, 'lo que llega tarde pasa a «Guardada» también tras un reintento fallido');
  });
  test('ayudas de la pantalla y de la subida: la ventana de meses, las sumas y el total escrito', () => {
    assert.equal(MESES_VENTANA, 6);
    assert.deepEqual(ventanaInicial('2031-04-10'), { desde: '2030-11', hasta: '2031-05' });
    assert.equal(textoSumas({ facturado: 150000, preparado: 1250, anuladas: 1, posiblesDuplicados: 2 }), 'facturado $\u00a01.500 · preparado sin enviar $\u00a012,50 · 1 anulada (no suma) · 2 posibles duplicados');
    assert.equal(centavosDeTexto('$ 1.234.567'), 123456700);
    assert.equal(centavosDeTexto('1.234,5'), 123450);
    assert.equal(centavosDeTexto('1234,56'), 123456);
    assert.equal(centavosDeTexto('1234.5'), 123450);
    assert.equal(centavosDeTexto('100.000'), 10000000, 'puntos de miles');
    for (const malo of ['', 'abc', '1,2,3', '-5', '1.23.4']) assert.ok(Number.isNaN(centavosDeTexto(malo)), malo);
    assert.equal(textoDeCentavos(123450), '1.234,50');
    assert.equal(textoDeCentavos(10000000), '100.000');
    assert.equal(nombreNeutro('applus', 'PRUEBAS', '2031-04'), 'Acta APPLUS Pruebas 2031-04');
    assert.equal(nombreNeutro('applus', 'BRIGADA', ''), 'Acta APPLUS Brigada');
    assert.equal(nombreNeutro('applus', 'BRIGADA', '2031-04', ' Ingeniero  suministrado '), 'Acta APPLUS Brigada Ingeniero suministrado 2031-04', 'con el detalle (1.ª revisión)');
  });
  test('la subida (1.ª revisión): qué se guarda, qué se anula (SOLO lo marcado) y qué dice la confirmación', () => {
    const op = (id, estado) => ({ id, nombre: 'Anterior ' + id, estado, periodo: '2031-04', generador: 'applus', tipo: 'BRIGADA' });
    const acta = (k, extra = {}) => ({
      k, nombre: 'Acta ' + k, revisada: true, id: 'i' + k, bloqueos: [], guardada: false, mesViejo: false, confirmarViejo: false, reemplazaA: '', opciones: [op('x', 'preparada'), op('y', 'enviada')],
      datos: { generador: 'applus', tipo: 'BRIGADA', periodo: '2031-04', servicioDesde: '2031-04-01', servicioHasta: '2031-04-20', totalCentavos: 100 * (k + 1), equipos: [{ matricula: 'MAT-' + k, ot: '', items: [] }] },
      ...extra
    });
    // Guardable: revisada, con datos e id, sin bloqueos, no guardada; un mes viejo, solo confirmado.
    assert.equal(actaGuardable(acta(1)), true);
    for (const malo of [{ revisada: false }, { datos: null }, { id: '' }, { bloqueos: ['x'] }, { guardada: true }, { mesViejo: true }]) assert.equal(actaGuardable(acta(1, malo)), false, JSON.stringify(malo));
    assert.equal(actaGuardable(acta(1, { mesViejo: true, confirmarViejo: true })), true);
    // Se anula SOLO la que él marcó (respuesta 11.2): sin marcar, ninguna, aunque haya opciones.
    assert.equal(anularDe(acta(1)), null);
    assert.equal(anularDe(acta(1, { reemplazaA: 'x' })).id, 'x');
    assert.equal(anularDe(acta(1, { reemplazaA: 'otra' })), null, 'una que no está en las opciones no se anula');
    // La confirmación: una Enviada reemplazada con «Preparada» avisa que su valor pasa a preparado; con «Enviada», no.
    assert.match(avisosDelLote([acta(1, { reemplazaA: 'y' })], 'preparada').avisos.join(' '), /«Anterior y» está Enviada.*pasa de lo facturado a lo preparado/);
    assert.deepEqual(avisosDelLote([acta(1, { reemplazaA: 'y' })], 'enviada').avisos, []);
    // Dos que reemplazan a la MISMA: la segunda no se guarda (y lo dice).
    const dos = avisosDelLote([acta(1, { reemplazaA: 'x' }), acta(2, { reemplazaA: 'x' })], 'preparada');
    assert.deepEqual([...dos.noGuardar.keys()], [2]);
    assert.match(dos.noGuardar.get(2), /ya reemplaza a «Anterior x»: marque solo una/);
    // Dos de la misma subida que parecen la misma acta (mismo equipo, servicio que se cruza): se avisa.
    const iguales = avisosDelLote([acta(1), acta(2, { datos: { ...acta(1).datos } })], 'preparada');
    assert.match(iguales.avisos.join(' '), /«Acta 1», «Acta 2» parecen la misma acta/);
    assert.equal(iguales.noGuardar.size, 0);
  });
});
