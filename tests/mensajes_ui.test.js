// Mensajes (chat directo de SGM, `99 §266`) · PANTALLA con el doble de DOM (tests/odt_afinia_ui_dobles.js) y los
// dobles de Firestore y Storage del chat (tests/mensajes_dobles.js), sin navegador: el arranque (franja de vista previa,
// acuerdo en dos pasos), la lista (vacía de verdad vs. sin conexión, «Nuevo», resumen), «Nueva conversación» del admin,
// la conversación (burbujas, nombre, fecha y hora, «Visto», «Ver mensajes anteriores» sin perder ninguno, «Enviando…» y
// «Pendiente»), el envío (aviso de cédula en la página, errores en llano, barra de progreso, «No cierre…» + Wake Lock,
// «Reintentar» con los mismos ids), marcar leído, los adjuntos (miniatura con IntersectionObserver y una sola bajada,
// imagen completa, video con salida a «Descargar», descargas como application/octet-stream, nada sin tipo validado por
// sus BYTES pasa por createObjectURL), pagehide/pageshow, el ancla #c= y el contador de la campana (fase 2).
// Además: ninguna vista deja restos «null» pintados y lo escondido con `hidden` no fija `display` en mensajes.css.
// Y los arreglos de la revisión: la caja fija compacta (pantalla-1), envíos y borrador que sobreviven a cerrar la vista
// (pantalla-2/7), fallidos en lista (datos-1), «Reintentar» solo si la caja coincide (pantalla-3), abrir que falla vuelve
// a la lista (pantalla-4), la página se desplaza al abrir y «Visto» con foco y final a la vista (pantalla-5/10), filas que
// no se reinsertan y foco que se conserva (pantalla-6), «Cancelar envío» y «Esperando conexión…» (pantalla-8), visor
// (pantalla-9), avisos en «pendiente» (datos-3), archivo agregado después (reglas-1), caché y ventana sin hueco (datos-2).
// Datos INVENTADOS (repo público).
import { test, describe, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { crearDomFalso } from './odt_afinia_ui_dobles.js';
import {
  MARCA_TS, MUESTRAS, SESIONES, archivoDe, crearFirestoreChat, crearStorageChat, esperarAvisos, jpeg
} from './mensajes_dobles.js';
import { crearRepositorioMensajes } from '../assets/js/data/mensajes.js';
import { documentoConversacion, documentoMensaje, ErrorChat, idAcuerdo } from '../assets/js/domain/mensajes.js';
import { ESCUDO_MS } from '../assets/js/ui/mensajes/conversacion.js';
import {
  ACUERDO_CHAT, AVISO_FIJO, TEXTOS_CHAT, ROTULO_BORRADOR_CHAT, fechaHoraLarga, textoArchivoAgregadoDespues
} from '../assets/js/domain/mensajes_textos.js';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CSS = readFileSync(resolve(RAIZ, 'assets/css/mensajes.css'), 'utf8');

// ── Entorno: DOM falso (+ lo mínimo que usa la pantalla), window falsa y URL.createObjectURL espiado ──
/** ¿`a` contiene a `b` (o es `b`)? */
const contiene = (a, b) => { for (let n = b; n; n = n.parentNode) if (n === a) return true; return false; };
/**
 * Lo que el DOM falso de tests/odt_afinia_ui_dobles.js no trae y la pantalla usa: insertBefore, nextSibling, focus
 * (document.activeElement) y scrollIntoView. Como el navegador, SACAR del documento un nodo que tiene el foco (o lo
 * contiene) se lo quita: el foco cae en <body>. Cada nodo sacado queda en document.quitados (para ver si se reinsertó).
 * Solo se extiende el prototipo en ESTE proceso de prueba (node --test corre cada archivo aparte).
 */
function extenderProto(d) {
  const proto = Object.getPrototypeOf(d.body);
  if (proto.__msjExtendido) return;
  Object.defineProperty(proto, '__msjExtendido', { value: true });
  const quitarOriginal = proto.removeChild;
  proto.removeChild = function (c) {
    const doc = globalThis.document;
    if (doc && Array.isArray(doc.quitados)) doc.quitados.push(c);
    if (doc && doc.activeElement && contiene(c, doc.activeElement)) doc.activeElement = doc.body;
    return quitarOriginal.call(this, c);
  };
  proto.insertBefore = function (c, ref) {
    if (ref == null) return this.appendChild(c);
    if (c.parentNode) c.parentNode.removeChild(c);
    const i = this.childNodes.indexOf(ref);
    if (i < 0) throw new Error('insertBefore: la referencia no es hija');
    c.parentNode = this;
    this.childNodes.splice(i, 0, c);
    return c;
  };
  Object.defineProperty(proto, 'nextSibling', {
    get() { const p = this.parentNode; if (!p) return null; return p.childNodes[p.childNodes.indexOf(this) + 1] || null; }
  });
  proto.focus = function () { if (globalThis.document) globalThis.document.activeElement = this; };
  proto.scrollIntoView = function (op) { if (globalThis.document) globalThis.document.desplazados.push({ el: this, op }); };
  // Medidas de mentira por clase (document.medidas = {'msj-hilo': {scrollHeight, clientHeight}}).
  const medida = (el, k) => { const m = globalThis.document && globalThis.document.medidas; const x = m && m[String(el.className)]; return x && x[k] != null ? x[k] : 0; };
  Object.defineProperty(proto, 'scrollHeight', { get() { return medida(this, 'scrollHeight'); } });
  Object.defineProperty(proto, 'clientHeight', { get() { return medida(this, 'clientHeight'); } });
}
function domExtendido() {
  const d = crearDomFalso();
  extenderProto(d);
  const crear = d.createElement;
  const anclas = [];
  d.createElement = (t) => {
    const el = crear(t);
    if (String(t).toLowerCase() === 'a') el.click = () => anclas.push({ href: el.href, download: el.download });
    return el;
  };
  d.anclas = anclas;
  d.quitados = [];
  d.desplazados = [];
  d.medidas = {};
  d.activeElement = d.body;
  const esc = {};
  d.addEventListener = (tipo, fn) => { (esc[tipo] = esc[tipo] || []).push(fn); };
  d.removeEventListener = (tipo, fn) => { esc[tipo] = (esc[tipo] || []).filter((x) => x !== fn); };
  d.dispararEn = async (tipo, extra = {}) => { for (const fn of [...(esc[tipo] || [])]) await fn({ type: tipo, ...extra }); };
  d.visibilityState = 'visible';
  return d;
}
/** Una tecla en el documento (keydown), con preventDefault. */
const tecla = (key, extra = {}) => document.dispararEn('keydown', { key, preventDefault() {}, ...extra });
const urlsCreadas = [];   // {url, blob}
const urlsSoltadas = [];
let guardado;
before(() => {
  guardado = {
    document: globalThis.document, window: globalThis.window,
    crear: URL.createObjectURL, soltar: URL.revokeObjectURL, IO: globalThis.IntersectionObserver
  };
  let n = 0;
  URL.createObjectURL = (blob) => { const url = 'blob:prueba/' + (++n); urlsCreadas.push({ url, blob }); return url; };
  URL.revokeObjectURL = (url) => { urlsSoltadas.push(url); };
});
after(() => {
  for (const [k, v] of [['document', guardado.document], ['window', guardado.window], ['IntersectionObserver', guardado.IO]]) {
    if (v === undefined) delete globalThis[k]; else globalThis[k] = v;
  }
  URL.createObjectURL = guardado.crear;
  URL.revokeObjectURL = guardado.soltar;
});
beforeEach(() => { globalThis.document = domExtendido(); urlsCreadas.length = 0; urlsSoltadas.length = 0; });
afterEach(() => { delete globalThis.window; });

const { montarMensajes, convDelAncla, TEXTOS_APP } = await import('../assets/js/ui/mensajes/app.js');
const { urlValidada, descargarComoArchivo, TIPOS_EN_LINEA, TIPO_DESCARGA, TEXTOS_ADJUNTOS } = await import('../assets/js/ui/mensajes/adjuntos.js');
const { resumenLista } = await import('../assets/js/ui/mensajes/lista.js');
const { contarPendientes, pintarCampana, textoCampana } = await import('../assets/js/ui/mensajes/aviso-campana.js');
const { TEXTOS_CONVERSACION, ENVIO_RAPIDO_MS } = await import('../assets/js/ui/mensajes/conversacion.js');
const { TEXTOS_ENVIOS } = await import('../assets/js/ui/mensajes/envios.js');

const A = SESIONES.admin.uid;
const T = SESIONES.tecnico.uid;
const C = A + '__' + T;
const RUTA_C = 'chat_conv/' + C;
const MB = 1024 * 1024;
const idMsg = (i) => 'm' + String(i).padStart(19, '0');
const idArch = (c) => c.repeat(20);

// ── Ayudas para mirar el DOM ───────────────────────────────────────────────────
const caja = () => document.createElement('div');
const todos = (el) => el.todos();
const porClase = (el, c) => el.querySelectorAll('.' + c);
const botones = (el) => todos(el).filter((x) => x.tagName === 'BUTTON');
const boton = (el, texto) => botones(el).find((b) => b.textContent.includes(texto));
/** ¿Se ve? (ni él ni ningún ancestro tiene `hidden`). */
const visible = (el) => { for (let n = el; n; n = n.parentNode) if (n.hidden) return false; return true; };
const textoVisible = (el) => {
  const partes = [];
  (function r(n) { if (n.nodeType === 1 && n.hidden) return; if (n.nodeType === 3) { partes.push(n.textContent); return; } (n.childNodes || []).forEach(r); })(el);
  return partes.join(' ');
};
function sinRestos(el) {
  const restos = [];
  (function recorrer(n) {
    if (n.childNodes && n.childNodes.length) { n.childNodes.forEach(recorrer); return; }
    if (['null', 'undefined', 'false', 'NaN', '[object Object]'].includes(String(n.textContent).trim())) restos.push(n.textContent);
  })(el);
  assert.deepEqual(restos, [], 'quedó un resto pintado como texto: ' + restos.join(', '));
}
// Las clases que FIJAN display en mensajes.css (en cualquier regla donde aparezcan): lo escondido con hidden no las lleva.
const CSS_SIN = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
const CLASES_CON_DISPLAY = new Set([...CSS_SIN.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .filter((m) => /(^|;|\s)display\s*:/.test(m[2])).flatMap((m) => [...m[1].matchAll(/\.([\w-]+)/g)].map((x) => x[1])));
function escondidoSinDisplay(el) {
  const malos = todos(el).filter((x) => x.hidden && String(x.className).split(/\s+/).some((c) => CLASES_CON_DISPLAY.has(c)));
  assert.deepEqual(malos.map((x) => x.className), [], 'se esconde con hidden algo cuya clase fija display (no se escondería en el navegador)');
}
function revisarVista(el) { sinRestos(el); escondidoSinDisplay(el); }
async function hasta(cond, ms = 2000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('no se cumplió a tiempo');
    await new Promise((r) => setTimeout(r, 2));
  }
}

// ── Montaje ────────────────────────────────────────────────────────────────────
function ventanaFalsa(s, hash = '') {
  const esc = {};
  const pila = [];   // entradas agregadas con pushState (misma dirección): «atrás» las saca con popstate
  const w = {
    __sgmSession: { user: { uid: s.uid }, profile: { nombre: s.nombre, rol: s.rol, activo: true }, role: s.rol },
    location: { hash, pathname: '/pages/mensajes.html', search: '' },
    pasos: [],
    history: {
      pushState: (e) => { w.pasos.push('empujar'); pila.push(e); },
      replaceState: (_e, _t, url) => { w.pasos.push('reemplazar'); const i = String(url).indexOf('#'); w.location.hash = i < 0 ? '' : String(url).slice(i); },
      back: () => {
        w.pasos.push('atras');
        if (pila.length) { pila.pop(); queueMicrotask(() => w.disparar('popstate')); return; }
        w.location.hash = ''; queueMicrotask(() => w.disparar('hashchange'));
      }
    },
    addEventListener: (t, fn) => { (esc[t] = esc[t] || []).push(fn); },
    removeEventListener: (t, fn) => { esc[t] = (esc[t] || []).filter((x) => x !== fn); },
    disparar: async (t, extra = {}) => { for (const fn of [...(esc[t] || [])]) await fn({ type: t, ...extra }); }
  };
  return w;
}
/** Redibujo de mentira (el real usa createImageBitmap y un lienzo, que Node no tiene). */
const prepararFalso = async (archivo, p) => ({
  foto: p.soloMini ? null : new Blob([jpeg({ largo: 2000 })], { type: 'image/jpeg' }),
  mini: new Blob([jpeg({ largo: 300 })], { type: 'image/jpeg' })
});
function repoDe(base, alm, s, extra = {}) {
  return crearRepositorioMensajes({
    sdk: base.F, db: base.db, sdkStorage: alm.S, storage: alm.storage, sesion: () => s,
    tiempoLoteMs: 300, esperar: async () => {}, prepararImagen: prepararFalso, ...extra
  });
}
function sembrarAcuerdo(base, uid) {
  base.poner('chat_acuerdos/' + idAcuerdo(uid), { version: ACUERDO_CHAT.version, texto: ACUERDO_CHAT.texto, en: MARCA_TS });
}
function sembrarConv(base, { ultimo = null, pendientePara = null, leido = {} } = {}) {
  const d = documentoConversacion({ yo: SESIONES.admin, otro: SESIONES.tecnico, ts: MARCA_TS });
  base.poner(RUTA_C, { ...d, ultimo, pendientePara, leido });
}
/** Un mensaje sembrado (como si ya hubiera entrado su lote) y la conversación al día. */
function sembrarMensaje(base, i, { de = SESIONES.admin, texto = 'Mensaje ' + i, adjuntos = [], leidoOtro = false } = {}) {
  const id = typeof i === 'string' ? i : idMsg(i);
  base.poner(RUTA_C + '/mensajes/' + id, documentoMensaje({ yo: de, texto, adjuntos, ts: MARCA_TS }));
  const otro = de.uid === A ? T : A;
  const previo = base.leer(RUTA_C) || {};
  const leido = { ...(previo.leido || {}), [de.uid]: { msgId: id, en: MARCA_TS } };
  if (leidoOtro) leido[otro] = { msgId: id, en: MARCA_TS };
  const d = documentoConversacion({ yo: SESIONES.admin, otro: SESIONES.tecnico, ts: MARCA_TS });
  base.poner(RUTA_C, { ...d, ultimo: { msgId: id, por: de.uid, resumen: texto.length <= 120 ? texto : '', en: MARCA_TS }, pendientePara: leidoOtro ? null : otro, leido });
  return id;
}
/**
 * posicionCaja: si se da, la ventana falsa trae getComputedStyle y la caja para escribir (.msj-composer) tiene esa
 * `position` ('sticky' = celular, caja fija; 'static' = computador). Sin él, no hay getComputedStyle.
 */
async function montarApp({ como = 'admin', base = crearFirestoreChat(), alm = crearStorageChat(), acuerdo = true, hash = '', wakeLock = null, crearObservador, repoExtra, envolverRepo, posicionCaja, embebida, visible } = {}) {
  const s = SESIONES[como];
  if (acuerdo) sembrarAcuerdo(base, s.uid);
  const real = repoDe(base, alm, s, repoExtra);
  const repo = typeof envolverRepo === 'function' ? envolverRepo(real) : real;
  const w = ventanaFalsa(s, hash);
  if (posicionCaja) w.getComputedStyle = (el) => ({ position: String(el.className).split(/\s+/).includes('msj-composer') ? posicionCaja : 'static' });
  // visible: el <iframe> de la ventana de abajo a la derecha (99 §269) con su data-msj-visible ('1' abierta, '0' cerrada).
  if (visible !== undefined) w.frameElement = { dataset: { msjVisible: visible } };
  globalThis.window = w;
  const raiz = caja(); const franja = caja();
  const ctl = await montarMensajes(raiz, embebida ? { embebida, repo, ventana: w, wakeLock, crearObservador } : { franja, repo, ventana: w, wakeLock, crearObservador });
  await esperarAvisos(); await esperarAvisos();
  return { base, alm, repo, raiz, franja, ctl, w, s };
}
const composer = (raiz) => porClase(raiz, 'msj-composer')[0];
const cajaTexto = (raiz) => todos(raiz).find((x) => x.tagName === 'TEXTAREA');
const entradas = (raiz) => todos(raiz).filter((x) => x.tagName === 'INPUT' && x.type === 'file');
const burbujasDe = (raiz) => porClase(raiz, 'msj-burbuja');
const lotesMensaje = (base) => base.lotes.filter((l) => l.ops.some((o) => o.tipo === 'set' && o.ruta.includes('/mensajes/')));
async function escribirYEnviar(raiz, texto) {
  cajaTexto(raiz).value = texto;
  await boton(raiz, TEXTOS_CHAT.enviar).disparar('click');
  await esperarAvisos(); await esperarAvisos();
}

// ═════════════════════════════════════════════════════════════════════════════
describe('arranque: franja, sesión y acuerdo de uso', () => {
  test('sin acuerdo: franja vacía (publicada, 99 §269), el texto aprobado (sin rótulo de borrador) y «Acepto» en DOS pasos', async () => {
    const base = crearFirestoreChat(); const alm = crearStorageChat();
    const s = SESIONES.tecnico;
    const repo = repoDe(base, alm, s);
    const w = ventanaFalsa(s); globalThis.window = w;
    const raiz = caja(); const franja = caja();
    franja.appendChild(document.createTextNode('resto de antes'));
    const p = montarMensajes(raiz, { franja, repo, ventana: w });
    await hasta(() => boton(raiz, TEXTOS_CHAT.acepto));
    assert.equal(franja.textContent, '', 'publicada: sin «VISTA PREVIA · sin menú» (la franja se vacía)');
    assert.match(raiz.textContent, new RegExp(ACUERDO_CHAT.titulo));
    assert.ok(!raiz.textContent.includes(ROTULO_BORRADOR_CHAT), 'el Ingeniero aprobó el acuerdo el 2026-12-14: ya no lleva rótulo de borrador');
    for (const linea of ACUERDO_CHAT.texto.split('\n')) assert.ok(raiz.textContent.includes(linea), 'línea del acuerdo: ' + linea.slice(0, 30));
    const confirmar = boton(raiz, TEXTOS_CHAT.confirmarAcepto);
    assert.equal(visible(confirmar), false, 'el segundo paso nace escondido');
    revisarVista(raiz);
    await boton(raiz, TEXTOS_CHAT.acepto).disparar('click');
    assert.equal(visible(confirmar), true);
    assert.equal(visible(boton(raiz, TEXTOS_CHAT.acepto)), false);
    assert.equal(base.leer('chat_acuerdos/' + idAcuerdo(s.uid)), undefined, 'el primer toque no escribe');
    revisarVista(raiz);
    await boton(raiz, TEXTOS_CHAT.cancelar).disparar('click');
    assert.equal(visible(confirmar), false);
    await boton(raiz, TEXTOS_CHAT.acepto).disparar('click');
    await confirmar.disparar('click');
    await p;
    const ac = base.leer('chat_acuerdos/' + idAcuerdo(s.uid));
    assert.equal(ac.version, ACUERDO_CHAT.version);
    assert.equal(ac.texto, ACUERDO_CHAT.texto, 'queda el texto EXACTO que vio');
    assert.ok(Number.isFinite(ac.en));
    await esperarAvisos();
    assert.match(raiz.textContent, /Conversaciones/);
    assert.ok(raiz.textContent.includes(TEXTOS_CHAT.listaVacia));
    revisarVista(raiz);
  });

  test('si no se pudo revisar el acuerdo (sin red): lo dice y «Reintentar» sigue cuando vuelve la red', async () => {
    const base = crearFirestoreChat({ sinConexion: true }); const alm = crearStorageChat();
    sembrarAcuerdo(base, T);
    const repo = repoDe(base, alm, SESIONES.tecnico);
    const w = ventanaFalsa(SESIONES.tecnico); globalThis.window = w;
    const raiz = caja();
    const p = montarMensajes(raiz, { franja: caja(), repo, ventana: w });
    await hasta(() => boton(raiz, 'Reintentar'));
    assert.match(raiz.textContent, /No hay conexión con la plataforma/);
    base.conectar();
    await boton(raiz, 'Reintentar').disparar('click');
    await p;
    await esperarAvisos();
    assert.match(raiz.textContent, /Conversaciones/);
  });

  test('sin sesión válida: aviso claro y nada más', async () => {
    const base = crearFirestoreChat(); const alm = crearStorageChat();
    const repo = crearRepositorioMensajes({ sdk: base.F, db: base.db, sdkStorage: alm.S, storage: alm.storage, sesion: () => null });
    const w = ventanaFalsa(SESIONES.tecnico); globalThis.window = w;
    const raiz = caja();
    const r = await montarMensajes(raiz, { franja: caja(), repo, ventana: w });
    assert.equal(r, null);
    assert.match(raiz.textContent, /sesión venció|No hay una sesión/);
    assert.equal(base.consultas.length, 0, 'no consulta nada');
    sinRestos(raiz);
  });
});

describe('lista de conversaciones', () => {
  test('vacía de verdad: «Todavía no tiene conversaciones…»; el técnico no ve «Nueva conversación»', async () => {
    const { raiz, ctl } = await montarApp({ como: 'tecnico' });
    assert.ok(raiz.textContent.includes(TEXTOS_CHAT.listaVacia));
    assert.ok(!raiz.textContent.includes(TEXTOS_CHAT.sinConexion));
    assert.equal(boton(raiz, TEXTOS_CHAT.nuevaConversacion), undefined);
    revisarVista(raiz);
    ctl.cerrar();
  });

  test('sin conexión: la lista vacía que llega de la caché dice «Sin conexión: no se pudo revisar» (nunca «no tiene»)', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const { raiz, ctl } = await montarApp({ como: 'tecnico', base });
    assert.equal(porClase(raiz, 'msj-conv-btn').length, 1);
    base.desconectar();
    await esperarAvisos(); await esperarAvisos();
    assert.ok(raiz.textContent.includes(TEXTOS_CHAT.sinConexion));
    assert.ok(!raiz.textContent.includes(TEXTOS_CHAT.listaVacia));
    base.conectar();
    await esperarAvisos(); await esperarAvisos();
    assert.equal(porClase(raiz, 'msj-conv-btn').length, 1, 'al volver la red, la lista vuelve');
    revisarVista(raiz);
    ctl.cerrar();
  });

  test('cada conversación: el nombre del otro, la hora, el resumen y «Nuevo» si hay algo sin leer', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    sembrarMensaje(base, 1, { de: SESIONES.admin, texto: 'Buenos días, ¿cómo va la S/E?' });
    const { raiz, ctl } = await montarApp({ como: 'tecnico', base });
    const b = porClase(raiz, 'msj-conv-btn')[0];
    assert.equal(porClase(b, 'msj-conv-nombre')[0].textContent, 'Admin Prueba');
    assert.match(porClase(b, 'msj-conv-hora')[0].textContent, /^\d\d\/\d\d \d\d:\d\d$/);
    assert.equal(porClase(b, 'msj-conv-resumen')[0].textContent, 'Buenos días, ¿cómo va la S/E?');
    assert.equal(porClase(b, 'msj-nuevo')[0].textContent, TEXTOS_CHAT.nuevo);
    assert.match(b.className, /msj-conv-btn--nuevo/);
    revisarVista(raiz);
    ctl.cerrar();
  });

  test('resumen: «Usted: …» si es propio; sin resumen (texto largo o solo archivos), quién lo envió', () => {
    const c = { nombres: { [A]: 'Admin Prueba', [T]: 'Técnico Prueba' }, ultimo: { msgId: idMsg(1), por: A, resumen: 'Hola', enMs: 1 } };
    assert.equal(resumenLista(c, A), 'Usted: Hola');
    assert.equal(resumenLista(c, T), 'Hola');
    const sin = { ...c, ultimo: { ...c.ultimo, resumen: '' } };
    assert.equal(resumenLista(sin, T), 'Mensaje de Admin Prueba.');
    assert.equal(resumenLista(sin, A), 'Usted envió un mensaje.');
    assert.equal(resumenLista({ ...c, ultimo: null }, A), 'Sin mensajes todavía.');
  });
});

describe('«Nueva conversación» (solo admin)', () => {
  test('lista a las personas activas no visitantes (menos él); al elegir crea la conversación y la abre; si ya existe, la abre sin escribir', async () => {
    const base = crearFirestoreChat();
    base.poner('usuarios/' + A, { nombre: 'Admin Prueba', rol: 'admin', activo: true, email: 'admin@prueba.test' });
    base.poner('usuarios/' + T, { nombre: 'Técnico Prueba', rol: 'tecnico', activo: true, email: 'tecnico@prueba.test' });
    base.poner('usuarios/msjVisita1', { nombre: 'Visita Prueba', rol: 'visitante', activo: true });
    base.poner('usuarios/msjInactivo1', { nombre: 'Inactivo Prueba', rol: 'tecnico', activo: false });
    const { raiz, ctl, w } = await montarApp({ como: 'admin', base });
    await boton(raiz, TEXTOS_CHAT.nuevaConversacion).disparar('click');
    await hasta(() => porClase(raiz, 'msj-persona').length > 0);
    const nombres = porClase(raiz, 'msj-persona-nombre').map((x) => x.textContent);
    assert.deepEqual(nombres, ['Técnico Prueba']);
    assert.match(porClase(raiz, 'msj-persona-meta')[0].textContent, /tecnico · tecnico@prueba\.test/);
    assert.match(porClase(raiz, 'msj-app')[0].className, /msj-app--conv/);
    revisarVista(raiz);
    await porClase(raiz, 'msj-persona')[0].disparar('click');
    await hasta(() => porClase(raiz, 'msj-conv-titulo').length > 0);
    assert.equal(porClase(raiz, 'msj-conv-titulo')[0].textContent, 'Técnico Prueba');
    const creados = base.lotes.filter((l) => l.ops.some((o) => o.ruta === RUTA_C && o.tipo === 'set'));
    assert.equal(creados.length, 1);
    assert.equal(convDelAncla(w.location.hash), C, 'la conversación queda en el ancla');
    // Otra vez: la abre (no escribe).
    await boton(raiz, TEXTOS_CHAT.nuevaConversacion).disparar('click');
    await hasta(() => porClase(raiz, 'msj-persona').length > 0);
    await porClase(raiz, 'msj-persona')[0].disparar('click');
    await hasta(() => porClase(raiz, 'msj-conv-titulo').length > 0);
    assert.equal(base.lotes.filter((l) => l.ops.some((o) => o.ruta === RUTA_C && o.tipo === 'set')).length, 1);
    revisarVista(raiz);
    ctl.cerrar();
  });
});

describe('la conversación', () => {
  test('burbujas propias a la derecha y ajenas a la izquierda, con nombre, fecha y hora; «Visto dd/mm hh:mm» bajo el último propio', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    sembrarMensaje(base, 1, { de: SESIONES.tecnico, texto: 'Llegué a la subestación' });
    sembrarMensaje(base, 2, { de: SESIONES.admin, texto: 'Perfecto, avise al terminar', leidoOtro: true });
    const { raiz, ctl } = await montarApp({ como: 'admin', base, hash: '#c=' + C });
    await hasta(() => burbujasDe(raiz).length === 2);
    const [b1, b2] = burbujasDe(raiz);
    assert.match(b1.className, /msj-burbuja--ajena/);
    assert.match(b2.className, /msj-burbuja--propia/);
    assert.match(b1.parentNode.className, /msj-fila--ajena/);
    assert.match(b2.parentNode.className, /msj-fila--propia/);
    assert.equal(porClase(b1, 'msj-burbuja-nombre')[0].textContent, 'Técnico Prueba');
    assert.equal(porClase(b2, 'msj-burbuja-nombre')[0].textContent, 'Admin Prueba');
    assert.match(porClase(b1, 'msj-burbuja-fecha')[0].textContent, /^\d\d\/\d\d\/2026 \d\d:\d\d$/);
    assert.equal(porClase(b2, 'msj-burbuja-texto')[0].textContent, 'Perfecto, avise al terminar');
    const leidoEn = base.leer(RUTA_C).leido[T].en;
    const visto = porClase(raiz, 'msj-visto');
    assert.equal(visto.length, 1);
    assert.equal(visto[0].textContent, 'Visto ' + fechaHoraLarga(leidoEn).replace(/\/\d{4}/, ''));
    assert.equal(visto[0].parentNode, b2.parentNode, 'bajo el último mensaje propio');
    assert.ok(raiz.textContent.includes(AVISO_FIJO), 'el aviso fijo arriba de la conversación');
    revisarVista(raiz);
    ctl.cerrar();
  });

  test('sin «Visto» si el otro todavía no lo ha leído', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    sembrarMensaje(base, 1, { de: SESIONES.admin, texto: 'Hola' });
    const { raiz, ctl } = await montarApp({ como: 'admin', base, hash: '#c=' + C });
    await hasta(() => burbujasDe(raiz).length === 1);
    assert.equal(porClase(raiz, 'msj-visto').length, 0);
    ctl.cerrar();
  });

  test('«Ver mensajes anteriores» trae 50 más; con la ventana en vivo moviéndose no se pierde ninguno (m50)', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    for (let i = 1; i <= 60; i++) sembrarMensaje(base, i, { de: i % 2 ? SESIONES.admin : SESIONES.tecnico });
    const { raiz, ctl } = await montarApp({ como: 'tecnico', base, hash: '#c=' + C });
    await hasta(() => burbujasDe(raiz).length === 50);
    const ver = boton(raiz, TEXTOS_CHAT.verAnteriores);
    assert.equal(visible(ver), true, 'la ventana en vivo está llena: hay anteriores');
    revisarVista(raiz);
    await ver.disparar('click');
    assert.equal(burbujasDe(raiz).length, 60);
    assert.equal(visible(ver), false, 'ya no hay más');
    assert.ok(raiz.textContent.includes(TEXTOS_CHAT.noHayAnteriores));
    // Llega uno nuevo: la ventana en vivo pasa a 12…61; el 11 (que salió de ella) sigue en pantalla.
    sembrarMensaje(base, 61, { de: SESIONES.admin, texto: 'Uno más' });
    await hasta(() => burbujasDe(raiz).length === 61);
    const textos = porClase(raiz, 'msj-burbuja-texto').map((x) => x.textContent);
    assert.equal(textos[0], 'Mensaje 1');
    assert.equal(textos[10], 'Mensaje 11');
    assert.equal(textos[60], 'Uno más');
    assert.deepEqual(textos.slice(0, 60), Array.from({ length: 60 }, (_, i) => 'Mensaje ' + (i + 1)), 'en orden y sin huecos');
    revisarVista(raiz);
    ctl.cerrar();
  });

  test('sin mensajes: «Todavía no hay mensajes…»; sin red y vacía: «Sin conexión: no se pudo revisar»', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const { raiz, ctl } = await montarApp({ como: 'admin', base, hash: '#c=' + C });
    await hasta(() => raiz.textContent.includes(TEXTOS_CHAT.sinMensajes));
    assert.equal(visible(porClase(raiz, 'msj-vacio').find((x) => x.textContent === TEXTOS_CHAT.sinMensajes)), true);
    base.desconectar();
    await hasta(() => porClase(raiz, 'msj-hilo')[0].textContent.includes(TEXTOS_CHAT.sinConexion));
    revisarVista(raiz);
    ctl.cerrar();
  });

  test('el técnico abre la conversación con algo nuevo: se marca leído (solo su clave y pendientePara); con la pestaña escondida, espera', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    sembrarMensaje(base, 1, { de: SESIONES.admin, texto: 'Por favor confirme' });
    document.visibilityState = 'hidden';
    const { raiz, ctl } = await montarApp({ como: 'tecnico', base, hash: '#c=' + C });
    await hasta(() => burbujasDe(raiz).length === 1);
    const marcas = () => base.lotes.filter((l) => l.ops.length === 1 && l.ops[0].tipo === 'update' && l.ops[0].ruta === RUTA_C);
    assert.equal(marcas().length, 0, 'escondida: no marca');
    document.visibilityState = 'visible';
    await document.dispararEn('visibilitychange');
    await hasta(() => marcas().length === 1);
    const op = marcas()[0].ops[0];
    assert.deepEqual(Object.keys(op.datos).sort(), ['leido.' + T, 'pendientePara']);
    assert.equal(op.datos.pendientePara, null);
    assert.equal(op.datos['leido.' + T].msgId, idMsg(1));
    await esperarAvisos(); await esperarAvisos();
    assert.equal(marcas().length, 1, 'una vez');
    ctl.cerrar();
  });
});

describe('enviar', () => {
  test('texto: UN lote (mensaje + conversación); la caja queda vacía y la burbuja aparece; «No cierre…» y Wake Lock mientras se envía', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const registro = [];
    let raizRef = null;
    const wakeLock = {
      request: async (tipo) => {
        const zona = porClase(raizRef, 'msj-no-cierre')[0];
        registro.push({ tipo, noCierreVisible: !!zona && visible(zona) && zona.textContent === TEXTOS_CHAT.noCierre });
        return { release: async () => { registro.push({ soltado: true }); } };
      }
    };
    const { raiz, ctl } = await montarApp({ como: 'admin', base, hash: '#c=' + C, wakeLock });
    raizRef = raiz;
    await escribirYEnviar(raiz, '  Revisemos la placa del TR-1  ');
    assert.equal(lotesMensaje(base).length, 1);
    const set = lotesMensaje(base)[0].ops.find((o) => o.tipo === 'set');
    assert.equal(set.datos.texto, 'Revisemos la placa del TR-1');
    assert.deepEqual(registro, [{ tipo: 'screen', noCierreVisible: true }, { soltado: true }]);
    assert.equal(cajaTexto(raiz).value, '');
    await hasta(() => burbujasDe(raiz).length === 1);
    assert.equal(visible(porClase(raiz, 'msj-envio')[0]), false, 'la zona de envío se esconde al terminar');
    revisarVista(raiz);
    ctl.cerrar();
  });

  test('vacío o demasiado largo: error en llano y no se escribe nada; dos toques seguidos: un solo lote', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const { raiz, ctl } = await montarApp({ como: 'admin', base, hash: '#c=' + C });
    await escribirYEnviar(raiz, '   ');
    assert.match(raiz.textContent, /Escriba un mensaje o adjunte un archivo\./);
    await escribirYEnviar(raiz, 'x'.repeat(4001));
    assert.match(raiz.textContent, /El mensaje tiene 4\.001 caracteres; el máximo es 4\.000/);
    assert.equal(lotesMensaje(base).length, 0);
    cajaTexto(raiz).value = 'Una sola vez';
    const enviar = boton(raiz, TEXTOS_CHAT.enviar);
    await Promise.all([enviar.disparar('click'), enviar.disparar('click')]);
    await esperarAvisos();
    assert.equal(lotesMensaje(base).length, 1);
    revisarVista(raiz);
    ctl.cerrar();
  });

  test('aviso de cédula EN LA PÁGINA (una ventana encima): «No, voy a corregirlo» no envía; «Sí, enviarlo así» envía', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const { raiz, ctl } = await montarApp({ como: 'tecnico', base, hash: '#c=' + C });
    await escribirYEnviar(raiz, 'El operador con CC 123.456 entra mañana');
    const ventana = porClase(raiz, 'msj-pregunta')[0];
    assert.ok(ventana && contiene(raiz, ventana), 'la pregunta está en la página');
    assert.ok(ventana.textContent.includes(TEXTOS_CHAT.avisoCedula));
    assert.equal(lotesMensaje(base).length, 0);
    revisarVista(raiz);
    await boton(ventana, TEXTOS_CHAT.corregir).disparar('click');
    assert.equal(contiene(raiz, ventana), false, 'se fue');
    assert.equal(lotesMensaje(base).length, 0);
    await boton(raiz, TEXTOS_CHAT.enviar).disparar('click');
    assert.equal(contiene(raiz, ventana), true, 'vuelve a preguntar');
    await boton(ventana, TEXTOS_CHAT.confirmarCedula).disparar('click');
    await esperarAvisos();
    assert.equal(lotesMensaje(base).length, 1);
    assert.equal(contiene(raiz, ventana), false);
    ctl.cerrar();
  });

  test('«Foto o video» (accept image/*,video/*) y «Archivo» (sin accept); casilla del original; elegidos con «Quitar»; barra de progreso por archivo', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const alm = crearStorageChat({ pasos: 4 });
    const vistos = [];   // lo que se ve en pantalla en cada aviso de progreso
    let raizRef = null;
    const envolverRepo = (r) => ({
      ...r,
      enviar: (convId, envio, alProgreso) => r.enviar(convId, envio, (p) => {
        alProgreso(p);
        const zona = porClase(raizRef, 'msj-no-cierre')[0];
        vistos.push({
          fase: p.fase, barras: porClase(raizRef, 'msj-progreso').map((b) => b.value),
          rotulos: porClase(raizRef, 'msj-progreso-fila').map((f) => f.textContent), noCierre: !!zona && visible(zona)
        });
      })
    });
    const { raiz, ctl } = await montarApp({ como: 'admin', base, alm, hash: '#c=' + C, envolverRepo });
    raizRef = raiz;
    const [foto, archivo] = entradas(raiz);
    assert.equal(foto.accept, 'image/*,video/*');
    assert.equal(foto.multiple, true);
    assert.ok(!archivo.accept, 'Archivo: sin accept');
    assert.equal(archivo.multiple, true);
    assert.equal(foto.parentNode.tagName, 'LABEL');
    assert.match(foto.parentNode.textContent, /Foto o video/);
    assert.match(archivo.parentNode.textContent, /^Archivo$/);
    assert.ok(raiz.textContent.includes(TEXTOS_CHAT.casillaOriginal));
    const casilla = todos(raiz).find((x) => x.tagName === 'INPUT' && x.type === 'checkbox');
    assert.equal(casilla.checked, false, 'el original NO va por defecto');
    archivo.files = [archivoDe(MUESTRAS.pdf(), 'informe.pdf', 'application/pdf'), archivoDe(MUESTRAS.webm(), 'clip.webm', 'video/webm')];
    await archivo.disparar('change');
    assert.equal(archivo.value, '', 'la entrada se limpia (se puede volver a elegir el mismo)');
    assert.deepEqual(porClase(raiz, 'msj-elegido-nombre').map((x) => x.textContent), ['informe.pdf', 'clip.webm']);
    await porClase(raiz, 'msj-quitar')[1].disparar('click');
    assert.deepEqual(porClase(raiz, 'msj-elegido-nombre').map((x) => x.textContent), ['informe.pdf']);
    foto.files = [archivoDe(MUESTRAS.jpeg(), 'placa.jpg', 'image/jpeg')];
    await foto.disparar('change');
    revisarVista(raiz);
    cajaTexto(raiz).value = 'Adjunto el informe y la foto';
    await boton(raiz, TEXTOS_CHAT.enviar).disparar('click');
    assert.equal(lotesMensaje(base).length, 1);
    const set = lotesMensaje(base)[0].ops.find((o) => o.tipo === 'set');
    assert.equal(set.datos.adjuntos.length, 2);
    assert.deepEqual(set.datos.adjuntos.map((a) => a.nombre), ['informe.pdf', 'placa.jpg']);
    assert.ok(alm.subidas.length >= 2 && alm.subidas.every((s) => s.contentType === 'application/octet-stream'), 'todo se sube como octet-stream');
    // Mientras subía: una barra por archivo, valores intermedios y su rótulo, y «No cierre…» a la vista.
    const subiendo = vistos.filter((v) => v.fase === 'subiendo');
    assert.ok(subiendo.length >= 4, 'avisos de progreso (' + subiendo.length + ')');
    assert.ok(vistos.every((v) => v.barras.length === 2), 'una barra por archivo');
    assert.ok(subiendo.some((v) => v.barras[0] > 0 && v.barras[0] < 1), 'avance intermedio en la barra');
    assert.ok(subiendo.some((v) => /informe\.pdf.*Subiendo… ([1-9]\d?) %/.test(v.rotulos[0])), 'nombre y porcentaje');
    assert.ok(vistos.every((v) => v.noCierre), '«No cierre…» visible durante todo el envío');
    assert.equal(visible(porClase(raiz, 'msj-envio')[0]), false, 'al terminar se esconde');
    assert.equal(porClase(raiz, 'msj-elegido').length, 0, 'los elegidos se limpian al enviar');
    revisarVista(raiz);
    ctl.cerrar();
  });

  test('un video de más de 100 MB: el aviso del comité en cuanto se elige, sin subir nada', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const { raiz, ctl, alm } = await montarApp({ como: 'tecnico', base, hash: '#c=' + C });
    const [foto] = entradas(raiz);
    foto.files = [{ name: 'obra.mp4', size: 140 * MB, type: 'video/mp4', slice: () => new Blob([]) }];
    await foto.disparar('change');
    assert.match(raiz.textContent, /El video pesa 140 MB; el máximo es 100 MB\. Grábelo más corto o en 720p\./);
    await boton(raiz, TEXTOS_CHAT.enviar).disparar('click');
    assert.equal(alm.subidas.length, 0);
    assert.equal(lotesMensaje(base).length, 0);
    ctl.cerrar();
  });

  test('si la subida falla: error claro y «Reintentar» usa los MISMOS ids (no sube dos veces ni duplica el mensaje)', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const alm = crearStorageChat({ falloSubida: 1 });
    const { raiz, ctl } = await montarApp({ como: 'admin', base, alm, hash: '#c=' + C });
    const [, archivo] = entradas(raiz);
    archivo.files = [archivoDe(MUESTRAS.pdf(), 'acta.pdf', 'application/pdf')];
    await archivo.disparar('change');
    await escribirYEnviar(raiz, 'Va el acta');
    assert.match(raiz.textContent, /No hay conexión con la plataforma/);
    const re = boton(raiz, TEXTOS_CHAT.reintentar);
    assert.equal(visible(re), true);
    assert.equal(lotesMensaje(base).length, 0);
    assert.equal(cajaTexto(raiz).value, 'Va el acta', 'lo escrito no se pierde');
    revisarVista(raiz);
    await re.disparar('click');
    await esperarAvisos();
    assert.equal(lotesMensaje(base).length, 1);
    const subidos = alm.subidas.filter((s) => s.resultado === 'subido');
    assert.equal(subidos.length, 1);
    const set = lotesMensaje(base)[0].ops.find((o) => o.tipo === 'set');
    assert.ok(subidos[0].ruta.endsWith('/' + set.ruta.split('/').pop() + '/' + set.datos.adjuntos[0].id), 'misma ruta: mismos ids');
    assert.equal(visible(re), false);
    assert.equal(cajaTexto(raiz).value, '');
    // «Enviar» con la misma caja después de un fallo también reusa el envío (no hay otro lote extra).
    ctl.cerrar();
  });

  test('después de un fallo, «Enviar» con la caja SIN cambios reusa el mismo envío; si la caja cambió, sale lo que se ve (mismo msgId, sin subir dos veces)', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const alm = crearStorageChat({ falloSubida: 1 });
    const { raiz, ctl } = await montarApp({ como: 'admin', base, alm, hash: '#c=' + C });
    const [, archivo] = entradas(raiz);
    archivo.files = [archivoDe(MUESTRAS.pdf(), 'acta.pdf', 'application/pdf')];
    await archivo.disparar('change');
    await escribirYEnviar(raiz, 'Va el acta');
    assert.equal(lotesMensaje(base).length, 0);
    await boton(raiz, TEXTOS_CHAT.enviar).disparar('click');
    await esperarAvisos();
    assert.equal(lotesMensaje(base).length, 1);
    const set = lotesMensaje(base)[0].ops.find((o) => o.tipo === 'set');
    const subidos = alm.subidas.filter((x) => x.resultado === 'subido');
    assert.equal(subidos.length, 1);
    const fallido = alm.subidas.find((x) => x.resultado === 'fallo').ruta;
    assert.equal(subidos[0].ruta, fallido, 'la misma ruta (mismo msgId y mismo id de archivo) que el intento fallido');
    assert.ok(fallido.includes('/' + set.ruta.split('/').pop() + '/'), 'el mensaje guardado lleva el msgId del primer intento');
    // Otro fallo, y la persona corrige el texto antes de volver a enviar: sale el texto CORREGIDO (lo que se ve), con
    // el msgId del intento fallido (la capa de datos lo hereda por los mismos File) y el archivo se sube UNA vez.
    alm.opciones.falloSubida = 1;
    archivo.files = [archivoDe(MUESTRAS.pdf(), 'otra.pdf', 'application/pdf')];
    await archivo.disparar('change');
    await escribirYEnviar(raiz, 'Va otra acta');
    const primerIntento = alm.subidas.filter((x) => x.resultado === 'fallo').pop().ruta;
    cajaTexto(raiz).value = 'Va otra acta (corregido)';
    await boton(raiz, TEXTOS_CHAT.enviar).disparar('click');
    await esperarAvisos();
    assert.equal(lotesMensaje(base).length, 2);
    const set2 = lotesMensaje(base)[1].ops.find((o) => o.tipo === 'set');
    assert.equal(set2.datos.texto, 'Va otra acta (corregido)');
    assert.ok(primerIntento.includes('/' + set2.ruta.split('/').pop() + '/'), 'hereda el msgId del intento fallido');
    assert.equal(alm.subidas.filter((x) => x.resultado === 'subido' && x.ruta === primerIntento).length, 1, 'el archivo se sube una vez');
    assert.ok(!raiz.textContent.includes(TEXTOS_CHAT.envioReemplazado), 'el envío viejo se descartó: sin «reemplazado»');
    ctl.cerrar();
  });

  test('«Enviando…» mientras el lote está en camino; «Pendiente» si quedó en cola; al confirmarse, nada', async () => {
    const base = crearFirestoreChat({ colgarLotes: true });
    sembrarConv(base);
    const alm = crearStorageChat();
    sembrarAcuerdo(base, A);
    const repo = repoDe(base, alm, SESIONES.admin, { tiempoLoteMs: 40 });
    const w = ventanaFalsa(SESIONES.admin, '#c=' + C); globalThis.window = w;
    const raiz = caja();
    const ctl = await montarMensajes(raiz, { franja: caja(), repo, ventana: w });
    await esperarAvisos();
    cajaTexto(raiz).value = 'Sin señal en la S/E';
    const p = boton(raiz, TEXTOS_CHAT.enviar).disparar('click');
    await hasta(() => burbujasDe(raiz).length === 1);
    const estado = () => porClase(burbujasDe(raiz)[0], 'msj-burbuja-estado')[0].textContent;
    assert.equal(estado(), TEXTOS_CHAT.enviando);
    await p;
    assert.equal(estado(), TEXTOS_CHAT.pendiente);
    assert.ok(raiz.textContent.includes(TEXTOS_CONVERSACION.quedoPendiente));
    // C2: «pendiente» sale cuando un paso de red se colgó o el guardado pasó su tope: a veces la red sigue viva pero
    // lenta. No se promete «cuando vuelva la conexión».
    assert.equal(TEXTOS_ENVIOS.quedoPendiente, 'El mensaje quedó pendiente: la conexión está lenta o se cortó. Se enviará solo; no cierre la página.');
    assert.ok(textoVisible(porClase(raiz, 'msj-estado')[0]).includes(TEXTOS_ENVIOS.quedoPendiente), 'lo dice arriba de la caja');
    assert.ok(!/cuando vuelva la conexión/.test(raiz.textContent), 'no promete esperar a que vuelva la conexión');
    base.confirmarPendientes();
    await hasta(() => estado() === '');
    await esperarAvisos();
    assert.ok(!raiz.textContent.includes(TEXTOS_CONVERSACION.quedoPendiente));
    revisarVista(raiz);
    ctl.cerrar();
  });
  test('un lote que el servidor rechaza (el SDK deshace la escritura local) no deja «Enviando…» para siempre', async () => {
    const base = crearFirestoreChat({ colgarLotes: true });
    sembrarConv(base);
    const alm = crearStorageChat();
    sembrarAcuerdo(base, A);
    const repo = repoDe(base, alm, SESIONES.admin, { tiempoLoteMs: 40 });
    const w = ventanaFalsa(SESIONES.admin, '#c=' + C); globalThis.window = w;
    const raiz = caja();
    const ctl = await montarMensajes(raiz, { franja: caja(), repo, ventana: w });
    await esperarAvisos();
    cajaTexto(raiz).value = 'Este no entrará';
    const p = boton(raiz, TEXTOS_CHAT.enviar).disparar('click');
    await hasta(() => burbujasDe(raiz).length === 1);
    await p;
    // El servidor lo niega: la escritura local desaparece de la foto (el doble lo simula quitándola).
    const ruta = [...base.store.keys()].find((k) => k.startsWith(RUTA_C + '/mensajes/'));
    base.store.delete(ruta);
    base.conectar();   // vuelve a entregar las escuchas
    await hasta(() => burbujasDe(raiz).length === 0);
    // Sin red (foto de la caché, que el doble entrega vacía) no se quita lo que sigue en cola: queda «Pendiente».
    cajaTexto(raiz).value = 'Este sí, cuando vuelva la señal';
    await boton(raiz, TEXTOS_CHAT.enviar).disparar('click');
    await hasta(() => burbujasDe(raiz).length === 1);
    base.desconectar();
    await esperarAvisos(); await esperarAvisos();
    assert.equal(burbujasDe(raiz).length, 1);
    assert.equal(porClase(burbujasDe(raiz)[0], 'msj-burbuja-estado')[0].textContent, TEXTOS_CHAT.pendiente);
    ctl.cerrar();
  });
});

describe('adjuntos: los BYTES deciden cómo se abre', () => {
  test('urlValidada: solo imagen raster o video conocidos (o la descarga), y el Blob con ESE tipo', () => {
    assert.deepEqual([...TIPOS_EN_LINEA].sort(), ['image/gif', 'image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime', 'video/webm']);
    for (const t of ['text/html', 'image/svg+xml', 'application/pdf', '', 'image/heic']) {
      assert.throws(() => urlValidada(new Blob(['x'], { type: t }), t), /no tiene un tipo validado/, t);
    }
    assert.throws(() => urlValidada(new Blob(['<html>'], { type: 'text/html' }), 'image/jpeg'), /no tiene un tipo validado/, 'el tipo del Blob debe ser el validado');
    assert.equal(urlsCreadas.length, 0, 'nada pasó por createObjectURL');
    const u = urlValidada(new Blob([MUESTRAS.jpeg()], { type: 'image/jpeg' }), 'image/jpeg');
    assert.match(u, /^blob:/);
    const d = descargarComoArchivo(new Blob([MUESTRAS.html()], { type: 'text/html' }), 'pagina.html');
    assert.equal(d.type, TIPO_DESCARGA, 'una descarga siempre va como application/octet-stream');
    assert.deepEqual(document.anclas.map((a) => a.download), ['pagina.html']);
  });

  /** Una conversación con un mensaje que trae `adjuntos` (y sus bytes en Storage). */
  async function conAdjuntos(lista, extra = {}) {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const alm = crearStorageChat();
    const msgId = idMsg(1);
    const adjuntos = lista.map((x) => ({ id: x.id, nombre: x.nombre, tipo: x.tipo, bytes: x.bytes.length, mini: !!x.mini }));
    sembrarMensaje(base, msgId, { de: SESIONES.tecnico, texto: '', adjuntos });
    for (const x of lista) {
      alm.poner('chat/' + C + '/' + T + '/' + msgId + '/' + x.id, x.bytes);
      if (x.mini) alm.poner('chat/' + C + '/' + T + '/' + msgId + '/' + x.id + '_mini', x.mini);
    }
    const r = await montarApp({ como: 'admin', base, alm, hash: '#c=' + C, ...extra });
    await hasta(() => porClase(r.raiz, 'msj-adj').length === lista.length);
    return { ...r, msgId };
  }

  test('miniatura: se baja UNA vez y solo cuando se ve (IntersectionObserver); al tocarla, la imagen completa en el visor', async () => {
    const observados = [];
    const llamadas = [];   // la conversación también observa (el final del hilo): se avisa a todos
    const alCruzar = (entradas) => { for (const cb of llamadas) cb(entradas); };
    const crearObservador = (cb) => { llamadas.push(cb); return { observe: (el) => observados.push(el), unobserve: () => {}, disconnect: () => {} }; };
    const { raiz, ctl, alm } = await conAdjuntos([{ id: idArch('F'), nombre: 'placa.jpg', tipo: 'image/jpeg', bytes: jpeg({ largo: 900 }), mini: jpeg({ largo: 200 }) }], { crearObservador });
    const mini = porClase(raiz, 'msj-adj-mini')[0];
    assert.deepEqual(observados.filter((el) => !/msj-fin/.test(el.className)), [mini]);
    assert.equal(alm.descargas.length, 0, 'sin verla, no baja nada');
    assert.match(mini.textContent, /Cargando miniatura/);
    alCruzar([{ target: mini, isIntersecting: true }]);
    await hasta(() => porClase(mini, 'msj-adj-mini-img').length === 1);
    alCruzar([{ target: mini, isIntersecting: true }]);
    await esperarAvisos();
    assert.equal(alm.descargas.filter((d) => d.ruta.endsWith('_mini')).length, 1, 'una sola bajada');
    const img = porClase(mini, 'msj-adj-mini-img')[0];
    assert.match(img.getAttribute('src'), /^blob:prueba\//);
    assert.equal(urlsCreadas.find((u) => u.url === img.getAttribute('src')).blob.type, 'image/jpeg');
    await mini.disparar('click');
    await hasta(() => porClase(raiz, 'msj-visor').length === 1);
    const visorImg = porClase(raiz, 'msj-visor-img')[0];
    assert.equal(urlsCreadas.find((u) => u.url === visorImg.getAttribute('src')).blob.type, 'image/jpeg');
    assert.match(porClase(raiz, 'msj-adj-meta')[0].textContent, /Imagen JPEG/, 'el tipo detectado por bytes junto al nombre');
    await boton(porClase(raiz, 'msj-visor')[0], TEXTOS_ADJUNTOS.cerrar).disparar('click');
    assert.equal(porClase(raiz, 'msj-visor').length, 0);
    revisarVista(raiz);
    // Al salir de la conversación se liberan los blob:.
    const creadas = urlsCreadas.map((u) => u.url);
    ctl.volver();
    assert.deepEqual([...urlsSoltadas].sort(), [...creadas].sort());
    ctl.cerrar();
  });

  test('un HTML disfrazado de imagen (tipo declarado image/png) NUNCA se muestra: solo «Descargar» como octet-stream', async () => {
    const { raiz, ctl } = await conAdjuntos([{ id: idArch('H'), nombre: 'foto.png', tipo: 'image/png', bytes: MUESTRAS.html() }], { crearObservador: () => ({ observe() {}, unobserve() {}, disconnect() {} }) });
    const ver = boton(raiz, TEXTOS_CHAT.verImagen);
    assert.ok(ver, 'el rótulo sale del tipo declarado…');
    await ver.disparar('click');
    await hasta(() => raiz.textContent.includes(TEXTOS_ADJUNTOS.noEsImagen));
    assert.equal(porClase(raiz, 'msj-visor').length, 0, '…pero no se abre como imagen');
    assert.equal(urlsCreadas.length, 0, 'nada pasó por createObjectURL');
    await boton(raiz, TEXTOS_CHAT.descargar).disparar('click');
    assert.deepEqual(document.anclas.map((a) => a.download), ['foto.png']);
    assert.deepEqual(urlsCreadas.map((u) => u.blob.type), [TIPO_DESCARGA]);
    assert.match(porClase(raiz, 'msj-adj-meta')[0].textContent, /Archivo de tipo desconocido/);
    revisarVista(raiz);
    ctl.cerrar();
  });

  test('video: «Reproducir · peso» → <video controls playsinline> con el blob validado; si no se puede reproducir, «Descargar»', async () => {
    const mp4 = MUESTRAS.mp4();
    const { raiz, ctl } = await conAdjuntos([{ id: idArch('V'), nombre: 'obra.mp4', tipo: 'video/mp4', bytes: mp4 }]);
    const rep = boton(raiz, 'Reproducir · ');
    assert.ok(rep, 'el peso se ve antes de bajarlo');
    await rep.disparar('click');
    await hasta(() => todos(raiz).some((x) => x.tagName === 'VIDEO'));
    const v = todos(raiz).find((x) => x.tagName === 'VIDEO');
    assert.equal(v.getAttribute('controls'), '');
    assert.equal(v.getAttribute('playsinline'), '');
    assert.equal(urlsCreadas.find((u) => u.url === v.getAttribute('src')).blob.type, 'video/mp4');
    await v.disparar('error');
    assert.ok(raiz.textContent.includes(TEXTOS_CHAT.videoNoSeVe));
    assert.ok(boton(raiz, TEXTOS_CHAT.descargar));
    revisarVista(raiz);
    ctl.cerrar();
  });

  test('otros archivos (PDF): «Descargar · peso» → a.download con application/octet-stream y el tipo detectado («PDF»)', async () => {
    const { raiz, ctl } = await conAdjuntos([{ id: idArch('P'), nombre: 'acta firmada.pdf', tipo: 'application/pdf', bytes: MUESTRAS.pdf() }]);
    const b = boton(raiz, TEXTOS_CHAT.descargar + ' · ');
    await b.disparar('click');
    assert.deepEqual(document.anclas.map((a) => a.download), ['acta firmada.pdf']);
    assert.deepEqual(urlsCreadas.map((u) => u.blob.type), [TIPO_DESCARGA]);
    assert.match(porClase(raiz, 'msj-adj-meta')[0].textContent, / · PDF$/);
    revisarVista(raiz);
    ctl.cerrar();
  });
});

describe('ciclo de vida y ancla', () => {
  test('pagehide desuscribe TODAS las escuchas; pageshow con persisted las vuelve a abrir (y sin persisted, no)', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const { ctl, w } = await montarApp({ como: 'admin', base, hash: '#c=' + C });
    await esperarAvisos();
    assert.equal(base.oyentesActivos(), 2, 'la lista y la conversación');
    await w.disparar('pagehide');
    assert.equal(base.oyentesActivos(), 0);
    await w.disparar('pageshow', { persisted: false });
    assert.equal(base.oyentesActivos(), 0);
    await w.disparar('pageshow', { persisted: true });
    await esperarAvisos();
    assert.equal(base.oyentesActivos(), 2);
    ctl.cerrar();
    assert.equal(base.oyentesActivos(), 0, 'cerrar no deja escuchas');
  });

  test('el ancla #c=<convId>: abre la conversación; «atrás» (el ancla se va) vuelve a la lista; un id raro no abre nada', async () => {
    assert.equal(convDelAncla('#c=' + C), C);
    assert.equal(convDelAncla('#c=' + T + '__' + A), null, 'en orden: uidA < uidB');
    assert.equal(convDelAncla('#c=../x'), null);
    const base = crearFirestoreChat();
    sembrarConv(base);
    const { raiz, ctl, w } = await montarApp({ como: 'tecnico', base, hash: '#c=' + C });
    const app = porClase(raiz, 'msj-app')[0];
    assert.match(app.className, /msj-app--conv/);
    assert.ok(!/msj-app--lista/.test(app.className));
    w.location.hash = '';
    await w.disparar('hashchange');
    assert.match(app.className, /msj-app--lista/);
    assert.equal(porClase(raiz, 'msj-conv').length, 0);
    assert.equal(base.oyentesActivos(), 1, 'solo la lista');
    // Se entró con el ancla ya puesta (otra pestaña, una recarga): «Volver a la lista» solo la quita (no sale de la página).
    // Abrir desde la lista AGREGA una entrada al historial: «Volver a la lista» regresa por el historial (atrás).
    await porClase(raiz, 'msj-conv-btn')[0].disparar('click');
    await esperarAvisos();
    assert.equal(convDelAncla(w.location.hash), C);
    w.pasos.length = 0;
    await boton(raiz, TEXTOS_CHAT.volver).disparar('click');
    await esperarAvisos();
    assert.deepEqual(w.pasos, ['atras'], 'la entrada la puso la página: se vuelve por el historial');
    assert.equal(w.location.hash, '');
    assert.match(app.className, /msj-app--lista/);
    assert.equal(porClase(raiz, 'msj-conv').length, 0, 'el hashchange de «atrás» no la vuelve a abrir');
    revisarVista(raiz);
    ctl.cerrar();
  });

  test('entrar con el ancla puesta: «Volver a la lista» la quita sin salir de la página; pasar a otra conversación la reemplaza', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const T2 = 'msjTecnico2';
    base.poner('chat_conv/' + A + '__' + T2, { ...documentoConversacion({ yo: SESIONES.admin, otro: { uid: T2, nombre: 'Otra Prueba' }, ts: MARCA_TS }) });
    const { raiz, ctl, w } = await montarApp({ como: 'admin', base, hash: '#c=' + C });
    await hasta(() => porClase(raiz, 'msj-conv-btn').length === 2);
    w.pasos.length = 0;
    const otra = porClase(raiz, 'msj-conv-btn').find((b) => b.textContent.includes('Otra Prueba'));
    await otra.disparar('click');
    await esperarAvisos();
    assert.equal(convDelAncla(w.location.hash), A + '__' + T2);
    assert.deepEqual(w.pasos, ['reemplazar'], 'de una conversación a otra: se reemplaza la entrada');
    w.pasos.length = 0;
    await boton(raiz, TEXTOS_CHAT.volver).disparar('click');
    assert.deepEqual(w.pasos, ['reemplazar'], 'no se empujó: se quita el ancla sin ir atrás');
    assert.equal(w.location.hash, '');
    assert.match(porClase(raiz, 'msj-app')[0].className, /msj-app--lista/);
    ctl.cerrar();
  });
});

describe('embebida: dentro de la ventana de abajo a la derecha (burbuja.js, 99 §269)', () => {
  test('el ancla #c= siempre REEMPLAZA (el historial de la pestaña es conjunto) y «Volver» también; sin embebida, abrir agrega como siempre', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const { raiz, ctl, w } = await montarApp({ como: 'tecnico', base, embebida: true, visible: '1' });
    await hasta(() => porClase(raiz, 'msj-conv-btn').length === 1);
    w.pasos.length = 0;
    await porClase(raiz, 'msj-conv-btn')[0].disparar('click');
    await esperarAvisos();
    assert.equal(w.location.hash, '#c=' + C, 'por replaceState (el doble deja el «#»)');
    assert.deepEqual(w.pasos, ['reemplazar'], 'sin entrada nueva en el historial');
    await boton(raiz, TEXTOS_CHAT.volver).disparar('click');
    await esperarAvisos();
    assert.deepEqual(w.pasos, ['reemplazar', 'reemplazar'], '«Volver» reemplaza (no va atrás)');
    assert.equal(w.location.hash, '');
    assert.match(porClase(raiz, 'msj-app')[0].className, /msj-app--lista/);
    revisarVista(raiz);
    ctl.cerrar();
    // Control: sin embebida, abrir desde la lista ASIGNA el ancla (una entrada nueva: «atrás» vuelve a la lista).
    const base2 = crearFirestoreChat();
    sembrarConv(base2);
    const r2 = await montarApp({ como: 'tecnico', base: base2 });
    await hasta(() => porClase(r2.raiz, 'msj-conv-btn').length === 1);
    r2.w.pasos.length = 0;
    await porClase(r2.raiz, 'msj-conv-btn')[0].disparar('click');
    await esperarAvisos();
    assert.equal(r2.w.location.hash, 'c=' + C, 'asignado directo (sin replaceState)');
    assert.deepEqual(r2.w.pasos, []);
    r2.ctl.cerrar();
  });

  test('A1 · con la ventana CERRADA deja de escuchar (lista y conversación) y lo que llega NO se marca «Visto»; al abrirla vuelve a escuchar y marca', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    sembrarMensaje(base, 1, { de: SESIONES.admin, texto: 'Primero' });
    const { raiz, ctl, w } = await montarApp({ como: 'tecnico', base, hash: '#c=' + C, embebida: true, visible: '1' });
    await hasta(() => burbujasDe(raiz).length === 1);
    await hasta(() => marcasLeido(base).length === 1);   // abierta, con foco y el final a la vista: marca
    assert.deepEqual(ctl.estado(), { lista: true, conversacion: true, abierta: C });
    // Se cierra: burbuja.js pone el atributo y DESPUÉS avisa.
    w.frameElement.dataset.msjVisible = '0';
    await w.disparar('msj:ventana');
    assert.deepEqual(ctl.estado(), { lista: false, conversacion: false, abierta: C }, 'como con pagehide');
    assert.equal(base.oyentesActivos(), 0);
    sembrarMensaje(base, 2, { de: SESIONES.admin, texto: 'Llega con la ventana cerrada' });
    await esperarAvisos(); await esperarAvisos();
    await w.disparar('focus');
    await document.dispararEn('visibilitychange');
    await ctl.abrir(C);                                    // tocar la que ya está abierta (marcar) tampoco
    await esperarAvisos();
    assert.equal(marcasLeido(base).length, 1, 'cerrada: NO se marca «Visto»');
    assert.equal(base.leer(RUTA_C).pendientePara, T, 'sigue sin leer para el técnico (el número rojo lo cuenta)');
    assert.equal(burbujasDe(raiz).length, 1, 'ni se pinta: no escucha');
    // La página de abajo vuelve de la caché (atrás/adelante) con la ventana cerrada: sigue en pausa.
    await w.disparar('pageshow', { persisted: true });
    await esperarAvisos(); await esperarAvisos();
    assert.deepEqual(ctl.estado(), { lista: false, conversacion: false, abierta: C }, 'pageshow con la ventana cerrada: sigue en pausa');
    assert.equal(marcasLeido(base).length, 1);
    // Se abre: vuelve a escuchar, trae el nuevo y lo marca.
    w.frameElement.dataset.msjVisible = '1';
    await w.disparar('msj:ventana');
    await hasta(() => burbujasDe(raiz).length === 2);
    await hasta(() => marcasLeido(base).length === 2);
    assert.deepEqual(ctl.estado(), { lista: true, conversacion: true, abierta: C });
    ctl.cerrar();
  });

  test('montada con la ventana ya cerrada (el aviso llegó antes que la escucha): queda en pausa al terminar de montar', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    sembrarMensaje(base, 1, { de: SESIONES.admin, texto: 'Hola' });
    const { ctl, w } = await montarApp({ como: 'tecnico', base, hash: '#c=' + C, embebida: true, visible: '0' });
    await esperarAvisos(); await esperarAvisos();
    assert.deepEqual(ctl.estado(), { lista: false, conversacion: false, abierta: C });
    assert.equal(base.oyentesActivos(), 0);
    w.frameElement.dataset.msjVisible = '1';
    await w.disparar('msj:ventana');
    await hasta(() => base.oyentesActivos() === 2);
    ctl.cerrar();
  });

  test('una conversación que TERMINA de abrir con la ventana ya cerrada queda en pausa (sin escuchar ni marcar «Visto»); al abrir la ventana, escucha', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base, { pendientePara: T });
    sembrarMensaje(base, 1, { de: SESIONES.admin, texto: 'Hola' });
    const { ctl, w } = await montarApp({ como: 'tecnico', base, embebida: true, visible: '1' });
    await hasta(() => base.oyentesActivos() === 1);          // solo la lista: ninguna conversación abierta
    // La persona cierra la ventana; la apertura que estaba en camino termina DESPUÉS.
    w.frameElement.dataset.msjVisible = '0';
    await w.disparar('msj:ventana');
    await ctl.abrir(C);
    await esperarAvisos(); await esperarAvisos();
    assert.deepEqual(ctl.estado(), { lista: false, conversacion: false, abierta: C }, 'abierta pero en pausa');
    assert.equal(base.oyentesActivos(), 0, 'sin oyentes escondidos (no cobra lecturas)');
    assert.equal(marcasLeido(base).length, 0, 'cerrada: NO se marca «Visto»');
    w.frameElement.dataset.msjVisible = '1';
    await w.disparar('msj:ventana');
    await hasta(() => base.oyentesActivos() === 2);
    assert.deepEqual(ctl.estado(), { lista: true, conversacion: true, abierta: C });
    ctl.cerrar();
  });

  test('sin embebida (la página normal) el aviso msj:ventana no hace nada, aunque la página esté dentro de un iframe cualquiera', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const { ctl, w } = await montarApp({ como: 'tecnico', base, hash: '#c=' + C, visible: '0' });
    await esperarAvisos();
    assert.equal(base.oyentesActivos(), 2, 'la lista y la conversación');
    await w.disparar('msj:ventana');
    await w.disparar('pagehide');
    await w.disparar('pageshow', { persisted: true });
    await esperarAvisos();
    assert.equal(base.oyentesActivos(), 2, 'como siempre: pageshow vuelve a escuchar');
    ctl.cerrar();
  });
});

describe('contador de la campana (fase 2: listo, sin cablear)', () => {
  test('contarPendientes: UN getCountFromServer con miembros array-contains, pendientePara == uid y limit 50', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    sembrarMensaje(base, 1, { de: SESIONES.admin, texto: 'Hola' });
    assert.equal(await contarPendientes(SESIONES.tecnico, { sdk: base.F, db: base.db }), 1);
    assert.equal(await contarPendientes(() => SESIONES.admin, { sdk: base.F, db: base.db }), 0);
    const q = base.consultas.filter((c) => c.via === 'getCountFromServer');
    assert.equal(q.length, 2);
    assert.equal(q[0].ruta, 'chat_conv');
    assert.deepEqual(q[0].filtros, [
      { t: 'where', campo: 'miembros', opr: 'array-contains', valor: T },
      { t: 'where', campo: 'pendientePara', opr: '==', valor: T },
      { t: 'limit', n: 50 }
    ]);
    assert.equal(await contarPendientes(null, { sdk: base.F, db: base.db }), 0, 'sin sesión: 0, sin consultar');
    assert.equal(await contarPendientes({ uid: 'con_guion' }, { sdk: base.F, db: base.db }), 0);
    assert.equal(base.consultas.filter((c) => c.via === 'getCountFromServer').length, 2);
    base.desconectar();
    await assert.rejects(contarPendientes(SESIONES.tecnico, { sdk: base.F, db: base.db }), (e) => e instanceof ErrorChat && e.codigo === 'red');
  });

  test('pintarCampana: pone y quita el contador (con aria-label); «50+» en el tope; sin campana, false', () => {
    const campana = caja();
    campana.appendChild(document.createTextNode('🔔'));
    assert.equal(pintarCampana(3, campana), true);
    assert.equal(porClase(campana, 'msj-campana-cuenta')[0].textContent, '3');
    assert.match(campana.getAttribute('aria-label'), /3/);
    pintarCampana(7, campana);
    assert.deepEqual(porClase(campana, 'msj-campana-cuenta').map((x) => x.textContent), ['7'], 'no se acumulan');
    pintarCampana(0, campana);
    assert.equal(porClase(campana, 'msj-campana-cuenta').length, 0);
    assert.equal(campana.textContent, '🔔');
    assert.equal(textoCampana(50), '50+');
    assert.equal(textoCampana(-2), '');
    assert.equal(pintarCampana(2, null), false);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Arreglos de la revisión (scratchpad revision_resultado.json): cada prueba falla con la pantalla anterior.
const casilla = (raiz) => todos(raiz).find((x) => x.tagName === 'INPUT' && x.type === 'checkbox');
async function elegir(raiz, archivos, cual = 'archivo') {
  const [foto, archivo] = entradas(raiz);
  const e = cual === 'foto' ? foto : archivo;
  e.files = archivos;
  await e.disparar('change');
}
const pdf = (nombre) => archivoDe(MUESTRAS.pdf(), nombre, 'application/pdf');
const lotesQueEntraron = (base) => lotesMensaje(base).filter((l) => l.resultado === 'entro');
const msgIdDe = (lote) => lote.ops.find((o) => o.tipo === 'set').ruta.split('/').pop();
const marcasLeido = (base) => base.lotes.filter((l) => l.ops.length === 1 && l.ops[0].tipo === 'update' && l.ops[0].ruta === RUTA_C);

describe('pantalla-1: la caja fija del celular, compacta (arriba lo urgente, abajo la lista que se encoge)', () => {
  test('10 archivos: una línea por archivo y su cuenta; al enviar, «No cierre…» y UNA línea de resumen arriba; los errores también arriba (la cédula, en una ventana aparte)', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const alm = crearStorageChat({ colgarSubidas: true });
    const { raiz, ctl } = await montarApp({ como: 'admin', base, alm, hash: '#c=' + C });
    const comp = composer(raiz);
    const [arriba, abajo] = comp.childNodes;
    assert.equal(arriba.className, 'msj-composer-arriba');
    assert.equal(abajo.className, 'msj-composer-abajo');
    // Los errores y «Reintentar» viven ARRIBA (nunca escondidos bajo la lista).
    for (const c of ['msj-envio', 'msj-estado', 'msj-reintentar', 'msj-fallidos-zona']) assert.equal(porClase(arriba, c).length, 1, c + ' arriba');
    // La pregunta de cédula NO vive en la caja (es una ventana encima, solo mientras pregunta).
    for (const c of ['msj-pregunta', 'msj-pregunta-capa', 'msj-confirmar']) assert.equal(porClase(comp, c).length, 0, c + ' no está en la caja');
    for (const c of ['msj-elegidos', 'msj-texto-caja', 'msj-composer-adjuntar']) assert.equal(porClase(abajo, c).length, 1, c + ' abajo');
    await elegir(raiz, Array.from({ length: 10 }, (_, i) => pdf('acta-numero-' + (i + 1) + '-con-un-nombre-muy-largo-de-archivo.pdf')));
    const filasE = porClase(abajo, 'msj-elegido');
    assert.equal(filasE.length, 10);
    for (const f of filasE) {
      assert.deepEqual(f.childNodes.map((x) => x.className), ['msj-elegido-nombre', 'msj-elegido-peso', 'msj-btn msj-btn--sec msj-quitar'], 'una línea: nombre + peso + Quitar');
    }
    assert.match(porClase(abajo, 'msj-elegidos-cuenta')[0].textContent, /^10 archivos para enviar · /);
    assert.equal(visible(porClase(abajo, 'msj-elegidos-cuenta')[0]), true);
    cajaTexto(raiz).value = 'Diez actas';
    const p = boton(raiz, TEXTOS_CHAT.enviar).disparar('click');
    await hasta(() => alm.colgadasAhora() === 1);
    assert.match(comp.className, /msj-composer--enviando/, 'mientras se envía, la lista de elegidos y los botones de adjuntar se esconden (CSS)');
    const zona = porClase(arriba, 'msj-envio')[0];
    assert.equal(visible(zona), true);
    assert.equal(zona.childNodes[0].className, 'msj-no-cierre', '«No cierre…» es lo primero de arriba');
    const res = porClase(arriba, 'msj-envio-resumen');
    assert.equal(res.length, 1, 'UNA línea de resumen');
    assert.match(res[0].textContent, /^(Preparando 1 de 10…|Subiendo 1 de 10 · \d+ %)$/);
    assert.equal(porClase(abajo, 'msj-progreso-fila').length, 10, 'el avance por archivo va abajo (se desplaza por dentro)');
    revisarVista(raiz);
    await boton(raiz, TEXTOS_CHAT.cancelarEnvio).disparar('click');
    await p;
    ctl.cerrar();
  });
});

describe('pantalla-2 y pantalla-7: lo escrito y los envíos sobreviven a cerrar la conversación', () => {
  test('salir mientras sube: el envío SIGUE; si falla con la conversación cerrada, aviso de PÁGINA (a quién y el comienzo) y al volver está con «Reintentar»', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const alm = crearStorageChat({ colgarSubidas: true, falloSubida: 1 });
    const { raiz, ctl } = await montarApp({ como: 'tecnico', base, alm, hash: '#c=' + C });
    await elegir(raiz, [pdf('placa.pdf')]);
    cajaTexto(raiz).value = 'Fotos de la placa del transformador de la subestación';
    const p = boton(raiz, TEXTOS_CHAT.enviar).disparar('click');
    await hasta(() => alm.colgadasAhora() === 1);
    await boton(raiz, TEXTOS_CHAT.volver).disparar('click');
    assert.equal(porClase(raiz, 'msj-conv').length, 0, 'la conversación se cerró');
    assert.match(porClase(raiz, 'msj-app')[0].className, /msj-app--lista/);
    alm.soltarSubidas();
    await p;
    await hasta(() => porClase(raiz, 'msj-aviso-pagina').length === 1);
    const av = porClase(raiz, 'msj-aviso-pagina')[0];
    assert.equal(av.getAttribute('role'), 'alert');
    assert.ok(document.desplazados.some((x) => x.el === av && x.op.block === 'nearest'), 'el aviso se trae a la vista');
    assert.match(av.textContent, /No se envió su mensaje para Admin Prueba: «Fotos de la placa del transformador de la subestación» · 1 archivo\./);
    assert.match(av.textContent, /No hay conexión con la plataforma/);
    assert.match(av.textContent, /toque «Reintentar»/);
    assert.equal(lotesMensaje(base).length, 0);
    revisarVista(raiz);
    // Al reabrir: lo escrito, el archivo y «Reintentar» (el aviso de página se va).
    await boton(av, TEXTOS_ENVIOS.abrirConversacion).disparar('click');
    await hasta(() => cajaTexto(raiz));
    assert.equal(cajaTexto(raiz).value, 'Fotos de la placa del transformador de la subestación');
    assert.deepEqual(porClase(raiz, 'msj-elegido-nombre').map((x) => x.textContent), ['placa.pdf']);
    const re = boton(raiz, TEXTOS_CHAT.reintentar);
    assert.equal(visible(re), true);
    assert.equal(porClase(raiz, 'msj-aviso-pagina').length, 0);
    await re.disparar('click');
    await esperarAvisos();
    assert.equal(lotesQueEntraron(base).length, 1);
    const subidos = alm.subidas.filter((x) => x.resultado === 'subido');
    assert.equal(subidos.length, 1);
    assert.equal(subidos[0].ruta, alm.subidas.find((x) => x.resultado === 'fallo').ruta, 'los mismos ids');
    assert.equal(cajaTexto(raiz).value, '');
    ctl.cerrar();
  });

  test('salir mientras sube y sale bien: el mensaje entra; al volver la caja está vacía, sin aviso ni «Reintentar»', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const alm = crearStorageChat({ colgarSubidas: true });
    const { raiz, ctl } = await montarApp({ como: 'admin', base, alm, hash: '#c=' + C });
    await elegir(raiz, [pdf('acta.pdf')]);
    cajaTexto(raiz).value = 'Va el acta';
    const p = boton(raiz, TEXTOS_CHAT.enviar).disparar('click');
    await hasta(() => alm.colgadasAhora() === 1);
    ctl.volver();
    alm.soltarSubidas();
    await p;
    assert.equal(lotesQueEntraron(base).length, 1);
    assert.equal(porClase(raiz, 'msj-aviso-pagina').length, 0);
    await ctl.abrir(C);
    await esperarAvisos();
    assert.equal(cajaTexto(raiz).value, '');
    assert.equal(porClase(raiz, 'msj-elegido').length, 0);
    assert.equal(visible(boton(raiz, TEXTOS_CHAT.reintentar)), false);
    ctl.cerrar();
  });

  test('volver a abrir con un envío EN CURSO: se ve su avance y la caja sigue bloqueada (no se manda dos veces)', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const alm = crearStorageChat({ colgarSubidas: true });
    const { raiz, ctl } = await montarApp({ como: 'admin', base, alm, hash: '#c=' + C });
    await elegir(raiz, [pdf('acta.pdf')]);
    cajaTexto(raiz).value = 'Va el acta';
    const p = boton(raiz, TEXTOS_CHAT.enviar).disparar('click');
    await hasta(() => alm.colgadasAhora() === 1);
    ctl.volver();
    await ctl.abrir(C);
    await esperarAvisos();
    assert.equal(visible(porClase(raiz, 'msj-no-cierre')[0]), true);
    assert.equal(boton(raiz, TEXTOS_CHAT.enviar).disabled, true);
    await boton(raiz, TEXTOS_CHAT.enviar).disparar('click');
    alm.soltarSubidas();
    await p;
    await esperarAvisos();
    assert.equal(lotesMensaje(base).length, 1);
    assert.equal(cajaTexto(raiz).value, '');
    ctl.cerrar();
  });

  test('el borrador (texto, casilla «original» y archivos elegidos) vuelve al reabrir la conversación', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const { raiz, ctl } = await montarApp({ como: 'admin', base, hash: '#c=' + C });
    cajaTexto(raiz).value = 'Borrador largo que estoy escribiendo con calma';
    await cajaTexto(raiz).disparar('input');
    casilla(raiz).checked = true;
    await casilla(raiz).disparar('change');
    await elegir(raiz, [pdf('acta.pdf')]);
    await boton(raiz, TEXTOS_CHAT.volver).disparar('click');
    assert.equal(porClase(raiz, 'msj-conv').length, 0);
    await porClase(raiz, 'msj-conv-btn')[0].disparar('click');
    await hasta(() => cajaTexto(raiz));
    assert.equal(cajaTexto(raiz).value, 'Borrador largo que estoy escribiendo con calma');
    assert.equal(casilla(raiz).checked, true);
    assert.deepEqual(porClase(raiz, 'msj-elegido-nombre').map((x) => x.textContent), ['acta.pdf']);
    // También lo escrito SIN evento (el teclado del celular a veces no lo avisa) se guarda al salir.
    cajaTexto(raiz).value = 'Borrador corregido';
    ctl.volver();
    await ctl.abrir(C);
    await esperarAvisos();
    assert.equal(cajaTexto(raiz).value, 'Borrador corregido');
    revisarVista(raiz);
    ctl.cerrar();
  });
});

describe('datos-1 en pantalla: los envíos fallidos son una LISTA', () => {
  test('dos mensajes en cola que fallan: los dos quedan, cada uno con su «Reintentar»; enviar otro no los borra', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const finales = [];
    const vistos = new WeakSet();
    const envolverRepo = (r) => ({
      ...r,
      enviar: (convId, envio, p) => {
        if (/^Cola/.test(envio.texto) && !vistos.has(envio)) {
          vistos.add(envio);
          let mal;
          const final = new Promise((_, m) => { mal = m; });
          final.catch(() => {});
          finales.push({ envio, mal });
          return Promise.resolve({ estado: 'pendiente', msgId: 'p' + String(finales.length).padStart(19, '0'), convId, avisos: [], final });
        }
        return r.enviar(convId, envio, p);
      }
    });
    const { raiz, ctl } = await montarApp({ como: 'tecnico', base, hash: '#c=' + C, envolverRepo });
    await escribirYEnviar(raiz, 'Cola uno: llegué a la S/E');
    await escribirYEnviar(raiz, 'Cola dos: empiezo la prueba');
    assert.equal(cajaTexto(raiz).value, '', 'la caja se vacía al quedar «pendiente»');
    for (const f of finales) {
      const e = new ErrorChat('sin_permiso', TEXTOS_CHAT.noAceptoMensaje);
      e.envio = f.envio;
      f.mal(e);
    }
    await esperarAvisos(); await esperarAvisos();
    const items = () => porClase(raiz, 'msj-fallido');
    assert.equal(items().length, 2);
    assert.match(items()[0].textContent, /No se envió: «Cola uno: llegué a la S\/E»\. La plataforma no aceptó el mensaje\. Toque «Reintentar»/);
    assert.match(items()[1].textContent, /«Cola dos: empiezo la prueba»/);
    assert.ok(items().every((li) => boton(li, TEXTOS_CHAT.reintentar)), 'cada uno con su «Reintentar»');
    assert.ok(!raiz.textContent.includes('Recargue'), 'nunca «Recargue la página»');
    revisarVista(raiz);
    await escribirYEnviar(raiz, 'Otro mensaje normal');
    assert.equal(lotesQueEntraron(base).length, 1);
    assert.equal(items().length, 2, 'enviar otro mensaje no los borra');
    await boton(items()[0], TEXTOS_CHAT.reintentar).disparar('click');
    await esperarAvisos();
    const textos = lotesQueEntraron(base).map((l) => l.ops.find((o) => o.tipo === 'set').datos.texto);
    assert.deepEqual(textos, ['Otro mensaje normal', 'Cola uno: llegué a la S/E'], 'el reintento manda ESE mensaje');
    assert.equal(items().length, 1);
    assert.match(items()[0].textContent, /Cola dos/);
    ctl.cerrar();
  });
});

describe('pantalla-3: «Reintentar» solo mientras la caja coincide con lo que falló', () => {
  test('(a) corregir el texto esconde «Reintentar»; «Enviar» manda lo que se ve, con el mismo msgId y sin volver a subir', async () => {
    const base = crearFirestoreChat({ frenoLotes: 6 });   // el freno niega los 6 intentos: falla DESPUÉS de subir
    sembrarConv(base);
    const alm = crearStorageChat();
    const { raiz, ctl } = await montarApp({ como: 'admin', base, alm, hash: '#c=' + C });
    await elegir(raiz, [pdf('acta.pdf')]);
    await escribirYEnviar(raiz, 'Llego a las 3');
    assert.ok(raiz.textContent.includes(TEXTOS_CHAT.noAceptoMensaje));
    const re = boton(raiz, TEXTOS_CHAT.reintentar);
    assert.equal(visible(re), true);
    const fallidoId = msgIdDe(lotesMensaje(base)[0]);
    assert.equal(alm.subidas.filter((x) => x.resultado === 'subido').length, 1);
    cajaTexto(raiz).value = 'Llego a las 4';
    await cajaTexto(raiz).disparar('input');
    assert.equal(visible(re), false, 'la caja ya no es lo que falló: sin «Reintentar»');
    assert.ok(!raiz.textContent.includes(TEXTOS_CHAT.noAceptoMensaje));
    // Si la caja vuelve a ser lo que falló, «Reintentar» vuelve.
    cajaTexto(raiz).value = 'Llego a las 3';
    await cajaTexto(raiz).disparar('input');
    assert.equal(visible(re), true);
    cajaTexto(raiz).value = 'Llego a las 4';
    await cajaTexto(raiz).disparar('input');
    await re.disparar('click');   // escondido: no hace nada
    assert.equal(lotesQueEntraron(base).length, 0);
    await boton(raiz, TEXTOS_CHAT.enviar).disparar('click');
    await esperarAvisos();
    const entro = lotesQueEntraron(base);
    assert.equal(entro.length, 1);
    assert.equal(entro[0].ops.find((o) => o.tipo === 'set').datos.texto, 'Llego a las 4', 'sale lo que se ve');
    assert.equal(msgIdDe(entro[0]), fallidoId, 'hereda el msgId: lo subido sirve');
    assert.equal(alm.subidas.filter((x) => x.resultado === 'subido').length, 1, 'no vuelve a subir el archivo');
    assert.equal(cajaTexto(raiz).value, '');
    assert.equal(visible(re), false);
    revisarVista(raiz);
    ctl.cerrar();
  });

  test('(a2) solo texto: el envío que falló y se corrigió se DESCARTA; escribir otra vez lo viejo no revive su «Reintentar» (no sale duplicado)', async () => {
    const base = crearFirestoreChat({ frenoLotes: 6 });   // el freno niega los 6 intentos
    sembrarConv(base);
    const { raiz, ctl } = await montarApp({ como: 'admin', base, hash: '#c=' + C });
    await escribirYEnviar(raiz, 'Hola');
    const re = boton(raiz, TEXTOS_CHAT.reintentar);
    assert.equal(visible(re), true);
    cajaTexto(raiz).value = 'Hola, ya llegué';
    await cajaTexto(raiz).disparar('input');
    await boton(raiz, TEXTOS_CHAT.enviar).disparar('click');
    await esperarAvisos();
    assert.deepEqual(lotesQueEntraron(base).map((l) => l.ops.find((o) => o.tipo === 'set').datos.texto), ['Hola, ya llegué']);
    cajaTexto(raiz).value = 'Hola';
    await cajaTexto(raiz).disparar('input');
    assert.equal(visible(re), false, 'el envío viejo ya no existe');
    await re.disparar('click');
    await esperarAvisos();
    assert.equal(lotesQueEntraron(base).length, 1, 'no sale el viejo duplicado');
    ctl.cerrar();
  });

  test('(b) desmarcar «original» después de un fallo esconde «Reintentar»: lo que sale es la foto redibujada, nunca el original', async () => {
    const base = crearFirestoreChat({ frenoLotes: 6 });   // el freno niega los 6 intentos
    sembrarConv(base);
    const alm = crearStorageChat();
    const { raiz, ctl } = await montarApp({ como: 'tecnico', base, alm, hash: '#c=' + C });
    casilla(raiz).checked = true;
    await casilla(raiz).disparar('change');
    const original = MUESTRAS.jpegConExif();
    await elegir(raiz, [archivoDe(original, 'placa.jpg', 'image/jpeg')], 'foto');
    await escribirYEnviar(raiz, 'Placa');
    const re = boton(raiz, TEXTOS_CHAT.reintentar);
    assert.equal(visible(re), true);
    casilla(raiz).checked = false;
    await casilla(raiz).disparar('change');
    assert.equal(visible(re), false, 'la casilla cambió: sin «Reintentar»');
    await boton(raiz, TEXTOS_CHAT.enviar).disparar('click');
    await esperarAvisos();
    const entro = lotesQueEntraron(base);
    assert.equal(entro.length, 1);
    const adj = entro[0].ops.find((o) => o.tipo === 'set').datos.adjuntos[0];
    const ruta = 'chat/' + C + '/' + T + '/' + msgIdDe(entro[0]) + '/' + adj.id;
    const bytes = await alm.bytes(ruta);
    assert.notEqual(bytes.length, original.length, 'no es el original');
    assert.equal(adj.bytes, 2000, 'la foto redibujada (sin Exif)');
    ctl.cerrar();
  });
});

describe('pantalla-4: abrir una conversación que falla vuelve a la lista', () => {
  test('por el ancla, una conversación que no existe: se quita el ancla y se vuelve a la lista con el aviso arriba', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const malo = T + '__msjZzz9';
    const { raiz, ctl, w } = await montarApp({ como: 'tecnico', base, hash: '#c=' + malo });
    const app = porClase(raiz, 'msj-app')[0];
    assert.match(app.className, /msj-app--lista/);
    assert.ok(!/msj-app--conv/.test(app.className));
    assert.equal(w.location.hash, '', 'se quitó el ancla');
    const colLista = porClase(raiz, 'msj-col-lista')[0];
    assert.ok(porClase(colLista, 'msj-lista-aviso')[0].textContent.includes(TEXTOS_APP.noExiste), 'el aviso, arriba de la lista');
    assert.equal(boton(colLista, TEXTOS_APP.reintentar), undefined, 'no fue la red: sin «Reintentar»');
    assert.equal(porClase(raiz, 'msj-conv-btn').length, 1, 'la lista sigue ahí');
    revisarVista(raiz);
    ctl.cerrar();
  });

  test('después de abrir otra desde la lista (la página puso su entrada en el historial), un ancla que falla NO va «atrás» (no reabre la anterior)', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const { raiz, ctl, w } = await montarApp({ como: 'tecnico', base });
    await porClase(raiz, 'msj-conv-btn')[0].disparar('click');
    await esperarAvisos();
    assert.equal(convDelAncla(w.location.hash), C);
    w.pasos.length = 0;
    w.location.hash = '#c=' + T + '__msjZzz9';
    await w.disparar('hashchange');
    await esperarAvisos();
    assert.deepEqual(w.pasos, ['reemplazar'], 'se reemplaza la entrada; ir atrás reabriría la conversación anterior');
    assert.equal(w.location.hash, '');
    assert.match(porClase(raiz, 'msj-app')[0].className, /msj-app--lista/);
    assert.ok(porClase(raiz, 'msj-lista-aviso')[0].textContent.includes(TEXTOS_APP.noExiste));
    ctl.cerrar();
  });

  test('sin señal al abrir: aviso arriba de la lista con «Reintentar», que la abre cuando vuelve la red', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const { raiz, ctl } = await montarApp({ como: 'tecnico', base });
    base.desconectar();
    await esperarAvisos();
    await ctl.abrir(C);
    const app = porClase(raiz, 'msj-app')[0];
    assert.match(app.className, /msj-app--lista/);
    const avisoL = porClase(raiz, 'msj-lista-aviso')[0];
    assert.match(avisoL.textContent, /No hay conexión con la plataforma/);
    base.conectar();
    await esperarAvisos();
    await boton(avisoL, TEXTOS_APP.reintentar).disparar('click');
    await esperarAvisos();
    assert.match(app.className, /msj-app--conv/);
    assert.equal(porClase(raiz, 'msj-conv').length, 1);
    assert.equal(avisoL.textContent, '', 'al abrir, el aviso se va');
    ctl.cerrar();
  });
});

describe('pantalla-5 y pantalla-10: al abrir se ve la caja; «Visto» solo si de verdad se ve', () => {
  test('computador (el hilo se desplaza por dentro): al abrir, la página se desplaza UNA vez para que la caja y el último se vean', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    for (let i = 1; i <= 8; i++) sembrarMensaje(base, i, { de: i % 2 ? SESIONES.admin : SESIONES.tecnico });
    document.medidas = { 'msj-hilo': { scrollHeight: 1000, clientHeight: 400 } };
    const { raiz, ctl } = await montarApp({ como: 'admin', base, hash: '#c=' + C });
    await hasta(() => burbujasDe(raiz).length === 8);
    const finVista = porClase(raiz, 'msj-fin')[0];
    const pagina = () => document.desplazados.filter((x) => x.el === finVista);
    assert.equal(porClase(raiz, 'msj-hilo')[0].scrollTop, 1000, 'el hilo, al final');
    assert.deepEqual(pagina().map((x) => x.op), [{ block: 'nearest' }], 'la página, una vez');
    sembrarMensaje(base, 9, { de: SESIONES.tecnico });
    await hasta(() => burbujasDe(raiz).length === 9);
    assert.equal(pagina().length, 1, 'un mensaje nuevo no mueve la página');
    ctl.cerrar();
  });

  test('con la ventana SIN foco no se marca «Visto»; al volver el foco, se marca', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    sembrarMensaje(base, 1, { de: SESIONES.admin, texto: 'Por favor confirme' });
    document.hasFocus = () => false;
    const { raiz, ctl, w } = await montarApp({ como: 'tecnico', base, hash: '#c=' + C });
    await hasta(() => burbujasDe(raiz).length === 1);
    await esperarAvisos();
    assert.equal(marcasLeido(base).length, 0, 'sin foco: no marca');
    document.hasFocus = () => true;
    await w.disparar('focus');
    await hasta(() => marcasLeido(base).length === 1);
    ctl.cerrar();
  });

  /** Una conversación con algo nuevo para el técnico y los marcadores del final que observa la vista. */
  async function conMarcadores(extra = {}) {
    const base = crearFirestoreChat();
    sembrarConv(base);
    sembrarMensaje(base, 1, { de: SESIONES.admin, texto: 'Por favor confirme' });
    const llamadas = []; const observados = [];
    const crearObservador = (cb) => { llamadas.push(cb); return { observe: (el) => observados.push(el), unobserve() {}, disconnect() {} }; };
    const cruzar = (entradas) => { for (const cb of llamadas) cb(entradas); };
    const r = await montarApp({ como: 'tecnico', base, hash: '#c=' + C, crearObservador, ...extra });
    await hasta(() => burbujasDe(r.raiz).length === 1);
    await esperarAvisos();
    const finHilo = observados.find((el) => el.className === 'msj-fin-hilo');
    const finVista = observados.find((el) => el.className === 'msj-fin');
    assert.ok(finHilo && finVista);
    return { ...r, cruzar, finHilo, finVista };
  }

  for (const [como, posicionCaja] of [['celular (caja fija, sticky)', 'sticky'], ['sin poder medir la caja (se supone fija)', undefined]]) {
    test('«Visto» ' + como + ': solo cuando el final del hilo Y el final de la vista están en pantalla (IntersectionObserver)', async () => {
      const { base, ctl, cruzar, finHilo, finVista } = await conMarcadores({ posicionCaja });
      assert.equal(marcasLeido(base).length, 0, 'sin saber si el final se ve: no marca');
      cruzar([{ target: finHilo, isIntersecting: true }]);
      await esperarAvisos();
      assert.equal(marcasLeido(base).length, 0, 'el final del hilo se ve, pero la caja fija lo tapa (la página no llegó al final)');
      cruzar([{ target: finVista, isIntersecting: true }]);
      await hasta(() => marcasLeido(base).length === 1);
      ctl.cerrar();
    });
  }

  test('R5 · computador (la caja NO es fija): basta con ver el final del hilo, aunque la página suba unos píxeles y el final de la vista quede fuera', async () => {
    const { base, ctl, cruzar, finHilo, finVista } = await conMarcadores({ posicionCaja: 'static' });
    assert.equal(marcasLeido(base).length, 0, 'sin saber si el final del hilo se ve: no marca');
    cruzar([{ target: finVista, isIntersecting: true }]);
    await esperarAvisos();
    assert.equal(marcasLeido(base).length, 0, 'el final de la vista solo no basta (el final del hilo no se ve)');
    cruzar([{ target: finVista, isIntersecting: false }, { target: finHilo, isIntersecting: true }]);
    await hasta(() => marcasLeido(base).length === 1);
    ctl.cerrar();
  });

  test('R5 · tocar en la lista la conversación que YA está abierta vuelve a intentar «Visto» (con la pestaña a la vista y el foco)', async () => {
    document.hasFocus = () => false;
    const { base, raiz, ctl, cruzar, finHilo } = await conMarcadores({ posicionCaja: 'static' });
    cruzar([{ target: finHilo, isIntersecting: true }]);
    await esperarAvisos();
    assert.equal(marcasLeido(base).length, 0, 'sin foco: no marca');
    const enLista = () => { const b = porClase(raiz, 'msj-conv-btn'); assert.equal(b.length, 1); return b[0]; };
    const vista = porClase(raiz, 'msj-conv')[0];
    // La ventana recupera el foco SIN avisar (el evento focus no llegó): tocar la conversación abierta la marca.
    document.hasFocus = () => true;
    await enLista().disparar('click');
    await hasta(() => marcasLeido(base).length === 1);
    assert.equal(porClase(raiz, 'msj-conv')[0], vista, 'la misma vista (no se volvió a montar)');
    // Con la pestaña escondida, tocarla no marca (marcar() sigue exigiendo pestaña visible y foco).
    document.visibilityState = 'hidden';
    sembrarMensaje(base, 2, { de: SESIONES.admin, texto: 'Otro' });
    await hasta(() => burbujasDe(raiz).length === 2);
    await esperarAvisos();
    assert.equal(marcasLeido(base).length, 1, 'llegó otro con la pestaña escondida: no marca');
    await enLista().disparar('click');
    await esperarAvisos(); await esperarAvisos();
    assert.equal(marcasLeido(base).length, 1, 'pestaña escondida: tocarla no marca');
    document.visibilityState = 'visible';   // sin el evento visibilitychange
    await enLista().disparar('click');
    await hasta(() => marcasLeido(base).length === 2);
    ctl.cerrar();
  });
});

describe('pantalla-6: repintar no saca ni vuelve a meter lo que ya está (el foco se conserva)', () => {
  test('hilo: llega un mensaje y el botón enfocado de una burbuja vieja sigue con el foco; ninguna fila vieja se reinserta', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const alm = crearStorageChat();
    sembrarMensaje(base, 1, { de: SESIONES.tecnico, texto: 'Va el acta', adjuntos: [{ id: idArch('P'), nombre: 'acta.pdf', tipo: 'application/pdf', bytes: 60, mini: false }] });
    sembrarMensaje(base, 2, { de: SESIONES.admin, texto: 'Recibida' });
    const { raiz, ctl } = await montarApp({ como: 'admin', base, alm, hash: '#c=' + C });
    await hasta(() => burbujasDe(raiz).length === 2);
    const filasViejas = porClase(raiz, 'msj-fila');
    const descargar = boton(raiz, TEXTOS_CHAT.descargar + ' · ');
    descargar.focus();
    document.quitados.length = 0;
    sembrarMensaje(base, 3, { de: SESIONES.tecnico, texto: 'Otro mensaje' });
    await hasta(() => burbujasDe(raiz).length === 3);
    assert.equal(document.activeElement, descargar, 'el foco sigue en el botón');
    assert.deepEqual(document.quitados.filter((n) => filasViejas.includes(n)), [], 'ninguna fila vieja salió del documento');
    assert.deepEqual(porClase(raiz, 'msj-burbuja-texto').map((x) => x.textContent), ['Va el acta', 'Recibida', 'Otro mensaje']);
    ctl.cerrar();
  });

  test('lista: cambia una conversación y el botón enfocado (aunque suba al primer lugar) es el MISMO y conserva el foco', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const T2 = 'msjTecnico2';
    const C2 = A + '__' + T2;
    base.poner('chat_conv/' + C2, documentoConversacion({ yo: SESIONES.admin, otro: { uid: T2, nombre: 'Otra Prueba' }, ts: MARCA_TS }));
    sembrarMensaje(base, 1, { de: SESIONES.tecnico, texto: 'Hola' });   // C queda arriba
    const { raiz, ctl } = await montarApp({ como: 'admin', base });
    await hasta(() => porClase(raiz, 'msj-conv-btn').length === 2);
    const nombres = () => porClase(raiz, 'msj-conv-nombre').map((x) => x.textContent);
    assert.deepEqual(nombres(), ['Técnico Prueba', 'Otra Prueba']);
    const otra = porClase(raiz, 'msj-conv-btn')[1];
    otra.focus();
    document.quitados.length = 0;
    base.poner('chat_conv/' + C2, { ...base.leer('chat_conv/' + C2), actualizadoEn: MARCA_TS });   // sube al primer lugar
    await hasta(() => nombres()[0] === 'Otra Prueba');
    assert.equal(porClase(raiz, 'msj-conv-btn')[0], otra, 'el mismo botón (no se rehízo)');
    assert.equal(document.activeElement, otra, 'conserva el foco');
    // Otra conversación sube al primer lugar: el botón enfocado no se mueve de su sitio relativo ni pierde el foco.
    sembrarMensaje(base, 2, { de: SESIONES.tecnico, texto: 'Otro' });
    await hasta(() => nombres()[0] === 'Técnico Prueba');
    assert.equal(document.activeElement, otra);
    // Un cambio que NO cambia el orden (un mensaje más en la de arriba): no se saca ni se vuelve a meter ningún botón.
    const items = porClase(raiz, 'msj-lista-item');
    document.quitados.length = 0;
    sembrarMensaje(base, 3, { de: SESIONES.tecnico, texto: 'Uno más' });
    await hasta(() => porClase(raiz, 'msj-conv-resumen')[0].textContent === 'Uno más');
    assert.deepEqual(document.quitados.filter((n) => items.includes(n)), [], 'ningún botón salió del documento');
    assert.equal(document.activeElement, otra);
    revisarVista(raiz);
    ctl.cerrar();
  });
});

describe('pantalla-8: sin señal no se espera a ciegas', () => {
  test('«Cancelar envío» mientras sube: queda «Reintentar», que sigue con el MISMO envío', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const alm = crearStorageChat({ colgarSubidas: true });
    const { raiz, ctl } = await montarApp({ como: 'tecnico', base, alm, hash: '#c=' + C });
    await elegir(raiz, [pdf('acta.pdf')]);
    cajaTexto(raiz).value = 'Va el acta';
    const p = boton(raiz, TEXTOS_CHAT.enviar).disparar('click');
    await hasta(() => alm.colgadasAhora() === 1);
    const cancelar = boton(raiz, TEXTOS_CHAT.cancelarEnvio);
    assert.equal(visible(cancelar), true);
    await cancelar.disparar('click');
    await p;
    assert.ok(raiz.textContent.includes(TEXTOS_CHAT.envioCancelado));
    const re = boton(raiz, TEXTOS_CHAT.reintentar);
    assert.equal(visible(re), true);
    assert.equal(visible(porClase(raiz, 'msj-envio')[0]), false);
    assert.equal(lotesMensaje(base).length, 0);
    alm.opciones.colgarSubidas = false;
    await re.disparar('click');
    await esperarAvisos();
    assert.equal(lotesQueEntraron(base).length, 1);
    const cancelada = alm.subidas.find((x) => x.resultado === 'cancelada').ruta;
    assert.deepEqual(alm.subidas.filter((x) => x.resultado === 'subido').map((x) => x.ruta), [cancelada], 'mismos ids');
    revisarVista(raiz);
    ctl.cerrar();
  });

  test('sin avance: la línea de resumen y la fila dicen «Esperando conexión…»; sin «Cancelar» para un mensaje de solo texto', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const alm = crearStorageChat({ colgarSubidas: true });
    const { raiz, ctl } = await montarApp({ como: 'tecnico', base, alm, hash: '#c=' + C, repoExtra: { sinAvanceMs: 5 } });
    await elegir(raiz, [pdf('acta.pdf')]);
    cajaTexto(raiz).value = 'Va el acta';
    const p = boton(raiz, TEXTOS_CHAT.enviar).disparar('click');
    await hasta(() => porClase(raiz, 'msj-envio-resumen')[0].textContent.startsWith(TEXTOS_CHAT.esperandoConexion));
    assert.equal(porClase(raiz, 'msj-envio-resumen')[0].textContent, TEXTOS_CHAT.esperandoConexion + ' (1 de 1)');
    assert.equal(porClase(raiz, 'msj-progreso-fase')[0].textContent, TEXTOS_CHAT.esperandoConexion);
    await boton(raiz, TEXTOS_CHAT.cancelarEnvio).disparar('click');
    await p;
    ctl.cerrar();
  });

  test('sin señal y con archivos: el aviso sale de una (sin subir nada) y queda «Reintentar»', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const alm = crearStorageChat();
    const { raiz, ctl } = await montarApp({ como: 'tecnico', base, alm, hash: '#c=' + C, repoExtra: { navegador: { onLine: false } } });
    await elegir(raiz, [pdf('acta.pdf')]);
    await escribirYEnviar(raiz, 'Va el acta');
    assert.ok(raiz.textContent.includes(TEXTOS_CHAT.sinSenalArchivos));
    assert.equal(alm.subidas.length, 0);
    assert.equal(visible(boton(raiz, TEXTOS_CHAT.reintentar)), true);
    ctl.cerrar();
  });
});

describe('datos-3: los avisos del envío no se pierden en «pendiente»', () => {
  test('la foto que se fue como original (con GPS) lo dice en «pendiente» y otra vez al confirmarse', async () => {
    const base = crearFirestoreChat({ colgarLotes: true });
    sembrarConv(base);
    const { raiz, ctl } = await montarApp({
      como: 'tecnico', base, hash: '#c=' + C,
      repoExtra: { tiempoLoteMs: 40, prepararImagen: async () => { throw new Error('el navegador no abre HEIC'); } }
    });
    await elegir(raiz, [archivoDe(MUESTRAS.heic(), 'placa.heic', 'image/heic')], 'foto');
    await escribirYEnviar(raiz, 'Placa');
    const estadoTxt = () => porClase(raiz, 'msj-estado')[0].textContent;
    assert.ok(estadoTxt().includes(TEXTOS_CONVERSACION.quedoPendiente));
    assert.ok(estadoTxt().includes(TEXTOS_CHAT.fotoComoArchivo), 'el aviso del GPS también en «pendiente»');
    base.confirmarPendientes();
    await hasta(() => !estadoTxt().includes(TEXTOS_CONVERSACION.quedoPendiente));
    assert.ok(estadoTxt().includes(TEXTOS_CHAT.fotoComoArchivo), 'y otra vez al confirmarse');
    ctl.cerrar();
  });
});

describe('pantalla-9: miniatura y visor', () => {
  test('«Bajando…» sobre la miniatura; el visor toma y devuelve el foco, atrapa Tab, Escape lo cierra; «atrás» cierra el VISOR y no la conversación', async () => {
    let soltar;
    const retenida = new Promise((ok) => { soltar = ok; });
    const envolverRepo = (r) => ({ ...r, bajarArchivo: async (c, m, a, o) => { if (!(o && o.mini)) await retenida; return r.bajarArchivo(c, m, a, o); } });
    const base = crearFirestoreChat();
    sembrarConv(base);
    const alm = crearStorageChat();
    const msgId = idMsg(1);
    sembrarMensaje(base, msgId, { de: SESIONES.tecnico, texto: '', adjuntos: [{ id: idArch('F'), nombre: 'placa.jpg', tipo: 'image/jpeg', bytes: 900, mini: true }] });
    alm.poner('chat/' + C + '/' + T + '/' + msgId + '/' + idArch('F'), jpeg({ largo: 900 }));
    alm.poner('chat/' + C + '/' + T + '/' + msgId + '/' + idArch('F') + '_mini', jpeg({ largo: 200 }));
    const { raiz, ctl, w } = await montarApp({ como: 'admin', base, alm, hash: '#c=' + C, envolverRepo });
    await hasta(() => porClase(raiz, 'msj-adj-mini-img').length === 1);
    const mini = porClase(raiz, 'msj-adj-mini')[0];
    mini.focus();
    const clic = mini.disparar('click');
    await esperarAvisos();
    const marca = porClase(raiz, 'msj-adj-bajando');
    assert.equal(marca.length, 1);
    assert.equal(marca[0].textContent, 'Bajando…');
    assert.equal(mini.getAttribute('aria-busy'), 'true');
    soltar();
    await clic;
    await hasta(() => porClase(raiz, 'msj-visor').length === 1);
    assert.equal(porClase(raiz, 'msj-adj-bajando').length, 0);
    const visor = porClase(raiz, 'msj-visor')[0];
    const [bajar, cerrar] = botones(visor);
    assert.equal(document.activeElement, cerrar, 'el foco entra al visor');
    await tecla('Tab');
    assert.equal(document.activeElement, bajar, 'Tab no sale del visor');
    await tecla('Tab', { shiftKey: true });
    assert.equal(document.activeElement, cerrar);
    await tecla('Escape');
    assert.equal(porClase(raiz, 'msj-visor').length, 0, 'Escape lo cierra');
    assert.equal(document.activeElement, mini, 'el foco vuelve a la miniatura');
    assert.deepEqual(w.pasos, ['empujar', 'atras'], 'el visor puso y quitó su entrada del historial');
    // «Atrás» del navegador con el visor abierto: se cierra el visor; la conversación sigue abierta.
    await mini.disparar('click');
    await hasta(() => porClase(raiz, 'msj-visor').length === 1);
    w.history.back();
    await esperarAvisos();
    assert.equal(porClase(raiz, 'msj-visor').length, 0);
    assert.equal(porClase(raiz, 'msj-conv').length, 1, 'la conversación sigue');
    assert.equal(convDelAncla(w.location.hash), C);
    revisarVista(raiz);
    ctl.cerrar();
  });
});

describe('reglas-1 en pantalla y caché', () => {
  test('un archivo subido DESPUÉS del mensaje lo dice bajo el adjunto: «Archivo agregado después del envío (dd/mm hh:mm)»', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const alm = crearStorageChat();
    const msgId = idMsg(1);
    const adj = (c, nombre) => ({ id: idArch(c), nombre, tipo: 'application/pdf', bytes: MUESTRAS.pdf().length, mini: false });
    sembrarMensaje(base, msgId, { de: SESIONES.tecnico, texto: '', adjuntos: [adj('A', 'a-tiempo.pdf'), adj('B', 'tarde.pdf')] });
    const en = base.leer(RUTA_C + '/mensajes/' + msgId).en;
    const tarde = en + 2 * 60 * 60 * 1000;
    const ruta = (c) => 'chat/' + C + '/' + T + '/' + msgId + '/' + idArch(c);
    alm.poner(ruta('A'), MUESTRAS.pdf(), 'application/octet-stream', { timeCreated: new Date(en - 1000).toISOString() });
    alm.poner(ruta('B'), MUESTRAS.pdf(), 'application/octet-stream', { timeCreated: new Date(tarde).toISOString() });
    const { raiz, ctl } = await montarApp({ como: 'admin', base, alm, hash: '#c=' + C });
    await hasta(() => porClase(raiz, 'msj-adj').length === 2);
    for (const b of botones(raiz).filter((x) => x.textContent.startsWith(TEXTOS_CHAT.descargar + ' · '))) await b.disparar('click');
    const [a, b] = porClase(raiz, 'msj-adj');
    const marca = porClase(b, 'msj-adj-tarde')[0];
    // La hora de subida puede llegar después del blob (subidoEnMsPromesa): se espera a que se marque.
    await hasta(() => visible(marca));
    await esperarAvisos();
    assert.equal(visible(porClase(a, 'msj-adj-tarde')[0]), false, 'a tiempo: nada');
    assert.equal(marca.textContent, textoArchivoAgregadoDespues(tarde));
    assert.match(marca.textContent, /^Archivo agregado después del envío \(\d\d\/\d\d \d\d:\d\d\)$/);
    revisarVista(raiz);
    ctl.cerrar();
  });

  /**
   * R2 · el contrato de bajarArchivo: resuelve apenas llega el blob y trae subidoEnMs (número, si la hora ya se
   * conoce) o null y subidoEnMsPromesa (nunca rechaza; null si no se supo). El doble envuelve al repo real y entrega
   * la forma que se le pida, con la promesa en manos de la prueba.
   */
  function repoConHora(formas) {
    const promesas = new Map();   // nombre (o nombre#mini) → resolver de su subidoEnMsPromesa
    const envolverRepo = (r) => ({
      ...r,
      bajarArchivo: async (c, msg, adj, op = {}) => {
        const x = await r.bajarArchivo(c, msg, adj, op);
        const clave = adj.nombre + (op.mini ? '#mini' : '');
        const forma = formas[clave] || { tipo: 'promesa' };
        if (forma.tipo === 'numero') return { ...x, subidoEnMs: forma.ms, subidoEnMsPromesa: new Promise(() => {}) };
        let resolver;
        const p = new Promise((ok) => { resolver = ok; });
        promesas.set(clave, resolver);
        return { ...x, subidoEnMs: null, subidoEnMsPromesa: p };
      }
    });
    return { envolverRepo, promesas };
  }
  async function conHora(formas, adjuntos) {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const alm = crearStorageChat();
    const msgId = idMsg(1);
    sembrarMensaje(base, msgId, { de: SESIONES.tecnico, texto: '', adjuntos: adjuntos.map((x) => ({ id: x.id, nombre: x.nombre, tipo: x.tipo, bytes: x.bytes.length, mini: !!x.mini })) });
    for (const x of adjuntos) {
      alm.poner('chat/' + C + '/' + T + '/' + msgId + '/' + x.id, x.bytes);
      if (x.mini) alm.poner('chat/' + C + '/' + T + '/' + msgId + '/' + x.id + '_mini', x.mini);
    }
    const en = base.leer(RUTA_C + '/mensajes/' + msgId).en;
    const { envolverRepo, promesas } = repoConHora(typeof formas === 'function' ? formas(en) : formas);
    const r = await montarApp({ como: 'admin', base, alm, hash: '#c=' + C, envolverRepo });
    await hasta(() => porClase(r.raiz, 'msj-adj').length === adjuntos.length);
    const marcaDe = (nombre) => porClase(r.raiz, 'msj-adj').find((x) => porClase(x, 'msj-adj-nombre')[0].textContent === nombre)
      .querySelectorAll('.msj-adj-tarde')[0];
    return { ...r, en, promesas, marcaDe };
  }
  const pdfDe = (c, nombre) => ({ id: idArch(c), nombre, tipo: 'application/pdf', bytes: MUESTRAS.pdf() });

  test('R2 · la hora llega DESPUÉS del blob (subidoEnMs null + subidoEnMsPromesa): se marca cuando llega; null no marca nada', async () => {
    const { raiz, ctl, en, promesas, marcaDe } = await conHora({}, [pdfDe('A', 'tarde.pdf'), pdfDe('B', 'sin-hora.pdf'), pdfDe('C', 'a-tiempo.pdf')]);
    for (const b of botones(raiz).filter((x) => x.textContent.startsWith(TEXTOS_CHAT.descargar + ' · '))) await b.disparar('click');
    await hasta(() => promesas.size === 3);
    await esperarAvisos();
    for (const n of ['tarde.pdf', 'sin-hora.pdf', 'a-tiempo.pdf']) assert.equal(visible(marcaDe(n)), false, n + ': la hora todavía no llega');
    const tarde = en + 3 * 60 * 60 * 1000;
    promesas.get('tarde.pdf')(tarde);
    promesas.get('sin-hora.pdf')(null);
    promesas.get('a-tiempo.pdf')(en - 5000);
    await hasta(() => visible(marcaDe('tarde.pdf')));
    await esperarAvisos();
    assert.equal(marcaDe('tarde.pdf').textContent, textoArchivoAgregadoDespues(tarde));
    assert.equal(visible(marcaDe('sin-hora.pdf')), false, 'no se supo la hora: nada');
    assert.equal(visible(marcaDe('a-tiempo.pdf')), false, 'a tiempo: nada');
    revisarVista(raiz);
    ctl.cerrar();
  });

  test('R2 · si la hora ya se conoce (subidoEnMs es número) se marca de una, sin esperar la promesa; también en la miniatura', async () => {
    const formas = (en) => ({
      'tarde.pdf': { tipo: 'numero', ms: en + 2 * 60 * 60 * 1000 },
      'placa.jpg#mini': { tipo: 'numero', ms: en + 90 * 60 * 1000 }
    });
    const { raiz, ctl, en, marcaDe } = await conHora(formas, [pdfDe('A', 'tarde.pdf'), { id: idArch('F'), nombre: 'placa.jpg', tipo: 'image/jpeg', bytes: jpeg({ largo: 900 }), mini: jpeg({ largo: 200 }) }]);
    await hasta(() => porClase(raiz, 'msj-adj-mini-img').length === 1);   // sin IntersectionObserver, la miniatura baja de una
    await hasta(() => visible(marcaDe('placa.jpg')));
    assert.equal(marcaDe('placa.jpg').textContent, textoArchivoAgregadoDespues(en + 90 * 60 * 1000));
    await boton(raiz, TEXTOS_CHAT.descargar + ' · ').disparar('click');
    await hasta(() => visible(marcaDe('tarde.pdf')));
    assert.equal(marcaDe('tarde.pdf').textContent, textoArchivoAgregadoDespues(en + 2 * 60 * 60 * 1000));
    revisarVista(raiz);
    ctl.cerrar();
  });

  test('R2 · la hora que llega con la conversación YA cerrada no toca nada', async () => {
    const { raiz, ctl, en, promesas, marcaDe } = await conHora({}, [pdfDe('A', 'tarde.pdf')]);
    await boton(raiz, TEXTOS_CHAT.descargar + ' · ').disparar('click');
    await hasta(() => promesas.has('tarde.pdf'));
    const marca = marcaDe('tarde.pdf');
    ctl.volver();
    assert.equal(porClase(raiz, 'msj-conv').length, 0, 'la conversación se cerró');
    promesas.get('tarde.pdf')(en + 3 * 60 * 60 * 1000);
    await esperarAvisos(); await esperarAvisos();
    assert.equal(marca.hidden, true, 'la vista ya no está: no se marca');
    assert.equal(marca.textContent, '');
    ctl.cerrar();
  });

  test('al salir de la conversación se sueltan solo los archivos GRANDES: las miniaturas no se vuelven a bajar', async () => {
    const llamadas = [];
    const envolverRepo = (r) => ({
      ...r,
      soltarArchivosGrandes: (c) => { llamadas.push(['grandes', c]); return r.soltarArchivosGrandes(c); },
      olvidarArchivos: (c) => { llamadas.push(['todo', c]); return r.olvidarArchivos(c); }
    });
    const base = crearFirestoreChat();
    sembrarConv(base);
    const alm = crearStorageChat();
    const msgId = idMsg(1);
    sembrarMensaje(base, msgId, { de: SESIONES.tecnico, texto: '', adjuntos: [{ id: idArch('F'), nombre: 'placa.jpg', tipo: 'image/jpeg', bytes: 900, mini: true }] });
    alm.poner('chat/' + C + '/' + T + '/' + msgId + '/' + idArch('F'), jpeg({ largo: 900 }));
    alm.poner('chat/' + C + '/' + T + '/' + msgId + '/' + idArch('F') + '_mini', jpeg({ largo: 200 }));
    const { raiz, ctl } = await montarApp({ como: 'admin', base, alm, hash: '#c=' + C, envolverRepo });
    await hasta(() => porClase(raiz, 'msj-adj-mini-img').length === 1);
    ctl.volver();
    assert.deepEqual(llamadas, [['grandes', C]]);
    await ctl.abrir(C);
    await hasta(() => porClase(raiz, 'msj-adj-mini-img').length === 1);
    assert.equal(alm.descargas.filter((d) => d.ruta.endsWith('_mini')).length, 1, 'la miniatura no se volvió a bajar');
    ctl.cerrar();
  });
});

describe('datos-2 en pantalla: la ventana en vivo sin hueco', () => {
  test('más de 50 mensajes nuevos mientras no se escuchaba: queda la ventana (sin hueco) y «anteriores» sigue desde ella', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    for (let i = 1; i <= 60; i++) sembrarMensaje(base, i, { de: i % 2 ? SESIONES.admin : SESIONES.tecnico });
    const { raiz, ctl, w } = await montarApp({ como: 'tecnico', base, hash: '#c=' + C });
    await hasta(() => burbujasDe(raiz).length === 50);
    await boton(raiz, TEXTOS_CHAT.verAnteriores).disparar('click');
    assert.equal(burbujasDe(raiz).length, 60);
    await w.disparar('pagehide');
    for (let i = 61; i <= 115; i++) sembrarMensaje(base, i, { de: SESIONES.admin });
    await w.disparar('pageshow', { persisted: true });
    await hasta(() => porClase(raiz, 'msj-burbuja-texto').some((x) => x.textContent === 'Mensaje 115'));
    const numeros = () => porClase(raiz, 'msj-burbuja-texto').map((x) => Number(x.textContent.replace('Mensaje ', '')));
    const seguidos = (ns) => ns.every((n, i) => i === 0 || n === ns[i - 1] + 1);
    assert.ok(seguidos(numeros()), 'sin hueco: ' + numeros().join(','));
    assert.deepEqual([numeros()[0], numeros().length], [66, 50]);
    const ver = boton(raiz, TEXTOS_CHAT.verAnteriores);
    assert.equal(visible(ver), true);
    await ver.disparar('click');
    assert.ok(seguidos(numeros()));
    assert.deepEqual([numeros()[0], numeros()[numeros().length - 1]], [16, 115]);
    revisarVista(raiz);
    ctl.cerrar();
  });
});

describe('E1: un envío que falla porque falta el acuerdo vuelve a mostrar el acuerdo', () => {
  test('el acuerdo (en dos pasos) tapa la pantalla sin desmontarla; al aceptarlo vuelve la conversación con el borrador y «Reintentar», que envía', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    let negar = 1;
    const aceptaciones = [];
    const envolverRepo = (r) => ({
      ...r,
      // La primera vez, la regla dice que falta el acuerdo vigente (como data/mensajes.js: ErrorChat 'acuerdo', con su envío).
      enviar: async (c, envio, alProgreso) => {
        if (negar > 0) { negar -= 1; throw Object.assign(new ErrorChat('acuerdo'), { envio }); }
        return r.enviar(c, envio, alProgreso);
      },
      aceptarAcuerdo: async () => { aceptaciones.push(1); return r.aceptarAcuerdo(); }
    });
    const { raiz, ctl } = await montarApp({ como: 'tecnico', base, hash: '#c=' + C, envolverRepo });
    const vista = porClase(raiz, 'msj-conv')[0];
    assert.ok(vista);
    await escribirYEnviar(raiz, 'Hola, ya llegué a la subestación');
    const contenido = porClase(raiz, 'msj-contenido')[0];
    const otraVez = porClase(raiz, 'msj-acuerdo-otra-vez')[0];
    await hasta(() => contenido.hidden === true);
    assert.equal(visible(otraVez), true, 'el acuerdo, a la vista');
    assert.ok(document.desplazados.some((x) => x.el === otraVez && x.op && x.op.block === 'start'), 'la página sube al acuerdo');
    assert.match(otraVez.textContent, new RegExp(ACUERDO_CHAT.titulo));
    for (const linea of ACUERDO_CHAT.texto.split('\n')) assert.ok(otraVez.textContent.includes(linea), 'línea del acuerdo: ' + linea.slice(0, 30));
    assert.equal(porClase(raiz, 'msj-conv')[0], vista, 'la conversación sigue montada (escondida), no se desmontó');
    assert.equal(cajaTexto(raiz).value, 'Hola, ya llegué a la subestación', 'el borrador no se pierde');
    assert.equal(lotesMensaje(base).length, 0);
    revisarVista(raiz);
    // El mismo flujo de la primera vez: «Acepto» → «Confirmar: acepto el acuerdo».
    const confirmar = boton(otraVez, TEXTOS_CHAT.confirmarAcepto);
    assert.equal(visible(confirmar), false, 'el segundo paso nace escondido');
    await boton(otraVez, TEXTOS_CHAT.acepto).disparar('click');
    await confirmar.disparar('click');
    await hasta(() => contenido.hidden === false);
    assert.equal(aceptaciones.length, 1);
    assert.equal(otraVez.hidden, true);
    assert.equal(otraVez.childNodes.length, 0, 'el acuerdo se retira');
    assert.equal(porClase(raiz, 'msj-conv')[0], vista, 'vuelve la MISMA conversación');
    assert.equal(cajaTexto(raiz).value, 'Hola, ya llegué a la subestación');
    assert.ok(document.desplazados.some((x) => x.el === porClase(raiz, 'msj-col-conv')[0] && x.op && x.op.block === 'end'), 'la página vuelve a la caja para escribir');
    const reintentar = boton(raiz, TEXTOS_CHAT.reintentar);
    assert.equal(visible(reintentar), true, 'el envío que falló, con su «Reintentar»');
    await reintentar.disparar('click');
    await hasta(() => lotesQueEntraron(base).length === 1);
    await esperarAvisos();
    assert.equal(cajaTexto(raiz).value, '', 'salió: la caja queda vacía');
    revisarVista(raiz);
    ctl.cerrar();
  });

  test('otros errores de envío NO muestran el acuerdo', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const envolverRepo = (r) => ({ ...r, enviar: async (c, envio) => { throw Object.assign(new ErrorChat('red'), { envio }); } });
    const { raiz, ctl } = await montarApp({ como: 'tecnico', base, hash: '#c=' + C, envolverRepo });
    await escribirYEnviar(raiz, 'Hola');
    await hasta(() => visible(boton(raiz, TEXTOS_CHAT.reintentar)));
    assert.equal(porClase(raiz, 'msj-contenido')[0].hidden, false);
    assert.equal(porClase(raiz, 'msj-acuerdo-otra-vez')[0].hidden, true);
    ctl.cerrar();
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Cierre del 2026-12-14 (R3b, E1b) y arreglo de la cédula (M1, M2, C2): cada prueba falla con la pantalla anterior.
/** Espía de scrollIntoView en UN elemento: guarda la opción, la clase de la caja y el texto visible del bloque EN ESE MOMENTO. */
function espiarDesplazar(el, comp) {
  const llamadas = [];
  el.scrollIntoView = function (op) { llamadas.push({ op, clase: comp.className, texto: textoVisible(this) }); };
  return llamadas;
}
/** Espía scrollIntoView en `el` y TODO lo que tiene (la caja no se desplaza sola). */
function espiarTodos(el) {
  const llamadas = [];
  for (const n of [el, ...todos(el)]) n.scrollIntoView = function (op) { llamadas.push({ clase: this.className, op }); };
  return llamadas;
}
/** Una «foto» de un nodo: etiqueta, clases, hidden, disabled y texto de todo lo que tiene. */
function fotoDe(el) {
  return JSON.stringify((function r(n) { return n.nodeType === 3 ? n.textContent : [n.tagName, n.className, !!n.hidden, !!n.disabled, (n.childNodes || []).map(r)]; })(el));
}
const ventanaPregunta = (raiz) => porClase(raiz, 'msj-pregunta')[0] || null;
const capaPregunta = (raiz) => porClase(raiz, 'msj-pregunta-capa')[0] || null;
/** Las escuchas de un elemento del DOM falso (para llamar una con un evento propio, p. ej. con preventDefault). */
const escuchasDe = (el, tipo) => (el._esc && el._esc[tipo]) || [];
/** Anota las llamadas a focus (con su opción) mientras corre `fn`. */
async function conFocos(fn) {
  const proto = Object.getPrototypeOf(document.body);
  const enfocar = proto.focus;
  const focos = [];
  proto.focus = function (op) { focos.push({ el: this, op }); return enfocar.call(this, op); };
  try { await fn(focos); } finally { proto.focus = enfocar; }
}
/**
 * Un modelo de pantalla para medir «Enviar» sin navegador (getBoundingClientRect, scrollY, scrollBy). Altos de mentira:
 * cada aviso o fallido 60, «Reintentar» 50, la línea de resumen 30, cada archivo de la lista 40, la zona del envío 100;
 * debajo de «Enviar», la fila «Foto o video»… 52 (se esconde mientras se envía).
 *  · fija = false (computador): lo que crece ARRIBA de «Enviar» lo empuja hacia abajo y la página lo sube.
 *  · fija = true (celular, caja pegada abajo): «Enviar» solo depende de lo que hay DEBAJO; la página no lo mueve.
 */
function modeloPantalla(raiz, w, { fija = false } = {}) {
  const comp = composer(raiz);
  const enviar = boton(comp, TEXTOS_CHAT.enviar);
  w.scrollY = 300;
  w.innerHeight = 800;
  w.desplazamientos = [];
  w.scrollBy = (_x, y) => { w.desplazamientos.push(y); w.scrollY += y; };
  const ve = (c) => porClase(comp, c).some((el) => visible(el));
  const enviando = () => /msj-composer--enviando/.test(comp.className);
  const arriba = () => {
    let alto = (porClase(comp, 'msj-aviso').length + porClase(comp, 'msj-fallido').length) * 60;
    if (ve('msj-reintentar')) alto += 50;
    if (ve('msj-elegidos-cuenta')) alto += 30;
    if (!enviando() && !/msj-composer--recogida/.test(comp.className)) alto += porClase(comp, 'msj-elegido').length * 40;
    if (ve('msj-envio')) alto += 100;
    return alto;
  };
  const debajo = () => (enviando() ? 0 : 52);
  enviar.getBoundingClientRect = () => {
    const top = fija ? 800 - 8 - debajo() - 44 : 500 + arriba() - w.scrollY;
    return { top, bottom: top + 44, left: 300, right: 370, width: 70, height: 44 };
  };
  return { top: () => enviar.getBoundingClientRect().top };
}

describe('M1: la pregunta de cédula es una VENTANA ENCIMA (la caja no se mueve; un doble toque no quita archivos ni envía)', () => {
  test('role="dialog" + aria-modal, con título y texto; «No» primero y con el foco (sin desplazar); la caja NO cambia (ni clase, ni nodos, ni desplazamiento)', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const { raiz, ctl, w } = await montarApp({ como: 'tecnico', base, hash: '#c=' + C, posicionCaja: 'sticky' });
    const comp = composer(raiz);
    await elegir(raiz, [pdf('acta-1.pdf'), pdf('acta-2.pdf')]);
    cajaTexto(raiz).value = 'El operador con CC 12345 entra mañana';
    await cajaTexto(raiz).disparar('input');
    const antes = { clase: comp.className, foto: fotoDe(comp) };
    const desplazados = espiarTodos(comp);
    const paginas = [];
    w.scrollBy = (_x, y) => paginas.push(y);
    const pasos0 = w.pasos.length;
    await conFocos(async (focos) => {
      await boton(raiz, TEXTOS_CHAT.enviar).disparar('click');
      const capa = capaPregunta(raiz);
      const ventana = ventanaPregunta(raiz);
      assert.ok(capa && ventana && contiene(capa, ventana) && contiene(raiz, capa), 'la ventana sale, dentro de su capa');
      assert.equal(contiene(comp, capa), false, 'NO dentro de la caja para escribir');
      assert.equal(ventana.getAttribute('role'), 'dialog');
      assert.equal(ventana.getAttribute('aria-modal'), 'true');
      const titulo = porClase(ventana, 'msj-pregunta-titulo')[0];
      const texto = porClase(ventana, 'msj-pregunta-texto')[0];
      assert.equal(titulo.textContent, TEXTOS_CHAT.tituloCedula);
      assert.equal(texto.textContent, TEXTOS_CHAT.avisoCedula);
      assert.ok(titulo.id && ventana.getAttribute('aria-labelledby') === titulo.id, 'el título nombra la ventana');
      assert.ok(texto.id && ventana.getAttribute('aria-describedby') === texto.id, 'el texto la describe');
      const [no, si] = botones(ventana);
      assert.deepEqual([no.textContent, si.textContent], [TEXTOS_CHAT.corregir, TEXTOS_CHAT.confirmarCedula], '«No» primero, «Sí» después');
      assert.equal(document.activeElement, no, 'el foco, en lo que no envía nada (un Enter de más no manda la cédula)');
      assert.deepEqual(focos.filter((f) => f.el === no).map((f) => f.op), [{ preventScroll: true }], 'sin desplazar nada');
    });
    // La caja NO cambia: ni su clase, ni lo que tiene, ni se desplaza (ni ella ni la página).
    assert.equal(comp.className, antes.clase, 'sin msj-composer--alerta ni ninguna otra clase');
    assert.equal(fotoDe(comp), antes.foto, 'los mismos nodos, textos y escondidos');
    assert.deepEqual(desplazados, []);
    assert.deepEqual(paginas, []);
    assert.equal(lotesMensaje(base).length, 0);
    assert.deepEqual(w.pasos.slice(pasos0), ['empujar'], 'una entrada en el historial («atrás» = «No»)');
    revisarVista(raiz);
    ctl.cerrar();
  });

  test('Tab no sale de la ventana; Escape = «No»: se va, no envía, quita su entrada del historial y el foco vuelve a la caja de texto', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const { raiz, ctl, w } = await montarApp({ como: 'tecnico', base, hash: '#c=' + C });
    await escribirYEnviar(raiz, 'Ingreso del técnico CC 12345');
    const ventana = ventanaPregunta(raiz);
    const [no, si] = botones(ventana);
    assert.equal(document.activeElement, no);
    await tecla('Tab');
    assert.equal(document.activeElement, si);
    await tecla('Tab');
    assert.equal(document.activeElement, no, 'de «Sí» vuelve a «No» (no sale a la página)');
    await tecla('Tab', { shiftKey: true });
    assert.equal(document.activeElement, si, 'Mayúscula + Tab, al revés');
    const pasos0 = w.pasos.length;
    await tecla('Escape');
    assert.equal(contiene(raiz, ventana), false, 'Escape la cierra');
    assert.equal(document.activeElement, cajaTexto(raiz), 'el foco vuelve a la caja de texto');
    assert.deepEqual(w.pasos.slice(pasos0), ['atras'], 'quita su entrada del historial');
    await esperarAvisos();
    assert.equal(ctl.estado().abierta, C, 'la conversación sigue abierta');
    assert.equal(lotesMensaje(base).length, 0, 'no se envió');
    // Cerrada, sus teclas ya no hacen nada (la escucha se quitó).
    await tecla('Tab');
    assert.equal(document.activeElement, cajaTexto(raiz));
    ctl.cerrar();
  });

  test('el «atrás» del celular con la ventana abierta = «No, voy a corregirlo» (la conversación sigue; no vuelve a ir atrás)', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const { raiz, ctl, w } = await montarApp({ como: 'tecnico', base, hash: '#c=' + C });
    await escribirYEnviar(raiz, 'Ingreso del técnico CC 12345');
    const ventana = ventanaPregunta(raiz);
    const pasos0 = w.pasos.length;
    w.history.back();   // el botón «atrás»: saca la entrada que puso la ventana (popstate)
    await esperarAvisos();
    assert.equal(contiene(raiz, ventana), false);
    assert.equal(document.activeElement, cajaTexto(raiz), 'el foco vuelve a la caja de texto');
    assert.deepEqual(w.pasos.slice(pasos0), ['atras'], 'un solo paso atrás (el de la persona)');
    assert.equal(ctl.estado().abierta, C, 'la conversación sigue');
    assert.equal(lotesMensaje(base).length, 0);
    await boton(raiz, TEXTOS_CHAT.enviar).disparar('click');
    assert.ok(contiene(raiz, ventanaPregunta(raiz)), 'vuelve a preguntar (no quedó confirmada)');
    ctl.cerrar();
  });

  test('un toque en la capa (el 2.º de un doble toque en «Enviar») no hace nada ni le quita el foco a «No»; «Sí» envía con los archivos INTACTOS', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const { raiz, ctl, w } = await montarApp({ como: 'tecnico', base, hash: '#c=' + C });
    await elegir(raiz, [pdf('acta-1.pdf'), pdf('acta-2.pdf')]);
    await escribirYEnviar(raiz, 'Ingreso del técnico CC 12345');
    const capa = capaPregunta(raiz);
    const ventana = ventanaPregunta(raiz);
    const [no, si] = botones(ventana);
    const tocar = async (target) => {
      let prevenido = false;
      for (const fn of escuchasDe(capa, 'mousedown')) await fn({ type: 'mousedown', target, preventDefault() { prevenido = true; } });
      return prevenido;
    };
    assert.ok(escuchasDe(capa, 'mousedown').length > 0, 'la capa escucha los toques');
    assert.equal(await tocar(capa), true, 'un toque en la capa no mueve el foco (preventDefault)');
    assert.equal(await tocar(porClase(ventana, 'msj-pregunta-texto')[0]), true, 'ni uno en el texto');
    assert.equal(await tocar(no), false, 'en un botón, el toque sigue su curso');
    assert.equal(contiene(raiz, ventana), true, 'tocar la capa no cierra la pregunta');
    assert.equal(porClase(raiz, 'msj-elegido').length, 2, 'ningún archivo quitado');
    assert.equal(lotesMensaje(base).length, 0);
    // «Sí, enviarlo así»: se va la ventana (y su entrada del historial) y se envía TODO lo que se veía.
    const pasos0 = w.pasos.length;
    await si.disparar('click');
    await hasta(() => lotesQueEntraron(base).length === 1);
    assert.equal(contiene(raiz, ventana), false);
    assert.equal(w.pasos.slice(pasos0)[0], 'atras');
    const lote = lotesMensaje(base)[0].ops.find((o) => o.tipo === 'set');
    assert.equal(lote.datos.texto, 'Ingreso del técnico CC 12345');
    assert.deepEqual(lote.datos.adjuntos.map((a) => a.nombre), ['acta-1.pdf', 'acta-2.pdf'], 'con los dos archivos');
    ctl.cerrar();
  });

  test('la ventana va ABAJO si «Enviar» está en la mitad de arriba de la pantalla (nunca sobre «Enviar»); cerrar la conversación con la pregunta abierta la quita sin tocar el historial', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const { raiz, ctl, w } = await montarApp({ como: 'tecnico', base, hash: '#c=' + C });
    const enviar = boton(composer(raiz), TEXTOS_CHAT.enviar);
    w.innerHeight = 800;
    let top = 700;
    enviar.getBoundingClientRect = () => ({ top, bottom: top + 44, left: 300, right: 370, width: 70, height: 44 });
    await escribirYEnviar(raiz, 'CC 12345');
    assert.doesNotMatch(capaPregunta(raiz).className, /msj-pregunta-capa--abajo/, '«Enviar» abajo: la ventana arriba');
    await tecla('Escape');
    top = 120;
    await boton(raiz, TEXTOS_CHAT.enviar).disparar('click');
    assert.match(capaPregunta(raiz).className, /msj-pregunta-capa--abajo/, '«Enviar» arriba: la ventana abajo');
    const capa = capaPregunta(raiz);
    const pasos0 = w.pasos.length;
    ctl.volver();
    assert.equal(contiene(raiz, capa), false, 'se fue con la conversación');
    assert.deepEqual(w.pasos.slice(pasos0).filter((p) => p === 'atras'), [], 'la pregunta no va atrás en el historial al cerrarse con la conversación');
    await tecla('Escape');   // su escucha de teclado ya no está
    await w.disparar('popstate');
    assert.equal(lotesMensaje(base).length, 0);
    ctl.cerrar();
  });
});

describe('M1/M2: con un error, la lista de elegidos se RECOGE y la caja crece HACIA ARRIBA sin mover «Enviar»', () => {
  test('error: msj-composer--alerta y --recogida; la línea «4 archivos para enviar · …» con «Ver archivos» (aria-expanded); abrir y cerrar; lo NUEVO la recoge otra vez; nada con scrollIntoView', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    let fallos = 0;
    const envolverRepo = (r) => ({
      ...r,
      enviar: async (c, envio) => { fallos += 1; throw Object.assign(new ErrorChat('red', fallos === 1 ? TEXTOS_CHAT.sinSenalArchivos : TEXTOS_CHAT.noAceptoMensaje), { envio }); }
    });
    const { raiz, ctl } = await montarApp({ como: 'tecnico', base, hash: '#c=' + C, envolverRepo, posicionCaja: 'sticky' });
    const comp = composer(raiz);
    await elegir(raiz, [pdf('acta-1.pdf'), pdf('acta-2.pdf'), pdf('acta-3.pdf'), pdf('acta-4.pdf')]);
    const desplazados = espiarTodos(comp);
    const cuenta = porClase(comp, 'msj-elegidos-cuenta')[0];
    const ver = boton(cuenta, TEXTOS_CHAT.verArchivos);
    assert.doesNotMatch(comp.className, /msj-composer--(alerta|recogida)/, 'en estado normal, la lista a la vista');
    assert.equal(visible(ver), false, 'sin error no hay «Ver archivos»');
    await escribirYEnviar(raiz, 'Cuatro actas');
    await hasta(() => visible(boton(raiz, TEXTOS_CHAT.reintentar)));
    assert.match(comp.className, /msj-composer--alerta/);
    assert.match(comp.className, /msj-composer--recogida/, 'la lista se recoge (en CSS: display none)');
    assert.equal(visible(cuenta), true);
    assert.match(textoVisible(cuenta), /^4 archivos para enviar · \d/);
    assert.equal(visible(ver), true);
    assert.equal(ver.textContent, TEXTOS_CHAT.verArchivos);
    assert.equal(ver.getAttribute('aria-expanded'), 'false');
    assert.equal(ver.getAttribute('aria-controls'), porClase(comp, 'msj-elegidos')[0].id);
    assert.equal(porClase(comp, 'msj-elegido').length, 4, 'los archivos siguen elegidos');
    revisarVista(raiz);
    await ver.disparar('click');
    assert.doesNotMatch(comp.className, /msj-composer--recogida/, '«Ver archivos» abre la lista');
    assert.match(comp.className, /msj-composer--alerta/);
    assert.equal(ver.textContent, TEXTOS_CHAT.ocultarArchivos);
    assert.equal(ver.getAttribute('aria-expanded'), 'true');
    await ver.disparar('click');
    assert.match(comp.className, /msj-composer--recogida/, '«Ocultar archivos» la recoge');
    // Abierta, y llega un error NUEVO: se recoge otra vez.
    await ver.disparar('click');
    await boton(raiz, TEXTOS_CHAT.reintentar).disparar('click');
    await hasta(() => textoVisible(porClase(comp, 'msj-estado')[0]).includes(TEXTOS_CHAT.noAceptoMensaje));
    assert.match(comp.className, /msj-composer--recogida/, 'lo nuevo la recoge');
    assert.deepEqual(desplazados, [], 'nada se lleva a la vista con scrollIntoView (movería «Enviar»)');
    // Corregir el texto: el error se va y la lista vuelve.
    cajaTexto(raiz).value = 'Cuatro actas (corregido)';
    await cajaTexto(raiz).disparar('input');
    assert.doesNotMatch(comp.className, /msj-composer--(alerta|recogida)/);
    assert.equal(visible(ver), false);
    revisarVista(raiz);
    ctl.cerrar();
  });

  test('con UN archivo, el error también lo recoge a su línea: «1 archivo para enviar · …» con «Ver archivos»', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const envolverRepo = (r) => ({ ...r, enviar: async (c, envio) => { throw Object.assign(new ErrorChat('red'), { envio }); } });
    const { raiz, ctl } = await montarApp({ como: 'tecnico', base, hash: '#c=' + C, envolverRepo });
    const comp = composer(raiz);
    await elegir(raiz, [pdf('acta-1.pdf')]);
    const cuenta = porClase(comp, 'msj-elegidos-cuenta')[0];
    assert.equal(visible(cuenta), false, 'sin error, un archivo no lleva línea de resumen (como antes)');
    await escribirYEnviar(raiz, 'Una acta');
    await hasta(() => visible(boton(raiz, TEXTOS_CHAT.reintentar)));
    assert.match(comp.className, /msj-composer--recogida/);
    assert.match(textoVisible(cuenta), /^1 archivo para enviar · \d/);
    assert.equal(visible(boton(cuenta, TEXTOS_CHAT.verArchivos)), true);
    ctl.cerrar();
  });

  test('computador (la caja no está fija): un envío que falla de una deja «Enviar» donde estaba ANTES de tocarlo (la página sube lo que creció la caja)', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const envolverRepo = (r) => ({ ...r, enviar: async (c, envio) => { throw Object.assign(new ErrorChat('red', TEXTOS_CHAT.sinSenalArchivos), { envio }); } });
    const { raiz, ctl, w } = await montarApp({ como: 'tecnico', base, hash: '#c=' + C, envolverRepo, posicionCaja: 'static' });
    await elegir(raiz, [pdf('acta-1.pdf')]);
    const m = modeloPantalla(raiz, w);
    const antes = m.top();
    await escribirYEnviar(raiz, 'Una acta');
    await hasta(() => visible(boton(raiz, TEXTOS_CHAT.reintentar)));
    assert.ok(Math.abs(m.top() - antes) < 1, '«Enviar» quieto: ' + antes + ' → ' + m.top());
    assert.deepEqual(w.desplazamientos, [60 + 50 + 30 - 40], 'la página subió lo que creció la caja (aviso + «Reintentar» + resumen − la lista)');
    // El error se va (la persona corrige el texto): la caja se achica y «Enviar» sigue en su sitio.
    cajaTexto(raiz).value = 'Una acta, corregida';
    await cajaTexto(raiz).disparar('input');
    assert.ok(Math.abs(m.top() - antes) < 1, 'al irse el error tampoco se mueve');
    assert.deepEqual(w.desplazamientos, [100, -100]);
    ctl.cerrar();
  });

  test('celular (caja pegada abajo): si la página no mueve «Enviar», no se queda desplazada (se deshace); un envío que TARDÓ se mide desde donde está ahora', async () => {
    const reloj = Date.now;
    let extra = 0;
    Date.now = () => reloj() + extra;
    try {
      const base = crearFirestoreChat();
      sembrarConv(base);
      let fallar = null;
      const envolverRepo = (r) => ({
        ...r,
        enviar: (c, envio) => new Promise((_, mal) => { fallar = () => mal(Object.assign(new ErrorChat('red', TEXTOS_CHAT.sinSenalArchivos), { envio })); })
      });
      const { raiz, ctl, w } = await montarApp({ como: 'tecnico', base, hash: '#c=' + C, envolverRepo, posicionCaja: 'sticky' });
      await elegir(raiz, [pdf('acta-1.pdf')]);
      const m = modeloPantalla(raiz, w, { fija: true });
      const antes = m.top();
      cajaTexto(raiz).value = 'Una acta';
      // Falla ENSEGUIDA: «Enviar» vuelve a donde estaba antes de tocarlo y la página no se toca.
      const p1 = boton(raiz, TEXTOS_CHAT.enviar).disparar('click');   // no se espera: el envío sigue hasta fallar()
      await hasta(() => fallar !== null);
      assert.equal(m.top(), antes + 52, 'mientras se envía, la fila de botones se esconde y «Enviar» baja (como antes)');
      fallar();
      await p1;
      await hasta(() => visible(boton(raiz, TEXTOS_CHAT.reintentar)));
      assert.equal(m.top(), antes);
      assert.deepEqual(w.desplazamientos, [], 'nada que mover');
      // «Reintentar» y falla TARDE (la persona pudo mover la página): se mide desde donde está «Enviar» al fallar. La
      // fila de botones vuelve y «Enviar» sube; la página no lo arregla (caja pegada abajo): se prueba y se deshace.
      fallar = null;
      const p2 = boton(raiz, TEXTOS_CHAT.reintentar).disparar('click');
      await hasta(() => fallar !== null);
      extra = ENVIO_RAPIDO_MS + 3000;
      fallar();
      await p2;
      await hasta(() => visible(boton(raiz, TEXTOS_CHAT.reintentar)));
      assert.equal(m.top(), antes, '«Enviar» en su sitio de siempre');
      assert.deepEqual(w.desplazamientos, [-52, 52], 'probó mover la página, no sirvió y lo deshizo');
      assert.equal(w.scrollY, 300, 'la página quedó donde estaba');
      ctl.cerrar();
    } finally { Date.now = reloj; }
  });

  test('si no cabe en su tope, la caja se desplaza por dentro ANCLADA ABAJO (lo de abajo no se mueve; lo que sobra queda arriba)', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const envolverRepo = (r) => ({ ...r, enviar: async (c, envio) => { throw Object.assign(new ErrorChat('red'), { envio }); } });
    const { raiz, ctl } = await montarApp({ como: 'tecnico', base, hash: '#c=' + C, envolverRepo, posicionCaja: 'sticky' });
    const comp = composer(raiz);
    Object.defineProperty(comp, 'scrollHeight', { configurable: true, get: () => 900 });
    Object.defineProperty(comp, 'clientHeight', { configurable: true, get: () => 400 });
    comp.scrollTop = 0;
    await escribirYEnviar(raiz, 'Una nota');
    await hasta(() => visible(boton(raiz, TEXTOS_CHAT.reintentar)));
    assert.equal(comp.scrollTop, 900, 'desplazada hasta abajo');
    ctl.cerrar();
  });

  test('un mensaje en cola que después falla: su fila en «Mensajes que no se enviaron» sale arriba, la lista se recoge y nada se desplaza con scrollIntoView', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    let mal = null;
    let suEnvio = null;
    const envolverRepo = (r) => ({
      ...r,
      enviar: (convId, envio) => {
        suEnvio = envio;
        const final = new Promise((_, m) => { mal = m; });
        final.catch(() => {});
        return Promise.resolve({ estado: 'pendiente', msgId: 'p'.padEnd(20, '0'), convId, avisos: [], final });
      }
    });
    const { raiz, ctl } = await montarApp({ como: 'tecnico', base, hash: '#c=' + C, envolverRepo, posicionCaja: 'sticky' });
    const comp = composer(raiz);
    await escribirYEnviar(raiz, 'En cola: llegué a la S/E');
    await elegir(raiz, [pdf('acta-1.pdf'), pdf('acta-2.pdf')]);
    const desplazados = espiarTodos(comp);
    mal(Object.assign(new ErrorChat('sin_permiso', TEXTOS_CHAT.noAceptoMensaje), { envio: suEnvio }));
    await esperarAvisos(); await esperarAvisos();
    const zona = porClase(comp, 'msj-fallidos-zona')[0];
    assert.equal(porClase(raiz, 'msj-fallido').length, 1);
    assert.ok(visible(zona) && textoVisible(zona).includes('En cola: llegué a la S/E') && textoVisible(zona).includes(TEXTOS_CHAT.reintentar));
    assert.match(comp.className, /msj-composer--alerta/);
    assert.match(comp.className, /msj-composer--recogida/);
    assert.deepEqual(desplazados, []);
    ctl.cerrar();
  });

  test('al reabrir la conversación con un error, sale arriba con la lista recogida, sin mover nada al montar', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const envolverRepo = (r) => ({ ...r, enviar: async (c, envio) => { throw Object.assign(new ErrorChat('red'), { envio }); } });
    const { raiz, ctl, w } = await montarApp({ como: 'tecnico', base, hash: '#c=' + C, envolverRepo, posicionCaja: 'static' });
    await elegir(raiz, [pdf('acta-1.pdf'), pdf('acta-2.pdf')]);
    await escribirYEnviar(raiz, 'Dos actas');
    await hasta(() => visible(boton(raiz, TEXTOS_CHAT.reintentar)));
    ctl.volver();
    const paginas = [];
    w.scrollBy = (_x, y) => paginas.push(y);
    await ctl.abrir(C);
    await esperarAvisos();
    const comp = composer(raiz);
    assert.equal(visible(boton(comp, TEXTOS_CHAT.reintentar)), true);
    assert.match(comp.className, /msj-composer--alerta/);
    assert.match(comp.className, /msj-composer--recogida/);
    assert.deepEqual(paginas, [], 'al montar no se mueve la página');
    revisarVista(raiz);
    ctl.cerrar();
  });
});

describe('E1b: al aceptar el acuerdo que volvió por un envío fallido, la caja deja de pedirlo', () => {
  test('el error pasa a «Acuerdo aceptado. Toque «Reintentar»…» (a la vista), sin reenviar solo; «Reintentar» envía', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    let negar = 1;
    const envolverRepo = (r) => ({
      ...r,
      enviar: async (c, envio, alProgreso) => {
        if (negar > 0) { negar -= 1; throw Object.assign(new ErrorChat('acuerdo'), { envio }); }
        return r.enviar(c, envio, alProgreso);
      }
    });
    const { raiz, ctl } = await montarApp({ como: 'tecnico', base, hash: '#c=' + C, envolverRepo });
    const comp = composer(raiz);
    const bloque = porClase(raiz, 'msj-problema')[0];
    const pedirAcuerdo = new ErrorChat('acuerdo').message;
    await escribirYEnviar(raiz, 'Hola, ya llegué a la subestación');
    const contenido = porClase(raiz, 'msj-contenido')[0];
    await hasta(() => contenido.hidden === true);
    assert.ok(textoVisible(porClase(raiz, 'msj-estado')[0]).includes(pedirAcuerdo), 'antes de aceptar, la caja dice lo del acuerdo');
    const desplazar = espiarDesplazar(bloque, comp);
    const otraVez = porClase(raiz, 'msj-acuerdo-otra-vez')[0];
    await boton(otraVez, TEXTOS_CHAT.acepto).disparar('click');
    await boton(otraVez, TEXTOS_CHAT.confirmarAcepto).disparar('click');
    await hasta(() => contenido.hidden === false);
    await esperarAvisos();
    const dice = textoVisible(porClase(raiz, 'msj-estado')[0]);
    assert.ok(dice.includes(TEXTOS_CHAT.acuerdoAceptadoReintentar), 'dice que ya puede reintentar: ' + dice);
    assert.equal(TEXTOS_CHAT.acuerdoAceptadoReintentar, 'Acuerdo aceptado. Toque «Reintentar» para enviar su mensaje.');
    assert.ok(!dice.includes(pedirAcuerdo), 'ya no pide el acuerdo');
    assert.deepEqual(desplazar, [], 'el texto nuevo sale arriba de la caja sin scrollIntoView (movería «Enviar»)');
    assert.ok(textoVisible(bloque).includes(TEXTOS_CHAT.acuerdoAceptadoReintentar) && textoVisible(bloque).includes(TEXTOS_CHAT.reintentar), 'a la vista: el texto y su «Reintentar»');
    assert.match(comp.className, /msj-composer--alerta/);
    assert.equal(lotesMensaje(base).length, 0, 'no se reenvía solo');
    assert.equal(cajaTexto(raiz).value, 'Hola, ya llegué a la subestación');
    const reintentar = boton(raiz, TEXTOS_CHAT.reintentar);
    assert.equal(visible(reintentar), true);
    await reintentar.disparar('click');
    await hasta(() => lotesQueEntraron(base).length === 1);
    await esperarAvisos();
    assert.equal(cajaTexto(raiz).value, '');
    assert.ok(!textoVisible(porClase(raiz, 'msj-estado')[0]).includes(TEXTOS_CHAT.acuerdoAceptadoReintentar), 'salió: el aviso se va');
    revisarVista(raiz);
    ctl.cerrar();
  });
});


// ── M2-c (hallado por el integrador): un fallido NUEVO de la cola, con la lista ABIERTA y sin pasar por «enviando», la recoge.
describe('M2-c: lo NUEVO recoge la lista abierta aunque no haya un envío de por medio', () => {
  test('error de la caja + «Ver archivos» abierto; después falla un mensaje que estaba en cola: la lista se recoge otra vez', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    let mal = null; let suEnvio = null; let llamadas = 0;
    const envolverRepo = (r) => ({
      ...r,
      enviar: async (convId, envio) => {
        llamadas += 1;
        if (llamadas === 1) {
          suEnvio = envio;
          const final = new Promise((_, m) => { mal = m; });
          final.catch(() => {});
          return { estado: 'pendiente', msgId: 'p'.padEnd(20, '0'), convId, avisos: [], final };
        }
        throw Object.assign(new ErrorChat('red', TEXTOS_CHAT.sinSenalArchivos), { envio });
      }
    });
    const { raiz, ctl } = await montarApp({ como: 'tecnico', base, hash: '#c=' + C, envolverRepo, posicionCaja: 'sticky' });
    const comp = composer(raiz);
    await escribirYEnviar(raiz, 'En cola: llegué');
    await elegir(raiz, [pdf('acta-1.pdf'), pdf('acta-2.pdf')]);
    await escribirYEnviar(raiz, 'Dos actas');
    await hasta(() => visible(boton(raiz, TEXTOS_CHAT.reintentar)));
    assert.match(comp.className, /msj-composer--recogida/);
    const ver = boton(porClase(comp, 'msj-elegidos-cuenta')[0], TEXTOS_CHAT.verArchivos);
    await ver.disparar('click');
    assert.doesNotMatch(comp.className, /msj-composer--recogida/, 'abierta');
    mal(Object.assign(new ErrorChat('sin_permiso', TEXTOS_CHAT.noAceptoMensaje), { envio: suEnvio }));
    await esperarAvisos(); await esperarAvisos();
    assert.equal(porClase(raiz, 'msj-fallido').length, 1, 'el de la cola sale en «Mensajes que no se enviaron»');
    assert.match(comp.className, /msj-composer--recogida/, 'lo nuevo la recoge otra vez');
    ctl.cerrar();
  });
});

// ── Escudo de toque tras la pregunta de cédula: el 2.º toque de un doble toque sobre «No»/«Sí» no cae en lo de debajo.
describe('Escudo de toque: al cerrarse la pregunta de cédula, una capa transparente tapa ESCUDO_MS y se va sola', () => {
  test('«No, voy a corregirlo»: sale el escudo (en la capa, transparente al lector), se quita a los ESCUDO_MS; cerrar la vista lo quita', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const { raiz, ctl, w } = await montarApp({ como: 'tecnico', base, hash: '#c=' + C });
    const relojes = [];
    w.setTimeout = (fn, ms) => { relojes.push({ fn, ms, vivo: true }); return relojes.length; };
    w.clearTimeout = (id) => { if (relojes[id - 1]) relojes[id - 1].vivo = false; };
    await escribirYEnviar(raiz, 'Ingreso del técnico CC 12345');
    assert.ok(ventanaPregunta(raiz), 'sale la pregunta');
    assert.equal(porClase(raiz, 'msj-escudo-toque').length, 0, 'sin escudo mientras la pregunta está abierta');
    const [no] = botones(ventanaPregunta(raiz));
    await no.disparar('click');
    await esperarAvisos();
    assert.equal(ventanaPregunta(raiz), null, 'la pregunta se fue');
    const [esc] = porClase(raiz, 'msj-escudo-toque');
    assert.ok(esc, 'queda el escudo');
    assert.equal(esc.getAttribute('aria-hidden'), 'true');
    assert.ok(contiene(porClase(raiz, 'msj-capa')[0], esc), 'en la capa de la conversación (como la pregunta y el visor)');
    assert.deepEqual(relojes.map((r) => r.ms), [ESCUDO_MS]);
    assert.ok(ESCUDO_MS >= 300 && ESCUDO_MS <= 800, 'dura más que un doble toque y poco para la persona');
    relojes[0].fn();
    assert.equal(porClase(raiz, 'msj-escudo-toque').length, 0, 'se va solo');
    // Otra vez, y ahora se cierra la vista con el escudo puesto: no queda nada.
    await escribirYEnviar(raiz, 'Ingreso del técnico CC 12345');
    await botones(ventanaPregunta(raiz))[0].disparar('click');
    await esperarAvisos();
    assert.equal(porClase(raiz, 'msj-escudo-toque').length, 1);
    ctl.cerrar();
    assert.equal(porClase(raiz, 'msj-escudo-toque').length, 0, 'cerrar la vista quita el escudo');
    assert.equal(relojes[1].vivo, false, 'y su reloj');
  });

  test('«Sí, enviarlo así» también deja el escudo; el mensaje sale con sus archivos', async () => {
    const base = crearFirestoreChat();
    sembrarConv(base);
    const { raiz, ctl, w } = await montarApp({ como: 'tecnico', base, hash: '#c=' + C });
    const relojes = [];
    w.setTimeout = (fn, ms) => { relojes.push({ fn, ms }); return relojes.length; };
    w.clearTimeout = () => {};
    await elegir(raiz, [pdf('acta-1.pdf'), pdf('acta-2.pdf')]);
    await escribirYEnviar(raiz, 'Ingreso del técnico CC 12345');
    const [, si] = botones(ventanaPregunta(raiz));
    await si.disparar('click');
    await esperarAvisos(); await esperarAvisos();
    assert.equal(porClase(raiz, 'msj-escudo-toque').length, 1, 'escudo tras «Sí»');
    await hasta(() => lotesMensaje(base).length === 1);
    relojes.find((r) => r.ms === ESCUDO_MS).fn();
    assert.equal(porClase(raiz, 'msj-escudo-toque').length, 0);
    ctl.cerrar();
  });
});

