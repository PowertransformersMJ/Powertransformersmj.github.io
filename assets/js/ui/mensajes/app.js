// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Mensajes (chat directo de SGM, `99 §266`) · ARRANQUE de la pantalla
// ──────────────────────────────────────────────────────────────────────────────
// `pages/mensajes.html` lo carga con import() (L-102). Espera la sesión del guard
// (`sgm:session-ready`, L-28) y:
//   1. Si la cuenta no aceptó el acuerdo de uso VIGENTE (chat_acuerdos/{uid}__{versión}), lo muestra con
//      «Acepto» en DOS pasos (sin confirm() nativo, L-152). La regla de Firestore no deja
//      escribir un mensaje sin acuerdo.
//   2. Lista de conversaciones (en vivo, 50 como mucho) + la conversación abierta. En el
//      celular (375 px) es una sola columna: la vista cambia con una clase en el contenedor
//      .msj-app (msj-app--lista | msj-app--conv), nunca en <body>.
//   3. Admin: «Nueva conversación».
//   4. Una memoria POR CONVERSACIÓN (Map por convId, envios.js) mientras la página esté abierta:
//      el borrador (texto, casilla, archivos elegidos) y los envíos (en curso y fallidos). Salir de
//      la conversación no corta un envío ni pierde lo escrito; si un envío falla con la conversación
//      cerrada, sale un aviso de PÁGINA (a quién iba y el comienzo del texto) y, al reabrirla, el
//      envío está ahí con «Reintentar».
// El ancla #c=<convId> deja la conversación en la dirección: «atrás» en el celular vuelve a la
// lista y una recarga vuelve a la misma conversación. Si abrirla falla (no existe, no es suya, sin
// señal), se quita el ancla y se vuelve a la lista con el aviso arriba (y «Reintentar» si fue la red).
// pagehide desuscribe todas las escuchas; pageshow con `persisted` (la página volvió de la
// caché de atrás/adelante) las vuelve a abrir (molde ui/mapa/mapa-colombia.js).
// «Visto»: al volver el foco a la ventana (focus), la pestaña a la vista o al tocar en la lista la conversación
// que ya está abierta, ella intenta marcar leído (revisa que el final del hilo esté en pantalla).
// ESTADO_PAGINA (domain/mensajes_textos.js): 'vista_previa' → franja «VISTA PREVIA · sin menú»; 'publicado' → vacía.
// `embebida` (99 §269, ventana de burbuja.js): ancla que reemplaza y, cerrada, sin escuchas (sin «Visto»).
// No se expone nada en window (ni repositorio ni cuenta).
// Archivo NUEVO a propósito (L-102).
// ══════════════════════════════════════════════════════════════════════════════

import { crearRepositorioMensajes } from '../../data/mensajes.js';
import { esIdConv } from '../../domain/mensajes.js';
import {
  ACUERDO_CHAT, ESTADO_PAGINA, ROTULO_BORRADOR_CHAT, TEXTOS_CHAT, TEXTOS_CHAT_APROBADOS
} from '../../domain/mensajes_textos.js';
import { h, vaciar, aviso, mensajeDe, ponerClase, sinFallar } from './comun.js';
import { pintarLista, TEXTOS_LISTA } from './lista.js';
import { montarConversacion } from './conversacion.js';
import { montarNueva } from './nueva.js';
import { crearEnvios, TEXTOS_ENVIOS } from './envios.js';

/** Textos propios del arranque. */
export const TEXTOS_APP = Object.freeze({
  verificando: 'Verificando su sesión…',
  sinSesion: 'No hay una sesión abierta. Recargue la página e ingrese.',
  franjaDetalle: 'Esta página todavía no está en el menú: se revisa antes de abrirla al equipo.',
  elegir: 'Elija una conversación de la lista.',
  noExiste: 'Esta conversación no existe o no es suya.',
  lineaConfirmar: 'Al confirmar, queda registrado en SGM que usted aceptó este texto (versión ' + ACUERDO_CHAT.version + ').',
  reintentar: 'Reintentar'
});

function esperarSesion(ms = 30000) {
  const w = globalThis.window || globalThis;
  if (w.__sgmSession) return Promise.resolve(w.__sgmSession);
  return new Promise((res) => {
    const t = setTimeout(() => res(w.__sgmSession || null), ms);
    if (typeof w.addEventListener === 'function') {
      w.addEventListener('sgm:session-ready', () => { clearTimeout(t); res(w.__sgmSession || null); }, { once: true });
    }
  });
}

/** El convId del ancla (#c=<convId>), o null. */
export function convDelAncla(hash) {
  const m = /^#?c=([A-Za-z0-9_]+)$/.exec(String(hash || ''));
  return m && esIdConv(m[1]) ? m[1] : null;
}

function pintarFranja(franja) {
  if (!franja) return;
  vaciar(franja);
  if (ESTADO_PAGINA === 'vista_previa') {
    franja.appendChild(h('div', { class: 'msj-franja-fila msj-franja--previa' },
      h('b', { text: TEXTOS_CHAT.franjaVistaPrevia }),
      h('span', { text: TEXTOS_APP.franjaDetalle })));
  }
}

/** El acuerdo de uso: se acepta en dos pasos. Resuelve cuando quedó aceptado. */
function pedirAcuerdo(raiz, repo) {
  return new Promise((resolver) => {
    vaciar(raiz);
    const estado = h('div', { class: 'msj-estado', 'aria-live': 'polite' });
    const acepto = h('button', { class: 'msj-btn', type: 'button', text: TEXTOS_CHAT.acepto });
    const paso1 = h('div', {}, h('div', { class: 'msj-acciones' }, acepto));
    const confirmarBtn = h('button', { class: 'msj-btn', type: 'button', text: TEXTOS_CHAT.confirmarAcepto });
    const cancelarBtn = h('button', { class: 'msj-btn msj-btn--sec', type: 'button', text: TEXTOS_CHAT.cancelar });
    const paso2 = h('div', { class: 'msj-confirmar', hidden: true },
      h('p', { class: 'msj-confirmar-texto', text: TEXTOS_APP.lineaConfirmar }),
      h('div', { class: 'msj-acciones' }, confirmarBtn, cancelarBtn));
    let ocupado = false;
    acepto.addEventListener('click', () => { if (ocupado) return; paso1.hidden = true; paso2.hidden = false; vaciar(estado); });
    cancelarBtn.addEventListener('click', () => { if (ocupado) return; paso2.hidden = true; paso1.hidden = false; });
    confirmarBtn.addEventListener('click', async () => {
      if (ocupado) return;
      ocupado = true;
      confirmarBtn.disabled = true; cancelarBtn.disabled = true;
      vaciar(estado);
      try {
        await repo.aceptarAcuerdo();
        estado.appendChild(aviso(TEXTOS_CHAT.acuerdoGuardado, 'ok'));
        resolver(true);
      } catch (e) {
        estado.appendChild(aviso(mensajeDe(e), 'error'));
        ocupado = false;
        confirmarBtn.disabled = false; cancelarBtn.disabled = false;
      }
    });
    raiz.appendChild(h('section', { class: 'msj-acuerdo', 'aria-labelledby': 'msjAcuerdoTitulo' },
      h('h2', { class: 'msj-subtitulo', id: 'msjAcuerdoTitulo', text: ACUERDO_CHAT.titulo }),
      TEXTOS_CHAT_APROBADOS ? null : h('p', { class: 'msj-borrador', text: ROTULO_BORRADOR_CHAT }),
      h('div', { class: 'msj-acuerdo-texto' }, ACUERDO_CHAT.texto.split('\n').map((l) => h('p', { text: l }))),
      paso1, paso2, estado));
  });
}

/** ¿Ya aceptó? Si no se pudo saber (sin red), lo dice y deja «Reintentar». */
function revisarAcuerdo(raiz, repo) {
  return new Promise((resolver) => {
    const intentar = async () => {
      try { resolver(await repo.acuerdoAceptado()); } catch (e) {
        vaciar(raiz);
        raiz.appendChild(aviso(mensajeDe(e), 'error'));
        raiz.appendChild(h('div', { class: 'msj-acciones' },
          h('button', { class: 'msj-btn', type: 'button', text: TEXTOS_APP.reintentar, onclick: () => { vaciar(raiz); raiz.appendChild(h('p', { class: 'msj-cargando', text: TEXTOS_CHAT.cargando })); intentar(); } })));
      }
    };
    intentar();
  });
}

/**
 * @param {HTMLElement} raiz
 * @param {{franja?:HTMLElement, embebida?:boolean, repo?:object, ventana?:object, wakeLock?:object, crearObservador?:Function}} [op]
 *   embebida: dentro de la ventana de abajo a la derecha (pages/mensajes.html?embebido=1 en un iframe, 99 §269).
 *   repo, ventana (window), wakeLock y crearObservador: inyectables (pruebas y vista previa); la página no los pasa.
 * @returns {Promise<{abrir(convId):Promise<void>, volver():void, cerrar():void}|null>}
 */
export async function montarMensajes(raiz, { franja, embebida = false, repo: repoInyectado, ventana, wakeLock, crearObservador } = {}) {
  const w = ventana || globalThis.window || null;
  vaciar(raiz);
  raiz.appendChild(h('p', { class: 'msj-cargando', text: TEXTOS_APP.verificando }));
  await esperarSesion();
  pintarFranja(franja);

  const repo = repoInyectado || crearRepositorioMensajes();
  let yo;
  try { yo = repo.quienSoy(); } catch (e) {
    vaciar(raiz);
    raiz.appendChild(aviso(e && e.codigo === 'cuenta' ? mensajeDe(e) : TEXTOS_APP.sinSesion, 'error'));
    return null;
  }

  vaciar(raiz);
  raiz.appendChild(h('p', { class: 'msj-cargando', text: TEXTOS_CHAT.cargando }));
  if (!(await revisarAcuerdo(raiz, repo))) await pedirAcuerdo(raiz, repo);

  // ── Armazón: avisos de la página + lista + conversación ────────────────────
  vaciar(raiz);
  const avisosPagina = h('div', { class: 'msj-avisos-pagina' });
  const app = h('div', { class: 'msj-app msj-app--lista' });
  const cajaLista = h('div', { class: 'msj-lista-caja' });
  const avisoLista = h('div', { class: 'msj-lista-aviso' });
  const colLista = h('section', { class: 'msj-col-lista', 'aria-label': TEXTOS_LISTA.titulo },
    h('div', { class: 'msj-lista-cabecera' },
      h('h2', { class: 'msj-subtitulo', text: TEXTOS_LISTA.titulo }),
      yo.esAdmin ? h('button', { class: 'msj-btn msj-nueva-btn', type: 'button', text: TEXTOS_CHAT.nuevaConversacion, onclick: () => abrirNueva() }) : null),
    avisoLista, cajaLista);
  const colConv = h('section', { class: 'msj-col-conv', 'aria-label': 'Conversación' });
  app.append(colLista, colConv);
  // `contenido` se esconde (sin desmontar nada: la conversación y sus borradores siguen) mientras se vuelve a
  // pedir el acuerdo en `acuerdoOtraVez` (un envío falló con ErrorChat 'acuerdo').
  const contenido = h('div', { class: 'msj-contenido' }, avisosPagina, app);
  const acuerdoOtraVez = h('div', { class: 'msj-acuerdo-otra-vez', hidden: true });
  raiz.append(contenido, acuerdoOtraVez);

  let vista = null;          // la conversación abierta
  let turno = 0;             // cada apertura invalida las anteriores (respuestas tardías)
  let quitarLista = null;
  let estadoLista = { lista: null, desdeCache: false, error: null };

  // ── Memoria por conversación (sobrevive a cerrar la vista) y avisos de página ──
  const memorias = new Map();          // convId → envios.js
  const avisosPorConv = new Map();     // convId → elemento del aviso de página
  function quitarAvisoPagina(convId) {
    const el = avisosPorConv.get(convId);
    if (el) { el.remove(); avisosPorConv.delete(convId); }
  }
  /** Un envío falló (o dejó un aviso) con su conversación cerrada: se dice en la página, fuera de la vista. */
  function avisarPagina({ tipo, texto, convId }) {
    quitarAvisoPagina(convId);
    const el = h('div', { class: 'msj-aviso-pagina msj-aviso-pagina--' + (tipo === 'fallo' ? 'error' : 'aviso'), role: tipo === 'fallo' ? 'alert' : 'status' },
      h('p', { class: 'msj-aviso-pagina-texto', text: texto }),
      h('div', { class: 'msj-acciones' },
        h('button', { class: 'msj-btn', type: 'button', text: TEXTOS_ENVIOS.abrirConversacion, onclick: () => abrir(convId) }),
        h('button', { class: 'msj-btn msj-btn--sec', type: 'button', text: TEXTOS_ENVIOS.cerrarAviso, onclick: () => quitarAvisoPagina(convId) })));
    avisosPorConv.set(convId, el);
    avisosPagina.appendChild(el);
    // Fijo arriba al desplazarse (sticky); si la página está más arriba y no se ve, se trae una vez a la vista.
    if (typeof el.scrollIntoView === 'function') sinFallar(() => el.scrollIntoView({ block: 'nearest' }));
  }
  /**
   * Un envío falló porque la cuenta no tiene el acuerdo vigente: se vuelve a mostrar el acuerdo (el mismo flujo de
   * la primera vez, en dos pasos). Al aceptarlo, vuelve la pantalla tal como estaba: la conversación abierta, su
   * borrador y el envío que falló con su «Reintentar», que ahora dice «Acuerdo aceptado. Toque «Reintentar»…»
   * (TEXTOS_CHAT.acuerdoAceptadoReintentar; no se reenvía solo).
   */
  let pidiendoAcuerdo = null;
  function volverAPedirAcuerdo() {
    if (pidiendoAcuerdo) return pidiendoAcuerdo;
    contenido.hidden = true;
    acuerdoOtraVez.hidden = false;
    pidiendoAcuerdo = pedirAcuerdo(acuerdoOtraVez, repo).then(() => {
      pidiendoAcuerdo = null;
      vaciar(acuerdoOtraVez);
      acuerdoOtraVez.hidden = true;
      contenido.hidden = false;
      // De vuelta a la caja para escribir de la conversación abierta (ahí está el «Reintentar»).
      if (vista && typeof colConv.scrollIntoView === 'function') sinFallar(() => colConv.scrollIntoView({ block: 'end' }));
      // Los envíos que fallaron por el acuerdo (de todas las conversaciones) ya no lo piden: «Toque Reintentar».
      for (const m of memorias.values()) sinFallar(() => m.acuerdoAceptado());
    });
    if (typeof acuerdoOtraVez.scrollIntoView === 'function') sinFallar(() => acuerdoOtraVez.scrollIntoView({ block: 'start' }));
    return pidiendoAcuerdo;
  }
  function memoriaDe(conv) {
    let m = memorias.get(conv.id);
    if (!m) {
      m = crearEnvios({
        repo, convId: conv.id, para: (conv.otro && conv.otro.nombre) || '', wakeLock, alAvisoPagina: avisarPagina,
        alFaltaAcuerdo: () => { volverAPedirAcuerdo(); }
      });
      memorias.set(conv.id, m);
    }
    return m;
  }

  /** El aviso arriba de la lista (abrir una conversación falló), con «Reintentar» si fue la red. */
  function ponerAvisoLista(texto, reintentar) {
    vaciar(avisoLista);
    avisoLista.appendChild(aviso(texto, 'error'));
    if (typeof reintentar === 'function') {
      avisoLista.appendChild(h('div', { class: 'msj-acciones' },
        h('button', { class: 'msj-btn', type: 'button', text: TEXTOS_APP.reintentar, onclick: () => { vaciar(avisoLista); reintentar(); } })));
    }
  }

  const mostrar = (cual) => {
    ponerClase(app, 'msj-app--lista', cual === 'lista');
    ponerClase(app, 'msj-app--conv', cual === 'conv');
  };
  function placeholder() {
    vaciar(colConv);
    colConv.appendChild(h('p', { class: 'msj-vacio msj-elegir', text: TEXTOS_APP.elegir }));
  }
  function repintarLista() {
    pintarLista(cajaLista, { ...estadoLista, uid: yo.uid, activa: vista ? vista.id : null, alAbrir: (id) => abrir(id) });
  }

  function escucharLista() {
    if (quitarLista) return;
    quitarLista = repo.escucharConversaciones(({ lista, desdeCache }) => {
      estadoLista = { lista, desdeCache, error: null };
      repintarLista();
      if (vista) {
        const c = lista.find((x) => x.id === vista.id);
        if (c) vista.actualizarConv(c);
      }
    }, (e) => {
      estadoLista = { ...estadoLista, error: e };
      repintarLista();
    });
  }
  function dejarLista() {
    if (quitarLista) { const f = quitarLista; quitarLista = null; sinFallar(f); }
  }

  // ── Ancla (#c=<convId>) ────────────────────────────────────────────────────
  // Una sola entrada del historial por conversación abierta: abrir desde la lista la AGREGA (así «atrás» en el
  // celular vuelve a la lista); pasar de una conversación a otra la REEMPLAZA; «Volver a la lista» regresa por el
  // historial si la entrada la puso esta página (si se entró con el ancla ya puesta, solo la quita).
  const loc = () => (w && w.location) || null;
  const hist = () => (w && w.history) || null;
  const sinAncla = (l) => String(l.pathname || '') + String(l.search || '');
  let empujada = false;
  function ponerAncla(id) {
    const l = loc();
    if (!l) return;
    const actual = convDelAncla(l.hash);
    if (actual === id) return;
    const hs = hist();
    // En la ventana (embebida) siempre se reemplaza: el historial de la pestaña es CONJUNTO con el de la página.
    if ((actual || embebida) && hs && typeof hs.replaceState === 'function') { sinFallar(() => hs.replaceState(null, '', sinAncla(l) + '#c=' + id)); return; }
    sinFallar(() => { l.hash = 'c=' + id; });
    empujada = true;
  }
  function quitarAncla() {
    const l = loc();
    if (!l || !convDelAncla(l.hash)) { empujada = false; return; }
    const hs = hist();
    if (empujada && hs && typeof hs.back === 'function') { empujada = false; sinFallar(() => hs.back()); return; }
    empujada = false;
    if (hs && typeof hs.replaceState === 'function') sinFallar(() => hs.replaceState(null, '', sinAncla(l)));
    else sinFallar(() => { l.hash = ''; });
  }

  /**
   * Quita el ancla SIN navegar (reemplaza la entrada actual): si abrir falló, ir «atrás» podría volver a otra
   * conversación (la entrada anterior) y borrar el aviso.
   */
  function quitarAnclaSinVolver() {
    empujada = false;
    const l = loc();
    if (!l || !convDelAncla(l.hash)) return;
    const hs = hist();
    if (hs && typeof hs.replaceState === 'function') sinFallar(() => hs.replaceState(null, '', sinAncla(l)));
    else sinFallar(() => { l.hash = ''; });
  }

  function cerrarVista() {
    if (vista) { const v = vista; vista = null; v.cerrar(); }
  }

  /** Abrir falló: se quita el ancla y se vuelve a la lista, con el aviso arriba de ella. */
  function falloAlAbrir(texto, reintentar) {
    placeholder();
    mostrar('lista');
    quitarAnclaSinVolver();
    ponerAvisoLista(texto, reintentar);
    repintarLista();
  }

  async function abrir(convId, convConocida) {
    // La que ya está abierta: se muestra y se intenta marcar leído (la vista revisa foco, pestaña y final a la vista).
    if (vista && vista.id === convId) { mostrar('conv'); vista.marcar(); return; }
    const mio = ++turno;
    cerrarVista();
    vaciar(colConv);
    colConv.appendChild(h('p', { class: 'msj-cargando', text: TEXTOS_CHAT.cargando }));
    mostrar('conv');
    let conv = convConocida || (estadoLista.lista || []).find((x) => x.id === convId) || null;
    if (!conv) {
      try {
        const r = await repo.abrirConversacion(convId);
        if (mio !== turno) return;
        if (!r.existe) { falloAlAbrir(TEXTOS_APP.noExiste, null); return; }
        conv = r.conv;
      } catch (e) {
        if (mio !== turno) return;
        const deRed = !!e && (e.codigo === 'red' || e.codigo === 'tiempo');
        falloAlAbrir(mensajeDe(e), deRed ? () => abrir(convId) : null);
        return;
      }
    }
    if (mio !== turno) return;
    vaciar(avisoLista);
    quitarAvisoPagina(convId);
    vista = montarConversacion(colConv, {
      repo, conv, yo, alVolver: () => volver(), wakeLock, crearObservador, envios: memoriaDe(conv), ventana: w,
      // Terminó de abrir con la ventana ya CERRADA (la red tardó y la persona cerró antes): arranca en pausa, sin
      // escuchar ni marcar «Visto»; al abrir la ventana, alMostrar() la reanuda.
      enPausa: embebida && !ventanaVisible()
    });
    ponerAncla(convId);
    repintarLista();
  }

  function volver() {
    ++turno;
    cerrarVista();
    placeholder();
    mostrar('lista');
    quitarAncla();
    repintarLista();
  }

  function abrirNueva() {
    ++turno;
    cerrarVista();
    quitarAncla();
    mostrar('conv');
    repintarLista();
    montarNueva(colConv, { repo, alAbrir: (id, conv) => abrir(id, conv), alCancelar: () => volver() });
  }

  // Ventana de abajo a la derecha (burbuja.js, 99 §269): cerrada = como pagehide; abierta = como pageshow. La fuente
  // de verdad es el atributo data-msj-visible del iframe (burbuja.js lo pone ANTES de avisar con msj:ventana). Fuera
  // de la ventana (la página normal) siempre «visible».
  const ventanaVisible = () => {
    if (!embebida) return true;
    try { const f = w && w.frameElement; return !f || !f.dataset || f.dataset.msjVisible !== '0'; } catch (_) { return true; }
  };
  const alOcultar = () => { dejarLista(); if (vista) vista.pausar(); };
  const alMostrar = () => { escucharLista(); if (vista) vista.reanudar(); };

  // ── Escuchas, ancla y ciclo de vida de la página ───────────────────────────
  if (w && typeof w.addEventListener === 'function') {
    w.addEventListener('pagehide', () => { dejarLista(); if (vista) vista.pausar(); });
    // Volver de la caché con la ventana CERRADA no vuelve a escuchar (si no, podría marcar «Visto» escondida).
    w.addEventListener('pageshow', (e) => { if (e && e.persisted && ventanaVisible()) { escucharLista(); if (vista) vista.reanudar(); } });
    w.addEventListener('hashchange', () => {
      const l = loc();
      const id = l ? convDelAncla(l.hash) : null;
      if (!id) empujada = false;
      if (id && (!vista || vista.id !== id)) abrir(id);
      else if (!id && vista) volver();
    });
    // La ventana recupera el foco: la conversación abierta marca leído si el final del hilo se ve.
    w.addEventListener('focus', () => { if (vista) vista.marcar(); });
  }
  if (embebida && w && typeof w.addEventListener === 'function') {
    w.addEventListener('msj:ventana', () => (ventanaVisible() ? alMostrar() : alOcultar()));
  }
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'hidden' && vista) vista.marcar(); });
  }

  placeholder();
  escucharLista();
  repintarLista();
  const inicial = loc() ? convDelAncla(loc().hash) : null;
  if (inicial) await abrir(inicial);
  // Si la ventana se cerró antes de terminar de montar (el aviso llegó antes que la escucha), se pausa ahora.
  if (embebida && !ventanaVisible()) alOcultar();

  return {
    abrir: (id) => abrir(id),
    volver,
    /** Cierra todo (pruebas y vista previa). */
    cerrar() { dejarLista(); cerrarVista(); },
    /** Para las pruebas: ¿la lista está escuchando? ¿y la conversación? */
    estado: () => ({ lista: !!quitarLista, conversacion: vista ? vista.escuchando() : null, abierta: vista ? vista.id : null })
  };
}
