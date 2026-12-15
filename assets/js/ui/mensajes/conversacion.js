// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Mensajes (chat directo de SGM, `99 §266`) · UNA CONVERSACIÓN
// ──────────────────────────────────────────────────────────────────────────────
// · Burbujas: las propias a la derecha, las del otro a la izquierda; cada una con el nombre
//   (sellado por la regla), la fecha y la hora (Colombia). «Enviando…» mientras la escritura
//   está pendiente; «Pendiente» si quedó en cola (sin conexión o el lote tardó).
//   pintar() solo inserta o mueve las filas que no están en su lugar: las que ya están no se
//   sacan ni se vuelven a meter (no se pierde el foco ni se relee el hilo).
// · «Visto dd/mm hh:mm» bajo el último mensaje propio cuando el otro ya lo leyó.
// · Tiempo real: SOLO los 50 mensajes más nuevos (repo.escucharMensajes, unidos con
//   fusionarMensajes(…, {ventana: true}): si llegaron más de 50 mientras no se escuchaba, queda
//   la ventana, sin hueco); «Ver mensajes anteriores» trae 50 más del servidor.
// · Caja para escribir (Enter = salto de línea) + «Enviar»; «Foto o video» (accept image/*,video/*)
//   y «Archivo» (sin accept); casilla «Enviar fotos como archivo original».
// · Aviso de cédula: una VENTANA ENCIMA (abrirPregunta; sin confirm() nativo, L-152). La caja NO cambia al salir.
// · La caja fija: con un error, la lista de elegidos se recoge y la caja crece HACIA ARRIBA sin mover «Enviar»
//   (dejarEnviarEn). Ver «Caja» en mensajes.css.
// · Los envíos viven en envios.js (uno por conversación, guardado por app.js): siguen aunque se
//   cierre la vista, y al volver la caja trae el borrador y los fallidos con su «Reintentar».
//   «Reintentar» de lo escrito en la caja solo se ofrece mientras la caja coincide con lo que falló.
// · Marca leído (repo.marcarLeido) solo si la ventana tiene el foco, la pestaña se ve y el final del
//   hilo está en pantalla (IntersectionObserver; celular: también el final de la vista).
// · Computador: al abrir, la caja y el último mensaje quedan a la vista (la página se desplaza una vez).
// Lo que se esconde con `hidden` son contenedores SIN `display` en la hoja de estilos (en el
// navegador, el `display` de una clase gana sobre el atributo hidden).
// Archivo NUEVO a propósito (L-102).
// ══════════════════════════════════════════════════════════════════════════════

import {
  errorEnvio, fusionarMensajes, hayNovedad, masViejo, ordenarMensajes, pareceDocumentoEnTexto, pesoLegible,
  ventanaSinContacto, vistoPorOtro
} from '../../domain/mensajes.js';
import {
  AVISO_FIJO, ROTULO_BORRADOR_CHAT, TEXTOS_CHAT, TEXTOS_CHAT_APROBADOS, fechaHoraLarga, textoVisto
} from '../../domain/mensajes_textos.js';
import { h, vaciar, aviso, mensajeDe, ponerClase, sinFallar } from './comun.js';
import { crearGestorAdjuntos } from './adjuntos.js';
import { TEXTOS_ENVIOS, crearEnvios, cuantosArchivos, describirEnvio } from './envios.js';

/** Textos propios de la conversación (lo que no está en TEXTOS_CHAT). */
export const TEXTOS_CONVERSACION = Object.freeze({
  cargando: 'Cargando los mensajes…',
  quitar: 'Quitar',
  elegidos: 'Archivos para enviar',
  guardando: 'Guardando el mensaje…',
  preparando: 'Preparando…',
  subido: 'Subido',
  quedoPendiente: TEXTOS_ENVIOS.quedoPendiente,
  sinNombre: 'Sin nombre',
  cargandoAnteriores: 'Cargando mensajes anteriores…',
  noSeEnvio: 'No se envió: ',
  fallidos: 'Mensajes que no se enviaron'
});

let montajes = 0;   // para ids únicos (título y texto de la pregunta, lista de elegidos)
/** Un envío que falla antes de esto «falló enseguida»: «Enviar» vuelve a donde estaba antes de tocarlo. */
export const ENVIO_RAPIDO_MS = 2000;
/** Cuánto se queda el escudo de toque tras cerrar la pregunta de cédula (un doble toque dura menos). */
export const ESCUDO_MS = 450;

/** El rótulo de un archivo en su fila de avance. */
export function textoFase(p) {
  if (!p) return '';
  if (p.fase === 'preparando') return TEXTOS_CONVERSACION.preparando;
  if (p.fase === 'subiendo') return 'Subiendo… ' + Math.round(Math.max(0, Math.min(1, Number(p.fraccion) || 0)) * 100) + ' %';
  if (p.fase === 'esperando') return TEXTOS_CHAT.esperandoConexion;
  if (p.fase === 'subido') return TEXTOS_CONVERSACION.subido;
  return '';
}

/** La UNA línea de resumen del envío en curso («Subiendo 2 de 4 · 35 %», «Esperando conexión…»…). */
export function textoResumen(a) {
  if (!a) return '';
  if (a.guardando) return TEXTOS_CONVERSACION.guardando;
  if (!a.total || a.indice == null) return TEXTOS_CHAT.enviando;
  const f = a.filas[a.indice] || {};
  const cual = (a.indice + 1) + ' de ' + a.total;
  if (f.fase === 'esperando') return TEXTOS_CHAT.esperandoConexion + ' (' + cual + ')';
  if (f.fase === 'preparando') return 'Preparando ' + cual + '…';
  if (f.fase === 'subido') return 'Subido ' + cual;
  return 'Subiendo ' + cual + ' · ' + Math.round(Math.max(0, Math.min(1, Number(f.fraccion) || 0)) * 100) + ' %';
}

/**
 * Monta una conversación en `caja`.
 * @param {HTMLElement} caja
 * @param {{repo:object, conv:object, yo:{uid,nombre}, alVolver?:Function, wakeLock?:object, crearObservador?:Function,
 *   envios?:object, ventana?:object, enPausa?:boolean}} op
 *   conv: el objeto de la pantalla (domain normalizarConversacion, con `otro`). wakeLock: navigator.wakeLock
 *   (inyectable). crearObservador(cb): IntersectionObserver (inyectable). envios: la memoria de envíos de esta
 *   conversación (envios.js; app.js la guarda para que sobreviva a cerrar la vista). ventana: window (inyectable).
 *   enPausa: arranca SIN escuchar ni marcar «Visto» (la ventana de abajo a la derecha está cerrada, 99 §269);
 *   escucha con reanudar().
 * @returns {{id:string, actualizarConv(c):void, marcar():Promise<void>, pausar():void, reanudar():void, cerrar():void}}
 */
export function montarConversacion(caja, { repo, conv, yo, alVolver, wakeLock, crearObservador, envios: enviosDados, ventana, enPausa = false } = {}) {
  const convId = conv.id;
  const w = ventana || globalThis.window || null;
  let convActual = conv;
  let mapa = new Map();
  const filas = new Map();          // msgId → {fila, fecha, estadoMsg}
  let desdeCache = false;
  let primeraFoto = false;
  let hayMasVivo = false;
  let cargoAnteriores = false;
  let hayMasAnteriores = false;
  let quitarEscucha = null;
  let cerrada = false;
  let masNuevo = null;
  let desplazoPagina = false;      // la página se desplaza UNA vez al abrir (computador)
  // Envío
  const nombreOtro = (convActual.otro && convActual.otro.nombre) || TEXTOS_CONVERSACION.sinNombre;
  const envios = enviosDados || crearEnvios({ repo, convId, para: nombreOtro, wakeLock });
  const borrador = envios.borrador;
  let errorLocal = '';        // un problema de la caja (vacío, peso…) que se ve hasta que la caja cambie
  let confirmadoPara = null;  // la caja confirmada en el aviso de cédula

  const capa = h('div', { class: 'msj-capa' });
  const gestor = crearGestorAdjuntos({ repo, convId, capa, crearObservador, ventana: w });

  // ── Cabecera y aviso fijo ──────────────────────────────────────────────────
  const cabecera = h('div', { class: 'msj-conv-cabecera' },
    h('button', { class: 'msj-btn msj-btn--sec msj-volver', type: 'button', text: TEXTOS_CHAT.volver, onclick: () => sinFallar(alVolver) }),
    h('h2', { class: 'msj-conv-titulo', text: nombreOtro }));
  const avisoFijo = h('div', { class: 'msj-aviso-fijo', role: 'note' },
    TEXTOS_CHAT_APROBADOS ? null : h('b', { class: 'msj-borrador', text: ROTULO_BORRADOR_CHAT }),
    h('span', { text: AVISO_FIJO }));

  // ── Hilo ───────────────────────────────────────────────────────────────────
  const botonAnteriores = h('button', { class: 'msj-btn msj-btn--sec', type: 'button', text: TEXTOS_CHAT.verAnteriores, onclick: () => verAnteriores() });
  const pasoAnteriores = h('div', {}, botonAnteriores);
  const estadoAnteriores = h('p', { class: 'msj-mini', role: 'status' });
  const anteriores = h('div', { class: 'msj-anteriores', hidden: true }, pasoAnteriores, estadoAnteriores);
  const burbujas = h('div', { class: 'msj-burbujas' });
  const vacioHilo = h('p', { class: 'msj-vacio', text: TEXTOS_CONVERSACION.cargando });
  const estadoHilo = h('div', { class: 'msj-estado-hilo' });
  const finHilo = h('div', { class: 'msj-fin-hilo', 'aria-hidden': 'true' });
  const fin = h('div', { class: 'msj-fin', 'aria-hidden': 'true' });
  const hilo = h('div', { class: 'msj-hilo', role: 'log', 'aria-live': 'polite', 'aria-label': 'Mensajes con ' + nombreOtro },
    anteriores, vacioHilo, burbujas, finHilo);
  const visto = h('p', { class: 'msj-visto' });

  // ── Caja para escribir ─────────────────────────────────────────────────────
  const texto = h('textarea', { class: 'msj-texto-caja', rows: 2, placeholder: TEXTOS_CHAT.cajaTexto, 'aria-label': TEXTOS_CHAT.cajaTexto, autocomplete: 'off' });
  const botonEnviar = h('button', { class: 'msj-btn msj-enviar', type: 'button', text: TEXTOS_CHAT.enviar, onclick: () => alEnviar() });
  const entradaFoto = h('input', { class: 'msj-oculto', type: 'file', accept: 'image/*,video/*', multiple: true });
  const entradaArchivo = h('input', { class: 'msj-oculto', type: 'file', multiple: true });
  const casillaOriginal = h('input', { type: 'checkbox', checked: false });
  const ids = 'msjConv' + (++montajes);
  const elegidosLista = h('ul', { class: 'msj-elegidos', id: ids + 'Elegidos', 'aria-label': TEXTOS_CONVERSACION.elegidos });
  // La línea de resumen de los elegidos («4 archivos para enviar · 36 B»). Con un error a la vista la lista se recoge
  // a esta línea y «Ver archivos» / «Ocultar archivos» la abre o la cierra.
  const elegidosTotal = h('span', { class: 'msj-elegidos-total' });
  const botonVerElegidos = h('button', {
    class: 'msj-btn msj-btn--sec msj-ver-elegidos', type: 'button', text: TEXTOS_CHAT.verArchivos, 'aria-controls': ids + 'Elegidos', 'aria-expanded': 'false',
    onclick: () => { listaAbierta = !listaAbierta; pintarEnvio(); }
  });
  const pasoVerElegidos = h('span', { class: 'msj-ver-elegidos-paso', hidden: true }, botonVerElegidos);
  const elegidosCuenta = h('div', { class: 'msj-elegidos-cuenta', hidden: true }, elegidosTotal, pasoVerElegidos);
  const estado = h('div', { class: 'msj-estado', 'aria-live': 'polite' });
  const botonReintentar = h('button', { class: 'msj-btn', type: 'button', text: TEXTOS_CHAT.reintentar, onclick: () => reintentarCaja() });
  const pasoReintentar = h('div', { class: 'msj-reintentar', hidden: true }, botonReintentar);
  const fallidosLista = h('ul', { class: 'msj-fallidos', 'aria-label': TEXTOS_CONVERSACION.fallidos });
  const fallidosZona = h('div', { class: 'msj-fallidos-zona', hidden: true }, fallidosLista);
  // La pregunta de cédula: una VENTANA ENCIMA (no vive en la caja; se pone en la capa solo mientras pregunta).
  // «No» va primero y recibe el foco.
  const botonNoCedula = h('button', { class: 'msj-btn msj-btn--sec', type: 'button', text: TEXTOS_CHAT.corregir, onclick: () => corregirCedula() });
  const botonSiCedula = h('button', { class: 'msj-btn msj-btn--aviso', type: 'button', text: TEXTOS_CHAT.confirmarCedula, onclick: () => confirmarCedula() });
  const pregunta = h('div', { class: 'msj-pregunta', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': ids + 'PreguntaTitulo', 'aria-describedby': ids + 'PreguntaTexto' },
    h('h3', { class: 'msj-pregunta-titulo', id: ids + 'PreguntaTitulo', text: TEXTOS_CHAT.tituloCedula }),
    h('p', { class: 'msj-pregunta-texto', id: ids + 'PreguntaTexto', text: TEXTOS_CHAT.avisoCedula }),
    h('div', { class: 'msj-acciones msj-pregunta-acciones' }, botonNoCedula, botonSiCedula));
  const preguntaCapa = h('div', { class: 'msj-pregunta-capa' }, pregunta);
  // Escudo de toque: al cerrarse la ventana, una capa TRANSPARENTE se queda ESCUDO_MS para que el 2.º toque de un doble
  // toque sobre «No»/«Sí» no caiga en lo que estaba debajo (un «Descargar», «Ver imagen» o «Quitar»).
  const escudo = h('div', { class: 'msj-escudo-toque', 'aria-hidden': 'true' });
  let relojEscudo = null;
  // Un toque en la capa o en el texto (fuera de los dos botones) no hace nada y NO le quita el foco a «No» (el segundo
  // toque de un doble toque en «Enviar» cae aquí).
  preguntaCapa.addEventListener('mousedown', (e) => {
    const t = e && e.target;
    const enBoton = [botonNoCedula, botonSiCedula].some((b) => b === t || (t && typeof b.contains === 'function' && b.contains(t)));
    if (!enBoton && e && typeof e.preventDefault === 'function') e.preventDefault();
  });
  const resumen = h('p', { class: 'msj-envio-resumen' });
  const botonCancelar = h('button', { class: 'msj-btn msj-btn--sec msj-cancelar', type: 'button', text: TEXTOS_CHAT.cancelarEnvio, onclick: () => envios.cancelar() });
  const pasoCancelar = h('div', { class: 'msj-envio-cancelar', hidden: true }, botonCancelar);
  const envioZona = h('div', { class: 'msj-envio', hidden: true },
    h('p', { class: 'msj-no-cierre', text: TEXTOS_CHAT.noCierre }), resumen, pasoCancelar);
  const progresoLista = h('ul', { class: 'msj-progresos' });
  const progresoZona = h('div', { class: 'msj-progresos-zona', hidden: true }, progresoLista);
  // El error de la caja con su «Reintentar»: UN bloque (en el celular acostado, uno al lado del otro).
  const problema = h('div', { class: 'msj-problema' }, estado, pasoReintentar);
  // Arriba (entero, no se encoge): lo del envío, los errores y los fallidos.
  const arriba = h('div', { class: 'msj-composer-arriba' }, envioZona, problema, fallidosZona);
  // Abajo: el avance por archivo o los elegidos (con su propio desplazamiento), la caja y los botones.
  const abajo = h('div', { class: 'msj-composer-abajo' },
    progresoZona, elegidosCuenta, elegidosLista,
    h('div', { class: 'msj-composer-fila' }, texto, botonEnviar),
    h('div', { class: 'msj-composer-adjuntar' },
      h('label', { class: 'msj-btn msj-btn--sec msj-adjuntar' }, entradaFoto, h('span', { text: TEXTOS_CHAT.fotoOVideo })),
      h('label', { class: 'msj-btn msj-btn--sec msj-adjuntar' }, entradaArchivo, h('span', { text: TEXTOS_CHAT.archivo })),
      h('label', { class: 'msj-casilla' }, casillaOriginal, h('span', { text: TEXTOS_CHAT.casillaOriginal }))));
  const composer = h('div', { class: 'msj-composer' }, arriba, abajo);

  // `fin` va DESPUÉS de la caja para escribir: en el celular la caja queda fija abajo y, si se bajara solo hasta el
  // final del hilo, taparía los últimos mensajes.
  const vista = h('div', { class: 'msj-conv' }, cabecera, avisoFijo, estadoHilo, hilo, composer, capa, fin);
  vaciar(caja);
  caja.appendChild(vista);

  // ── Pintar el hilo ─────────────────────────────────────────────────────────
  function estadoDe(m) {
    if (!m.pendiente) return '';
    return desdeCache || envios.esPendiente(m.id) ? TEXTOS_CHAT.pendiente : TEXTOS_CHAT.enviando;
  }

  function filaDe(m) {
    let f = filas.get(m.id);
    if (!f) {
      const propia = m.por.uid === yo.uid;
      const fecha = h('span', { class: 'msj-burbuja-fecha' });
      const estadoMsg = h('span', { class: 'msj-burbuja-estado' });
      const burbuja = h('div', { class: 'msj-burbuja msj-burbuja--' + (propia ? 'propia' : 'ajena') },
        h('div', { class: 'msj-burbuja-cabeza' },
          h('span', { class: 'msj-burbuja-nombre', text: m.por.nombre || TEXTOS_CONVERSACION.sinNombre }), fecha),
        m.texto ? h('p', { class: 'msj-burbuja-texto', text: m.texto }) : null,
        m.adjuntos.length ? h('div', { class: 'msj-adjs' }, m.adjuntos.map((a) => gestor.pintar(m, a))) : null,
        estadoMsg);
      const fila = h('div', { class: 'msj-fila msj-fila--' + (propia ? 'propia' : 'ajena') }, burbuja);
      f = { fila, fecha, estadoMsg };
      filas.set(m.id, f);
    }
    const fechaTxt = fechaHoraLarga(m.enMs);
    if (f.fecha.textContent !== fechaTxt) f.fecha.textContent = fechaTxt;
    const est = estadoDe(m);
    if (f.estadoMsg.textContent !== est) f.estadoMsg.textContent = est;
    return f;
  }

  /** ¿La persona está al final de la conversación? (si está leyendo arriba, un mensaje nuevo no la mueve) */
  function cercaDelFinal() {
    try {
      if (hilo.scrollHeight > hilo.clientHeight + 2) return hilo.scrollHeight - hilo.scrollTop - hilo.clientHeight < 160;
      if (typeof fin.getBoundingClientRect === 'function' && typeof innerHeight === 'number') return fin.getBoundingClientRect().top < innerHeight + 240;
    } catch (_) { /* sin medidas: se baja */ }
    return true;
  }
  /**
   * Al final: el hilo en el computador (tiene su propio desplazamiento) o la página en el celular.
   * `pagina`: además, la página se desplaza lo justo para que la caja y el último mensaje se vean (al abrir).
   */
  function bajarAlFinal({ pagina = false } = {}) {
    sinFallar(() => {
      const propio = hilo.scrollHeight > hilo.clientHeight + 2;
      if (propio) hilo.scrollTop = hilo.scrollHeight;
      if (typeof fin.scrollIntoView !== 'function') return;
      if (pagina) fin.scrollIntoView({ block: 'nearest' });
      else if (!propio) fin.scrollIntoView({ block: 'end' });
    });
  }

  /** El elemento con el foco (para devolvérselo si el navegador lo perdió al mover nodos). */
  const activoAhora = () => (globalThis.document && globalThis.document.activeElement) || null;
  function devolverFoco(antes) {
    if (!antes || antes === activoAhora() || typeof antes.focus !== 'function') return;
    if (antes.isConnected === false) return;
    sinFallar(() => antes.focus({ preventScroll: true }));
  }

  function pintar({ bajar = null } = {}) {
    if (cerrada) return;
    const estabaAlFinal = cercaDelFinal();
    const enfocado = activoAhora();
    const lista = ordenarMensajes(mapa);
    // Una fila cuyo mensaje ya no está (un lote rechazado) se retira de la pantalla.
    for (const [id, f] of filas) if (!mapa.has(id)) { f.fila.remove(); filas.delete(id); }
    // Solo se insertan o mueven las filas que no están en su lugar (las demás no se tocan).
    let ref = burbujas.firstChild;
    for (const m of lista) {
      const fila = filaDe(m).fila;
      if (fila === ref) { ref = ref.nextSibling; continue; }
      burbujas.insertBefore(fila, ref);
    }
    // «Visto dd/mm hh:mm» bajo el último mensaje propio (si el otro ya lo leyó).
    const v = vistoPorOtro(convActual, yo.uid);
    if (v && v.enMs != null && filas.has(v.msgId)) {
      const t = textoVisto(v.enMs);
      if (visto.textContent !== t) visto.textContent = t;
      const destino = filas.get(v.msgId).fila;
      if (visto.parentNode !== destino) destino.appendChild(visto);
    } else if (visto.parentNode) visto.remove();
    // Vacío: sin mensajes (o sin poder revisar).
    vacioHilo.textContent = !primeraFoto ? TEXTOS_CONVERSACION.cargando : (desdeCache ? TEXTOS_CHAT.sinConexion : TEXTOS_CHAT.sinMensajes);
    vacioHilo.hidden = lista.length > 0;
    // «Ver mensajes anteriores»: si la ventana en vivo está llena, o la última página dijo que hay más.
    const hayMas = cargoAnteriores ? hayMasAnteriores : hayMasVivo;
    anteriores.hidden = !(hayMas || cargoAnteriores);
    pasoAnteriores.hidden = !hayMas;
    // Bajar al final: la primera vez, al enviar, y cuando llega un mensaje nuevo si la persona ya estaba al final
    // (no al traer anteriores). La primera foto también desplaza la página (la caja y el último, a la vista).
    const ultimo = lista.length ? lista[lista.length - 1].id : null;
    const primera = masNuevo === null && !!ultimo;
    const debeBajar = bajar === true || (bajar === null && !!ultimo && (primera || (ultimo !== masNuevo && estabaAlFinal)));
    masNuevo = ultimo;
    const pagina = primeraFoto && !desplazoPagina;
    if (pagina) desplazoPagina = true;
    if (debeBajar || pagina) bajarAlFinal({ pagina });
    devolverFoco(enfocado);
  }

  // ── Escucha en vivo ────────────────────────────────────────────────────────
  /**
   * Un mensaje propio que estaba «Enviando…» (escritura local) y ya NO viene en la foto del SERVIDOR es un
   * lote que el servidor rechazó (el SDK lo deshace): se quita, para que no quede «Enviando…» para siempre.
   * Lo pendiente siempre es lo más nuevo, así que si existiera estaría en la ventana en vivo. Con una foto de
   * la caché (sin red) no se quita nada.
   */
  function sinRechazados(m, mensajes, deCache) {
    if (deCache) return m;
    const ids = new Set(mensajes.map((x) => x.id));
    let out = m;
    for (const [id, x] of m) {
      if (x.pendiente && !ids.has(id)) { if (out === m) out = new Map(m); out.delete(id); }
    }
    return out;
  }

  function suscribir() {
    if (quitarEscucha || cerrada) return;
    quitarEscucha = repo.escucharMensajes(convId, ({ mensajes, desdeCache: dc, hayMas }) => {
      desdeCache = !!dc;
      primeraFoto = true;
      const base = sinRechazados(mapa, mensajes, desdeCache);
      // Más de 50 nuevos mientras no se escuchaba: queda la ventana (sin hueco); «anteriores» sigue desde ella.
      if (ventanaSinContacto(base, mensajes)) { cargoAnteriores = false; hayMasAnteriores = false; estadoAnteriores.textContent = ''; }
      mapa = fusionarMensajes(base, mensajes, { ventana: true });
      hayMasVivo = !!hayMas;
      vaciar(estadoHilo);
      pintar();
    }, (e) => {
      vaciar(estadoHilo);
      estadoHilo.appendChild(aviso(mensajeDe(e), 'error'));
    });
  }
  function desuscribir() {
    if (quitarEscucha) { const f = quitarEscucha; quitarEscucha = null; sinFallar(f); }
  }

  async function verAnteriores() {
    if (botonAnteriores.disabled) return;
    const cursor = masViejo(mapa);
    if (!cursor) return;
    botonAnteriores.disabled = true;
    estadoAnteriores.textContent = TEXTOS_CONVERSACION.cargandoAnteriores;
    try {
      const r = await repo.mensajesAnteriores(convId, cursor);
      if (cerrada) return;
      mapa = fusionarMensajes(mapa, r.mensajes);
      cargoAnteriores = true;
      hayMasAnteriores = !!r.hayMas;
      estadoAnteriores.textContent = r.hayMas ? '' : TEXTOS_CHAT.noHayAnteriores;
      pintar({ bajar: false });
    } catch (e) {
      estadoAnteriores.textContent = mensajeDe(e);
    } finally {
      botonAnteriores.disabled = false;
    }
  }

  // ── Leído: solo con la ventana enfocada, la pestaña a la vista y el final del hilo en pantalla ──
  // Dos marcadores: el final del hilo (dentro de su desplazamiento, en el computador) y el final de la vista
  // (después de la caja fija del celular: solo se ve cuando la página llegó al final). En el computador la caja
  // NO es fija (no tapa nada): basta con ver el final del hilo, aunque la página haya subido unos píxeles y el
  // final de la vista quede fuera. En el celular (caja fija) se exigen los dos. Sin IntersectionObserver
  // (navegador viejo, o pruebas sin él) se dan por vistos.
  const fabricaFin = typeof crearObservador === 'function' ? crearObservador
    : (typeof IntersectionObserver === 'function' ? (cb) => new IntersectionObserver(cb) : null);
  const enVista = new Map([[fin, !fabricaFin], [finHilo, !fabricaFin]]);
  const observadorFin = fabricaFin ? fabricaFin((entradas) => {
    let cambio = false;
    for (const en of entradas || []) {
      if (!en || !enVista.has(en.target)) continue;
      enVista.set(en.target, !!en.isIntersecting);
      cambio = true;
    }
    if (cambio) marcar();
  }) : null;
  if (observadorFin) for (const el of enVista.keys()) sinFallar(() => observadorFin.observe(el));
  /** ¿La caja para escribir está fija abajo (celular: sticky)? Sin poder medirlo, se supone que sí (lo estricto). */
  function cajaFija() {
    if (!w || typeof w.getComputedStyle !== 'function') return true;
    try {
      const p = String((w.getComputedStyle(composer) || {}).position || '');
      return p === '' || p === 'sticky' || p === 'fixed';
    } catch (_) { return true; }
  }
  const finALaVista = () => enVista.get(finHilo) === true && (enVista.get(fin) === true || !cajaFija());
  function conFoco() {
    const d = globalThis.document;
    if (!d) return true;
    if (d.visibilityState === 'hidden') return false;
    if (typeof d.hasFocus === 'function' && !d.hasFocus()) return false;
    return true;
  }
  async function marcar() {
    if (cerrada || !quitarEscucha) return;
    if (!conFoco() || !finALaVista()) return;
    if (!hayNovedad(convActual, yo.uid)) return;
    try { await repo.marcarLeido(convId, convActual); } catch (_) { /* no bloquea la conversación; se intenta con el próximo cambio */ }
  }

  // ── La caja: lo que se ve vive en el borrador (envios.js) ──────────────────
  /** Lo escrito en pantalla pasa al borrador (también lo que se cambió sin evento). */
  function leerCaja() {
    if (cerrada) return;
    borrador.texto = String(texto.value || '');
    borrador.original = casillaOriginal.checked === true;
  }
  /** El borrador pasa a la pantalla (al montar, o cuando un envío lo vació). */
  function ponerCaja() {
    if (texto.value !== borrador.texto) texto.value = borrador.texto;
    if (casillaOriginal.checked !== (borrador.original === true)) casillaOriginal.checked = borrador.original === true;
    pintarElegidos();
  }
  let elegidosPintados = null;
  function pintarElegidos() {
    const firma = borrador.elegidos.map((x) => x.n).join(',');
    if (firma === elegidosPintados) return;
    elegidosPintados = firma;
    vaciar(elegidosLista);
    const enviando = envios.enviando();
    for (const x of borrador.elegidos) {
      const nombre = x.archivo.name || 'archivo';
      elegidosLista.appendChild(h('li', { class: 'msj-elegido' },
        h('span', { class: 'msj-elegido-nombre', title: nombre, text: nombre }),
        h('span', { class: 'msj-elegido-peso', text: pesoLegible(x.archivo.size) }),
        h('button', {
          class: 'msj-btn msj-btn--sec msj-quitar', type: 'button', text: TEXTOS_CONVERSACION.quitar, disabled: enviando,
          'aria-label': TEXTOS_CONVERSACION.quitar + ' ' + nombre,
          onclick: () => {
            if (envios.enviando()) return;
            borrador.elegidos = borrador.elegidos.filter((y) => y !== x);
            errorLocal = '';
            pintarElegidos();
            pintarEnvio();
          }
        })));
    }
    const n = borrador.elegidos.length;
    elegidosTotal.textContent = n < 1 ? '' : cuantosArchivos(n) + ' para enviar · '
      + pesoLegible(borrador.elegidos.reduce((s, x) => s + (Number(x.archivo.size) || 0), 0));
  }
  function alElegir(entrada) {
    const nuevos = Array.from(entrada.files || []);
    for (const f of nuevos) borrador.elegidos.push({ archivo: f, n: ++borrador.contador });
    entrada.value = '';
    errorLocal = '';
    pintarElegidos();
    // Aviso inmediato si algo no se podrá enviar (peso, cantidad): no espera a «Enviar».
    const p = nuevos.length ? errorEnvio({ texto: 'x', archivos: borrador.elegidos.map((x) => x.archivo) }) : null;
    if (p) errorLocal = p;
    pintarEnvio();
  }
  entradaFoto.addEventListener('change', () => alElegir(entradaFoto));
  entradaArchivo.addEventListener('change', () => alElegir(entradaArchivo));
  // En cuanto la caja cambia: el borrador se pone al día y «Reintentar» se esconde si ya no coincide.
  texto.addEventListener('input', () => { errorLocal = ''; pintarEnvio(); });
  casillaOriginal.addEventListener('change', () => { errorLocal = ''; pintarEnvio(); });

  // ── Estado del envío (se pinta desde envios.js) ────────────────────────────
  function bloquear(si) {
    for (const el of [texto, botonEnviar, entradaFoto, entradaArchivo, casillaOriginal, botonReintentar, botonSiCedula, botonNoCedula]) el.disabled = si;
    for (const b of elegidosLista.querySelectorAll('.msj-quitar')) b.disabled = si;
    for (const b of fallidosLista.querySelectorAll('.msj-btn')) b.disabled = si;
  }

  let filasP = [];
  let envioPintado = null;
  function pintarProgreso(a) {
    if (!a || !a.total) { progresoZona.hidden = true; return; }
    if (envioPintado !== a.envio) {
      envioPintado = a.envio;
      vaciar(progresoLista);
      filasP = a.filas.map(() => {
        const barra = h('progress', { class: 'msj-progreso', max: 1, value: 0 });
        const rotulo = h('span', { class: 'msj-progreso-fase' });
        const nombre = h('span', { class: 'msj-progreso-nombre' });
        progresoLista.appendChild(h('li', { class: 'msj-progreso-fila' }, nombre, barra, rotulo));
        return { barra, rotulo, nombre };
      });
    }
    a.filas.forEach((f, i) => {
      const p = filasP[i];
      if (!p) return;
      if (p.nombre.textContent !== f.nombre) p.nombre.textContent = f.nombre;
      p.barra.value = f.fraccion;
      const r = textoFase(f);
      if (p.rotulo.textContent !== r) p.rotulo.textContent = r;
    });
    progresoZona.hidden = false;
  }

  /** La caja coincide con el fallido «de la caja»: su error y su «Reintentar» se ven. */
  function fallidoVisible() {
    const f = envios.fallidoDeLaCaja();
    return f && !envios.enviando() && f.firma === envios.firma() ? f : null;
  }
  let claveEstado = null;
  let claveFallidos = null;
  let partesAntes = new Set();     // lo que decía arriba la última vez (para saber qué es NUEVO)
  let fallidosAntes = new Set();
  let arrancada = false;           // al montar no se mueve nada
  let listaAbierta = false;        // con un error a la vista, la persona abrió la lista de elegidos («Ver archivos»)
  let formaPintada = null;         // lo que decide el alto de la caja (errores, fallidos, lista recogida o abierta)
  let enviandoPintado = false;
  let ancla = null;                // dónde estaba «Enviar» ANTES del envío en curso ({top, y})

  // ── «Enviar» quieto: la caja crece HACIA ARRIBA ────────────────────────────
  const scrollPagina = () => (w && Number.isFinite(Number(w.scrollY)) ? Number(w.scrollY) : (w && Number(w.pageYOffset)) || 0);
  /** Dónde está «Enviar» en la pantalla ({top, y: desplazamiento de la página}), o null si no se puede medir. */
  function medirEnviar() {
    if (typeof botonEnviar.getBoundingClientRect !== 'function') return null;
    try {
      const r = botonEnviar.getBoundingClientRect();
      return r && Number.isFinite(r.top) && (r.width > 0 || r.height > 0) ? { top: r.top, y: scrollPagina() } : null;
    } catch (_) { return null; }
  }
  /**
   * Después de un cambio de la caja (sale o se va un error, la lista se recoge o se abre), «Enviar» —y con él la caja
   * de texto y la fila de botones— vuelve a donde estaba (`ref`):
   *  1) si la caja no cabe en su tope y se desplaza por dentro, el desplazamiento va ANCLADO ABAJO (lo de abajo no se
   *     mueve; lo que sobra queda arriba, al alcance desplazando la caja);
   *  2) si aun así se movió (la caja no estaba pegada abajo: computador, o el final de la página en el celular), se
   *     desplaza la página lo mismo (varias veces si la caja queda pegada abajo a mitad de camino). Si la caja está
   *     pegada abajo y la página no la mueve, se deshace ese desplazamiento y se deja así.
   */
  function dejarEnviarEn(ref) {
    sinFallar(() => {
      if (composer.scrollHeight > composer.clientHeight + 1) composer.scrollTop = composer.scrollHeight;
      if (!ref || !w || typeof w.scrollBy !== 'function') return;
      for (let i = 0; i < 8; i++) {
        const ahora = medirEnviar();
        if (!ahora) return;
        const d = ahora.top - ref.top;
        if (Math.abs(d) < 1) return;
        w.scrollBy(0, d);
        const luego = medirEnviar();
        if (!luego || Math.abs(scrollPagina() - ahora.y) < 0.5) return;   // la página ya no se mueve (principio o final)
        if (d < 0 && Math.abs(luego.top - ahora.top) < 0.5) { w.scrollBy(0, ahora.y - scrollPagina()); return; }
      }
    });
  }

  function pintarEnvio() {
    if (cerrada) return;
    const enviando = envios.enviando();
    if (!enviando) leerCaja();   // lo que se ve manda (también si cambió sin evento)
    const a = envios.activo();
    // Errores y avisos de la caja (arriba) y los fallidos que ya no están en la caja (cada uno con su «Reintentar»).
    const f = fallidoVisible();
    const av = envios.aviso();
    const partes = [];
    if (errorLocal) partes.push(['error', errorLocal]);
    if (f) partes.push(['error', f.mensaje]);
    if (av && !enviando) partes.push([av.tipo, av.texto]);
    const clave = JSON.stringify(partes);
    const nuevas = partes.map((x) => JSON.stringify(x)).filter((k) => !partesAntes.has(k));
    partesAntes = new Set(partes.map((x) => JSON.stringify(x)));
    const otros = envios.fallidos().filter((x) => !x.deLaCaja);
    const clavesF = otros.map((x) => JSON.stringify([describirEnvio(x.envio), x.mensaje]));
    const nuevosF = clavesF.filter((k) => !fallidosAntes.has(k));
    fallidosAntes = new Set(clavesF);
    const claveF = JSON.stringify(clavesF);
    // Con un error a la vista, la lista de elegidos se RECOGE a su línea de resumen (lo nuevo la vuelve a recoger).
    const n = borrador.elegidos.length;
    const alerta = partes.length > 0 || otros.length > 0;
    if (!alerta || nuevas.length || nuevosF.length) listaAbierta = false;
    const recogida = alerta && n > 0 && !listaAbierta;
    // ¿Dónde está «Enviar» ANTES de cambiar la pantalla? Al empezar un envío se anota (y no se mueve nada mientras se
    // envía). Al cambiar los errores, la caja lo deja donde estaba: si el envío falló enseguida (el doble toque cae
    // ahí), donde estaba ANTES de tocar «Enviar»; si tardó (la persona pudo mover la página), donde está ahora.
    const forma = JSON.stringify([alerta, recogida, listaAbierta, clave, claveF]);
    const ajustar = arrancada && !enviando && forma !== formaPintada;
    if (arrancada && enviando && !enviandoPintado) { const m = medirEnviar(); ancla = m ? { ...m, t: Date.now() } : null; }
    const rapido = enviandoPintado && ancla && Date.now() - ancla.t < ENVIO_RAPIDO_MS;
    const ref = ajustar ? (rapido ? ancla : medirEnviar()) : null;

    ponerClase(composer, 'msj-composer--enviando', enviando);
    ponerClase(composer, 'msj-composer--alerta', alerta);
    ponerClase(composer, 'msj-composer--recogida', recogida);
    bloquear(enviando);
    envioZona.hidden = !enviando;
    pasoCancelar.hidden = !(enviando && a && a.cancelable);
    if (enviando) {
      const r = textoResumen(a);
      if (resumen.textContent !== r) resumen.textContent = r;
    }
    pintarProgreso(enviando ? a : null);
    elegidosCuenta.hidden = enviando || n === 0 || (n < 2 && !alerta);
    pasoVerElegidos.hidden = !alerta || n === 0;
    const rotuloVer = listaAbierta ? TEXTOS_CHAT.ocultarArchivos : TEXTOS_CHAT.verArchivos;
    if (botonVerElegidos.textContent !== rotuloVer) botonVerElegidos.textContent = rotuloVer;
    botonVerElegidos.setAttribute('aria-expanded', recogida ? 'false' : 'true');
    if (clave !== claveEstado) {
      claveEstado = clave;
      vaciar(estado);
      for (const [tipo, t] of partes) estado.appendChild(aviso(t, tipo));
    }
    pasoReintentar.hidden = !f;
    if (claveF !== claveFallidos) {
      claveFallidos = claveF;
      vaciar(fallidosLista);
      for (const x of otros) {
        fallidosLista.appendChild(h('li', { class: 'msj-fallido' },
          h('p', { class: 'msj-fallido-texto', text: TEXTOS_CONVERSACION.noSeEnvio + describirEnvio(x.envio) + '. ' + x.mensaje }),
          h('button', { class: 'msj-btn msj-fallido-reintentar', type: 'button', text: TEXTOS_CHAT.reintentar, disabled: enviando, onclick: () => envios.reintentar(x.envio) })));
      }
    }
    fallidosZona.hidden = otros.length === 0;
    for (const b of fallidosLista.querySelectorAll('.msj-btn')) b.disabled = enviando;
    formaPintada = forma;
    enviandoPintado = enviando;
    if (!enviando) ancla = null;
    if (ajustar) dejarEnviarEn(ref);
  }

  // ── La pregunta de cédula: VENTANA ENCIMA ──────────────────────────────────
  // Molde del visor de adjuntos.js: role="dialog" + aria-modal; el foco en «No, voy a corregirlo» (un Enter de más no
  // envía la cédula); Tab no sale de ella; Escape y el «atrás» del celular = «No»; al cerrarse, el foco vuelve a la caja
  // de texto. La capa tapa toda la pantalla y recibe los toques (un doble toque en «Enviar» cae en ella, no en un
  // control de la caja); tocarla no hace nada. La caja para escribir NO cambia (ni de tamaño ni de lugar).
  let preguntaEmpujada = false;     // agregó una entrada al historial («atrás» = «No, voy a corregirlo»)
  let teclasPregunta = null;        // su escucha de teclado (en el documento)
  const preguntaAbierta = () => preguntaCapa.parentNode === capa;
  const doc = () => globalThis.document || null;
  /** ¿«Enviar» está en la mitad de ARRIBA de la pantalla? (la ventana va entonces abajo: nunca sobre «Enviar»). */
  function enviarArriba() {
    try {
      const r = typeof botonEnviar.getBoundingClientRect === 'function' ? botonEnviar.getBoundingClientRect() : null;
      const alto = w && Number(w.innerHeight);
      return !!(r && alto > 0 && (r.top + r.bottom) / 2 < alto / 2);
    } catch (_) { return false; }
  }
  function abrirPregunta() {
    if (preguntaAbierta()) return;
    const d = doc();
    ponerClase(preguntaCapa, 'msj-pregunta-capa--abajo', enviarArriba());
    capa.appendChild(preguntaCapa);
    // Escape = «No»; Tab no sale de la ventana (va de «No» a «Sí» y vuelve).
    const enfocables = [botonNoCedula, botonSiCedula];
    teclasPregunta = (e) => {
      if (!preguntaAbierta() || !e) return;
      if (e.key === 'Escape') { if (typeof e.preventDefault === 'function') e.preventDefault(); corregirCedula(); return; }
      if (e.key !== 'Tab') return;
      const actual = (doc() && doc().activeElement) || null;
      const i = enfocables.indexOf(actual);
      const siguiente = e.shiftKey ? (i <= 0 ? enfocables.length - 1 : i - 1) : (i < 0 || i >= enfocables.length - 1 ? 0 : i + 1);
      if (typeof e.preventDefault === 'function') e.preventDefault();
      sinFallar(() => enfocables[siguiente].focus({ preventScroll: true }));
    };
    if (d && typeof d.addEventListener === 'function') d.addEventListener('keydown', teclasPregunta);
    // Una entrada en el historial: el «atrás» del celular dice «No» (no cierra la conversación).
    const hs = w && w.history;
    if (hs && typeof hs.pushState === 'function') {
      try { hs.pushState({ msjPregunta: true }, ''); preguntaEmpujada = true; } catch (_) { preguntaEmpujada = false; }
    }
    // El foco, en lo que NO envía nada (un Enter de más no manda la cédula).
    if (typeof botonNoCedula.focus === 'function') sinFallar(() => botonNoCedula.focus({ preventScroll: true }));
  }
  /**
   * Quita la ventana. `desdeAtras`: la cerró el «atrás» (su entrada del historial ya se fue); si no, se quita la entrada
   * que agregó. @returns {boolean} si estaba abierta.
   */
  function cerrarPregunta({ desdeAtras = false, sinHistorial = false } = {}) {
    if (!preguntaAbierta()) return false;
    preguntaCapa.remove();
    if (!sinHistorial) ponerEscudo();
    const d = doc();
    if (teclasPregunta && d && typeof d.removeEventListener === 'function') sinFallar(() => d.removeEventListener('keydown', teclasPregunta));
    teclasPregunta = null;
    if (preguntaEmpujada) {
      preguntaEmpujada = false;
      const hs = w && w.history;
      if (!desdeAtras && !sinHistorial && hs && typeof hs.back === 'function') sinFallar(() => hs.back());
    }
    return true;
  }
  /** Pone el escudo de toque (ESCUDO_MS) y lo quita solo. */
  function ponerEscudo() {
    quitarEscudo();
    capa.appendChild(escudo);
    const poner = (w && typeof w.setTimeout === 'function') ? w.setTimeout.bind(w) : setTimeout;
    relojEscudo = poner(quitarEscudo, ESCUDO_MS);
  }
  function quitarEscudo() {
    if (relojEscudo !== null) {
      const quitar = (w && typeof w.clearTimeout === 'function') ? w.clearTimeout.bind(w) : clearTimeout;
      sinFallar(() => quitar(relojEscudo));
      relojEscudo = null;
    }
    if (escudo.parentNode) escudo.remove();
  }
  const enfocarCaja = () => { if (typeof texto.focus === 'function') sinFallar(() => texto.focus({ preventScroll: true })); };
  // «Atrás» con la pregunta abierta: «No, voy a corregirlo».
  const alAtras = () => { if (preguntaAbierta() && preguntaEmpujada) corregirCedula({ desdeAtras: true }); };
  if (w && typeof w.addEventListener === 'function') w.addEventListener('popstate', alAtras);

  function alEnviar() {
    if (envios.enviando() || preguntaAbierta()) return;
    leerCaja();
    const problema = errorEnvio({ texto: borrador.texto, archivos: borrador.elegidos.map((x) => x.archivo) });
    if (problema) { errorLocal = problema; pintarEnvio(); return; }
    if (pareceDocumentoEnTexto(borrador.texto) && confirmadoPara !== envios.firma()) {
      // La pregunta va ENCIMA: la caja no cambia (ni de tamaño ni de lugar).
      if (errorLocal) { errorLocal = ''; pintarEnvio(); }
      abrirPregunta();
      return;
    }
    errorLocal = '';
    return envios.enviarCaja();
  }
  function confirmarCedula() {
    if (envios.enviando() || !preguntaAbierta()) return;
    leerCaja();
    confirmadoPara = envios.firma();
    cerrarPregunta();
    enfocarCaja();
    return alEnviar();
  }
  function corregirCedula({ desdeAtras = false } = {}) {
    if (!cerrarPregunta({ desdeAtras })) return;
    confirmadoPara = null;
    enfocarCaja();
  }
  function reintentarCaja() {
    leerCaja();
    const f = fallidoVisible();
    if (!f) { pintarEnvio(); return; }
    return envios.reintentar(f.envio);
  }

  // Lo que cambia en los envíos (también los que empezaron con la vista cerrada).
  const dejarEnvios = envios.escuchar((tipo) => {
    if (cerrada) return;
    // Solo un envío que salió bien cambia el borrador (lo vacía si era lo que se veía).
    if (tipo === 'enviado') { ponerCaja(); confirmadoPara = null; }
    pintarEnvio();
    if (tipo === 'enviado') pintar({ bajar: true });
    else if (tipo === 'confirmado' || tipo === 'fallo') pintar({ bajar: false });
  });

  // ── Arranque ───────────────────────────────────────────────────────────────
  ponerCaja();
  pintarEnvio();
  arrancada = true;
  if (!enPausa) suscribir();   // en pausa: marcar() sale solo (no hay escucha)
  pintar();
  marcar();

  return {
    id: convId,
    /** La conversación cambió (la lista en vivo la trae): «Visto», leído. */
    actualizarConv(c) {
      if (!c || c.id !== convId || cerrada) return;
      convActual = c;
      pintar({ bajar: false });
      marcar();
    },
    marcar,
    /** pagehide: deja de escuchar (la página puede quedar en la caché de atrás/adelante). */
    pausar() { desuscribir(); },
    /** pageshow con persisted: vuelve a escuchar. */
    reanudar() { if (cerrada) return; suscribir(); marcar(); },
    /**
     * Al salir: lo escrito queda en el borrador (el envío en curso SIGUE), deja de escuchar y suelta los
     * archivos grandes y los blob:.
     */
    cerrar() {
      if (cerrada) return;
      if (!envios.enviando()) leerCaja();
      cerrada = true;
      cerrarPregunta({ sinHistorial: true });
      quitarEscudo();
      if (w && typeof w.removeEventListener === 'function') sinFallar(() => w.removeEventListener('popstate', alAtras));
      dejarEnvios();
      desuscribir();
      if (observadorFin) sinFallar(() => observadorFin.disconnect());
      gestor.liberar();
      vista.remove();
    },
    /** Para las pruebas: ¿escuchando? */
    escuchando: () => !!quitarEscucha
  };
}
