#!/usr/bin/env node
/**
 * facturacion-programa.mjs — publica (o revisa) el PROGRAMA de un generador de actas en assets/facturacion/<id>/
 * (99 §240). El repo es PÚBLICO: el programa se publica con los datos que trae escritos cambiados por marcas
 * __SGM_DATO_NN__ (privados: cédulas, NIT, pedidos, valores, nombres…; y de actas anteriores y del catálogo: fechas,
 * periodos, matrículas, alcances, descripciones de ítems con sus cantidades, lugares copiados de un acta, ejemplos de
 * los campos…; la lista completa, en la cabecera de domain/facturacion_generadores.js). Los valores viven solo en
 * Firestore (APP_DATA.__extra, los carga el administrador desde la página Facturación).
 *
 *   node scripts/facturacion-programa.mjs --id <id> --original <Generador_….html> [--anterior <Generador_….html>]
 *                                         [--literales <lista.json>] [--escribir] [--babel <babel.min.js 7.25.0>]
 *
 *   --id         applus · cdm-g1 · tys-g2 · tys-g3 · moto · pls-rco · aceite-cidet-cdm
 *   --original   el HTML original del generador (repo local `generadores-actas-afinia`, NUNCA dentro de este repo)
 *   --anterior   (opcional) el HTML original que se publicó ANTES (el que corresponde al app.jsx publicado hoy), p. ej.
 *                `git -C ~/Proyectos/generadores-actas-afinia show HEAD:Generador_Acta_Applus.html > <carpeta temporal>/
 *                anterior.html`, FUERA de este repo. Hace falta cuando el original nuevo cambió justo al lado de una marca
 *                (la marca ya no se halla por su contexto) o en su lugar (99 §240 r4: ahí trae ahora un texto que el
 *                programa publicado ya tiene escrito, o el mismo de otra marca): su valor se toma del anterior y, si
 *                sigue en el original nuevo, conserva su número; si ya no está, la marca se retira (y su número no se
 *                vuelve a usar: marcas.json guarda la «ultima» usada y los datos nuevos siempre van por encima).
 *   --literales  (opcional) un JSON con una LISTA de textos NUEVOS que el programa trae escritos: cada uno un texto
 *                (dato privado) o {"valor": "…", "tipo": "acta"} (texto de un acta anterior o del catálogo). Debe vivir
 *                FUERA del repo. Los que ya estaban publicados se reconocen solos: se sacan comparando el original con
 *                el app.jsx publicado (como hace la página).
 *   --escribir   escribe app.jsx, estilos.css y marcas.json; sin él, solo revisa (no toca nada).
 *   --babel      (opcional) un babel.min.js 7.25.0 ya descargado; si no, el de scripts/facturacion-babel.mjs.
 *
 * Cuándo se usa: cuando el Ingeniero cambia el programa de un generador en su copia local (p. ej. una corrección en
 * el de APPLUS) y hay que subir ese cambio a SGM. Comprueba, antes de escribir:
 *   · el CONTEXTO de cada marca (dónde está: cadena, plantilla, texto JSX, comentario, expresión regular…), derivado con
 *     Babel 7.25.0 (el de los originales) para el programa y con `tokensCss` para los estilos, y que cada valor quepa en
 *     la clase de su marca (domain/facturacion_marcas.js). La tabla queda en assets/facturacion/<id>/marcas.json;
 *   · que el programa publicado, con los valores en sus marcas, sea LETRA POR LETRA el del original, y con la MISMA
 *     secuencia de tokens;
 *   · que cada marca se pueda hallar también por su contexto (la página lo necesita si el original cambia después);
 *   · que no quede nada con FORMA de dato (NIT, cédulas, valores con puntos de miles, números largos, base64,
 *     matrículas, fechas, periodos, cantidades de ejemplo).
 * Ojo: cada valor se cambia por su marca en TODO el texto (si el mismo texto está en otro lugar, también se tapa); por
 * eso, si una palabra suelta de un acta está además dentro de un ejemplo más largo, se marca también ese ejemplo entero
 * (va primero: los valores más largos se tapan antes) y así ninguna marca queda a medio adivinar.
 * Nunca imprime un valor: solo claves, cuentas, contextos y muestras tapadas.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, realpathSync } from 'node:fs';
import { dirname, resolve, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { generadorPorId, rutasPublicadas, marca, restaurarPrograma, literalesPorForma, clavesDeMarcas } from '../assets/js/domain/facturacion_generadores.js';
import { extraerBloques, extraerDatosPrograma, unirEstilos, normalizarFinDeLinea } from '../assets/js/domain/facturacion_carga.js';
import {
  contextosJs, contextosCss, valorSeguro, claseDe, mismaFormaJs, mismaFormaCss, TIPOS_MARCA, TOPE_VALOR
} from '../assets/js/domain/facturacion_marcas.js';
import { cargarBabel } from './facturacion-babel.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const salir = (msg, codigo = 1) => { console.error('❌ ' + msg); process.exit(codigo); };
const sha256 = (t) => createHash('sha256').update(t, 'utf8').digest('hex');

function argumentos(argv) {
  const o = { escribir: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = () => { if (i + 1 >= argv.length) salir('falta el valor de ' + a, 2); return argv[++i]; };
    if (a === '--id') o.id = v();
    else if (a === '--original') o.original = resolve(v());
    else if (a === '--literales') o.literales = resolve(v());
    else if (a === '--anterior') o.anterior = resolve(v());
    else if (a === '--babel') o.babel = resolve(v());
    else if (a === '--escribir') o.escribir = true;
    else salir('opción desconocida: ' + a + ' (ver la cabecera del script)', 2);
  }
  return o;
}

/** ¿La ruta está dentro de este repo? (las listas de valores y los originales NO deben estarlo). */
const dentroDelRepo = (p) => !relative(ROOT, p).startsWith('..');

export function sanear(programaOriginal, valoresPorClave) {
  let texto = normalizarFinDeLinea(programaOriginal);
  const pares = Object.entries(valoresPorClave).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  for (const [k, v] of pares) texto = texto.split(v).join(marca(k));
  return texto;
}

/** Cómo se pide el --anterior en los mensajes. */
const USE_ANTERIOR = 'vuelva a correr con --anterior <el HTML original que se publicó antes> (por ejemplo, sacado de la historia de git de ' +
  'generadores-actas-afinia, en una carpeta FUERA de este repo)';

/**
 * Paso 1: los valores de las marcas YA publicadas, sacados del original nuevo (`textos`: {programa, estilos}) comparándolo
 * con lo publicado (`pub`: {programa, estilos}; `tablaPub`: {programa:{marcas}, estilos:{marcas}}). Si el original cambió
 * justo al lado de una marca (no se halla por su contexto, o da valores distintos en sus lugares) o EN su lugar (99 §240
 * r4: su texto es ahora uno que el programa publicado ya trae escrito, o el mismo de otra marca), su valor sale del
 * `anterior` ({programa, estilos} del HTML que se publicó antes, que debe ser IGUAL a lo publicado con un valor en cada
 * marca): si ese valor sigue en el original nuevo, la marca conserva su número; si no, se retira. Sin `anterior`, esas
 * marcas son un error que dice qué pasó y qué hacer. `tiposPublicados`: {NN: 'privado'|'acta'} de marcas.json.
 * Devuelve {valores, tipos, avisos, error, igual} (nunca imprime ni devuelve en `avisos`/`error` un valor). 99 §240.
 */
export function valoresPublicados({ textos, pub, tablaPub, tiposPublicados = {}, anterior = null }) {
  const valores = {};
  const tipos = {};
  const avisos = [];
  const igual = {};
  const pendientes = new Set();
  const choques = new Set();
  const tipoDe = (k) => (TIPOS_MARCA.includes(tiposPublicados[k]) ? tiposPublicados[k] : 'privado');
  for (const q of ['programa', 'estilos']) {
    const ex = extraerDatosPrograma(textos[q], pub[q], { marcas: tablaPub[q].marcas });
    igual[q] = ex;
    ex.faltan.forEach((k) => pendientes.add(k));
    ex.choques.forEach((k) => { pendientes.add(k); choques.add(k); });
    for (const [k, v] of Object.entries(ex.extra)) {
      if (k in valores && valores[k] !== v) { pendientes.add(k); choques.add(k); continue; }
      valores[k] = v;
      tipos[k] = tipoDe(k);
    }
  }
  for (const k of pendientes) { delete valores[k]; delete tipos[k]; }
  const sinHallar = [...pendientes].sort();
  // 99 §240 r4: al publicar, cada valor se tapa en TODO el texto, así que lo publicado nunca trae un valor escrito tal
  // cual. Si el texto que el original trae ahora en el lugar de una marca SÍ está escrito en lo publicado (fuera de las
  // marcas), el dato se cambió por un texto común del programa (p. ej. el ejemplo «Ej. …» de un campo pasó a ser
  // «Ej. municipio...»): publicarlo como dato lo taparía también en el código. Y si dos marcas traen ahora el MISMO texto,
  // al publicar tomaría el número de una sola y la otra quedaría sin lugar. Esas marcas también quedan pendientes.
  const publicadoSinMarcas = `${pub.programa}\n${pub.estilos}`.replace(/__SGM_DATO_\d{2,3}__/g, '\u0000');
  const comunes = Object.keys(valores).filter((k) => publicadoSinMarcas.includes(valores[k])).sort();
  const porTexto = new Map();
  for (const [k, v] of Object.entries(valores)) porTexto.set(v, [...(porTexto.get(v) || []), k]);
  const repetidas = [...porTexto.values()].filter((ks) => ks.length > 1).map((ks) => ks.sort());
  for (const k of [...comunes, ...repetidas.flat()]) { pendientes.add(k); choques.add(k); delete valores[k]; delete tipos[k]; }
  const lista = [...pendientes].sort();
  if (lista.length && !anterior) {
    const partes = [];
    if (sinHallar.length) partes.push(`el original cambió justo al lado de las marcas ${sinHallar.join(', ')}: no se pueden hallar por su contexto.`);
    if (comunes.length) {
      partes.push(`en el lugar de las marcas ${comunes.join(', ')} el original trae ahora un texto que el programa publicado ya tiene ` +
        'escrito en otros lugares (una palabra común, no el dato que había): parece que ese dato se quitó o se cambió. Publicarlo como ' +
        'dato lo taparía también en esos otros lugares (p. ej. en nombres del código) y el programa se dañaría.');
    }
    for (const ks of repetidas) {
      partes.push(`las marcas ${ks.join(', ')} traen ahora el mismo texto en el original: al publicar, ese texto tomaría el número de una ` +
        'sola y la otra quedaría sin lugar.');
    }
    return {
      valores, tipos, avisos, igual,
      error: partes.join(' ') + ` Qué hacer: ${USE_ANTERIOR}. De ahí salen los valores de esas marcas: la que ya no esté en el ` +
        'original nuevo se retira y su lugar queda con el texto nuevo tal cual (si ese texto nuevo es un dato, páselo además en ' +
        '--literales). Si el cambio no fue a propósito, corrija ese lugar en el original.'
    };
  }
  if (lista.length) {
    for (const q of ['programa', 'estilos']) {
      const exA = extraerDatosPrograma(anterior[q], pub[q], { soloExacto: true, marcas: tablaPub[q].marcas });
      if (!exA.igual) return { valores, tipos, avisos, igual, error: `el --anterior no es el original que se publicó (${q} distinto del publicado): use el HTML que corresponde al app.jsx publicado hoy` };
      for (const k of lista) {
        if (!Object.prototype.hasOwnProperty.call(exA.extra, k)) continue;
        const v = exA.extra[k];
        if (k in valores && valores[k] !== v) return { valores, tipos, avisos, igual, error: `la marca ${k} vale distinto en el programa y en los estilos del --anterior` };
        valores[k] = v;
      }
    }
    // ¿Sigue el valor en el original nuevo FUERA de los valores más largos que lo contienen? (al sanear se tapan primero
    // los más largos: si solo queda dentro de ellos, no le queda ningún lugar propio y se retira; 99 §240 r3.)
    const sigueFuera = (t, k, v) => Object.entries(valores)
      .filter(([kk, w]) => kk !== k && typeof w === 'string' && w.length > v.length && w.includes(v))
      .sort((a, b) => b[1].length - a[1].length)
      .reduce((acc, [, w]) => acc.split(w).join('\u0000'), t).includes(v);
    for (const k of lista) {
      const v = valores[k];
      const sigue = typeof v === 'string' && (sigueFuera(textos.programa, k, v) || sigueFuera(textos.estilos, k, v));
      if (sigue) {
        tipos[k] = tipoDe(k);
        avisos.push(`marca ${k}: su valor sale del --anterior (sigue en el original nuevo; conserva su número)` +
          (choques.has(k) ? '; en algún lugar el original trae ahora OTRO texto: si es un dato, páselo en --literales' : ''));
      } else {
        delete valores[k];
        avisos.push(`marca ${k}: su valor ya no está en el original nuevo: se retira (su número no se vuelve a usar; si el dato cambió, pase el nuevo en --literales)`);
      }
    }
  }
  return { valores, tipos, avisos, igual, error: null };
}

/** «07» · «123»: el número de una marca como se escribe en ella. */
const numero = (n) => String(n).padStart(2, '0');

/**
 * Paso 2: numera los textos NUEVOS de --literales (`lista`: textos o {valor, tipo}) con números que NUNCA se usaron:
 * por encima de `ultima` (el último número usado, que marcas.json guarda desde 99 §240 r3) y de `usadas` (los de lo
 * publicado y de marcas.json). Así el número de una marca RETIRADA (--anterior) no vuelve a salir aunque ya no esté en
 * ningún archivo: unos datos viejos de Firestore (APP_DATA.__extra) no ponen su valor en un lugar que ya no es el suyo.
 * `valores`/`tipos`: los ya conocidos (paso 1); `textos`: {programa, estilos} del original. Devuelve copias:
 * {valores, tipos, nuevos, ultima} (`ultima`: el mayor número usado hasta ahora, para escribirlo en marcas.json). Lanza
 * un Error con el motivo (nunca con el valor).
 */
export function numerarNuevos({ valores = {}, tipos = {}, lista = [], textos, usadas = [], ultima = null }) {
  if (!Array.isArray(lista)) throw new Error('--literales debe ser una lista');
  if (ultima !== null && ultima !== undefined && !/^\d{2,3}$/.test(String(ultima))) throw new Error('marcas.json trae una «ultima» que no es un número de marca');
  const out = { valores: { ...valores }, tipos: { ...tipos }, nuevos: 0 };
  let n = Math.max(0, Number(ultima || 0), ...[...usadas, ...Object.keys(valores)].map(Number));
  const ya = new Set(Object.values(out.valores));
  for (const x of lista) {
    const v = typeof x === 'string' ? x : x && x.valor;
    const tipo = typeof x === 'string' ? 'privado' : (x && x.tipo) || 'privado';
    if (typeof v !== 'string') throw new Error('un elemento de --literales no es un texto ni {valor, tipo}');
    if (!TIPOS_MARCA.includes(tipo)) throw new Error('un elemento de --literales tiene un tipo desconocido (privado o acta)');
    if (ya.has(v)) continue;
    if (v.length < 4) throw new Error('un valor de --literales tiene menos de 4 caracteres');
    if (v.length > TOPE_VALOR) throw new Error(`un valor de --literales pasa de ${TOPE_VALOR} caracteres`);
    if (!textos.programa.includes(v) && !textos.estilos.includes(v)) throw new Error(`un valor de --literales (${v.length} caracteres) no está ni en el programa ni en los estilos`);
    n += 1;
    const k = numero(n);
    out.valores[k] = v;
    out.tipos[k] = tipo;
    ya.add(v);
    out.nuevos += 1;
  }
  return { ...out, ultima: numero(n) };
}

/**
 * El mensaje (sin valores) cuando, al sanear, unas marcas no quedaron en ningún lugar propio (99 §240 r4: antes decía
 * siempre «otro valor más largo los contiene entero», también cuando la causa era que dos marcas traían el mismo texto).
 */
export function mensajeSinUso(sinUso, valores) {
  const otras = (k, cumple) => Object.keys(valores).filter((kk) => kk !== k && cumple(valores[kk], valores[k])).sort();
  const motivos = sinUso.map((k) => {
    const iguales = otras(k, (w, v) => w === v);
    if (iguales.length) return `marca ${k}: trae el mismo texto que la marca ${iguales.join(', ')} (cada texto toma un solo número)`;
    const mayores = otras(k, (w, v) => w.length > v.length && w.includes(v));
    if (mayores.length) return `marca ${k}: su texto solo está dentro del de la marca ${mayores.join(', ')} (los más largos se tapan primero)`;
    return `marca ${k}: su texto no está en el original nuevo`;
  });
  return 'estas marcas no quedaron en ningún lugar propio al publicar:\n   ' + motivos.join('\n   ') +
    '\n   Qué hacer: si el texto de una de ellas lo pasó en --literales, quítelo de la lista o elija un trozo más largo y propio del ' +
    `dato. Si no, el original cambió en el lugar de esa marca: ${USE_ANTERIOR}; de ahí sale su valor y, si ya no está, se retira.`;
}

/** La tabla de marcas de un programa y sus estilos: {programa:{marcas}, estilos:{marcas}}. */
function derivarTabla(parsear, programa, estilos) {
  return { programa: { marcas: contextosJs(programa, parsear(programa)) }, estilos: { marcas: contextosCss(estilos) } };
}

/** Los caracteres de `v` que no caben en la clase de `contextos` (para decir cuáles, nunca el valor). */
function caracteresFuera(v, contextos) {
  const c = claseDe(contextos);
  if (!c) return ['(sin clase)'];
  if (c.nombre) return [...new Set([...v].filter((ch) => !/[\p{L}\p{N}]/u.test(ch)))];
  return [...new Set([...v.replace(/\\\./g, '')].filter((ch) => !new RegExp(`^${c.unidad}$`, 'u').test(ch)))];
}

async function principal() {
  const o = argumentos(process.argv.slice(2));
  const gen = generadorPorId(o.id);
  if (!gen) salir('--id desconocido: ' + o.id, 2);
  if (!o.original || !existsSync(o.original)) salir('no encuentro el --original', 2);
  if (dentroDelRepo(o.original)) salir('el --original no puede estar dentro de este repo (es público)', 2);
  if (o.literales && dentroDelRepo(o.literales)) salir('la lista --literales no puede estar dentro de este repo (es público)', 2);
  if (o.anterior && (!existsSync(o.anterior) || dentroDelRepo(o.anterior))) salir('no encuentro el --anterior, o está dentro de este repo (es público)', 2);
  let parsear;
  try { ({ parsear } = await cargarBabel({ ruta: o.babel })); } catch (e) { salir('sin el analizador (Babel 7.25.0): ' + e.message, 2); }

  const b = extraerBloques(readFileSync(o.original, 'utf8'));
  // El programa y los estilos se tratan igual: los dos se publican y los dos pueden traer datos escritos (p. ej. un
  // valor de ejemplo en un comentario del CSS); las marcas comparten la numeración.
  const textos = { programa: normalizarFinDeLinea(b.programa), estilos: unirEstilos(b.estilos) };
  const rutas = rutasPublicadas(gen.id);
  const destino = { programa: resolve(ROOT, rutas.programa), estilos: resolve(ROOT, rutas.estilos), marcas: resolve(ROOT, rutas.marcas) };

  // 1. Lo ya conocido: lo que el programa y los estilos publicados tenían marcado (su tabla se vuelve a derivar aquí,
  //    con el analizador: no depende de que marcas.json esté al día). Los tipos (privado/acta) salen de marcas.json.
  let valores = {};
  let tipos = {};
  let tiposPublicados = {};
  let usadas = [];                       // los números ya usados (también los retirados): no se vuelven a usar
  let ultima = null;                     // el último número usado (marcas.json «ultima»): tampoco vuelve
  if (existsSync(destino.marcas)) {
    let j;
    try { j = JSON.parse(readFileSync(destino.marcas, 'utf8')); } catch (_) { salir('marcas.json publicado no se puede leer'); }
    tiposPublicados = j.tipos || {};
    ultima = j.ultima ?? null;
    usadas = Object.keys(tiposPublicados);
  }
  if (existsSync(destino.programa) && existsSync(destino.estilos)) {
    const pub = { programa: readFileSync(destino.programa, 'utf8'), estilos: readFileSync(destino.estilos, 'utf8') };
    usadas = [...usadas, ...clavesDeMarcas(pub.programa), ...clavesDeMarcas(pub.estilos)];
    let tablaPub;
    try { tablaPub = derivarTabla(parsear, pub.programa, pub.estilos); } catch (e) { salir('el programa publicado tiene una marca sin lugar: ' + e.message); }
    let anterior = null;
    if (o.anterior) {
      const bA = extraerBloques(readFileSync(o.anterior, 'utf8'));
      anterior = { programa: normalizarFinDeLinea(bA.programa), estilos: unirEstilos(bA.estilos) };
    }
    const r = valoresPublicados({ textos, pub, tablaPub, tiposPublicados, anterior });
    if (r.error) salir(r.error);
    ({ valores, tipos } = r);
    for (const q of ['programa', 'estilos']) {
      console.log(`• ${q} publicado: ${clavesDeMarcas(pub[q]).length} marca(s); el original es ${r.igual[q].igual ? 'IGUAL' : 'DISTINTO'} (${r.igual[q].metodo})`);
    }
    r.avisos.forEach((x) => console.log('• ' + x));
  }
  // 2. Lo nuevo (con números que nunca se usaron: el de una marca retirada no vuelve, así unos datos viejos de Firestore
  //    no ponen un valor en un lugar que ya no es el suyo). marcas.json guarda el último número usado («ultima»).
  let nuevos = 0;
  try {
    const lista = o.literales ? JSON.parse(readFileSync(o.literales, 'utf8')) : [];
    ({ valores, tipos, nuevos, ultima } = numerarNuevos({ valores, tipos, lista, textos, usadas, ultima }));
  } catch (e) { salir(e.message); }

  // 3. Lo saneado, su tabla y sus comprobaciones.
  const saneado = { programa: sanear(textos.programa, valores), estilos: sanear(textos.estilos, valores) };
  const sinUso = Object.keys(valores).filter((k) => !saneado.programa.includes(marca(k)) && !saneado.estilos.includes(marca(k)));
  if (sinUso.length) salir(mensajeSinUso(sinUso, valores));
  let tabla;
  try { tabla = derivarTabla(parsear, saneado.programa, saneado.estilos); } catch (e) {
    // Solo la primera línea: el error de Babel trae debajo un trozo del programa (nunca se imprime un valor).
    if (!e || e.name !== 'ErrorContexto') salir('el programa saneado no se puede leer con Babel 7.25.0: ' + String(e && e.message).split('\n')[0]);
    if (!/^La marca \d/.test(e.message)) salir(e.message);   // p. ej. los estilos traen un url( sin comillas
    salir(e.message + ' Pasó al cambiar cada valor por su marca en TODO el texto: el valor de esa marca está escrito también en un ' +
      'lugar del código donde no puede ir un dato (p. ej. dentro de un nombre). Si ese valor lo pasó en --literales, quítelo o elija un ' +
      `trozo más largo y propio del dato. Si no, el original cambió en el lugar de esa marca: revise ese cambio o ${USE_ANTERIOR}.`);
  }
  const lugares = (k) => [...new Set([...(tabla.programa.marcas[k] || []), ...(tabla.estilos.marcas[k] || [])])];
  const fuera = [];
  for (const [k, v] of Object.entries(valores)) {
    if (!valorSeguro(v, lugares(k))) fuera.push(`   marca ${k} (${lugares(k).join(' + ')}): ${v.length > TOPE_VALOR ? 'demasiado largo' : 'no admite ' + JSON.stringify(caracteresFuera(v, lugares(k)).join(''))}`);
  }
  if (fuera.length) {
    console.error('❌ valores que no caben en la clase del lugar donde va su marca (domain/facturacion_marcas.js):');
    fuera.forEach((x) => console.error(x));
    salir('parta el valor (deje fuera de la marca lo que no cabe, si no es un dato) o, si de verdad hace falta, sume ese carácter al `extra` del contexto con su porqué');
  }
  for (const q of ['programa', 'estilos']) {
    if (restaurarPrograma(saneado[q], valores, tabla[q].marcas) !== textos[q]) salir(`${q}: lo saneado, con sus valores, NO es igual al original`);
    const enEste = clavesDeMarcas(saneado[q]);
    const exacto = extraerDatosPrograma(textos[q], saneado[q], { soloExacto: true, marcas: tabla[q].marcas });
    const ambiguas = enEste.filter((k) => exacto.extra[k] !== valores[k]);
    if (!exacto.igual || ambiguas.length) salir(`${q}: la comparación exacta no devuelve los mismos valores (marcas ambiguas: ${ambiguas.join(', ') || 'todas'}; una marca pegada a otra con solo caracteres de su clase entre ellas: únalas en un solo valor)`);
    const ctx = extraerDatosPrograma(textos[q], saneado[q], { soloContexto: true, marcas: tabla[q].marcas });
    const mal = enEste.filter((k) => ctx.extra[k] !== valores[k]);
    if (ctx.faltan.length || ctx.choques.length || mal.length) {
      salir(`${q}: estas marcas no se pueden hallar por su contexto: ` + [...new Set([...ctx.faltan, ...ctx.choques, ...mal])].join(', '));
    }
  }
  if (!mismaFormaJs(parsear, saneado.programa, textos.programa)) salir('el programa saneado no tiene la misma secuencia de tokens que el original');
  if (!mismaFormaCss(saneado.estilos, textos.estilos)) salir('los estilos saneados no tienen la misma secuencia de tokens que los originales');
  const forma = [...literalesPorForma(saneado.programa).map((x) => ({ ...x, archivo: 'app.jsx' })),
    ...literalesPorForma(saneado.estilos).map((x) => ({ ...x, archivo: 'estilos.css' }))];
  if (forma.length) {
    console.error('❌ quedan textos con forma de dato (cifras tapadas):');
    forma.forEach((x) => console.error(`   ${x.archivo}:${x.linea}:${x.columna}  ${x.tipo}  «${x.muestra}»`));
    salir('agréguelos a --literales (o, si es un número técnico, a NUMEROS_TECNICOS con su porqué)');
  }

  // 4. El resumen (sin valores) y la tabla publicada.
  const porTipo = {};
  for (const t of Object.values(tipos)) porTipo[t] = (porTipo[t] || 0) + 1;
  const porContexto = {};
  for (const q of ['programa', 'estilos']) for (const cs of Object.values(tabla[q].marcas)) for (const c of cs) porContexto[c] = (porContexto[c] || 0) + 1;
  const nMarcas = (t) => (t.match(/__SGM_DATO_\d{2,3}__/g) || []).length;
  console.log(`• ${gen.id}: ${Object.keys(valores).length} dato(s) marcados (${nuevos} nuevo(s); ${Object.entries(porTipo).map(([t, n]) => `${n} ${t}`).join(', ')}); ` +
    `${nMarcas(saneado.programa)} marca(s) en el programa y ${nMarcas(saneado.estilos)} en los estilos`);
  console.log('• contextos: ' + Object.entries(porContexto).sort().map(([c, n]) => `${c} ${n}`).join(' · '));
  const ordenado = (o2) => Object.fromEntries(Object.keys(o2).sort().map((k) => [k, o2[k]]));
  const json = {
    nota: '99 §240: el lugar (contexto) de cada marca __SGM_DATO_NN__ de app.jsx y estilos.css, derivado con Babel 7.25.0 (programa) y tokensCss (estilos) por scripts/facturacion-programa.mjs, y su tipo (privado o de un acta anterior/catálogo); «ultima»: el último número de marca usado (el de una marca retirada no se vuelve a usar). La clase de caracteres de cada contexto está en assets/js/domain/facturacion_marcas.js. No se edita a mano: lo escribe el script y lo revisa tests/facturacion_estatico.test.js.',
    generador: gen.id,
    programa: { sha256: sha256(saneado.programa), marcas: ordenado(tabla.programa.marcas) },
    estilos: { sha256: sha256(saneado.estilos), marcas: ordenado(tabla.estilos.marcas) },
    tipos: ordenado(tipos),
    ultima
  };
  if (!o.escribir) { console.log('• revisión OK (sin --escribir no se tocó nada)'); return; }
  mkdirSync(dirname(destino.programa), { recursive: true });
  writeFileSync(destino.programa, saneado.programa);
  writeFileSync(destino.estilos, saneado.estilos);
  // Cada lista de contextos en una sola línea (la tabla se lee y se revisa a ojo en el diff).
  const texto = JSON.stringify(json, null, 1).replace(/\[\n\s*("[^"\n]*"(?:,\n\s*"[^"\n]*")*)\n\s*\]/g, (_, xs) => '[' + xs.split(/,\n\s*/).join(', ') + ']');
  writeFileSync(destino.marcas, texto + '\n');
  console.log(`✅ escritos ${rutas.programa}, ${rutas.estilos} y ${rutas.marcas}. Después: npm run test:unit y que el administrador vuelva a cargar los datos en Facturación (los valores nuevos van en APP_DATA.__extra).`);
}

const esPrincipal = () => { try { return import.meta.url === pathToFileURL(realpathSync(process.argv[1] || '')).href; } catch (_) { return false; } };
if (esPrincipal()) principal().catch((e) => salir(e && e.stack ? e.stack : String(e)));
