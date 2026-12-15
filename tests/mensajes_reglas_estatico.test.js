// Mensajes · chat directo de SGM (99 §266) · revisión ESTÁTICA de las reglas: el bloque «Mensajes» de firestore.rules y el
// de storage.rules, y los dos índices de chat_conv en firestore.indexes.json.
// Archivo NUEVO a propósito (L-102): no cambia ninguna prueba existente.
//   · dónde va cada bloque (fuera de los recortes de las otras pruebas: Informe < Mensajes < Cumplimiento en Firestore;
//     en Storage, entre las firmas del equipo y el Informe) y con encabezado ÚNICO;
//   · aislamiento: funciones con prefijo `chat`, solo los ayudantes globales que hacen falta, nada de `isTeamMember`;
//   · el PRESUPUESTO de lecturas de documentos (get/exists/getAfter/existsAfter) en Firestore, ≤ 10 por operación y
//     ≤ 20 por lote, con el lector de tests/facturacion_actas_reglas_estatico.test.js (peor caso, todas las ramas, cada
//     llamada distinta por su texto, con `let`) y sus mutaciones (L-144);
//   · Storage: ≤ 2 DOCUMENTOS de Firestore por regla (L-144: el emulador no aplica ese tope), expandiendo los ayudantes de
//     forma transitiva, con la mutación que mete `isTeamMember()` y debe pasar el tope;
//   · los topes como literales (el de 100 MiB solo se prueba aquí: en el emulador, el borde chico), la forma exacta, el
//     desenrollado de los 10 adjuntos (6 en el mensaje y 4 en la conversación, por el tope de expresiones) y el repo
//     PÚBLICO (sin apellidos, correos ni números largos; NFC);
//   · el acuerdo POR VERSIÓN: el literal vigente de la regla (chatAcuerdoTexto, chatAcuerdoVigente) amarrado a
//     ACUERDO_CHAT de assets/js/domain/mensajes_textos.js (si cambia uno sin el otro, falla);
//   · ningún archivo del módulo Mensajes trae CRUDOS caracteres invisibles o de dirección del texto (U+200B–U+200F,
//     U+202A–U+202E, U+2060–U+2069, U+FEFF): van escapados (\uXXXX).
// El comportamiento se prueba en el emulador: tests-rules/mensajes.rules.test.js (npm run test:rules).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const leer = (p) => readFileSync(resolve(RAIZ, p), 'utf8');
const REGLAS = leer('firestore.rules');
const REGLAS_ST = leer('storage.rules');
const INICIO = '// Mensajes · chat directo de SGM (99 §266';
const FIN = '// Cumplimiento del cierre · ODT Afinia';
const INICIO_ST = '// ── Mensajes · chat directo de SGM (99 §266) ──';
const FIN_ST = '// ── Informe de Mantenimiento Brigada · F60-ADM';
const RESTO = '// ── Resto: cerrado por defecto ──';

function bloqueDe(texto, ini = INICIO, fin = FIN) {
  const i = texto.indexOf(ini);
  const j = texto.indexOf(fin, i);
  assert.ok(i > 0 && j > i, 'no encontré el bloque «Mensajes» (' + ini + ')');
  return texto.slice(i, j);
}
/** Sin comentarios de línea (en las reglas ninguna cadena lleva «//»: lo comprueba una prueba de abajo). */
const sinComentarios = (t) => t.replace(/\/\/.*$/gm, '');

/* ── un lector mínimo del lenguaje de reglas (el de tests/facturacion_actas_reglas_estatico.test.js, con `let`) ─────── */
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
/** El cuerpo de una función como UNA expresión: los `let` se sustituyen en el `return` (y también se cuentan solos). */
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
/** Los `allow` de un bloque: [{ ops, expr }]. */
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
/** Funciones definidas DENTRO de un bloque (por su texto). */
const funcionesDelBloque = (b) => [...sinComentarios(b).matchAll(/function\s+(\w+)\s*\(/g)].map((m) => m[1]);
/** Identificadores que se llaman sueltos (no métodos) en un texto sin comentarios. */
function llamadasSueltas(t) {
  const NO = new Set(['function', 'return', 'if', 'let', 'in', 'is', 'match', 'allow']);
  const out = new Set();
  for (const m of sinComentarios(t).replace(/'(?:[^'\\]|\\.)*'/g, "''").matchAll(/(^|[^\w.$])([A-Za-z_]\w*)\s*\(/g)) if (!NO.has(m[2])) out.add(m[2]);
  return out;
}

const BLOQUE = bloqueDe(REGLAS);
const BLOQUE_ST = bloqueDe(REGLAS_ST, INICIO_ST, FIN_ST);
const FNS = funcionesDe(REGLAS);
const ALLOWS = allowsDe(BLOQUE);

/* ── apellidos del equipo (de scripts/guardia-firmas.mjs: esta prueba no escribe ninguno) ──────────────────────────── */
const fuenteApellidos = /const SOSPECHOSO = \/\(([^)]*)\)\/i;/.exec(leer('scripts/guardia-firmas.mjs'));
const GENERICAS = new Set(['firma', 'signature', '\\bsign', 'firmas-equipo']);
const APELLIDOS = fuenteApellidos ? fuenteApellidos[1].split('|').filter((x) => !GENERICAS.has(x)) : [];
const sinTildes = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// ═════════════════════════════════════════════════════════════════════════════
describe('dónde va cada bloque (fuera de los recortes de las otras pruebas)', () => {
  test('firestore.rules: encabezado ÚNICO, justo después del último match del Informe y antes de «Cumplimiento del cierre»', () => {
    assert.equal(REGLAS.split(INICIO).length, 2, 'el encabezado debe aparecer una sola vez');
    const iInforme = REGLAS.indexOf('Informe de Mantenimiento Brigada · formato F60-ADM');
    const iMsj = REGLAS.indexOf(INICIO);
    const iCum = REGLAS.indexOf(FIN);
    const iResto = REGLAS.indexOf(RESTO);
    assert.ok(iInforme > 0 && iInforme < iMsj && iMsj < iCum && iCum < iResto, 'orden Informe < Mensajes < Cumplimiento < Resto');
    // El último `match` antes del bloque es el último del Informe.
    assert.equal(REGLAS.slice(0, iMsj).lastIndexOf('match /'), REGLAS.indexOf('match /informes_brigada_bin/{b}'));
    // El bloque abre con su marco `// ══` y termina en la línea `// ══` que abre «Cumplimiento del cierre».
    assert.match(REGLAS.slice(0, iMsj), /\}\n\n {4}\/\/ ═+\n {4}$/);
    assert.match(BLOQUE, /\n {4}\}\n\n {4}\/\/ ═+\n {4}$/);
    // Ninguna marca de corte de otra prueba quedó dentro del bloque.
    for (const marca of ['Informe de Mantenimiento Brigada', 'Cumplimiento del cierre', 'Indicadores · ODT Afinia', 'Firma de ODT Afinia',
      'Por subsanar · ODT Afinia', 'Rastro de actividad del visitante', 'Resto: cerrado por defecto', 'Facturación']) {
      assert.ok(!BLOQUE.includes(marca), 'marca de otra prueba dentro del bloque: ' + marca);
    }
    // El recorte de «Cumplimiento del cierre» (tests/odt_afinia_cumplimiento_estatico.test.js) no toca el chat.
    const cum = REGLAS.slice(iCum, REGLAS.indexOf('// Indicadores · ODT Afinia', iCum));
    assert.ok(!/chat/.test(cum));
  });

  test('storage.rules: encabezado ÚNICO, entre las firmas del equipo y el Informe (fuera del recorte del Informe)', () => {
    assert.equal(REGLAS_ST.split(INICIO_ST).length, 2);
    const iFirmas = REGLAS_ST.indexOf('match /firmas-equipo/{custodio}/{persona}');
    const iMsj = REGLAS_ST.indexOf(INICIO_ST);
    const iInforme = REGLAS_ST.indexOf('Informe de Mantenimiento Brigada');   // donde empieza el recorte del Informe
    assert.ok(iFirmas > 0 && iFirmas < iMsj && iMsj < iInforme && iInforme === REGLAS_ST.indexOf(FIN_ST) + 6);
    assert.match(BLOQUE_ST, /\n {4}\}\n\n {4}$/, 'el bloque termina en su match y una línea en blanco antes del Informe');
    const informe = REGLAS_ST.slice(iInforme, REGLAS_ST.indexOf(RESTO, iInforme));
    assert.ok(!/chat/.test(informe), 'nada del chat dentro del recorte del Informe');
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe('aislamiento y repo PÚBLICO', () => {
  test('funciones con prefijo `chat`; solo los ayudantes globales que hacen falta; nada de isTeamMember', () => {
    const propias = funcionesDelBloque(BLOQUE);
    assert.ok(propias.length >= 15, propias.join(','));
    for (const f of propias) assert.match(f, /^chat[A-Z0-9]/, f);
    assert.equal(new Set(propias).size, propias.length, 'una función repetida');
    // Ninguna función de afuera se llama igual que una del chat.
    for (const f of funcionesDelBloque(REGLAS.replace(BLOQUE, ''))) assert.ok(!/^chat/.test(f), 'fuera del bloque: ' + f);
    const GLOBALES = new Set(['hasProfile', 'profile', 'isAdmin', 'esRolVisitante', 'get', 'exists', 'getAfter']);
    for (const f of llamadasSueltas(BLOQUE)) assert.ok(/^chat/.test(f) || GLOBALES.has(f), 'llama a ' + f);
    assert.ok(!/isTeamMember|adminsBootstrapValido|esVisitanteActivo|puedeVerCargaMapa/.test(sinComentarios(BLOQUE)));

    const propiasSt = funcionesDelBloque(BLOQUE_ST);
    assert.deepEqual(propiasSt, ['chatPerfilSt', 'chatMiembroSt']);
    for (const f of funcionesDelBloque(REGLAS_ST.replace(BLOQUE_ST, ''))) assert.ok(!/^chat/.test(f), 'fuera del bloque: ' + f);
    for (const f of llamadasSueltas(BLOQUE_ST)) assert.ok(/^chat/.test(f) || ['isSignedIn', 'esRolVisitante'].includes(f), 'Storage llama a ' + f);
  });

  test('sin `allow read|write`; borrar y lo que nunca cambia, solo `if false`; nada abierto', () => {
    for (const [nombre, b] of [['firestore', BLOQUE], ['storage', BLOQUE_ST]]) {
      const c = sinComentarios(b);
      assert.ok(!/allow\s+[\w, ]*\b(read|write)\b/.test(c), nombre + ': en Storage `read` incluye listar; aquí todo va por operación');
      assert.ok(!/if\s+true\b/.test(b), nombre + ': nada abierto a todos');
      for (const a of allowsDe(b).filter((x) => /\bdelete\b/.test(x.ops))) assert.equal(a.expr, 'false', nombre + ': allow ' + a.ops);
    }
    const de = (ops) => ALLOWS.filter((a) => a.ops === ops).map((a) => a.expr);
    assert.deepEqual(de('update').slice(1), ['false', 'false'], 'el mensaje y el acuerdo nunca cambian');
    assert.deepEqual(de('delete'), ['false', 'false', 'false']);
    assert.deepEqual(de('list').slice(2), ['false'], 'nadie lista los acuerdos');
    assert.deepEqual(allowsDe(BLOQUE_ST).map((a) => a.ops), ['get', 'create', 'list, update, delete']);
  });

  test('no escribe `request.resource.data.rol in [` (tests/acceso_por_rol.test.js exige 2 en todo el archivo)', () => {
    assert.ok(!BLOQUE.includes('request.resource.data.rol in ['));
    assert.equal(REGLAS.split('request.resource.data.rol in [').length - 1, 2);
  });

  test('sin apellidos del equipo, correos ni números de 8 cifras o más; texto en NFC; ninguna cadena con «//»', () => {
    assert.ok(APELLIDOS.length >= 4, APELLIDOS.join(','));
    const PRUEBAS = ['tests/mensajes_reglas_estatico.test.js', 'tests-rules/mensajes.rules.test.js'].map((p) => [p, leer(p)]);
    for (const [nombre, t] of [['firestore', BLOQUE], ['storage', BLOQUE_ST], ...PRUEBAS]) {
      for (const a of APELLIDOS) assert.ok(!sinTildes(t).includes(a), nombre + ': ' + a);
      assert.ok(!/\d{8,}/.test(t), nombre + ': un número de 8 cifras o más (repo público)');
      assert.equal(t, t.normalize('NFC'), nombre + ': no está en NFC');
      const correos = [...t.matchAll(/[\w.+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+/gi)].map((m) => m[0]);
      assert.ok(correos.every((x) => /@prueba\.test$/.test(x)), nombre + ': correo real o inventado fuera de @prueba.test: ' + correos.join(','));
    }
    for (const [nombre, b] of [['firestore', BLOQUE], ['storage', BLOQUE_ST]]) {
      const cadenas = [...b.replace(/^\s*\/\/.*$/gm, '').matchAll(/'((?:[^'\\]|\\.)*)'/g)].map((m) => m[1]);
      assert.ok(cadenas.length > 5);
      for (const s of cadenas) assert.ok(!s.includes('//'), nombre + ': una cadena con «//» rompe el quitado de comentarios: ' + s);
    }
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe('forma y topes (literales amarrados a la especificación)', () => {
  const C = sinComentarios(BLOQUE);
  const cuerpo = (f) => { const x = FNS.get(f); assert.ok(x, 'falta ' + f); return x.cuerpo; };

  test('la conversación: 8 campos exactos; leer por el ID; la lista con array-contains y limit ≤ 50', () => {
    assert.match(C, /d\.size\(\) == 8\s*&& d\.keys\(\)\.hasAll\(\['miembros', 'nombres', 'creadoPor', 'creadoEn', 'actualizadoEn', 'ultimo', 'pendientePara', 'leido'\]\)/);
    assert.match(C, /match \/chat_conv\/\{convId\} \{\s*allow get: if chatMiembro\(convId\);/);
    assert.ok(!/allow get: if[^;]*resource/.test(C), 'leer se decide por el ID, sin resource');
    assert.match(C, /allow list: if request\.query\.limit <= 50 && chatPerfil\(\) && request\.auth\.uid in resource\.data\.miembros;/);
    assert.equal(C.split('request.query.limit <= 50').length - 1, 2, 'la lista de conversaciones y la de mensajes');
    assert.match(cuerpo('chatMiembro'), /request\.auth\.uid in c\.split\('__'\)/);
    assert.match(cuerpo('chatIdConv'), /'\^\[A-Za-z0-9\]\{1,128\}__\[A-Za-z0-9\]\{1,128\}\$'/);
    assert.match(cuerpo('chatIdMsg'), /'\^\[A-Za-z0-9\]\{20\}\$'/);
    const nueva = cuerpo('chatConvNueva');
    for (const x of ['hasProfile() && isAdmin()', '(c.split(\'__\'))[0] < (c.split(\'__\'))[1]', 'd.ultimo == null', 'd.pendientePara == null', 'd.leido == {}',
      'd.creadoEn == request.time', 'd.actualizadoEn == request.time', 'd.creadoPor == chatYo()']) {
      assert.ok(norm(nueva).includes(norm(sustituir(x, { d: 'request.resource.data' }))), 'crear: falta ' + x);
    }
  });

  test('enviar (a): solo 4 claves, freno de 1 s, atado al mensaje que nace (resumen \'\' o texto ≤ 140); marcar leído (b)', () => {
    const a = cuerpo('chatConvEnvio');
    for (const x of ["n.diff(o).affectedKeys().hasOnly(['actualizadoEn', 'ultimo', 'pendientePara', 'leido'])",
      "request.time > o.actualizadoEn + duration.value(1, 's')", '!exists(chatRutaMsg(c, u.msgId))',
      'getAfter(chatRutaMsg(c, u.msgId)).data.por.uid == yo', 'n.pendientePara == chatOtroDe(c)',
      'n.leido.diff(o.leido).affectedKeys().hasOnly([yo])', "n.leido[yo] == {'msgId': u.msgId, 'en': request.time}",
      "u.resumen == ''", 'u.resumen == getAfter(chatRutaMsg(c, u.msgId)).data.texto', 'getAfter(chatRutaMsg(c, u.msgId)).data.texto.size() <= 140']) {
      assert.ok(norm(a).includes(norm(sustituir(x, { o: 'resource.data', n: 'request.resource.data', u: '(request.resource.data).ultimo', yo: 'request.auth.uid' }))), '(a): falta ' + x);
    }
    const b = cuerpo('chatConvLeido');
    for (const x of ["n.diff(o).affectedKeys().hasOnly(['leido', 'pendientePara'])", 'o.ultimo != null',
      '(!(yo in o.leido) || o.leido[yo].msgId != o.ultimo.msgId)', "n.leido[yo] == {'msgId': o.ultimo.msgId, 'en': request.time}",
      'n.pendientePara == (o.pendientePara == yo ? null : o.pendientePara)']) {
      assert.ok(norm(b).includes(norm(sustituir(x, { o: 'resource.data', n: 'request.resource.data', yo: 'request.auth.uid' }))), '(b): falta ' + x);
    }
    assert.match(C, /allow update: if chatConvEnvio\(convId\) \|\| chatConvLeido\(convId\);/);
  });

  test('el mensaje: 4 campos, por = perfil, acuerdo, texto 0-4000, atado (getAfter) a la conversación del lote', () => {
    const m = cuerpo('chatMensajeNuevo');
    for (const x of ['chatMiembro(c)', 'chatIdMsg(m)', 'exists(chatRutaAcuerdo(chatAcuerdoId(request.auth.uid)))', 'd.size() == 4',
      "d.keys().hasAll(['por', 'en', 'texto', 'adjuntos'])", 'd.por == chatYo()', 'd.en == request.time', 'd.texto is string',
      'd.texto.size() <= 4000', 'chatAdjuntos0a5(d.adjuntos)', '(d.texto.trim().size() > 0 || d.adjuntos.size() > 0)',
      'getAfter(chatRutaConv(c)).data.ultimo).msgId == m', 'getAfter(chatRutaConv(c)).data.ultimo).en == request.time']) {
      assert.ok(norm(m).includes(norm(sustituir(x, { d: 'request.resource.data' }))), 'mensaje: falta ' + x);
    }
    assert.match(C, /match \/mensajes\/\{msgId\} \{\s*allow get: if chatMiembro\(convId\);\s*allow list: if request\.query\.limit <= 50 && chatMiembro\(convId\);\s*allow create: if chatMensajeNuevo\(convId, msgId\);\s*allow update: if false;\s*allow delete: if false;\s*\}/);
  });

  test('adjuntos: los 10 UNO POR UNO, desenrollados (0 a 5 en el mensaje, 6 a 9 en la conversación); el tope de 100 MiB', () => {
    const guardas = [...C.matchAll(/\(l\.size\(\) < (\d+) \|\| chatAdj\(l, (\d+)\)\)/g)].map((x) => [Number(x[1]), Number(x[2])]);
    assert.deepEqual(guardas.map(([, k]) => k), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 'cada posición una vez y en orden');
    for (const [n, k] of guardas) assert.equal(n, k + 1, 'la guarda de la posición ' + k);
    const t = sinComentarios(REGLAS);
    const de = (f) => { const i = t.indexOf('function ' + f + '('); assert.ok(i > 0, f); return t.slice(i, cierre(t, t.indexOf('{', i), '{', '}')); };
    assert.deepEqual([...de('chatAdjuntos0a5').matchAll(/chatAdj\(l, (\d)\)/g)].map((x) => x[1]), ['0', '1', '2', '3', '4', '5']);
    assert.deepEqual([...de('chatAdjuntos6a9').matchAll(/chatAdj\(l, (\d)\)/g)].map((x) => x[1]), ['6', '7', '8', '9']);
    assert.match(de('chatAdjuntos0a5'), /return l is list && l\.size\(\) <= 10/);
    assert.ok(!/chatAdj\(l, 1\d\)/.test(C), 'no hay posición 10 o más');
    // Quién llama a cada mitad: el mensaje (sus datos) y la conversación (getAfter del mensaje del mismo lote).
    assert.equal(C.split('chatAdjuntos0a5(').length - 1, 2, 'definida y llamada una vez');
    assert.equal(C.split('chatAdjuntos6a9(').length - 1, 2, 'definida y llamada una vez');
    assert.match(de('chatMensajeNuevo'), /&& chatAdjuntos0a5\(d\.adjuntos\)/);
    assert.match(de('chatConvEnvio'), /&& chatAdjuntos6a9\(getAfter\(chatRutaMsg\(c, u\.msgId\)\)\.data\.adjuntos\)/);
    // Un adjunto: 5 campos exactos (los 5 se leen) y sus topes.
    const adj = de('chatAdj');
    assert.match(adj, /let x = l\[k\];/);
    assert.match(adj, /x\.size\(\) == 5/);
    for (const campo of ['id', 'nombre', 'tipo', 'bytes', 'mini']) assert.match(adj, new RegExp('x\\.' + campo + '\\b'), campo);
    assert.match(adj, /x\.bytes is int && x\.bytes >= 1 && x\.bytes <= 100 \* 1024 \* 1024/);
    assert.match(adj, /x\.mini is bool/);
  });

  test('las expresiones regulares del nombre, el tipo y los ids dicen lo que la especificación pide', () => {
    const patron = (antes) => {
      const c = sinComentarios(BLOQUE); const i = c.indexOf(antes + ".matches('");
      assert.ok(i >= 0, 'no encontré ' + antes + '.matches');
      const ini = i + antes.length + 10;
      return new RegExp(c.slice(ini, c.indexOf("')", ini)).replace(/\\\\/g, '\\').replace(/\\x\{([0-9A-Fa-f]+)\}/g, '\\u{$1}'), 'u');
    };
    const NOMBRE = patron('x.nombre');
    for (const ok of ['informe.pdf', 'Acta año 2031 — señal 😀.jpg', 'a', 'n'.repeat(180), '😀'.repeat(180), 'archivo (1) [copia] #2 ~ ¿?.zip']) assert.ok(NOMBRE.test(ok), ok);
    for (const malo of ['', 'n'.repeat(181), 'Informe\u202Efdp.apk', 'a\u200Eb', 'a\u200Fb', 'a\u202Ab', 'a\u202Db', 'a\u2066b', 'a\u2069b',
      'línea\nnueva', 'tab\tx', 'c\u0000', 'c\u007F', 'c\u0085', 'carpeta/x.pdf', 'carpeta\\x.pdf']) {
      assert.ok(!NOMBRE.test(malo), JSON.stringify(malo));
    }
    const TIPO = patron('x.tipo');
    for (const ok of ['', 'image/jpeg', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ' '.repeat(100)]) assert.ok(TIPO.test(ok), ok);
    for (const malo of ['t'.repeat(101), 'imagen/jpég', 'text/html\n', 'a\u007F']) assert.ok(!TIPO.test(malo), JSON.stringify(malo));
    const ID = patron('x.id');
    assert.ok(ID.test('aB3'.repeat(6) + 'zZ'));
    for (const malo of ['a'.repeat(19), 'a'.repeat(21), '../' + 'a'.repeat(17), 'a/b' + 'x'.repeat(17), 'a_' + 'x'.repeat(18)]) assert.ok(!ID.test(malo), malo);
    const CONV = patron('c');
    assert.ok(CONV.test('msjAdmin__msjAzt'));
    for (const malo of ['msjAdmin_msjAzt', 'a__b__c', 'a_x__b', '__b', 'a__']) assert.ok(!CONV.test(malo), malo);
  });

  test('el acuerdo POR VERSIÓN: id = uid + «__» + versión vigente, 3 campos, texto IGUAL al literal vigente, solo su dueño', () => {
    const a = cuerpo('chatAcuerdoNuevo');
    for (const x of ['chatPerfil()', 'id == chatAcuerdoId(request.auth.uid)', 'd.size() == 3', "d.keys().hasAll(['version', 'texto', 'en'])",
      'd.version == chatAcuerdoVigente()', 'd.texto == chatAcuerdoTexto()', 'd.en == request.time']) {
      assert.ok(norm(a).includes(norm(sustituir(x, { d: 'request.resource.data' }))), 'acuerdo: falta ' + x);
    }
    assert.ok(!/d\.texto\.size\(\)/.test(a), 'ya no basta un largo: el texto se compara entero');
    assert.match(cuerpo('chatAcuerdoId'), /^u \+ '__' \+ chatAcuerdoVigente\(\)$/);
    assert.match(cuerpo('chatRutaAcuerdo'), /documents\/chat_acuerdos\/\$\(id\)$/);
    assert.match(C, /match \/chat_acuerdos\/\{id\} \{\s*allow get: if chatPerfil\(\) && id\.split\('__'\)\[0\] == request\.auth\.uid;\s*allow list: if false;\s*allow create: if chatAcuerdoNuevo\(id\);\s*allow update: if false;\s*allow delete: if false;\s*\}/);
    // El mensaje exige el documento de la versión VIGENTE (no uno cualquiera del dueño).
    assert.match(cuerpo('chatMensajeNuevo'), /exists\(chatRutaAcuerdo\(chatAcuerdoId\(request\.auth\.uid\)\)\)/);
  });

  const DOMINIO = resolve(RAIZ, 'assets/js/domain/mensajes.js');
  test('amarre con el dominio (assets/js/domain/mensajes.js), si ya existe: topes, ids, nombre limpio, resumen y ruta', { skip: !existsSync(DOMINIO) }, async () => {
    const D = await import(pathToFileURL(DOMINIO).href);
    const ESPERADO = { texto: 4000, adjuntos: 10, bytes: 100 * 1024 * 1024, mini: 512 * 1024, listado: 50, resumen: 140 };
    assert.ok(D.TOPES_CHAT && typeof D.TOPES_CHAT === 'object', 'TOPES_CHAT');
    for (const [k, v] of Object.entries(ESPERADO)) assert.equal(D.TOPES_CHAT[k], v, 'TOPES_CHAT.' + k);
    const patron = (antes) => {
      const c = sinComentarios(BLOQUE); const i = c.indexOf(antes + ".matches('"); const ini = i + antes.length + 10;
      return new RegExp(c.slice(ini, c.indexOf("')", ini)).replace(/\\\\/g, '\\').replace(/\\x\{([0-9A-Fa-f]+)\}/g, '\\u{$1}'), 'u');
    };
    if (typeof D.limpiarNombreArchivo === 'function') {
      const NOMBRE = patron('x.nombre');
      for (const sucio of ['Informe\u202Efdp.apk', 'a/b\\c.pdf', 'línea\nnueva\u0007.txt', '\u200E\u200F\u2066\u2069', '', 'ñ'.repeat(300), '😀'.repeat(200), 'ok.pdf']) {
        const limpio = D.limpiarNombreArchivo(sucio);
        assert.ok(NOMBRE.test(limpio), 'la regla negaría el nombre que deja limpiarNombreArchivo(' + JSON.stringify(sucio) + ') = ' + JSON.stringify(limpio));
      }
    }
    if (typeof D.idConversacion === 'function') {
      assert.equal(D.idConversacion('msjAzt', 'msjAdmin'), 'msjAdmin__msjAzt');
      assert.equal(D.idConversacion('msjAdmin', 'msjAzt'), 'msjAdmin__msjAzt');
    }
    if (typeof D.nuevoId === 'function') for (let i = 0; i < 20; i++) assert.match(D.nuevoId(), /^[A-Za-z0-9]{20}$/);
    if (typeof D.esIdConv === 'function') {
      const CONV = patron('c');
      for (const x of ['msjAdmin__msjAzt', 'a_b__c', 'a__b__c', '']) assert.equal(Boolean(D.esIdConv(x)), CONV.test(x), 'esIdConv(' + x + ')');
    }
    if (typeof D.resumenDe === 'function') {
      // size() de las reglas cuenta unidades UTF-16 (.length de JS); el resumen debe caber (≤ 140) o ser ''.
      for (const t of ['ok', 'ñ'.repeat(140), '😀'.repeat(70), '😀'.repeat(71), 'a'.repeat(139) + '😀', 'x'.repeat(4000)]) {
        const r = D.resumenDe(t);
        assert.ok(r === '' || (r === t && t.length <= 140), 'resumenDe(' + t.slice(0, 20) + '…) = ' + r.slice(0, 20));
      }
    }
    if (typeof D.rutaArchivo === 'function') {
      const id = 'a'.repeat(20);
      assert.equal(D.rutaArchivo('msjAdmin__msjAzt', 'msjAdmin', id, id), `chat/msjAdmin__msjAzt/msjAdmin/${id}/${id}`);
    }
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe('presupuesto de lecturas de documentos del bloque (Firestore, peor caso)', () => {
  const MSJ = 'chatMensajeNuevo(convId, msgId)';
  const CONV = 'chatConvEnvio(convId) || chatConvLeido(convId)';
  const LOTE = [[MSJ], [CONV]];

  test('se encontraron las reglas y las funciones; el contador lee bien la base de sesión y los `let`', () => {
    assert.equal(ALLOWS.length, 15, 'allows: ' + ALLOWS.map((a) => a.ops).join(' | '));
    for (const n of ['chatRutaConv', 'chatRutaMsg', 'chatRutaAcuerdo', 'chatAcuerdoVigente', 'chatAcuerdoId', 'chatAcuerdoTexto', 'chatPerfil', 'chatIdConv', 'chatIdMsg', 'chatMiembro', 'chatOtroDe', 'chatYo',
      'chatOtroValido', 'chatConvNueva', 'chatAdj', 'chatAdjuntos0a5', 'chatAdjuntos6a9', 'chatConvEnvio', 'chatConvLeido', 'chatMensajeNuevo', 'chatAcuerdoNuevo']) {
      assert.ok(FNS.has(n), n);
    }
    assert.deepEqual([...llamadas('chatPerfil()', FNS)].sort(), [
      'exists(/databases/$(database)/documents/usuarios/$(request.auth.uid))',
      'get(/databases/$(database)/documents/usuarios/$(request.auth.uid))'
    ]);
    // El `let` de chatOtroValido: el perfil del OTRO es otra lectura (otra ruta).
    const crear = [...llamadas('chatConvNueva(convId)', FNS)];
    assert.ok(crear.some((x) => x.startsWith('get(') && x.includes('chatOtroDe')), crear.join(' | '));
  });

  test('cada operación lee como máximo 10 (llamadas distintas por su texto)', () => {
    for (const a of ALLOWS) {
      const n = llamadas(a.expr, FNS).size;
      assert.ok(n <= 10, `«allow ${a.ops}: if ${a.expr.slice(0, 70)}» lee ${n}: ${[...llamadas(a.expr, FNS)].join(' | ')}`);
    }
  });

  test('cuestan lo del diseño: leer 2; crear la conversación 4; enviar: el mensaje 4 y la conversación 4; aceptar 2', () => {
    const cuesta = (e) => llamadas(e, FNS).size;
    const de = (ops) => ALLOWS.filter((a) => a.ops === ops).map((a) => a.expr);
    assert.deepEqual(de('get').map(cuesta), [2, 2, 2], 'get de la conversación, del mensaje y del acuerdo');
    assert.deepEqual(de('list').map(cuesta), [2, 2, 0]);
    assert.deepEqual(de('create').map(cuesta), [4, 4, 2], 'crear la conversación, el mensaje y el acuerdo');
    assert.deepEqual(de('update').map(cuesta), [4, 0, 0]);
    assert.equal(cuesta(CONV), 4);
    assert.equal(cuesta(MSJ), 4);
  });

  test('el lote de ENVIAR (mensaje + conversación): ≤ 20 en total (hoy 6: el perfil se comparte)', () => {
    const t = llamadasDelLote(LOTE, FNS, ALLOWS);
    assert.ok(t.size <= 20, `${t.size} → ${[...t].join(' | ')}`);
    assert.deepEqual([...t].map((x) => x.split('(')[0]).sort(), ['exists', 'exists', 'exists', 'get', 'getAfter', 'getAfter'], [...t].join(' | '));
  });

  test('mutación (L-144): con lecturas de más el contador SÍ las ve (en la regla, escondidas en un `let` y en el lote)', () => {
    const fin = '        && u.msgId == m && u.en == request.time;';
    assert.equal(REGLAS.split(fin).length, 2, 'el ancla cambió: ajuste esta prueba');
    const extra = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7'].map((x) => `!exists(chatRutaConv('${x}'))`).join(' && ');
    const mut1 = REGLAS.replace(fin, fin.slice(0, -1) + ' && ' + extra + ';');
    assert.equal(llamadas(MSJ, funcionesDe(mut1)).size, 11, 'siete más: 11 > 10');
    const ancla = '      let u = getAfter(chatRutaConv(c)).data.ultimo;';
    assert.equal(REGLAS.split(ancla).length, 2, 'el ancla del let cambió');
    const mut2 = REGLAS.replace(ancla, ancla + "\n      let oculta = get(chatRutaConv(c + 'x'));");
    assert.equal(llamadas(MSJ, funcionesDe(mut2)).size, 5, 'una lectura en un let que no se usa también cuenta');
    const finConv = "        && n.leido[yo] == {'msgId': u.msgId, 'en': request.time};";
    assert.equal(REGLAS.split(finConv).length, 2, 'el ancla de la conversación cambió');
    const mut3 = REGLAS.replace(finConv, finConv.slice(0, -1) + " && !exists(chatRutaConv('c1')) && !exists(chatRutaConv('c2'));")
      .replace(fin, fin.slice(0, -1) + " && !exists(chatRutaConv('c2')) && !exists(chatRutaConv('c3'));");
    assert.equal(llamadasDelLote(LOTE, funcionesDe(mut3), allowsDe(bloqueDe(mut3))).size, 9, 'el lote suma las distintas (c2 una vez)');
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Storage: «No more than two Firestore documents may be accessed in a single Rules evaluation»
// (firebase.google.com/docs/storage/security/rules-conditions). El EMULADOR no aplica ese tope (L-144): se cuenta aquí,
// por DOCUMENTO (exists y get del mismo cuentan uno), expandiendo los ayudantes de forma transitiva (también los de afuera
// del bloque: hasProfile, isTeamMember…), así que meter un ayudante que lea otro documento se ve.
// ═════════════════════════════════════════════════════════════════════════════
describe('storage.rules · bloque «Mensajes»: ≤ 2 documentos de Firestore por regla (expansión transitiva)', () => {
  /** Documentos que puede leer `expr` (peor caso), como «coleccion/id» por su texto. */
  function documentos(expr, fns, prof = 0) {
    assert.ok(prof < 40, 'recursión demasiado profunda');
    const out = new Set();
    const t = expr;
    for (let k = 0; k < t.length; k++) {
      const c = t[k];
      if (c === "'") { k++; while (k < t.length && t[k] !== "'") { if (t[k] === '\\') k++; k++; } continue; }
      const fs = /^firestore\.(get|exists)\s*\(/.exec(t.slice(k));
      if (fs && !/[\w.$]/.test(t[k - 1] || '')) {
        const ab = k + fs[0].length - 1; const ce = cierre(t, ab, '(', ')');
        out.add(norm(t.slice(ab + 1, ce)).replace('/databases/(default)/documents/', ''));
        k = ce; continue;
      }
      const m = /^([A-Za-z_]\w*)\s*\(/.exec(t.slice(k));
      if (!m || /[\w.$]/.test(t[k - 1] || '')) { if (m) k += m[1].length - 1; continue; }
      const ab = k + m[0].length - 1; const ce = cierre(t, ab, '(', ')');
      const args = partir(t.slice(ab + 1, ce), ',');
      if (fns.has(m[1])) {
        const f = fns.get(m[1]);
        for (const x of documentos(sustituir(f.cuerpo, Object.fromEntries(f.params.map((p, i) => [p, args[i]]))), fns, prof + 1)) out.add(x);
      }
      for (const a of args) for (const x of documentos(a, fns, prof + 1)) out.add(x);
      k = ce;
    }
    return out;
  }
  /** Las reglas del bloque que pasan de 2 documentos (vacío = bien). */
  function excesos(texto) {
    const fns = funcionesDe(texto);
    return allowsDe(bloqueDe(texto, INICIO_ST, FIN_ST)).map((a) => ({ ...a, docs: [...documentos(a.expr, fns)] })).filter((a) => a.docs.length > 2);
  }
  const FNS_ST = funcionesDe(REGLAS_ST);
  const docsDe = (expr) => [...documentos(expr, FNS_ST)].sort();

  test('el contador lee bien los ayudantes de afuera (transitivo): el perfil, el arranque, isTeamMember, ibrEditor', () => {
    assert.deepEqual(docsDe('hasProfile()'), ['usuarios/$(request.auth.uid)']);
    assert.deepEqual(docsDe('isTeamMember()'), ['admins/$(request.auth.uid)', 'usuarios/$(request.auth.uid)']);
    assert.deepEqual(docsDe('isAdmin()'), ['admins/$(request.auth.uid)', 'usuarios/$(request.auth.uid)']);
    assert.deepEqual(docsDe('ibrEditor()'), ['informes_brigada_config/general', 'usuarios/$(request.auth.uid)']);
    assert.deepEqual(docsDe('chatPerfilSt()'), ['usuarios/$(request.auth.uid)']);
    assert.deepEqual(docsDe('chatMiembroSt(convId)'), ['usuarios/$(request.auth.uid)']);
  });

  test('bajar lee 1 (el perfil); subir lee 2 (el perfil y la conversación); listar, cambiar y borrar: nunca', () => {
    const A = allowsDe(BLOQUE_ST);
    assert.deepEqual(A.map((a) => a.ops), ['get', 'create', 'list, update, delete']);
    assert.deepEqual(docsDe(A[0].expr), ['usuarios/$(request.auth.uid)']);
    assert.deepEqual(docsDe(A[1].expr), ['chat_conv/$(convId)', 'usuarios/$(request.auth.uid)']);
    assert.equal(A[2].expr, 'false');
    assert.deepEqual(excesos(REGLAS_ST), []);
  });

  test('un solo firestore.get del perfil (con `let`) y ningún ayudante que sume /admins u otra lista', () => {
    const C = sinComentarios(BLOQUE_ST);
    assert.equal(C.split('firestore.get(').length - 1, 1);
    assert.equal(C.split('firestore.exists(').length - 1, 1, 'solo la conversación, al subir');
    assert.match(C, /function chatPerfilSt\(\) \{\s*let p = firestore\.get\(\/databases\/\(default\)\/documents\/usuarios\/\$\(request\.auth\.uid\)\)\.data;\s*return p\.activo == true && !esRolVisitante\(p\.get\('rol', ''\)\);\s*\}/);
    for (const f of ['isTeamMember', 'isAdmin', 'hasProfile', 'profile', 'adminsBootstrapValido', 'ibrEditor']) {
      assert.ok(!new RegExp('\\b' + f + '\\s*\\(').test(C), 'el bloque no usa ' + f);
    }
  });

  test('mutación (L-144): meter isTeamMember() o ibrEditor() pasa el tope y el contador lo ve; get + exists del perfil siguen siendo 1', () => {
    const ancla = "        && request.auth.uid in c.split('__') && chatPerfilSt();";
    assert.equal(REGLAS_ST.split(ancla).length, 2, 'el ancla cambió: ajuste esta prueba');
    for (const extra of ['isTeamMember()', 'ibrEditor()', 'isAdmin()']) {
      const mut = REGLAS_ST.replace(ancla, ancla.slice(0, -1) + ' && ' + extra + ';');
      const ex = excesos(mut);
      assert.deepEqual(ex.map((a) => a.ops), ['create'], extra + ': la subida pasa a 3 documentos');
      assert.equal(ex[0].docs.length, 3, extra);
    }
    const mut2 = REGLAS_ST.replace(ancla, ancla.slice(0, -1) + ' && hasProfile();');
    assert.deepEqual(excesos(mut2), [], 'exists y get del MISMO perfil cuentan un documento');
    assert.equal(documentos(allowsDe(bloqueDe(mut2, INICIO_ST, FIN_ST))[0].expr, funcionesDe(mut2)).size, 1);
  });

  test('las reglas de subida dicen lo que la especificación pide (literales)', () => {
    const C = sinComentarios(BLOQUE_ST);
    assert.match(C, /match \/chat\/\{convId\}\/\{autor\}\/\{msgId\}\/\{archivoId\} \{/);
    assert.match(C, /allow get: if chatMiembroSt\(convId\);/);
    const subir = allowsDe(BLOQUE_ST)[1].expr;
    for (const x of ['resource == null', 'chatMiembroSt(convId)', 'autor == request.auth.uid', "msgId.matches('^[A-Za-z0-9]{20}$')",
      'request.resource.size >= 1', "archivoId.matches('^[A-Za-z0-9]{20}$') && request.resource.size <= 100 * 1024 * 1024",
      "archivoId.matches('^[A-Za-z0-9]{20}_mini$') && request.resource.size <= 512 * 1024",
      "request.resource.contentType == 'application/octet-stream'", 'firestore.exists(/databases/(default)/documents/chat_conv/$(convId))']) {
      assert.ok(norm(subir).includes(norm(x)), 'subir: falta ' + x);
    }
    assert.match(C, /c\.matches\('\^\[A-Za-z0-9\]\{1,128\}__\[A-Za-z0-9\]\{1,128\}\$'\)\s*&& request\.auth\.uid in c\.split\('__'\)/);
    // El mismo formato de ID de conversación en las dos reglas.
    assert.ok(sinComentarios(BLOQUE).includes("'^[A-Za-z0-9]{1,128}__[A-Za-z0-9]{1,128}$'"));
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe('índices de chat_conv (firestore.indexes.json, editado como texto)', () => {
  test('los dos compuestos: la lista (miembros CONTAINS + actualizadoEn DESC) y el contador (miembros CONTAINS + pendientePara ASC)', () => {
    const TXT = leer('firestore.indexes.json');
    const J = JSON.parse(TXT);
    assert.deepEqual(J.indexes.filter((x) => x.collectionGroup === 'chat_conv'), [
      { collectionGroup: 'chat_conv', queryScope: 'COLLECTION', fields: [{ fieldPath: 'miembros', arrayConfig: 'CONTAINS' }, { fieldPath: 'actualizadoEn', order: 'DESCENDING' }] },
      { collectionGroup: 'chat_conv', queryScope: 'COLLECTION', fields: [{ fieldPath: 'miembros', arrayConfig: 'CONTAINS' }, { fieldPath: 'pendientePara', order: 'ASCENDING' }] }
    ]);
    // Con el mismo formato de texto que los demás (una línea por campo, sangría de 8).
    for (const segundo of ['{ "fieldPath": "actualizadoEn",  "order": "DESCENDING" }', '{ "fieldPath": "pendientePara",  "order": "ASCENDING" }']) {
      const bloque = '    {\n      "collectionGroup": "chat_conv",\n      "queryScope": "COLLECTION",\n      "fields": [\n'
        + '        { "fieldPath": "miembros",       "arrayConfig": "CONTAINS" },\n        ' + segundo + '\n      ]\n    }';
      assert.ok(TXT.includes(bloque), 'formato del índice ' + segundo);
    }
    // Ninguna exención de índice nueva para el chat (no hacen falta).
    assert.ok(!J.fieldOverrides.some((x) => /chat|mensajes/.test(x.collectionGroup)));
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// convenciones-1 · el acuerdo por versión: el literal VIGENTE de la regla == ACUERDO_CHAT (domain/mensajes_textos.js)
// ═════════════════════════════════════════════════════════════════════════════
/** Lo que devuelve una función de reglas que es UN return de literales unidos con «+» (molde de odtAcuerdo). */
function literalDeRegla(texto, nombreFn) {
  const t = sinComentarios(texto);
  const i = t.indexOf('function ' + nombreFn + '()');
  assert.ok(i >= 0, 'no encontré ' + nombreFn);
  const ab = t.indexOf('{', i);
  const cuerpoFn = t.slice(ab + 1, cierre(t, ab, '{', '}')).trim();
  const m = /^return\s+([\s\S]*);$/.exec(cuerpoFn);
  assert.ok(m, nombreFn + ': debe ser un solo return');
  return partir(m[1], '+').map((p) => {
    const x = /^'((?:[^'\\]|\\.)*)'$/.exec(p.trim());
    assert.ok(x, nombreFn + ': una pieza que no es un literal: ' + p.slice(0, 60));
    // Escapes del lenguaje de reglas: \n salto de línea, \' comilla, \\ barra.
    return x[1].replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c === 't' ? '\t' : c));
  }).join('');
}

describe('el acuerdo vigente: el literal de la regla es ACUERDO_CHAT, carácter a carácter (con sus saltos de línea)', () => {
  test('chatAcuerdoTexto() == ACUERDO_CHAT.texto y chatAcuerdoVigente() == ACUERDO_CHAT.version; el id, el de idAcuerdo', async () => {
    const T = await import(pathToFileURL(resolve(RAIZ, 'assets/js/domain/mensajes_textos.js')).href);
    const D = await import(pathToFileURL(resolve(RAIZ, 'assets/js/domain/mensajes.js')).href);
    const texto = literalDeRegla(REGLAS, 'chatAcuerdoTexto');
    assert.equal(texto, T.ACUERDO_CHAT.texto, 'el texto de la regla y el del dominio deben ser EL MISMO (cambie los dos a la vez)');
    assert.ok(texto.includes('\n') && texto.split('\n').length === T.ACUERDO_CHAT.texto.split('\n').length, 'los saltos de línea también');
    const version = literalDeRegla(REGLAS, 'chatAcuerdoVigente');
    assert.equal(version, T.ACUERDO_CHAT.version);
    assert.equal(D.idAcuerdo('msjAzt'), 'msjAzt__' + version, 'el id que arma la página es el que exige la regla');
    // El Ingeniero aprobó el texto en la vista previa el 2026-12-14 (sin rótulo de borrador).
    assert.equal(T.TEXTOS_CHAT_APROBADOS, true);
  });

  test('mutación: una letra distinta en la regla, o la versión cambiada solo en un lado, la prueba lo ve', async () => {
    const T = await import(pathToFileURL(resolve(RAIZ, 'assets/js/domain/mensajes_textos.js')).href);
    const ancla = "'3. Lo enviado no se borra ni se edita.\\n'";
    assert.equal(REGLAS.split(ancla).length, 2, 'el ancla cambió: ajuste esta prueba');
    const mut = REGLAS.replace(ancla, "'3. Lo enviado no se borra ni se edita!\\n'");
    assert.notEqual(literalDeRegla(mut, 'chatAcuerdoTexto'), T.ACUERDO_CHAT.texto);
    const sinSalto = REGLAS.replace(ancla, "'3. Lo enviado no se borra ni se edita.'");
    assert.notEqual(literalDeRegla(sinSalto, 'chatAcuerdoTexto'), T.ACUERDO_CHAT.texto, 'un salto de línea de menos también');
    const v2 = REGLAS.replace("function chatAcuerdoVigente() { return 'chat-acuerdo-v1'; }", "function chatAcuerdoVigente() { return 'chat-acuerdo-v2'; }");
    assert.notEqual(v2, REGLAS);
    assert.notEqual(literalDeRegla(v2, 'chatAcuerdoVigente'), T.ACUERDO_CHAT.version);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// convenciones-4 · nada de caracteres invisibles o de dirección CRUDOS en el módulo Mensajes (repo público: GitHub y el
// editor mostrarían esas líneas en otro orden del que corren). Se escriben escapados: '\u202E'.
// ═════════════════════════════════════════════════════════════════════════════
const INVISIBLES = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/u;
/** Los archivos del módulo: assets/js/{domain,data,ui}/mensajes*, ui/mensajes/*, la página, el CSS y sus pruebas. */
function archivosDelModulo() {
  const out = [];
  const recorrer = (rel) => {
    const abs = resolve(RAIZ, rel);
    if (!existsSync(abs)) return;
    if (statSync(abs).isDirectory()) { for (const n of readdirSync(abs).sort()) recorrer(rel + '/' + n); return; }
    out.push(rel);
  };
  for (const dir of ['assets/js/domain', 'assets/js/data', 'assets/js/ui']) {
    for (const n of readdirSync(resolve(RAIZ, dir)).sort()) if (n.startsWith('mensajes')) recorrer(dir + '/' + n);
  }
  for (const f of ['pages/mensajes.html', 'assets/css/mensajes.css', 'assets/css/mensajes-burbuja.css', 'tests-rules/mensajes.rules.test.js']) recorrer(f);
  for (const n of readdirSync(resolve(RAIZ, 'tests')).sort()) if (n.startsWith('mensajes_')) recorrer('tests/' + n);
  return out;
}
/** [«archivo:línea U+XXXX»…] de lo que trae crudo. */
function invisiblesCrudos(nombre, texto) {
  const out = [];
  texto.split('\n').forEach((l, i) => {
    for (const ch of l) if (INVISIBLES.test(ch)) out.push(nombre + ':' + (i + 1) + ' U+' + ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0'));
  });
  return out;
}

describe('convenciones-4 · ningún archivo del módulo Mensajes trae CRUDOS U+200B–U+200F, U+202A–U+202E, U+2060–U+2069 ni U+FEFF', () => {
  test('todos los archivos del módulo, escapados', () => {
    const lista = archivosDelModulo();
    for (const f of ['assets/js/domain/mensajes.js', 'assets/js/domain/mensajes_textos.js', 'assets/js/data/mensajes.js', 'pages/mensajes.html',
      'assets/css/mensajes.css', 'assets/css/mensajes-burbuja.css', 'assets/js/ui/mensajes/burbuja.js', 'tests/mensajes_burbuja.test.js',
      'tests/mensajes_dominio.test.js', 'tests/mensajes_dobles.js', 'tests-rules/mensajes.rules.test.js']) {
      assert.ok(lista.includes(f), 'la lista no ve ' + f);
    }
    assert.ok(lista.some((f) => f.startsWith('assets/js/ui/mensajes/')), 'la lista no ve la carpeta ui/mensajes');
    const malos = lista.flatMap((f) => invisiblesCrudos(f, leer(f)));
    assert.deepEqual(malos, [], 'escríbalos escapados (\\u202E…): ' + malos.join(', '));
  });
  test('control: el detector ve cada rango crudo y no ve el escapado', () => {
    for (const cp of [0x200B, 0x200F, 0x202A, 0x202E, 0x2060, 0x2066, 0x2069, 0xFEFF]) {
      assert.equal(invisiblesCrudos('x', 'a' + String.fromCodePoint(cp) + 'b').length, 1, cp.toString(16));
    }
    assert.deepEqual(invisiblesCrudos('x', "const s = 'Informe\\u202Efdp.apk';"), []);
    assert.deepEqual(invisiblesCrudos('x', 'a b‐c⁰d'), [], 'los vecinos de los rangos no cuentan');
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// reglas-1 · el «relleno» tardío de un archivo es un límite CONOCIDO y anotado (la subida no mira el mensaje: 3.er documento)
// ═════════════════════════════════════════════════════════════════════════════
describe('storage.rules · el límite conocido del relleno tardío queda escrito en la cabecera del bloque', () => {
  test('la cabecera lo nombra y apunta a la marca de la página; la regla de subida sigue con 2 documentos', () => {
    assert.match(BLOQUE_ST, /LÍMITE CONOCIDO[\s\S]*NO comprueba que el mensaje todavía no exista[\s\S]*timeCreated[\s\S]*Archivo\s*(\/\/\s*)?agregado después del envío/);
    assert.match(BLOQUE_ST, /archivoAgregadoDespues de assets\/js\/domain\/mensajes\.js/);
    assert.ok(!/mensajes\/\$\(msgId\)/.test(sinComentarios(BLOQUE_ST)), 'la subida no lee el mensaje (sería el 3.er documento)');
  });
});
