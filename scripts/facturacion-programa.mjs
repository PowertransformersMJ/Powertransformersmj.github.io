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
 *                                         [--literales <lista.json>] [--palabras-publicas <lista.txt>] [--publico <NN>]…
 *                                         [--escribir] [--babel <babel.min.js 7.25.0>]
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
 *   --palabras-publicas  (opcional; 99 §240 r6) un archivo de texto FUERA del repo con las palabras NUEVAS que NO son un
 *                dato y pueden quedar publicadas tal cual, a la vista de todos: una entrada por línea, una palabra o una
 *                frase (cuentan las palabras que trae; las líneas vacías no cuentan; cópiela tal cual del original: los
 *                signos que no son ASCII, como «¿» o ««», van pegados a la palabra). Solo vale para palabras que el
 *                script pida decidir («PALABRAS», abajo): una que sobre (que no es nueva, o que ya decide un --publico)
 *                se niega, diciendo en qué línea del archivo está.
 *   --publico    (opcional, repetible o con comas: --publico 89 --publico 87 · --publico 87,89; también una cifra sola:
 *                --publico 7 es la marca 07; 99 §240 r5) atajo para el LUGAR que PERDIÓ la marca NN (abajo, «LUGARES»):
 *                decide de una vez que las palabras nuevas que OCUPAN ese lugar NO son un dato y quedan publicadas tal
 *                cual; el aviso dice dónde está cada una. El lugar es solo el sitio de la marca (r6, vuelta 2): la línea
 *                nueva que reemplaza a la línea publicada donde estaba (en su tramo, la que más se le parece; si el
 *                tramo tiene tantas líneas viejas como nuevas y no se parecen, la de su misma posición) y, en ella, el
 *                trozo que cambió alrededor de la marca, hasta la primera palabra (o marca) que no cambió a cada lado
 *                («Ej. <marca>…» → «Ejemplo: Villa…» es un solo lugar). NO decide nada de otra línea (una línea de código
 *                nueva junto a ese lugar, un comentario lejos), ni lo de su línea separado de la marca por una palabra
 *                que no cambió, ni lo de una línea que solo se movió; y no vale en un tramo que cambió tanto que no se
 *                sabe qué línea ocupa el lugar (el diff pasó su tope de 3.000 pasos, o el tramo tiene demasiadas líneas
 *                para emparejarlas): eso se decide con --palabras-publicas (o --literales). Solo vale para una marca que
 *                el script pida decidir; las palabras nuevas junto a una marca que se queda, o en código o texto nuevo,
 *                también se deciden con --palabras-publicas (o --literales). Si ahí hay un dato Y además otro texto nuevo
 *                que no lo es (p. ej. también cambió el rótulo de al lado), van las dos: el dato en --literales y
 *                --publico NN (o --palabras-publicas) para lo demás.
 *
 * PALABRAS (99 §240 r6: TODA PALABRA NUEVA EN LO PUBLICADO SE DECIDE; se niega por omisión). Después de sanear, lo que se
 * va a escribir (app.jsx y estilos.css, con marcas) se compara con lo PUBLICADO hoy, con y sin --anterior. Una «palabra»
 * es un tramo seguido de caracteres que NO son espacios ni signos ASCII (salvo «_», que va dentro): letras y cifras de
 * cualquier alfabeto y TODO lo demás que no es ASCII (r6, vuelta 2: letras en círculo, símbolos, caracteres invisibles, de
 * formato o de uso privado, espacios especiales…; así «¿», ««», «°» van pegados a la palabra). Las marcas no son
 * palabras y la parten (`palabrasDelTexto`). Por archivo, se cuenta cada palabra que va en un lugar que PUEDE llevar un
 * dato (cadenas, plantillas, texto y atributos JSX, comentarios, expresiones regulares, números, cadenas y comentarios de
 * los estilos, números de los estilos; y lo que haya entre los tokens del programa o en los espacios y signos de los
 * estilos, que solo deben ser espacios y signos ASCII): toda palabra cuya cuenta SUBE es nueva y exige decisión, esté
 * donde esté (junto a una marca que se queda, en el lugar que una marca perdió, en un choque o en código nuevo). Mover
 * líneas sin cambiar su texto no sube ninguna cuenta. Además (para que una palabra que sube en un lugar y baja en otro no
 * pase sin verse) se cuenta TRAMO por tramo del diff (las líneas sin los espacios de sus bordes) y, en cada tramo, por
 * clase de lugar (de un comentario a una cadena también sube), sin las líneas que solo se movieron. Un NOMBRE del código (variable, clave, propiedad, nombre de etiqueta o de atributo JSX; en los estilos,
 * propiedades, selectores y valores con solo letras) que ya está ENTERO en el archivo publicado pasa solo (r6, vuelta 2:
 * el token entero, `a$b` o `data-a-b`; no basta con que estén sus trozos, cada letra suelta ya está publicada); uno
 * NUEVO también se decide (las claves de FIRMANTES de APPLUS, marcas 25 y 26, muestran que un nombre puede ser un dato;
 * se declara con sus trozos, p. ej. la línea `data-a-b`). Las palabras reservadas de JavaScript (`const`, `return`…)
 * pasan solas: son fijas, no pueden traer un dato. Se decide con
 * --literales (es un dato: se tapa con una marca), --palabras-publicas (no es un dato: queda a la vista) o --publico NN
 * (lo nuevo que ocupa el lugar que perdió la marca NN). El script NO muestra las palabras (pueden ser datos y su salida
 * queda en registros): dice el archivo, la línea y la columna en lo que se escribiría Y en el original (.html), cuántos
 * caracteres tiene, en qué clase de lugar está, junto a qué marca y si ocupa el lugar que perdió una marca, para
 * encontrarla sin adivinar.
 * LÍMITE (medido en tests/facturacion_palabras.test.js): una palabra que baja y sube DENTRO de un mismo tramo cambiado
 * (líneas cambiadas seguidas) y en la MISMA clase de lugar (de una cadena a otra cadena) no se ve; entre tramos distintos,
 * o de un comentario a una cadena (r6, vuelta 2), sí. Es una palabra que YA estaba publicada en ese mismo tramo y en esa
 * misma clase de lugar (no un texto nuevo). Las líneas se comparan sin los espacios de sus
 * bordes: re-indentar todo el programa no junta los tramos (r6, vuelta 2: antes el diff llegaba al tope y todo el archivo
 * era un solo tramo). Con un programa reescrito casi entero (más de 3.000 pasos de diffLineas aun así), todo lo cambiado
 * es un solo tramo: vale la cuenta del archivo (una palabra que sube en un lugar y baja en otro no se ve), y ahí --publico
 * no vale.
 *
 * LUGARES (99 §240 r5; r6, vuelta 2): el programa saneado se compara con el publicado por tramos de líneas (sin los espacios
 * de los bordes, y sin las líneas que solo se movieron: una línea con una marca que solo cambia de sitio no pierde nada).
 * Si una marca publicada pierde un lugar (en un tramo cambiado hay menos veces esa marca que antes: se retiró, en un lugar
 * suyo el original trae ahora otro texto, o ese texto ya no cabe en su clase) y en SU LUGAR (arriba, en --publico) quedan
 * palabras nuevas, el mensaje dice las líneas publicadas donde la perdió y acepta --publico NN para ese lugar. Si solo se
 * borró, o lo tapa otra marca, no hace falta decidir (solo avisa).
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
  contextosJs, contextosCss, valorSeguro, claseDe, mismaFormaJs, mismaFormaCss, TIPOS_MARCA, TOPE_VALOR, tokensCss, tipoToken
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
    else if (a === '--palabras-publicas') o.publicas = resolve(v());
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
      'cada palabra NUEVA que se vería en el programa publicado (también en el lugar que una marca pierda) y se niega hasta que ' +
      'usted decida qué es: si es un dato, páselo en --literales (se tapa con una marca nueva); si no es un dato, agregue --publico ' +
      'con el número de esa marca (lo nuevo que ocupa el lugar que perdió, en su línea, queda publicado tal cual, a la vista de todos) o declárela, ' +
      'palabra por palabra, en --palabras-publicas. Si el cambio no fue a propósito, corrija ese lugar en el original.');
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
 * un solo tramo, marcado `tope: true` (lo seguro: ahí se cuentan juntas las marcas y las palabras; y --publico no vale,
 * porque no se sabe qué línea ocupa el lugar de cada marca). 99 §240 r5, vuelta 2; r6, vuelta 2.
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
  if (D < 0) return [{ ...todo[0], tope: true }];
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
 * Una «palabra» (99 §240 r6; vuelta 2): el tramo más largo de caracteres que NO son espacios ASCII ni signos ASCII (salvo
 * «_»), FUERA de las marcas, tal como queda en lo publicado. Es decir: letras y cifras de cualquier alfabeto, «_», y TODO
 * lo demás que no es ASCII (r6, vuelta 2: antes solo letras, cifras y \p{M}, y un texto escrito con letras en círculo
 * «ⓐ» (\p{So}), con caracteres invisibles de etiqueta (U+E0000…, \p{Cf}), de uso privado o sin asignar no formaba palabra,
 * no se contaba y no pedía decisión; ahora se niega por omisión: lo único que no es palabra es lo que no puede escribir un
 * dato, los espacios y signos ASCII). Por eso «¿», «¡», ««», «»», «°», un espacio que no se parte (U+00A0) o un carácter
 * invisible van PEGADOS a la palabra («¿Qué», ««Año»»). «_» NO la parte: va dentro de nombres y de matrículas («TR_…»),
 * y una palabra más larga es más distinta (es más difícil que coincida con otra igual que baje en otro lugar). «$» SÍ la
 * parte: es un signo ASCII (en «$ 12.345» las palabras son las cifras; en `${x}` de una plantilla, es código). Una marca
 * parte la palabra: lo que queda pegado a ella («__SGM_DATO_04__s») es una palabra («s»), porque eso es lo que se ve (r5
 * medía «la palabra entera que formaba con el valor»; r6 cuenta lo publicado: si un texto de --literales también se tapa
 * DENTRO de una palabra pública, el trozo que queda es nuevo y se decide). Los caracteres de control ASCII (salvo los
 * espacios) tampoco son signos: forman palabra.
 */
const RE_PALABRA = /[^\t\n\v\f\r !-/:-@[-^`{-~]+/gu;
/** Un signo ASCII suelto (los que parten las palabras, salvo los espacios). */
const RE_SIGNO = /^[!-/:-@[-^`{-~]$/u;
/** ¿Trae `t` algo que forma palabra? (para los huecos entre tokens y los espacios y signos de los estilos). */
const RE_TRAE_PALABRA = /[^\t\n\v\f\r !-/:-@[-^`{-~]/u;
/** El texto con cada marca cambiada por espacios del mismo largo (las marcas no son palabras y las parten). */
const sinMarcas = (t) => String(t).replace(RE_MARCA, (m) => ' '.repeat(m.length));

/**
 * Cuántas PALABRAS (RE_PALABRA; las marcas no cuentan) trae `nuevo` que no estaban en `viejo`, contando repeticiones:
 * «Zona» una vez en el viejo y dos en el nuevo es 1 palabra nueva. 99 §240 r5, vuelta 2. Es la medida POR TEXTO, sin el
 * analizador: la usa lugaresPerdidos cuando no recibe `palabras` (p. ej. una prueba sin Babel); el script mide con
 * palabrasSinDecidir (r6), que cuenta igual pero por clase de token. Nunca devuelve ni imprime una palabra: solo cuántas.
 */
export function palabrasNuevas(viejo, nuevo) {
  const contar = (t) => { const m = new Map(); for (const w of sinMarcas(t).match(RE_PALABRA) || []) m.set(w, (m.get(w) || 0) + 1); return m; };
  const v = contar(viejo);
  let n = 0;
  for (const [w, c] of contar(nuevo)) n += Math.max(0, c - (v.get(w) || 0));
  return n;
}

/**
 * Los tramos cambiados entre lo publicado `a` y lo nuevo `b` (listas de líneas), para PALABRAS y LUGARES (99 §240 r6,
 * vuelta 2):
 *   · cada línea se compara SIN los espacios de sus bordes: re-indentar no cambia ninguna palabra ni ninguna marca, y así
 *     un formateador que re-indenta todo el programa no lleva el diff a su tope (antes todo el archivo quedaba como un
 *     solo tramo, y un --publico decidía también un texto nuevo a 1.300 líneas de su marca);
 *   · las líneas que solo se MOVIERON (la misma línea, sin esos espacios, quitada en un tramo y puesta en otro o en el
 *     mismo) se llevan sus palabras y sus marcas: no cuentan en su tramo (r6, vuelta 2: antes sí contaban para las marcas,
 *     y una línea con una marca que solo bajaba hacía que la marca «perdiera un lugar» donde estaba).
 * Devuelve [{a0, a1, b0, b1, tope?, viejas, nuevas}]: `viejas`/`nuevas`, los índices de las líneas del tramo que no
 * solo se movieron; `tope`, que diffLineas pasó su tope y el tramo es todo lo de en medio.
 */
export function tramosDeLineas(a, b) {
  const ta = a.map((l) => l.trim());
  const tb = b.map((l) => l.trim());
  const hunks = diffLineas(ta, tb);
  const quitadas = new Map();
  for (const h of hunks) for (let i = h.a0; i < h.a1; i++) { if (!quitadas.has(ta[i])) quitadas.set(ta[i], []); quitadas.get(ta[i]).push(i); }
  const movidaA = new Set();
  const movidaB = new Set();
  for (const h of hunks) {
    for (let j = h.b0; j < h.b1; j++) {
      const l = quitadas.get(tb[j]);
      if (l && l.length) { movidaA.add(l.shift()); movidaB.add(j); }
    }
  }
  return hunks.map((h) => {
    const viejas = [];
    const nuevas = [];
    for (let i = h.a0; i < h.a1; i++) if (!movidaA.has(i)) viejas.push(i);
    for (let j = h.b0; j < h.b1; j++) if (!movidaB.has(j)) nuevas.push(j);
    return { ...h, viejas, nuevas };
  });
}

/**
 * Las piezas de una línea, sin los espacios, para emparejar líneas y ver qué cambió dentro de una: marcas, palabras
 * (RE_PALABRA) y cada signo ASCII suelto, con su columna (desde 0): [{t, desde, hasta, palabra?, marca?}] (`t`: con
 * qué se compara; «m» + número, «w» + palabra o «s» + signo, para que una clase no se confunda con otra).
 */
function piezas(linea) {
  const l = String(linea);
  const out = [];
  let p = 0;
  const resto = (hasta) => {
    for (const m of l.slice(p, hasta).matchAll(/[^\t\n\v\f\r !-/:-@[-^`{-~]+|[!-/:-@[-^`{-~]/gu)) {
      const signo = RE_SIGNO.test(m[0]);
      out.push({ t: (signo ? 's' : 'w') + m[0], desde: p + m.index, hasta: p + m.index + m[0].length, palabra: !signo });
    }
  };
  for (const m of l.matchAll(RE_MARCA)) {
    resto(m.index);
    out.push({ t: 'm' + m[1], desde: m.index, hasta: m.index + m[0].length, marca: m[1] });
    p = m.index + m[0].length;
  }
  resto(l.length);
  return out;
}

/**
 * Empareja las líneas viejas `V` y nuevas `N` de un tramo (listas de piezas) por PARECIDO (cuántas palabras y marcas
 * comparten; los signos no cuentan: casi toda línea comparte comillas o paréntesis), en orden (sin cruzarse) y con la
 * mayor suma de parecido; si el tramo tiene tantas líneas viejas como nuevas, la que quede sola se empareja con la de su
 * misma posición (una línea que se cambió entera, p. ej. una marca sola en su línea que pasa a ser otro texto). Una línea
 * vieja sin pareja no deja lugar (lo nuevo del tramo se decide palabra por palabra). Devuelve Map índice viejo → índice
 * nuevo. 99 §240 r6, vuelta 2.
 */
function emparejar(V, N) {
  const n = V.length;
  const m = N.length;
  const parecido = (x, y) => {
    const c = new Map();
    for (const p of x) if (p.palabra || p.marca) c.set(p.t, (c.get(p.t) || 0) + 1);
    let s = 0;
    for (const p of y) { const k = c.get(p.t); if (k) { s++; c.set(p.t, k - 1); } }
    return s;
  };
  const S = V.map((x) => N.map((y) => parecido(x, y)));
  const T = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) T[i][j] = Math.max(T[i - 1][j], T[i][j - 1], S[i - 1][j - 1] > 0 ? T[i - 1][j - 1] + S[i - 1][j - 1] : 0);
  }
  const par = new Map();
  let i = n;
  let j = m;
  while (i > 0 && j > 0) {
    if (S[i - 1][j - 1] > 0 && T[i][j] === T[i - 1][j - 1] + S[i - 1][j - 1]) { par.set(i - 1, j - 1); i--; j--; } else if (T[i][j] === T[i - 1][j]) i--; else j--;
  }
  if (n === m) {
    const usadas = new Set(par.values());
    for (let k = 0; k < n; k++) if (!par.has(k) && !usadas.has(k)) { par.set(k, k); usadas.add(k); }
  }
  return par;
}

/**
 * Lo que cambió DENTRO de una línea emparejada (`v` → `n`, listas de piezas): los trozos cambiados del diff por piezas,
 * juntando dos trozos seguidos si entre ellos solo hay signos que no cambiaron (ninguna palabra ni marca: «Ej.» →
 * «Ejemplo:» junto al valor es un solo trozo). Cada trozo llega hasta la primera palabra (o marca) que no cambió a cada
 * lado. [{a0, a1, b0, b1, marcas}] (`marcas`: las que estaban en el trozo viejo y ya no están). Si el diff por piezas
 * pasara su tope, toda la línea vieja es un trozo sin nada nuevo (lo seguro: la marca pierde el lugar sin que --publico
 * decida nada ahí).
 */
function trozosCambiados(v, n) {
  const hs = diffLineas(v.map((p) => p.t), n.map((p) => p.t));
  if (hs.some((h) => h.tope)) return [{ a0: 0, a1: v.length, b0: 0, b1: 0, marcas: v.filter((p) => p.marca).map((p) => p.marca) }];
  const out = [];
  for (const h of hs) {
    const prev = out[out.length - 1];
    if (prev && v.slice(prev.a1, h.a0).every((p) => !p.palabra && !p.marca)) { prev.a1 = h.a1; prev.b1 = h.b1; } else out.push({ ...h });
  }
  for (const r of out) r.marcas = v.slice(r.a0, r.a1).filter((p) => p.marca).map((p) => p.marca);
  return out;
}

/** Cuántas líneas viejas × nuevas de un tramo se emparejan como mucho (más: no se sabe qué línea ocupa cada lugar). */
const TOPE_PARES = 40000;

/**
 * LUGARES de un tramo `h` (de tramosDeLineas) entre `a` (publicado) y `b` (nuevo), 99 §240 r6, vuelta 2:
 *   · `pierden`: las marcas que están menos veces en las líneas nuevas del tramo que en las viejas (sin las movidas);
 *   · `lineas`: {NN: [línea publicada (desde 1)…]}, SOLO las líneas donde esa marca perdió un lugar (antes, todas las de
 *     la marca dentro del tramo, que con un tramo grande eran también líneas que no cambiaron);
 *   · `lugares`: {NN: [{linea, desde, hasta, viejo, nuevo}]}: lo que ocupa AHORA ese lugar: en la línea nueva emparejada
 *     con la vieja (`emparejar`), el trozo que cambió alrededor de la marca (`trozosCambiados`); `linea` en lo nuevo
 *     (desde 1), `desde`/`hasta` columnas (desde 0), `viejo`/`nuevo` el texto de los dos lados (solo en memoria). Una
 *     línea sin pareja (se borró, o la nueva no se parece) no deja lugar: lo nuevo del tramo se decide palabra por palabra;
 *   · `sinLugares`: 'tope' (diffLineas pasó su tope) o 'grande' (más de TOPE_PARES parejas posibles): no se sabe qué
 *     línea ocupa cada lugar, así que no hay `lugares` (--publico no vale) y `lineas` son las líneas viejas del tramo que
 *     traen la marca.
 */
function lugaresDelTramo(a, b, h) {
  const cp = cuentaMarcas(h.viejas.map((i) => a[i]).join('\n'));
  const cs = cuentaMarcas(h.nuevas.map((j) => b[j]).join('\n'));
  const pierden = [...cp.keys()].filter((k) => cp.get(k) > (cs.get(k) || 0)).sort();
  const out = { pierden, lineas: {}, lugares: {}, sinLugares: null };
  if (!pierden.length) return out;
  for (const k of pierden) { out.lineas[k] = []; out.lugares[k] = []; }
  const traen = (i) => pierden.filter((k) => a[i].includes(marca(k)));
  if (h.tope || h.viejas.length * h.nuevas.length > TOPE_PARES) {
    out.sinLugares = h.tope ? 'tope' : 'grande';
    for (const i of h.viejas) for (const k of traen(i)) out.lineas[k].push(i + 1);
    return out;
  }
  const V = h.viejas.map((i) => piezas(a[i]));
  const N = h.nuevas.map((j) => piezas(b[j]));
  const par = emparejar(V, N);
  h.viejas.forEach((i, x) => {
    const ks = traen(i);
    if (!ks.length) return;
    const y = par.get(x);
    if (y === undefined) { for (const k of ks) out.lineas[k].push(i + 1); return; }
    const j = h.nuevas[y];
    for (const r of trozosCambiados(V[x], N[y])) {
      for (const k of ks) {
        if (!r.marcas.includes(k)) continue;
        if (!out.lineas[k].includes(i + 1)) out.lineas[k].push(i + 1);
        if (r.b1 > r.b0) {
          const desde = N[y][r.b0].desde;
          const hasta = N[y][r.b1 - 1].hasta;
          out.lugares[k].push({ linea: j + 1, desde, hasta, viejo: a[i].slice(V[x][r.a0].desde, V[x][r.a1 - 1].hasta), nuevo: b[j].slice(desde, hasta) });
        }
      }
    }
  });
  return out;
}

/**
 * LUGARES (99 §240 r5, vuelta 2; r6, vuelta 2): compara lo PUBLICADO (`pub`: {programa, estilos}, con marcas) con lo
 * SANEADO nuevo (`saneado`), por tramos de líneas (tramosDeLineas: sin los espacios de los bordes y sin las líneas que solo
 * se movieron). En cada tramo, una marca publicada que está menos veces en lo nuevo que en lo publicado PIERDE un lugar
 * (se retiró; en ese lugar el original trae ahora otro texto; o ese texto ya no cabe en su clase y la marca solo se halló
 * en sus otros lugares). Devuelve
 *   {perdidos: {NN: [{archivo, lineas, aLaVista, sinLugares?}]}, deComun: {nn: [NN…]}}
 * `lineas`: las líneas del archivo publicado donde la marca perdió su lugar (1, 2…; son públicas). `aLaVista`: en ESE
 * lugar (lugaresDelTramo: el trozo que lo ocupa ahora en su línea) quedan palabras nuevas sin tapar: con `palabras` (de
 * `palabrasSinDecidir`, con el analizador; es lo que usa el script), que alguna tenga esa marca en `lugarDe`; sin ellas
 * (p. ej. una prueba sin Babel), se mide por el texto del lugar (`palabrasNuevas`). `sinLugares` ('tope' o 'grande'):
 * el tramo cambió tanto que no se sabe qué línea ocupa el lugar (ahí --publico no vale; `aLaVista` es false). `deComun`:
 * cada marca NUEVA (de --literales) que quedó en el lugar que perdieron otras (para decir, si no se puede tapar, qué
 * --publico usar). `_valores`: sin uso desde r6 (las palabras se cuentan tal como quedan publicadas); queda en su lugar
 * para no cambiar a quien la llama. Lo que queda nuevo FUERA de esos lugares (junto a una marca que se queda, en código
 * nuevo, en otra línea del tramo, en una línea que se movió) lo pide decidir `decisiones` con `palabras`.
 */
export function lugaresPerdidos(pub, saneado, _valores = {}, palabras = null) {
  const perdidos = {};
  const deComun = {};
  const viejas = new Set([...clavesDeMarcas(pub.programa), ...clavesDeMarcas(pub.estilos)]);
  for (const q of ['programa', 'estilos']) {
    const archivo = q === 'programa' ? 'app.jsx' : 'estilos.css';
    const a = normalizarFinDeLinea(pub[q]).split('\n');
    const b = normalizarFinDeLinea(saneado[q]).split('\n');
    for (const h of tramosDeLineas(a, b)) {
      const an = lugaresDelTramo(a, b, h);
      for (const k of an.pierden) {
        const lugares = an.lugares[k];
        const enEsteTramo = (p) => p.archivo === archivo && p.tramo && p.tramo.a0 === h.a0 && p.tramo.a1 === h.a1 && p.tramo.b0 === h.b0;
        const aLaVista = an.sinLugares ? false : palabras
          ? palabras.some((p) => enEsteTramo(p) && (p.lugarDe || []).includes(k))
          : lugares.some((l) => palabrasNuevas(l.viejo, l.nuevo) > 0);
        const e = { archivo, lineas: an.lineas[k], aLaVista };
        if (an.sinLugares) e.sinLugares = an.sinLugares;
        (perdidos[k] = perdidos[k] || []).push(e);
        for (const l of lugares) for (const nn of clavesDeMarcas(l.nuevo)) if (!viejas.has(nn)) deComun[nn] = [...new Set([...(deComun[nn] || []), k])].sort();
      }
    }
  }
  return { perdidos, deComun };
}

// ── PALABRAS (99 §240 r6): toda palabra nueva en lo publicado se decide ─────────────────────────────────────────────
const own = (o, k) => o != null && Object.prototype.hasOwnProperty.call(o, k);

/** Qué clase de lugar es cada token de Babel que puede llevar un dato (para los mensajes). */
const LUGAR_JS = Object.freeze({
  string: 'una cadena o un atributo JSX', template: 'una plantilla `…`', jsxText: 'un texto JSX', CommentLine: 'un comentario',
  CommentBlock: 'un comentario', regexp: 'una expresión regular', num: 'un número', bigint: 'un número', decimal: 'un número'
});

/**
 * Los tramos de un programa con su CLASE (99 §240 r6), de los tokens de Babel 7.25.0 (`ast`, con tokens y comentarios):
 *   · 'reservada': una palabra reservada de JavaScript (`const`, `if`, `return`, `true`…; Babel la marca con `keyword`):
 *     son fijas del lenguaje, no pueden traer un dato del original → pasan solas;
 *   · 'nombre': un nombre del código (token `name`: variable, función, clave o propiedad sin comillas; `jsxName`: nombre
 *     de etiqueta o de atributo JSX; `privateName`): pasa solo si ya está en el archivo publicado (repetir un nombre
 *     público no publica nada nuevo); uno NUEVO se decide, porque un nombre PUEDE ser un dato (APPLUS 25 y 26 son claves
 *     de la tabla FIRMANTES);
 *   · 'dato': todo lo demás con palabras (cadenas, plantillas, texto y atributos JSX, comentarios, expresiones regulares,
 *     números) y cualquier token que este script no conozca (se niega por omisión). También (r6, vuelta 2) los HUECOS
 *     entre tokens: ahí solo debe haber espacios; si hay otro carácter (un espacio especial como U+00A0, uno invisible o de
 *     formato…), forma palabra (RE_PALABRA) y se decide como un dato.
 */
function tramosJs(codigo, ast) {
  const toks = (ast.tokens || []).filter((t) => tipoToken(t) !== 'eof');
  if (!toks.some((t) => /^Comment/.test(tipoToken(t)))) toks.push(...(ast.comments || []));
  const out = toks.map((t) => {
    const e = tipoToken(t);
    if (t.type && typeof t.type === 'object' && t.type.keyword && codigo.slice(t.start, t.end) === t.type.keyword) return { desde: t.start, hasta: t.end, clase: 'reservada' };
    if (e === 'name' || e === 'jsxName' || e === 'privateName') {
      return { desde: t.start, hasta: t.end, clase: 'nombre', lugar: e === 'jsxName' ? 'un nombre de etiqueta o de atributo JSX' : 'un nombre del código' };
    }
    return { desde: t.start, hasta: t.end, clase: 'dato', lugar: LUGAR_JS[e] || `un token «${e}» del programa` };
  });
  let p = 0;
  const huecos = [];
  for (const t of [...out].sort((x, y) => x.desde - y.desde)) { if (t.desde > p) huecos.push([p, t.desde]); p = Math.max(p, t.hasta); }
  if (p < codigo.length) huecos.push([p, codigo.length]);
  for (const [d, h] of huecos) if (RE_TRAE_PALABRA.test(codigo.slice(d, h))) out.push({ desde: d, hasta: h, clase: 'dato', lugar: 'un espacio especial entre los tokens del programa' });
  return out;
}

/**
 * Los tramos de unos estilos con su clase (99 §240 r6), de `tokensCss`: comentarios y cadenas son 'dato'; cada palabra
 * de un token `palabra` (propiedad, selector, valor, unidad, número…) es 'nombre' si solo trae letras (y «_»): una
 * propiedad, un selector o un valor sin cifras pasan solos si ya están en el estilos.css publicado; si trae una CIFRA o
 * cualquier otro carácter (números, medidas con su unidad, colores, nombres con cifras o con símbolos), es 'dato'. Los
 * espacios y signos (r6, vuelta 2): si traen algo que forma palabra (un espacio especial, un carácter invisible…), 'dato'.
 */
function tramosCss(css) {
  const out = [];
  for (const x of tokensCss(css)) {
    if (x.tipo === 'comentario') out.push({ desde: x.desde, hasta: x.hasta, clase: 'dato', lugar: 'un comentario de los estilos' });
    else if (x.tipo === 'cadena') out.push({ desde: x.desde, hasta: x.hasta, clase: 'dato', lugar: 'una cadena de los estilos' });
    else if (x.tipo === 'palabra') out.push({ desde: x.desde, hasta: x.hasta, clase: 'css' });
    else if (RE_TRAE_PALABRA.test(css.slice(x.desde, x.hasta))) out.push({ desde: x.desde, hasta: x.hasta, clase: 'dato', lugar: 'un espacio o signo especial de los estilos' });
  }
  return out;
}

/** {linea, columna} (desde 1) de la posición `p` de un texto, con los inicios de línea ya medidos. */
function lineaColumna(inicios, p) {
  let lo = 0;
  let hi = inicios.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (inicios[mid] <= p) lo = mid; else hi = mid - 1; }
  return { linea: lo + 1, columna: p - inicios[lo] + 1 };
}
const iniciosDeLinea = (t) => { const r = [0]; for (let i = 0; i < t.length; i++) if (t[i] === '\n') r.push(i + 1); return r; };

/**
 * Las palabras de `texto` (con marcas) en sus `tramos` (de tramosJs o tramosCss), sin las reservadas, tal como quedan
 * publicadas (RE_PALABRA; cada marca es un separador): [{cuenta, pegada, clase, lugar, desde, linea, columna, largo, rara,
 * entero}] (`entero`: el token entero de un nombre, para ver si ya está publicado entero).
 * `cuenta`: la palabra (solo en memoria: se compara, nunca se imprime); `pegada`: los números de las marcas que la tocan
 * por delante o por detrás (un trozo de la palabra que forma con su valor); `desde`/`linea`/`columna`: dónde empieza;
 * `largo`: cuántos caracteres tiene.
 */
function palabrasDelTexto(texto, tramos) {
  const t = String(texto);
  const inicios = iniciosDeLinea(t);
  const out = [];
  for (const tr of tramos) {
    if (tr.clase === 'reservada') continue;
    const s = t.slice(tr.desde, tr.hasta);
    const marcas = [...s.matchAll(RE_MARCA)].map((m) => ({ d: m.index, h: m.index + m[0].length, k: m[1] }));
    const limpio = marcas.length ? sinMarcas(s) : s;
    for (const w of limpio.matchAll(RE_PALABRA)) {
      const d = w.index;
      const h = d + w[0].length;
      let { clase, lugar } = tr;
      if (clase === 'css') {
        const nombre = /^[\p{L}\p{M}_]+$/u.test(w[0]);
        clase = nombre ? 'nombre' : 'dato';
        lugar = nombre ? 'un nombre de los estilos' : 'un número (o algo con cifras o signos especiales) de los estilos';
      }
      const pegada = [...new Set(marcas.filter((m) => m.h === d || m.d === h).map((m) => m.k))].sort();
      // `largo`: en caracteres de verdad (un carácter fuera del plano básico, como los invisibles de etiqueta, es uno);
      // `rara`: trae algo que no es letra, cifra ni «_» (un símbolo, un carácter invisible o de formato, un espacio
      // especial…): el mensaje lo dice, para hallarla sin adivinar aunque no se vea.
      // `entero` (r6, vuelta 2): el token ENTERO de un nombre (`q$z$p`, `data-q-z-p`, `acta-titulo`): un nombre pasa solo
      // si el token entero ya está a la vista, no basta con que lo estén sus trozos (cada letra suelta ya está publicada).
      out.push({
        cuenta: w[0], pegada, clase, lugar, desde: tr.desde + d, ...lineaColumna(inicios, tr.desde + d), largo: [...w[0]].length,
        rara: /[^\p{L}\p{N}\p{M}_]/u.test(w[0]), entero: tr.clase === 'nombre' || tr.clase === 'css' ? s : undefined
      });
    }
  }
  return out;
}

/**
 * PALABRAS (99 §240 r6): las palabras NUEVAS de lo que se va a escribir (`saneado`: {programa, estilos}, con marcas)
 * frente a lo PUBLICADO hoy (`pub`), que exigen decisión. Por archivo:
 *   1. la regla general: cada palabra de clase 'dato' cuya CUENTA en el archivo sube; cada 'nombre' que no está A LA
 *      VISTA en el archivo publicado. Mover líneas no cambia cuentas: no pide nada;
 *   2. tramo por tramo (`tramosDeLineas`: sin los espacios de los bordes, sin las líneas que solo se movieron) y, en cada
 *      tramo, por CLASE de lugar (r6, vuelta 2): cada palabra 'dato' que sube EN ESE TRAMO y en esa clase. Así una palabra
 *      que sube en un lugar y baja en otro tramo tampoco pasa (un nombre de lugar público que desaparece de un comentario
 *      y aparece, como apellido, en una cadena), ni la que pasa de un comentario a una cadena en el mismo tramo. Dentro de
 *      un mismo tramo y en la misma clase de lugar no se ve (LÍMITE de la cabecera).
 * Todo lo que (1) encuentre está también en (2) (la suma de los tramos es la cuenta del archivo); si no, se marcan todas
 * sus apariciones (por si un cambio de forma, p. ej. un comentario sin cerrar, vuelve dato una línea que no cambió).
 * `valores`: {NN: valor} de todas las marcas de lo que se escribe (solo en memoria: para decir dónde está cada palabra en
 * el original). `parsear`: Babel 7.25.0. Devuelve
 * [{archivo, linea, columna, largo, rara, lugar, clase, clave, pegada, cuenta, pierden, lugarDe, sinLugares, tramo, junto,
 *   nombreNuevo, original}], ordenado: `largo`, en caracteres (code points); `rara`, que trae algo que no es letra, cifra
 * ni «_»; `pierden`, las marcas que perdieron un lugar en su tramo; `lugarDe`, las marcas
 * cuyo LUGAR ocupa (lugaresDelTramo: el trozo de la línea emparejada que cambió alrededor de la marca; es lo único que
 * decide un --publico NN); `sinLugares`, 'tope' o 'grande' si su tramo cambió tanto que no se sabe qué línea ocupa cada
 * lugar; `tramo`: {a0, a1, b0, b1} o null; `junto`: las marcas de su misma línea; `original`: {linea, columna} en el texto
 * del original (programa o estilos unidos, antes de las marcas); `clave`: la palabra, para compararla con
 * --palabras-publicas. Nunca devuelve un valor en un texto: `cuenta` y `clave` son para comparar, no se imprimen.
 */
export function palabrasSinDecidir(pub, saneado, valores, parsear) {
  const items = [];
  for (const q of ['programa', 'estilos']) {
    const archivo = q === 'programa' ? 'app.jsx' : 'estilos.css';
    const tP = normalizarFinDeLinea(pub[q]);
    const tN = normalizarFinDeLinea(saneado[q]);
    if (tP === tN) continue;
    const tramos = (t) => (q === 'programa' ? tramosJs(t, parsear(t)) : tramosCss(t));
    const viejas = palabrasDelTexto(tP, tramos(tP));
    const nuevas = palabrasDelTexto(tN, tramos(tN));
    const a = tP.split('\n');
    const b = tN.split('\n');
    const hunks = tramosDeLineas(a, b);
    const analisis = new Map(hunks.map((h) => [h, lugaresDelTramo(a, b, h)]));
    const porLinea = (ws) => { const m = new Map(); for (const w of ws) { if (!m.has(w.linea)) m.set(w.linea, []); m.get(w.linea).push(w); } return m; };
    const lvA = porLinea(viejas);
    const lvB = porLinea(nuevas);
    const contar = (ws) => { const m = new Map(); for (const w of ws) if (w.clase === 'dato') m.set(w.cuenta, (m.get(w.cuenta) || 0) + 1); return m; };
    const elegidas = new Map();            // palabra nueva → su tramo (o null)
    const tramoDe = (linea) => hunks.find((h) => h.b0 < linea && linea <= h.b1) || null;
    // 2. tramo por tramo, sin las líneas movidas, y por CLASE de lugar (r6, vuelta 2): una palabra que en el mismo tramo
    //    sale de un comentario y entra en una cadena (o de un texto JSX a un atributo) también sube ahí.
    const contarEnSuLugar = (ws) => { const m = new Map(); for (const w of ws) if (w.clase === 'dato') m.set(w.lugar + '\u0000' + w.cuenta, (m.get(w.lugar + '\u0000' + w.cuenta) || 0) + 1); return m; };
    for (const h of hunks) {
      const wa = h.viejas.flatMap((i) => lvA.get(i + 1) || []);
      const wb = h.nuevas.flatMap((j) => lvB.get(j + 1) || []);
      const ca = contarEnSuLugar(wa);
      const cb = contarEnSuLugar(wb);
      for (const w of wb) {
        const k = w.lugar + '\u0000' + w.cuenta;
        if (w.clase === 'dato' && cb.get(k) > (ca.get(k) || 0)) elegidas.set(w, h);
      }
    }
    // 1. la regla general, por archivo: nombres nuevos (un nombre pasa solo si ya está A LA VISTA en el archivo
    //    publicado, en cualquier clase de lugar) y cuentas que suben.
    //    r6, vuelta 2: se mira el nombre ENTERO (el token: `q$z$p$e`, `data-q-z-p`): si es nuevo, cada trozo se decide,
    //    aunque cada trozo (una letra suelta) ya esté publicado; si no, un nombre nuevo se escribiría con trozos públicos.
    const todasPub = new Set([...viejas.map((w) => w.cuenta), ...viejas.filter((w) => w.entero !== undefined).map((w) => w.entero)]);
    for (const w of nuevas) if (w.clase === 'nombre' && !todasPub.has(w.entero ?? w.cuenta)) elegidas.set(w, tramoDe(w.linea));
    const cP = contar(viejas);
    const cN = contar(nuevas);
    const yaElegidas = new Set([...elegidas.keys()].filter((w) => w.clase === 'dato').map((w) => w.cuenta));
    for (const [palabra, n] of cN) {
      if (n <= (cP.get(palabra) || 0) || yaElegidas.has(palabra)) continue;
      for (const w of nuevas) if (w.clase === 'dato' && w.cuenta === palabra) elegidas.set(w, tramoDe(w.linea));
    }
    // Dónde está cada una en el original (lo saneado con sus valores, en memoria): misma línea, otra columna.
    const marcasN = [...tN.matchAll(RE_MARCA)].map((m) => ({ fin: m.index + m[0].length, extra: (own(valores, m[1]) ? String(valores[m[1]]).length : m[0].length) - m[0].length }));
    const restaurado = tN.replace(RE_MARCA, (m, k) => (own(valores, k) ? String(valores[k]) : m));
    const iniciosR = iniciosDeLinea(restaurado);
    const enOriginal = (p) => lineaColumna(iniciosR, p + marcasN.filter((m) => m.fin <= p).reduce((s, m) => s + m.extra, 0));
    for (const [w, h] of elegidas) {
      const an = h ? analisis.get(h) : null;
      const pierden = an ? an.pierden : [];
      const col = w.columna - 1;
      const lugarDe = an && !an.sinLugares ? pierden.filter((k) => an.lugares[k].some((l) => l.linea === w.linea && l.desde <= col && col < l.hasta)) : [];
      items.push({
        archivo, linea: w.linea, columna: w.columna, largo: w.largo, rara: w.rara, lugar: w.lugar, clase: w.clase, clave: w.cuenta, pegada: w.pegada,
        cuenta: w.cuenta, pierden, lugarDe, sinLugares: pierden.length && an.sinLugares ? an.sinLugares : null,
        tramo: h ? { a0: h.a0, a1: h.a1, b0: h.b0, b1: h.b1 } : null,
        junto: clavesDeMarcas(b[w.linea - 1] || '').sort(), nombreNuevo: w.clase === 'nombre', original: enOriginal(w.desde)
      });
    }
  }
  return items.sort((x, y) => x.archivo.localeCompare(y.archivo) || x.linea - y.linea || x.columna - y.columna);
}

/**
 * Las palabras declaradas en --palabras-publicas (99 §240 r6): una entrada por línea (una palabra o una frase); cuentan
 * las palabras que trae cada línea (como en `palabrasDelTexto`: los signos ASCII parten, lo demás va pegado); las líneas
 * vacías no cuentan. Devuelve [{linea, n, palabra}] (`n`: la palabra n.º de su línea) o lanza un Error que dice la línea
 * (nunca la palabra).
 */
export function leerPalabrasPublicas(texto) {
  const out = [];
  String(texto).replace(/^\uFEFF/, '').split(/\r?\n/).forEach((l, i) => {
    if (!/[^\t\v\f\r ]/.test(l)) return;   // vacía: solo espacios ASCII (un espacio especial sí forma palabra)
    const ws = l.match(RE_PALABRA);
    if (!ws) throw new Error(`--palabras-publicas, línea ${i + 1}: no trae ninguna palabra (solo signos): quítela`);
    ws.forEach((p, j) => out.push({ linea: i + 1, n: j + 1, palabra: p }));
  });
  return out;
}

/** «app.jsx publicado, línea 12» · «app.jsx publicado, líneas 12 y 40; estilos.css publicado, línea 3». */
const dondeEstaba = (lugares) => {
  const porArchivo = new Map();
  for (const l of lugares) porArchivo.set(l.archivo, [...new Set([...(porArchivo.get(l.archivo) || []), ...l.lineas])].sort((x, y) => x - y));
  return [...porArchivo].map(([f, ls]) => `${f} publicado, ${ls.length === 1 ? 'línea' : 'líneas'} ${ls.length === 1 ? ls[0] : ls.slice(0, -1).join(', ') + ' y ' + ls[ls.length - 1]}`).join('; ');
};

/** Por qué un tramo no tiene lugares (lugaresDelTramo `sinLugares`), para los mensajes. */
const SIN_LUGARES = Object.freeze({
  tope: 'el diff pasó su tope de 3.000 pasos: el tramo es casi todo el archivo',
  grande: `el tramo tiene demasiadas líneas para emparejarlas (más de 40.000 parejas posibles)`
});
/** «pierde un lugar la marca 70» · «pierden un lugar las marcas 70 y 71». */
const pierdeLugar = (ks) => (ks.length === 1 ? `pierde un lugar la marca ${ks[0]}` : `pierden un lugar las marcas ${ks.slice(0, -1).join(', ')} y ${ks[ks.length - 1]}`);

/** Cuántas líneas se listan como mucho en un mensaje (las demás se cuentan). */
const TOPE_LISTA = 40;
/**
 * Dónde están unas palabras de UNA misma línea y clase de lugar (sin mostrarlas): «app.jsx línea 2233, columna 91 (en el
 * original: línea 2458, columna 115): 1 palabra de 10 caracteres, en una cadena; en la línea de la marca 72». Con varias:
 * «… columnas 4, 15 (en el original: línea 2759, columnas 4, 15): 2 palabras (de 10 y 9 caracteres), en un comentario».
 * Si están en un tramo donde una marca perdió su lugar, dice si ocupan ESE lugar (lo decide --publico) o no.
 */
function dondeVan(ps) {
  const p = ps[0];
  const cols = (xs) => `${xs.length === 1 ? 'columna' : 'columnas'} ${xs.join(', ')}`;
  const orig = p.original ? ` (en el original: línea ${p.original.lineaHtml || p.original.linea}, ${cols(ps.map((x) => x.original.columna))})` : '';
  const largos = ps.map((x) => x.largo);
  const cuantas = ps.length === 1 ? `1 palabra de ${largos[0]} ${largos[0] === 1 ? 'carácter' : 'caracteres'}` : `${ps.length} palabras (de ${largos.slice(0, -1).join(', ')} y ${largos[largos.length - 1]} caracteres)`;
  const extra = [];
  const lugarDe = p.lugarDe || [];
  if (p.nombreNuevo) extra.push(`${ps.length === 1 ? 'un nombre NUEVO' : 'nombres NUEVOS'} del código`);
  const raras = ps.filter((x) => x.rara).length;
  if (raras) extra.push(`${raras === 1 ? (ps.length === 1 ? 'trae' : 'una trae') : `${raras} traen`} caracteres que no son letras ni cifras (símbolos, letras adornadas, caracteres invisibles o espacios especiales: búsquela por la columna, aunque no se vea)`);
  if (p.pegada.length) extra.push(`pegada a ${lasMarcas(p.pegada)} (es un trozo de la palabra que forma con su valor: si ese trozo es parte de un dato, tape la palabra entera con --literales)`);
  else if (p.junto.length) extra.push(`en la línea de ${lasMarcas(p.junto)}`);
  if (lugarDe.length) extra.push(`en el lugar que ${lugarDe.length === 1 ? `perdió la marca ${lugarDe[0]}` : `perdieron las marcas ${lugarDe.join(', ')}`}`);
  else if (p.pierden.length && p.sinLugares) extra.push(`en un tramo donde ${pierdeLugar(p.pierden)}, pero ${SIN_LUGARES[p.sinLugares]}: no se sabe qué línea ocupa ese lugar y --publico no vale`);
  else if (p.pierden.length) extra.push(`en el tramo donde ${pierdeLugar(p.pierden)}, pero FUERA de ese lugar (--publico no la decide)`);
  return `${p.archivo} línea ${p.linea}, ${cols(ps.map((x) => x.columna))}${orig}: ${cuantas}, en ${p.lugar}` + (extra.length ? '; ' + extra.join('; ') : '');
}
/** La lista de dónde están unas palabras, agrupadas por línea y por clase de lugar (como mucho TOPE_LISTA líneas). */
function listar(ps) {
  const grupos = new Map();
  for (const p of ps) {
    const k = [p.archivo, p.linea, p.lugar, p.nombreNuevo, p.pegada.join(','), p.junto.join(','), p.pierden.join(','), (p.lugarDe || []).join(','), p.sinLugares || ''].join('|');
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(p);
  }
  const gs = [...grupos.values()];
  return gs.slice(0, TOPE_LISTA).map((g) => '\n   · ' + dondeVan(g)).join('') + (gs.length > TOPE_LISTA ? `\n   · … y ${gs.length - TOPE_LISTA} ${gs.length - TOPE_LISTA === 1 ? 'línea' : 'líneas'} más` : '');
}
const nfc = (s) => String(s).normalize('NFC');

/**
 * La DECISIÓN que exige cada palabra nueva (99 §240 r5, vuelta 2; r6). `perdidos`: de lugaresPerdidos; `publicos`: los de
 * --publico (una a tres cifras: «7» es la marca 07); `palabras`: de `palabrasSinDecidir` (r6; lo que usa el script);
 * `publicas`: de `leerPalabrasPublicas` (--palabras-publicas). Cada palabra se decide así:
 *   · --literales: es un dato; ya viene tapada (no llega aquí);
 *   · --publico NN: OCUPA el lugar que perdió la marca NN (`lugarDe`, r6 vuelta 2: el trozo de la línea emparejada que
 *     cambió alrededor de la marca; no otra línea del tramo, ni un tramo sin lugares por el tope);
 *   · --palabras-publicas: la palabra está declarada (también un trozo pegado a una marca: es lo que se ve).
 * Lo que sobra también se niega: un --publico NN cuyo lugar perdido no trae nada sin decidir, una palabra declarada que
 * no es nueva (o que ya decide un --publico). Sin `palabras` (una prueba sin Babel), cada lugar perdido con `aLaVista` es
 * una sola decisión sin posiciones (r5). Devuelve {error, avisos}, sin valores: números de marca, líneas, columnas.
 */
export function decisiones({ perdidos = {}, publicos = [], palabras = null, publicas = [] }) {
  const avisos = [];
  const mal = publicos.filter((k) => !/^\d{1,3}$/.test(String(k).trim()));
  if (mal.length) {
    return { error: `--publico lleva el número de una marca, solo con cifras (p. ej. --publico 89, o --publico 7 para la marca 07): ${mal.length === 1 ? 'un valor no lo es' : 'hay valores que no lo son'}`, avisos };
  }
  const conPublico = new Set(publicos.map((k) => numero(Number(String(k).trim()))));
  const items = palabras || Object.keys(perdidos).sort().flatMap((k) => perdidos[k].filter((l) => l.aLaVista).map(() => ({ pierden: [k], lugarDe: [k] })));
  const lugarDe = (p) => p.lugarDe || [];
  const necesitan = [...new Set(items.flatMap(lugarDe))].sort();
  const sobran = [...conPublico].filter((k) => !necesitan.includes(k)).sort();
  if (sobran.length) {
    const uno = sobran.length === 1;
    const junto = sobran.filter((k) => items.some((p) => (p.junto || []).includes(k) || (p.pegada || []).includes(k)));
    const sinLugar = sobran.filter((k) => (perdidos[k] || []).some((l) => l.sinLugares));
    const fuera = sobran.filter((k) => !sinLugar.includes(k) && items.some((p) => (p.pierden || []).includes(k) && !lugarDe(p).includes(k)));
    return {
      error: `--publico ${sobran.join(', ')}: ${lasMarcas(sobran)} no ${uno ? 'necesita' : 'necesitan'} esa decisión (no ` +
        `${uno ? 'pierde' : 'pierden'} ningún lugar donde quede una palabra nueva a la vista: o no cambió, o lo nuevo ya lo tapa una ` +
        `marca, p. ej. la de --literales, o lo nuevo no está EN ese lugar). Quite ${uno ? 'ese --publico' : 'esos --publico'}: solo vale para el ` +
        'lugar que una marca PIERDE, cuando el script lo pide.' +
        (fuera.length ? ` Lo nuevo del tramo donde ${lasMarcas(fuera)} ${fuera.length === 1 ? 'perdió' : 'perdieron'} un lugar está FUERA de ese lugar ` +
          '(en otra línea, o en otra parte de su línea, separada de la marca por una palabra que no cambió): --publico solo decide lo que ' +
          'ocupa el sitio de la marca; lo demás se decide palabra por palabra, con --palabras-publicas (no es un dato) o --literales (es un dato).' : '') +
        (sinLugar.length ? ` Alrededor de ${lasMarcas(sinLugar)} el programa cambió tanto que no se sabe qué línea ocupa ${sinLugar.length === 1 ? 'su lugar' : 'cada lugar'} ` +
          '(el diff pasó su tope, o el tramo tiene demasiadas líneas): ahí --publico no vale; decida cada palabra con --palabras-publicas o --literales.' : '') +
        (junto.length ? ` Las palabras nuevas que hay junto a ${lasMarcas(junto)}, que se ${junto.length === 1 ? 'queda' : 'quedan'}, no son de un lugar ` +
          'perdido: se deciden una por una, con --palabras-publicas (no son un dato) o --literales (son un dato).' : ''),
      avisos
    };
  }
  const tapaPublico = (p) => lugarDe(p).some((k) => conPublico.has(k));
  const declaradas = new Set(publicas.map((d) => nfc(d.palabra)));
  const deMas = publicas.filter((d) => !items.some((p) => !tapaPublico(p) && p.clave !== undefined && nfc(p.clave) === nfc(d.palabra)));
  if (deMas.length) {
    return {
      error: `--palabras-publicas: ${deMas.length === 1 ? 'esta palabra no hace falta (no es nueva en lo que se publicaría, o ya la decide un --publico)' :
        'estas palabras no hacen falta (no son nuevas en lo que se publicaría, o ya las decide un --publico)'}: ` +
        deMas.slice(0, TOPE_LISTA).map((d) => `línea ${d.linea}, palabra n.º ${d.n}`).join('; ') + (deMas.length > TOPE_LISTA ? `; … y ${deMas.length - TOPE_LISTA} más` : '') +
        `. ${deMas.length === 1 ? 'Quítela' : 'Quítelas'} de ese archivo: cada palabra que se declara pública debe hacer falta (así no queda nada declarado de más ` +
        'que mañana deje pasar un dato). Una palabra es todo lo que va entre espacios o signos ASCII (los signos que no son ASCII, como «¿» o ««», ' +
        'van pegados a ella): cópiela tal cual del original.',
      avisos
    };
  }
  const decidida = (p) => tapaPublico(p) || (p.clave !== undefined && declaradas.has(nfc(p.clave)));
  const faltan = items.filter((p) => !decidida(p));
  if (faltan.length) {
    const partes = [];
    const marcasF = [...new Set(faltan.flatMap(lugarDe))].sort();
    if (marcasF.length) {
      const donde = marcasF.map((k) => `marca ${k}: ${dondeEstaba(perdidos[k] ? perdidos[k].filter((l) => l.aLaVista) : [])}`).join(' · ');
      partes.push(`${lasMarcas(marcasF)} ${marcasF.length === 1 ? 'pierde' : 'pierden'} un lugar y ahí el original trae ahora palabras NUEVAS que ninguna ` +
        `marca tapa (${donde})`);
    }
    const otras = faltan.filter((p) => !lugarDe(p).length);
    if (otras.length) {
      const fueraDeLugar = otras.some((p) => (p.pierden || []).length && !p.sinLugares);
      const sinLugar = otras.some((p) => (p.pierden || []).length && p.sinLugares);
      partes.push(`${marcasF.length ? 'además, ' : ''}lo que se publicaría trae ${otras.length === 1 ? 'una palabra NUEVA' : `${otras.length} palabras NUEVAS`} ` +
        `(que no ${otras.length === 1 ? 'estaba' : 'estaban'} en lo publicado hoy, o ${otras.length === 1 ? 'está' : 'están'} más veces) que ninguna marca tapa, ` +
        'junto a una marca que se queda o en código o texto nuevo' +
        (fueraDeLugar ? ' (también en el tramo de un lugar perdido, pero fuera de ese lugar: --publico no las decide)' : '') +
        (sinLugar ? ' (también en un tramo que cambió tanto que no se sabe qué línea ocupa cada lugar: ahí --publico no vale)' : ''));
    }
    const conPos = faltan.filter((p) => p.archivo && p.linea);
    return {
      error: partes.join('; ') + ': así como va, quedarían publicadas A LA VISTA en el programa público (el repo es público), y el ' +
        'script no sabe si son un dato.' + (conPos.length ? ' Dónde están (el script no las muestra: búsquelas en el original por línea y columna):' + listar(conPos) : '') +
        '\n   Decida qué es cada una y vuelva a correr: si es un dato (un nombre, un lugar o una fecha de un acta, una cifra…), páselo en ' +
        '--literales (el texto entero del dato) y se tapará con una marca nueva en todos sus lugares; si no es un dato (una palabra del ' +
        'programa: un rótulo, un ejemplo genérico, código nuevo), escríbala en un archivo de texto FUERA de este repo (una palabra o frase ' +
        'por línea, copiada tal cual del original) y páselo con --palabras-publicas <archivo>: quedará publicada tal cual' +
        (marcasF.length ? `; para el lugar que perdió ${marcasF.length === 1 ? 'esa marca' : 'cada marca'} también vale esto: agregue ${marcasF.map((k) => '--publico ' + k).join(' ')} y ` +
          'quedará publicado tal cual todo lo nuevo de ese lugar (solo lo que ocupa el sitio de la marca en su línea: lo de otras líneas, o lo ' +
          'separado de la marca por una palabra que no cambió, se decide aparte)' : '') +
        '. Si ahí hay un dato y además otro texto nuevo que no lo es (p. ej. también cambió el rótulo de al lado), haga las dos cosas: ' +
        'el dato en --literales y --publico para lo demás (o --palabras-publicas). Si el cambio no fue a propósito, corrija ese lugar en el original.',
      avisos
    };
  }
  for (const k of Object.keys(perdidos).sort()) {
    if (conPublico.has(k)) {
      const cubiertas = items.filter((p) => p.archivo && lugarDe(p).includes(k));
      avisos.push(`marca ${k}: lo que el original trae ahora en el lugar que perdió (${dondeEstaba(perdidos[k].filter((l) => l.aLaVista))}) queda publicado tal cual, a la vista de todos (--publico ${k})` +
        (cubiertas.length ? ':' + listar(cubiertas) : ''));
    }
    const sinVista = perdidos[k].filter((l) => !l.aLaVista && !l.sinLugares);
    if (sinVista.length) avisos.push(`marca ${k}: pierde un lugar (${dondeEstaba(sinVista)}); ahí no queda ninguna palabra nueva a la vista (se borró, o lo tapa una marca)`);
    const sinLugar = perdidos[k].filter((l) => l.sinLugares);
    if (sinLugar.length) {
      avisos.push(`marca ${k}: pierde un lugar (${dondeEstaba(sinLugar)}) en un tramo que cambió tanto (${SIN_LUGARES[sinLugar[0].sinLugares]}) que no se sabe qué línea ` +
        'lo ocupa ahora: lo nuevo de ese tramo se decidió palabra por palabra');
    }
  }
  const porDeclarar = items.filter((p) => p.archivo && !tapaPublico(p));
  if (porDeclarar.length) {
    avisos.push(`${porDeclarar.length === 1 ? 'una palabra nueva queda publicada' : `${porDeclarar.length} palabras nuevas quedan publicadas`} tal cual, a la vista de todos, ` +
      `porque ${porDeclarar.length === 1 ? 'la declaró' : 'las declaró'} en --palabras-publicas:` + listar(porDeclarar));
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
    `dato. Si no, el original cambió en el lugar de ${sinUso.length === 1 ? 'esa marca' : 'esas marcas'}: ${USE_ANTERIOR}; de ahí sale ${sinUso.length === 1 ? 'su valor y, si ya no está, se retira' : 'el valor de cada una y la que ya no esté se retira'}.`;
}

/**
 * El mensaje (sin valores) cuando unas marcas de lo saneado (`texto`, del archivo `q`) no se pueden separar de lo de al
 * lado (99 §240 r6: antes solo decía «estas marcas no se pueden hallar por su contexto: 72, 90», sin qué hacer). Lo usual:
 * un texto de --literales quedó junto al valor de otra marca, con solo letras, cifras, espacios o signos de su clase entre
 * las dos (K1: «<marca 72> <marca nueva>»), y la página no sabría dónde termina uno y empieza el otro.
 */
export function mensajeSinContexto(q, ks, texto, que) {
  const archivo = q === 'programa' ? 'app.jsx' : 'estilos.css';
  const lineas = [...new Set(String(texto).split('\n').flatMap((l, i) => (ks.some((k) => l.includes(marca(k))) ? [i + 1] : [])))];
  const uno = ks.length === 1;
  return `${q}: ${lasMarcas(ks)}: ${que} (${archivo} que se escribiría, ${lineas.length === 1 ? 'línea' : 'líneas'} ` +
    `${lineas.slice(0, 12).join(', ')}${lineas.length > 12 ? '…' : ''}): la página no sabría dónde empieza y termina ${uno ? 'su valor' : 'el valor de cada una'}. ` +
    'Suele pasar cuando dos marcas quedan juntas, con solo letras, cifras, espacios o signos de su clase entre ellas; por ejemplo, ' +
    'si en --literales pasó solo la parte NUEVA de un texto que va pegada al valor de otra marca (queda «<marca> <marca nueva>»). ' +
    'Qué hacer: pase en --literales el texto ENTERO de ese lugar (el valor de la marca de al lado junto con lo nuevo, tal como está ' +
    'en el original: así lo tapa una sola marca), o un trozo más largo y propio del dato; o, si lo nuevo no es un dato, quítelo de ' +
    `--literales y declárelo en --palabras-publicas. Si no usó --literales, ${USE_ANTERIOR}.`;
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
  if (o.publicas && (!existsSync(o.publicas) || dentroDelRepo(o.publicas))) salir('no encuentro el archivo de --palabras-publicas, o está dentro de este repo (es público)', 2);
  let parsear;
  try { ({ parsear } = await cargarBabel({ ruta: o.babel })); } catch (e) { salir('sin el analizador (Babel 7.25.0): ' + e.message, 2); }

  let lista = [];
  try { lista = o.literales ? JSON.parse(readFileSync(o.literales, 'utf8')) : []; } catch (_) { salir('la lista --literales no se puede leer (debe ser un JSON con una lista)', 2); }
  if (!Array.isArray(lista)) salir('--literales debe ser una lista', 2);
  let publicas = [];
  try { publicas = o.publicas ? leerPalabrasPublicas(readFileSync(o.publicas, 'utf8')) : []; } catch (e) { salir(e.message, 2); }

  const html = normalizarFinDeLinea(readFileSync(o.original, 'utf8'));
  const b = extraerBloques(html);
  // El programa y los estilos se tratan igual: los dos se publican y los dos pueden traer datos escritos (p. ej. un
  // valor de ejemplo en un comentario del CSS); las marcas comparten la numeración.
  const textos = { programa: normalizarFinDeLinea(b.programa), estilos: unirEstilos(b.estilos) };
  // 99 §240 r6: la línea del ORIGINAL (.html) de una línea del programa o de los estilos unidos (para que quien corrige
  // halle cada palabra nueva sin que el script la muestre). Los estilos son varios <style>, unidos con un salto de línea.
  const lineaDe = (p) => (p < 0 ? 0 : html.slice(0, p).split('\n').length);
  const iniProg = lineaDe(html.indexOf(b.programa));
  const bloquesEst = [];
  let desdeEst = 0;
  for (const s of b.estilos) {
    const i = html.indexOf(s, desdeEst);
    bloquesEst.push({ inicio: lineaDe(i), lineas: normalizarFinDeLinea(s).split('\n').length });
    if (i >= 0) desdeEst = i + s.length;
  }
  const enHtml = {
    programa: (l) => (iniProg ? iniProg + l - 1 : null),
    estilos: (l) => {
      let r = l;
      for (const x of bloquesEst) { if (r <= x.lineas) return x.inicio ? x.inicio + r - 1 : null; r -= x.lineas; }
      return null;
    }
  };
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
  } else if (o.publicos.length || o.publicas) salir('--publico y --palabras-publicas solo valen al volver a publicar un programa que ya está publicado', 2);
  // 2. Lo nuevo (con números que nunca se usaron: el de una marca retirada no vuelve, así unos datos viejos de Firestore
  //    no ponen un valor en un lugar que ya no es el suyo). marcas.json guarda el último número usado («ultima»).
  let nuevos = 0;
  const conocidas = new Set(Object.keys(valores));
  try {
    ({ valores, tipos, nuevos, ultima } = numerarNuevos({ valores, tipos, lista, textos, usadas, ultima }));
  } catch (e) { salir(e.message); }

  // 3. Lo saneado, su tabla y sus comprobaciones.
  const sanearTodo = () => ({ programa: sanear(textos.programa, valores), estilos: sanear(textos.estilos, valores) });
  let saneado = sanearTodo();
  const sinLugar = () => Object.keys(valores).filter((k) => !saneado.programa.includes(marca(k)) && !saneado.estilos.includes(marca(k)));
  // 99 §240 r6: una marca ya conocida cuyo valor quedó SOLO dentro de un texto nuevo de --literales (el dato creció:
  // «<valor> Inventadoz» va entero en --literales, K2) se retira: la marca nueva lo tapa entero (su número no vuelve).
  const dentroDeNuevas = sinLugar().filter((k) => conocidas.has(k) && Object.keys(valores).some((nn) => !conocidas.has(nn) && valores[nn].includes(valores[k])));
  if (dentroDeNuevas.length) {
    for (const k of dentroDeNuevas) {
      const tapan = Object.keys(valores).filter((nn) => !conocidas.has(nn) && valores[nn].includes(valores[k])).sort();
      console.log(`• marca ${k}: su valor solo queda dentro del texto nuevo de --literales (${lasMarcas(tapan)}), que lo tapa entero: se retira (su número no se vuelve a usar)`);
      delete valores[k];
      delete tipos[k];
    }
    saneado = sanearTodo();
  }
  const sinUso = sinLugar();
  if (sinUso.length) salir(mensajeSinUso(sinUso, valores));
  // PALABRAS y LUGARES (99 §240 r5, vuelta 2; r6): toda palabra NUEVA de lo que se escribiría exige una decisión
  // (--literales, --palabras-publicas o, en el lugar que perdió una marca, --publico NN); si no, quedaría a la vista.
  // Primero la tabla (si el dato de --literales no se puede tapar sin dañar el código, eso se dice antes: así un
  // --publico puesto a la vez no se toma por «de más»); después, las palabras y las decisiones.
  const rt = tablaDeLoSaneado(parsear, saneado, { deComun: pub ? lugaresPerdidos(pub, saneado, valores).deComun : {} });
  if (rt.error) salir(rt.error);
  if (pub) {
    let palabras;
    try { palabras = palabrasSinDecidir(pub, saneado, valores, parsear); } catch (e) { salir('no se pudieron leer las palabras de lo que se publicaría: ' + String(e && e.message).split('\n')[0]); }
    for (const p of palabras) p.original.lineaHtml = enHtml[p.archivo === 'app.jsx' ? 'programa' : 'estilos'](p.original.linea);
    const lp = lugaresPerdidos(pub, saneado, valores, palabras);
    const d = decisiones({ perdidos: lp.perdidos, publicos: o.publicos, palabras, publicas });
    if (d.error) salir(d.error);
    d.avisos.forEach((x) => console.log('• ' + x));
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
    if (!exacto.igual || ambiguas.length) salir(mensajeSinContexto(q, ambiguas.length ? ambiguas : enEste, saneado[q], 'la comparación exacta no devuelve sus valores'));
    const ctx = extraerDatosPrograma(textos[q], saneado[q], { soloContexto: true, marcas: tabla[q].marcas });
    const mal = enEste.filter((k) => ctx.extra[k] !== valores[k]);
    if (ctx.faltan.length || ctx.choques.length || mal.length) {
      salir(mensajeSinContexto(q, [...new Set([...ctx.faltan, ...ctx.choques, ...mal])].sort(), saneado[q], 'no se pueden hallar por su contexto'));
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
