// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Mensajes (chat directo de SGM, `99 §266`) · BOTÓN ABAJO A LA DERECHA (`99 §269`)
// ──────────────────────────────────────────────────────────────────────────────
// Pedido del Ingeniero: que el chat se sitúe en la parte inferior derecha de la página. aqua-shell.js carga
// este archivo con import() (dirección absoluta y catch) cuando llega la sesión; si algo falla, la página
// sigue igual (nunca lanza).
//   · Quién lo ve (decidirBurbuja, pura): el administrador siempre; los demás, si tienen al menos UNA
//     conversación (una consulta de conteo con limit 1; el «sí» se recuerda en localStorage
//     sgm.msj.conv.<uid>, porque las conversaciones no se borran). Nunca: visitantes, perfiles que no están
//     activos (la regla exige activo == true), el admin de arranque sin perfil ni la propia página de Mensajes.
//   · El número rojo: conversaciones con algo sin leer (contarPendientes y textoCampana de aviso-campana.js,
//     «50+» como tope). Se cuenta al montar, al volver a la pestaña (si pasaron ≥ 60 s) y al cerrar la
//     ventana. Sin escucha en vivo ni revisiones periódicas (comité §266, opción B).
//   · Computador (ratón y pantalla normal, MEDIA_VENTANA): el botón abre una ventana abajo a la derecha con la
//     página REAL de Mensajes dentro de un <iframe> (pages/mensajes.html?embebido=1). El iframe se crea al
//     primer toque y NUNCA se mueve ni se vuelve a crear (moverlo lo recargaría y se perdería lo escrito).
//     Cerrar la esconde (hidden), pone data-msj-visible="0" en el iframe y DESPUÉS avisa con el evento
//     msj:ventana: el chat deja de escuchar, como al salir de la página, y no puede marcar «Visto». Se pausan
//     sus videos y audios. Escape cierra (si el visor o la pregunta de cédula no lo atendieron antes). Al
//     cambiar de página, la ventana queda cerrada.
//   · Celular y tableta: el botón es un enlace a la página Mensajes completa (ya probada con teclado).
//   · Si el iframe termina en otra dirección (el guardián lo mandó al ingreso o al inicio), se recarga UNA vez;
//     si vuelve a pasar, se esconde y queda «No se pudo abrir Mensajes aquí.» con el enlace a la página completa.
// Nada en window; nada sobre <body> (la clase va en <html>). Documento, ventana, almacén, conteos, reloj y modo
// se pueden inyectar (pruebas y vista previa).
// Archivo NUEVO a propósito (L-102).
// ══════════════════════════════════════════════════════════════════════════════

import { contarPendientes, textoCampana } from './aviso-campana.js';
import { COL_CHAT, esUid, errorChatDesde } from '../../domain/mensajes.js';
import { h, ponerClase, sinFallar } from './comun.js';

const CDN_FIRESTORE = 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
const SVG = 'http://www.w3.org/2000/svg';
const ID_VENTANA = 'msjFlotVentana';
const ID_TITULO = 'msjFlotTitulo';
const CLAVE_MEMORIA = 'sgm.msj.conv.';
const RUTA_MENSAJES = /\/pages\/mensajes(\.html)?$/;

/** Quién ve el botón: 'admin' (solo administradores) o 'todos' (admin siempre; los demás con ≥ 1 conversación). */
export const PARA_QUIEN = 'todos';

/** Computador con ratón y pantalla normal → ventana; si no (celular, tableta, pantalla chica, zoom grande) → página. */
export const MEDIA_VENTANA = '(hover: hover) and (pointer: fine) and (min-width: 601px) and (min-height: 561px)';

/** Al volver a la pestaña se cuenta otra vez solo si pasó al menos esto desde el último conteo. */
export const ESPERA_CONTEO_MS = 60 * 1000;

/** Lo que dice el botón y la ventana. */
export const TEXTOS_BURBUJA = Object.freeze({
  titulo: 'Mensajes',
  paginaCompleta: 'Página completa',
  cerrar: 'Cerrar',
  cerrarEtiqueta: 'Cerrar la ventana de Mensajes',
  abriendo: 'Abriendo Mensajes…',
  noSeAbrio: 'No se pudo abrir Mensajes aquí.',
  abrirCompleta: 'Abrir Mensajes en la página completa',
  marco: 'Mensajes de SGM',
  sinNumero: 'Mensajes',
  nadaSinLeer: 'Mensajes: nada sin leer'
});

/**
 * Las direcciones propias, relativas a ESTE archivo: sirven igual desde /home.html, /pages/… o /admin/….
 * @param {string} [base]  la dirección de burbuja.js (por defecto, import.meta.url)
 * @returns {{css:string, pagina:string, chat:string}}
 */
export function direccionesBurbuja(base = import.meta.url) {
  const pagina = new URL('../../../../pages/mensajes.html', base).href;
  return { css: new URL('../../../css/mensajes-burbuja.css?v=269', base).href, pagina, chat: pagina + '?embebido=1' };
}

/**
 * ¿Se muestra el botón? 'no' | 'si' | 'consultar' (hay que preguntar si tiene alguna conversación). Pura.
 * @param {object|null} sesion  la del guardián: {user:{uid}, profile, role, acceso}
 * @param {{ruta?:string, recordada?:boolean, paraQuien?:string}} [op]
 *   ruta: location.pathname; recordada: ya se sabe que tiene conversación (localStorage).
 */
export function decidirBurbuja(sesion, { ruta = '', recordada = false, paraQuien = PARA_QUIEN } = {}) {
  const s = sesion && typeof sesion === 'object' ? sesion : null;
  const uid = s && s.user ? s.user.uid : null;
  if (!s || !esUid(uid)) return 'no';
  const p = s.profile && typeof s.profile === 'object' ? s.profile : {};
  const rol = String(s.role || p.rol || '');
  if ((s.acceso && s.acceso.restringido) || rol.toLowerCase() === 'visitante') return 'no';
  if (p.legacy === true) return 'no';
  if (p.activo !== true) return 'no';
  if (RUTA_MENSAJES.test(String(ruta || ''))) return 'no';
  const admin = rol === 'admin';
  if (paraQuien === 'admin' && !admin) return 'no';
  if (admin) return 'si';
  return recordada ? 'si' : 'consultar';
}

/** 'ventana' (computador) o 'pagina' (celular y tableta), según MEDIA_VENTANA. Pura. */
export function modoBurbuja(coincide) {
  return coincide === true ? 'ventana' : 'pagina';
}

/** Lo que el botón dice a un lector de pantalla (y en su title). null = no se sabe el número. */
export function etiquetaBurbuja(n) {
  if (n == null) return TEXTOS_BURBUJA.sinNumero;
  const t = textoCampana(n);
  if (!t) return TEXTOS_BURBUJA.nadaSinLeer;
  return 'Mensajes: ' + t + (t === '1' ? ' conversación con mensajes sin leer' : ' conversaciones con mensajes sin leer');
}

/**
 * ¿La persona tiene al menos una conversación? UNA consulta de conteo (miembros array-contains uid, limit 1).
 * @param {{uid:string}|(() => {uid:string})} sesion
 * @param {{sdk?:object, db?:object}} [op]  SDK de firebase-firestore e instancia (inyectables)
 * @returns {Promise<boolean>}  lanza ErrorChat si la consulta falla
 */
export async function tieneConversacion(sesion, { sdk, db } = {}) {
  const s = typeof sesion === 'function' ? sesion() : sesion;
  if (!s || !esUid(s.uid)) return false;
  const F = sdk || (await import(CDN_FIRESTORE));
  let d = db;
  if (!d) { const fb = await import('../../firebase-init.js'); d = fb.getDbSafe(); }
  if (!d) throw errorChatDesde({ code: 'unavailable' });
  const q = F.query(F.collection(d, COL_CHAT.conv), F.where('miembros', 'array-contains', s.uid), F.limit(1));
  let r;
  try { r = await F.getCountFromServer(q); } catch (e) { throw errorChatDesde(e); }
  const n = Number(r && typeof r.data === 'function' ? r.data().count : NaN);
  return Number.isFinite(n) && n > 0;
}

/** ¿`el` está dentro de `caja` (o es ella)? */
function dentro(el, caja) {
  for (let n = el; n; n = n.parentNode) if (n === caja) return true;
  return false;
}

/** El ícono del botón (SVG propio, sin innerHTML). */
function icono(d) {
  if (typeof d.createElementNS !== 'function') return null;
  const svg = d.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'msj-flot-icono');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const p = d.createElementNS(SVG, 'path');
  p.setAttribute('d', 'M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-7l-5 4v-4H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z');
  p.setAttribute('fill', 'none');
  p.setAttribute('stroke', 'currentColor');
  p.setAttribute('stroke-width', '2');
  p.setAttribute('stroke-linejoin', 'round');
  svg.appendChild(p);
  return svg;
}

/** Pone la hoja de estilos con <link> y espera: true si cargó, false si falló. */
function cargarHoja(d, url) {
  return new Promise((listo) => {
    const link = h('link', { rel: 'stylesheet', href: url, onload: () => listo(true), onerror: () => listo(false) });
    (d.head || d.documentElement || d.body).appendChild(link);
  });
}

const avisarConsola = (que, codigo) => sinFallar(() => console.warn('[SGM] mensajes: ' + que, codigo));

/**
 * Monta el botón (y, en el computador, la ventana al primer toque). Nunca lanza: si algo falla, no hay botón.
 * @param {object} sesion  la del guardián (window.__sgmSession)
 * @param {object} [op]  inyectables (pruebas y vista previa): documento (el mismo `document` que usa h()), ventana,
 *   almacen (localStorage), contar() y tieneConversacion() (promesas), coincide (MEDIA_VENTANA), urlCss, urlPagina,
 *   urlChat, ahora() y paraQuien.
 * @returns {Promise<object|null>}  el control (pruebas y vista previa) o null si no hay botón
 */
export async function montarBurbuja(sesion, op = {}) {
  try {
    return await montar(sesion, op);
  } catch (e) {
    avisarConsola('botón', e);
    return null;
  }
}

async function montar(sesion, {
  documento = globalThis.document, ventana = globalThis.window, almacen, contar, tieneConversacion: preguntar,
  coincide, urlCss, urlPagina, urlChat, ahora = () => Date.now(), paraQuien = PARA_QUIEN
} = {}) {
  const d = documento;
  const w = ventana || null;
  if (!d || typeof d.createElement !== 'function' || !d.body) return null;
  const uid = sesion && sesion.user ? sesion.user.uid : null;
  const dir = direccionesBurbuja();
  const css = urlCss || dir.css;
  const pagina = urlPagina || dir.pagina;
  const chat = urlChat || dir.chat;
  const alm = almacen !== undefined ? almacen : (sinFallar(() => w && w.localStorage) || null);
  const clave = CLAVE_MEMORIA + uid;
  const recordada = !!alm && sinFallar(() => alm.getItem(clave)) === '1';
  const ruta = sinFallar(() => String(w.location.pathname)) || '';
  const decision = decidirBurbuja(sesion, { ruta, recordada, paraQuien });
  if (decision === 'no') return null;
  const yo = { uid };
  const admin = String(sesion.role || (sesion.profile && sesion.profile.rol) || '') === 'admin';
  if (decision === 'consultar') {
    const pregunta = typeof preguntar === 'function' ? preguntar : () => tieneConversacion(yo);
    let tiene = false;
    try { tiene = await pregunta(); } catch (e) { avisarConsola('consulta', (e && e.codigo) || 'desconocido'); return null; }
    if (!tiene) return null;
    if (alm) sinFallar(() => alm.setItem(clave, '1'));
  }
  if (!(await cargarHoja(d, css))) { avisarConsola('estilos', css); return null; }

  // ── El botón (al final del <body>: lo último al tabular) ─────────────────────
  const modo = modoBurbuja(typeof coincide === 'boolean' ? coincide : sinFallar(() => w.matchMedia(MEDIA_VENTANA).matches) === true);
  const raizHtml = d.documentElement || null;
  const cuenta = h('span', { class: 'msj-flot-cuenta', 'aria-hidden': 'true', hidden: true });
  const cara = h('span', { class: 'msj-flot-cara' }, icono(d), cuenta);
  const etiqueta = etiquetaBurbuja(null);
  const boton = modo === 'ventana'
    ? h('button', { class: 'msj-flot-boton', type: 'button', 'aria-controls': ID_VENTANA, 'aria-expanded': 'false', 'aria-label': etiqueta, title: etiqueta }, cara)
    : h('a', { class: 'msj-flot-boton msj-flot-boton--pagina', href: pagina, 'aria-label': etiqueta, title: etiqueta }, cara);
  d.body.appendChild(boton);
  ponerClase(raizHtml, 'msj-flot-activa', true);

  // ── El número ───────────────────────────────────────────────────────────────
  let numero = null;
  let ultimo = -Infinity;
  let contando = false;
  let retirado = false;
  let abierta = false;
  function pintar(n) {
    numero = n == null ? null : n;
    const t = numero == null ? '' : textoCampana(numero);
    cuenta.textContent = t;
    cuenta.hidden = !t;
    const e = etiquetaBurbuja(numero);
    boton.setAttribute('aria-label', e);
    boton.title = e;
  }
  /** Sin permiso para contar: quien no es admin se queda sin botón. */
  function retirar() {
    retirado = true;
    boton.hidden = true;
    ponerClase(raizHtml, 'msj-flot-activa', false);
  }
  const contarFn = typeof contar === 'function' ? contar : () => contarPendientes(yo);
  let otraVez = false;   // se pidió contar mientras otro conteo iba en camino (p. ej. al cerrar la ventana)
  async function contarYa() {
    if (retirado) return;
    if (contando) { otraVez = true; return; }   // no se pierde: se cuenta UNA vez más al terminar
    contando = true;
    ultimo = ahora();
    try {
      pintar(await contarFn());
    } catch (e) {
      const codigo = (e && e.codigo) || 'desconocido';
      if (codigo === 'sin_permiso') { if (admin) pintar(null); else retirar(); }
      else avisarConsola('conteo', codigo);   // se queda lo último que se sabía; se reintenta en el próximo momento
    } finally {
      contando = false;
    }
    // El número que llegó puede ser de ANTES de leer: se cuenta otra vez (con la ventana abierta no: al cerrarla se cuenta).
    if (otraVez) { otraVez = false; if (!abierta && !retirado) await contarYa(); }
  }
  const quizaContar = () => { if (!abierta && !retirado && ahora() - ultimo >= ESPERA_CONTEO_MS) contarYa(); };
  if (typeof d.addEventListener === 'function') {
    d.addEventListener('visibilitychange', () => { if (d.visibilityState === 'visible') quizaContar(); });
  }
  if (w && typeof w.addEventListener === 'function') {
    w.addEventListener('pageshow', (e) => { if (e && e.persisted) quizaContar(); });
  }

  // ── La ventana (solo en el computador) ───────────────────────────────────────
  let panel = null;
  let marco = null;
  let titulo = null;
  let cargando = null;
  let fallo = null;
  let enlaceFallo = null;
  let completa = null;
  let cargoBien = false;   // el chat ya cargó al menos una vez
  let malas = 0;           // cargas que terminaron en otra dirección
  let fallida = false;     // se rindió: aviso con enlace
  let posicion = null;     // desplazamiento del chat al cerrar: escondido (display: none) el navegador lo pone en 0
  const rutaChat = sinFallar(() => new URL(chat, (w && w.location && w.location.href) || undefined).pathname) || '/pages/mensajes.html';
  const esRutaChat = (r) => r === rutaChat || r === rutaChat.replace(/\.html$/, '');
  const enfocar = (el) => { if (el && typeof el.focus === 'function') sinFallar(() => el.focus({ preventScroll: true })); };

  /** «Página completa» lleva la conversación abierta en la ventana (#c=…), si hay una. */
  function conAncla(a) {
    const hash = sinFallar(() => String(marco.contentWindow.location.hash || '')) || '';
    a.setAttribute('href', /^#c=[A-Za-z0-9_]+$/.test(hash) ? pagina + hash : pagina);
  }
  function alTecla(e) {
    if (!abierta || !e || e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
    if (typeof e.preventDefault === 'function') sinFallar(() => e.preventDefault());
    cerrar();
  }
  function avisarMarco() {
    const cw = sinFallar(() => marco.contentWindow);
    if (!cw || typeof cw.dispatchEvent !== 'function') return;
    sinFallar(() => {
      const Ev = typeof cw.Event === 'function' ? cw.Event : Event;
      cw.dispatchEvent(new Ev('msj:ventana'));
    });
  }
  function pausarMedios() {
    const doc = sinFallar(() => marco.contentDocument);
    if (!doc || typeof doc.querySelectorAll !== 'function') return;
    const medios = sinFallar(() => Array.from(doc.querySelectorAll('video, audio'))) || [];
    for (const m of medios) sinFallar(() => m.pause());
  }
  function recargar() {
    const ok = sinFallar(() => { marco.contentWindow.location.replace(chat); return true; });
    if (!ok) marco.setAttribute('src', chat);
  }
  /** Cada carga del iframe: ¿quedó en el chat? (el guardián puede mandarlo al ingreso o al inicio). */
  function alCargar() {
    if (fallida) return;
    const l = sinFallar(() => marco.contentWindow.location) || null;
    const href = l ? String(sinFallar(() => l.href) || '') : '';
    if (href === 'about:blank') return;
    const r = l ? sinFallar(() => String(l.pathname)) : null;
    if (r && esRutaChat(r)) {
      // Escape dentro del chat: la escucha se pone en CADA carga (cada documento trae su propia ventana).
      const cw = sinFallar(() => marco.contentWindow);
      if (cw && typeof cw.addEventListener === 'function') sinFallar(() => cw.addEventListener('keydown', alTecla));
      if (!cargoBien) {
        cargoBien = true;
        cargando.hidden = true;
        // El foco pasa al chat solo si sigue dentro de la ventana (no se roba lo que se escribe en la página).
        if (abierta && dentro(d.activeElement, panel)) enfocar(marco);
      }
      return;
    }
    malas += 1;
    if (malas === 1) { recargar(); return; }
    fallida = true;
    const teniaFoco = dentro(d.activeElement, panel);
    marco.hidden = true;
    cargando.hidden = true;
    fallo.hidden = false;
    if (abierta && teniaFoco) enfocar(enlaceFallo);
  }
  function crearVentana() {
    titulo = h('h2', { class: 'msj-flot-titulo', id: ID_TITULO, tabindex: '-1', text: TEXTOS_BURBUJA.titulo });
    completa = h('a', { class: 'msj-flot-completa', href: pagina, text: TEXTOS_BURBUJA.paginaCompleta });
    completa.addEventListener('click', () => conAncla(completa));
    const cerrarBtn = h('button', {
      class: 'msj-flot-cerrar', type: 'button', 'aria-label': TEXTOS_BURBUJA.cerrarEtiqueta, title: TEXTOS_BURBUJA.cerrarEtiqueta,
      text: TEXTOS_BURBUJA.cerrar, onclick: () => cerrar()
    });
    cargando = h('p', { class: 'msj-flot-cargando', role: 'status', text: TEXTOS_BURBUJA.abriendo });
    enlaceFallo = h('a', { class: 'msj-flot-fallo-enlace', href: pagina, text: TEXTOS_BURBUJA.abrirCompleta });
    fallo = h('div', { class: 'msj-flot-fallo', role: 'alert', hidden: true },
      h('p', { class: 'msj-flot-fallo-texto', text: TEXTOS_BURBUJA.noSeAbrio }), enlaceFallo);
    // data-msj-visible ANTES de entrar al documento: el chat lo lee al terminar de montar.
    marco = h('iframe', { class: 'msj-flot-marco', title: TEXTOS_BURBUJA.marco, src: chat, allow: 'fullscreen', dataset: { msjVisible: '1' } });
    marco.addEventListener('load', () => alCargar());
    panel = h('div', { class: 'msj-flot-ventana', id: ID_VENTANA, role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': ID_TITULO, hidden: true },
      h('div', { class: 'msj-flot-caja' },
        h('div', { class: 'msj-flot-cabecera' }, titulo, completa, cerrarBtn),
        cargando, fallo, marco));
    d.body.appendChild(panel);
  }
  function abrir() {
    if (retirado || abierta) return;
    if (!panel) crearVentana();
    abierta = true;
    marco.dataset.msjVisible = '1';
    panel.hidden = false;
    // Vuelve al mismo punto del chat (medido: al esconder la ventana, el desplazamiento de su página queda en 0).
    if (posicion !== null) { const y = posicion; posicion = null; sinFallar(() => marco.contentWindow.scrollTo(0, y)); }
    avisarMarco();
    boton.hidden = true;
    boton.setAttribute('aria-expanded', 'true');
    if (fallida) enfocar(enlaceFallo);
    else if (cargoBien) enfocar(marco);
    else enfocar(titulo);
  }
  function cerrar() {
    if (!abierta) return;
    abierta = false;
    marco.dataset.msjVisible = '0';   // primero el atributo (la fuente de verdad), después el aviso
    avisarMarco();
    pausarMedios();
    const y = sinFallar(() => Number(marco.contentWindow.scrollY));
    posicion = Number.isFinite(y) && y > 0 ? y : null;
    panel.hidden = true;
    boton.setAttribute('aria-expanded', 'false');
    if (!retirado) boton.hidden = false;
    enfocar(boton);
    contarYa();
  }
  if (modo === 'ventana') {
    boton.addEventListener('click', () => abrir());
    if (typeof d.addEventListener === 'function') {
      d.addEventListener('keydown', (e) => { if (panel && dentro(d.activeElement, panel)) alTecla(e); });
    }
  }

  await contarYa();
  return {
    modo,
    boton,
    abrir: () => { if (modo === 'ventana') abrir(); },
    cerrar: () => { if (modo === 'ventana') cerrar(); },
    contar: () => contarYa(),
    abierta: () => abierta,
    ventana: () => panel,
    marco: () => marco,
    numero: () => numero
  };
}
