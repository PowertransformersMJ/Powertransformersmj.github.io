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
 *                                         [--literales <lista.json>] [--publico <NN>]… [--escribir] [--babel <babel.min.js 7.25.0>]
 *
 *   --id         applus · cdm-g1 · tys-g2 · tys-g3 · moto · pls-rco · aceite-cidet-cdm
 *   --original   el HTML original del generador (repo local `generadores-actas-afinia`, NUNCA dentro de este repo)
 *   --anterior   (opcional) el HTML original que se publicó ANTES (el que corresponde al app.jsx publicado hoy), p. ej.
 *                `git -C ~/Proyectos/generadores-actas-afinia show HEAD:Generador_Acta_Applus.html > <carpeta temporal>/
 *                anterior.html`, FUERA de este repo. Hace falta cuando el original nuevo cambió justo al lado de una marca
 *                (la marca ya no se halla por su contexto), cuando una marca da textos distintos en sus lugares (en uno
 *                cambió), o en su lugar (99 §240 r4: ahí trae ahora un texto que el programa publicado ya tiene escrito
 *                como palabra entera, o el mismo de otra marca): su valor se toma del
 *                anterior y, si sigue en el original nuevo, conserva su número; si ya no está, la marca se retira (y su
 *                número no se vuelve a usar: marcas.json guarda la «ultima» usada y los datos nuevos siempre van por
 *                encima). Después, como siempre, se revisa cada lugar que una marca pierde (abajo, «LUGARES»).
 *   --literales  (opcional) un JSON con una LISTA de textos NUEVOS que el programa trae escritos: cada uno un texto
 *                (dato privado) o {"valor": "…", "tipo": "acta"} (texto de un acta anterior o del catálogo). Debe vivir
 *                FUERA del repo. Los que ya estaban publicados se reconocen solos: se sacan comparando el original con
 *                el app.jsx publicado (como hace la página).
 *   --publico    (opcional, repetible o con comas: --publico 89 --publico 87 · --publico 87,89; 99 §240 r5) dice que lo
 *                que el original trae AHORA en un lugar que perdió la marca NN (abajo, «LUGARES») NO es un dato y puede
 *                quedar publicado tal cual, a la vista de todos. Solo vale para una marca que el script pida decidir.
 *                La otra salida es pasar el dato en --literales (se tapa con una marca nueva en todos sus lugares; si
 *                alguno es un nombre del código, el script se niega y lo dice). Si ahí hay un dato Y además otro texto
 *                nuevo que no lo es (p. ej. también cambió el rótulo de al lado), van las dos: el dato en --literales y
 *                --publico NN para lo demás.
 *
 * LUGARES (99 §240 r5): el programa saneado se compara, línea por línea, con el publicado. Si una marca publicada pierde
 * un lugar (en un tramo cambiado hay menos veces esa marca que antes: se retiró, en un lugar suyo el original trae ahora
 * otro texto, o ese texto ya no cabe en su clase) y en ese tramo el programa nuevo trae alguna PALABRA que antes no
 * estaba (letras o cifras que ninguna marca tapa), esa palabra quedaría publicada A LA VISTA y el script no sabe si es un
 * dato: se niega hasta que se decida, marca por marca (--literales o --publico NN). Si solo se borró, o lo tapa otra
 * marca, no hace falta decidir (solo avisa). Antes, en esos casos el texto nuevo quedaba publicado en claro con un aviso.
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
import { generadorPorId, rutasPublicadas, marca, restaurarPrograma, literalesPorForma, clavesDeMarcas, RE_MARCA } from '../assets/js/domain/facturacion_generadores.js';
import { extraerBloques, extraerDatosPrograma, unirEstilos, normalizarFinDeLinea } from '../assets/js/domain/facturacion_carga.js';
import {
  contextosJs, contextosCss, valorSeguro, claseDe, mismaFormaJs, mismaFormaCss, TIPOS_MARCA, TOPE_VALOR
} from '../assets/js/domain/facturacion_marcas.js';
import { cargarBabel } from './facturacion-babel.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const salir = (msg, codigo = 1) => { console.error('❌ ' + msg); process.exit(codigo); };
const sha256 = (t) => createHash('sha256').update(t, 'utf8').digest('hex');

function argumentos(argv) {
  const o = { escribir: false, publicos: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = () => { if (i + 1 >= argv.length) salir('falta el valor de ' + a, 2); return argv[++i]; };
    if (a === '--id') o.id = v();
    else if (a === '--original') o.original = resolve(v());
    else if (a === '--literales') o.literales = resolve(v());
    else if (a === '--anterior') o.anterior = resolve(v());
    else if (a === '--babel') o.babel = resolve(v());
    else if (a === '--escribir') o.escribir = true;
    else if (a === '--publico') o.publicos.push(...v().split(',').map((x) => x.trim()).filter(Boolean));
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

/** «la marca 89» · «las marcas 87 y 89» · «las marcas 17, 18 y 19» (99 §240 r5: singular o plural según cuántas). */
export const lasMarcas = (ks) => (ks.length === 1 ? `la marca ${ks[0]}` : `las marcas ${ks.slice(0, -1).join(', ')} y ${ks[ks.length - 1]}`);

/** Un carácter que sigue o empieza un nombre de JavaScript (letra, cifra, «_», «$»…): lo que pega dos palabras. */
const LETRA = String.raw`[\p{ID_Continue}$]`;
const escaparRe = (s) => String(s).replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
/**
 * ¿`v` está escrito en `texto` como palabra ENTERA (sin una letra, cifra, «_» o «$» pegada al principio ni al final)?
 * 99 §240 r5: la «palabra común» se mide así. Si el texto nuevo solo está DENTRO de otra palabra de lo publicado, no es
 * un texto que el programa ya publique: es un dato nuevo y se tapa como tal (también dentro de esa palabra); si así toca un
 * nombre del código, el script se niega más abajo (tablaDeLoSaneado).
 */
export function comoPalabra(texto, v) {
  if (typeof v !== 'string' || !v) return false;
  const ini = new RegExp(`^${LETRA}`, 'u').test(v) ? `(?<!${LETRA})` : '';
  const fin = new RegExp(`${LETRA}$`, 'u').test(v) ? `(?!${LETRA})` : '';
  return new RegExp(ini + escaparRe(v) + fin, 'u').test(String(texto));
}

/**
 * Paso 1: los valores de las marcas YA publicadas, sacados del original nuevo (`textos`: {programa, estilos}) comparándolo
 * con lo publicado (`pub`: {programa, estilos}; `tablaPub`: {programa:{marcas}, estilos:{marcas}}). Si el original cambió
 * justo al lado de una marca (no se halla por su contexto), si la marca da textos distintos en sus lugares (en uno cambió)
 * o si cambió EN su lugar (99 §240 r4: su texto es ahora uno que el programa publicado ya trae escrito como palabra entera,
 * o el mismo de otra marca), su valor sale del `anterior` ({programa, estilos} del HTML que se publicó antes, que debe ser
 * IGUAL a lo publicado con un valor en cada marca): si ese valor sigue en el original nuevo, la marca conserva su número;
 * si no, se retira. Sin `anterior`, esas marcas son un error que dice qué pasó y qué hacer.
 * Lo que el original trae AHORA en el lugar que una marca pierde NO se decide aquí: lo revisa `lugaresPerdidos` sobre lo
 * saneado, para TODAS las marcas (99 §240 r5, vuelta 2: antes solo se exigía decidir en el caso de la «palabra común», y
 * la marca que se retiraba por un cambio al lado, o la que conservaba su número con otro texto en un lugar, dejaba ese
 * texto publicado en claro con un aviso). `tiposPublicados`: {NN: 'privado'|'acta'} de marcas.json.
 * Devuelve {valores, tipos, avisos, error, igual} (sin un valor en `avisos` ni en `error`). 99 §240.
 */
export function valoresPublicados({ textos, pub, tablaPub, tiposPublicados = {}, anterior = null }) {
  const valores = {};
  const tipos = {};
  const avisos = [];
  const igual = {};
  const pendientes = new Set();
  const choques = new Set();             // la marca da textos distintos en sus lugares (no se sabe cuál cambió)
  const tipoDe = (k) => (TIPOS_MARCA.includes(tiposPublicados[k]) ? tiposPublicados[k] : 'privado');
  const fallo = (error) => ({ valores, tipos, avisos, igual, error });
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
  const sinHallar = [...pendientes].filter((k) => !choques.has(k)).sort();
  const conChoque = [...choques].sort();
  // 99 §240 r4: al publicar, cada valor se tapa en TODO el texto, así que lo publicado nunca trae un valor escrito tal
  // cual. Si el texto que el original trae ahora en el lugar de una marca SÍ está escrito en lo publicado (fuera de las
  // marcas) como palabra entera (r5: `comoPalabra`), el dato se cambió por un texto común del programa (p. ej. el ejemplo
  // «Ej. …» de un campo pasó a ser «Ej. municipio...»): publicarlo como dato lo taparía también en el código. Y si dos
  // marcas traen ahora el MISMO texto, al publicar tomaría el número de una sola y la otra quedaría sin lugar. Esas marcas
  // también quedan pendientes; el texto nuevo de su lugar se recuerda (`nuevoTexto`, solo en memoria) para el aviso.
  const publicadoSinMarcas = `${pub.programa}\n${pub.estilos}`.replace(/__SGM_DATO_\d{2,3}__/g, '\u0000');
  const comunes = Object.keys(valores).filter((k) => comoPalabra(publicadoSinMarcas, valores[k])).sort();
  const porTexto = new Map();
  for (const [k, v] of Object.entries(valores)) porTexto.set(v, [...(porTexto.get(v) || []), k]);
  const repetidas = [...porTexto.values()].filter((ks) => ks.length > 1).map((ks) => ks.sort());
  const nuevoTexto = {};
  for (const k of [...comunes, ...repetidas.flat()]) {
    if (k in valores) nuevoTexto[k] = valores[k];
    pendientes.add(k); delete valores[k]; delete tipos[k];
  }
  const lista = [...pendientes].sort();
  if (lista.length && !anterior) {
    const partes = [];
    if (sinHallar.length) {
      partes.push(`el original cambió en el lugar de ${lasMarcas(sinHallar)} o justo al lado: no se ${sinHallar.length === 1 ? 'puede' : 'pueden'} hallar ` +
        'por su contexto (o lo que trae ahí no cabe en la clase de su lugar).');
    }
    if (conChoque.length) {
      partes.push(`${conChoque.length === 1 ? `la marca ${conChoque[0]} da` : `${lasMarcas(conChoque)} dan`} textos distintos en sus lugares: en alguno el ` +
        'original trae ahora otro texto (o cambió justo al lado), y no se sabe cuál es su valor.');
    }
    if (comunes.length) {
      partes.push(`en el lugar de ${lasMarcas(comunes)} el original trae ahora un texto que el programa publicado ya tiene ` +
        'escrito, como palabra entera, en otros lugares (una palabra común, no el dato que había): parece que ese dato se quitó o se ' +
        'cambió. Publicarlo como dato lo taparía también en esos otros lugares (p. ej. en nombres del código) y el programa se dañaría.');
    }
    for (const ks of repetidas) {
      partes.push(`${lasMarcas(ks)} traen ahora el mismo texto en el original: al publicar, ese texto tomaría el número de una ` +
        'sola y la otra quedaría sin lugar.');
    }
    return fallo(partes.join(' ') + ` Qué hacer: ${USE_ANTERIOR}. De ahí salen los valores de esas marcas: la que siga en el ` +
      'original nuevo conserva su número y la que ya no esté se retira (su número no se vuelve a usar). Después el script revisa ' +
      'cada lugar que una marca pierda: si ahí queda una palabra NUEVA que se vería en el programa publicado, se niega hasta que ' +
      'usted decida qué es: si es un dato, páselo en --literales (se tapa con una marca nueva); si no es un dato, agregue --publico ' +
      'con el número de esa marca (queda publicado tal cual, a la vista de todos). Si el cambio no fue a propósito, corrija ese ' +
      'lugar en el original.');
  }
  if (lista.length) {
    for (const q of ['programa', 'estilos']) {
      const exA = extraerDatosPrograma(anterior[q], pub[q], { soloExacto: true, marcas: tablaPub[q].marcas });
      if (!exA.igual) return fallo(`el --anterior no es el original que se publicó (${q} distinto del publicado): use el HTML que corresponde al app.jsx publicado hoy`);
      for (const k of lista) {
        if (!Object.prototype.hasOwnProperty.call(exA.extra, k)) continue;
        const v = exA.extra[k];
        if (k in valores && valores[k] !== v) return fallo(`la marca ${k} vale distinto en el programa y en los estilos del --anterior`);
        valores[k] = v;
      }
    }
    // ¿Sigue el valor en el original nuevo FUERA de los valores más largos que lo contienen? (al sanear se tapan primero
    // los más largos: si solo queda dentro de ellos, no le queda ningún lugar propio y se retira; 99 §240 r3.)
    const sigueFuera = (t, k, v) => Object.entries(valores)
      .filter(([kk, w]) => kk !== k && typeof w === 'string' && w.length > v.length && w.includes(v))
      .sort((a, b) => b[1].length - a[1].length)
      .reduce((acc, [, w]) => acc.split(w).join('\u0000'), t).includes(v);
    const retiradas = [];
    for (const k of lista) {
      const v = valores[k];
      const sigue = typeof v === 'string' && (sigueFuera(textos.programa, k, v) || sigueFuera(textos.estilos, k, v));
      if (sigue) {
        tipos[k] = tipoDe(k);
        avisos.push(`marca ${k}: su valor sale del --anterior (sigue en el original nuevo; conserva su número)` +
          (choques.has(k) ? '; en algún lugar suyo el original trae ahora OTRO texto: abajo se revisa ese lugar' : ''));
      } else {
        retiradas.push(k);
        avisos.push(`marca ${k}: su valor ya no está en el original nuevo: se retira (su número no se vuelve a usar)`);
      }
    }
    for (const k of retiradas) delete valores[k];
    // 99 §240 r5: si en el lugar de una marca el original trae ahora el texto de OTRA marca que se queda, ese texto sigue
    // tapado por ella (APPLUS 87/89: el aviso lo dice de la que cambió, no de la vecina).
    for (const k of lista) {
      const n = nuevoTexto[k];
      if (n === undefined || n === valores[k]) continue;
      const tapan = Object.keys(valores).filter((kk) => kk !== k && valores[kk] === n).sort();
      if (tapan.length) avisos.push(`marca ${k}: en su lugar el original trae ahora el mismo texto que ${lasMarcas(tapan)}, que lo sigue tapando`);
    }
  }
  return { valores, tipos, avisos, igual, error: null };
}

/**
 * Las diferencias, línea por línea, entre `a` y `b` (listas de líneas): los tramos cambiados [{a0, a1, b0, b1}] (las
 * líneas a[a0..a1) pasaron a ser b[b0..b1)), con el algoritmo de Myers (el menor número de líneas quitadas y puestas).
 * Con más de `tope` pasos (un programa reescrito casi entero), todo lo que hay entre el principio y el final iguales es
 * un solo tramo (lo seguro: ahí se cuentan juntas las marcas y las palabras). 99 §240 r5, vuelta 2.
 */
export function diffLineas(a, b, tope = 3000) {
  let ini = 0;
  while (ini < a.length && ini < b.length && a[ini] === b[ini]) ini++;
  let fa = a.length;
  let fb = b.length;
  while (fa > ini && fb > ini && a[fa - 1] === b[fb - 1]) { fa--; fb--; }
  const N = fa - ini;
  const M = fb - ini;
  if (!N && !M) return [];
  const todo = [{ a0: ini, a1: fa, b0: ini, b1: fb }];
  if (!N || !M) return todo;
  const A = a.slice(ini, fa);
  const B = b.slice(ini, fb);
  const off = N + M + 1;
  const v = new Int32Array(2 * off + 1);
  const traza = [];                      // traza[d][k + d]: el x más lejano de la diagonal k tras d pasos
  let D = -1;
  for (let d = 0; d <= Math.min(N + M, tope) && D < 0; d++) {
    for (let k = -d; k <= d; k += 2) {
      let x = (k === -d || (k !== d && v[off + k - 1] < v[off + k + 1])) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < N && y < M && A[x] === B[y]) { x++; y++; }
      v[off + k] = x;
      if (x >= N && y >= M) { D = d; break; }
    }
    traza.push(v.slice(off - d, off + d + 1));
  }
  if (D < 0) return todo;
  const pares = [];                      // las líneas iguales (x, y), de atrás hacia adelante
  let x = N;
  let y = M;
  for (let d = D; d > 0; d--) {
    const vp = traza[d - 1];
    const k = x - y;
    const kp = (k === -d || (k !== d && vp[k - 1 + d - 1] < vp[k + 1 + d - 1])) ? k + 1 : k - 1;
    const xp = vp[kp + d - 1];
    const xm = kp === k + 1 ? xp : xp + 1;
    while (x > xm) { x--; y--; pares.push([x, y]); }
    x = xp;
    y = xp - kp;
  }
  while (x > 0 && y > 0) { x--; y--; pares.push([x, y]); }
  pares.reverse();
  const out = [];
  let pa = 0;
  let pb = 0;
  for (const [ia, ib] of [...pares, [N, M]]) {
    if (ia > pa || ib > pb) out.push({ a0: ini + pa, a1: ini + ia, b0: ini + pb, b1: ini + ib });
    pa = ia + 1;
    pb = ib + 1;
  }
  return out;
}

/** Cuántas veces está cada marca en `texto`: Map NN → n. */
function cuentaMarcas(texto) {
  const m = new Map();
  for (const x of String(texto).matchAll(RE_MARCA)) m.set(x[1], (m.get(x[1]) || 0) + 1);
  return m;
}

/**
 * Cuántas PALABRAS (letras, cifras, «_», «$» seguidos; las marcas no cuentan) trae `nuevo` que no estaban en `viejo`,
 * contando repeticiones: «Zona» una vez en el viejo y dos en el nuevo es 1 palabra nueva. 99 §240 r5, vuelta 2.
 * `valoresNuevos` ({nn: valor} de las marcas NUEVAS de --literales, solo en memoria): un trozo pegado a una de ellas es
 * el resto de una palabra (un texto de --literales también se tapa DENTRO de otras palabras: «Pueblo Viejos» queda
 * «__SGM_DATO_nn__s»): se mide la palabra entera que formaba en el original («Viejos»), no el trozo «s». Nunca devuelve
 * ni imprime una palabra: solo cuántas.
 */
export function palabrasNuevas(viejo, nuevo, valoresNuevos = {}) {
  const PAL = /[\p{L}\p{N}_$]+/gu;
  const contar = (ws) => { const m = new Map(); for (const w of ws) m.set(w, (m.get(w) || 0) + 1); return m; };
  const v = contar(String(viejo).replace(RE_MARCA, '\u0000').match(PAL) || []);
  // Lo nuevo con las marcas NUEVAS puestas de vuelta (y anotado qué letras tapan) y las demás como separador; una
  // palabra hecha SOLO de letras tapadas no se ve; si tiene alguna a la vista, cuenta la palabra entera del original.
  let r = '';
  const tapada = [];
  const partes = String(nuevo).split(/__SGM_DATO_(\d{2,3})__/);   // texto, NN, texto, NN, …, texto
  partes.forEach((x, i) => {
    const t = i % 2 === 0 ? x : (x in valoresNuevos ? String(valoresNuevos[x]) : '\u0000');
    r += t;
    for (let j = 0; j < t.length; j++) tapada.push(i % 2 === 1 && x in valoresNuevos);
  });
  const nuevas = [];
  for (const m of r.matchAll(PAL)) {
    let alaVista = false;
    for (let j = m.index; j < m.index + m[0].length && !alaVista; j++) alaVista = !tapada[j];
    if (alaVista) nuevas.push(m[0]);
  }
  let n = 0;
  for (const [w, c] of contar(nuevas)) n += Math.max(0, c - (v.get(w) || 0));
  return n;
}

/**
 * LUGARES (99 §240 r5, vuelta 2): compara lo PUBLICADO (`pub`: {programa, estilos}, con marcas) con lo SANEADO nuevo
 * (`saneado`), línea por línea. En cada tramo cambiado, una marca publicada que está menos veces en lo nuevo que en lo
 * publicado PIERDE un lugar (se retiró; en ese lugar el original trae ahora otro texto; o ese texto ya no cabe en su clase
 * y la marca solo se halló en sus otros lugares). Si en ese tramo lo nuevo trae alguna palabra que no estaba
 * (`palabrasNuevas`), esa palabra quedaría publicada A LA VISTA: `aLaVista`. Devuelve
 *   {perdidos: {NN: [{archivo, lineas, aLaVista}]}, deComun: {nn: [NN…]}}
 * `lineas`: dónde estaba la marca en el archivo publicado (1, 2…; son públicas). `deComun`: cada marca NUEVA (de
 * --literales) que quedó en un tramo donde otras perdieron su lugar (para decir, si no se puede tapar, qué --publico usar).
 * `valores`: {NN: valor} ya numerados (solo en memoria; se usan los de las marcas nuevas, ver palabrasNuevas).
 * `sinMarca`: los tramos con palabras nuevas donde NINGUNA marca perdió su lugar ([{archivo, lineas}], líneas del archivo
 * NUEVO): código o texto nuevo. Ahí el script NO puede saber si hay un dato (eso lo dice quien publica, en --literales);
 * solo se avisa dónde mirar. LÍMITE: si el dato de una marca se cambia Y su línea se mueve lejos (el tramo de la marca
 * queda como un borrado y el texto nuevo cae en otro tramo), ese texto nuevo cae aquí, no en `perdidos`.
 */
export function lugaresPerdidos(pub, saneado, valores = {}) {
  const perdidos = {};
  const deComun = {};
  const sinMarca = [];
  const viejas = new Set([...clavesDeMarcas(pub.programa), ...clavesDeMarcas(pub.estilos)]);
  const valoresNuevos = Object.fromEntries(Object.entries(valores).filter(([k]) => !viejas.has(k)));
  for (const q of ['programa', 'estilos']) {
    const archivo = q === 'programa' ? 'app.jsx' : 'estilos.css';
    const a = normalizarFinDeLinea(pub[q]).split('\n');
    const b = normalizarFinDeLinea(saneado[q]).split('\n');
    for (const h of diffLineas(a, b)) {
      const pa = a.slice(h.a0, h.a1);
      const tP = pa.join('\n');
      const tS = b.slice(h.b0, h.b1).join('\n');
      const cp = cuentaMarcas(tP);
      const cs = cuentaMarcas(tS);
      const pierden = [...cp.keys()].filter((k) => cp.get(k) > (cs.get(k) || 0)).sort();
      const aLaVista = palabrasNuevas(tP, tS, valoresNuevos) > 0;
      if (!pierden.length) {
        if (aLaVista) sinMarca.push({ archivo, lineas: [h.b0 + 1, h.b1] });
        continue;
      }
      for (const k of pierden) {
        const lineas = pa.map((l, i) => (l.includes(marca(k)) ? h.a0 + i + 1 : 0)).filter(Boolean);
        (perdidos[k] = perdidos[k] || []).push({ archivo, lineas, aLaVista });
      }
      for (const nn of cs.keys()) if (!viejas.has(nn)) deComun[nn] = [...new Set([...(deComun[nn] || []), ...pierden])].sort();
    }
  }
  return { perdidos, deComun, sinMarca };
}

/** «app.jsx publicado, línea 12» · «app.jsx publicado, líneas 12 y 40; estilos.css publicado, línea 3». */
const dondeEstaba = (lugares) => {
  const porArchivo = new Map();
  for (const l of lugares) porArchivo.set(l.archivo, [...new Set([...(porArchivo.get(l.archivo) || []), ...l.lineas])].sort((x, y) => x - y));
  return [...porArchivo].map(([f, ls]) => `${f} publicado, ${ls.length === 1 ? 'línea' : 'líneas'} ${ls.length === 1 ? ls[0] : ls.slice(0, -1).join(', ') + ' y ' + ls[ls.length - 1]}`).join('; ');
};

/**
 * La DECISIÓN que exige cada lugar perdido con texto a la vista (99 §240 r5, vuelta 2). `perdidos`: de lugaresPerdidos;
 * `publicos`: los números de --publico. Cada marca con un lugar `aLaVista` necesita --publico NN (lo que hay ahora ahí
 * no es un dato); la otra salida es el dato en --literales (se tapa: ese lugar deja de tener palabras nuevas y ya no pide
 * nada). Un --publico que no hace falta, o que no es un número de marca, también se niega. Devuelve {error, avisos}
 * (sin valores: solo números de marca y líneas del archivo publicado).
 */
export function decisiones({ perdidos = {}, publicos = [] }) {
  const avisos = [];
  const mal = publicos.filter((k) => !/^\d{2,3}$/.test(String(k)));
  if (mal.length) return { error: `--publico lleva el número de una marca (p. ej. --publico 89): ${mal.length === 1 ? 'un valor no lo es' : 'hay valores que no lo son'}`, avisos };
  const conPublico = new Set(publicos.map(String));
  const necesitan = Object.keys(perdidos).filter((k) => perdidos[k].some((l) => l.aLaVista)).sort();
  const sobran = [...conPublico].filter((k) => !necesitan.includes(k)).sort();
  if (sobran.length) {
    return {
      error: `--publico ${sobran.join(', ')}: ${lasMarcas(sobran)} no ${sobran.length === 1 ? 'necesita' : 'necesitan'} esa decisión (no ` +
        `${sobran.length === 1 ? 'pierde' : 'pierden'} ningún lugar donde quede una palabra nueva a la vista: o no cambió, o lo nuevo ya lo tapa una ` +
        'marca, p. ej. la de --literales). Quite ese --publico: solo vale para una marca que el script le pida decidir.',
      avisos
    };
  }
  const faltan = necesitan.filter((k) => !conPublico.has(k));
  if (faltan.length) {
    const donde = faltan.map((k) => `marca ${k}: ${dondeEstaba(perdidos[k].filter((l) => l.aLaVista))}`).join(' · ');
    return {
      error: `${lasMarcas(faltan)} ${faltan.length === 1 ? 'pierde' : 'pierden'} un lugar y ahí el original trae ahora palabras NUEVAS que ninguna ` +
        `marca tapa (${donde}): así como va, quedarían publicadas A LA VISTA en el programa público (el repo es público), y el ` +
        'script no sabe si son un dato. Decida qué son, marca por marca, y vuelva a correr: si es un dato (un nombre, un lugar o una ' +
        'fecha de un acta, una cifra…), páselo en --literales y se tapará con una marca nueva en todos sus lugares; si no es un dato ' +
        `(una palabra del programa: un rótulo, un ejemplo genérico, código nuevo), agregue ${faltan.map((k) => '--publico ' + k).join(' ')} y ` +
        'quedará publicado tal cual. Si ahí hay un dato y además otro texto nuevo que no lo es (p. ej. también cambió el rótulo de al ' +
        'lado), haga las dos cosas: el dato en --literales y --publico para lo demás. Si el cambio no fue a propósito, corrija ese ' +
        'lugar en el original.',
      avisos
    };
  }
  for (const k of Object.keys(perdidos).sort()) {
    if (necesitan.includes(k)) {
      avisos.push(`marca ${k}: lo que el original trae ahora en el lugar que perdió (${dondeEstaba(perdidos[k].filter((l) => l.aLaVista))}) queda publicado tal cual, a la vista de todos (--publico ${k})`);
    }
    const sinVista = perdidos[k].filter((l) => !l.aLaVista);
    if (sinVista.length) avisos.push(`marca ${k}: pierde un lugar (${dondeEstaba(sinVista)}); ahí no queda ninguna palabra nueva a la vista (se borró, o lo tapa una marca)`);
  }
  return { error: null, avisos };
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
 * siempre «otro valor más largo los contiene entero», también cuando la causa era que dos marcas traían el mismo texto;
 * r5: «la marca» o «las marcas» según cuántas).
 */
export function mensajeSinUso(sinUso, valores) {
  const otras = (k, cumple) => Object.keys(valores).filter((kk) => kk !== k && cumple(valores[kk], valores[k])).sort();
  const motivos = sinUso.map((k) => {
    const iguales = otras(k, (w, v) => w === v);
    if (iguales.length) return `marca ${k}: trae el mismo texto que ${lasMarcas(iguales)} (cada texto toma un solo número)`;
    const mayores = otras(k, (w, v) => w.length > v.length && w.includes(v));
    if (mayores.length) return `marca ${k}: su texto solo está dentro del texto de ${lasMarcas(mayores)} (los más largos se tapan primero)`;
    return `marca ${k}: su texto no está en el original nuevo`;
  });
  return `${sinUso.length === 1 ? 'esta marca no quedó' : 'estas marcas no quedaron'} en ningún lugar propio al publicar:\n   ` + motivos.join('\n   ') +
    `\n   Qué hacer: si el texto de ${sinUso.length === 1 ? 'esa marca' : 'una de ellas'} lo pasó en --literales, quítelo de la lista o elija un trozo más largo y propio del ` +
    `dato. Si no, el original cambió en el lugar de esa marca: ${USE_ANTERIOR}; de ahí sale su valor y, si ya no está, se retira.`;
}

/** La tabla de marcas de un programa y sus estilos: {programa:{marcas}, estilos:{marcas}}. */
function derivarTabla(parsear, programa, estilos) {
  return { programa: { marcas: contextosJs(programa, parsear(programa)) }, estilos: { marcas: contextosCss(estilos) } };
}

/**
 * Paso 3: la tabla de marcas de lo SANEADO (`saneado`: {programa, estilos}), o el motivo (sin valores) por el que no se
 * puede publicar: {tabla} o {error}. 99 §240 r5: `deComun` ({nn: [NN…]}, de lugaresPerdidos) dice qué marcas NUEVAS (de
 * --literales) quedaron en el lugar que perdieron las marcas NN: si alguno de sus lugares es CÓDIGO (un nombre, un lugar
 * sin clase, los estilos fuera de un comentario), taparlo cambiaría el programa: se niega diciendo qué --publico usar.
 */
export function tablaDeLoSaneado(parsear, saneado, { deComun = {} } = {}) {
  const tocaCodigo = (nn) => `el texto nuevo del lugar de ${lasMarcas(deComun[nn])}, que va en --literales (marca nueva ${nn}), también está ` +
    'escrito en el CÓDIGO del programa o de los estilos (p. ej. como el nombre de un campo, o dentro de un nombre): taparlo ahí ' +
    'dañaría el programa, así que no se puede publicar como dato. Qué hacer: si ese texto no es un dato (es una palabra del ' +
    `programa), quítelo de --literales y agregue ${deComun[nn].map((k) => '--publico ' + k).join(' ')} (queda publicado tal cual); si es un ` +
    'dato, corrija ese lugar en el original para que no repita un nombre del código.';
  let tabla;
  try { tabla = derivarTabla(parsear, saneado.programa, saneado.estilos); } catch (e) {
    // Solo la primera línea: el error de Babel trae debajo un trozo del programa (nunca se imprime un valor).
    if (!e || e.name !== 'ErrorContexto') return { error: 'el programa saneado no se puede leer con Babel 7.25.0: ' + String(e && e.message).split('\n')[0] };
    const m = /^La marca (\d{2,3})/.exec(e.message);
    if (!m) return { error: e.message };   // p. ej. los estilos traen un url( sin comillas
    if (deComun[m[1]]) return { error: tocaCodigo(m[1]) };
    return {
      error: e.message + ' Pasó al cambiar cada valor por su marca en TODO el texto: el valor de esa marca está escrito también en un ' +
        'lugar del código donde no puede ir un dato (p. ej. dentro de un nombre). Si ese valor lo pasó en --literales, quítelo o elija un ' +
        'trozo más largo y propio del dato. Si no, es el texto que el original trae ahora en el lugar de esa marca (o en código nuevo) y ' +
        'no se puede tapar sin dañar ese nombre: corrija ese lugar en el original.'
    };
  }
  const enNombre = Object.keys(deComun).filter((nn) => (tabla.programa.marcas[nn] || []).includes('js-nombre')).sort();
  if (enNombre.length) return { error: tocaCodigo(enNombre[0]) };
  return { tabla };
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

  let lista = [];
  try { lista = o.literales ? JSON.parse(readFileSync(o.literales, 'utf8')) : []; } catch (_) { salir('la lista --literales no se puede leer (debe ser un JSON con una lista)', 2); }
  if (!Array.isArray(lista)) salir('--literales debe ser una lista', 2);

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
  let pub = null;                        // lo publicado hoy {programa, estilos} (si ya se publicó antes)
  if (existsSync(destino.marcas)) {
    let j;
    try { j = JSON.parse(readFileSync(destino.marcas, 'utf8')); } catch (_) { salir('marcas.json publicado no se puede leer'); }
    tiposPublicados = j.tipos || {};
    ultima = j.ultima ?? null;
    usadas = Object.keys(tiposPublicados);
  }
  if (existsSync(destino.programa) && existsSync(destino.estilos)) {
    pub = { programa: readFileSync(destino.programa, 'utf8'), estilos: readFileSync(destino.estilos, 'utf8') };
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
  } else if (o.publicos.length) salir('--publico solo vale al volver a publicar un programa que ya está publicado', 2);
  // 2. Lo nuevo (con números que nunca se usaron: el de una marca retirada no vuelve, así unos datos viejos de Firestore
  //    no ponen un valor en un lugar que ya no es el suyo). marcas.json guarda el último número usado («ultima»).
  let nuevos = 0;
  try {
    ({ valores, tipos, nuevos, ultima } = numerarNuevos({ valores, tipos, lista, textos, usadas, ultima }));
  } catch (e) { salir(e.message); }

  // 3. Lo saneado, su tabla y sus comprobaciones.
  const saneado = { programa: sanear(textos.programa, valores), estilos: sanear(textos.estilos, valores) };
  const sinUso = Object.keys(valores).filter((k) => !saneado.programa.includes(marca(k)) && !saneado.estilos.includes(marca(k)));
  if (sinUso.length) salir(mensajeSinUso(sinUso, valores));
  // LUGARES (99 §240 r5, vuelta 2): cada lugar que una marca publicada pierde, y en el que el programa nuevo trae palabras
  // que antes no estaban, exige una decisión (--literales o --publico NN); si no, esas palabras quedarían a la vista.
  // Primero la tabla (si el dato de --literales no se puede tapar sin dañar el código, eso se dice antes: así un
  // --publico puesto a la vez no se toma por «de más»); después, las decisiones.
  const lp = pub ? lugaresPerdidos(pub, saneado, valores) : { perdidos: {}, deComun: {}, sinMarca: [] };
  const rt = tablaDeLoSaneado(parsear, saneado, { deComun: lp.deComun });
  if (rt.error) salir(rt.error);
  const d = decisiones({ perdidos: lp.perdidos, publicos: o.publicos });
  if (d.error) salir(d.error);
  d.avisos.forEach((x) => console.log('• ' + x));
  if (lp.sinMarca.length) {
    const donde = lp.sinMarca.map((t) => `${t.archivo} ${t.lineas[0] === t.lineas[1] ? 'línea ' + t.lineas[0] : 'líneas ' + t.lineas[0] + '–' + t.lineas[1]}`).join(', ');
    console.log(`• código o texto nuevo con palabras que no estaban en lo publicado, lejos de las marcas (${donde}, del archivo que se escribe): el ` +
      'script no puede saber si ahí hay un dato; si lo hay, va en --literales (solo se avisa: no se exige)');
  }
  const { tabla } = rt;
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
