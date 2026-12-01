// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — FACTURACIÓN · las MARCAS CON CONTEXTO de los programas publicados (99 §240)
// ──────────────────────────────────────────────────────────────────────────────
// Cada dato que el programa de un generador traía escrito se publica como una marca `__SGM_DATO_NN__` y su valor vive
// solo en Firestore (APP_DATA.__extra). Al abrir el generador, la marca se cambia por su valor ANTES de compilar.
// Un valor no puede salirse del lugar donde va: cada marca tiene su CONTEXTO (en qué parte del programa está: una
// cadena entre comillas simples, una plantilla «`», un texto JSX, un comentario, una expresión regular…) y cada
// contexto tiene su propia CLASE de caracteres permitidos: la base (letras, cifras, espacio, «.», «,», «·», «-») MÁS
// solo lo que de verdad necesitan los valores reales, y NUNCA lo que puede cerrar ese contexto (en '…': ni «'» ni «\»;
// en una plantilla: ni «`» ni «\» ni «$»; en texto JSX: ni llaves ni «<» «>»; en una expresión regular: SOLO la base y
// «\.»). Ningún contexto admite saltos de línea, U+2028/U+2029 ni caracteres de control.
//   · El contexto de cada marca lo DERIVA un analizador real al publicar el programa (scripts/facturacion-programa.mjs:
//     Babel 7.25.0, el mismo de los originales, para el programa; `tokensCss` para los estilos) y queda escrito en
//     assets/facturacion/<id>/marcas.json (tabla pública). La prueba estática lo vuelve a derivar y falla si no coincide.
//   · La carga (domain/facturacion_carga.js) solo acepta, en el lugar de cada marca, un valor de la clase de esa marca;
//     al abrir (domain/facturacion_generadores.js restaurarPrograma) se vuelve a exigir, y además, antes de montar, el
//     programa restaurado debe tener la MISMA secuencia de tipos de token que el publicado (`mismaFormaJs`, con el Babel
//     de la página) y los estilos lo mismo (`mismaFormaCss`): si un valor se saliera de su lugar, no abre y lo dice.
// Puro: sin DOM ni Firebase (el analizador de JavaScript se INYECTA). Archivo NUEVO (L-102).
// ══════════════════════════════════════════════════════════════════════════════

/** Una marca: `__SGM_DATO_07__` (2 o 3 dígitos). */
export const RE_MARCA = /__SGM_DATO_(\d{2,3})__/g;
export const marca = (k) => `__SGM_DATO_${k}__`;
/** Largo máximo de un valor (el más largo de los reales, una descripción de alcance, tiene ~210). */
export const TOPE_VALOR = 240;

/** La base de siempre (dentro de una clase de caracteres): letras (con tildes), cifras, espacio, «.», «,», «·», «-». */
const BASE = String.raw`\p{L}\p{N} .,·\-`;

/**
 * Los contextos. `extra`: lo que se suma a la base en ese contexto, SOLO lo que piden los valores reales de los 7
 * originales (medido el 2026-11-30): «/» de matrículas y fechas (en plantillas, atributos JSX y comentarios de línea),
 * «–» de un recorrido entre subestaciones (en una plantilla) y, entre comillas dobles, «/», «(», «)» y «'» de las frases
 * de alcance del catálogo («66/110», «Y/O», «(DGA)», «PCB'S»: ninguno cierra «"…"»); `punto`: admite la secuencia «\.»
 * (solo la expresión regular: un punto escapado); `nucleo: 'nombre'`: un nombre de JavaScript (\p{ID_Start} seguido de
 * \p{ID_Continue}: la clave o la propiedad, sin corchetes, de un objeto que se define o se lee; contextosJs no acepta otro
 * lugar: ver claseDe).
 * `cierres`: lo que cerraría ese contexto o lo volvería programa (la prueba exige que la clase NO lo admita).
 */
export const CONTEXTOS = Object.freeze({
  'js-comilla-simple': Object.freeze({ nombre: "texto entre comillas simples ('…')", extra: '', cierres: "'\\\n\r\u2028\u2029" }),
  'js-comilla-doble': Object.freeze({ nombre: 'texto entre comillas dobles ("…")', extra: "/()'", cierres: '"\\\n\r\u2028\u2029' }),
  'js-plantilla': Object.freeze({ nombre: 'plantilla `…` (fuera de ${…})', extra: '/–', cierres: '`\\$' }),
  'jsx-texto': Object.freeze({ nombre: 'texto JSX', extra: '', cierres: '{}<>' }),
  'jsx-atributo': Object.freeze({ nombre: 'valor de un atributo JSX ("…")', extra: '/', cierres: '"\'{}<>' }),
  'js-comentario-bloque': Object.freeze({ nombre: 'comentario de bloque (/* … */)', extra: '', cierres: '*/' }),
  'js-comentario-linea': Object.freeze({ nombre: 'comentario de línea (// …)', extra: '/', cierres: '\n\r\u2028\u2029' }),
  'js-regex': Object.freeze({ nombre: 'expresión regular (/…/)', extra: '', punto: true, cierres: '/\\[]()|*+?{}^$' }),
  'js-nombre': Object.freeze({ nombre: 'nombre de una clave o propiedad', nucleo: 'nombre', cierres: ' .-,;:()[]{}=+\'"`' }),
  'css-comentario': Object.freeze({ nombre: 'comentario de los estilos (/* … */)', extra: '', cierres: '*/<' })
});

const own = (o, k) => o != null && Object.prototype.hasOwnProperty.call(o, k);
const escClase = (s) => String(s).replace(/[\\\]^-]/g, '\\$&');

const CLASES = new Map();
/**
 * La clase de una marca que está en `contextos` (todos los lugares donde aparece): la INTERSECCIÓN de las de cada
 * contexto. {unidad (fuente de una expresión para UNA unidad de valor), re (el valor entero), nombre} o null si la lista
 * está vacía o trae un contexto desconocido.
 *
 * Con 'js-nombre' entre los contextos NO se hace la intersección: la clase es la de un NOMBRE de JavaScript y nada más
 * (`nombre: true`): el primer carácter de \p{ID_Start} (letras), los demás de \p{ID_Continue} (letras, cifras, «_», marcas
 * que se combinan con una letra y los unidores invisibles U+200C/U+200D), hasta TOPE_VALOR. Qué asegura y qué no:
 *   · el valor es UN nombre: no puede salirse de su lugar ni volverse otro código; solo elige QUÉ propiedad se nombra
 *     ahí (también una palabra reservada como `if`, que desde ES5 vale como nombre de propiedad);
 *   · contextosJs da 'js-nombre' SOLO a (1) la clave sin corchetes, no abreviada, de una propiedad de un objeto
 *     (`{ b: … }`, también en una desestructuración, donde elige qué se lee), y (2) la propiedad sin corchetes de `a.b` /
 *     `a?.b` que se LEE, si en ese mismo lugar no se ESCRIBE ni se LLAMA (99 §240 r4 y r5). Escribir: `a.b = …` (y `+=`,
 *     `??=`…), `a.b++`, `++a.b`, `delete a.b`, `for (a.b in/of …)` y ser destino de una desestructuración (`({y: a.b} = o)`,
 *     `[a.b] = o`). Llamar: que lo leído llegue a donde algo se llama: `a.b()`, `a?.b()`, `a.b?.()`, `new a.b`, `a.b\`…\``;
 *     por `.call`/`.apply`/`.bind`, también encadenados (`a.b.call.call(o)`); a través de `( , )`, `||`, `&&`, `??`, `?:` o
 *     una asignación (`(g = a.b)()`); metido en un `[…]` que se indexa o en un `{…}` del que se lee (`[a.b][0]()`,
 *     `({f: a.b}).f()`); o como valor de un atributo JSX que React llama o pone como HTML (`onClick={a.b}`, cualquier
 *     `on…`, `ref={a.b}`, `dangerouslySetInnerHTML={a.b}`). En esos mismos lugares con corchetes, una
 *     marca en una cadena o plantilla de lo que va entre ellos (`a['b']()`, `a["b"] = …`, `a[\`b\`]()`, `a['x' + 'b']()`)
 *     no tiene clase: no se publica (leer `a['b']` sí: ahí sigue siendo una cadena);
 *   · lo que NO sigue (ahí corre el programa del original, con otra propiedad nombrada): lo leído que se guarda en una
 *     variable y se llama después, que se pasa a una función (`usar(a.b)`, también como función que esa otra llame), que
 *     se esparce (`...a.b`), se devuelve o se espera (`return`, `await`, `yield`); leer de lo leído otra propiedad y
 *     llamarla o escribirla (`a.b.c()`, `a.b.c = …`); ni lo que el programa, el motor o React hagan con un objeto cuya
 *     clave se definió (con una función como valor, una clave `toString`, `then`, `toJSON` u `onClick` la llamaría alguno
 *     de ellos). Hoy hay 2 marcas 'js-nombre', APPLUS 25 y 26: las claves de la tabla FIRMANTES (su valor es un objeto con
 *     datos) y una lectura `FIRMANTES[k] || FIRMANTES.b` que va a una constante;
 *   · \p{ID_Continue} no tiene NINGUNO de los `cierres` de los demás contextos (comillas, «\», «$», «`», llaves,
 *     corchetes, paréntesis, «<» «>», «*», «/», «|», «+», «?», «^», «.», espacios ni saltos de línea; lo revisa
 *     tests/facturacion_carga.test.js): si la misma marca está además en una cadena, un comentario o un texto JSX, el
 *     valor tampoco lo puede cerrar ahí;
 *   · no puede empezar por «_» ni «$» (no están en \p{ID_Start}): nada de `__proto__`; y deja fuera lo que \p{L}\p{N}
 *     dejaba pasar y no es de un nombre (como «²» o «㈠»);
 *   · la clase la decide el Unicode del motor de JavaScript que la evalúa (la página o Node), no el de Babel 7.25.0: con
 *     el Node de hoy (Unicode 17), una letra nueva de Unicode 16 (p. ej. U+1E5D0) CABE en la clase y Babel 7.25.0 no la
 *     lee. A esa la frena SOLO la defensa por tokens (mismaFormaJs: el programa con ese valor ni se puede leer, así que no
 *     abre; lo prueba tests/facturacion_estatico.test.js), como en toda marca: al abrir se niega lo que cambie la forma
 *     del programa.
 */
export function claseDe(contextos) {
  if (!Array.isArray(contextos) || contextos.length === 0 || contextos.some((c) => typeof c !== 'string' || !own(CONTEXTOS, c))) return null;
  const clave = [...new Set(contextos)].sort().join('|');
  if (CLASES.has(clave)) return CLASES.get(clave);
  const defs = clave.split('|').map((c) => CONTEXTOS[c]);
  const nombre = defs.some((d) => d.nucleo === 'nombre');
  const extras = nombre ? '' : [...(defs[0].extra || '')].filter((ch) => defs.every((d) => (d.extra || '').includes(ch))).join('');
  const punto = !nombre && defs.every((d) => d.punto === true);
  // Un nombre (ver arriba): \p{ID_Start} y después \p{ID_Continue}; sin la base ni los `extra` de los otros contextos.
  const caracteres = nombre ? String.raw`\p{ID_Continue}` : BASE + escClase(extras);
  const unidad = (punto ? String.raw`\\\.|` : '') + `[${caracteres}]`;
  const re = nombre
    ? new RegExp(`^\\p{ID_Start}\\p{ID_Continue}{0,${TOPE_VALOR - 1}}$`, 'u')
    : new RegExp(`^(?:${unidad}){1,${TOPE_VALOR}}$`, 'u');
  const c = Object.freeze({ unidad, re, nombre, unidadEn: new RegExp(`(?:${unidad})`, 'uy') });
  CLASES.set(clave, c);
  return c;
}

/** ¿`v` cabe en el lugar de una marca que está en `contextos`? (sin contextos conocidos: no) */
export function valorSeguro(v, contextos) {
  const c = claseDe(contextos);
  return !!c && typeof v === 'string' && c.re.test(v);
}

/** Largo (en unidades de texto) de una unidad de valor de la clase `c` que empieza en `q`, o 0. */
export function unidadEn(texto, q, c) {
  c.unidadEn.lastIndex = q;
  const m = c.unidadEn.exec(texto);
  return m ? m[0].length : 0;
}

export class ErrorContexto extends Error {
  constructor(mensaje) { super(mensaje); this.name = 'ErrorContexto'; }
}

// ── La tabla publicada (assets/facturacion/<id>/marcas.json) ──────────────────────────────────────────────────
/** Los tipos de dato de una marca: «privado» (personas, cédulas, NIT, pedidos, valores, OT, series) o «acta» (textos de
 * actas anteriores y del catálogo: fechas, periodos, matrículas, descripciones, cantidades, alcances). */
export const TIPOS_MARCA = Object.freeze(['privado', 'acta']);

/**
 * La tabla de marcas leída del JSON publicado, validada: {programa:{sha256, marcas}, estilos:{sha256, marcas}, tipos}.
 * `marcas`: {NN: [contexto…]}; `tipos`: {NN: 'privado'|'acta'}. Con `id`, exige que sea la de ese generador. Lanza
 * ErrorContexto si la forma no es la esperada.
 */
export function leerTablaMarcas(texto, id) {
  let t;
  try { t = typeof texto === 'string' ? JSON.parse(texto) : texto; } catch (_) { throw new ErrorContexto('La tabla de marcas publicada no se puede leer.'); }
  const mal = (que) => { throw new ErrorContexto('La tabla de marcas publicada no es válida (' + que + ').'); };
  if (!t || typeof t !== 'object') mal('no es un objeto');
  if (id !== undefined && t.generador !== id) mal('es de otro generador');
  const parte = (p, q) => {
    if (!p || typeof p !== 'object' || !/^[0-9a-f]{64}$/.test(String(p.sha256)) || !p.marcas || typeof p.marcas !== 'object') mal(q);
    const out = {};
    for (const [k, v] of Object.entries(p.marcas)) {
      if (!/^\d{2,3}$/.test(k) || !claseDe(v)) mal(`${q}, marca ${k}`);
      out[k] = Object.freeze([...v]);
    }
    return Object.freeze({ sha256: p.sha256, marcas: Object.freeze(out) });
  };
  const tipos = {};
  for (const [k, v] of Object.entries(t.tipos || {})) {
    if (!/^\d{2,3}$/.test(k) || !TIPOS_MARCA.includes(v)) mal(`tipo de la marca ${k}`);
    tipos[k] = v;
  }
  return Object.freeze({ programa: parte(t.programa, 'programa'), estilos: parte(t.estilos, 'estilos'), tipos: Object.freeze(tipos) });
}

// ── Estilos: un tokenizador de CSS (Syntax Level 3, lo necesario) ─────────────────────────────────────────────
/**
 * Los tokens de un CSS: [{tipo, desde, hasta}] con tipo 'comentario' | 'cadena' | 'espacio' | 'palabra' | 'signo'.
 * Comentario sin cerrar: hasta el final; cadena: con sus escapes, termina en su comilla o en un salto de línea.
 */
export function tokensCss(css) {
  const t = String(css);
  const out = [];
  let i = 0;
  while (i < t.length) {
    const ch = t[i];
    const desde = i;
    if (ch === '/' && t[i + 1] === '*') {
      const f = t.indexOf('*/', i + 2);
      i = f < 0 ? t.length : f + 2;
      out.push({ tipo: 'comentario', desde, hasta: i });
    } else if (ch === '"' || ch === "'") {
      i++;
      while (i < t.length && t[i] !== ch && t[i] !== '\n') i += t[i] === '\\' ? 2 : 1;
      if (t[i] === ch) i++;
      out.push({ tipo: 'cadena', desde, hasta: Math.min(i, t.length) });
    } else if (/\s/.test(ch)) {
      while (i < t.length && /\s/.test(t[i])) i++;
      out.push({ tipo: 'espacio', desde, hasta: i });
    } else if (/[\w\-\u0080-\uFFFF]/.test(ch)) {
      while (i < t.length && /[\w\-\u0080-\uFFFF]/.test(t[i])) i++;
      out.push({ tipo: 'palabra', desde, hasta: i });
    } else {
      i++;
      out.push({ tipo: 'signo:' + ch, desde, hasta: i });
    }
  }
  return out;
}

/**
 * {NN: [contexto…]} de las marcas de un CSS. Lanza ErrorContexto si una marca no está en un comentario, o si los estilos
 * traen algo que `tokensCss` no entiende y que podría esconder dónde empieza un comentario (99 §240): un `url(` sin
 * comillas o una «\\» fuera de una cadena o de un comentario. Así el script que publica se NIEGA en vez de adivinar.
 */
export function contextosCss(css) {
  const t = String(css);
  const toks = tokensCss(t);
  const sig = (i) => { let j = i + 1; while (j < toks.length && toks[j].tipo === 'espacio') j++; return toks[j]; };
  toks.forEach((x, i) => {
    const linea = () => t.slice(0, x.desde).split('\n').length;
    if (x.tipo === 'signo:\\') throw new ErrorContexto(`Los estilos traen una «\\» fuera de una cadena (línea ${linea()}): no se publican así.`);
    if (x.tipo === 'palabra' && /^url$/i.test(t.slice(x.desde, x.hasta)) && toks[i + 1] && toks[i + 1].tipo === 'signo:(' && (!sig(i + 1) || sig(i + 1).tipo !== 'cadena')) {
      throw new ErrorContexto(`Los estilos traen un url( sin comillas (línea ${linea()}): no se publican así (póngale comillas).`);
    }
  });
  const out = {};
  for (const m of t.matchAll(RE_MARCA)) {
    const a = m.index;
    const b = a + m[0].length;
    const tok = toks.find((x) => x.desde <= a && b <= x.hasta);
    if (!tok || tok.tipo !== 'comentario') throw new ErrorContexto(`La marca ${m[1]} de los estilos no está dentro de un comentario (está en: ${tok ? tok.tipo : 'nada'}): no hay clase para ese lugar.`);
    (out[m[1]] = out[m[1]] || new Set()).add('css-comentario');
  }
  return ordenar(out);
}

/** ¿Los dos CSS tienen la misma secuencia de tipos de token? (el contenido de comentarios y cadenas no cuenta) */
export function mismaFormaCss(publicado, restaurado) {
  const a = tokensCss(publicado).map((x) => x.tipo === 'palabra' ? 'palabra' : x.tipo);
  const b = tokensCss(restaurado).map((x) => x.tipo === 'palabra' ? 'palabra' : x.tipo);
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

// ── Programa: con el árbol y los tokens de Babel (inyectado) ──────────────────────────────────────────────────
/**
 * El analizador de un programa con el Babel standalone de los originales (7.25.0): JSX, sin transformar nada, con los
 * tokens (comentarios incluidos). `Babel` es window.Babel en la página o el de scripts/facturacion-babel.mjs en Node.
 */
export function parsearConBabel(Babel) {
  if (!Babel || typeof Babel.transform !== 'function') throw new ErrorContexto('No hay analizador (Babel) para revisar el programa.');
  return (codigo) => Babel.transform(String(codigo), {
    ast: true, code: false, babelrc: false, configFile: false, sourceType: 'script',
    plugins: ['syntax-jsx'], parserOpts: { tokens: true }
  }).ast;
}

const tipoToken = (t) => (typeof t.type === 'string' ? t.type : (t.type && t.type.label) || '?');
const SALTAR = new Set(['loc', 'extra', 'tokens', 'comments', 'leadingComments', 'trailingComments', 'innerComments', 'range']);

/** Los nodos del árbol, cada uno con su padre y la clave del padre donde está (iterativo: un programa grande no agota la pila). */
function recorrer(raiz, fn) {
  const pila = [[raiz, null, null]];
  while (pila.length) {
    const [n, padre, clave] = pila.pop();
    if (!n || typeof n !== 'object') continue;
    if (Array.isArray(n)) { for (const x of n) pila.push([x, padre, clave]); continue; }
    const nodo = typeof n.type === 'string';
    if (nodo) fn(n, padre, clave);
    for (const k of Object.keys(n)) {
      if (SALTAR.has(k)) continue;
      const v = n[k];
      if (v && typeof v === 'object') pila.push([v, nodo ? n : padre, nodo ? k : clave]);
    }
  }
}

const esMiembro = (x) => !!x && (x.type === 'MemberExpression' || x.type === 'OptionalMemberExpression');
/** El nombre de la propiedad de `a.b` o `a['b']` (o null si es calculada con otra cosa). */
const nombreDePropiedad = (m) => {
  if (!m.computed && m.property && m.property.type === 'Identifier') return m.property.name;
  if (m.computed && m.property && m.property.type === 'StringLiteral') return m.property.value;
  return null;
};
const nombreDeAtributo = (a) => (a && a.name ? (a.name.type === 'JSXNamespacedName' ? a.name.name.name : a.name.name) : '');
/** Los atributos JSX cuyo valor React LLAMA (`on…`: manejadores; `ref`: la función de referencia) o pone como HTML. */
const ATRIBUTOS_QUE_LLAMAN = /^(?:on.*|ref|dangerouslySetInnerHTML)$/i;

/**
 * 99 §240 r5: ¿el VALOR de la lectura `n` llega, en ese mismo lugar del programa, a donde algo se LLAMA? Sube por lo que
 * deja pasar el valor tal cual: `( , )` (el último), `||` `&&` `??`, `?:` (no la condición), una asignación (su valor es el
 * de la derecha), `x.call` / `x.apply` / `x.bind` (llamarlos es llamar a x), y un `[…]` que se indexa o un `{…}` del que se
 * lee. Llega si termina en lo que se llama (`f()`, `f?.()`, `new f`, f`…`) o en un atributo JSX que React llama o pone
 * como HTML (`onClick={f}`, `ref={f}`, `dangerouslySetInnerHTML={f}`). No
 * sigue variables, argumentos, `return` ni lecturas de otra propiedad (`x.y`): ver el comentario de claseDe.
 */
function seLlama(n, padres) {
  let x = n;
  for (let i = 0; i < 10000; i++) {
    const { p, k } = padres.get(x) || {};
    if (!p) return false;
    switch (p.type) {
      case 'CallExpression': case 'OptionalCallExpression': case 'NewExpression': return k === 'callee';
      case 'TaggedTemplateExpression': return k === 'tag';
      case 'JSXExpressionContainer': { const a = (padres.get(p) || {}).p; return !!a && a.type === 'JSXAttribute' && ATRIBUTOS_QUE_LLAMAN.test(nombreDeAtributo(a)); }
      case 'SequenceExpression': if (p.expressions[p.expressions.length - 1] !== x) return false; break;
      case 'LogicalExpression': case 'ParenthesizedExpression': break;
      case 'ConditionalExpression': if (k === 'test') return false; break;
      case 'AssignmentExpression': if (k !== 'right') return false; break;
      case 'ArrayExpression': case 'ObjectExpression': break;
      case 'ObjectProperty': if (k !== 'value' || ((padres.get(p) || {}).p || {}).type !== 'ObjectExpression') return false; break;
      case 'MemberExpression': case 'OptionalMemberExpression':
        if (k !== 'object') return false;
        if (['call', 'apply', 'bind'].includes(nombreDePropiedad(p))) break;
        if (x.type === 'ObjectExpression' || (x.type === 'ArrayExpression' && p.computed)) break;
        return false;
      default: return false;
    }
    x = p;
  }
  return false;
}

/**
 * 99 §240 r5: ¿`n` se ESCRIBE o se BORRA en ese lugar? `n = …` (y `+=`, `??=`…), `n++`/`++n`, `delete n`, `for (n in/of …)`
 * y ser destino de una desestructuración (`({y: n} = o)`, `[n] = o`, `[n = 1] = o`, `[...n] = o`).
 */
function seEscribe(n, padres) {
  let x = n;
  for (let i = 0; i < 10000; i++) {
    const { p, k } = padres.get(x) || {};
    if (!p) return false;
    switch (p.type) {
      case 'AssignmentExpression': return k === 'left';
      case 'UpdateExpression': return true;
      case 'UnaryExpression': return p.operator === 'delete';
      case 'ForInStatement': case 'ForOfStatement': return k === 'left';
      case 'ArrayPattern': case 'ObjectPattern': case 'RestElement': case 'ParenthesizedExpression': break;
      case 'AssignmentPattern': if (k !== 'left') return false; break;
      case 'ObjectProperty': if (k !== 'value' || ((padres.get(p) || {}).p || {}).type !== 'ObjectPattern') return false; break;
      default: return false;
    }
    x = p;
  }
  return false;
}

const ordenar = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, [...o[k]].sort()]));

/**
 * {NN: [contexto…]} de las marcas de un programa, a partir de su árbol de Babel (`ast`, con tokens). Lanza
 * ErrorContexto si una marca está en un lugar sin clase (p. ej. pegada a otro nombre o en el nombre de una etiqueta JSX).
 */
export function contextosJs(codigo, ast) {
  const t = String(codigo);
  const toks = [...(ast.tokens || [])].filter((x) => tipoToken(x) !== 'eof').sort((a, b) => a.start - b.start);
  if (!toks.some((x) => /^Comment/.test(tipoToken(x)))) for (const c of ast.comments || []) toks.push(c);
  toks.sort((a, b) => a.start - b.start);
  const atributos = new Set();
  // Los únicos nombres donde puede ir una marca (99 §240): la clave sin corchetes de una propiedad (no abreviada: en
  // `{ x }` la clave es también una variable) o la propiedad sin corchetes de `a.b` / `a?.b`. Una variable o una
  // función no: su valor cambiaría a qué se llama. Tampoco la propiedad que se LLAMA (99 §240 r4: `a.b()`…; r5: también
  // lo que llega a una llamada por `( , )`, `||`, `?:`, `[…][i]`, `.call.call`, un atributo JSX `on…`/`ref`: `seLlama`) ni la
  // que se ESCRIBE o se BORRA (99 §240 r5: `seEscribe`): el valor elegiría qué se ejecuta o qué se cambia. Con corchetes
  // y una cadena (`a['b']()`, `a["b"] = …`) en esos mismos lugares, la marca de la cadena tampoco tiene clase.
  const nombres = new Set();
  const peligro = new Map();       // inicio de la propiedad sin corchetes → 'llama' | 'escribe'
  const corchetes = [];            // [desde, hasta, 'llama' | 'escribe'] de lo que va entre corchetes en esos lugares
  const miembros = [];
  const padres = new Map();
  recorrer(ast.program || ast, (n, padre, clave) => {
    padres.set(n, { p: padre, k: clave });
    if (n.type === 'JSXAttribute' && n.value && n.value.type === 'StringLiteral') atributos.add(n.value.start);
    if (n.type === 'ObjectProperty' && !n.computed && !n.shorthand && n.key && n.key.type === 'Identifier') nombres.add(n.key.start);
    if (esMiembro(n) && n.property) miembros.push(n);
  });
  for (const n of miembros) {
    const motivo = seEscribe(n, padres) ? 'escribe' : (seLlama(n, padres) ? 'llama' : null);
    if (!n.computed && n.property.type === 'Identifier') {
      nombres.add(n.property.start);
      if (motivo) peligro.set(n.property.start, motivo);
    } else if (n.computed && motivo) corchetes.push([n.property.start, n.property.end, motivo]);
  }
  const buscar = (a) => {
    let lo = 0;
    let hi = toks.length - 1;
    let r = null;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (toks[mid].start <= a) { r = toks[mid]; lo = mid + 1; } else hi = mid - 1;
    }
    return r;
  };
  const out = {};
  for (const m of t.matchAll(RE_MARCA)) {
    const a = m.index;
    const b = a + m[0].length;
    const tok = buscar(a);
    const tipo = tok ? tipoToken(tok) : 'nada';
    if (!tok || tok.end < b) throw new ErrorContexto(`La marca ${m[1]} (línea ${t.slice(0, a).split('\n').length}) no cae entera dentro de un token.`);
    const linea = () => t.slice(0, a).split('\n').length;
    const enCorchetes = (tipo === 'string' || tipo === 'template') && corchetes.find(([d, h]) => d <= a && b <= h);
    if (enCorchetes) {
      throw new ErrorContexto(`La marca ${m[1]} (línea ${linea()}) va en el nombre entre corchetes de una propiedad que ` +
        (enCorchetes[2] === 'llama' ? "se llama (a['b'](), new a['b'](), (0, a['b'])()…): el dato elegiría qué se ejecuta" : "se escribe o se borra (a['b'] = …, delete a['b']…): el dato elegiría qué se cambia") +
        '. Ahí no puede ir un dato: no se acepta.');
    }
    let ctx = null;
    if (tipo === 'string') ctx = atributos.has(tok.start) ? 'jsx-atributo' : (t[tok.start] === "'" ? 'js-comilla-simple' : 'js-comilla-doble');
    else if (tipo === 'template') ctx = 'js-plantilla';
    else if (tipo === 'jsxText') ctx = 'jsx-texto';
    else if (tipo === 'CommentBlock') ctx = 'js-comentario-bloque';
    else if (tipo === 'CommentLine') ctx = 'js-comentario-linea';
    else if (tipo === 'regexp') ctx = 'js-regex';
    else if (tipo === 'name' && tok.start === a && tok.end === b) {
      if (!nombres.has(tok.start)) throw new ErrorContexto(`La marca ${m[1]} (línea ${linea()}) es un nombre que no es la clave ni la propiedad de un objeto (una variable o una función): no se acepta.`);
      if (peligro.get(tok.start) === 'llama') throw new ErrorContexto(`La marca ${m[1]} (línea ${linea()}) es el nombre de un método que se llama (a.b(), new a.b(), a.b.call(…), (0, a.b)(), (a.b || f)(), [a.b][0](), onClick={a.b}…): el dato elegiría qué se ejecuta, no se acepta.`);
      if (peligro.get(tok.start) === 'escribe') throw new ErrorContexto(`La marca ${m[1]} (línea ${linea()}) es el nombre de una propiedad que se escribe o se borra (a.b = …, a.b += …, a.b++, delete a.b, for (a.b of …), [a.b] = …): el dato elegiría qué se cambia, no se acepta.`);
      ctx = 'js-nombre';
    }
    if (!ctx) throw new ErrorContexto(`La marca ${m[1]} (línea ${linea()}) está en un lugar sin clase permitida (token «${tipo}»).`);
    (out[m[1]] = out[m[1]] || new Set()).add(ctx);
  }
  return ordenar(out);
}

/** La secuencia de tipos de token de un programa (comentarios incluidos; sin el contenido). */
export const firmaTokensJs = (ast) => (ast.tokens || []).map(tipoToken);

/**
 * ¿El programa restaurado tiene la MISMA secuencia de tipos de token que el publicado con las marcas? Si un valor se
 * hubiera salido de su cadena, comentario, texto o expresión regular, la secuencia cambia (o el programa ni se puede
 * leer): false. `parsear`: de `parsearConBabel`.
 */
export function mismaFormaJs(parsear, publicado, restaurado) {
  let a;
  let b;
  try { a = firmaTokensJs(parsear(publicado)); } catch (_) { return false; }
  try { b = firmaTokensJs(parsear(restaurado)); } catch (_) { return false; }
  return a.length === b.length && a.every((x, i) => x === b[i]);
}
