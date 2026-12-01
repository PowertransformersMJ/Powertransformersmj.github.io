// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — FACTURACIÓN · leer el HTML ORIGINAL de un generador para cargar sus datos (99 §240)
// ──────────────────────────────────────────────────────────────────────────────
// El administrador elige el archivo original (p. ej. Generador_Acta_Applus.html). Aquí, SIN EJECUTAR NADA del archivo:
//   1. `extraerBloques`: se separan el bloque de datos (<script id="app-data">), el programa (<script type="text/babel"
//      id="app-code">) y los estilos (<style>), como texto.
//   2. `reconocerGenerador`: se reconoce a cuál de los 7 corresponde (por los textos de `firma`, o porque su programa
//      coincide con el publicado) y se niega si no coincide con el elegido.
//   3. `leerBloqueDatos`: un ANALIZADOR PROPIO lee el literal de window.APP_DATA (de JavaScript: claves sin
//      comillas, comas finales, comentarios) y devuelve los datos; cualquier cosa que no sea un dato (una llamada,
//      una suma, una plantilla «`»…) se niega. Nada se evalúa en el origen de SGM.
//   4. `extraerDatosPrograma`: los datos que el programa original trae escritos se sacan comparándolo con el programa
//      PUBLICADO (assets/facturacion/<id>/app.jsx, con marcas __SGM_DATO_NN__): lo que en el original ocupa el lugar de
//      cada marca es su valor, y solo vale si cabe en la clase de ESA marca (su contexto: assets/facturacion/<id>/
//      marcas.json y domain/facturacion_marcas.js; 99 §240). Así se sabe además si el programa del archivo es IGUAL
//      al publicado.
//   5. `prepararCarga`: arma lo que se guarda: el JSON de APP_DATA con esos valores en APP_DATA.__extra, su huella
//      SHA-256, el archivo de origen y el resultado de la comparación del programa y los estilos.
//   6. `estadoProgramaVigente`: con lo publicado HOY, ¿el programa que corre en SGM es el del archivo cargado? (lo usan
//      la tarjeta y la página del generador: avisan si el acta podría salir distinta de la del archivo).
// Puro (sin DOM ni Firebase); la huella usa Web Crypto (navegador y Node ≥ 20). Archivo NUEVO (L-102).
// ══════════════════════════════════════════════════════════════════════════════

import {
  GENERADORES, generadorPorId, nombreGenerador, RE_MARCA, TOPE_VALOR, valorSeguro, restaurarPrograma, marca
} from './facturacion_generadores.js';
import { claseDe, unidadEn } from './facturacion_marcas.js';

/** Tope del JSON guardado (bytes UTF-8): el documento de Firestore admite 1 MiB y lleva otros campos pequeños. */
export const TOPE_DATOS_BYTES = 1_000_000;
/**
 * Tope del archivo HTML que se acepta (el mayor de los 7 pesa ~0,4 MB; sus datos no pueden pasar de TOPE_DATOS_BYTES).
 * 99 §240: con 20 MB, un archivo armado con muchas etiquetas sin cerrar colgaba la pestaña al separar los bloques.
 */
export const TOPE_ARCHIVO_BYTES = 4 * 1024 * 1024;
/** Cuántas etiquetas <script>, <style> y <title> puede traer el archivo (los originales traen 10 o menos). */
export const TOPE_ETIQUETAS = 40;

export class ErrorCarga extends Error {
  constructor(mensaje) { super(mensaje); this.name = 'ErrorCarga'; }
}

// ── 1. Bloques del HTML ──────────────────────────────────────────────────────────────────────────────────────
const RE_DATOS = /<script\b[^>]*\bid\s*=\s*["']app-data["'][^>]*>([\s\S]*?)<\/script\s*>/gi;
const RE_PROGRAMA = /<script\b(?=[^>]*\btype\s*=\s*["']text\/babel["'])(?=[^>]*\bid\s*=\s*["']app-code["'])[^>]*>([\s\S]*?)<\/script\s*>/gi;
const RE_ESTILO = /<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi;
const RE_TITULO = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i;

/** Fin de línea de Windows a «\n» (un archivo guardado en otro editor no cuenta como programa distinto). */
export const normalizarFinDeLinea = (s) => String(s).replace(/\r\n?/g, '\n');

/**
 * {datos, programa, estilos:[…], titulo} como TEXTO. Lanza ErrorCarga si falta el bloque de datos o el programa, o si
 * hay más de uno.
 */
export function extraerBloques(html) {
  const t = normalizarFinDeLinea(html);
  // Antes de buscar los bloques, cuántas etiquetas hay: cada búsqueda de un cierre puede recorrer el archivo entero, así
  // que con miles de etiquetas sin cerrar el costo crecería con el cuadrado del tamaño (99 §240).
  if ((t.match(/<(?:script|style|title)\b/gi) || []).length > TOPE_ETIQUETAS) {
    throw new ErrorCarga('Este archivo no parece un generador de actas (trae demasiadas etiquetas). Elija el archivo original del generador, sin cambios.');
  }
  const datos = [...t.matchAll(RE_DATOS)].map((m) => m[1]);
  const programa = [...t.matchAll(RE_PROGRAMA)].map((m) => m[1]);
  if (datos.length !== 1 || programa.length !== 1) {
    throw new ErrorCarga('Este archivo no parece un generador de actas. Elija el archivo original del generador (por ejemplo, Generador_Acta_Applus.html), sin cambios.');
  }
  const estilos = [...t.matchAll(RE_ESTILO)].map((m) => m[1]);
  const tm = t.match(RE_TITULO);
  return { datos: datos[0], programa: programa[0], estilos, titulo: tm ? tm[1].trim() : '' };
}

/** Los estilos como se publican en estilos.css: el contenido de cada <style>, en orden, unidos con un salto de línea. */
export const unirEstilos = (estilos) => (estilos || []).map(normalizarFinDeLinea).join('\n');

// ── 2. Reconocer el generador ─────────────────────────────────────────────────────────────────────────────────
/** Los ids cuyos textos de `firma` están TODOS en el programa. */
export function generadoresPorFirma(programa) {
  const p = String(programa);
  return GENERADORES.filter((gen) => gen.firma.every((f) => p.includes(f))).map((gen) => gen.id);
}

/**
 * El generador del archivo: {id, por:'firma'|'programa'} o null. Si su programa coincide EXACTO con uno publicado
 * (`publicados`: {id: {programa, tabla}}, con la tabla de marcas de cada uno), ese manda; si no, la firma (debe haber
 * UNO solo).
 */
export function reconocerGenerador(programa, publicados = {}) {
  for (const [id, pub] of Object.entries(publicados || {})) {
    if (!pub || typeof pub.programa !== 'string' || !pub.tabla) continue;
    if (extraerDatosPrograma(programa, pub.programa, { soloExacto: true, marcas: pub.tabla.programa.marcas }).igual) return { id, por: 'programa' };
  }
  const ids = generadoresPorFirma(programa);
  return ids.length === 1 ? { id: ids[0], por: 'firma' } : null;
}

// ── 3. Analizador del bloque de datos (sin evaluar) ──────────────────────────────────────────────────────────────
const RE_NUMERO = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
const RE_IDENT = /[A-Za-z_$][\w$]*/y;
const ESCAPES = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', '0': '\0' };

class Lector {
  constructor(t) { this.t = t; this.i = 0; }
  donde() {
    const antes = this.t.slice(0, this.i);
    return `línea ${antes.split('\n').length}, columna ${this.i - antes.lastIndexOf('\n')}`;
  }
  falla(que) { throw new ErrorCarga(`Los datos de este archivo no se pueden leer: parece dañado o cambiado a mano. Use el archivo original del generador. (Detalle para soporte: ${que}, ${this.donde()}.)`); }
  fin() { return this.i >= this.t.length; }
  c() { return this.t[this.i]; }
  /** Espacios y comentarios. */
  saltar() {
    for (;;) {
      const ch = this.t[this.i];
      if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '﻿' || ch === ' ') { this.i++; continue; }
      if (ch === '/' && this.t[this.i + 1] === '/') { const n = this.t.indexOf('\n', this.i); this.i = n < 0 ? this.t.length : n + 1; continue; }
      if (ch === '/' && this.t[this.i + 1] === '*') {
        const n = this.t.indexOf('*/', this.i + 2);
        if (n < 0) this.falla('comentario sin cerrar');
        this.i = n + 2; continue;
      }
      return;
    }
  }
  literal(s) {
    if (this.t.startsWith(s, this.i)) { this.i += s.length; return true; }
    return false;
  }
  esperar(s) { if (!this.literal(s)) this.falla(`se esperaba «${s}»`); }
  valor(prof = 0) {
    if (prof > 40) this.falla('demasiados niveles');
    this.saltar();
    const ch = this.c();
    if (ch === '{') return this.objeto(prof);
    if (ch === '[') return this.lista(prof);
    if (ch === '"' || ch === "'") return this.cadena();
    if (ch === '`') this.falla('plantilla «`» no permitida');
    if (this.literal('true')) return this.noIdent(true);
    if (this.literal('false')) return this.noIdent(false);
    if (this.literal('null')) return this.noIdent(null);
    RE_NUMERO.lastIndex = this.i;
    const m = RE_NUMERO.exec(this.t);
    if (m) {
      this.i += m[0].length;
      this.noIdent();
      const n = Number(m[0]);
      if (!Number.isFinite(n) || Object.is(n, -0)) this.falla('número fuera de rango');
      return n;
    }
    this.falla('valor no permitido');
  }
  /** Tras true/false/null/número no puede seguir una letra («nullx», «1e», «12px»). */
  noIdent(v) {
    if (/[\w$.]/.test(this.c() || '')) this.falla('valor no permitido');
    return v;
  }
  cadena() {
    const q = this.c(); this.i++;
    let out = '';
    for (;;) {
      if (this.fin()) this.falla('texto sin cerrar');
      const ch = this.t[this.i++];
      if (ch === q) return out;
      if (ch === '\n' || ch === '\r') this.falla('salto de línea dentro de un texto');
      if (ch !== '\\') { out += ch; continue; }
      const e = this.t[this.i++];
      if (e === undefined) this.falla('texto sin cerrar');
      if (e === '\n') continue;                                   // continuación de línea
      if (e === '\r') { if (this.c() === '\n') this.i++; continue; }
      if (e === 'x') { const h = this.t.slice(this.i, this.i + 2); if (!/^[0-9a-fA-F]{2}$/.test(h)) this.falla('escape \\x'); out += String.fromCharCode(parseInt(h, 16)); this.i += 2; continue; }
      if (e === 'u') {
        if (this.c() === '{') {
          const n = this.t.indexOf('}', this.i);
          const h = n < 0 ? '' : this.t.slice(this.i + 1, n);
          if (!/^[0-9a-fA-F]{1,6}$/.test(h) || parseInt(h, 16) > 0x10FFFF) this.falla('escape \\u{…}');
          out += String.fromCodePoint(parseInt(h, 16)); this.i = n + 1; continue;
        }
        const h = this.t.slice(this.i, this.i + 4);
        if (!/^[0-9a-fA-F]{4}$/.test(h)) this.falla('escape \\u');
        out += String.fromCharCode(parseInt(h, 16)); this.i += 4; continue;
      }
      if (e === '0' && /[0-9]/.test(this.c() || '')) this.falla('escape octal');
      if (/[1-9]/.test(e)) this.falla('escape octal');
      out += Object.prototype.hasOwnProperty.call(ESCAPES, e) ? ESCAPES[e] : e;
    }
  }
  clave() {
    this.saltar();
    const ch = this.c();
    if (ch === '"' || ch === "'") return this.cadena();
    RE_IDENT.lastIndex = this.i;
    let m = RE_IDENT.exec(this.t);
    if (m) { this.i += m[0].length; return m[0]; }
    RE_NUMERO.lastIndex = this.i;
    m = RE_NUMERO.exec(this.t);
    if (m && /^\d/.test(m[0])) { this.i += m[0].length; return String(Number(m[0])); }
    this.falla('clave no permitida');
  }
  objeto(prof) {
    this.i++;
    const o = {};
    for (;;) {
      this.saltar();
      if (this.literal('}')) return o;
      const k = this.clave();
      if (k === '__proto__') this.falla('clave «__proto__» no permitida');
      this.saltar(); this.esperar(':');
      o[k] = this.valor(prof + 1);
      this.saltar();
      if (this.literal(',')) continue;
      this.saltar(); this.esperar('}');
      return o;
    }
  }
  lista(prof) {
    this.i++;
    const a = [];
    for (;;) {
      this.saltar();
      if (this.literal(']')) return a;
      if (this.c() === ',') this.falla('lista con huecos');
      a.push(this.valor(prof + 1));
      this.saltar();
      if (this.literal(',')) continue;
      this.saltar(); this.esperar(']');
      return a;
    }
  }
}

/**
 * Los datos del bloque «window.APP_DATA = …;» (con comentarios antes y después), SIN evaluar nada. Lanza ErrorCarga si el
 * bloque trae algo que no sea un dato. Lo leído es JSON exacto: textos, números finitos, true/false/null, listas sin
 * huecos y objetos sin «__proto__».
 */
export function leerBloqueDatos(texto) {
  const L = new Lector(normalizarFinDeLinea(texto));
  L.saltar();
  L.esperar('window'); L.saltar(); L.esperar('.'); L.saltar(); L.esperar('APP_DATA'); L.saltar(); L.esperar('=');
  L.saltar();
  if (L.c() !== '{') L.falla('los datos deben ser un objeto { … }');
  const v = L.valor();
  L.saltar();
  if (L.literal(';')) L.saltar();
  if (!L.fin()) L.falla('hay algo más después de los datos');
  return v;
}

// ── 4. Los datos del programa (cada marca con su clase: 99 §240) ─────────────────────────────────────────────────
const escaparRe = (s) => String(s).replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
const CONTEXTO = 60;
/**
 * Presupuesto de pasos de la comparación exacta (99 §240): con retroceso, un archivo armado (marcas seguidas cuyo tramo
 * siguiente cabe entero en su clase y un cambio al final) la volvía exponencial y colgaba la pestaña. Los 7 programas
 * reales usan menos de 3.000 pasos (medido el 2026-11-30); al agotarse, no hay comparación exacta y se sigue por contexto
 * (que tiene tope). Con este tope, el peor archivo armado tarda décimas de segundo.
 */
export const TOPE_PASOS_EXACTO = 100_000;

/** Las marcas del programa publicado, en orden: [{k, desde, hasta}]. */
function marcasDe(publicado) {
  return [...String(publicado).matchAll(RE_MARCA)].map((m) => ({ k: m[1], desde: m.index, hasta: m.index + m[0].length }));
}

/** La clase de cada marca según la tabla (`marcas`: {NN: [contexto…]}); lanza si una marca no tiene lugar conocido. */
function clasesDe(claves, marcas) {
  const out = {};
  for (const k of claves) {
    const c = marcas && Object.prototype.hasOwnProperty.call(marcas, k) ? claseDe(marcas[k]) : null;
    if (!c) throw new ErrorCarga(`El programa publicado en SGM trae la marca ${k} sin su lugar en la tabla de marcas: recargue la página; si sigue igual, hay que volver a publicar el programa (pídaselo a Claude).`);
    out[k] = c;
  }
  return out;
}

/**
 * Alineación EXACTA sin una expresión gigante (V8 no compila una del tamaño de un programa): el original debe ser el
 * texto entre marcas del publicado, en orden, con un valor de la clase de CADA marca (de 1 a TOPE_VALOR unidades) en su
 * lugar, y el MISMO valor en las marcas repetidas. Se prueba el valor más corto que deja seguir y, si más adelante no
 * cuadra, el siguiente (como lo haría `(…)+?` con retroceso), con un tope de TOPE_PASOS_EXACTO pasos. Devuelve
 * {NN: valor} o null (no cuadra, o se agotó el tope).
 */
function alinearExacto(o, p, marcas, clases) {
  const segs = [];
  let ult = 0;
  for (const m of marcas) { segs.push(p.slice(ult, m.desde)); ult = m.hasta; }
  segs.push(p.slice(ult));
  if (!o.startsWith(segs[0])) return null;
  const extra = {};
  let pasos = 0;
  let agotado = false;
  const paso = (i, pos) => {
    if (agotado) return false;
    if (i === marcas.length) return pos === o.length;          // el último tramo ya se comparó al llegar aquí
    const k = marcas[i].k;
    const sig = segs[i + 1];
    if (Object.prototype.hasOwnProperty.call(extra, k)) {
      const v = extra[k];
      return o.startsWith(v, pos) && o.startsWith(sig, pos + v.length) && paso(i + 1, pos + v.length + sig.length);
    }
    const c = clases[k];
    let q = pos;
    for (let n = 1; n <= TOPE_VALOR; n++) {
      if (++pasos > TOPE_PASOS_EXACTO) { agotado = true; return false; }
      const u = unidadEn(o, q, c);
      if (!u) return false;
      q += u;
      if (o.startsWith(sig, q) && c.re.test(o.slice(pos, q))) {
        extra[k] = o.slice(pos, q);
        if (paso(i + 1, q + sig.length)) return true;
        delete extra[k];
      }
    }
    return false;
  };
  return paso(0, segs[0].length) && !agotado ? extra : null;
}

/**
 * Compara el programa ORIGINAL (del archivo) con el PUBLICADO (con marcas). `opciones.marcas`: la tabla de ESTE texto
 * ({NN: [contexto…]}, de marcas.json); cada valor solo vale si cabe en la clase de su marca. Devuelve
 *   {extra: {NN: valor}, faltan: [NN], choques: [NN], igual: bool, metodo: 'exacto'|'contexto'}
 *   · exacto: el original es el publicado con un valor en cada marca (y el mismo valor en cada marca repetida): el
 *     programa del archivo es IGUAL al publicado.
 *   · contexto: si no, cada marca se busca por lo que la rodea en el publicado (desde 60 caracteres a cada lado; las
 *     marcas vecinas cuentan como comodines de su clase); vale si todas sus apariciones dan el mismo valor. El programa
 *     del archivo es DISTINTO. El contexto crece hasta que es ÚNICO en el PUBLICADO (99 §240 r4): solo da lugares de
 *     esa misma marca. Si no se puede hacer único, esa aparición no da valor (la marca queda en `faltan` si ninguna
 *     otra lo da): nunca toma el valor de una vecina con el mismo contexto.
 * `opciones.soloExacto` corta tras el intento exacto; `opciones.soloContexto` se salta el exacto (lo usa el script
 * que publica un programa para comprobar que cada marca se puede hallar también por su contexto).
 */
export function extraerDatosPrograma(original, publicado, opciones = {}) {
  const o = normalizarFinDeLinea(original);
  const p = normalizarFinDeLinea(publicado);
  const marcas = marcasDe(p);
  const claves = [...new Set(marcas.map((m) => m.k))];
  const clases = clasesDe(claves, opciones.marcas);
  const r = opciones.soloContexto ? null : alinearExacto(o, p, marcas, clases);
  if (r) return { extra: r, faltan: [], choques: [], igual: true, metodo: 'exacto' };
  if (opciones.soloExacto) return { extra: {}, faltan: claves, choques: [], igual: false, metodo: 'exacto' };

  // Por contexto: lo que rodea cada marca en el publicado, con las marcas VECINAS como comodines de su clase (así dos
  // marcas seguidas, p. ej. una lista de cantidades de ejemplo, se distinguen igual). Para buscar en el PUBLICADO, el
  // comodín de una vecina admite su marca o un valor de su clase.
  const comodin = (m, enPublicado) => {
    const valor = `(?:${clases[m.k].unidad}){1,${TOPE_VALOR}}?`;
    return enPublicado ? `(?:__SGM_DATO_\\d{2,3}__|${valor})` : valor;
  };
  /** El patrón del tramo [desde, hasta) del publicado (sin cortar marcas: si el borde cae en una, se recorta). */
  const patron = (desde, hasta, enPublicado = false) => {
    let src = '';
    let pos = desde;
    let fin = hasta;
    for (const m of marcas) {
      if (m.hasta <= desde || m.desde >= fin) continue;
      if (m.desde < desde) { pos = m.hasta; continue; }
      if (m.hasta > fin) { fin = m.desde; break; }
      src += escaparRe(p.slice(pos, m.desde)) + comodin(m, enPublicado);
      pos = m.hasta;
    }
    return src + escaparRe(p.slice(pos, Math.max(pos, fin)));
  };
  // (Con tope: un archivo armado para repetir el contexto no deja la pestaña colgada recorriendo el texto entero.)
  const hueco = `([\\s\\S]{0,${TOPE_VALOR * 8}}?)`;
  /** Lo que queda en el hueco en TODOS los lugares de `texto` con ese contexto, también los que se solapan (en una
   * lista repetitiva, el primero puede estar corrido). */
  const enTodos = (izq, der, texto) => {
    const re = new RegExp(izq + hueco + der, 'gu');
    const out = [];
    for (let x = re.exec(texto); x; x = re.exec(texto)) { out.push(x[1]); re.lastIndex = x.index + 1; }
    return out;
  };
  const hallados = new Map();
  marcas.forEach((m) => {
    const c = clases[m.k];
    const propia = marca(m.k);
    let lugares = [];
    // Primero se ubica el LUGAR: el contexto con cualquier cosa en medio (así, si ahí hay algo que no cabe en la clase,
    // no se toma por error el valor de otro bloque parecido). El contexto crece (60, 120, 240… hasta 1920 caracteres a
    // cada lado) hasta que es ÚNICO en el PUBLICADO (99 §240 r4): todos los lugares del publicado con ese contexto son
    // de ESTA marca. Se mide en el publicado, no en el original: si el original perdió el lugar de la marca, un contexto
    // que en el publicado también rodea a otra marca (los ejemplos «Ej. …» de Zona y Municipio, los bloques de Brigada y
    // Pruebas de APPLUS) caería en el lugar de la vecina y tomaría su valor en silencio. Recién entonces se busca en el
    // original (y, si ahí aparece en más de un lugar, sigue creciendo). Si no se puede hacer único, no adivina.
    for (let n = CONTEXTO; n <= CONTEXTO * 32; n *= 2) {
      const desde = Math.max(0, m.desde - n);
      const hasta = Math.min(p.length, m.hasta + n);
      const izq = patron(desde, m.desde);
      const der = patron(m.hasta, hasta);
      if (!izq || !der) { lugares = []; break; }            // sin contexto a los dos lados: no se usa esta aparición
      const crece = desde > 0 || hasta < p.length;
      const enPublicado = enTodos(patron(desde, m.desde, true), patron(m.hasta, hasta, true), p);
      const unico = enPublicado.length > 0 && enPublicado.every((v) => v === propia);
      if (!unico) { lugares = []; if (crece) continue; break; }
      lugares = enTodos(izq, der, o);
      if (lugares.length <= 1 || !crece) break;
    }
    // Después, el valor: solo si cabe en la clase de la marca (si no, esa marca queda sin valor).
    const hallazgos = lugares.filter((v) => v.length > 0 && c.re.test(v));
    if (!hallados.has(m.k)) hallados.set(m.k, new Set());
    if (hallazgos.length === lugares.length) hallazgos.forEach((v) => hallados.get(m.k).add(v));
  });
  const extra = {};
  const faltan = [];
  const choques = [];
  for (const k of claves) {
    const vs = hallados.get(k);
    if (!vs || vs.size === 0) faltan.push(k);
    else if (vs.size > 1) choques.push(k);
    else extra[k] = [...vs][0];
  }
  return { extra, faltan, choques, igual: false, metodo: 'contexto' };
}

/**
 * Los datos del PROGRAMA y de los ESTILOS de un generador (comparten la numeración de las marcas: un mismo valor puede
 * estar en los dos). `bloques`: {programa, estilos:[…]} del original; `publicado`: {programa, estilos, tabla} (tabla de
 * marcas.json, leída con leerTablaMarcas). Devuelve {extra, faltan, choques, programa:{igual, metodo}, estilos:{igual, metodo}}.
 */
export function extraerDatosGenerador(bloques, publicado) {
  const t = publicado.tabla;
  const p = extraerDatosPrograma(bloques.programa, publicado.programa, { marcas: t.programa.marcas });
  const est = typeof publicado.estilos === 'string'
    ? extraerDatosPrograma(unirEstilos(bloques.estilos), publicado.estilos, { marcas: t.estilos.marcas })
    : { extra: {}, faltan: [], choques: [], igual: false, metodo: 'exacto' };
  const extra = { ...p.extra };
  const choques = [...p.choques, ...est.choques];
  for (const [k, v] of Object.entries(est.extra)) {
    if (Object.prototype.hasOwnProperty.call(extra, k) && extra[k] !== v) choques.push(k);
    else extra[k] = v;
  }
  const faltan = [...new Set([...p.faltan, ...est.faltan])].filter((k) => !Object.prototype.hasOwnProperty.call(extra, k));
  return {
    extra, faltan, choques: [...new Set(choques)],
    programa: { igual: p.igual, metodo: p.metodo }, estilos: { igual: est.igual, metodo: est.metodo }
  };
}

// ── 5. La carga ──────────────────────────────────────────────────────────────────────────────────────────────────
/** SHA-256 en hexadecimal de un texto (UTF-8) o de bytes. */
export async function huellaSha256(entrada) {
  const bytes = typeof entrada === 'string' ? new TextEncoder().encode(entrada) : entrada;
  const d = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const ETIQUETAS = {
  catalogo: 'Catálogo de ítems y precios',
  ots: 'Transformadores y OT',
  tpts: 'Transformadores de puesta a tierra',
  subestacionesCatalogo: 'Subestaciones',
  templateB64: 'Plantilla Word del acta',
  templateBrigadaB64: 'Plantilla Word · Brigada',
  templatePruebasB64: 'Plantilla Word · Pruebas eléctricas',
  firmaBlancaBrigadaB64: 'Imagen en blanco para la firma · Brigada',
  firmaBlancaPruebasB64: 'Imagen en blanco para la firma · Pruebas',
  contrato: 'Datos del contrato',
  membrete: 'Membrete (imágenes del encabezado y del pie)',
  __extra: 'Datos que el programa trae escritos (privados y de actas anteriores)'
};

/** Una línea por clave de APP_DATA para la vista previa: [{clave, etiqueta, detalle}]. */
export function resumenDatos(appData) {
  return Object.keys(appData || {}).map((k) => {
    const v = appData[k];
    let detalle;
    if (Array.isArray(v)) detalle = `${v.length} registro${v.length === 1 ? '' : 's'}`;
    else if (typeof v === 'string') detalle = `${Math.max(1, Math.round(v.length / 1024))} KB`;
    else if (v && typeof v === 'object') { const n = Object.keys(v).length; detalle = `${n} dato${n === 1 ? '' : 's'}`; }
    else detalle = String(v);
    return { clave: k, etiqueta: ETIQUETAS[k] || k, detalle };
  });
}

/**
 * ¿La tabla de marcas (`tabla`, de leerTablaMarcas) es la de ESTE programa y ESTOS estilos? (su huella SHA-256). Si no,
 * el sitio se publicó a medias o el navegador guardó una copia vieja de uno de los archivos.
 */
export async function tablaCorresponde(tabla, programa, estilos) {
  if (!tabla || !tabla.programa || !tabla.estilos) return false;
  const [a, b] = await Promise.all([huellaSha256(String(programa)), huellaSha256(String(estilos))]);
  return a === tabla.programa.sha256 && b === tabla.estilos.sha256;
}
export const MSG_TABLA_DISTINTA = 'El programa publicado en SGM y su tabla de marcas no coinciden (el sitio se está actualizando o el navegador guardó una copia vieja). Recargue la página en unos minutos; si sigue igual, hay que volver a publicar el programa (pídaselo a Claude).';

/**
 * Todo lo que se guarda de una carga, o ErrorCarga con el motivo en palabras sencillas.
 * @param {object} e
 * @param {string} e.html            el texto del archivo
 * @param {string} e.nombre          su nombre
 * @param {Uint8Array} e.bytes       su contenido (para su tamaño y su huella)
 * @param {string} e.idElegido       el generador en cuya tarjeta se pulsó «Cargar datos»
 * @param {{programa:string, estilos:string, tabla:object}} e.publicado   lo publicado en SGM de ESE generador (con su
 *                                   tabla de marcas, leída con leerTablaMarcas)
 * @param {object} [e.publicados]    {id: {programa, tabla}} de los otros (para reconocer por programa)
 */
export async function prepararCarga(e) {
  const gen = generadorPorId(e.idElegido);
  if (!gen) throw new ErrorCarga('Generador desconocido.');
  if (!e.publicado || typeof e.publicado.programa !== 'string' || typeof e.publicado.estilos !== 'string' || !e.publicado.tabla) throw new ErrorCarga('No se pudo leer el programa publicado en SGM. Recargue la página.');
  if (!(await tablaCorresponde(e.publicado.tabla, e.publicado.programa, e.publicado.estilos))) throw new ErrorCarga(MSG_TABLA_DISTINTA);
  if (!(e.bytes instanceof Uint8Array) || e.bytes.length === 0) throw new ErrorCarga('El archivo está vacío.');
  if (e.bytes.length > TOPE_ARCHIVO_BYTES) throw new ErrorCarga('El archivo es demasiado grande para ser un generador de actas.');
  const b = extraerBloques(e.html);

  const rec = reconocerGenerador(b.programa, { ...(e.publicados || {}), [gen.id]: { programa: e.publicado.programa, tabla: e.publicado.tabla } });
  if (!rec) throw new ErrorCarga(`No se reconoce este archivo como ninguno de los 7 generadores. Elija el archivo original del generador de ${nombreGenerador(gen)}.`);
  if (rec.id !== gen.id) {
    throw new ErrorCarga(`Este archivo es el generador de ${nombreGenerador(generadorPorId(rec.id))}, no el de ${nombreGenerador(gen)}. Use «Cargar datos» en la tarjeta que corresponde.`);
  }

  const datos = leerBloqueDatos(b.datos);
  if (Object.prototype.hasOwnProperty.call(datos, '__extra')) throw new ErrorCarga('Los datos de este archivo traen un campo reservado de SGM («__extra»): parece cambiado a mano. Use el archivo original del generador.');
  const faltanClaves = gen.claves.filter((k) => !Object.prototype.hasOwnProperty.call(datos, k));
  if (faltanClaves.length) throw new ErrorCarga(`Al archivo le faltan datos que el generador necesita: ${faltanClaves.map((k) => ETIQUETAS[k] || k).join('; ')}. Use el archivo original completo.`);

  const ex = extraerDatosGenerador(b, e.publicado);
  if (ex.faltan.length || ex.choques.length) {
    const n = ex.faltan.length + ex.choques.length;
    throw new ErrorCarga(`El programa de su archivo cambió justo donde van ${n} dato(s) (marcas ${[...ex.faltan, ...ex.choques].join(', ')}), o trae ahí caracteres que no se aceptan en ese lugar, y así no se pueden leer. Si su archivo es el original sin cambios, primero hay que publicar en SGM el programa nuevo de este generador (pídaselo a Claude); después vuelva a cargar el archivo.`);
  }
  // Cada valor, con la clase de TODOS los lugares donde va su marca (programa y estilos comparten la numeración).
  const tm = e.publicado.tabla;
  const lugares = (k) => [...(tm.programa.marcas[k] || []), ...(tm.estilos.marcas[k] || [])];
  const malos = Object.entries(ex.extra).filter(([k, v]) => !valorSeguro(v, lugares(k))).map(([k]) => k);
  if (malos.length) throw new ErrorCarga(`Donde van datos (marcas ${malos.join(', ')}), el programa de su archivo trae caracteres que no se aceptan en ese lugar del programa. Use el archivo original sin cambios.`);
  // Lo que correrá en SGM con estos datos: el MISMO texto que el original cuando es igual.
  const igual = ex.programa.igual && restaurarPrograma(e.publicado.programa, ex.extra, tm.programa.marcas) === normalizarFinDeLinea(b.programa);
  const estilosIguales = ex.estilos.igual && restaurarPrograma(e.publicado.estilos, ex.extra, tm.estilos.marcas) === unirEstilos(b.estilos);

  const appData = { ...datos, __extra: ex.extra };
  const texto = JSON.stringify(appData);
  const bytesDatos = new TextEncoder().encode(texto).length;
  if (bytesDatos > TOPE_DATOS_BYTES) throw new ErrorCarga(`Los datos pesan ${Math.round(bytesDatos / 1024)} KB: el máximo es ${Math.round(TOPE_DATOS_BYTES / 1024)} KB.`);

  const avisos = [];
  if (!igual) avisos.push('El programa de este archivo es DISTINTO del publicado en SGM: tiene cambios de programa que hay que publicar en SGM (pídaselo a Claude). Puede guardar los datos ya; mientras no se publique el programa nuevo, el generador de SGM seguirá con el anterior y lo avisará al abrirse.');
  if (!estilosIguales) avisos.push('Los estilos (la apariencia) de este archivo son distintos de los publicados en SGM.');

  return {
    id: gen.id,
    generador: gen,
    reconocidoPor: rec.por,
    datosTexto: texto,
    huella: await huellaSha256(texto),
    bytes: bytesDatos,
    resumen: resumenDatos(appData),
    nExtra: Object.keys(ex.extra).length,
    archivo: { nombre: String(e.nombre || '').slice(0, 200) || 'generador.html', bytes: e.bytes.length, sha256: await huellaSha256(e.bytes) },
    programa: { sha256: await huellaSha256(normalizarFinDeLinea(b.programa)), igual, estilosIguales },
    avisos
  };
}

// ── 6. ¿El programa que corre HOY es el del archivo cargado? ──────────────────────────────────────────────────────────
/**
 * Compara el programa que correría hoy (el publicado, con los datos privados de la versión vigente puestos de vuelta)
 * con el del archivo cargado (su huella, guardada al cargar). No depende de lo que se anotó al cargar: si después se
 * publica el programa nuevo, el aviso se va solo; si se publica OTRO programa, aparece.
 * @param {string} programaPublicado  assets/facturacion/<id>/app.jsx tal como se sirve hoy
 * @param {{datos:string, programa?:{sha256:string}}} vigente  la versión vigente (de Firestore)
 * @param {object} marcas  {NN: [contexto…]} del programa (tabla.programa.marcas de su marcas.json)
 * @returns {Promise<{estado:'igual'|'distinto'|'faltan', programa?:string, mensaje?:string}>}
 *   igual: corre el programa del archivo · distinto: corre otro · faltan: no se puede armar (falta un dato privado o
 *   trae caracteres no permitidos; `mensaje` lo dice). Con 'igual' o 'distinto' devuelve también el programa armado.
 */
export async function estadoProgramaVigente(programaPublicado, vigente, marcas) {
  let extra = {};
  try { extra = (JSON.parse(vigente.datos) || {}).__extra || {}; } catch (_) { extra = {}; }
  let programa;
  try { programa = restaurarPrograma(programaPublicado, extra, marcas); } catch (e) {
    if (e && e.name === 'ErrorPrograma') return { estado: 'faltan', mensaje: e.message };
    throw e;
  }
  const sha = await huellaSha256(normalizarFinDeLinea(programa));
  const guardada = vigente.programa && vigente.programa.sha256;
  return { estado: sha === guardada ? 'igual' : 'distinto', programa };
}
