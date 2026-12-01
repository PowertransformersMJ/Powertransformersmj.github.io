// Facturación, ronda 6 (99 §240): al corregir un generador con scripts/facturacion-programa.mjs, TODA PALABRA NUEVA EN LO
// PUBLICADO SE DECIDE (se niega por omisión): --literales (es un dato: se tapa), --palabras-publicas (no es un dato:
// queda a la vista) o --publico NN (lo nuevo que ocupa el lugar que perdió la marca NN). Un programa INVENTADO con sus
// estilos; todos los textos nuevos también son inventados («Quimeradoz», «Quimera», «Quintero»…).
//   · Por funciones (palabrasSinDecidir + lugaresPerdidos + decisiones, con Babel 7.25.0): los casos K, L, M y N de la
//     ronda 5 y un control por cada clase de token que pasa sola y por cada una que exige decisión; el LÍMITE medido.
//   · De punta a punta: el script DE VERDAD, en una copia mínima en la carpeta temporal (el original y las listas, fuera de
//     esa copia), con --escribir: sin decisión se niega y no escribe nada; con la decisión correcta publica sin el texto
//     nuevo a la vista, salvo lo declarado público. (Con el script de antes, ab4e4ad, estas pruebas fallan: salía con 0.)
// Vuelta 2 (r6): --publico NN decide SOLO el lugar de la marca (la línea que reemplaza a la suya y, en ella, el trozo que
// cambió alrededor de la marca), nunca otra línea del tramo ni un tramo del tope; las líneas se comparan sin los espacios
// de sus bordes (re-indentar no junta los tramos) y, dentro de un tramo, se cuenta por clase de lugar; una línea con una
// marca que solo se mueve no «pierde» nada; una palabra es todo lo que no es espacio ni signo ASCII (letras en círculo,
// caracteres invisibles…); y un nombre pasa solo si está publicado ENTERO.
// Babel se obtiene como en tests/facturacion_estatico.test.js: sin él, fuera de CI, se salta con un aviso; en CI falla.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { contextosJs, contextosCss } from '../assets/js/domain/facturacion_marcas.js';
import { cargarBabel, COPIA_BABEL } from '../scripts/facturacion-babel.mjs';
// Con «* as»: con un script que no tenga alguna de estas funciones, solo fallan las pruebas que la usan.
import * as S from '../scripts/facturacion-programa.mjs';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');

let babel = null;
let sinBabel = '';
before(async () => {
  try { babel = await cargarBabel(); } catch (e) { sinBabel = e.message; }
});
const conBabel = (t) => {
  if (babel) return true;
  if (process.env.CI) assert.fail('En CI hace falta Babel 7.25.0: ' + sinBabel);
  t.skip('sin Babel 7.25.0 (' + sinBabel + '): fuera de CI se salta');
  return false;
};

// ── El programa publicado (inventado) ──────────────────────────────────────────────────────────────────────────────
//   01: el ejemplo de un campo (atributo JSX, 1 lugar) · 02: un nombre (texto JSX y 2 cadenas) · 03: el autor de los
//   estilos (comentario CSS) · 04: un cargo (2 cadenas: la tabla FIRMANTES y `quien`).
const PUB = [
  'function Acta({ estado, poner }) {',
  '  return (',
  '    <div className="acta">',
  '      <label>Municipio</label>',
  '      <input value={estado.municipio} onChange={(e) => poner(e.target.value)}',
  '             placeholder="Ej. __SGM_DATO_01__..."/>',
  '      {/* separa el campo de la firma: un comentario bastante largo, para que cada marca tenga su contexto */}',
  '      <p className="firma">Firma: __SGM_DATO_02__</p>',
  '      {/* separa la firma del cierre: otro comentario bastante largo, para que cada marca tenga el suyo */}',
  '    </div>',
  '  );',
  '}',
  'const FIRMANTES = {',
  '  uno: {',
  "    nombre: '__SGM_DATO_02__',",
  "    cargo: '__SGM_DATO_04__',",
  "    sede: 'Sede Central',",
  '  },',
  '};',
  "const quien = { cargo: '__SGM_DATO_04__', nombre: '__SGM_DATO_02__' };",
  '// fin del programa de prueba',
  "ReactDOM.createRoot(document.getElementById('root')).render(<Acta/>);"
].join('\n');
const EST = '/* hecho por __SGM_DATO_03__ */\n/* separa el autor de las reglas: un comentario bastante largo, para que la marca tenga su contexto propio */\n' +
  ".acta { color: red; margin: 0; }\n.acta::after { content: 'x'; }";
const V = { '01': 'PUEBLO UNO, PUEBLO DOS', '02': 'Persona Ficticia', '03': 'Autor Ficticio', '04': 'Cargo Ficticio' };
const TIPOS = { '01': 'acta', '02': 'privado', '03': 'privado', '04': 'privado' };
const poner = (t) => t.replace(/__SGM_DATO_(\d{2,3})__/g, (_, k) => V[k]);
const ORIG = { programa: poner(PUB), estilos: poner(EST) };
/** El original con UN cambio (el trozo `de` está una sola vez). */
const cambiar = (de, a, q = 'programa', base = ORIG) => {
  assert.equal(base[q].split(de).length - 1, 1, 'el trozo a cambiar está una sola vez');
  return { ...base, [q]: base[q].replace(de, () => a) };
};
const FIN = '// fin del programa de prueba';
/** «QzPersona» escrita con caracteres INVISIBLES de etiqueta (U+E0000 + la letra): una sola palabra, de 9 caracteres. */
const ETIQUETAS = [...'QzPersona'].map((c) => String.fromCodePoint(0xE0000 + c.charCodeAt(0))).join('');
const agregar = (linea) => cambiar(FIN, FIN + '\n' + linea);
/** Ningún mensaje trae un valor ni un texto inventado. */
const sinValores = (m, ...nuevos) => { for (const t of [...Object.values(V), ...nuevos]) assert.ok(!String(m).includes(t), 'el mensaje no trae valores'); };

describe('99 §240 r6: PALABRAS — toda palabra nueva en lo publicado se decide (scripts/facturacion-programa.mjs, con Babel 7.25.0)', () => {
  const pub = { programa: PUB, estilos: EST };
  let tablaPub = null;
  const tabla = () => (tablaPub = tablaPub || { programa: { marcas: contextosJs(PUB, babel.parsear(PUB)) }, estilos: { marcas: contextosCss(EST) } });
  /** El camino del script (paso 1 → numerar → sanear → PALABRAS → LUGARES → decisiones), sin escribir nada. */
  const camino = ({ textos, conAnterior = true, lista = [], publicos = [], publicas = [] }) => {
    const r = S.valoresPublicados({ textos, pub, tablaPub: tabla(), tiposPublicados: TIPOS, anterior: conAnterior ? ORIG : null });
    if (r.error) return { error: r.error, paso: 1 };
    const n = S.numerarNuevos({ valores: r.valores, tipos: r.tipos, lista, textos, usadas: ['01', '02', '03', '04'], ultima: '04' });
    const saneado = { programa: S.sanear(textos.programa, n.valores), estilos: S.sanear(textos.estilos, n.valores) };
    const palabras = S.palabrasSinDecidir(pub, saneado, n.valores, babel.parsear);
    const lp = S.lugaresPerdidos(pub, saneado, n.valores, palabras);
    const d = S.decisiones({ perdidos: lp.perdidos, publicos, palabras, publicas });
    return { error: d.error, avisos: d.avisos, palabras, saneado, valores: n.valores, paso: 'palabras' };
  };
  const declarar = (...ps) => ps.map((palabra, i) => ({ linea: i + 1, n: 1, palabra }));
  const aLaVista = (r, t) => r.saneado.programa.includes(t) || r.saneado.estilos.includes(t);

  test('control: el original sin cambios no pide nada; MOVER líneas sin cambiar su texto tampoco (sin falsos positivos)', (t) => {
    if (!conBabel(t)) return;
    assert.deepEqual(camino({ textos: ORIG, conAnterior: false }).palabras, []);
    // Al mover, el contexto de la marca 04 cambia (su vecina es otra): hace falta --anterior, como en una corrección real.
    const movida = cambiar("    cargo: 'Cargo Ficticio',\n    sede: 'Sede Central',\n", "    sede: 'Sede Central',\n    cargo: 'Cargo Ficticio',\n");
    const r = camino({ textos: movida });
    assert.equal(r.error, null);
    assert.deepEqual(r.palabras, []);
    const lejos = cambiar("const quien = { cargo: 'Cargo Ficticio', nombre: 'Persona Ficticia' };\n", '');
    const mov2 = { ...lejos, programa: lejos.programa.replace('function Acta', () => "const quien = { cargo: 'Cargo Ficticio', nombre: 'Persona Ficticia' };\nfunction Acta") };
    const r2 = camino({ textos: mov2 });
    assert.equal(r2.error, null);
    assert.deepEqual(r2.palabras, [], 'una línea con dos marcas que se mueve lejos, igual');
  });

  test('pasan SOLOS (no pueden traer un dato del original): palabras reservadas, nombres ya publicados, etiquetas y atributos JSX ya publicados; en los estilos, propiedades, selectores y valores sin cifras ya publicados', (t) => {
    if (!conBabel(t)) return;
    for (const [que, textos] of [
      ['palabras reservadas', agregar('if (poner) { poner(null); } else { poner(true); }')],
      ['nombres ya publicados', agregar('poner(estado.municipio);')],
      ['etiqueta y atributo JSX ya publicados', agregar('poner(<div className={estado.municipio} />);')],
      ['propiedad, selector y valor de los estilos ya publicados', cambiar('.acta { color: red; margin: 0; }', '.acta { color: red; margin: 0; }\n.acta { color: red; }', 'estilos')]
    ]) {
      const r = camino({ textos, conAnterior: false });
      assert.deepEqual(r.palabras, [], que);
      assert.equal(r.error, null, que);
    }
  });

  test('EXIGEN decisión (una palabra inventada en cada clase de lugar): cadena, plantilla, texto JSX, atributo JSX, comentarios, expresión regular, número, nombre NUEVO; en los estilos, comentario, cadena, número y nombre nuevo', (t) => {
    if (!conBabel(t)) return;
    for (const [que, textos, palabra, lugar] of [
      ['cadena', agregar("poner('Quimera');"), 'Quimera', /una cadena/],
      ['plantilla', agregar('poner(`Quimera`);'), 'Quimera', /una plantilla/],
      ['texto JSX', agregar('poner(<p>Quimera</p>);'), 'Quimera', /un texto JSX/],
      ['atributo JSX', agregar('poner(<p className="Quimera" />);'), 'Quimera', /atributo JSX/],
      ['comentario de línea', agregar('// Quimera'), 'Quimera', /un comentario/],
      ['comentario de bloque', agregar('/* Quimera */'), 'Quimera', /un comentario/],
      ['expresión regular', agregar('poner(/Quimera/);'), 'Quimera', /una expresión regular/],
      ['número', agregar('poner(4242);'), '4242', /un número/],
      ['nombre NUEVO del código', agregar('poner(estado.quimera);'), 'quimera', /un nombre del código/],
      ['etiqueta JSX nueva', agregar('poner(<Quimera />);'), 'Quimera', /etiqueta o de atributo JSX/],
      ['comentario de los estilos', cambiar('.acta { color: red; margin: 0; }', '.acta { color: red; margin: 0; }\n/* Quimera */', 'estilos'), 'Quimera', /un comentario de los estilos/],
      ['cadena de los estilos', cambiar("content: 'x'", "content: 'Quimera'", 'estilos'), 'Quimera', /una cadena de los estilos/],
      ['número de los estilos', cambiar('margin: 0;', 'margin: 7px;', 'estilos'), '7px', /un número/],
      ['nombre nuevo de los estilos', cambiar('color: red;', 'color: red; quimera: red;', 'estilos'), 'quimera', /un nombre de los estilos/],
      // r6, vuelta 2 (B2): lo que no es letra ni cifra ASCII también forma palabra (antes no se contaba y salía con 0).
      ['letras en círculo en un comentario', agregar('// \u24C6\u24E9\u24C5\u24D4\u24E1'), '\u24C6\u24E9\u24C5\u24D4\u24E1', /un comentario/],
      ['letras en círculo en un texto JSX', agregar('poner(<p>\u24C6\u24E9\u24C5</p>);'), '\u24C6\u24E9\u24C5', /un texto JSX/],
      ['caracteres invisibles de etiqueta en un comentario', agregar('// ' + ETIQUETAS), ETIQUETAS, /un comentario/],
      ['un espacio especial entre los tokens', agregar('poner(\u00A0estado);'), '\u00A0', /un espacio especial entre los tokens del programa/],
      ['letras en círculo en una cadena de los estilos', cambiar("content: 'x'", "content: '\u24C6\u24E9\u24C5'", 'estilos'), '\u24C6\u24E9\u24C5', /una cadena de los estilos/],
      ['un espacio especial en los estilos', cambiar('color: red;', 'color:\u00A0red;', 'estilos'), '\u00A0', /un espacio o signo especial de los estilos/]
    ]) {
      const r = camino({ textos, conAnterior: false });
      assert.equal(r.palabras.length, 1, que);
      assert.equal(r.palabras[0].cuenta, palabra, que);
      assert.match(r.palabras[0].lugar, lugar, que);
      assert.match(r.error, /palabra NUEVA/, que);
      assert.match(r.error, /--palabras-publicas <archivo>/, que);
      assert.match(r.error, /--literales/, que);
      sinValores(r.error, palabra);
      const decidida = camino({ textos, conAnterior: false, publicas: declarar(palabra) });
      assert.equal(decidida.error, null, que + ' declarada pública');
      assert.ok(decidida.avisos.some((a) => /^una palabra nueva queda publicada tal cual, a la vista de todos, porque la declaró en --palabras-publicas:/.test(a)), que);
    }
  });

  test('una palabra que YA está publicada, pero una vez MÁS (su cuenta sube), también se decide', (t) => {
    if (!conBabel(t)) return;
    const r = camino({ textos: agregar("poner('Sede');"), conAnterior: false });
    assert.equal(r.palabras.length, 1);
    assert.equal(r.palabras[0].cuenta, 'Sede');
  });

  test('K1: dato nuevo JUNTO a una marca que se queda (el texto nuevo trae dentro el valor viejo): pide decidir; --publico de esa marca no sirve y lo explica', (t) => {
    if (!conBabel(t)) return;
    const textos = cambiar("const quien = { cargo: 'Cargo Ficticio',", "const quien = { cargo: 'Cargo Ficticio Quimeradoz',");
    assert.match(camino({ textos, conAnterior: false }).error, /^la marca 04 da textos distintos en sus lugares/);
    const r = camino({ textos });
    assert.equal(r.paso, 'palabras');
    assert.equal(r.palabras.length, 1);
    assert.deepEqual([r.palabras[0].archivo, r.palabras[0].linea, r.palabras[0].largo, r.palabras[0].junto], ['app.jsx', 20, 10, ['02', '04']]);
    assert.match(r.error, /^lo que se publicaría trae una palabra NUEVA .*junto a una marca que se queda/);
    assert.match(r.error, /app\.jsx línea 20, columna \d+ \(en el original: línea 20, columna \d+\): 1 palabra de 10 caracteres, en una cadena o un atributo JSX; en la línea de las marcas 02 y 04/);
    sinValores(r.error, 'Quimeradoz');
    // La posición en el original lleva justo a la palabra (sin que el script la muestre).
    const o = r.palabras[0].original;
    assert.equal(textos.programa.split('\n')[o.linea - 1].slice(o.columna - 1, o.columna - 1 + 10), 'Quimeradoz');
    const p04 = camino({ textos, publicos: ['04'] });
    assert.match(p04.error, /^--publico 04: la marca 04 no necesita esa decisión/);
    assert.match(p04.error, /Las palabras nuevas que hay junto a la marca 04, que se queda, no son de un lugar perdido: se deciden una por una, con --palabras-publicas/);
    const pub = camino({ textos, publicas: declarar('Quimeradoz') });
    assert.equal(pub.error, null);
    assert.ok(aLaVista(pub, 'Quimeradoz'), 'a la vista SOLO porque se declaró pública');
    const lit = camino({ textos, lista: ['Cargo Ficticio Quimeradoz'] });
    assert.equal(lit.error, null);
    assert.ok(!aLaVista(lit, 'Quimeradoz'));
  });

  test('K4/L3: dato nuevo junto a una marca, fuera de su clase («( )»): pide decidir SIN --anterior', (t) => {
    if (!conBabel(t)) return;
    for (const nuevo of ['Quimeradoz', 'Persona Quimerada Nueva']) {
      const textos = cambiar('Firma: Persona Ficticia</p>', `Firma: Persona Ficticia (${nuevo})</p>`);
      const r = camino({ textos, conAnterior: false });
      assert.equal(r.paso, 'palabras');
      assert.match(r.error, /palabras? NUEVAS?/);
      assert.ok(r.palabras.every((p) => p.linea === 8 && p.junto.includes('02')));
      sinValores(r.error, nuevo);
      const lit = camino({ textos, conAnterior: false, lista: [nuevo] });
      assert.equal(lit.error, null);
      assert.ok(!aLaVista(lit, nuevo));
    }
  });

  test('L1: dato nuevo junto a una marca con CHOQUE cuyo lugar conserva el valor viejo: con --anterior pide decidir', (t) => {
    if (!conBabel(t)) return;
    const textos = cambiar("    nombre: 'Persona Ficticia',", "    nombre: 'Persona Ficticia, Persona Quimerada Nueva',");
    assert.match(camino({ textos, conAnterior: false }).error, /^la marca 02 da textos distintos/);
    const r = camino({ textos });
    assert.deepEqual(r.palabras.map((p) => [p.linea, p.cuenta]), [[15, 'Persona'], [15, 'Quimerada'], [15, 'Nueva']]);
    assert.match(r.error, /^lo que se publicaría trae 3 palabras NUEVAS/);
    assert.match(r.error, /app\.jsx línea 15, columnas \d+, \d+, \d+ .*3 palabras \(de 7, 9 y 5 caracteres\), en una cadena o un atributo JSX; en la línea de la marca 02/);
    sinValores(r.error, 'Quimerada', 'Nueva');
    const lit = camino({ textos, lista: ['Persona Quimerada Nueva'] });
    assert.equal(lit.error, null);
    assert.ok(!aLaVista(lit, 'Quimerada'));
  });

  test('M1: la línea de una marca CAMBIA y además se MUEVE (cerca, con --anterior; o lejos, sin él): el texto nuevo pide decidir; --publico de esa marca no sirve', (t) => {
    if (!conBabel(t)) return;
    const cerca = cambiar("    cargo: 'Cargo Ficticio',\n    sede: 'Sede Central',\n", "    sede: 'Sede Central',\n    cargo: 'Cargo Quimeradoz Zeta',\n");
    const lejos = { ...cambiar("    cargo: 'Cargo Ficticio',\n", '') };
    lejos.programa = lejos.programa.replace(FIN, () => FIN + "\nquien.cargo = 'Cargo Quimeradoz Zeta';");
    for (const [textos, conAnterior, linea] of [[cerca, true, 17], [lejos, false, 21]]) {
      const r = camino({ textos, conAnterior });
      assert.equal(r.paso, 'palabras', 'la 04 se halla en su otro lugar');
      assert.deepEqual(r.palabras.map((p) => p.cuenta), ['Cargo', 'Quimeradoz', 'Zeta']);
      assert.ok(r.palabras.every((p) => p.linea === linea && p.pierden.length === 0));
      assert.match(r.error, /^lo que se publicaría trae 3 palabras NUEVAS/);
      sinValores(r.error, 'Quimeradoz', 'Zeta');
      assert.match(camino({ textos, conAnterior, publicos: ['04'] }).error, /^--publico 04: la marca 04 no necesita esa decisión/);
      const lit = camino({ textos, conAnterior, lista: ['Cargo Quimeradoz Zeta'] });
      assert.equal(lit.error, null);
      assert.ok(!aLaVista(lit, 'Quimeradoz') && !aLaVista(lit, 'Zeta'));
      assert.ok(lit.avisos.some((a) => /^marca 04: pierde un lugar \(app\.jsx publicado, línea 16\); ahí no queda ninguna palabra nueva a la vista/.test(a)));
    }
  });

  test('N2: dato nuevo en código NUEVO lejos de las marcas: ya no es un aviso, pide decidir; el dato en --literales y lo demás declarado', (t) => {
    if (!conBabel(t)) return;
    const textos = agregar('// revisó: Persona Quimerada Quintero');
    const r = camino({ textos, conAnterior: false });
    assert.deepEqual(r.palabras.map((p) => p.cuenta), ['revisó', 'Persona', 'Quimerada', 'Quintero']);
    assert.match(r.error, /^lo que se publicaría trae 4 palabras NUEVAS .*en código o texto nuevo/);
    sinValores(r.error, 'Quintero', 'revisó');
    const lit = camino({ textos, conAnterior: false, lista: ['Persona Quimerada Quintero'] });
    assert.match(lit.error, /^lo que se publicaría trae una palabra NUEVA/, '«revisó» sigue sin decidir');
    const ambas = camino({ textos, conAnterior: false, lista: ['Persona Quimerada Quintero'], publicas: declarar('revisó') });
    assert.equal(ambas.error, null);
    assert.ok(!aLaVista(ambas, 'Quintero') && aLaVista(ambas, 'revisó'));
  });

  test('X1: lo nuevo del lugar que PERDIÓ una marca: --publico NN (también con una cifra: «1» es la 01) lo decide de una vez; o el dato en --literales y el rótulo declarado', (t) => {
    if (!conBabel(t)) return;
    const textos = cambiar('placeholder="Ej. PUEBLO UNO, PUEBLO DOS..."', 'placeholder="Ejemplo: Villa Imaginada Nueva..."');
    const r = camino({ textos });
    assert.match(r.error, /^la marca 01 pierde un lugar y ahí el original trae ahora palabras NUEVAS que ninguna marca tapa \(marca 01: app\.jsx publicado, línea 6\)/);
    assert.match(r.error, /agregue --publico 01 /);
    assert.ok(r.palabras.every((p) => p.pierden.includes('01')));
    sinValores(r.error, 'Villa Imaginada Nueva', 'Ejemplo');
    for (const p of ['01', '1']) assert.equal(camino({ textos, publicos: [p] }).error, null, '--publico ' + p);
    const lit = camino({ textos, lista: ['Villa Imaginada Nueva'], publicas: declarar('Ejemplo') });
    assert.equal(lit.error, null);
    assert.ok(!aLaVista(lit, 'Villa') && aLaVista(lit, 'Ejemplo:'));
    // Una palabra que ya decide el --publico no se declara también (sobra).
    assert.match(camino({ textos, publicos: ['01'], publicas: declarar('Ejemplo') }).error, /^--palabras-publicas: esta palabra no hace falta .*línea 1, palabra n\.º 1/);
  });

  test('un trozo PEGADO a una marca es una palabra (la que se ve): se decide como las demás; el mensaje dice a qué marca está pegado', (t) => {
    if (!conBabel(t)) return;
    const textos = cambiar("    nombre: 'Persona Ficticia',", "    nombre: 'Persona FicticiaZeta',");
    const r = camino({ textos });
    assert.deepEqual(r.palabras.map((p) => [p.linea, p.cuenta, p.pegada]), [[15, 'Zeta', ['02']]]);
    assert.match(r.error, /pegada a la marca 02 \(es un trozo de la palabra que forma con su valor: si ese trozo es parte de un dato, tape la palabra entera con --literales\)/);
    sinValores(r.error, 'Zeta');
    assert.equal(camino({ textos, publicas: declarar('Zeta') }).error, null, 'declarado público');
    const lit = camino({ textos, lista: ['Persona FicticiaZeta'] });
    assert.equal(lit.error, null, 'o tapado entero');
    assert.ok(!aLaVista(lit, 'Zeta'));
  });

  test('--palabras-publicas: una entrada por línea (palabra o frase); cada palabra declarada debe hacer falta; los mensajes dicen la línea, nunca la palabra', (t) => {
    if (!conBabel(t)) return;
    assert.deepEqual(S.leerPalabrasPublicas('Ejemplo\n\nuna frase, con_signos\r\n'), [
      { linea: 1, n: 1, palabra: 'Ejemplo' }, { linea: 3, n: 1, palabra: 'una' }, { linea: 3, n: 2, palabra: 'frase' }, { linea: 3, n: 3, palabra: 'con_signos' }
    ]);
    assert.throws(() => S.leerPalabrasPublicas('Quimera\n( ) .\n'), /^Error: --palabras-publicas, línea 2: no trae ninguna palabra/);
    const textos = agregar("poner('Quimera');");
    const sobra = camino({ textos, conAnterior: false, publicas: [{ linea: 1, n: 1, palabra: 'Quimera' }, { linea: 2, n: 1, palabra: 'PalabraQueSobra' }, { linea: 2, n: 2, palabra: 'Otra' }] });
    assert.match(sobra.error, /^--palabras-publicas: estas palabras no hacen falta .*línea 2, palabra n\.º 1; línea 2, palabra n\.º 2\. Quítelas/);
    sinValores(sobra.error, 'PalabraQueSobra', 'Quimera');
    // La misma palabra en Unicode compuesto o descompuesto es la misma.
    const tilde = agregar("poner('Revisión');");
    assert.equal(camino({ textos: tilde, conAnterior: false, publicas: declarar('Revisio\u0301n') }).error, null);
  });

  test('se cuenta TRAMO por tramo y por CLASE de lugar: una palabra que baja en un lugar y sube en otro tramo (o en otra clase de lugar del mismo tramo) se decide; LÍMITE medido: dentro de UN mismo tramo y en la MISMA clase de lugar no se ve', (t) => {
    if (!conBabel(t)) return;
    // «prueba» sale del comentario final (línea 21) y entra en la cadena de la sede (línea 17): en el archivo, la cuenta
    // queda igual; en el tramo de la línea 17, sube.
    const dos = cambiar(FIN, '// fin del programa de', 'programa', cambiar("    sede: 'Sede Central',", "    sede: 'Sede Central prueba',"));
    const r = camino({ textos: dos });
    assert.deepEqual(r.palabras.map((p) => [p.linea, p.cuenta]), [[17, 'prueba']]);
    // La cadena de `quien` (línea 20) y el comentario (línea 21) son líneas seguidas: un solo tramo. r6, vuelta 2: dentro del
    // tramo se cuenta también por clase de lugar, así que «prueba», que sale del comentario y entra en una cadena, se ve.
    const uno = cambiar(`const quien = { cargo: 'Cargo Ficticio', nombre: 'Persona Ficticia' };\n${FIN}`,
      `const quien = { cargo: 'Cargo Ficticio', nombre: 'Persona Ficticia', sede: 'prueba' };\n// fin del programa de`);
    assert.deepEqual(camino({ textos: uno }).palabras.map((p) => [p.linea, p.cuenta]), [[20, 'prueba']], 'de un comentario a una cadena, en el mismo tramo');
    // LÍMITE (lo dice la cabecera del script): «Central» sale de la cadena de la línea 17 y entra en OTRA cadena de la línea
    // 18 (líneas seguidas: un solo tramo; la misma clase de lugar; nombres ya publicados): no se ve.
    const mismo = cambiar("    sede: 'Sede Central',\n  },", "    sede: 'Sede',\n  }, poner: { sede: 'Central' },");
    assert.deepEqual(camino({ textos: mismo }).palabras, [], 'LÍMITE (documentado): mismo tramo y misma clase de lugar');
  });

  test('r6 vuelta 2 (B2): la palabra rara se cuenta entera, de largo en caracteres de verdad, y el mensaje avisa que trae caracteres que no son letras ni cifras', (t) => {
    if (!conBabel(t)) return;
    const r = camino({ textos: agregar('// ' + ETIQUETAS), conAnterior: false });
    assert.equal(r.palabras[0].largo, 9, 'nueve caracteres invisibles (cada uno, dos unidades de UTF-16)');
    assert.match(r.error, /1 palabra de 9 caracteres, en un comentario; trae caracteres que no son letras ni cifras \(símbolos, letras adornadas, caracteres invisibles o espacios especiales: búsquela por la columna, aunque no se vea\)/);
    sinValores(r.error, ETIQUETAS, 'QzPersona');
    // Declarada en el archivo de --palabras-publicas (tal cual, copiada del original), publica.
    assert.deepEqual(S.leerPalabrasPublicas(ETIQUETAS + '\n\u00A0\n  \n').map((d) => d.palabra), [ETIQUETAS, '\u00A0'], 'un espacio especial solo en su línea sí es una palabra; los espacios ASCII no');
    assert.equal(camino({ textos: agregar('// ' + ETIQUETAS), conAnterior: false, publicas: S.leerPalabrasPublicas(ETIQUETAS) }).error, null);
  });

  test('r6 vuelta 2: un nombre NUEVO hecho de trozos ya publicados (`poner$estado`, `acta-poner`, `.acta-color`) se decide: cuenta el nombre ENTERO', (t) => {
    if (!conBabel(t)) return;
    for (const [que, textos, trozos] of [
      ['con «$»', agregar('poner(estado.poner$estado);'), ['poner', 'estado']],
      ['atributo JSX con «-»', agregar('poner(<div acta-poner="" />);'), ['acta', 'poner']],
      ['selector de los estilos con «-»', cambiar('.acta::after', '.acta-color { color: red; }\n.acta::after', 'estilos'), ['acta', 'color']]
    ]) {
      const r = camino({ textos, conAnterior: false });
      assert.deepEqual(r.palabras.map((p) => p.cuenta), trozos, que);
      assert.ok(r.palabras.every((p) => p.nombreNuevo), que);
      assert.match(r.error, /nombres NUEVOS del código/, que);
      assert.equal(camino({ textos, conAnterior: false, publicas: declarar(...trozos) }).error, null, que + ', declarado');
    }
  });

  // r6, vuelta 2 (B1): --publico NN decide SOLO el lugar de la marca NN.
  const X1 = cambiar('placeholder="Ej. PUEBLO UNO, PUEBLO DOS..."', 'placeholder="Ejemplo: Villa Imaginada Nueva..."');
  const LUGAR = ['Ejemplo', 'Villa', 'Imaginada', 'Nueva'];
  test('B1 (T6): una línea NUEVA pegada al lugar que perdió la marca NO es su lugar: --publico no la decide (se dice FUERA de ese lugar); cada palabra suya se decide aparte', (t) => {
    if (!conBabel(t)) return;
    const textos = { ...X1, programa: X1.programa.replace('Nueva..."/>\n', () => 'Nueva..."/>\n      {/* revisó: Quimerado Zeta */}\n') };
    const r = camino({ textos });
    assert.deepEqual(r.palabras.map((p) => [p.linea, p.cuenta, p.lugarDe]), [
      ...LUGAR.map((w) => [6, w, ['01']]), [7, 'revisó', []], [7, 'Quimerado', []], [7, 'Zeta', []]
    ]);
    assert.ok(r.palabras.every((p) => p.pierden.includes('01') && !p.sinLugares));
    assert.match(r.error, /^la marca 01 pierde un lugar y ahí .*\(marca 01: app\.jsx publicado, línea 6\); además, lo que se publicaría trae 3 palabras NUEVAS .*\(también en el tramo de un lugar perdido, pero fuera de ese lugar: --publico no las decide\)/);
    assert.match(r.error, /app\.jsx línea 6, .*en el lugar que perdió la marca 01\n/);
    assert.match(r.error, /app\.jsx línea 7, .*en el tramo donde pierde un lugar la marca 01, pero FUERA de ese lugar \(--publico no la decide\)/);
    sinValores(r.error, 'Quimerado', 'Zeta', 'Villa');
    const p01 = camino({ textos, publicos: ['01'] });
    assert.match(p01.error, /^lo que se publicaría trae 3 palabras NUEVAS/, '--publico 01 decide el lugar, no la línea de al lado');
    const ok = camino({ textos, publicos: ['01'], lista: ['Quimerado Zeta'], publicas: declarar('revisó') });
    assert.equal(ok.error, null);
    assert.ok(!aLaVista(ok, 'Quimerado') && aLaVista(ok, 'Villa Imaginada Nueva') && aLaVista(ok, 'revisó'));
    const aviso = ok.avisos.find((a) => a.startsWith('marca 01: lo que el original trae ahora en el lugar que perdió (app.jsx publicado, línea 6)'));
    assert.ok(aviso && !/línea 7/.test(aviso), 'el aviso de --publico 01 solo nombra su lugar');
  });

  test('B1 (FB2/T6c): RE-INDENTAR todo el programa no junta los tramos (no llega al tope): --publico no decide un comentario nuevo LEJOS del lugar', (t) => {
    if (!conBabel(t)) return;
    const re = { ...X1, programa: X1.programa.split('\n').map((l) => '  ' + l).join('\n').replace(FIN, () => FIN + '\n  // revisó: Quimerado Zeta') };
    const r = camino({ textos: re });
    assert.ok(r.palabras.every((p) => !p.sinLugares), 'sin tope');
    assert.deepEqual(r.palabras.map((p) => [p.cuenta, p.lugarDe]), [...LUGAR.map((w) => [w, ['01']]), ['revisó', []], ['Quimerado', []], ['Zeta', []]]);
    const p01 = camino({ textos: re, publicos: ['01'] });
    assert.match(p01.error, /^lo que se publicaría trae 3 palabras NUEVAS/);
    assert.ok(!/en el tramo donde/.test(p01.error), 'el comentario lejano no está en el tramo del lugar perdido');
    const saneado = r.saneado;
    assert.equal(S.tramosDeLineas(PUB.split('\n'), saneado.programa.split('\n')).length, 2, 'dos tramos: el lugar y el comentario (no uno solo con todo)');
    assert.deepEqual(S.lugaresPerdidos(pub, saneado, r.valores).perdidos, { '01': [{ archivo: 'app.jsx', lineas: [6], aLaVista: true }] });
  });

  test('B1 (tope): con un programa reescrito casi entero (el diff pasa su tope), --publico NO vale y lo dice; las palabras se deciden una por una', (t) => {
    if (!conBabel(t)) return;
    // Lo publicado: el de siempre con 1.600 líneas más; lo nuevo cambia cada una (sin palabras nuevas) y el lugar de la 01.
    const relleno = (sep) => '\nconst RELLENO = [\n' + Array.from({ length: 1600 }, () => `  estado${sep},`).join('\n') + '\n];';
    const pubT = { programa: PUB + relleno(''), estilos: EST };
    const origT = { programa: poner(pubT.programa), estilos: ORIG.estilos };
    const textos = { programa: X1.programa + relleno(' '), estilos: ORIG.estilos };
    const tablaT = { programa: { marcas: contextosJs(pubT.programa, babel.parsear(pubT.programa)) }, estilos: { marcas: contextosCss(EST) } };
    const v = S.valoresPublicados({ textos, pub: pubT, tablaPub: tablaT, tiposPublicados: TIPOS, anterior: origT });
    assert.equal(v.error, null);
    const saneado = { programa: S.sanear(textos.programa, v.valores), estilos: S.sanear(textos.estilos, v.valores) };
    const hunks = S.tramosDeLineas(pubT.programa.split('\n'), saneado.programa.split('\n'));
    assert.equal(hunks.length, 1);
    assert.equal(hunks[0].tope, true, 'el diff pasó su tope');
    const palabras = S.palabrasSinDecidir(pubT, saneado, v.valores, babel.parsear);
    assert.deepEqual(palabras.map((p) => [p.cuenta, p.lugarDe, p.sinLugares]), LUGAR.map((w) => [w, [], 'tope']));
    const lp = S.lugaresPerdidos(pubT, saneado, v.valores, palabras);
    assert.deepEqual(lp.perdidos, { '01': [{ archivo: 'app.jsx', lineas: [6], aLaVista: false, sinLugares: 'tope' }] });
    const sin = S.decisiones({ perdidos: lp.perdidos, palabras });
    assert.match(sin.error, /^lo que se publicaría trae 4 palabras NUEVAS .*\(también en un tramo que cambió tanto que no se sabe qué línea ocupa cada lugar: ahí --publico no vale\)/);
    assert.match(sin.error, /pero el diff pasó su tope de 3\.000 pasos: el tramo es casi todo el archivo: no se sabe qué línea ocupa ese lugar y --publico no vale/);
    assert.ok(!/agregue --publico/.test(sin.error), 'no propone --publico');
    assert.match(S.decisiones({ perdidos: lp.perdidos, palabras, publicos: ['01'] }).error,
      /^--publico 01: la marca 01 no necesita esa decisión .*Alrededor de la marca 01 el programa cambió tanto que no se sabe qué línea ocupa su lugar .*ahí --publico no vale/);
    const ok = S.decisiones({ perdidos: lp.perdidos, palabras, publicas: declarar(...LUGAR) });
    assert.equal(ok.error, null);
    assert.ok(ok.avisos.some((a) => /^marca 01: pierde un lugar \(app\.jsx publicado, línea 6\) en un tramo que cambió tanto \(el diff pasó su tope/.test(a)));
  });

  test('B1 (T7): una línea con una marca que solo SE MUEVE no pierde nada; un texto nuevo donde estaba no es «su lugar»', (t) => {
    if (!conBabel(t)) return;
    const textos = cambiar("    cargo: 'Cargo Ficticio',\n    sede: 'Sede Central',\n", "    // revisó: Quimerado Zeta\n    sede: 'Sede Central',\n    cargo: 'Cargo Ficticio',\n");
    const r = camino({ textos });
    assert.deepEqual(r.palabras.map((p) => [p.cuenta, p.pierden]), [['revisó', []], ['Quimerado', []], ['Zeta', []]]);
    assert.deepEqual(S.lugaresPerdidos(pub, r.saneado, r.valores).perdidos, {}, 'la 04 no pierde ningún lugar');
    assert.match(camino({ textos, publicos: ['04'] }).error, /^--publico 04: la marca 04 no necesita esa decisión/);
  });

  test('LUGARES dice SOLO las líneas donde la marca perdió su lugar (no todas las suyas del tramo); sin el analizador, el lugar se mide en su línea', () => {
    const pubL = { programa: "const a = '__SGM_DATO_02__';\nconst b = '__SGM_DATO_02__';\n// fin", estilos: 'a{}' };
    const nuevo = { programa: "const a = 'Quimerado Zeta';\nconst b = ('__SGM_DATO_02__');\n// fin", estilos: 'a{}' };
    assert.deepEqual(S.tramosDeLineas(pubL.programa.split('\n'), nuevo.programa.split('\n')).map((h) => [h.a0, h.a1]), [[0, 2]], 'un solo tramo de dos líneas');
    assert.deepEqual(S.lugaresPerdidos(pubL, nuevo).perdidos, { '02': [{ archivo: 'app.jsx', lineas: [1], aLaVista: true }] });
    // Lo de la línea 2 que no toca la marca (un texto nuevo separado por una palabra que no cambió) no es su lugar.
    const lejos = { programa: "const a = '__SGM_DATO_02__';\nconst b = '__SGM_DATO_02__', c = 'Quimerado';\n// fin", estilos: 'a{}' };
    const cerca = { programa: "const a = '__SGM_DATO_02__';\nconst b = 'Zeta', c = 'Quimerado';\n// fin", estilos: 'a{}' };
    assert.deepEqual(S.lugaresPerdidos(pubL, lejos).perdidos, {});
    assert.deepEqual(S.lugaresPerdidos(pubL, cerca).perdidos, { '02': [{ archivo: 'app.jsx', lineas: [2], aLaVista: true }] });
    // La línea de la marca se cambia por DOS líneas que no comparten con ella ninguna palabra (solo comillas y signos): no
    // se emparejan, así que la marca pierde su lugar SIN lugar nuevo; lo de esas líneas se decide palabra por palabra.
    const otras = { programa: "x(1);\ny('Quimerado');\nconst b = '__SGM_DATO_02__';\n// fin", estilos: 'a{}' };
    assert.deepEqual(S.lugaresPerdidos(pubL, otras).perdidos, { '02': [{ archivo: 'app.jsx', lineas: [1], aLaVista: false }] });
  });

  test('mensajes: «no se pueden hallar por su contexto» dice qué hacer (el texto ENTERO en --literales), en singular o plural', () => {
    const dos = S.mensajeSinContexto('programa', ['72', '90'], "a\nconst c = { cargo: '__SGM_DATO_72__ __SGM_DATO_90__' };\n", 'no se pueden hallar por su contexto');
    assert.match(dos, /^programa: las marcas 72 y 90: no se pueden hallar por su contexto \(app\.jsx que se escribiría, línea 2\): la página no sabría dónde empieza y termina el valor de cada una\./);
    assert.match(dos, /pase en --literales el texto ENTERO de ese lugar/);
    assert.match(dos, /declárelo en --palabras-publicas/);
    const uno = S.mensajeSinContexto('estilos', ['03'], '/* __SGM_DATO_03__ */', 'la comparación exacta no devuelve sus valores');
    assert.match(uno, /^estilos: la marca 03: la comparación exacta no devuelve sus valores \(estilos\.css que se escribiría, línea 1\): la página no sabría dónde empieza y termina su valor/);
  });
});

// ── De punta a punta: el script de verdad, en una copia mínima ────────────────────────────────────────────────────────
describe('99 §240 r6: el script de verdad (copia mínima en la carpeta temporal, con --escribir)', { concurrency: true }, () => {
  const ID = 'moto';
  const ARCHIVOS = ['scripts/facturacion-programa.mjs', 'scripts/facturacion-babel.mjs', 'assets/js/domain/facturacion_generadores.js',
    'assets/js/domain/facturacion_carga.js', 'assets/js/domain/facturacion_marcas.js'];
  const carpetas = [];
  after(() => { for (const d of carpetas) rmSync(d, { recursive: true, force: true }); });
  const rutaBabel = () => process.env.SGM_BABEL_STANDALONE || COPIA_BABEL;
  const html = (t) => `<!DOCTYPE html><html><head><title>x</title><style>${t.estilos}</style></head><body><div id="root"></div>` +
    '<script id="app-data">window.APP_DATA = { catalogo: [], ots: [] };</script>' +
    `<script type="text/babel" id="app-code">${t.programa}</script></body></html>`;
  /** Una copia NUEVA del script con lo publicado inventado; corre el script; dice qué salió y qué quedó escrito. */
  const correr = (textos, { anterior = false, literales = null, publicas = null, publicos = [] } = {}) => new Promise((ok) => {
    const d = mkdtempSync(join(tmpdir(), 'sgm-fact-r6-'));
    carpetas.push(d);
    const repo = join(d, 'repo');
    for (const f of ARCHIVOS) { mkdirSync(dirname(join(repo, f)), { recursive: true }); copyFileSync(join(RAIZ, f), join(repo, f)); }
    const dir = join(repo, 'assets', 'facturacion', ID);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'app.jsx'), PUB);
    writeFileSync(join(dir, 'estilos.css'), EST);
    writeFileSync(join(dir, 'marcas.json'), JSON.stringify({ generador: ID, tipos: TIPOS, ultima: '04' }));
    // El original y las listas, FUERA de la copia del repo (el script se niega si están dentro).
    const args = [join(repo, 'scripts', 'facturacion-programa.mjs'), '--id', ID, '--original', join(d, 'original.html'), '--babel', rutaBabel(), '--escribir'];
    writeFileSync(join(d, 'original.html'), html(textos));
    if (anterior) { writeFileSync(join(d, 'anterior.html'), html(ORIG)); args.push('--anterior', join(d, 'anterior.html')); }
    if (literales) { writeFileSync(join(d, 'lit.json'), JSON.stringify(literales)); args.push('--literales', join(d, 'lit.json')); }
    if (publicas) { writeFileSync(join(d, 'publicas.txt'), publicas.join('\n') + '\n'); args.push('--palabras-publicas', join(d, 'publicas.txt')); }
    for (const p of publicos) args.push('--publico', p);
    const hijo = spawn(process.execPath, args);
    let salida = '';
    hijo.stdout.on('data', (x) => { salida += x; });
    hijo.stderr.on('data', (x) => { salida += x; });
    hijo.on('close', (codigo) => ok({ codigo, salida, app: readFileSync(join(dir, 'app.jsx'), 'utf8'), estilos: readFileSync(join(dir, 'estilos.css'), 'utf8') }));
  });
  const listo = (t) => {
    if (!conBabel(t)) return false;
    if (!existsSync(rutaBabel())) { if (process.env.CI) assert.fail('falta la copia de Babel'); t.skip('sin la copia de Babel en ' + rutaBabel()); return false; }
    return true;
  };
  /** Se negó y no escribió nada. */
  const negado = (r, ...inventados) => {
    assert.equal(r.codigo, 1, 'se niega');
    assert.equal(r.app, PUB, 'no escribió nada');
    sinValores(r.salida, ...inventados);
  };
  /** Publicó; ninguno de `ocultos` quedó a la vista. */
  const publicado = (r, ocultos = [], vistos = []) => {
    assert.equal(r.codigo, 0, r.salida.split('\n').filter((l) => l.startsWith('❌')).join(' '));
    for (const o of ocultos) assert.ok(!r.app.includes(o) && !r.estilos.includes(o), `«${o}» no queda a la vista`);
    for (const v of vistos) assert.ok(r.app.includes(v), `«${v}» queda a la vista porque se decidió así`);
  };
  const K1 = cambiar("const quien = { cargo: 'Cargo Ficticio',", "const quien = { cargo: 'Cargo Ficticio Quimeradoz',");
  const M1 = cambiar("    cargo: 'Cargo Ficticio',\n    sede: 'Sede Central',\n", "    sede: 'Sede Central',\n    cargo: 'Cargo Quimeradoz Zeta',\n");
  const L1 = cambiar("    nombre: 'Persona Ficticia',", "    nombre: 'Persona Ficticia, Persona Quimerada Nueva',");
  const N2 = agregar('// revisó: Persona Quimerada Quintero');
  const K2 = cambiar('placeholder="Ej. PUEBLO UNO, PUEBLO DOS..."', 'placeholder="Ejemplo: PUEBLO UNO, PUEBLO DOS Quimeradoz..."');

  test('control: el original sin cambios publica igual, sin pedir nada', async (t) => {
    if (!listo(t)) return;
    const r = await correr(ORIG);
    assert.equal(r.codigo, 0, r.salida);
    assert.equal(r.app, PUB);
    assert.equal(r.estilos, EST);
  });
  test('control: mover una línea sin cambiar su texto no pide nada', async (t) => {
    if (!listo(t)) return;
    publicado(await correr(cambiar("    cargo: 'Cargo Ficticio',\n    sede: 'Sede Central',\n", "    sede: 'Sede Central',\n    cargo: 'Cargo Ficticio',\n"), { anterior: true }));
  });
  test('K1 (junto a una marca que se queda): sin decidir se niega; declarada pública, queda a la vista; en --literales entero, se tapa', async (t) => {
    if (!listo(t)) return;
    negado(await correr(K1, { anterior: true }), 'Quimeradoz');
    publicado(await correr(K1, { anterior: true, publicas: ['Quimeradoz'] }), [], ['Quimeradoz']);
    publicado(await correr(K1, { anterior: true, literales: ['Cargo Ficticio Quimeradoz'] }), ['Quimeradoz']);
  });
  test('K1 con solo la parte nueva en --literales: se niega y dice qué hacer (el texto ENTERO)', async (t) => {
    if (!listo(t)) return;
    const r = await correr(K1, { anterior: true, literales: ['Quimeradoz'] });
    negado(r, 'Quimeradoz');
    assert.match(r.salida, /no se pueden hallar por su contexto .*pase en --literales el texto ENTERO de ese lugar/);
  });
  test('K2 (el dato creció junto a un rótulo nuevo): sin decidir se niega; el dato ENTERO en --literales retira la marca vieja y el rótulo se declara', async (t) => {
    if (!listo(t)) return;
    negado(await correr(K2, { anterior: true }), 'Quimeradoz', 'Ejemplo');
    const r = await correr(K2, { anterior: true, literales: ['PUEBLO UNO, PUEBLO DOS Quimeradoz'], publicas: ['Ejemplo'] });
    publicado(r, ['Quimeradoz', '__SGM_DATO_01__'], ['Ejemplo:']);
    assert.match(r.salida, /marca 01: su valor solo queda dentro del texto nuevo de --literales \(la marca 05\), que lo tapa entero: se retira/);
  });
  test('L1 (choque que conserva el valor viejo): con --anterior se niega; con el dato en --literales, publica sin él', async (t) => {
    if (!listo(t)) return;
    negado(await correr(L1, { anterior: true }), 'Quimerada');
    publicado(await correr(L1, { anterior: true, literales: ['Persona Quimerada Nueva'] }), ['Quimerada', 'Nueva']);
  });
  test('M1 (la línea de una marca cambia y se mueve): se niega; con el dato en --literales, publica sin él', async (t) => {
    if (!listo(t)) return;
    negado(await correr(M1, { anterior: true }), 'Quimeradoz', 'Zeta');
    publicado(await correr(M1, { anterior: true, literales: ['Cargo Quimeradoz Zeta'] }), ['Quimeradoz', 'Zeta']);
  });
  test('N2 (código nuevo lejos de las marcas): se niega; con el dato en --literales y la otra palabra declarada, publica', async (t) => {
    if (!listo(t)) return;
    negado(await correr(N2), 'Quintero');
    negado(await correr(N2, { literales: ['Persona Quimerada Quintero'] }), 'Quintero');
    publicado(await correr(N2, { literales: ['Persona Quimerada Quintero'], publicas: ['revisó'] }), ['Quintero'], ['revisó']);
  });
  test('B1 (T6): --publico decide SOLO el lugar de la marca: una línea nueva pegada se niega aunque lleve --publico; decidida cada palabra, publica', async (t) => {
    if (!listo(t)) return;
    const X1 = cambiar('placeholder="Ej. PUEBLO UNO, PUEBLO DOS..."', 'placeholder="Ejemplo: Villa Imaginada Nueva..."');
    const T6 = { ...X1, programa: X1.programa.replace('Nueva..."/>\n', () => 'Nueva..."/>\n      {/* revisó: Quimerado Zeta */}\n') };
    const r = await correr(T6, { anterior: true, publicos: ['1'] });
    negado(r, 'Quimerado', 'Zeta');
    assert.match(r.salida, /FUERA de ese lugar \(--publico no la decide\)/);
    publicado(await correr(T6, { anterior: true, publicos: ['1'], literales: ['Quimerado Zeta'], publicas: ['revisó'] }), ['Quimerado', 'Zeta'], ['Villa Imaginada Nueva', 'revisó']);
  });
  test('B1 (FB2): re-indentar TODO el programa y un comentario nuevo lejos: --publico no lo decide (se niega)', async (t) => {
    if (!listo(t)) return;
    const X1 = cambiar('placeholder="Ej. PUEBLO UNO, PUEBLO DOS..."', 'placeholder="Ejemplo: Villa Imaginada Nueva..."');
    const FB2 = { ...X1, programa: X1.programa.split('\n').map((l) => '  ' + l).join('\n').replace(FIN, () => FIN + '\n  // revisó: Quimerado Zeta') };
    negado(await correr(FB2, { anterior: true, publicos: ['1'] }), 'Quimerado', 'Zeta');
  });
  test('B2: un comentario con letras en círculo se niega; declarado público, publica', async (t) => {
    if (!listo(t)) return;
    const raro = '\u24C6\u24E9\u24C5\u24D4\u24E1';
    negado(await correr(agregar('// ' + raro)), raro);
    publicado(await correr(agregar('// ' + raro), { publicas: [raro] }), [], [raro]);
  });
  test('--publico con una cifra sola («1» es la marca 01) decide el lugar perdido', async (t) => {
    if (!listo(t)) return;
    const X1 = cambiar('placeholder="Ej. PUEBLO UNO, PUEBLO DOS..."', 'placeholder="Ejemplo: Villa Imaginada Nueva..."');
    negado(await correr(X1, { anterior: true }), 'Villa');
    publicado(await correr(X1, { anterior: true, publicos: ['1'] }), [], ['Villa Imaginada Nueva']);
  });
});
