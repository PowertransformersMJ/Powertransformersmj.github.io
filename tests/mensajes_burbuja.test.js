// Mensajes · BOTÓN ABAJO A LA DERECHA (`99 §269`, assets/js/ui/mensajes/burbuja.js y assets/css/mensajes-burbuja.css), sin
// navegador, con el DOM falso de tests/odt_afinia_ui_dobles.js (ampliado aquí) y todo inyectado:
//   · quién lo ve (decidirBurbuja), el modo (ventana en el computador, página en el celular y la tableta), la etiqueta;
//   · las direcciones propias y el ARRANQUE REAL: se evalúan las líneas de aqua-shell.js (base, u, uAbs y cargarMensajes)
//     con una dirección falsa para /home.html, /pages/… y /admin/… (el error de «Cerrar sesión» era justo ese);
//   · el comportamiento: sin hoja de estilos no hay botón; número y etiqueta; la ventana con UN iframe creado al primer
//     toque; cerrar pone data-msj-visible="0" ANTES de avisar, pausa videos y audios, devuelve el foco y vuelve a contar;
//     Escape; la dirección del iframe vigilada (un reintento y luego aviso); el foco; los conteos; los errores;
//   · la hoja nueva: prefijo .msj-flot-, z 35 y 450, lo que se esconde con hidden no fija display, print y
//     reduced-motion; y L-116 (burbuja.js solo pide nombres que ya existían al publicar §266).
// Datos INVENTADOS (repo público).
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, posix, join } from 'node:path';
import { crearDomFalso } from './odt_afinia_ui_dobles.js';
import { crearFirestoreChat, MARCA_TS, SESIONES } from './mensajes_dobles.js';
import { documentoConversacion, ErrorChat } from '../assets/js/domain/mensajes.js';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const leer = (p) => readFileSync(resolve(RAIZ, p), 'utf8');
const B = await import('../assets/js/ui/mensajes/burbuja.js');
const {
  montarBurbuja, decidirBurbuja, modoBurbuja, etiquetaBurbuja, tieneConversacion, direccionesBurbuja,
  TEXTOS_BURBUJA, PARA_QUIEN, MEDIA_VENTANA, ESPERA_CONTEO_MS
} = B;
const TEXTO_JS = leer('assets/js/ui/mensajes/burbuja.js');
/** El código sin comentarios (un «//» dentro de 'https://…' no es comentario: va pegado a «:»). */
const CODIGO_JS = TEXTO_JS.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
const CSS = leer('assets/css/mensajes-burbuja.css');
const CSS_SIN = CSS.replace(/\/\*[\s\S]*?\*\//g, '');

const SITIO = 'https://sgm.test';
const URLS = { urlCss: SITIO + '/assets/css/mensajes-burbuja.css?v=269', urlPagina: SITIO + '/pages/mensajes.html', urlChat: SITIO + '/pages/mensajes.html?embebido=1' };

// ── Entorno falso ──────────────────────────────────────────────────────────────
/** DOM falso + lo que usa el botón: <html> y <head>, createElementNS, foco, escuchas del documento y visibilityState. */
function domFalso() {
  const d = crearDomFalso();
  const proto = Object.getPrototypeOf(d.body);
  if (!proto.__burbujaExtendido) {
    Object.defineProperty(proto, '__burbujaExtendido', { value: true });
    proto.focus = function () { if (globalThis.document) globalThis.document.activeElement = this; };
  }
  d.documentElement = d.createElement('html');
  d.head = d.createElement('head');
  d.documentElement.appendChild(d.head);
  d.documentElement.appendChild(d.body);
  d.createElementNS = (_ns, t) => d.createElement(t);
  d.activeElement = d.body;
  const esc = {};
  d.addEventListener = (t, fn) => { (esc[t] = esc[t] || []).push(fn); };
  d.dispararEn = async (t, extra = {}) => { for (const fn of [...(esc[t] || [])]) await fn({ type: t, ...extra }); };
  d.visibilityState = 'visible';
  return d;
}
function ventanaFalsa(ruta) {
  const esc = {};
  return {
    location: { pathname: ruta, href: SITIO + ruta },
    addEventListener: (t, fn) => { (esc[t] = esc[t] || []).push(fn); },
    disparar: async (t, extra = {}) => { for (const fn of [...(esc[t] || [])]) await fn({ type: t, ...extra }); }
  };
}
function almacenFalso(datos = {}) {
  return { datos, getItem(k) { return Object.prototype.hasOwnProperty.call(datos, k) ? datos[k] : null; }, setItem(k, v) { datos[k] = String(v); } };
}
/** La ventana de DENTRO del iframe (la que trae cada carga): dirección, escuchas, eventos recibidos y recargas. */
function ventanaDelMarco(marco, ruta = '/pages/mensajes.html', hash = '') {
  const esc = {};
  const cw = {
    location: { href: SITIO + ruta, pathname: ruta, hash, replace(u) { cw.recargas.push(u); } },
    recargas: [],
    eventos: [],
    scrollY: 0,
    desplazamientos: [],
    scrollTo(x, y) { cw.desplazamientos.push([x, y]); cw.scrollY = y; },
    Event: class { constructor(type) { this.type = type; } },
    addEventListener: (t, fn) => { (esc[t] = esc[t] || []).push(fn); },
    dispatchEvent(ev) { cw.eventos.push({ tipo: ev.type, visible: marco.dataset.msjVisible }); for (const fn of esc[ev.type] || []) fn(ev); return true; },
    tecla: (key, extra = {}) => { const e = { key, defaultPrevented: false, isComposing: false, preventDefault() { e.prevenido = true; }, ...extra }; for (const fn of esc.keydown || []) fn(e); return e; },
    oyentes: (t) => (esc[t] || []).length
  };
  return cw;
}
/** Medios (video/audio) dentro del iframe. */
function documentoDelMarco(n = 2) {
  const medios = Array.from({ length: n }, () => ({ pausado: false, pause() { this.pausado = true; } }));
  return { medios, querySelectorAll: (sel) => (sel === 'video, audio' ? medios : []) };
}
const sesionDe = (como, { perfil = {}, raiz = {} } = {}) => {
  const s = SESIONES[como];
  return { user: { uid: s.uid }, profile: { nombre: s.nombre, rol: s.rol, activo: true, ...perfil }, role: s.rol, acceso: { restringido: false, permitido: true }, ...raiz };
};
async function hasta(cond, ms = 2000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('no se cumplió a tiempo');
    await new Promise((r) => setTimeout(r, 1));
  }
}
const espera = () => new Promise((r) => setTimeout(r, 0));
const hojas = (d) => d.head.childNodes.filter((n) => n.tagName === 'LINK');
const botones = (d) => d.body.childNodes.filter((n) => String(n.className).split(/\s+/).includes('msj-flot-boton'));
const ventanas = (d) => d.body.childNodes.filter((n) => String(n.className).split(/\s+/).includes('msj-flot-ventana'));
const marcos = (d) => d.body.todos().filter((n) => n.tagName === 'IFRAME');
const porClase = (el, c) => el.querySelectorAll('.' + c);
const conClase = (el, c) => String(el.className).split(/\s+/).includes(c);
/** Lo que dice console.warn mientras corre fn. */
async function avisosDe(fn) {
  const antes = console.warn;
  const avisos = [];
  console.warn = (...a) => { avisos.push(a.map(String).join(' ')); };
  try { await fn(); } finally { console.warn = antes; }
  return avisos;
}

/**
 * Monta el botón con todo inyectado. hoja: 'load' (la hoja carga), 'error' o null (nunca termina).
 * contar / tiene: funciones (pueden lanzar). Devuelve el control, el documento, la ventana, el reloj y las llamadas.
 */
async function montar({ sesion = sesionDe('admin'), coincide = true, contar = () => 3, tiene = () => false, almacen = almacenFalso(),
  ruta = '/home.html', paraQuien, hoja = 'load' } = {}) {
  const d = domFalso();
  globalThis.document = d;
  const w = ventanaFalsa(ruta);
  const reloj = { t: 1_000_000 };
  const llamadas = { contar: 0, tiene: 0 };
  let fin = false;
  let ctl;
  const p = montarBurbuja(sesion, {
    documento: d, ventana: w, almacen, coincide, ahora: () => reloj.t, paraQuien, ...URLS,
    contar: async () => { llamadas.contar += 1; return contar(); },
    tieneConversacion: async () => { llamadas.tiene += 1; return tiene(); }
  }).then((c) => { fin = true; ctl = c; return c; });
  await hasta(() => fin || hojas(d).length > 0);
  if (!fin && hoja) await hojas(d)[0].disparar(hoja);
  if (hoja) await p; else await espera();
  return { ctl, d, w, reloj, llamadas, almacen, fin: () => fin };
}
/** Abre la ventana y le da al iframe su ventana interior (sin cargar todavía). */
async function abrirConMarco(r, ruta = '/pages/mensajes.html') {
  await r.ctl.boton.disparar('click');
  const marco = r.ctl.marco();
  const cw = ventanaDelMarco(marco, ruta);
  marco.contentWindow = cw;
  marco.contentDocument = documentoDelMarco();
  return { marco, cw };
}
beforeEach(() => { delete globalThis.document; });

// ═════════════════════════════════════════════════════════════════════════════
describe('quién ve el botón (decidirBurbuja, pura)', () => {
  test('la tabla: sin sesión, uid inválido, visitante, legacy, activo ausente o false, la página de Mensajes → no; admin → sí; técnico recordado → sí; sin recordar → consultar', () => {
    const casos = [
      ['sin sesión', null, {}, 'no'],
      ['sin user', { profile: { activo: true, rol: 'admin' }, role: 'admin' }, {}, 'no'],
      ['uid con guion', sesionDe('admin', { raiz: { user: { uid: 'con-guion' } } }), {}, 'no'],
      ['visitante (acceso restringido)', sesionDe('tecnico', { raiz: { acceso: { restringido: true } } }), { recordada: true }, 'no'],
      ['visitante (rol)', sesionDe('tecnico', { perfil: { rol: 'visitante' }, raiz: { role: 'visitante' } }), { recordada: true }, 'no'],
      ['admin de arranque sin perfil (legacy)', sesionDe('admin', { perfil: { legacy: true } }), {}, 'no'],
      ['perfil sin «activo»', sesionDe('admin', { perfil: { activo: undefined } }), {}, 'no'],
      ['perfil activo: false', sesionDe('admin', { perfil: { activo: false } }), {}, 'no'],
      ['/pages/mensajes.html', sesionDe('admin'), { ruta: '/pages/mensajes.html' }, 'no'],
      ['/pages/mensajes', sesionDe('admin'), { ruta: '/pages/mensajes' }, 'no'],
      ['admin', sesionDe('admin'), { ruta: '/home.html' }, 'si'],
      ['admin en /pages/mensajeria.html (otra página)', sesionDe('admin'), { ruta: '/pages/mensajeria.html' }, 'si'],
      ['técnico recordado', sesionDe('tecnico'), { recordada: true }, 'si'],
      ['técnico sin recordar', sesionDe('tecnico'), {}, 'consultar'],
      ['técnico con PARA_QUIEN = admin', sesionDe('tecnico'), { recordada: true, paraQuien: 'admin' }, 'no'],
      ['admin con PARA_QUIEN = admin', sesionDe('admin'), { paraQuien: 'admin' }, 'si']
    ];
    for (const [nombre, s, op, esperado] of casos) assert.equal(decidirBurbuja(s, op), esperado, nombre);
    assert.equal(PARA_QUIEN, 'todos', '99 §269: para todos desde ya («Cerrar sesión» ya se arregló)');
  });

  test('mutación (L-144): sin la línea del visitante, el caso del visitante deja de dar «no»', () => {
    const m = /export function decidirBurbuja\(([^)]*\{[^}]*\}[^)]*)\) \{([\s\S]*?)\n\}/.exec(TEXTO_JS);
    assert.ok(m, 'el lector ve decidirBurbuja');
    const linea = "  if ((s.acceso && s.acceso.restringido) || rol.toLowerCase() === 'visitante') return 'no';\n";
    assert.ok(m[2].includes(linea), 'la línea del visitante');
    const fabricar = (cuerpo) => new Function('esUid', 'PARA_QUIEN', 'RUTA_MENSAJES',
      'return function decidirBurbuja(' + m[1] + ') {' + cuerpo + '\n};')((u) => /^[A-Za-z0-9]{1,128}$/.test(String(u)), 'todos', /\/pages\/mensajes(\.html)?$/);
    const visitante = sesionDe('tecnico', { raiz: { acceso: { restringido: true } } });
    assert.equal(fabricar(m[2])(visitante, { recordada: true }), 'no', 'control: la copia exacta dice «no»');
    assert.notEqual(fabricar(m[2].replace(linea, ''))(visitante, { recordada: true }), 'no', 'sin la línea, el visitante pasaría');
  });
});

describe('modo, etiqueta y direcciones', () => {
  test('modoBurbuja: con la consulta del computador → ventana; si no → página. MEDIA_VENTANA es el texto acordado', () => {
    assert.equal(modoBurbuja(true), 'ventana');
    assert.equal(modoBurbuja(false), 'pagina');
    assert.equal(modoBurbuja(undefined), 'pagina', 'sin poder preguntar: la página (lo probado)');
    assert.equal(MEDIA_VENTANA, '(hover: hover) and (pointer: fine) and (min-width: 601px) and (min-height: 561px)');
  });
  test('etiquetaBurbuja: 0, 1, 3, 50 («50+») y sin número', () => {
    assert.equal(etiquetaBurbuja(0), 'Mensajes: nada sin leer');
    assert.equal(etiquetaBurbuja(1), 'Mensajes: 1 conversación con mensajes sin leer');
    assert.equal(etiquetaBurbuja(3), 'Mensajes: 3 conversaciones con mensajes sin leer');
    assert.equal(etiquetaBurbuja(50), 'Mensajes: 50+ conversaciones con mensajes sin leer');
    assert.equal(etiquetaBurbuja(null), 'Mensajes');
    assert.equal(TEXTOS_BURBUJA.nadaSinLeer, etiquetaBurbuja(0));
  });
  test('direcciones relativas a burbuja.js: la hoja (?v=269), la página y la del chat (?embebido=1), desde cualquier página', () => {
    const r = direccionesBurbuja(SITIO + '/assets/js/ui/mensajes/burbuja.js?v=269');
    assert.deepEqual(r, { css: SITIO + '/assets/css/mensajes-burbuja.css?v=269', pagina: SITIO + '/pages/mensajes.html', chat: SITIO + '/pages/mensajes.html?embebido=1' });
    // Por defecto, la de este mismo archivo: los dos destinos existen en el repositorio.
    const local = direccionesBurbuja();
    assert.ok(existsSync(fileURLToPath(local.css.replace(/\?.*$/, ''))), local.css);
    assert.ok(existsSync(fileURLToPath(local.pagina)), local.pagina);
  });
});

describe('arranque real: las líneas de aqua-shell.js (base, u, uAbs y cargarMensajes) con una dirección falsa', () => {
  const SHELL = leer('assets/js/aqua-shell.js');
  const trozo = (re, que) => { const m = re.exec(SHELL); assert.ok(m, 'el lector ve ' + que); return m[0]; };
  const BASE = trozo(/const path = location\.pathname;[\s\S]*?if \(explicit !== null\) base = explicit;/, 'el cálculo de base');
  const U = trozo(/const u = \(p\) => [^\n]+/, 'u()');
  const UABS = trozo(/const uAbs = \(p\) => [^\n]+/, 'uAbs()');
  const CARGAR = trozo(/let mensajesCargado = false;\n\s*function cargarMensajes\(sess\) \{[\s\S]*?\n {2}\}/, 'cargarMensajes');
  /** Corre las líneas reales: import() se cambia por un doble que anota la dirección pedida. */
  function evaluar(url, { aquaBase = null, falla = false } = {}) {
    const location = new URL(url);
    const document = { documentElement: { getAttribute: (k) => (k === 'data-aqua-base' ? aquaBase : null) } };
    const r = { pedidos: [], avisos: [], montados: [] };
    const consola = { warn: (...a) => r.avisos.push(a) };
    const importar = (u) => { r.pedidos.push(u); return falla ? Promise.reject(new Error('404')) : Promise.resolve({ montarBurbuja: (s) => r.montados.push(s) }); };
    assert.equal(CARGAR.split('import(').length, 2, 'un solo import() en cargarMensajes');
    const cuerpo = [BASE, U, UABS, CARGAR.replace('import(', '__importar('), 'return { cargarMensajes, uAbs };'].join('\n');
    Object.assign(r, new Function('location', 'document', 'console', '__importar', cuerpo)(location, document, consola, importar));
    return r;
  }
  const ESPERADA = SITIO + '/assets/js/ui/mensajes/burbuja.js?v=269';
  const admin = { user: { uid: 'msjAdmin1' }, profile: { rol: 'admin', activo: true }, role: 'admin', acceso: { restringido: false } };

  test('desde /home.html, /pages/x.html, /admin/x.html y la vista previa con data-aqua-base="../": /assets/js/ui/mensajes/burbuja.js?v=269', async () => {
    for (const [url, op] of [[SITIO + '/home.html', {}], [SITIO + '/pages/x.html', {}], [SITIO + '/admin/x.html', {}], [SITIO + '/pages/x.html?id=1#tab=a', {}],
      [SITIO + '/_dev/zz-preview-arranque.html', { aquaBase: '../' }]]) {
      const r = evaluar(url, op);
      r.cargarMensajes(admin);
      assert.deepEqual(r.pedidos, [ESPERADA], url);
      await espera();
      assert.deepEqual(r.montados, [admin], 'llama montarBurbuja(sess): ' + url);
      r.cargarMensajes(admin);
      assert.equal(r.pedidos.length, 1, 'una sola vez (applySession puede correr dos veces)');
    }
    // Control (L-144): el import() relativo de un script clásico se resuelve contra aqua-shell.js (el error de «Cerrar sesión»).
    assert.notEqual(new URL('../assets/js/ui/mensajes/burbuja.js?v=269', SITIO + '/assets/js/aqua-shell.js').href, ESPERADA);
  });
  test('visitantes, sin sesión y la propia página de Mensajes: no se pide nada; si el import() falla, console.warn y nada se rompe', async () => {
    for (const url of [SITIO + '/pages/mensajes.html', SITIO + '/pages/mensajes']) {
      const r = evaluar(url);
      r.cargarMensajes(admin);
      assert.deepEqual(r.pedidos, [], url);
    }
    const r = evaluar(SITIO + '/home.html');
    r.cargarMensajes({ ...admin, acceso: { restringido: true } });
    r.cargarMensajes(null);
    assert.deepEqual(r.pedidos, []);
    const f = evaluar(SITIO + '/home.html', { falla: true });
    assert.doesNotThrow(() => f.cargarMensajes(admin));
    await espera();
    assert.equal(f.avisos.length, 1);
    assert.equal(f.avisos[0][0], '[SGM] mensajes');
  });
  test('applySession termina llamando cargarMensajes(sess); el ?v= de aqua-shell es el mismo de mensajes.html y de la hoja nueva', () => {
    assert.match(SHELL, /function applySession\(sess\) \{[\s\S]*?if \(restringido\) aplicarAccesoRestringido\(sess\.acceso\);\n {4}cargarMensajes\(sess\);\n {2}\}/);
    const v = (re, t, que) => { const m = re.exec(t); assert.ok(m, que); return m[1]; };
    const shell = v(/ui\/mensajes\/burbuja\.js\?v=(\d+)/, SHELL, 'aqua-shell');
    const pagina = v(/mensajes\.css\?v=(\d+)/, leer('pages/mensajes.html'), 'mensajes.html');
    const hoja = v(/mensajes-burbuja\.css\?v=(\d+)/, TEXTO_JS, 'burbuja.js');
    // El chat (app.js) también lleva ?v=: si no, un app.js de §266 en la caché (≤ 10 min) no se pausaría al cerrar la ventana.
    const app = v(/import\('\.\.\/assets\/js\/ui\/mensajes\/app\.js\?v=(\d+)'\)/, leer('pages/mensajes.html'), 'app.js en mensajes.html');
    assert.deepEqual([shell, pagina, hoja, app], ['269', '269', '269', '269']);
    // Nadie más importa app.js (si no, con y sin ?v= serían DOS módulos distintos en la misma página).
    const importadores = [];
    for (const dir of ['', 'pages', 'admin', 'assets/js', 'assets/js/ui', 'assets/js/ui/mensajes']) {
      for (const n of readdirSync(join(RAIZ, dir || '.'))) {
        if (!/\.(html|js)$/.test(n)) continue;
        if (/ui\/mensajes\/app\.js|from '\.\/app\.js'|import\('\.\/app\.js/.test(readFileSync(join(RAIZ, dir, n), 'utf8'))) importadores.push(join(dir, n));
      }
    }
    assert.deepEqual(importadores, ['pages/mensajes.html']);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe('el botón en la página (DOM falso)', () => {
  test('sin la hoja cargada no hay botón; si la hoja falla, tampoco (y avisa en la consola)', async () => {
    const r = await montar({ hoja: null });
    assert.equal(hojas(r.d).length, 1);
    assert.equal(hojas(r.d)[0].getAttribute('href'), URLS.urlCss);
    assert.equal(botones(r.d).length, 0, 'la hoja no ha cargado: no hay botón');
    assert.equal(r.fin(), false);
    let ctl;
    const avisos = await avisosDe(async () => {
      const r2 = await montar({ hoja: 'error' });
      ctl = r2.ctl;
      assert.equal(botones(r2.d).length, 0);
      assert.ok(!conClase(r2.d.documentElement, 'msj-flot-activa'));
      assert.equal(r2.llamadas.contar, 0);
    });
    assert.equal(ctl, null);
    assert.ok(avisos.some((a) => a.includes('[SGM] mensajes: estilos')), avisos.join(' | '));
  });

  test('admin: el número (con aria-hidden) y la etiqueta en aria-label y title; la clase va en <html>, nunca en <body>', async () => {
    const r = await montar({ contar: () => 3 });
    const [b] = botones(r.d);
    assert.ok(b && b.tagName === 'BUTTON');
    assert.equal(r.d.body.childNodes[r.d.body.childNodes.length - 1], b, 'al final del <body>');
    const cuenta = porClase(b, 'msj-flot-cuenta')[0];
    assert.equal(cuenta.textContent, '3');
    assert.equal(cuenta.hidden, false);
    assert.equal(cuenta.getAttribute('aria-hidden'), 'true');
    assert.equal(b.getAttribute('aria-label'), 'Mensajes: 3 conversaciones con mensajes sin leer');
    assert.equal(b.title, b.getAttribute('aria-label'));
    assert.ok(conClase(r.d.documentElement, 'msj-flot-activa'));
    assert.equal(r.d.body.className, '', 'nada sobre <body>');
    assert.equal(r.llamadas.tiene, 0, 'el admin no pregunta si tiene conversación');
    // 0: sin número; 75: «50+».
    const r0 = await montar({ contar: () => 0 });
    const c0 = porClase(botones(r0.d)[0], 'msj-flot-cuenta')[0];
    assert.equal(c0.hidden, true);
    assert.equal(botones(r0.d)[0].getAttribute('aria-label'), 'Mensajes: nada sin leer');
    const r50 = await montar({ contar: () => 50 });
    assert.equal(porClase(botones(r50.d)[0], 'msj-flot-cuenta')[0].textContent, '50+');
  });

  test('celular y tableta (modo página): es un enlace a la página Mensajes completa; no crea iframe', async () => {
    const r = await montar({ coincide: false, contar: () => 1 });
    const [a] = botones(r.d);
    assert.equal(a.tagName, 'A');
    assert.equal(a.getAttribute('href'), URLS.urlPagina);
    assert.ok(conClase(a, 'msj-flot-boton--pagina'));
    assert.equal(a.getAttribute('aria-label'), 'Mensajes: 1 conversación con mensajes sin leer');
    assert.equal(r.ctl.modo, 'pagina');
    await a.disparar('click');
    r.ctl.abrir();
    assert.equal(marcos(r.d).length, 0, 'sin iframe');
    assert.equal(ventanas(r.d).length, 0);
  });

  test('computador (modo ventana): el primer toque crea UN iframe con ?embebido=1 y data-msj-visible="1"; reabrir no crea otro', async () => {
    const r = await montar();
    const b = r.ctl.boton;
    assert.equal(b.getAttribute('aria-expanded'), 'false');
    assert.equal(b.getAttribute('aria-controls'), 'msjFlotVentana');
    assert.equal(marcos(r.d).length, 0, 'nada hasta el primer toque');
    const { marco } = await abrirConMarco(r);
    assert.equal(marcos(r.d).length, 1);
    assert.equal(marco.getAttribute('src'), URLS.urlChat);
    assert.equal(marco.dataset.msjVisible, '1');
    assert.equal(marco.title, 'Mensajes de SGM');
    const v = ventanas(r.d)[0];
    assert.equal(v.hidden, false);
    assert.equal(v.getAttribute('role'), 'dialog');
    assert.equal(v.getAttribute('aria-modal'), 'false');
    assert.equal(v.getAttribute('aria-labelledby'), 'msjFlotTitulo');
    assert.equal(b.hidden, true, 'el botón se esconde: la ventana ocupa su lugar');
    assert.equal(b.getAttribute('aria-expanded'), 'true');
    assert.equal(r.d.activeElement, porClase(v, 'msj-flot-titulo')[0], 'mientras carga, el foco va al título');
    r.ctl.cerrar();
    await b.disparar('click');
    assert.equal(marcos(r.d).length, 1, 'no se crea otro');
    assert.equal(ventanas(r.d).length, 1);
    assert.equal(r.ctl.marco(), marco, 'el MISMO iframe (nunca se mueve ni se vuelve a crear)');
    assert.equal(marco.parentNode, porClase(v, 'msj-flot-caja')[0]);
  });

  test('cerrar: data-msj-visible="0" ANTES del aviso msj:ventana; videos y audios pausados; foco al botón; conteo nuevo. Abrir: "1" y aviso', async () => {
    const r = await montar({ contar: () => 2 });
    const { marco, cw } = await abrirConMarco(r);
    await marco.disparar('load');
    assert.equal(r.llamadas.contar, 1, 'el del montaje');
    r.ctl.cerrar();
    assert.deepEqual(cw.eventos, [{ tipo: 'msj:ventana', visible: '0' }], 'el atributo ya estaba en "0" cuando llegó el aviso');
    assert.ok(marco.contentDocument.medios.every((m) => m.pausado), 'videos y audios pausados');
    assert.equal(ventanas(r.d)[0].hidden, true);
    assert.equal(r.ctl.boton.hidden, false);
    assert.equal(r.ctl.boton.getAttribute('aria-expanded'), 'false');
    assert.equal(r.d.activeElement, r.ctl.boton, 'el foco vuelve al botón');
    await espera();
    assert.equal(r.llamadas.contar, 2, 'se vuelve a contar al cerrar');
    await r.ctl.boton.disparar('click');
    assert.deepEqual(cw.eventos.at(-1), { tipo: 'msj:ventana', visible: '1' });
    assert.equal(r.d.activeElement, marco, 'ya cargado: el foco va al chat');
    assert.equal(r.llamadas.contar, 2, 'abrir no cuenta');
  });

  test('reabrir vuelve al mismo punto del chat (medido en el navegador: escondida, su página queda en 0); sin desplazamiento, no se toca', async () => {
    const r = await montar();
    const { marco, cw } = await abrirConMarco(r);
    await marco.disparar('load');
    assert.deepEqual(cw.desplazamientos, [], 'la primera vez no se toca');
    cw.scrollY = 1488;
    r.ctl.cerrar();
    cw.scrollY = 0;                                  // lo que hace el navegador al esconderla
    await r.ctl.boton.disparar('click');
    assert.deepEqual(cw.desplazamientos, [[0, 1488]]);
    cw.scrollY = 0;                                  // ahora arriba del todo: al reabrir no se toca
    r.ctl.cerrar();
    await r.ctl.boton.disparar('click');
    assert.deepEqual(cw.desplazamientos, [[0, 1488]]);
  });

  test('Escape cierra (en la cabecera y dentro del chat); no con defaultPrevented (visor, cédula) ni con isComposing; la escucha se repone en cada carga', async () => {
    const r = await montar();
    const { marco, cw } = await abrirConMarco(r);
    await marco.disparar('load');
    assert.equal(cw.oyentes('keydown'), 1, 'escucha puesta en la carga');
    cw.tecla('Escape', { defaultPrevented: true });
    assert.equal(r.ctl.abierta(), true, 'el visor o la pregunta de cédula ya lo atendieron');
    cw.tecla('Escape', { isComposing: true });
    assert.equal(r.ctl.abierta(), true, 'escribiendo con un método de entrada (IME)');
    cw.tecla('Enter');
    assert.equal(r.ctl.abierta(), true);
    const e = cw.tecla('Escape');
    assert.equal(r.ctl.abierta(), false, 'Escape dentro del chat cierra');
    assert.equal(e.prevenido, true);
    // Una recarga del iframe (otro documento, otra ventana): la escucha se pone otra vez.
    await r.ctl.boton.disparar('click');
    const cw2 = ventanaDelMarco(marco);
    marco.contentWindow = cw2;
    await marco.disparar('load');
    assert.equal(cw2.oyentes('keydown'), 1);
    cw2.tecla('Escape');
    assert.equal(r.ctl.abierta(), false);
    // En la cabecera (el foco en «Cerrar», en la página de arriba).
    await r.ctl.boton.disparar('click');
    const cerrarBtn = porClase(ventanas(r.d)[0], 'msj-flot-cerrar')[0];
    cerrarBtn.focus();
    await r.d.dispararEn('keydown', { key: 'Escape', defaultPrevented: true, isComposing: false, preventDefault() {} });
    assert.equal(r.ctl.abierta(), true, 'el menú ☰ (u otro) ya lo atendió');
    await r.d.dispararEn('keydown', { key: 'Escape', defaultPrevented: false, isComposing: false, preventDefault() {} });
    assert.equal(r.ctl.abierta(), false);
    // Con el foco fuera de la ventana, Escape no la cierra (es de la página).
    await r.ctl.boton.disparar('click');
    const fuera = r.d.createElement('input'); r.d.body.appendChild(fuera); fuera.focus();
    await r.d.dispararEn('keydown', { key: 'Escape', defaultPrevented: false, isComposing: false, preventDefault() {} });
    assert.equal(r.ctl.abierta(), true);
    // «Cerrar» con el ratón.
    await cerrarBtn.disparar('click');
    assert.equal(r.ctl.abierta(), false);
  });

  test('la dirección del iframe se vigila: otra dirección → recarga UNA vez; si vuelve a pasar → aviso con enlace a la página completa', async () => {
    const r = await montar();
    const { marco } = await abrirConMarco(r, '/index.html');
    const v = ventanas(r.d)[0];
    const cargando = porClase(v, 'msj-flot-cargando')[0];
    const fallo = porClase(v, 'msj-flot-fallo')[0];
    // about:blank (la carga inicial vacía) no cuenta.
    marco.contentWindow.location.href = 'about:blank';
    await marco.disparar('load');
    assert.deepEqual(marco.contentWindow.recargas, []);
    marco.contentWindow.location.href = SITIO + '/index.html';
    await marco.disparar('load');
    assert.deepEqual(marco.contentWindow.recargas, [URLS.urlChat], 'el guardián lo mandó al ingreso: se recarga el chat una vez');
    assert.equal(fallo.hidden, true);
    // Vuelve al chat (el guardián tarda) y otra vez al inicio: se rinde.
    marco.contentWindow = ventanaDelMarco(marco, '/pages/mensajes.html');
    await marco.disparar('load');
    assert.equal(cargando.hidden, true);
    marco.contentWindow = ventanaDelMarco(marco, '/home.html');
    r.d.activeElement = marco;
    await marco.disparar('load');
    assert.deepEqual(marco.contentWindow.recargas, [], 'no hay segundo reintento');
    assert.equal(marco.hidden, true);
    assert.equal(fallo.hidden, false);
    assert.match(fallo.textContent, /No se pudo abrir Mensajes aquí\./);
    const enlace = porClase(fallo, 'msj-flot-fallo-enlace')[0];
    assert.equal(enlace.getAttribute('href'), URLS.urlPagina);
    assert.equal(enlace.textContent, 'Abrir Mensajes en la página completa');
    assert.equal(r.d.activeElement, enlace, 'el foco estaba en el chat: pasa al enlace');
    // Reabrir: sigue el aviso (el foco, al enlace).
    r.ctl.cerrar();
    await r.ctl.boton.disparar('click');
    assert.equal(r.d.activeElement, enlace);
    // Sin poder leer la dirección (otro origen): cuenta como otra dirección.
    const r2 = await montar();
    const m2 = (await abrirConMarco(r2)).marco;
    m2.contentWindow = { get location() { throw new Error('SecurityError'); } };
    await m2.disparar('load');
    await m2.disparar('load');
    assert.equal(porClase(ventanas(r2.d)[0], 'msj-flot-fallo')[0].hidden, false);
  });

  test('foco en la PRIMERA carga: al chat solo si el foco sigue dentro de la ventana (no se roba lo que se escribe en la página)', async () => {
    const r = await montar();
    const { marco } = await abrirConMarco(r);
    const titulo = porClase(ventanas(r.d)[0], 'msj-flot-titulo')[0];
    assert.equal(r.d.activeElement, titulo);
    assert.equal(titulo.getAttribute('tabindex'), '-1');
    await marco.disparar('load');
    assert.equal(r.d.activeElement, marco, 'seguía en la ventana: pasa al chat');
    const r2 = await montar();
    const m2 = (await abrirConMarco(r2)).marco;
    const campo = r2.d.createElement('input'); r2.d.body.appendChild(campo); campo.focus();
    await m2.disparar('load');
    assert.equal(r2.d.activeElement, campo, 'volvió a escribir en la página: el foco se queda ahí');
  });

  test('«Página completa» lleva la conversación abierta en la ventana (#c=…)', async () => {
    const r = await montar();
    const { marco, cw } = await abrirConMarco(r);
    await marco.disparar('load');
    const completa = porClase(ventanas(r.d)[0], 'msj-flot-completa')[0];
    await completa.disparar('click');
    assert.equal(completa.getAttribute('href'), URLS.urlPagina);
    cw.location.hash = '#c=msjAdmin1__msjTecnico1';
    await completa.disparar('click');
    assert.equal(completa.getAttribute('href'), URLS.urlPagina + '#c=msjAdmin1__msjTecnico1');
    cw.location.hash = '#c=../x';
    await completa.disparar('click');
    assert.equal(completa.getAttribute('href'), URLS.urlPagina, 'un ancla rara no pasa');
  });

  test('conteos: al montar, al volver a la pestaña (si pasaron ≥ 60 s) y al volver de la caché; nunca con la ventana abierta; sin temporizadores', async () => {
    const r = await montar();
    assert.equal(r.llamadas.contar, 1);
    r.reloj.t += 30_000;
    await r.d.dispararEn('visibilitychange');
    assert.equal(r.llamadas.contar, 1, 'menos de 60 s: no');
    r.reloj.t += ESPERA_CONTEO_MS;
    r.d.visibilityState = 'hidden';
    await r.d.dispararEn('visibilitychange');
    assert.equal(r.llamadas.contar, 1, 'pestaña escondida: no');
    r.d.visibilityState = 'visible';
    await r.d.dispararEn('visibilitychange');
    assert.equal(r.llamadas.contar, 2, 'volvió después de 60 s: sí');
    r.reloj.t += 61_000;
    await r.w.disparar('pageshow', { persisted: false });
    assert.equal(r.llamadas.contar, 2, 'pageshow sin caché: no');
    await r.w.disparar('pageshow', { persisted: true });
    assert.equal(r.llamadas.contar, 3, 'volvió de la caché de atrás/adelante: sí');
    await abrirConMarco(r);
    r.reloj.t += 120_000;
    await r.d.dispararEn('visibilitychange');
    assert.equal(r.llamadas.contar, 3, 'con la ventana abierta no se cuenta');
    assert.ok(!/setInterval|setTimeout/.test(CODIGO_JS), 'sin revisiones periódicas');
  });

  test('el conteo del cierre NO se pierde si otro conteo iba en camino: al terminar se cuenta UNA vez más y queda el número de después de leer', async () => {
    let respuesta = () => 3;
    let soltar = null;
    const r = await montar({ contar: () => respuesta() });
    assert.equal(r.llamadas.contar, 1, 'el del montaje');
    respuesta = () => new Promise((ok) => { soltar = ok; });
    const enCamino = r.ctl.contar();                  // en camino (la red tarda)
    const { marco } = await abrirConMarco(r);
    await marco.disparar('load');
    respuesta = () => 0;                              // la persona leyó en la ventana
    r.ctl.cerrar();                                   // el conteo del cierre llega mientras el otro sigue en camino
    r.ctl.contar();                                   // y otro pedido más: igual es UN solo conteo extra
    soltar(1);                                        // llega el número de ANTES de leer
    await enCamino; await espera(); await espera();
    assert.equal(r.llamadas.contar, 3, 'el del montaje, el que iba en camino y UNO más');
    assert.equal(r.ctl.numero(), 0, 'queda el número de después de leer, no el «1» viejo');
  });

  test('errores: sin_permiso → el técnico se queda sin botón y el admin sin número; red o índice → se queda lo último, con aviso en la consola, sin lanzar', async () => {
    let respuesta = () => 4;
    const r = await montar({ contar: () => respuesta() });
    assert.equal(r.ctl.numero(), 4);
    respuesta = () => { throw new ErrorChat('red'); };
    const avisos = await avisosDe(() => r.ctl.contar());
    assert.equal(r.ctl.numero(), 4, 'se queda lo último que se sabía');
    assert.deepEqual(avisos, ['[SGM] mensajes: conteo red']);
    respuesta = () => { throw new ErrorChat('indice'); };
    assert.deepEqual(await avisosDe(() => r.ctl.contar()), ['[SGM] mensajes: conteo indice']);
    respuesta = () => { throw new Error('raro'); };
    assert.deepEqual(await avisosDe(() => r.ctl.contar()), ['[SGM] mensajes: conteo desconocido']);
    respuesta = () => { throw new ErrorChat('sin_permiso'); };
    await r.ctl.contar();
    assert.equal(r.ctl.numero(), null, 'admin: sin número');
    assert.equal(r.ctl.boton.hidden, false, 'admin: el botón sigue');
    assert.equal(r.ctl.boton.getAttribute('aria-label'), 'Mensajes');
    // Técnico recordado: sin permiso → sin botón.
    const t = await montar({ sesion: sesionDe('tecnico'), almacen: almacenFalso({ ['sgm.msj.conv.' + SESIONES.tecnico.uid]: '1' }), contar: () => { throw new ErrorChat('sin_permiso'); } });
    assert.equal(t.ctl.boton.hidden, true);
    assert.ok(!conClase(t.d.documentElement, 'msj-flot-activa'));
    // Algo que falla DENTRO del montaje (p. ej. el almacén) no lanza.
    const roto = { getItem() { throw new Error('SecurityError'); }, setItem() { throw new Error('SecurityError'); } };
    const x = await montar({ almacen: roto });
    assert.ok(x.ctl, 'el admin no necesita el almacén');
  });

  test('técnico sin recordar: sin conversación → sin botón y sin conteo; con conversación → se recuerda y cuenta; recordado → no pregunta', async () => {
    const uid = SESIONES.tecnico.uid;
    const sin = await montar({ sesion: sesionDe('tecnico'), tiene: () => false });
    assert.equal(sin.ctl, null);
    assert.equal(sin.llamadas.tiene, 1);
    assert.equal(sin.llamadas.contar, 0);
    assert.equal(hojas(sin.d).length, 0, 'ni siquiera la hoja');
    assert.deepEqual(sin.almacen.datos, {}, 'sin memoria negativa: se vuelve a preguntar en la próxima carga');
    const con = await montar({ sesion: sesionDe('tecnico'), tiene: () => true, contar: () => 1 });
    assert.ok(con.ctl);
    assert.equal(con.almacen.datos['sgm.msj.conv.' + uid], '1');
    assert.equal(con.llamadas.contar, 1);
    const rec = await montar({ sesion: sesionDe('tecnico'), almacen: con.almacen, tiene: () => { throw new Error('no debe preguntar'); } });
    assert.ok(rec.ctl);
    assert.equal(rec.llamadas.tiene, 0);
    // Si la pregunta falla: sin botón y un aviso en la consola.
    let falla;
    const avisos = await avisosDe(async () => { falla = await montar({ sesion: sesionDe('tecnico'), tiene: () => { throw new ErrorChat('red'); } }); });
    assert.equal(falla.ctl, null);
    assert.deepEqual(avisos, ['[SGM] mensajes: consulta red']);
  });

  test('visitante, perfil inactivo y la página de Mensajes: nada (ni hoja, ni pregunta, ni conteo)', async () => {
    for (const op of [{ sesion: sesionDe('tecnico', { raiz: { acceso: { restringido: true } } }) }, { sesion: sesionDe('admin', { perfil: { activo: false } }) },
      { ruta: '/pages/mensajes.html' }, { sesion: null }]) {
      const r = await montar(op);
      assert.equal(r.ctl, null);
      assert.deepEqual([r.llamadas.tiene, r.llamadas.contar, hojas(r.d).length, botones(r.d).length], [0, 0, 0, 0]);
    }
  });
});

describe('tieneConversacion: UNA consulta de conteo (miembros array-contains uid, limit 1)', () => {
  test('con el doble de Firestore: sí / no, la consulta exacta, sin sesión no consulta, y los errores en llano', async () => {
    const base = crearFirestoreChat();
    const A = SESIONES.admin; const T = SESIONES.tecnico;
    base.poner('chat_conv/' + A.uid + '__' + T.uid, documentoConversacion({ yo: A, otro: T, ts: MARCA_TS }));
    assert.equal(await tieneConversacion({ uid: T.uid }, { sdk: base.F, db: base.db }), true);
    assert.equal(await tieneConversacion(() => ({ uid: SESIONES.tercero.uid }), { sdk: base.F, db: base.db }), false);
    const q = base.consultas.filter((c) => c.via === 'getCountFromServer');
    assert.equal(q.length, 2);
    assert.deepEqual(q[0], { ruta: 'chat_conv', filtros: [{ t: 'where', campo: 'miembros', opr: 'array-contains', valor: T.uid }, { t: 'limit', n: 1 }], via: 'getCountFromServer' });
    assert.equal(await tieneConversacion(null, { sdk: base.F, db: base.db }), false);
    assert.equal(await tieneConversacion({ uid: 'con-guion' }, { sdk: base.F, db: base.db }), false);
    assert.equal(base.consultas.filter((c) => c.via === 'getCountFromServer').length, 2, 'sin sesión válida no consulta');
    base.desconectar();
    await assert.rejects(tieneConversacion({ uid: T.uid }, { sdk: base.F, db: base.db }), (e) => e instanceof ErrorChat && e.codigo === 'red');
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe('la hoja nueva (assets/css/mensajes-burbuja.css)', () => {
  const sinPrint = CSS_SIN.replace(/@media print \{[\s\S]*?\n\}/, '');
  const reglas = [...sinPrint.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim().replace(/^@media[^{]*$/, ''), cuerpo: m[2] }));
  const selectores = [...CSS_SIN.matchAll(/(@?[^{}@]+)\{/g)].map((m) => m[1].trim()).filter((s) => s && !s.startsWith('@'));
  test('cada selector va bajo .msj-flot- o html.msj-flot-activa; ninguno es .msj-burbuja; nada sobre body', () => {
    assert.ok(selectores.length >= 15, 'el lector ve los selectores (' + selectores.length + ')');
    for (const s of selectores) for (const parte of s.split(',')) assert.match(parte.trim(), /^(\.msj-flot-|html\.msj-flot-activa\b)/, 'sin prefijo: ' + parte.trim());
    assert.ok(!/\.msj-burbuja/.test(CSS_SIN), '.msj-burbuja es de mensajes.css (las burbujas de cada mensaje)');
    assert.ok(!/\bbody\b/.test(selectores.join('\n')));
    // Control (L-144): un selector sin prefijo se vería.
    assert.ok(!/^(\.msj-flot-|html\.msj-flot-activa\b)/.test('.msj-burbuja'));
  });
  test('sin transition: all ni backdrop-filter; con @media print y prefers-reduced-motion', () => {
    assert.ok(!/transition\s*:[^;]*\ball\b/i.test(CSS_SIN));
    assert.ok(!/backdrop-filter/i.test(CSS_SIN));
    assert.match(CSS_SIN, /@media print \{[^}]*\.msj-flot-boton, \.msj-flot-ventana \{ display: none !important; \}/);
    assert.match(CSS_SIN, /@media \(prefers-reduced-motion: reduce\) \{\s*\.msj-flot-boton \{ transition: none; \}/);
  });
  test('capas: botón z 35 y ventana z 38, DEBAJO de todo modal, cajón, velo, menú o aviso de las páginas; los mapas en su capa; padding de 104 px abajo en .app-main', () => {
    const z = (clase) => { const r = reglas.find((x) => x.sel === '.' + clase); assert.ok(r, clase); return Number(/z-index:\s*(\d+)/.exec(r.cuerpo)[1]); };
    assert.equal(z('msj-flot-boton'), 35);
    assert.equal(z('msj-flot-ventana'), 38);
    // Las capas FIJAS de las páginas (position: fixed con z-index, en assets/css y en los <style> de las páginas):
    // modales, velos, cajones, avisos, el menú y la barra. Las variables se leen de aqua-tokens.css.
    const tokens = Object.fromEntries([...readFileSync(join(RAIZ, 'assets/css/aqua-tokens.css'), 'utf8').matchAll(/(--z-[\w-]+):\s*(\d+)/g)].map((m) => [m[1], Number(m[2])]));
    const capas = [];
    const leer = (texto, origen) => {
      const limpio = texto.replace(/\/\*[\s\S]*?\*\//g, '');
      for (const m of limpio.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sel = m[1].trim().replace(/\s+/g, ' ');
        const zm = /z-index:\s*(?:(\d+)|var\((--z-[\w-]+)(?:,\s*(\d+))?\))/.exec(m[2]);
        if (!zm || !/position:\s*fixed/.test(m[2])) continue;
        if (/::(before|after)\s*$/.test(sel)) continue;   // adornos de fondo (sin clics), no capas
        capas.push({ origen, sel, z: zm[1] !== undefined ? Number(zm[1]) : (tokens[zm[2]] ?? Number(zm[3])) });
      }
    };
    for (const n of readdirSync(join(RAIZ, 'assets/css'))) if (n.endsWith('.css') && !n.startsWith('mensajes')) leer(readFileSync(join(RAIZ, 'assets/css', n), 'utf8'), n);
    for (const dir of ['', 'pages', 'admin']) {
      for (const n of readdirSync(join(RAIZ, dir || '.'))) {
        if (!n.endsWith('.html')) continue;
        for (const st of readFileSync(join(RAIZ, dir, n), 'utf8').matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) leer(st[1], join(dir, n));
      }
    }
    // Control (L-144): el lector ve el velo del cajón de fichas, la barra (con variable) y el <style> de una página.
    assert.ok(capas.some((c) => c.sel === '.ftm-scrim' && c.z === 40), 'el lector ve .ftm-scrim 40');
    assert.ok(capas.some((c) => c.sel === '.tb' && c.z === 200), 'el lector ve la barra .tb con var(--z-nav)');
    assert.ok(capas.some((c) => c.origen.endsWith('parque-transformadores.html') && c.z === 200), 'el lector ve el <style> de una página');
    assert.ok(capas.length >= 30, 'el lector ve las capas fijas (' + capas.length + ')');
    const debajo = capas.filter((c) => c.z <= z('msj-flot-ventana'));
    assert.deepEqual(debajo, [], 'una capa de página quedaría DEBAJO de la ventana de Mensajes');
    assert.ok(z('msj-flot-boton') < z('msj-flot-ventana'));
    assert.match(CSS_SIN, /\nhtml\.msj-flot-activa \.leaflet-container \{ isolation: isolate; \}/, 'los paneles de Leaflet (400/1000) no tapan la ventana');
    assert.match(CSS_SIN, /\nhtml\.msj-flot-activa \.app-main \{ padding-bottom: 104px; \}/);
    const ventana = reglas.find((x) => x.sel === '.msj-flot-ventana').cuerpo;
    assert.match(ventana, /width: 380px; width: min\(380px, 100vw - 32px\);/);
    assert.match(ventana, /height: 600px; height: min\(600px, 100vh - 104px\); height: min\(600px, 100dvh - 104px\);/, 'respaldo en vh antes de dvh');
  });
  test('lo que burbuja.js esconde con hidden NO fija display (fuera de print, donde display: none sí sirve)', () => {
    const conDisplay = new Set(reglas.filter((r) => /(^|;|\s)display\s*:(?!\s*none)/.test(r.cuerpo))
      .flatMap((r) => [...r.sel.matchAll(/\.([\w-]+)/g)].map((x) => x[1])));
    assert.ok(conDisplay.has('msj-flot-caja') && conDisplay.has('msj-flot-cara'), 'control: el lector ve los display');
    const escondidas = new Set();
    for (const m of TEXTO_JS.matchAll(/h\('[a-z]+', \{ class: '([\w -]+)'[^}]*hidden: true/g)) m[1].split(/\s+/).forEach((x) => escondidas.add(x));
    for (const c of ['msj-flot-cuenta', 'msj-flot-fallo', 'msj-flot-ventana']) assert.ok(escondidas.has(c), 'el lector ve ' + c);
    // Y los que se esconden después: el botón, «Abriendo…» y el iframe.
    for (const [variable, clase] of [['boton', 'msj-flot-boton'], ['cargando', 'msj-flot-cargando'], ['marco', 'msj-flot-marco']]) {
      assert.match(TEXTO_JS, new RegExp('\\b' + variable + '\\.hidden = '), variable);
      escondidas.add(clase);
    }
    escondidas.add('msj-flot-boton--pagina');   // el enlace del celular ES el botón (boton.hidden también lo esconde)
    for (const c of escondidas) assert.ok(!conDisplay.has(c), c + ' fija display en mensajes-burbuja.css');
    // Control (L-144): una regla con display sobre la ventana se vería.
    assert.ok(/(^|;|\s)display\s*:(?!\s*none)/.test(' display: flex;') && !/(^|;|\s)display\s*:(?!\s*none)/.test(' display: none !important;'));
  });
});

describe('L-102 y L-116: burbuja.js es nuevo y a los publicados solo les pide nombres que ya existían al publicar §266 (d0a37a5)', () => {
  const enCommit = (c, ruta) => { try { return execFileSync('git', ['show', c + ':' + ruta], { cwd: RAIZ, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch (_) { return null; } };
  const exportsDe = (t) => new Set([...t.matchAll(/^export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]));
  test('cabecera L-102 en el JS y en la hoja; imports estáticos exactos; los nombres existían en d0a37a5', (t) => {
    for (const x of [TEXTO_JS, CSS]) assert.ok(x.slice(0, 2500).includes('Archivo NUEVO a propósito (L-102)'));
    const imports = [...TEXTO_JS.matchAll(/^import \{([^}]*)\} from '([^']+)';/gm)].map((m) => [posix.normalize(posix.join('assets/js/ui/mensajes', m[2])), m[1].split(',').map((s) => s.trim()).sort()]);
    assert.deepEqual(imports, [
      ['assets/js/ui/mensajes/aviso-campana.js', ['contarPendientes', 'textoCampana']],
      ['assets/js/domain/mensajes.js', ['COL_CHAT', 'errorChatDesde', 'esUid']],
      ['assets/js/ui/mensajes/comun.js', ['h', 'ponerClase', 'sinFallar']]
    ]);
    if (enCommit('d0a37a5', 'assets/js/ui/mensajes/comun.js') === null) { t.skip('sin git o sin el commit de §266'); return; }
    for (const [ruta, nombres] of imports) {
      const antes = exportsDe(enCommit('d0a37a5', ruta));
      for (const n of nombres) assert.ok(antes.has(n), ruta + ' no exportaba ' + n + ' en d0a37a5');
    }
    assert.equal(enCommit('d0a37a5', 'assets/js/ui/mensajes/burbuja.js'), null, 'burbuja.js es nuevo');
    assert.equal(enCommit('d0a37a5', 'assets/css/mensajes-burbuja.css'), null, 'la hoja es nueva');
  });
  test('import() dinámicos: solo el CDN de Firestore y firebase-init.js; nada en window; ni innerHTML ni clase en <body>', () => {
    const dinamicos = [...CODIGO_JS.matchAll(/import\(\s*([^)]+?)\s*\)/g)].map((m) => m[1]).filter((x) => !/^'x'$/.test(x));
    assert.deepEqual([...new Set(dinamicos)].sort(), ["'../../firebase-init.js'", 'CDN_FIRESTORE']);
    assert.ok(!/(window|globalThis)\.\w+\s*=[^=]/.test(CODIGO_JS), 'nada en window');
    assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(CODIGO_JS));
    assert.ok(!/body\.(classList|className)/.test(CODIGO_JS));
    assert.ok(CODIGO_JS.includes("'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js'"), 'control: el lector no corta las direcciones');
    assert.ok(/innerHTML/.test(TEXTO_JS) && !/innerHTML/.test(CODIGO_JS), 'control: el comentario «sin innerHTML» no cuenta');
    assert.match(TEXTO_JS, /ponerClase\(raizHtml, 'msj-flot-activa', true\)/, 'la clase va en <html>');
  });
});
