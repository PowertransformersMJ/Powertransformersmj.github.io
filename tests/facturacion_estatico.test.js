// Facturación (99 §240): lo que el sitio PUBLICA del módulo, leído como texto. Los 7 programas, sus estilos y sus tablas
// de marcas (marcas.json: el CONTEXTO de cada marca, que aquí se VUELVE A DERIVAR con un analizador real —Babel 7.25.0,
// el de los originales, para el programa; tokensCss para los estilos— y debe coincidir), las dos páginas, la entrada del
// menú (solo administradores), el bloque de reglas y la lista de lo que publica Pages.
//   · Cada marca de cada programa y de sus estilos, con un valor HOSTIL propio de cada lugar donde va: no abre
//     (restaurarPrograma lo niega), la carga lo niega (prepararCarga con un archivo inventado que lo trae en todas sus
//     apariciones) y, por si la tabla estuviera mal, la defensa por tokens tampoco lo deja pasar (mismaFormaJs/Css).
//   · Babel se obtiene con scripts/facturacion-babel.mjs (copia comprobada con su huella SRI o descarga de cdnjs). Sin
//     él, fuera de CI, las partes que lo usan se saltan con un aviso; en CI (variable CI) fallan.
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join, posix } from 'node:path';
import {
  GENERADORES, rutasPublicadas, clavesDeMarcas, literalesPorForma, CDN_GENERADOR, restaurarPrograma, ErrorPrograma, RE_MARCA
} from '../assets/js/domain/facturacion_generadores.js';
import { generadoresPorFirma, prepararCarga, ErrorCarga } from '../assets/js/domain/facturacion_carga.js';
import { leerTablaMarcas, contextosJs, contextosCss, mismaFormaJs, mismaFormaCss, CONTEXTOS, TIPOS_MARCA, ErrorContexto } from '../assets/js/domain/facturacion_marcas.js';
import { cargarBabel } from '../scripts/facturacion-babel.mjs';
import { valoresPublicados, numerarNuevos, sanear, tablaDeLoSaneado, lugaresPerdidos, decisiones, palabrasSinDecidir } from '../scripts/facturacion-programa.mjs';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const leer = (...p) => readFileSync(join(RAIZ, ...p), 'utf8');
const sha = (t) => createHash('sha256').update(t, 'utf8').digest('hex');
const FUENTES = 'https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,500;9..144,600;9..144,700&family=Manrope:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap';

/** Un valor hostil por contexto (cierra su lugar o lo vuelve programa) y uno que, si pasara, cambiaría los tokens. */
const HOSTIL = {
  'js-comilla-simple': "x' + alert(1) + '",
  'js-comilla-doble': 'x" + alert(1) + "',
  'js-plantilla': 'a${alert(1)}b',
  'jsx-texto': '{alert(1)}',
  'jsx-atributo': 'x" y="1',
  'js-comentario-bloque': '*/alert(1)/*',
  'js-comentario-linea': 'a\nalert(1)',
  'js-regex': '1/,alert(1),/x',
  'js-nombre': 'a;alert(1);b',
  'css-comentario': '*/ body{display:none} /*'
};
/** Un valor inventado que cabe en todos los lugares (en una clave, sin espacios). */
const ficticio = (k, lugares) => (lugares.includes('js-nombre') ? 'ValorFicticio' + k : 'Valor Ficticio ' + k);
/** El texto con cada marca cambiada por `valor(k)`, SIN validar (lo que traería un archivo trucado). */
const poner = (texto, valor) => String(texto).replace(RE_MARCA, (_, k) => valor(k));

let babel = null;
let sinBabel = '';
before(async () => {
  try { babel = await cargarBabel(); } catch (e) { sinBabel = e.message; }
});
const conBabel = (t) => {
  if (babel) return true;
  if (process.env.CI) assert.fail('En CI hace falta Babel 7.25.0 para derivar los contextos: ' + sinBabel);
  t.skip('sin Babel 7.25.0 (' + sinBabel + '): fuera de CI se salta');
  return false;
};

describe('los 7 programas publicados (assets/facturacion/<id>/)', () => {
  // 99 §240.10: lo que SGM borra o recuerda depende de que `almacenLocal` sean EXACTAMENTE las claves que el programa
  // usa. Si un programa publicado cambia su clave (o empieza a guardar algo), esta prueba lo frena.
  test('cada programa usa el almacén del navegador solo con getItem/setItem/removeItem y con las claves de su almacenLocal', () => {
    for (const g of GENERADORES) {
      const p = leer(rutasPublicadas(g.id).programa);
      assert.doesNotMatch(p, /\bsessionStorage\b|\bindexedDB\b|document\.cookie|\bcaches\b\s*\./, g.id + ': otro almacén');
      assert.doesNotMatch(p, /localStorage\s*\[|localStorage\s*\.\s*(?!(?:getItem|setItem|removeItem)\s*\()/, g.id + ': localStorage por propiedad');
      assert.doesNotMatch(p, /(?:window|globalThis|self)\s*\.\s*localStorage|(?:window|globalThis|self)\s*\[|\bStorage\b/, g.id + ': localStorage por otro camino');
      // Cada mención de localStorage es una llamada directa (sin «?.», alias ni desestructurar): si no, la cuenta no da.
      const menciones = (p.match(/\blocalStorage\b/g) || []).length;
      const llamadas = (p.match(/\blocalStorage\s*\.\s*(?:getItem|setItem|removeItem)\s*\(/g) || []).length;
      assert.equal(menciones, llamadas, g.id + ': localStorage solo en llamadas directas');
      // Un generador que recuerda no puede borrar con removeItem: SGM no lo desvía, y no borraría lo recordado.
      if (g.recuerda) assert.doesNotMatch(p, /localStorage\s*\.\s*removeItem\s*\(/, g.id + ': removeItem en un generador que recuerda');
      const usadas = new Set();
      for (const m of p.matchAll(/localStorage\s*\.\s*(?:getItem|setItem|removeItem)\s*\(\s*([^,)]+?)\s*[,)]/g)) {
        const arg = m[1];
        const lit = /^'([^'\\]*)'$|^"([^"\\]*)"$/.exec(arg);
        let clave = lit ? (lit[1] ?? lit[2]) : null;
        if (!clave && /^[A-Za-z_$][\w$]*$/.test(arg)) {
          const defs = [...p.matchAll(new RegExp(`\\bconst\\s+${arg}\\s*=\\s*(?:'([^'\\\\]*)'|"([^"\\\\]*)")\\s*;`, 'g'))];
          assert.equal(defs.length, 1, `${g.id}: la clave ${arg} debe ser UNA constante de texto`);
          clave = defs[0][1] ?? defs[0][2];
        }
        assert.ok(clave, `${g.id}: clave de localStorage que no se puede leer: ${arg}`);
        usadas.add(clave);
      }
      assert.deepEqual([...usadas].sort(), [...g.almacenLocal].sort(), g.id + ': las claves que usa = su almacenLocal');
    }
  });
  test('cada contexto tiene su valor hostil', () => assert.deepEqual(Object.keys(HOSTIL).sort(), Object.keys(CONTEXTOS).sort()));
  for (const g of GENERADORES) {
    const r = rutasPublicadas(g.id);
    const datos = () => {
      const p = leer(r.programa);
      const e = leer(r.estilos);
      const tabla = leerTablaMarcas(leer(r.marcas), g.id);
      const lugares = (k) => [...new Set([...(tabla.programa.marcas[k] || []), ...(tabla.estilos.marcas[k] || [])])];
      return { p, e, tabla, lugares };
    };
    test(g.id + ': app.jsx, estilos.css y marcas.json, con marcas, su firma y sin nada con forma de dato', () => {
      assert.ok(existsSync(join(RAIZ, r.programa)) && existsSync(join(RAIZ, r.estilos)) && existsSync(join(RAIZ, r.marcas)), 'faltan los archivos de ' + g.id);
      const { p, e, tabla } = datos();
      assert.ok(clavesDeMarcas(p).length >= 3, 'el programa de ' + g.id + ' debe traer sus datos como marcas');
      assert.deepEqual(generadoresPorFirma(p), [g.id], 'el programa publicado se reconoce por su firma');
      assert.match(p, /ReactDOM\.createRoot\(document\.getElementById\('root'\)\)\.render\(<App\/>\);\s*$/, 'termina montando la app');
      assert.doesNotMatch(p, /window\.APP_DATA\s*=/, 'los DATOS no van en el programa');
      assert.doesNotMatch(p, /<\/script/i, 'un «</script» cortaría el bloque');
      const forma = [...literalesPorForma(p), ...literalesPorForma(e), ...literalesPorForma(leer(r.marcas))];
      assert.deepEqual(forma, [], `${g.id}: textos con forma de dato:\n` + forma.map((x) => `  ${x.linea}:${x.columna} ${x.tipo} «${x.muestra}»`).join('\n'));
      assert.doesNotMatch(e, /<\/?style/i, 'estilos.css lleva solo el CSS');
      // La tabla es la de ESTOS archivos y nombra exactamente sus marcas; cada marca con su tipo.
      assert.equal(tabla.programa.sha256, sha(p), 'marcas.json no es la del app.jsx publicado: vuelva a correr scripts/facturacion-programa.mjs');
      assert.equal(tabla.estilos.sha256, sha(e), 'marcas.json no es la del estilos.css publicado');
      assert.deepEqual(Object.keys(tabla.programa.marcas).sort(), clavesDeMarcas(p).sort());
      assert.deepEqual(Object.keys(tabla.estilos.marcas).sort(), clavesDeMarcas(e).sort());
      const todas = [...new Set([...clavesDeMarcas(p), ...clavesDeMarcas(e)])].sort();
      assert.deepEqual(Object.keys(tabla.tipos).sort(), todas, 'cada marca con su tipo');
      // 99 §240 r3: marcas.json guarda el último número usado; el script nunca vuelve a dar uno igual o menor.
      const ultima = JSON.parse(leer(r.marcas)).ultima;
      assert.match(String(ultima), /^\d{2,3}$/, 'marcas.json guarda la «ultima» marca usada');
      assert.ok(todas.every((k) => Number(k) <= Number(ultima)), 'ninguna marca pasa de la «ultima»');
      assert.ok(Object.values(tabla.tipos).every((t) => TIPOS_MARCA.includes(t)));
      assert.ok(Object.values(tabla.tipos).includes('acta'), g.id + ': los textos de actas anteriores también van como marcas');
    });
    test(g.id + ': el contexto de cada marca, VUELTO A DERIVAR, es el de marcas.json (estilos: tokensCss; programa: Babel 7.25.0)', (t) => {
      const { p, e, tabla } = datos();
      assert.deepEqual(contextosCss(e), tabla.estilos.marcas);
      if (!conBabel(t)) return;
      assert.deepEqual(contextosJs(p, babel.parsear(p)), tabla.programa.marcas);
    });
    test(g.id + ': cada marca, con un valor hostil de CADA lugar donde va, no abre y la carga lo niega', async () => {
      const { p, e, tabla, lugares } = datos();
      const claves = [...new Set([...clavesDeMarcas(p), ...clavesDeMarcas(e)])];
      const fic = Object.fromEntries(claves.map((k) => [k, ficticio(k, lugares(k))]));
      assert.doesNotThrow(() => { restaurarPrograma(p, fic, tabla.programa.marcas); restaurarPrograma(e, fic, tabla.estilos.marcas); }, 'control: con valores inventados se arma');
      const html = (prog, est) => `<!DOCTYPE html><html><head><style>${est}</style></head><body><div id="root"></div>`
        + `<script id="app-data">window.APP_DATA = { ${g.claves.map((c) => c + ': []').join(', ')} };</script>`
        + `<script type="text/babel" id="app-code">${prog}</script></body></html>`;
      const cargar = (h) => prepararCarga({ html: h, nombre: 'Generador_Ficticio.html', bytes: new TextEncoder().encode(h), idElegido: g.id, publicado: { programa: p, estilos: e, tabla } });
      const bien = await cargar(html(poner(p, (k) => fic[k]), poner(e, (k) => fic[k])));
      assert.equal(bien.programa.igual, true, 'control: el archivo inventado se carga como «igual»');
      for (const k of claves) {
        for (const c of lugares(k)) {
          const h = HOSTIL[c];
          assert.throws(() => { restaurarPrograma(p, { ...fic, [k]: h }, tabla.programa.marcas); restaurarPrograma(e, { ...fic, [k]: h }, tabla.estilos.marcas); }, ErrorPrograma, `${g.id} marca ${k} (${c}) abre`);
          const valor = (kk) => (kk === k ? h : fic[kk]);
          await assert.rejects(cargar(html(poner(p, valor), poner(e, valor))), ErrorCarga, `${g.id} marca ${k} (${c}): la carga lo acepta`);
        }
      }
    });
    test(g.id + ': defensa por tokens: con valores inventados, igual forma; con uno hostil por lugar, distinta', (t) => {
      const { p, e, tabla, lugares } = datos();
      const claves = [...new Set([...clavesDeMarcas(p), ...clavesDeMarcas(e)])];
      const fic = Object.fromEntries(claves.map((k) => [k, ficticio(k, lugares(k))]));
      for (const k of clavesDeMarcas(e)) assert.equal(mismaFormaCss(e, poner(e, (kk) => (kk === k ? HOSTIL['css-comentario'] : fic[kk]))), false, `${g.id} estilos marca ${k}`);
      assert.equal(mismaFormaCss(e, poner(e, (k) => fic[k])), true);
      if (!conBabel(t)) return;
      const memo = new Map();
      const parsear = (c) => { if (!memo.has(c)) memo.set(c, babel.parsear(c)); return memo.get(c); };
      assert.equal(mismaFormaJs(parsear, p, poner(p, (k) => fic[k])), true, 'control');
      // Por cada lugar presente en el programa, la primera marca que va ahí (y la comilla real si es un atributo JSX).
      const vistos = new Set();
      for (const k of clavesDeMarcas(p)) {
        for (const c of tabla.programa.marcas[k]) {
          if (vistos.has(c)) continue;
          vistos.add(c);
          let h = HOSTIL[c];
          if (c === 'jsx-atributo' && new RegExp(`='[^']*__SGM_DATO_${k}__`).test(p)) h = "x' y='1";
          assert.equal(mismaFormaJs(parsear, p, poner(p, (kk) => (kk === k ? h : fic[kk]))), false, `${g.id} marca ${k} (${c})`);
        }
      }
    });
  }
});

describe('99 §240: dónde puede ir una marca en un programa (contextosJs con Babel 7.25.0)', () => {
  const ctx = (codigo) => contextosJs(codigo, babel.parsear(codigo));
  test('un nombre solo como clave o propiedad SIN corchetes de un objeto; nunca una variable, una función ni algo calculado', (t) => {
    if (!conBabel(t)) return;
    assert.deepEqual(ctx('const o = { __SGM_DATO_01__: 1 };\nconst a = o.__SGM_DATO_01__ + o?.__SGM_DATO_01__;'), { '01': ['js-nombre'] });
    for (const malo of [
      'const __SGM_DATO_01__ = 1;',
      'f(__SGM_DATO_01__);',
      'const o = { __SGM_DATO_01__ };',
      'const a = o[__SGM_DATO_01__];',
      'function __SGM_DATO_01__() {}',
      'const o = { [__SGM_DATO_01__]: 1 };',
      'const a = <__SGM_DATO_01__ />;'
    ]) assert.throws(() => ctx(malo), ErrorContexto, malo);
  });
  test('99 §240 r4: tampoco la propiedad que se LLAMA (el dato elegiría qué método corre); leerla o definirla, sí', (t) => {
    if (!conBabel(t)) return;
    for (const malo of [
      'o.__SGM_DATO_01__();', 'o?.__SGM_DATO_01__();', 'o.__SGM_DATO_01__?.();', 'new o.__SGM_DATO_01__();', 'new o.__SGM_DATO_01__;',
      'o.__SGM_DATO_01__`x`;', '(o.__SGM_DATO_01__)();', 'o.__SGM_DATO_01__.call(o);', 'o.__SGM_DATO_01__.apply(o, []);',
      'o.__SGM_DATO_01__.bind(o)();', 'const a = o.__SGM_DATO_01__;\nconst b = o.__SGM_DATO_01__(1);'
    ]) assert.throws(() => ctx(malo), /método que se llama/, malo);
    // Como APPLUS 25 y 26 (una clave de objeto y una lectura FIRMANTES.X): solo eligen el nombre de la propiedad.
    assert.deepEqual(ctx('const F = { __SGM_DATO_01__: { nombre: 1 } };\nconst f = F.__SGM_DATO_01__ || F.otro;\nusar(F.__SGM_DATO_01__);\n'
      + 'F.__SGM_DATO_01__.nombre.toString();\nconst g = F?.__SGM_DATO_01__;'), { '01': ['js-nombre'] });
  });
  test('99 §240 r5: tampoco la propiedad que se ESCRIBE o se BORRA (el dato elegiría qué se cambia)', (t) => {
    if (!conBabel(t)) return;
    for (const malo of [
      'a.__SGM_DATO_01__ = v;', 'a.__SGM_DATO_01__ += v;', 'a.__SGM_DATO_01__ ??= v;', 'a.__SGM_DATO_01__ ||= v;', 'delete a.__SGM_DATO_01__;',
      'a.__SGM_DATO_01__++;', '++a.__SGM_DATO_01__;', 'for (a.__SGM_DATO_01__ in o) {}', 'for (a.__SGM_DATO_01__ of o) {}',
      '({x: a.__SGM_DATO_01__} = o);', '[a.__SGM_DATO_01__] = o;', '[a.__SGM_DATO_01__ = 1] = o;', '[...a.__SGM_DATO_01__] = o;',
      'for ([a.__SGM_DATO_01__] of o) {}', 'const b = a.__SGM_DATO_01__;\na.__SGM_DATO_01__ = b;'
    ]) assert.throws(() => ctx(malo), /propiedad que se escribe o se borra/, malo);
  });
  test('99 §240 r5: tampoco lo que LLEGA a una llamada por otro camino ( , || ?? ?: [ ][i] .call.call, un atributo JSX on…)', (t) => {
    if (!conBabel(t)) return;
    for (const malo of [
      '(0, a.__SGM_DATO_01__)();', '(a.__SGM_DATO_01__ || f)();', '(a.__SGM_DATO_01__ ?? f)();', '(c ? a.__SGM_DATO_01__ : f)();',
      '(c ? f : a.__SGM_DATO_01__)();', '[a.__SGM_DATO_01__][0]();', 'a.__SGM_DATO_01__.call.call(o);', '({f: a.__SGM_DATO_01__}).f();',
      '(g = a.__SGM_DATO_01__)();', 'new (c ? a.__SGM_DATO_01__ : f)();', '(0, a.__SGM_DATO_01__)`x`;',
      'const j = <b onClick={o.__SGM_DATO_01__} />;', 'const j = <b onChange={c ? o.__SGM_DATO_01__ : f} />;',
      'const j = <b onclick={o.__SGM_DATO_01__} />;', 'const j = <b onClick={o.__SGM_DATO_01__.bind(o)} />;',
      'const j = <b ref={o.__SGM_DATO_01__} />;', 'const j = <b dangerouslySetInnerHTML={o.__SGM_DATO_01__} />;'
    ]) assert.throws(() => ctx(malo), /método que se llama/, malo);
  });
  test('99 §240 r5: con corchetes, una marca en la cadena del nombre de lo que se llama o se escribe no tiene clase (leerlo sí: es una cadena)', (t) => {
    if (!conBabel(t)) return;
    for (const malo of [
      "a['__SGM_DATO_01__']();", 'a["__SGM_DATO_01__"]();', 'a[`__SGM_DATO_01__`]();', "new a['__SGM_DATO_01__']();", "a?.['__SGM_DATO_01__']();",
      "(0, a['__SGM_DATO_01__'])();", "a['__SGM_DATO_01__'].call(o);", "const j = <b onClick={o['__SGM_DATO_01__']} />;", "a['x' + '__SGM_DATO_01__']();",
      'a[`x${y}__SGM_DATO_01__`]();'
    ]) assert.throws(() => ctx(malo), /nombre entre corchetes de una propiedad que se llama/, malo);
    for (const malo of ["a['__SGM_DATO_01__'] = v;", 'delete a["__SGM_DATO_01__"];', "[a['__SGM_DATO_01__']] = o;"]) {
      assert.throws(() => ctx(malo), /nombre entre corchetes de una propiedad que se escribe o se borra/, malo);
    }
    assert.deepEqual(ctx("const b = a['__SGM_DATO_01__'];\nusar(a[\"__SGM_DATO_02__\"]);\na['__SGM_DATO_03__'].y();\nconst o = {'__SGM_DATO_04__': f};"),
      { '01': ['js-comilla-simple'], '02': ['js-comilla-doble'], '03': ['js-comilla-simple'], '04': ['js-comilla-simple'] });
  });
  test('99 §240 r6: se sigue lo leído en literales a CUALQUIER profundidad, lo que se esparce en JSX, la clase de la que se hereda y lo que va DENTRO del nombre entre corchetes de lo que se llama o se escribe', (t) => {
    if (!conBabel(t)) return;
    for (const malo of [
      '[[a.__SGM_DATO_01__]][0][0]();', '({o: {f: a.__SGM_DATO_01__}}).o.f();', '(0, [a.__SGM_DATO_01__])[0]();', '(c ? [a.__SGM_DATO_01__] : [])[0]();',
      '[...[a.__SGM_DATO_01__]][0]();', '({...{f: a.__SGM_DATO_01__}}).f();', 'const j = <b onClick={[[a.__SGM_DATO_01__]][0][0]} />;',
      'const j = <b {...{onClick: a.__SGM_DATO_01__}} />;', 'const j = <b {...a.__SGM_DATO_01__} />;', 'class C extends a.__SGM_DATO_01__ {}',
      'const C = class extends a.__SGM_DATO_01__ {};', 'x[a.__SGM_DATO_01__]();', 'x[`${a.__SGM_DATO_01__}`]();', "x['y' + a.__SGM_DATO_01__]();",
      'x[c[a.__SGM_DATO_01__]]();', 'const j = <b onClick={x[a.__SGM_DATO_01__]} />;', '[a.__SGM_DATO_01__].map(f);'
    ]) assert.throws(() => ctx(malo), /método que se llama/, malo);
    for (const malo of ['x[a.__SGM_DATO_01__] = 1;', 'delete x[a.__SGM_DATO_01__];', 'x[c[a.__SGM_DATO_01__]] += 1;']) {
      assert.throws(() => ctx(malo), /propiedad que se escribe o se borra/, malo);
    }
    for (const malo of ['a[/__SGM_DATO_01__/.source]();', 'a[/__SGM_DATO_01__/.source] = 1;']) assert.throws(() => ctx(malo), /nombre entre corchetes/, malo);
    // Lo que el comentario de claseDe dice que NO sigue (se pasa a una función): sigue siendo js-nombre. Leer de un
    // literal sin llamar, también; y una expresión regular entre corchetes que solo se lee sigue siendo js-regex.
    assert.deepEqual(ctx('h("b", {onClick: a.__SGM_DATO_01__});\nusar(a.__SGM_DATO_01__);\nconst n = [a.__SGM_DATO_01__].length;\nconst v = x[a.__SGM_DATO_01__];'), { '01': ['js-nombre'] });
    assert.deepEqual(ctx('const v = a[/__SGM_DATO_01__/.source];'), { '01': ['js-regex'] });
  });
  test('99 §240 r5: siguen siendo js-nombre la clave y la lectura simple (como APPLUS 25 y 26), también dentro de ||, ?: o una plantilla', (t) => {
    if (!conBabel(t)) return;
    assert.deepEqual(ctx('const F = { __SGM_DATO_01__: { nombre: 1 } };\nconst f = F[k] || F.__SGM_DATO_01__;\nconst h = c ? F.__SGM_DATO_01__ : F.otro;\n'
      + 'const s = `${F.__SGM_DATO_01__.nombre}`;\nconst {__SGM_DATO_01__: y} = F;\n[z = F.__SGM_DATO_01__] = o;\nconst j = <b title={F.__SGM_DATO_01__} />;'),
    { '01': ['js-nombre'] });
  });
  test('99 §240 r4: una letra de Unicode 16 (U+1E5D0) que Babel 7.25.0 no lee la frena la defensa por tokens, quepa o no en la clase de este motor', (t) => {
    if (!conBabel(t)) return;
    const pub = 'const F = { __SGM_DATO_01__: 1 };';
    const valor = 'Nombre' + String.fromCodePoint(0x1E5D0);
    assert.throws(() => babel.parsear(pub.replace('__SGM_DATO_01__', valor)), 'Babel 7.25.0 no la lee');
    assert.equal(mismaFormaJs(babel.parsear, pub, pub.replace('__SGM_DATO_01__', valor)), false);
  });
  test('cadenas, plantillas, texto y atributos JSX, comentarios y expresiones regulares, cada uno con su contexto', (t) => {
    if (!conBabel(t)) return;
    const c = ctx("const a = '__SGM_DATO_01__' + \"__SGM_DATO_02__\" + `x __SGM_DATO_03__ ${a}`;\n// __SGM_DATO_04__\n/* __SGM_DATO_05__ */\n"
      + 'const r = /__SGM_DATO_06__/;\nconst j = <p title="__SGM_DATO_07__">__SGM_DATO_08__</p>;');
    assert.deepEqual(c, {
      '01': ['js-comilla-simple'], '02': ['js-comilla-doble'], '03': ['js-plantilla'], '04': ['js-comentario-linea'],
      '05': ['js-comentario-bloque'], '06': ['js-regex'], '07': ['jsx-atributo'], '08': ['jsx-texto']
    });
  });
});

describe('99 §240 r5: publicar un programa corregido, paso 3 (scripts/facturacion-programa.mjs tablaDeLoSaneado, con Babel 7.25.0)', () => {
  // Inventado: el ejemplo de un campo (marca 01) y un nombre (marca 02). Con --anterior, el ejemplo pasa a ser un texto que
  // el programa publicado YA tiene escrito como palabra entera y la persona decide que es un dato (--literales).
  const tabla = { programa: { marcas: { '01': ['jsx-atributo'], '02': ['js-comilla-simple'] } }, estilos: { marcas: {} } };
  const v = { '01': 'PUEBLO UNO, PUEBLO DOS', '02': 'Persona Ficticia' };
  const paso3 = (pubProg, nuevo) => {
    const pub = { programa: pubProg, estilos: 'a{}' };
    const anterior = { programa: restaurarPrograma(pubProg, v, tabla.programa.marcas), estilos: 'a{}' };
    const textos = { programa: anterior.programa.replace(`Ej. ${v['01']}...`, `Ej. ${nuevo}...`), estilos: 'a{}' };
    const r = valoresPublicados({ textos, pub, tablaPub: tabla, tiposPublicados: { '01': 'acta', '02': 'privado' }, anterior });
    assert.equal(r.error, null);
    const n = numerarNuevos({ valores: r.valores, tipos: r.tipos, lista: [nuevo], textos, usadas: ['01', '02'], ultima: '02' });
    const saneado = { programa: sanear(textos.programa, n.valores), estilos: sanear(textos.estilos, n.valores) };
    // 99 §240 r5, vuelta 2: LUGARES dice qué marca nueva quedó en el lugar que perdió la 01 (para decir qué --publico
    // usar si no se puede tapar). r6: lo que queda a la vista lo revisa PALABRAS (abajo, «Pueblo Viejos»).
    const lp = lugaresPerdidos(pub, saneado, n.valores);
    assert.deepEqual(lp.deComun, { '03': ['01'] });
    return { pub, textos, n, saneado, rt: tablaDeLoSaneado(babel.parsear, saneado, { deComun: lp.deComun }) };
  };
  test('si el texto nuevo está escrito también como NOMBRE del código, taparlo lo dañaría: se niega diciendo qué hacer (sin valores)', (t) => {
    if (!conBabel(t)) return;
    for (const pubProg of [
      'const campo = <input value={estado.municipio} placeholder="Ej. __SGM_DATO_01__..." />;\nconst firma = \'__SGM_DATO_02__\';',
      'const municipio = 1;\nconst campo = <input placeholder="Ej. __SGM_DATO_01__..." />;\nconst firma = \'__SGM_DATO_02__\';'
    ]) {
      const { rt } = paso3(pubProg, 'municipio');
      assert.match(rt.error, /el texto nuevo del lugar de la marca 01, que va en --literales \(marca nueva 03\), también está escrito en el CÓDIGO/);
      assert.match(rt.error, /agregue --publico 01/);
      assert.ok(!rt.error.includes('municipio'), 'el mensaje no trae el valor');
    }
  });
  test('si solo está en textos o comentarios (aunque sea dentro de otra palabra), se tapa en TODOS sus lugares y el programa vuelve igual', (t) => {
    if (!conBabel(t)) return;
    const pubProg = '// el ejemplo se llena con Pueblo Viejo o con Pueblo Viejos\nconst campo = <input placeholder="Ej. __SGM_DATO_01__..." />;\n'
      + "const firma = '__SGM_DATO_02__';\nconst nota = 'Pueblo Viejo';";
    const { pub, textos, n, saneado, rt } = paso3(pubProg, 'Pueblo Viejo');
    assert.equal(rt.error, undefined);
    assert.deepEqual(rt.tabla.programa.marcas, { '02': ['js-comilla-simple'], '03': ['js-comentario-linea', 'js-comilla-simple', 'jsx-atributo'] });
    assert.ok(!saneado.programa.includes('Pueblo Viejo'), 'ya no queda a la vista');
    assert.match(saneado.programa, /__SGM_DATO_03__s\n/, 'también dentro de otra palabra');
    assert.equal(restaurarPrograma(saneado.programa, n.valores, rt.tabla.programa.marcas), textos.programa);
    // 99 §240 r6: el trozo «s» que queda pegado a la marca nueva es una palabra NUEVA en lo publicado (por la historia del
    // repo diría cómo termina el dato): se decide, aquí declarándola pública (o tapando entera «Pueblo Viejos»).
    const palabras = palabrasSinDecidir(pub, saneado, n.valores, babel.parsear);
    assert.deepEqual(palabras.map((p) => [p.linea, p.cuenta, p.pegada]), [[1, 's', ['03']]]);
    const lp = lugaresPerdidos(pub, saneado, n.valores, palabras);
    assert.match(decisiones({ perdidos: lp.perdidos, palabras }).error, /pegada a la marca 03/);
    assert.equal(decisiones({ perdidos: lp.perdidos, palabras, publicas: [{ linea: 1, n: 1, palabra: 's' }] }).error, null);
  });
  test('un texto nuevo que solo está DENTRO de un nombre del código no es «común»: es el dato nuevo de su marca, y al taparlo se niega (dentro de un nombre)', (t) => {
    if (!conBabel(t)) return;
    const pubProg = 'const campo = <input value={estado.municipios} placeholder="Ej. __SGM_DATO_01__..." />;\nconst firma = \'__SGM_DATO_02__\';';
    const anterior = restaurarPrograma(pubProg, v, tabla.programa.marcas);
    const textos = { programa: anterior.replace(`Ej. ${v['01']}...`, 'Ej. municipio...'), estilos: 'a{}' };
    const r = valoresPublicados({ textos, pub: { programa: pubProg, estilos: 'a{}' }, tablaPub: tabla });
    assert.equal(r.error, null);
    const saneado = { programa: sanear(textos.programa, r.valores), estilos: 'a{}' };
    const rt = tablaDeLoSaneado(babel.parsear, saneado, { deComun: lugaresPerdidos({ programa: pubProg, estilos: 'a{}' }, saneado, r.valores).deComun });
    assert.match(rt.error, /La marca 01 .*lugar sin clase permitida/);
    assert.match(rt.error, /no se puede tapar sin dañar ese nombre: corrija ese lugar en el original/);
    assert.ok(!rt.error.includes('municipio'));
  });
});

/**
 * Un import POR NOMBRE, con comillas simples o dobles y también con un valor por defecto delante: `import { A, B as C }
 * from '…'`, `import { A } from "…"`, `import X, { A } from '…'`. m[1] = los nombres, m[3] = la ruta. Lo usan las dos
 * pruebas G-006 (99 §244, 2.ª revisión: antes solo veían comillas simples y un nombre nuevo con comillas dobles pasaba).
 */
const RE_IMPORT_POR_NOMBRE = /import\s*(?:[\w$]+\s*,\s*)?\{([^}]*)\}\s*from\s*(['"])([^'"]+)\2/g;

describe('pages/facturacion.html (la lista, con el marco de SGM)', () => {
  const html = leer('pages', 'facturacion.html');
  test('G-006: la expresión de los imports por nombre ve comillas simples y dobles, e import X, { … } (2.ª revisión de 99 §244)', () => {
    const ver = (t) => [...t.matchAll(RE_IMPORT_POR_NOMBRE)].map((m) => [m[1].trim(), m[3]]);
    assert.deepEqual(ver(`import { A, B as C } from './a.js';`), [['A, B as C', './a.js']]);
    assert.deepEqual(ver(`import { A } from "./b.js";`), [['A', './b.js']]);
    assert.deepEqual(ver(`import X, { A } from '../c.js';\nimport Y,{B}from"../d.js"`), [['A', '../c.js'], ['B', '../d.js']]);
    assert.deepEqual(ver(`import {\n  A,\n  B\n} from '../e.js';`).map(([n, r]) => [n.split(/\s*,\s*/), r]), [[['A', 'B'], '../e.js']]);
    assert.deepEqual(ver(`import * as Z from './f.js'; import X from './g.js'; await import('./h.js');`), [], 'por espacio de nombres, por defecto o dinámico: no es por nombre');
    assert.deepEqual(ver(`import { A } from './a.js";`), [], 'comillas que no cierran igual: no es un import');
  });
  test('guardián de sesión, piel AQUA, su CSS y el módulo por import()', () => {
    assert.match(html, /<script type="module" src="\.\.\/assets\/js\/auth\/page-guard\.js"><\/script>/);
    assert.match(html, /aqua-shell\.js/);
    assert.match(html, /\.\.\/assets\/css\/facturacion\.css/);
    assert.match(html, /await import\('\.\.\/assets\/js\/ui\/facturacion\/app\.js'\)/);
    assert.match(html, /Ejecución \/ Facturación/);
  });
  test('la pantalla bloquea a quien no es administrador ANTES de leer la base', () => {
    const app = leer('assets', 'js', 'ui', 'facturacion', 'app.js');
    const bloqueo = app.indexOf("rol !== 'admin'");
    const repo = app.indexOf('crearRepositorioFacturacion()');
    assert.ok(bloqueo > 0 && repo > bloqueo, 'el aviso al no admin va antes de crear el repositorio');
    assert.doesNotMatch(app, /innerHTML/, 'nada de la base ni del archivo se pinta como HTML');
  });
  test('99 §240.10: Facturación NUNCA borra lo recordado según la lista (sin conexión llega vacía sin error); solo lo de quien no recuerda', () => {
    const app = leer('assets', 'js', 'ui', 'facturacion', 'app.js');
    assert.match(app, /import \{ olvidarNoRecordados \} from '\.\.\/\.\.\/domain\/facturacion_recuerdo\.js';/);
    assert.match(app, /borrarAlmacenLocal\(almacen\(\)\);\s*olvidarNoRecordados\(almacen\(\), GENERADORES\);/, 'al entrar, sin mirar la lista');
    assert.equal(app.match(/olvidarNoRecordados\(/g).length, 1, 'una sola vez');
    assert.doesNotMatch(app, /limpiarRecuerdo|recordarPorDatos|PREFIJO_RECUERDO|sgm\.facturacion\.recuerdo/, 'nada más toca lo recordado');
  });
  test('G-006 (3) y (5): entre archivos ya publicados de Facturación solo se importa por nombre lo que ya exportaban', () => {
    // Estos archivos se sirven sin versión en la URL (10 min de caché en Pages): un import nombrado de algo NUEVO en un
    // archivo ya publicado no enlaza mientras el viejo siga en caché, y la página se queda en «Cargando…» (99 §240.10,
    // 1.ª revisión). Lista CONGELADA de lo que cada uno exportaba y ya se importa por nombre. Si hace falta algo nuevo:
    // va en un archivo NUEVO o se importa por espacio de nombres (`import * as`); no se agrega aquí sin pensarlo.
    const YA_PUBLICADO = {
      'assets/js/domain/facturacion_generadores.js': ['CDN_GENERADOR', 'COL_FACTURACION', 'ErrorPrograma', 'GENERADORES', 'RE_MARCA',
        'SRI_GENERADOR', 'SUB_VERSIONES', 'TOPE_VALOR', 'borrarAlmacenLocal', 'generadorPorId', 'marca', 'nombreGenerador',
        'restaurarPrograma', 'rutasPublicadas', 'valorSeguro'],
      'assets/js/domain/facturacion_recuerdo.js': ['huellaDelRecuerdo', 'olvidarNoRecordados', 'recordarPorDatos'],
      'assets/js/domain/facturacion_carga.js': ['ErrorCarga', 'MSG_TABLA_DISTINTA', 'estadoProgramaVigente', 'huellaSha256', 'prepararCarga',
        'tablaCorresponde'],
      'assets/js/domain/facturacion_marcas.js': ['CONTEXTOS', 'RE_MARCA', 'TOPE_VALOR', 'claseDe', 'leerTablaMarcas', 'marca', 'mismaFormaCss',
        'mismaFormaJs', 'parsearConBabel', 'unidadEn', 'valorSeguro'],
      'assets/js/data/facturacion_generadores.js': ['ErrorFacturacion', 'MSG_SIN_PERFIL', 'MSG_SOLO_ADMIN', 'crearRepositorioFacturacion'],
      'assets/js/ui/facturacion/montaje.js': ['MSG_FORMA_PROGRAMA', 'montarGenerador'],
      // 99 §244 (A PROPÓSITO): los tres archivos NUEVOS de «Actas y pendientes · UT CIDET-CDM» se publican juntos por
      // primera vez con la pantalla que los usa (ui/facturacion/actas_cidet.js), así que hoy no hay copia vieja en caché.
      // Desde que se publiquen, esta es su lista CONGELADA: lo que exportaban el día de su primera publicación.
      'assets/js/domain/facturacion_actas.js': ['COL_ACTAS', 'CONTRATO_ACTAS', 'ESTADOS_ACTA', 'ESTADOS_AL_REGISTRAR', 'ETIQUETA_ESTADO',
        'ETIQUETA_TIPO', 'ErrorActa', 'GENERADOR_ACTAS', 'HOJA_ACTA', 'ITEMS_POR_TIPO', 'MIME_ACTA', 'SUB_PARTES_ACTA', 'TIPOS', 'TOPES_ACTA',
        'VERSION_ACTA', 'agruparPorPeriodo', 'bytesDeEntrada', 'celdasDeHoja', 'codigo', 'crc32', 'desescaparXml', 'documentoActa',
        'entradasZip', 'esIso', 'esPeriodo', 'esZip', 'extension', 'fechaDMA', 'fechaDeCelda', 'formatoCOP', 'huellaBytes', 'inflarConFlujos',
        'leerActaXlsx', 'leerHojaActa', 'leerHojaXlsx', 'leerNombreActa', 'nombreBase', 'normalizar', 'partesDeArchivo', 'partesPara',
        'prepararRegistro', 'revisarContraRegistro', 'seCruzan', 'sePuedeGuardar', 'servicioDeCelda', 'subtotalEquipo', 'textoPeriodo',
        'unirPartesArchivo'],
      // (2.ª revisión de 99 §244: + etiquetaDepartamento y etiquetaZona, antes de su primera publicación.)
      'assets/js/domain/facturacion_pendientes.js': ['COMO', 'EMPRESA_UT', 'ESTADOS_EJECUTADA', 'ESTADO_SIN_EJECUTAR', 'ITEMS_ESTIMADO',
        'ZONAS_UT', 'ZONA_SIN_UT', 'bloquesDe', 'calcularPendientes', 'corteTieneUt', 'elegirCorteUt', 'esEmpresaUt', 'esZonaUt',
        'etiquetaDepartamento', 'etiquetaZona', 'indiceInventario', 'numeroTrafo', 'preciosDe', 'reconocerEquipo', 'revisarCorte',
        'textoZonasUt', 'valorDeBloque', 'valorPorEquipo'],
      'assets/js/data/facturacion_actas.js': ['MSG_ACTA_NO_ACEPTO', 'MSG_ACTA_REPETIDA', 'MSG_ARCHIVO_DANADO', 'crearRepositorioActas', 'idActaNuevo'],
      // 99 §244.8 (A PROPÓSITO): «Descargar Excel» de «Actas y pendientes». Dos archivos NUEVOS que se publican juntos por
      // primera vez (hoy no hay copia vieja en caché); la pestaña carga el de la pantalla con import() al pulsar el botón.
      // Desde que se publiquen, esta es su lista CONGELADA: lo que exportaban el día de su primera publicación.
      'assets/js/domain/facturacion_actas_excel.js': ['COLUMNAS_ACTAS', 'COLUMNAS_EQUIPOS', 'COLUMNAS_PENDIENTES', 'COLUMNAS_RESUMEN',
        'FORMATO_FECHA', 'FORMATO_FECHA_HORA', 'FORMATO_PESOS', 'GRUPOS_PENDIENTES', 'NOMBRE_HOJA_ACTAS', 'NOTA_ESTIMADO', 'NOTA_SIN_CATALOGO',
        'NOTA_TRANSPORTE', 'ZONA_HORARIA_ACTAS', 'armarHojasActas', 'filasActas', 'filasEquipos', 'filasPendientes', 'filasPorPeriodo',
        'nombreArchivoActas', 'serialDeIso', 'serialDeMs', 'textoItems', 'valoresPorFila'],
      'assets/js/ui/facturacion/actas_excel.js': ['SHEETJS_SRI', 'SHEETJS_URL', 'TEXTOS_EXCEL_ACTAS', 'armarLibro', 'cargarSheetJS',
        'descargarExcelActas', 'entregarLibro', 'mensajeDeError'],
      // 99 §244.10 (A PROPÓSITO): los pendientes de la pestaña sin ODT (el inventario y las actas) y su Excel. Cuatro
      // archivos NUEVOS que se publican juntos por primera vez con la pestaña que los usa (hoy no hay copia vieja en caché);
      // a los publicados solo les piden nombres que ya exportaban. facturacion_zonas_ut.js (revisión de 99 §244.10) trae las
      // zonas, las etiquetas y el catálogo SIN pasar por facturacion_pendientes.js, que importa el módulo de ODT. Desde que
      // se publiquen, esta es su lista CONGELADA: lo que exportaban el día de su primera publicación.
      'assets/js/domain/facturacion_zonas_ut.js': ['ITEMS_ESTIMADO', 'ZONAS_UT', 'esZonaUt', 'etiquetaDepartamento', 'etiquetaZona', 'preciosDe',
        'textoLugar', 'textoZonasUt', 'valorPorEquipo'],
      'assets/js/domain/facturacion_pendientes_inventario.js': ['ESTADOS_FACTURADO', 'ETIQUETA_TIPO_EQUIPO', 'GRUPOS_INVENTARIO',
        'MARCA_PENDIENTES_INVENTARIO', 'NOTA_SIN_CATALOGO_INVENTARIO', 'NOTA_UNIVERSO_VACIO', 'NOTA_VALORES', 'calcularPendientesInventario',
        'equiposDelInventario', 'ordenEquipos', 'sumasPorEstado'],
      'assets/js/domain/facturacion_actas_excel_inventario.js': ['COLUMNAS_ACTAS_INVENTARIO', 'COLUMNAS_EQUIPOS_INVENTARIO',
        'COLUMNAS_PENDIENTES_INVENTARIO', 'COLUMNAS_RESUMEN_INVENTARIO', 'FORMATO_FECHA', 'FORMATO_FECHA_HORA', 'FORMATO_PESOS', 'MSG_CALCULO_OTRA_VERSION',
        'NOMBRE_HOJA_INVENTARIO', 'NOTA_FILAS_POR_ACTA', 'NOTA_TRANSPORTE', 'armarHojasInventario', 'filasActasInventario', 'filasEquiposDe',
        'filasPendientesInventario', 'filasPorPeriodoInventario', 'nombreArchivoActas', 'serialDeIso', 'serialDeMs', 'textoItems'],
      'assets/js/ui/facturacion/actas_excel_inventario.js': ['SHEETJS_SRI', 'SHEETJS_URL', 'TEXTOS_EXCEL_INVENTARIO', 'armarLibro', 'cargarSheetJS',
        'descargarExcelInventario', 'entregarLibro', 'mensajeDeError'],
      // 99 §245 (A PROPÓSITO): «Actas por mes de los aliados». Tres archivos NUEVOS de dominio y datos que se publican juntos
      // por primera vez con la pantalla y la captura que los usan (hoy no hay copia vieja en caché); de los ya publicados
      // solo importan por nombre lo que ya exportaban. Desde que se publiquen, esta es su lista CONGELADA: lo que exportaban
      // el día de su primera publicación.
      // (1.ª revisión de 99 §245, antes de su primera publicación: sin las exportaciones que nadie usaba; + las del Word.)
      'assets/js/domain/facturacion_actas_aliados.js': ['ALIADOS_ACTAS', 'COL_ACTAS_ALIADOS', 'COMBINACIONES_ACTA', 'CONTRATO_COMULSA',
        'ESTADOS_AL_GENERAR', 'ESTADOS_AL_SUBIR', 'ESTADOS_FACTURADOS', 'ETIQUETA_ORIGEN', 'ORIGENES', 'REGLA_TOTAL', 'TEXTOS_ACTAS_ALIADOS', 'TOPES_ALIADO',
        'VERSION_ACTA_ALIADO', 'agruparPorMes', 'aliadoPorId', 'claveCanonica', 'decidirCaptura', 'documentoAliado', 'esIdAliado', 'etiquetaAliado',
        'formatoPesos', 'idActaAliado', 'posiblesDuplicadas', 'subtotalCentavosEquipo', 'sumaDelGenerador', 'sumarMeses', 'textoMes', 'textoOt',
        'textoServicio', 'totalCentavosDe', 'ventanaDe', 'vistaActa'],
      'assets/js/domain/facturacion_actas_aliados_lector.js': ['PERFILES_CAPTURA', 'baseSubida', 'cantidadDe', 'contratoDeCelda', 'contratosDelWord',
        'datosDeGeneracion', 'datosDeSubida', 'datosSinExcel', 'emparejarSubida', 'esMesViejo', 'huellaTextoWord', 'leerResumenAliado', 'nombreConVarios',
        'periodoDelNombre', 'periodoPropuesto', 'revisarAliadoDelWord', 'revisarGeneracion', 'textoDelWord', 'totalDelWord', 'xmlDelWord'],
      'assets/js/data/facturacion_actas_aliados.js': ['crearRepositorioAliados'],
      // 99 §245 (A PROPÓSITO): las tres pantallas NUEVAS de «Actas por mes», que se publican por primera vez juntas. La
      // página carga actas_por_mes.js por import(), esta carga actas_subida.js por import() al pulsar «Subir actas», y
      // generador.js carga captura_actas.js por import() en paralelo. Por nombre, solo actas_por_mes.js importa MODO_CAPTURA
      // de captura_actas.js (1.ª revisión: su texto depende del modo; los dos se publican juntos). Desde que se publiquen,
      // esta es su lista CONGELADA: lo que exportaban el día de su primera publicación.
      'assets/js/ui/facturacion/actas_por_mes.js': ['MESES_VENTANA', 'montarActasPorMes', 'textoSumas', 'ventanaInicial'],
      'assets/js/ui/facturacion/actas_subida.js': ['abrirSubida', 'actaGuardable', 'anularDe', 'avisosDelLote', 'centavosDeTexto', 'nombreNeutro',
        'textoDeCentavos'],
      'assets/js/ui/facturacion/captura_actas.js': ['ErrorCaptura', 'MODO_CAPTURA', 'TEXTOS_CAPTURA', 'instalarCaptura', 'modoDeCaptura'],
      // 99 §283 (A PROPÓSITO): los tres archivos NUEVOS de «ANS», que se publican juntos por primera vez. Su lista CONGELADA.
      'assets/js/domain/facturacion_ans.js': ['COL_ANS', 'COMBINACIONES_ANS', 'CONTRATOS_ANS', 'CONTRATO_MOTO_ANTERIOR', 'ESTADOS_ANS', 'TOPES_ANS',
        'VERSION_ANS', 'agruparAns', 'aliadoDeContrato', 'aniosDe', 'cuadroDelAnio', 'documentoAns', 'etiquetaContrato', 'idAns', 'leerAns',
        'leerParrafosAns', 'mesesSinAns', 'parrafosDeXml', 'vigentesDe'],
      'assets/js/data/facturacion_ans.js': ['crearRepositorioAns'],
      'assets/js/ui/facturacion/ans.js': ['montarAns']
    };
    const carpetas = { 'assets/js/ui/facturacion': () => true, 'assets/js/domain': (f) => f.startsWith('facturacion_'), 'assets/js/data': (f) => f.startsWith('facturacion_') };
    const archivos = Object.entries(carpetas).flatMap(([d, ok]) => readdirSync(join(RAIZ, d)).filter((f) => f.endsWith('.js') && ok(f)).map((f) => `${d}/${f}`));
    let revisados = 0;
    for (const f of archivos) {
      const js = leer(f);
      for (const m of js.matchAll(RE_IMPORT_POR_NOMBRE)) {
        const destino = posix.normalize(posix.join(posix.dirname(f), m[3]));
        if (!archivos.includes(destino)) continue;
        assert.ok(YA_PUBLICADO[destino], `${f} importa por nombre de ${destino}, que no está en la lista: agréguela con lo que ya exportaba`);
        for (const n of m[1].split(',').map((x) => x.trim().split(/\s+as\s+/)[0]).filter(Boolean)) {
          assert.ok(YA_PUBLICADO[destino].includes(n), `${f}: «${n}» de ${destino} es nuevo (G-006: archivo nuevo o import * as)`);
          revisados++;
        }
      }
    }
    assert.ok(revisados >= 40, 'la prueba de verdad revisó los imports (' + revisados + ')');
  });
  test('G-006 ampliado (99 §244, 1.ª revisión): lo que Facturación importa por nombre de archivos YA publicados de OTROS módulos', () => {
    // «Actas y pendientes» importa por nombre del esquema, de los indicadores de ODT y de sus cortes: archivos de otros
    // módulos, ya publicados y servidos sin versión en la URL (10 min de caché). El mismo riesgo de arriba: un nombre NUEVO
    // en uno de ellos no enlaza mientras siga en caché la copia vieja, y la pestaña se queda en «Cargando…». Lista
    // CONGELADA de lo que cada uno YA exportaba en origin/main el 2026-12-02 (comprobado con git show) y Facturación ya
    // importa. Cualquier import por nombre de un archivo de fuera de Facturación debe estar aquí: si hace falta algo que
    // no está, va en un archivo NUEVO o con `import * as`; un nombre viejo se agrega solo comprobando que ya se publicó.
    const YA_PUBLICADO_AJENO = {
      'assets/js/domain/schema.js': ['DEPARTAMENTOS', 'ZONAS'],
      'assets/js/domain/odt_afinia_ind_lectores.js': ['ultimoCorteDeTodos'],
      'assets/js/domain/odt_afinia_cumplimiento.js': ['corteTraeEjecucion'],
      // (99 §244.10: la pestaña ya no lee cortes de ODT; salieron textoFechaDatos de odt_afinia_indicadores.js y
      // crearRepositorioCortes de data/odt_afinia_cortes.js. Los dos de arriba siguen: los importa facturacion_pendientes.js,
      // que se conserva para la herramienta local de Claude. Ni la pestaña ni su Excel llegan a él: lo fija
      // tests/facturacion_pendientes_inventario.test.js recorriendo sus imports.)
      // Ya estaba desde 99 §240 (ui/facturacion/generador.js): sin él la lista no cubriría todos los imports.
      'assets/js/auth/session-guard.js': ['ensureSession']
    };
    // La lista no miente: cada nombre sigue exportado por su archivo.
    for (const [f, nombres] of Object.entries(YA_PUBLICADO_AJENO)) {
      const js = leer(f);
      for (const n of nombres) assert.match(js, new RegExp(`export\\s+(?:async\\s+)?(?:const|let|function\\*?|class)\\s+${n}\\b`), `${f} ya no exporta ${n}`);
    }
    const carpetas = { 'assets/js/ui/facturacion': () => true, 'assets/js/domain': (f) => f.startsWith('facturacion_'), 'assets/js/data': (f) => f.startsWith('facturacion_') };
    const archivos = Object.entries(carpetas).flatMap(([d, ok]) => readdirSync(join(RAIZ, d)).filter((f) => f.endsWith('.js') && ok(f)).map((f) => `${d}/${f}`));
    const revisados = new Set();
    for (const f of archivos) {
      for (const m of leer(f).matchAll(RE_IMPORT_POR_NOMBRE)) {
        if (!m[3].startsWith('.')) continue;
        const destino = posix.normalize(posix.join(posix.dirname(f), m[3]));
        if (archivos.includes(destino)) continue;   // de Facturación: lo revisa la prueba de arriba
        assert.ok(YA_PUBLICADO_AJENO[destino], `${f} importa por nombre de ${destino} (de otro módulo), que no está en la lista congelada`);
        for (const n of m[1].split(',').map((x) => x.trim().split(/\s+as\s+/)[0]).filter(Boolean)) {
          assert.ok(YA_PUBLICADO_AJENO[destino].includes(n), `${f}: «${n}» de ${destino} no está en lo que ya se publicó (G-006: archivo nuevo o import * as)`);
          revisados.add(destino + ':' + n);
        }
      }
    }
    // Hoy se importan los 5 nombres de la lista (si uno deja de usarse, se saca de la lista).
    assert.deepEqual([...revisados].sort(), Object.entries(YA_PUBLICADO_AJENO).flatMap(([f, ns]) => ns.map((n) => f + ':' + n)).sort());
  });
});

describe('pages/facturacion-generador.html (la página de UN generador)', () => {
  const html = leer('pages', 'facturacion-generador.html');
  test('sin el marco de SGM (ni AQUA ni el guardián en línea): solo las fuentes del original, #root y su módulo', () => {
    assert.doesNotMatch(html, /aqua|page-guard|admin-guard/);
    assert.ok(html.includes(`<link href="${FUENTES.replace(/&/g, '&amp;')}" rel="stylesheet">`) || html.includes(`<link href="${FUENTES}" rel="stylesheet">`), 'las mismas fuentes del original');
    assert.match(html, /<div id="root"><\/div>/);
    assert.match(html, /<script type="module" src="\.\.\/assets\/js\/ui\/facturacion\/generador\.js"><\/script>/);
    assert.equal((html.match(/<script/g) || []).length, 1, 'ninguna librería se carga antes de comprobar la sesión');
  });
  test('el módulo exige administrador, comprueba la huella y monta con las librerías del original', () => {
    const js = leer('assets', 'js', 'ui', 'facturacion', 'generador.js');
    assert.match(js, /ensureSession\(\{ requireAdmin: true \}\)/);
    assert.ok(js.indexOf('ensureSession({') < js.indexOf('generadorPorId(id)'), 'primero la sesión (muestra la página), después el id');
    assert.match(js, /huellaSha256\(vigente\.datos\) !== vigente\.huella/);
    assert.match(js, /estadoProgramaVigente\(programa, vigente, tabla\.programa\.marcas\)/, 'arma el programa (con la clase de cada marca) y lo compara con el del archivo cargado');
    assert.match(js, /leerTablaMarcas\(marcas, gen\.id\)/, 'lee la tabla de marcas de ESE generador');
    assert.match(js, /tablaCorresponde\(tabla, programa, estilos\)/, 'y comprueba que sea la de ese programa y esos estilos');
    assert.match(js, /mismaFormaCss\(estilos, original\.estilos\)/, 'defensa por tokens de los estilos');
    assert.match(js, /montarGenerador\(\{[^}]*publicado: programa \}\)/, 'pasa el publicado para la defensa por tokens del programa');
    assert.match(js, /estado\.estado === 'distinto'[\s\S]{0,40}avisar\(/, 'avisa si el programa que corre no es el del archivo');
    assert.match(js, /restaurarPrograma\(estilos, extra, tabla\.estilos\.marcas\)/);
    assert.match(js, /delete datos\.__extra/);
    assert.match(js, /borrarAlmacenLocal\(almacen\(\), gen\.id\);\s*window\.addEventListener\('pagehide'/, 'borra el localStorage del programa al abrir y al cerrar');
    assert.ok(js.indexOf('borrarAlmacenLocal(almacen(), gen.id)') < js.indexOf('await montarGenerador('), 'antes de montar');
    // 99 §240.10: lo que recuerda un generador que recuerda (Aceite) va a la clave de ESTOS datos, desviado ANTES de
    // montar (el programa lee lo recordado al arrancar) y DESPUÉS de borrar su clave propia; desde el archivo NUEVO
    // (G-006 (3): un import nombrado de algo nuevo en un archivo ya publicado se rompe con la versión vieja en caché).
    assert.match(js, /import \{ recordarPorDatos, huellaDelRecuerdo \} from '\.\.\/\.\.\/domain\/facturacion_recuerdo\.js';/);
    // La huella de lo recordado: los valores de las marcas (extra) y el programa PUBLICADO (no las listas de APP_DATA).
    assert.match(js, /recordarPorDatos\(\{ almacen: almacen\(\), proto: window\.Storage && window\.Storage\.prototype, gen, huella: await huellaDelRecuerdo\(extra, programa\) \}\);/);
    assert.match(js, /const extra = datos\.__extra \|\| \{\};/);
    assert.match(js, /const \[programa, estilos, marcas\] = await Promise\.all\(\[texto\(rutas\.programa\)/);
    assert.ok(js.indexOf('borrarAlmacenLocal(almacen(), gen.id)') < js.indexOf('recordarPorDatos({'), 'después de borrar la clave propia');
    assert.ok(js.indexOf('recordarPorDatos({') < js.indexOf('await montarGenerador('), 'antes de montar');
    assert.ok(js.indexOf('huellaSha256(vigente.datos) !== vigente.huella') < js.indexOf('recordarPorDatos({'), 'con la huella ya comprobada');
    // 99 §245: la captura de las actas se carga EN PARALELO por import() (archivo nuevo, G-006: nunca por nombre) ANTES de
    // montar y se instala DESPUÉS (las funciones del programa existen recién montado); si no carga o no se instala, un
    // aviso y el generador sigue igual.
    const imp = js.indexOf("const capturaP = import('./captura_actas.js').catch((e) => e);");
    assert.ok(imp > 0 && imp < js.indexOf('await montarGenerador('), 'el import() de la captura, antes de montar');
    assert.ok(js.indexOf('instalarCaptura(') > js.indexOf('await montarGenerador('), 'instalarCaptura, después de montar');
    assert.doesNotMatch(js, /from '\.\/captura_actas\.js'/, 'la captura nunca se importa por nombre');
    const tras = js.slice(js.indexOf('await montarGenerador('));
    assert.match(tras, /try \{\s*const m = await capturaP;[\s\S]*?await m\.instalarCaptura\(\{ win: window, gen, sesion \}\);\s*\} catch \(e\) \{[\s\S]*?avisar\(MSG_SIN_CAPTURA\);/);
    assert.match(js, /const MSG_SIN_CAPTURA = 'Las actas que genere aquí NO se guardarán solas en SGM\. Súbalas en Facturación → Actas por mes\.';/);
    const m = leer('assets', 'js', 'ui', 'facturacion', 'montaje.js');
    assert.match(m, /for \(const src of CDN_GENERADOR\) await cargarScript\(src, doc, SRI_GENERADOR\[src\]\)/);
    assert.match(m, /s\.integrity = integridad; s\.crossOrigin = 'anonymous';/, 'cada librería con su huella SRI');
    assert.match(m, /s\.type = 'text\/babel';\s*s\.id = 'app-code';/);
    assert.match(m, /win\.Babel\.transformScriptTags\(\);/);
    assert.ok(m.indexOf('win.APP_DATA = appData') < m.indexOf('for (const src of CDN_GENERADOR)'), 'APP_DATA antes de las librerías');
    const forma = m.indexOf('mismaFormaJs(parsearConBabel(win.Babel), publicado, programa)');
    assert.ok(forma > m.indexOf('for (const src of CDN_GENERADOR)') && forma < m.indexOf('win.Babel.transformScriptTags();'), 'la defensa por tokens, con el Babel de la página, ANTES de compilar');
  });
  test('las librerías son las de los originales (mismas versiones y orden)', () => {
    assert.deepEqual(CDN_GENERADOR.map((u) => u.split('/libs/')[1].split('/').slice(0, 2).join('@')), [
      'react@18.3.1', 'react-dom@18.3.1', 'babel-standalone@7.25.0', 'jszip@3.10.1', 'xlsx@0.18.5'
    ]);
  });
});

describe('menú, reglas y publicación', () => {
  test('«Facturación» en Ejecución, solo para administradores (sb-admin), con su comentario 99 §240', () => {
    const shell = leer('assets', 'js', 'aqua-shell.js');
    const ejec = shell.slice(shell.indexOf('<div class="sb-group-title">Ejecución</div>'), shell.indexOf('<div class="sb-group-title">Análisis</div>'));
    assert.match(ejec, /<a href="\$\{u\('pages\/facturacion\.html'\)\}" class="sb-item sb-admin" data-key="facturacion">/);
    assert.match(ejec, /99 §240/);
  });
  test('firestore.rules: bloque propio, solo admin con perfil, nada se borra, versiones inmutables', () => {
    const r = leer('firestore.rules');
    const i = r.indexOf('match /facturacion_generadores/{id}');
    assert.ok(i > 0);
    const bloque = r.slice(r.lastIndexOf('// Facturación · generadores', i), r.indexOf('// ── Rastro de actividad del visitante', i));
    assert.match(bloque, /99 §240/);
    assert.match(bloque, /function facAdmin\(\) \{ return hasProfile\(\) && isAdmin\(\); \}/);
    assert.match(bloque, /hashing\.sha256\(d\.datos\)\.toHexString\(\)\.lower\(\) == d\.huella/);
    assert.equal((bloque.match(/allow delete: if false;/g) || []).length, 1);
    assert.match(bloque, /allow update, delete: if false;/);
    assert.doesNotMatch(bloque, /allow (read|write)/, 'cada operación con su regla');
  });
  test('Pages publica pages/ y assets/ enteros (no hace falta tocar pages.yml)', () => {
    const y = leer('.github', 'workflows', 'pages.yml');
    assert.match(y, /cp -R index\.html home\.html pages admin assets /);
  });
});
