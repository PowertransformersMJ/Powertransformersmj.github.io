// Dobles para montar en Node la página REAL de Pruebas eléctricas (HTML + shell + paneles):
// un DOM mínimo y la capa de datos en memoria. Nada sale a la red ni toca Firestore.
// Con `abrirPagina({ nube: true })` la capa de datos es la REAL y lo que está en memoria es
// Firebase: así se ven las pérdidas de datos al guardar. Los usan
// pruebas_electricas_pagina.test.js y pruebas_electricas_subida.test.js (99 §285).
import fs from 'node:fs';
import { register } from 'node:module';

/* ─── Capa de datos en memoria ───────────────────────────────── */

const DATOS = `
  const g = globalThis.__datosPE;
  export const isReady = () => true;
  export const suscribirUnidades = (f) => { g.unidades = f; return () => {}; };
  export const suscribirInformes = (id, f) => { g.informes = f; g.unidad = id; return () => {}; };
  export const cargarBloques = (u, i) => g.bloques(u, i);
  export const narrarTendencia = (...a) => g.narrar(...a);
  export const actualizarInforme = async (...a) => { g.guardados.push(a); };
  export const listarInformes = async () => [];
  const no = async () => { throw new Error('esta prueba no escribe'); };
  export { no as guardarUnidad, no as crearInforme, no as subirPDF, no as eliminarInforme, no as eliminarUnidad,
    no as extraerConIA, no as guardarBloques, no as eliminarPDF, no as descargarBlobInforme };`;
const PDF = `export const cargarPdfJs = async () => ({}); export const PDFJS_CMAP_URL = '', PDFJS_FONTS_URL = '', PDFJS_OPCIONES_SEGURAS = {};`;
// El PDF de mentira ya trae su texto; Firebase vive en `globalThis.__nubePE`.
const PDF_TEXTO = `export const cargarPdfJs = async () => ({ getDocument: ({ data }) => ({ promise: Promise.resolve({ numPages: 1, getPage: async () => ({ getTextContent: async () => ({ items: [{ str: data.texto || '' }] }) }) }) }) }); export const PDFJS_CMAP_URL = '', PDFJS_FONTS_URL = '', PDFJS_OPCIONES_SEGURAS = {};`;
const INICIO = `const db = { ruta: '' }; export const isFirebaseConfigured = true; export const getDbSafe = () => db; export const getStorageSafe = () => ({}); export const getFunctionsSafe = async () => ({});`;
const SDK = `
  const g = globalThis.__nubePE, copia = (v) => (v === undefined ? undefined : structuredClone(v)), esp = (ms) => new Promise((r) => setTimeout(r, ms));
  export const collection = (b, ...p) => ({ ruta: [b.ruta, ...p].filter(Boolean).join('/') });
  export const doc = (b, ...p) => ({ ruta: [b.ruta, ...p].filter(Boolean).join('/'), get id() { return this.ruta.split('/').pop(); } });
  export const query = (c) => c, orderBy = () => ({}), limit = () => ({}), serverTimestamp = () => 'HORA';
  const hijos = (c) => [...g.docs].filter(([r]) => r.startsWith(c.ruta + '/') && !r.slice(c.ruta.length + 1).includes('/')).map(([r, d]) => ({ id: r.split('/').pop(), ref: { ruta: r }, data: () => copia(d) }));
  const avisar = (ruta) => { const c = ruta.split('/').slice(0, -1).join('/'); g.subs.filter((s) => s.ruta === c).forEach((s) => queueMicrotask(() => s.f({ docs: hijos(s) }))); };
  // Como el SDK: lo escrito se ve al instante y la promesa se cumple cuando responde el servidor.
  // «falla(operación, ruta)» imita un rechazo del servidor.
  const rechaza = (op, ruta) => { if (g.falla && g.falla(op, ruta)) throw new Error('sin red'); };
  const escribir = async (r, d) => { rechaza('escribir', r); g.docs.set(r, copia(d)); avisar(r); await esp(g.escribir); };
  export const setDoc = (r, d, o = {}) => escribir(r.ruta, o.merge ? { ...g.docs.get(r.ruta), ...d } : d);
  export const updateDoc = (r, d) => escribir(r.ruta, { ...g.docs.get(r.ruta), ...d });
  export const addDoc = async (c, d) => { const r = doc(c, 'inf' + (++g.n)); await escribir(r.ruta, d); return r; };
  export const deleteDoc = async (r) => { rechaza('borrar', r.ruta); g.docs.delete(r.ruta); avisar(r.ruta); await esp(g.escribir); };
  export const getDoc = async (r) => { await esp(g.leer); rechaza('leer', r.ruta); const d = copia(g.docs.get(r.ruta)); return { id: r.ruta.split('/').pop(), exists: () => !!d, data: () => d }; };
  export const getDocs = async (c) => { await esp(g.leer); return { docs: hijos(c) }; };
  export const onSnapshot = (c, f) => { const s = { ruta: c.ruta, f }; g.subs.push(s); esp(g.leer).then(() => { if (g.subs.includes(s)) f({ docs: hijos(c) }); }); return () => { g.subs = g.subs.filter((x) => x !== s); }; };
  export const ref = (_, ruta) => ({ ruta });
  export const uploadBytesResumable = (r, archivo) => { g.archivos.set(r.ruta, archivo.marca); return { snapshot: { ref: r }, on: (_e, _p, _err, fin) => esp(g.escribir).then(fin) }; };
  export const getDownloadURL = async (r) => 'http://ejemplo.test/' + r.ruta;
  export const deleteObject = async (r) => { if (!g.archivos.delete(r.ruta)) throw new Error('object-not-found'); };
  export const listAll = async () => ({ items: [] }), getBlob = async () => null;
  export const httpsCallable = () => async (p) => ({ data: await g.ia(p) });`;
const GANCHOS = (nube) => `
  export async function resolve(esp, ctx, next) {
    if (${nube} && esp.startsWith('https://www.gstatic.com/firebasejs/')) return { url: 'nube-pe:sdk', shortCircuit: true, format: 'module' };
    return next(esp, ctx);
  }
  export async function load(url, ctx, next) {
    const dar = (source) => ({ format: 'module', shortCircuit: true, source });
    if (url === 'nube-pe:sdk') return dar(${JSON.stringify(SDK)});
    if (${nube} && url.split('?')[0].endsWith('/assets/js/firebase-init.js')) return dar(${JSON.stringify(INICIO)});
    if (${nube} && url.split('?')[0].endsWith('/assets/js/pdfjs-loader.js')) return dar(${JSON.stringify(PDF_TEXTO)});
    return cargar(url, ctx, next);
  }
  async function cargar(url, ctx, next) {
    const limpia = url.split('?')[0];
    if (!${nube} && limpia.endsWith('/assets/js/data/pruebas_electricas.js')) return { format: 'module', shortCircuit: true, source: ${JSON.stringify(DATOS)} };
    if (limpia.endsWith('/assets/js/pdfjs-loader.js')) return { format: 'module', shortCircuit: true, source: ${JSON.stringify(PDF)} };
    return next(url, limpia.startsWith('file:') && limpia.includes('/assets/js/') && limpia.endsWith('.js') ? { ...ctx, format: 'module' } : ctx);
  }`;

/* ─── DOM mínimo ─────────────────────────────────────────────── */

const VACIOS = new Set(['br', 'img', 'input', 'hr', 'meta', 'link']);
const decodifica = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, '\u00a0').replace(/&amp;/g, '&');
const codifica = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const aDato = (k) => 'data-' + k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());

class Nodo {
  constructor() { this.childNodes = []; this.parentNode = null; }
  get firstChild() { return this.childNodes[0] || null; }
  get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
  soltar(n) { if (n.parentNode) { const l = n.parentNode.childNodes; l.splice(l.indexOf(n), 1); n.parentNode = null; } }
  appendChild(n) { return this.insertBefore(n, null); }
  insertBefore(n, ref) {
    if (n.nodeType === 11) { [...n.childNodes].forEach((c) => this.insertBefore(c, ref)); return n; }
    this.soltar(n);
    const i = ref ? this.childNodes.indexOf(ref) : this.childNodes.length;
    if (i < 0) throw new Error('insertBefore: la referencia no es hija');
    this.childNodes.splice(i, 0, n); n.parentNode = this;
    return n;
  }
  append(...a) { a.forEach((n) => this.appendChild(typeof n === 'string' ? new Texto(n) : n)); }
  removeChild(n) { this.soltar(n); return n; }
  remove() { this.soltar(this); }
  contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  vaciar() { this.childNodes.forEach((c) => { c.parentNode = null; }); this.childNodes = []; }
  get textContent() { return this.childNodes.map((c) => c.textContent).join(''); }
  set textContent(v) { this.vaciar(); if (v != null && String(v) !== '') this.appendChild(new Texto(String(v))); }
  querySelectorAll(selector) {
    const cadenas = selector.split(',').map((s) => s.trim().split(/\s+/)), salida = [];
    const recorre = (n) => n.children.forEach((c) => { if (cadenas.some((g) => cumpleCadena(c, g))) salida.push(c); recorre(c); });
    recorre(this);
    return salida;
  }
  querySelector(s) { return this.querySelectorAll(s)[0] || null; }
}
class Texto extends Nodo {
  constructor(t) { super(); this.nodeType = 3; this.t = t; }
  get textContent() { return this.t; }
  set textContent(v) { this.t = String(v); }
  get outerHTML() { return codifica(this.t); }
}
class Fragmento extends Nodo { constructor() { super(); this.nodeType = 11; } }

function cumple(el, selector) {
  const partes = [...selector.matchAll(/([a-zA-Z][\w-]*)|\.([\w-]+)|#([\w-]+)|\[([\w-]+)(?:="([^"]*)")?\]|:([\w-]+)/g)];
  return partes.every(([, etiqueta, clase, id, atributo, valor, pseudo]) => {
    if (etiqueta) return el.tagName.toLowerCase() === etiqueta.toLowerCase();
    if (clase) return el.classList.contains(clase);
    if (id) return el.id === id;
    if (atributo) return valor === undefined ? el.hasAttribute(atributo) : el.getAttribute(atributo) === valor;
    return pseudo === 'checked' ? !!el.checked : false;
  });
}
function cumpleCadena(el, g) {
  if (!cumple(el, g[g.length - 1])) return false;
  let i = g.length - 2;
  for (let p = el.parentNode; i >= 0; p = p.parentNode) {
    if (!p || p.nodeType !== 1) return false;
    if (cumple(p, g[i])) i--;
  }
  return true;
}

class Elemento extends Nodo {
  constructor(tag) {
    super();
    this.nodeType = 1; this.tagName = tag; this.atributos = new Map(); this.oyentes = {};
    const yo = this, clases = () => (yo.getAttribute('class') || '').split(/\s+/).filter(Boolean);
    this.style = { cssText: '', setProperty(k, v) { this[k] = v; } };
    this.dataset = new Proxy({}, {
      get: (_, k) => (typeof k === 'string' && yo.hasAttribute(aDato(k)) ? yo.getAttribute(aDato(k)) : undefined),
      set: (_, k, v) => { yo.setAttribute(aDato(k), v); return true; }
    });
    this.classList = {
      contains: (c) => clases().includes(c),
      add: (...c) => { yo.className = [...new Set([...clases(), ...c])].join(' '); },
      remove: (...c) => { yo.className = clases().filter((x) => !c.includes(x)).join(' '); },
      toggle: (c, forzar) => { const poner = forzar === undefined ? !clases().includes(c) : !!forzar; yo.classList[poner ? 'add' : 'remove'](c); return poner; }
    };
  }
  get className() { return this.getAttribute('class') || ''; }
  set className(v) { this.setAttribute('class', v); }
  get id() { return this.getAttribute('id') || ''; }
  set id(v) { this.setAttribute('id', v); }
  get hidden() { return this.atributos.has('hidden'); }
  set hidden(v) { if (v) this.atributos.set('hidden', ''); else this.atributos.delete('hidden'); }
  setAttribute(k, v) { this.atributos.set(k, String(v)); }
  getAttribute(k) { return this.atributos.has(k) ? this.atributos.get(k) : null; }
  hasAttribute(k) { return this.atributos.has(k); }
  removeAttribute(k) { this.atributos.delete(k); }
  addEventListener(t, f) { (this.oyentes[t] ||= []).push(f); }
  click() {
    if (this.disabled) return;
    const e = { target: this, preventDefault() {}, stopPropagation() {} };
    for (let x = this; x; x = x.parentNode) { ((x.oyentes || {}).click || []).forEach((f) => f(e)); if (x.onclick) x.onclick(e); }
  }
  closest(s) { for (let x = this; x && x.nodeType === 1; x = x.parentNode) if (cumple(x, s)) return x; return null; }
  scrollIntoView() {}
  get outerHTML() {
    const a = [...this.atributos].map(([k, v]) => ` ${k}="${codifica(v).replace(/"/g, '&quot;')}"`).join('');
    return `<${this.tagName}${a}>${this.innerHTML}</${this.tagName}>`;
  }
  get innerHTML() { return this.childNodes.map((c) => c.outerHTML).join(''); }
  set innerHTML(h) { this.vaciar(); leer(String(h), this); }
  insertAdjacentHTML(donde, h) {
    if (donde !== 'beforeend') throw new Error('insertAdjacentHTML: ' + donde);
    const f = new Fragmento(); leer(h, f); this.appendChild(f);
  }
}

function leer(html, raiz) {
  const pila = [raiz];
  const re = /<!--[\s\S]*?-->|<!DOCTYPE[^>]*>|<\/([\w-]+)\s*>|<([\w-]+)((?:\s+[\w:@-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+|<)/gi;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    const [, cierre, abre, atributos, solo, texto] = m, tope = pila[pila.length - 1];
    if (cierre) {
      const i = pila.findLastIndex((e, k) => k > 0 && e.tagName.toLowerCase() === cierre.toLowerCase());
      if (i > 0) pila.length = i;
    } else if (abre) {
      const e = new Elemento(abre);
      for (const a of (atributos || '').matchAll(/([\w:@-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) e.setAttribute(a[1], decodifica(a[2] ?? a[3] ?? a[4] ?? ''));
      tope.appendChild(e);
      if (!solo && !VACIOS.has(abre.toLowerCase())) {
        pila.push(e);
        if (/^(script|style)$/i.test(abre)) { const fin = html.indexOf('</' + abre, re.lastIndex); if (fin > 0) re.lastIndex = fin; }
      }
    } else if (texto) tope.appendChild(new Texto(decodifica(texto)));
  }
}

/* ─── La página ──────────────────────────────────────────────── */

const BLOQUE = new Set(['div', 'p', 'tr', 'li', 'h2', 'h3', 'h4', 'section', 'details', 'summary', 'table', 'article']);
/** Texto visible, con un renglón por bloque y « | » entre celdas. */
export function texto(n) {
  const t = (x) => (x.nodeType === 3 ? x.t : (BLOQUE.has(x.tagName) ? '\n' : /^t[dh]$/.test(x.tagName) ? ' | ' : ' ') + x.childNodes.map(t).join(''));
  return n ? t(n).replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim() : '';
}
export const espera = (ms = 20) => new Promise((r) => setTimeout(r, ms));

/** Monta la página de pruebas eléctricas y devuelve cómo manejarla. */
export async function abrirPagina({ nube = false } = {}) {
  register('data:text/javascript,' + encodeURIComponent(GANCHOS(nube)));
  const html = new Elemento('html'), doc = new Nodo();
  Object.assign(doc, {
    nodeType: 9, readyState: 'complete', documentElement: html, oyentes: {},
    createElement: (t) => new Elemento(t), createElementNS: (_, t) => new Elemento(t),
    createDocumentFragment: () => new Fragmento(), createTextNode: (t) => new Texto(t),
    addEventListener(t, f) { (doc.oyentes[t] ||= []).push(f); }, removeEventListener() {},
    getElementById: (id) => doc.querySelectorAll('[id]').find((e) => e.getAttribute('id') === id) || null
  });
  Object.defineProperty(doc, 'body', { get: () => doc.querySelector('body') });
  const pagina = fs.readFileSync(new URL('../pages/pruebas-electricas.html', import.meta.url), 'utf8');
  html.innerHTML = pagina.replace(/^[\s\S]*?<html[^>]*>/i, '').replace(/<\/html>[\s\S]*$/i, '');
  doc.appendChild(html);

  const datos = { guardados: [], bloques: async () => null, narrar: async () => ({ narrativa: '' }) };
  const enNube = { docs: new Map(), archivos: new Map(), subs: [], n: 0, leer: 5, escribir: 5, ia: null };
  Object.assign(globalThis, {
    __nubePE: enNube,
    window: globalThis, document: doc, __datosPE: datos, addEventListener() {}, confirm: () => true,
    __sgmSession: { role: 'admin', profile: { rol: 'admin' } }
  });
  await import('../assets/js/pruebas-electricas-shell.js');
  const $ = (id) => doc.getElementById(id);
  return {
    doc, datos, $, nube: enNube,
    /** Sube PDF a una serie por «Cargar informe», como lo haría la persona. */
    async subir(serie, archivos, { decision = null, ms = 500 } = {}) {
      $('serieInput').value = serie;
      globalThis.openUpload(); $('serIn').value = serie; $('mNext1').click(); await espera(60 + enNube.escribir * 2);
      $('fileIn').files = archivos.map((a) => ({ name: a.nombre, type: 'application/pdf', size: 1000, marca: a.marca, arrayBuffer: async () => ({ texto: a.texto }) }));
      $('fileIn').onchange(); await espera(60);
      $('mNext2').click(); $('chk').onchange({ target: { checked: true } }); $('mStore').disabled = false; $('mStore').click();
      await espera(100 + enNube.escribir * 8);
      if (decision) doc.querySelector(`[data-ups="${decision}"]`).click();
      await espera(ms);
    },
    async abrirUnidad(i = 0) { doc.querySelectorAll('.pe-book[data-serie]')[i].click(); await espera(); },
    async llegan(informes, ms = 150) { datos.informes(structuredClone(informes)); await espera(ms); }
  };
}
