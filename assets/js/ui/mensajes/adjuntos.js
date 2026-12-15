// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Mensajes (chat directo de SGM, `99 §266`) · ADJUNTOS en pantalla
// ──────────────────────────────────────────────────────────────────────────────
// Cómo se ve y se abre cada archivo de un mensaje. Lo que decide cómo se ABRE son sus
// BYTES (data/mensajes.js → bajarArchivo los vuelve a tipar), nunca el tipo que declaró
// quien lo subió ni la extensión del nombre:
//   · miniatura (adj.mini): se baja UNA vez, cuando se ve en pantalla (IntersectionObserver),
//     y solo se muestra si sus bytes son JPEG. Al tocarla, la imagen completa en un visor; mientras
//     baja, «Bajando…» encima de la miniatura.
//   · el visor: guarda el foco y lo devuelve al cerrar, atrapa Tab adentro, Escape lo cierra y el
//     botón «atrás» del navegador cierra el VISOR (no la conversación: agrega una entrada al historial).
//   · video: «Reproducir · 85 MB» (el peso se ve antes) → blob → <video controls playsinline>;
//     si el navegador no lo puede reproducir (HEVC/MOV en Chrome), «Descargar».
//   · todo lo demás: «Descargar» con a.download y un Blob application/octet-stream (nunca se
//     abre en línea ni en otra pestaña: un blob: hereda el origen de SGM y la página no tiene CSP).
//   · junto al nombre, después de bajarlo, el tipo detectado por bytes («PDF», «Video MP4»…).
//   · si el archivo se subió DESPUÉS del mensaje, debajo: «Archivo agregado después del envío (dd/mm hh:mm)»
//     (la regla de Storage no ata el archivo al mensaje). bajarArchivo resuelve apenas llega el blob: trae
//     subidoEnMs si la hora ya se conoce, o null y subidoEnMsPromesa (que nunca rechaza); se marca al llegar
//     la hora, si la conversación sigue abierta.
// URL.createObjectURL vive en UNA sola función (urlValidada) que exige el tipo validado
// (comité §266; tests/mensajes_estatico.test.js lo vigila). Los blob: se liberan al salir
// de la conversación (liberar), y la caché suelta los archivos GRANDES (videos, fotos, originales):
// las miniaturas se quedan mientras la página esté abierta (repo.soltarArchivosGrandes).
// Archivo NUEVO a propósito (L-102).
// ══════════════════════════════════════════════════════════════════════════════

import { archivoAgregadoDespues, etiquetaReproducir, pesoLegible } from '../../domain/mensajes.js';
import { TEXTOS_CHAT, textoArchivoAgregadoDespues } from '../../domain/mensajes_textos.js';
import { h, vaciar, mensajeDe, sinFallar } from './comun.js';

/** Los únicos tipos que se muestran EN LÍNEA (imagen raster o video conocidos, ya validados por bytes). */
export const TIPOS_EN_LINEA = Object.freeze(['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'video/mp4', 'video/quicktime', 'video/webm']);
/** El único tipo con que se entrega una descarga. */
export const TIPO_DESCARGA = 'application/octet-stream';

/** Textos propios de los adjuntos (lo que no está en TEXTOS_CHAT). */
export const TEXTOS_ADJUNTOS = Object.freeze({
  cargandoMini: 'Cargando miniatura…',
  sinMini: 'Miniatura no disponible. Toque para ver la imagen.',
  bajando: 'Bajando… (puede tardar)',
  bajandoImagen: 'Bajando…',
  cerrar: 'Cerrar',
  noEsVideo: 'No es un video que se pueda reproducir aquí. Descárguelo para abrirlo.',
  noEsImagen: 'No es una imagen que se pueda ver aquí. Descárguela para abrirla.'
});

/**
 * La ÚNICA puerta a URL.createObjectURL del módulo. Solo acepta un Blob cuyo tipo ya se validó
 * por sus BYTES (TIPOS_EN_LINEA) o el de la descarga (application/octet-stream), y el Blob tiene
 * que traer EXACTAMENTE ese tipo. Cualquier otro (text/html, image/svg+xml, '', …) se rechaza.
 */
export function urlValidada(blob, tipoValidado) {
  const permitido = tipoValidado === TIPO_DESCARGA || TIPOS_EN_LINEA.includes(tipoValidado);
  if (!permitido || !blob || blob.type !== tipoValidado) {
    throw new Error('Este archivo no tiene un tipo validado: no se muestra en la página.');
  }
  return URL.createObjectURL(blob);
}

/** Libera un blob: (sin fallar si ya no está). */
function soltarUrl(url) { sinFallar(() => URL.revokeObjectURL(url)); }

/**
 * Entrega `blob` como descarga con ese nombre: SIEMPRE como application/octet-stream y a.download
 * (el navegador lo guarda; no lo abre en línea). new Blob([blob]) no copia la memoria.
 * @returns {Blob} lo que se entregó (las pruebas miran su tipo)
 */
export function descargarComoArchivo(blob, nombre) {
  const b = new Blob([blob], { type: TIPO_DESCARGA });
  const url = urlValidada(b, TIPO_DESCARGA);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre || 'archivo';
  a.rel = 'noopener';
  document.body.appendChild(a);
  if (typeof a.click === 'function') a.click();
  a.remove();
  const t = setTimeout(() => soltarUrl(url), 60000);
  if (t && typeof t.unref === 'function') t.unref();   // en las pruebas (Node) no retiene el proceso
  return b;
}

// Lo que el nombre o el tipo declarado SUGIEREN (solo para el rótulo del botón; abrir lo deciden los bytes).
const pareceVideo = (adj) => /^video\//i.test(adj.tipo || '') || /\.(mp4|m4v|mov|webm)$/i.test(adj.nombre || '');
const pareceImagen = (adj) => /^image\//i.test(adj.tipo || '') || /\.(jpe?g|png|gif|webp)$/i.test(adj.nombre || '');

/**
 * El gestor de adjuntos de UNA conversación abierta.
 * @param {{repo:object, convId:string, capa:HTMLElement, crearObservador?:Function, ventana?:object}} op
 *   capa: dónde se abre el visor de la imagen completa. crearObservador(cb): un IntersectionObserver
 *   (inyectable en las pruebas; por defecto el del navegador; si no existe, la miniatura baja de una vez).
 *   ventana: window (historial y «atrás» del visor; inyectable).
 * @returns {{pintar(msg, adj):HTMLElement, liberar():void, urlsVivas():number}}
 */
export function crearGestorAdjuntos({ repo, convId, capa, crearObservador, ventana } = {}) {
  const urls = new Set();
  const alVer = new Map();   // elemento observado → función que baja su miniatura
  const w = ventana || globalThis.window || null;
  let liberado = false;
  let visor = null;
  let focoPrevio = null;     // lo que tenía el foco antes de abrir el visor
  let empujado = false;      // el visor agregó una entrada al historial («atrás» lo cierra)
  let teclas = null;         // la escucha de teclado del visor (en el documento)

  const fabricar = typeof crearObservador === 'function' ? crearObservador
    : (typeof IntersectionObserver === 'function' ? (cb) => new IntersectionObserver(cb, { rootMargin: '200px 0px' }) : null);
  const observador = fabricar ? fabricar((entradas) => {
    for (const en of entradas || []) {
      if (!en || !en.isIntersecting) continue;
      const fn = alVer.get(en.target);
      alVer.delete(en.target);
      sinFallar(() => observador.unobserve(en.target));
      if (fn) fn();
    }
  }) : null;

  /** blob: para mostrar (registrado para liberarlo al salir). */
  function url(blob, tipo) {
    const u = urlValidada(blob, tipo);
    urls.add(u);
    return u;
  }

  const doc = () => globalThis.document || null;
  const enfocar = (el) => { if (el && typeof el.focus === 'function') sinFallar(() => el.focus()); };

  /**
   * Cierra el visor y devuelve el foco a lo que lo tenía. `desdeAtras`: lo cerró el «atrás» del navegador
   * (la entrada del historial ya se fue); si no, se quita la entrada que agregó el visor.
   */
  function cerrarVisor({ desdeAtras = false, sinHistorial = false } = {}) {
    if (!visor) return;
    visor.remove();
    visor = null;
    const d = doc();
    if (teclas && d && typeof d.removeEventListener === 'function') sinFallar(() => d.removeEventListener('keydown', teclas));
    teclas = null;
    if (empujado) {
      empujado = false;
      const hs = w && w.history;
      if (!desdeAtras && !sinHistorial && hs && typeof hs.back === 'function') sinFallar(() => hs.back());
    }
    const antes = focoPrevio;
    focoPrevio = null;
    if (!sinHistorial && antes && antes.isConnected !== false) enfocar(antes);
  }
  // «Atrás» con el visor abierto: cierra el visor (la conversación sigue).
  const alAtras = () => { if (visor && empujado) cerrarVisor({ desdeAtras: true }); };
  if (w && typeof w.addEventListener === 'function') w.addEventListener('popstate', alAtras);

  /** La imagen completa en un visor dentro de la página (nunca en otra pestaña). */
  function abrirVisor(r, adj) {
    cerrarVisor({ sinHistorial: true });
    const d = doc();
    focoPrevio = (d && d.activeElement) || null;
    const img = h('img', { class: 'msj-visor-img', alt: adj.nombre });
    img.setAttribute('src', url(r.blob, r.mime));
    const cerrar = h('button', { class: 'msj-btn msj-btn--sec', type: 'button', text: TEXTOS_ADJUNTOS.cerrar, onclick: () => cerrarVisor() });
    const bajar = h('button', { class: 'msj-btn msj-btn--sec', type: 'button', text: TEXTOS_CHAT.descargar, onclick: () => descargarComoArchivo(r.blob, adj.nombre) });
    visor = h('div', { class: 'msj-visor', role: 'dialog', 'aria-modal': 'true', 'aria-label': adj.nombre },
      h('div', { class: 'msj-visor-barra' }, h('span', { class: 'msj-visor-nombre', text: adj.nombre }), bajar, cerrar),
      h('div', { class: 'msj-visor-cuerpo' }, img));
    // Escape cierra; Tab no sale del visor (va de «Descargar» a «Cerrar» y vuelve).
    const enfocables = [bajar, cerrar];
    teclas = (e) => {
      if (!visor || !e) return;
      if (e.key === 'Escape') { if (typeof e.preventDefault === 'function') e.preventDefault(); cerrarVisor(); return; }
      if (e.key !== 'Tab') return;
      const actual = (doc() && doc().activeElement) || null;
      const i = enfocables.indexOf(actual);
      const siguiente = e.shiftKey ? (i <= 0 ? enfocables.length - 1 : i - 1) : (i < 0 || i >= enfocables.length - 1 ? 0 : i + 1);
      if (typeof e.preventDefault === 'function') e.preventDefault();
      enfocar(enfocables[siguiente]);
    };
    if (d && typeof d.addEventListener === 'function') d.addEventListener('keydown', teclas);
    (capa || document.body).appendChild(visor);
    // Una entrada en el historial: el «atrás» del celular cierra el visor y no la conversación.
    const hs = w && w.history;
    if (hs && typeof hs.pushState === 'function') {
      try { hs.pushState({ msjVisor: true }, ''); empujado = true; } catch (_) { empujado = false; }
    }
    enfocar(cerrar);
  }

  function pintar(msg, adj) {
    const nombre = h('span', { class: 'msj-adj-nombre', text: adj.nombre });
    const meta = h('span', { class: 'msj-adj-meta', text: pesoLegible(adj.bytes) });
    const zona = h('div', { class: 'msj-adj-zona' });
    const estado = h('p', { class: 'msj-adj-estado', role: 'status' });
    const tarde = h('p', { class: 'msj-adj-tarde', hidden: true });
    const caja = h('div', { class: 'msj-adj' }, h('div', { class: 'msj-adj-cabeza' }, nombre, meta), zona, tarde, estado);

    /** Pone «Archivo agregado después del envío (dd/mm hh:mm)» si `subidoEnMs` es más tarde que su mensaje. */
    function ponerTarde(subidoEnMs) {
      if (liberado || !tarde.hidden || !archivoAgregadoDespues(msg, subidoEnMs)) return;
      tarde.textContent = textoArchivoAgregadoDespues(subidoEnMs);
      tarde.hidden = false;
    }
    /**
     * La hora de subida llega de dos formas (bajarArchivo resuelve apenas llega el blob): `subidoEnMs` si ya se
     * conoce, o null y entonces `subidoEnMsPromesa` (nunca rechaza; null si no se supo). Se marca cuando llegue,
     * si la conversación sigue abierta.
     */
    function marcarTarde(r) {
      if (!r) return;
      if (r.subidoEnMs != null) { ponerTarde(r.subidoEnMs); return; }
      const p = r.subidoEnMsPromesa;
      if (p && typeof p.then === 'function') p.then((ms) => ponerTarde(ms), () => {});
    }

    let bajada = null;   // promesa del archivo completo (una por adjunto en esta vista)
    /** Baja el archivo completo (una vez) y muestra el tipo detectado por sus bytes. */
    function bajarCompleto(boton, rotulo) {
      if (!bajada) {
        if (boton) { boton.disabled = true; boton.textContent = TEXTOS_ADJUNTOS.bajando; }
        estado.textContent = '';
        bajada = repo.bajarArchivo(convId, msg, adj).then((r) => {
          meta.textContent = [pesoLegible(r.bytes || adj.bytes), r.etiqueta].filter(Boolean).join(' · ');
          marcarTarde(r);
          return r;
        }, (e) => {
          bajada = null;
          estado.textContent = mensajeDe(e);
          if (boton) { boton.disabled = false; boton.textContent = rotulo; }
          return null;
        });
      }
      return bajada;
    }

    function botonDescargar() {
      return h('button', {
        class: 'msj-btn msj-btn--sec', type: 'button', text: TEXTOS_CHAT.descargar + ' · ' + pesoLegible(adj.bytes),
        onclick: async (e) => {
          const b = e && e.currentTarget;
          const r = await bajarCompleto(b, TEXTOS_CHAT.descargar + ' · ' + pesoLegible(adj.bytes));
          if (!r) return;
          if (b) { b.disabled = false; b.textContent = TEXTOS_CHAT.descargar + ' · ' + pesoLegible(adj.bytes); }
          descargarComoArchivo(r.blob, adj.nombre);
        }
      });
    }

    /** Cambia la zona por «Descargar» con una explicación (lo que no se puede mostrar aquí). */
    function soloDescargar(explicacion) {
      vaciar(zona);
      if (explicacion) zona.appendChild(h('p', { class: 'msj-mini', text: explicacion }));
      zona.appendChild(botonDescargar());
    }

    function mostrarVideo(r) {
      vaciar(zona);
      const v = h('video', { class: 'msj-adj-video', 'aria-label': adj.nombre });
      v.setAttribute('controls', '');
      v.setAttribute('playsinline', '');
      v.setAttribute('preload', 'metadata');
      v.addEventListener('error', () => soloDescargar(TEXTOS_CHAT.videoNoSeVe));
      v.setAttribute('src', url(r.blob, r.mime));
      zona.appendChild(v);
    }

    if (adj.mini === true) {
      // Miniatura: se baja cuando se ve; al tocarla, la imagen completa.
      const rotulo = h('span', { class: 'msj-mini', text: TEXTOS_ADJUNTOS.cargandoMini });
      const boton = h('button', { class: 'msj-adj-mini', type: 'button', 'aria-label': TEXTOS_CHAT.verImagen + ': ' + adj.nombre }, rotulo);
      let pedida = false;
      const cargarMini = async () => {
        if (pedida || liberado) return;
        pedida = true;
        try {
          const r = await repo.bajarArchivo(convId, msg, adj, { mini: true });
          if (liberado) return;
          marcarTarde(r);
          if (!r || r.clase !== 'imagen' || r.mime !== 'image/jpeg') throw new Error('sin miniatura');
          const img = h('img', { class: 'msj-adj-mini-img', alt: adj.nombre });
          img.addEventListener('error', () => { vaciar(boton); boton.appendChild(h('span', { class: 'msj-mini', text: TEXTOS_ADJUNTOS.sinMini })); });
          img.setAttribute('src', url(r.blob, r.mime));
          vaciar(boton);
          boton.appendChild(img);
        } catch (_) {
          vaciar(boton);
          boton.appendChild(h('span', { class: 'msj-mini', text: TEXTOS_ADJUNTOS.sinMini }));
        }
      };
      // «Bajando…» encima de la miniatura mientras baja la imagen completa (con señal débil tarda).
      const marco = h('div', { class: 'msj-adj-mini-marco' }, boton);
      let bajandoMarca = null;
      boton.addEventListener('click', async () => {
        if (bajandoMarca) return;
        bajandoMarca = h('span', { class: 'msj-adj-bajando', role: 'status', text: TEXTOS_ADJUNTOS.bajandoImagen });
        marco.appendChild(bajandoMarca);
        boton.setAttribute('aria-busy', 'true');
        const r = await bajarCompleto(null, '');
        if (bajandoMarca) { bajandoMarca.remove(); bajandoMarca = null; }
        boton.removeAttribute('aria-busy');
        if (!r || liberado) return;
        if (r.clase === 'imagen') abrirVisor(r, adj);
        else soloDescargar(TEXTOS_ADJUNTOS.noEsImagen);
      });
      zona.appendChild(marco);
      if (observador) { alVer.set(boton, cargarMini); observador.observe(boton); } else queueMicrotask(cargarMini);
    } else if (pareceVideo(adj)) {
      const rotulo = etiquetaReproducir(adj.bytes);
      zona.appendChild(h('button', {
        class: 'msj-btn', type: 'button', text: rotulo,
        onclick: async (e) => {
          const r = await bajarCompleto(e && e.currentTarget, rotulo);
          if (!r || liberado) return;
          if (r.clase === 'video') mostrarVideo(r);
          else soloDescargar(TEXTOS_ADJUNTOS.noEsVideo);
        }
      }));
    } else if (pareceImagen(adj)) {
      const rotulo = TEXTOS_CHAT.verImagen + ' · ' + pesoLegible(adj.bytes);
      zona.appendChild(h('button', {
        class: 'msj-btn msj-btn--sec', type: 'button', text: rotulo,
        onclick: async (e) => {
          const b = e && e.currentTarget;
          const r = await bajarCompleto(b, rotulo);
          if (!r || liberado) return;
          if (b) { b.disabled = false; b.textContent = rotulo; }
          if (r.clase === 'imagen') abrirVisor(r, adj);
          else soloDescargar(TEXTOS_ADJUNTOS.noEsImagen);
        }
      }));
    } else {
      zona.appendChild(botonDescargar());
    }
    return caja;
  }

  return {
    pintar,
    /**
     * Al salir de la conversación: cierra el visor, deja de observar, libera los blob: y suelta de la caché
     * los archivos GRANDES (las miniaturas se quedan mientras la página esté abierta: no se vuelven a bajar).
     */
    liberar() {
      liberado = true;
      cerrarVisor({ sinHistorial: true });
      if (w && typeof w.removeEventListener === 'function') sinFallar(() => w.removeEventListener('popstate', alAtras));
      alVer.clear();
      if (observador) sinFallar(() => observador.disconnect());
      for (const u of urls) soltarUrl(u);
      urls.clear();
      if (typeof repo.soltarArchivosGrandes === 'function') sinFallar(() => repo.soltarArchivosGrandes(convId));
      else sinFallar(() => repo.olvidarArchivos(convId));
    },
    urlsVivas: () => urls.size
  };
}
