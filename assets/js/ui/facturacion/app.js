// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — FACTURACIÓN · pantalla de pages/facturacion.html (99 §240)
// ──────────────────────────────────────────────────────────────────────────────
// Solo ADMINISTRADORES con perfil activo (la regla de Firestore lo vuelve a exigir). Un técnico o un visitante ve un
// aviso y NADA de datos (ni siquiera se consulta la base).
//   · Lista los 7 generadores de actas: contratista, contrato, qué archivo usar, si sus datos ya están cargados, cuándo,
//     por quién y en qué versión, y si el programa que corre HOY en SGM es el del archivo cargado (se compara con lo
//     publicado al abrir la pantalla: domain/facturacion_carga.js estadoProgramaVigente). «Abrir generador» lo muestra
//     abajo, en un marco propio (pages/facturacion-generador.html): sus estilos y sus variables no tocan el resto del
//     sitio ni a otro generador. Cerrarlo (o abrir otro) pide confirmación: se pierde el acta a medio llenar (99 §245:
//     y si la captura del marco todavía está guardando un acta en SGM, o una quedó sin guardar, la pregunta lo dice).
//   · «Cargar datos»: el administrador elige el HTML ORIGINAL del generador; la página lo lee SIN ejecutarlo
//     (domain/facturacion_carga.js), muestra una vista previa (qué generador, tamaño, qué trae, huella, si el programa
//     es igual al publicado) y, con su confirmación, lo guarda como una versión NUEVA (la anterior queda archivada).
//     Se puede guardar otra vez el mismo archivo si lo único que cambió es su programa (así queda anotado cuál es).
//   · Si no se pudo leer la lista (sin conexión), no se pinta «sin datos»: se dice que no se sabe, se desactiva todo y
//     se ofrece «Reintentar». Si guardar falla, la vista previa se conserva, la lista se relee y se ofrece reintentar.
//   · Lo que el programa de un generador deja en el localStorage del navegador con su clave propia se borra al entrar,
//     al cerrar el generador y al salir. Lo que Aceite recuerda (99 §240.10) se queda: lo que ya no sirve lo borra el
//     generador al abrirse, nunca esta pantalla según la lista (sin conexión, la lista llega vacía sin error).
// Todo el texto que viene de la base o del archivo se pinta con textContent (nunca como HTML). Archivo NUEVO (L-102).
// ══════════════════════════════════════════════════════════════════════════════

import { GENERADORES, generadorPorId, nombreGenerador, rutasPublicadas, borrarAlmacenLocal } from '../../domain/facturacion_generadores.js';
import { olvidarNoRecordados } from '../../domain/facturacion_recuerdo.js';
import { prepararCarga, estadoProgramaVigente, tablaCorresponde, MSG_TABLA_DISTINTA, ErrorCarga } from '../../domain/facturacion_carga.js';
import { leerTablaMarcas } from '../../domain/facturacion_marcas.js';
import { crearRepositorioFacturacion, ErrorFacturacion, MSG_SOLO_ADMIN, MSG_SIN_PERFIL } from '../../data/facturacion_generadores.js';

const RAIZ_SITIO = new URL('../../../../', import.meta.url);

// ── Ayudas puras (se prueban en Node) ──────────────────────────────────────────────────────────────────────────
const FECHA = typeof Intl !== 'undefined'
  ? new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
  : null;

/** «dd/mm/aaaa, hh:mm» (hora de Colombia), o '' sin fecha. */
export function fechaHora(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || !FECHA) return '';
  return FECHA.format(new Date(ms));
}

/** «261 KB» / «1,2 MB». */
export function tamano(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(1).replace('.', ',') + ' MB';
  return Math.max(1, Math.round(n / 1024)) + ' KB';
}

/** «APPLUS NORCONTROL» / «CDM G1» (el mismo nombre que usan los mensajes: nombreGenerador). */
export const tituloGenerador = (gen) => gen.contratista + (gen.grupo ? ' ' + gen.grupo : '');

/**
 * El estado de un generador en palabras: {tipo: 'ok'|'vacio'|'desconocido', texto, aviso}.
 * @param {object|null} vigente   la versión vigente (o null)
 * @param {'igual'|'distinto'|'faltan'} [prog]  el programa que corre HOY frente al del archivo cargado (sin calcular:
 *   undefined; entonces se usa lo anotado al cargar, dicho como algo de esa fecha)
 * @param {{sinLectura?: boolean}} [opciones]  sinLectura: no se pudo leer la lista (no se sabe si hay datos)
 */
export function estadoGenerador(vigente, prog, opciones = {}) {
  // Sin culpar a la conexión: la lectura también se niega si el perfil no está activo (el motivo va arriba de la lista).
  if (opciones.sinLectura) return { tipo: 'desconocido', texto: 'No se pudo leer si este generador tiene datos.', aviso: '' };
  if (!vigente) return { tipo: 'vacio', texto: 'Sin datos todavía: cárguelos con el archivo original del generador.', aviso: '' };
  // El nombre es el del perfil de Firestore tal cual (la regla lo exige igual): si no es un texto con letras, no se pinta.
  const nombre = vigente.cargadoPor && vigente.cargadoPor.nombre;
  const quien = typeof nombre === 'string' && nombre.trim() ? nombre.trim() : 'un administrador';
  const cuando = fechaHora(vigente.cargadoEnMs);
  const texto = `Datos cargados · versión ${vigente.version}${cuando ? ' · ' + cuando : ''} · por ${quien}`;
  let aviso = '';
  if (prog === 'distinto') {
    aviso = `El programa publicado en SGM no es el mismo del archivo de la versión ${vigente.version}: el acta puede salir distinta de la de su archivo. `
      + 'Si el archivo trae cambios de programa, hay que publicarlos (pídaselo a Claude); si ya se publicaron, vuelva a cargar el archivo.';
  } else if (prog === 'faltan') {
    // 99 §240: las marcas son de datos privados o de textos de actas anteriores y del catálogo.
    aviso = 'El programa publicado en SGM necesita datos que esta versión no trae (privados o de actas anteriores): vuelva a cargar el archivo original del generador.';
  } else if (prog == null && vigente.programa && vigente.programa.igual === false) {
    aviso = `Al cargar la versión ${vigente.version}, su archivo traía cambios de programa que no estaban publicados en SGM.`;
  }
  return { tipo: 'ok', texto, aviso };
}

// ── Pantalla ──────────────────────────────────────────────────────────────────────────────────────────────────
function esperarSesion(ms = 30000) {
  if (window.__sgmSession) return Promise.resolve(window.__sgmSession);
  return new Promise((res) => {
    const t = setTimeout(() => res(window.__sgmSession || null), ms);
    window.addEventListener('sgm:session-ready', () => { clearTimeout(t); res(window.__sgmSession || null); }, { once: true });
  });
}

/** Un elemento con clase, texto y atributos. */
function el(tag, clase, texto, attrs = {}) {
  const e = document.createElement(tag);
  if (clase) e.className = clase;
  if (texto != null) e.textContent = texto;
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (v === true) e.setAttribute(k, '');
    else e.setAttribute(k, String(v));
  }
  return e;
}

/** Un botón cuyo nombre para el lector de pantalla dice también de qué generador es (texto oculto a la vista). */
function boton(clase, visible, deQuien, attrs) {
  const b = el('button', clase, visible, { type: 'button', ...attrs });
  b.appendChild(el('span', 'fac-oculto', ' ' + deQuien));
  return b;
}

async function textoPublicado(ruta) {
  const r = await fetch(new URL(ruta, RAIZ_SITIO), { cache: 'no-cache' });
  if (!r.ok) throw new ErrorCarga('No se pudo leer el programa publicado en SGM (' + r.status + '). Recargue la página.');
  return r.text();
}

/**
 * Lo publicado de un generador: {programa, estilos, tabla} (99 §240: la tabla de marcas con el lugar de cada una). Si la
 * tabla no es la de ese programa y esos estilos (sitio publicado a medias o copia vieja en el navegador), ErrorCarga.
 */
async function leerPublicado(id) {
  const r = rutasPublicadas(id);
  const [programa, estilos, marcas] = await Promise.all([textoPublicado(r.programa), textoPublicado(r.estilos), textoPublicado(r.marcas)]);
  let tabla;
  try { tabla = leerTablaMarcas(marcas, id); } catch (e) { throw new ErrorCarga(MSG_TABLA_DISTINTA); }
  if (!(await tablaCorresponde(tabla, programa, estilos))) throw new ErrorCarga(MSG_TABLA_DISTINTA);
  return { programa, estilos, tabla };
}

/** El localStorage, o null si el navegador lo niega (leerlo puede lanzar). */
const almacen = () => { try { return window.localStorage; } catch (_) { return null; } };

const CONFIRMAR_CIERRE = '¿Cerrar el generador? Se pierde el acta que esté llenando (lo que ya descargó queda en su carpeta de descargas).';
/** 99 §245: el generador abierto todavía está guardando un acta en SGM (o una quedó sin guardar). Va ANTES de CONFIRMAR_CIERRE. */
const CONFIRMAR_CIERRE_PENDIENTES = 'Todavía se está guardando en SGM un acta de este generador (o quedó sin guardar): si lo cierra, súbala después a mano en Facturación → Actas por mes.';

/**
 * Monta la pantalla en `raiz`.
 * @param {HTMLElement} raiz
 * @param {object} [opciones]
 * @param {object} [opciones.repo]  repositorio (pruebas); por defecto el de Firestore
 */
export async function montarFacturacion(raiz, opciones = {}) {
  // Lo que un generador dejó en este navegador con su clave propia (p. ej. si se cerró a la fuerza) no se queda aquí,
  // sea quien sea el que entre. Lo que Aceite recuerda (99 §240.10) sí se queda; lo de un generador que deje de
  // recordar (`recuerda: false`), no.
  borrarAlmacenLocal(almacen());
  olvidarNoRecordados(almacen(), GENERADORES);
  window.addEventListener('pagehide', () => borrarAlmacenLocal(almacen()));
  const sesion = await esperarSesion();
  raiz.textContent = '';
  const rol = sesion ? String(sesion.role || (sesion.profile && sesion.profile.rol) || '') : '';
  if (!sesion || rol !== 'admin') {
    raiz.appendChild(el('p', 'fac-mensaje fac-mensaje--bloqueo', MSG_SOLO_ADMIN + ' Si necesita un acta de conciliación, pídasela a un administrador.', { role: 'status' }));
    return;
  }
  if (sesion.profile && sesion.profile.legacy) {
    raiz.appendChild(el('p', 'fac-mensaje fac-mensaje--bloqueo', MSG_SIN_PERFIL, { role: 'status' }));
    return;
  }

  const repo = opciones.repo || crearRepositorioFacturacion();
  const st = {
    vigentes: {}, prog: {}, cargando: true, error: '', carga: null, errorCarga: '', errorGuardar: '', confirmar: false,
    guardando: false, hecho: '', abierto: null, elegido: null, volverA: null
  };

  const vivo = el('p', 'fac-vivo', '', { role: 'status', 'aria-live': 'polite' });
  const avisoLista = el('div', 'fac-aviso-lista');
  const lista = el('section', 'fac-lista', null, { 'aria-label': 'Generadores de actas' });
  const panel = el('div', 'fac-panel');
  const archivo = el('input', 'fac-archivo', null, { type: 'file', accept: '.html,.htm,text/html', 'aria-label': 'Archivo original del generador', hidden: true });
  raiz.append(vivo, avisoLista, lista, panel, archivo);

  const anunciar = (t) => { vivo.textContent = ''; setTimeout(() => { vivo.textContent = t; }, 30); };
  /** Foco en `nodo`; con `seccion`, antes la sube al tope de la pantalla (el panel queda debajo de las tarjetas). */
  const enfocar = (nodo, seccion) => {
    if (!nodo) return;
    setTimeout(() => {
      try {
        if (seccion) seccion.scrollIntoView({ block: 'start' });
        nodo.focus(seccion ? { preventScroll: true } : undefined);
      } catch (_) { /* nada */ }
    }, 0);
  };
  /**
   * 99 §245: cuántas actas del generador abierto siguen guardándose en SGM o quedaron sin guardar (la captura lo dice en
   * window.__sgmCapturaPendientes del marco). 0 si no se sabe: un marco sin captura, viejo o sin cargar no estorba.
   */
  const pendientesDelVisor = () => {
    try {
      const marco = panel.querySelector('.fac-visor-marco');
      const f = marco && marco.contentWindow ? marco.contentWindow.__sgmCapturaPendientes : null;
      const n = typeof f === 'function' ? Number(f()) : 0;
      return Number.isFinite(n) && n > 0 ? n : 0;
    } catch (_) { return 0; }
  };
  /** ¿Se puede cerrar el generador abierto? (pregunta: se pierde el acta a medio llenar; y si falta guardar algo, lo dice). */
  const puedeCerrarVisor = () => !st.abierto || window.confirm(pendientesDelVisor() ? CONFIRMAR_CIERRE_PENDIENTES + ' ' + CONFIRMAR_CIERRE : CONFIRMAR_CIERRE);

  // ── Lo publicado de cada generador (una vez por visita) y la comparación de su programa con el archivo cargado ──
  const publicados = new Map();
  const publicadoDe = (id) => {
    if (!publicados.has(id)) publicados.set(id, leerPublicado(id).catch((e) => { publicados.delete(id); throw e; }));
    return publicados.get(id);
  };
  async function revisarProgramas() {
    const vigentes = st.vigentes;
    await Promise.all(Object.keys(vigentes).map(async (id) => {
      try {
        const pub = await publicadoDe(id);
        const r = await estadoProgramaVigente(pub.programa, vigentes[id], pub.tabla.programa.marcas);
        if (st.vigentes === vigentes) st.prog[id] = r.estado;
      } catch (_) { /* sin el programa publicado: queda lo anotado al cargar */ }
    }));
    if (st.vigentes === vigentes) actualizarAvisos();
  }
  function actualizarAvisos() {
    for (const gen of GENERADORES) {
      const p = lista.querySelector(`#fac-av-${gen.id}`);
      if (!p) continue;
      const e = estadoGenerador(st.vigentes[gen.id] || null, st.prog[gen.id], { sinLectura: !!st.error });
      p.textContent = e.aviso;
      p.hidden = !e.aviso;
    }
  }

  function pintarLista() {
    lista.textContent = '';
    avisoLista.textContent = '';
    if (st.cargando) { avisoLista.appendChild(el('p', 'fac-mensaje', 'Cargando los generadores…', { role: 'status' })); return; }
    if (st.error) {
      avisoLista.appendChild(el('p', 'fac-mensaje fac-mensaje--error', st.error + ' Mientras no se lea, no se sabe qué datos hay: no se puede abrir ni cargar ningún generador.', { role: 'alert' }));
      const acc = el('div', 'fac-acciones');
      acc.appendChild(el('button', 'btn btn--primary btn--sm', 'Reintentar', { type: 'button', 'data-reintentar': 'lista' }));
      avisoLista.appendChild(acc);
    }
    for (const gen of GENERADORES) {
      const v = st.vigentes[gen.id] || null;
      const e = estadoGenerador(v, st.prog[gen.id], { sinLectura: !!st.error });
      const titulo = tituloGenerador(gen);
      const art = el('article', 'fac-tarjeta', null, { 'aria-labelledby': `fac-t-${gen.id}` });
      art.appendChild(el('h2', 'fac-tarjeta-titulo', titulo, { id: `fac-t-${gen.id}` }));
      art.appendChild(el('p', 'fac-tarjeta-contrato', `Contrato ${gen.contrato} · ${gen.servicio}`));
      art.appendChild(el('p', 'fac-tarjeta-archivo', `Archivo: ${gen.archivo}`));
      art.appendChild(el('p', `fac-estado fac-estado--${e.tipo}`, e.texto, { id: `fac-e-${gen.id}` }));
      art.appendChild(el('p', 'fac-estado fac-estado--aviso', e.aviso, { id: `fac-av-${gen.id}`, hidden: !e.aviso }));
      if (gen.nota) art.appendChild(el('p', 'fac-tarjeta-nota', gen.nota));
      const acc = el('div', 'fac-acciones');
      const describe = `fac-e-${gen.id} fac-av-${gen.id}`;
      acc.append(
        boton('btn btn--primary btn--sm', 'Abrir generador', 'de ' + titulo, { 'data-abrir': gen.id, disabled: !v || st.guardando || !!st.error, 'aria-describedby': describe }),
        boton('btn btn--ghost btn--sm', v ? 'Cargar datos nuevos' : 'Cargar datos', 'de ' + titulo, { 'data-cargar': gen.id, disabled: st.guardando || !!st.error, 'aria-describedby': describe })
      );
      art.appendChild(acc);
      lista.appendChild(art);
    }
  }

  function pintarPanel() {
    panel.textContent = '';
    if (st.abierto) return pintarVisor();
    if (st.elegido) return pintarPrevia();
    if (st.hecho) panel.appendChild(el('p', 'fac-mensaje fac-mensaje--ok', st.hecho, { role: 'status' }));
    return undefined;
  }

  function pintarVisor() {
    const gen = generadorPorId(st.abierto);
    const sec = el('section', 'fac-visor', null, { 'aria-labelledby': 'facVisorTitulo' });
    const barra = el('div', 'fac-visor-barra');
    const h = el('h2', 'fac-panel-titulo', 'Generador · ' + nombreGenerador(gen), { id: 'facVisorTitulo', tabindex: '-1' });
    const url = `facturacion-generador.html?id=${encodeURIComponent(gen.id)}`;
    const nueva = el('a', 'btn btn--ghost btn--sm', 'Abrir en pestaña nueva', { href: url, target: '_blank', rel: 'noopener' });
    const cerrar = el('button', 'btn btn--ghost btn--sm', 'Cerrar generador', { type: 'button', 'data-cerrar': 'visor' });
    barra.append(h, el('div', 'fac-acciones', null));
    barra.lastChild.append(nueva, cerrar);
    sec.appendChild(barra);
    sec.appendChild(el('p', 'fac-nota', 'El acta se arma con los datos guardados en la plataforma. Las descargas (Word, Excel o .zip) quedan en su carpeta de descargas, como en el archivo original.'));
    if (gen.nota) sec.appendChild(el('p', 'fac-nota', gen.nota));
    sec.appendChild(el('iframe', 'fac-visor-marco', null, { src: url, title: 'Generador de actas de ' + nombreGenerador(gen) }));
    panel.appendChild(sec);
    enfocar(h, sec);
  }

  function pintarPrevia() {
    const gen = generadorPorId(st.elegido);
    const v = st.vigentes[gen.id] || null;
    const sec = el('section', 'fac-previa', null, { 'aria-labelledby': 'facPreviaTitulo' });
    const h = el('h2', 'fac-panel-titulo', 'Cargar datos · ' + nombreGenerador(gen), { id: 'facPreviaTitulo', tabindex: '-1' });
    sec.appendChild(h);
    if (st.errorCarga) {
      sec.appendChild(el('p', 'fac-mensaje fac-mensaje--error', st.errorCarga, { role: 'alert' }));
      const acc = el('div', 'fac-acciones');
      acc.append(
        el('button', 'btn btn--primary btn--sm', 'Elegir otro archivo', { type: 'button', 'data-cargar': gen.id }),
        el('button', 'btn btn--ghost btn--sm', 'Cancelar', { type: 'button', 'data-cerrar': 'previa' })
      );
      sec.appendChild(acc);
      panel.appendChild(sec);
      return enfocar(h, sec);
    }
    if (!st.carga) { sec.appendChild(el('p', 'fac-mensaje', 'Leyendo el archivo…', { role: 'status' })); panel.appendChild(sec); return enfocar(h, sec); }

    const c = st.carga;
    const sinLectura = !!st.error;          // no se pudo leer la lista: no se sabe cuál es la versión vigente
    const n = (v ? v.version : 0) + 1;
    const dl = el('dl', 'fac-dl');
    const fila = (dt, dd, attrs) => { dl.append(el('dt', null, dt), el('dd', null, dd, attrs)); };
    fila('Archivo', `${c.archivo.nombre} (${tamano(c.archivo.bytes)})`);
    fila('Generador reconocido', nombreGenerador(c.generador) + (c.reconocidoPor === 'programa' ? ' (su programa es el publicado)' : ' (por su contrato)'));
    fila('Tamaño de los datos', tamano(c.bytes));
    fila('Código de control de los datos (huella SHA-256)', c.huella.slice(0, 16) + '…', { title: c.huella, class: 'fac-mono' });
    fila('Programa', c.programa.igual ? 'Igual al publicado en SGM' : 'DISTINTO del publicado en SGM (vea el aviso)');
    fila('Se guardará como', sinLectura ? 'no se sabe: no se pudo leer la versión vigente' : (v ? `versión ${n} (la vigente es la ${v.version}; queda archivada)` : 'versión 1'));
    sec.appendChild(dl);
    sec.appendChild(el('h3', 'fac-subtitulo', 'Qué trae'));
    const ul = el('ul', 'fac-resumen');
    c.resumen.forEach((r) => {
      const li = el('li');
      li.append(el('span', 'fac-resumen-que', r.etiqueta), el('span', 'fac-resumen-cuanto', r.detalle));
      ul.appendChild(li);
    });
    sec.appendChild(ul);
    c.avisos.forEach((a) => sec.appendChild(el('p', 'fac-mensaje fac-mensaje--aviso', a, { role: 'note' })));
    // Repetida solo si son los mismos datos Y el mismo programa: si solo cambió el programa (p. ej. una corrección), se
    // guarda otra vez para que quede anotado cuál es el programa de esta versión.
    const mismosDatos = !!(v && v.huella === c.huella);
    const repetida = mismosDatos && !!(v.programa && v.programa.sha256 === c.programa.sha256);
    if (repetida) sec.appendChild(el('p', 'fac-mensaje fac-mensaje--info', `Estos datos y este programa son idénticos a los de la versión ${v.version}: no hace falta guardarlos otra vez.`));
    else if (mismosDatos) sec.appendChild(el('p', 'fac-mensaje fac-mensaje--info', `Los datos son los mismos de la versión ${v.version}; lo que cambia es el programa del archivo. Guárdelos para que SGM sepa cuál es el programa de esta versión.`));
    if (sinLectura) sec.appendChild(el('p', 'fac-mensaje fac-mensaje--error', 'No se puede guardar mientras no se lea la lista de generadores: pulse «Reintentar» arriba.'));
    if (st.errorGuardar) sec.appendChild(el('p', 'fac-mensaje fac-mensaje--error', st.errorGuardar, { role: 'alert' }));

    const acc = el('div', 'fac-acciones');
    if (st.confirmar && !sinLectura) {
      const p = el('p', 'fac-confirmar', `¿Guardar estos datos como versión ${n} de ${nombreGenerador(gen)}? ${v ? `La versión ${v.version} queda archivada; nada se borra.` : 'Nada se borra.'}`, { id: 'facConfirmar', tabindex: '-1' });
      sec.appendChild(p);
      acc.append(
        el('button', 'btn btn--primary btn--sm', st.guardando ? 'Guardando…' : 'Sí, guardar', { type: 'button', 'data-guardar': 'si', disabled: st.guardando, 'aria-describedby': 'facConfirmar' }),
        el('button', 'btn btn--ghost btn--sm', 'No, volver', { type: 'button', 'data-guardar': 'no', disabled: st.guardando })
      );
      sec.appendChild(acc);
      panel.appendChild(sec);
      return enfocar(p);
    }
    acc.append(
      el('button', 'btn btn--primary btn--sm', st.errorGuardar ? 'Reintentar guardar' : 'Guardar', { type: 'button', 'data-guardar': 'pedir', disabled: repetida || sinLectura }),
      el('button', 'btn btn--ghost btn--sm', 'Cancelar', { type: 'button', 'data-cerrar': 'previa' })
    );
    sec.appendChild(acc);
    panel.appendChild(sec);
    return enfocar(h, sec);
  }

  const pintar = () => { pintarLista(); pintarPanel(); };

  async function recargar() {
    st.cargando = true; st.error = ''; pintarLista();
    try { st.vigentes = await repo.listar(); } catch (e) { st.vigentes = {}; st.error = (e && e.message) || 'No se pudieron leer los generadores.'; }
    st.prog = {};
    st.cargando = false;
    pintar();
    if (!st.error) revisarProgramas();      // sin esperar: el aviso de cada tarjeta llega cuando se sabe
  }

  async function leerArchivo(id, f) {
    if (!puedeCerrarVisor()) return;
    const habiaVisor = !!st.abierto;
    st.elegido = id; st.carga = null; st.errorCarga = ''; st.errorGuardar = ''; st.confirmar = false; st.hecho = ''; st.abierto = null;
    pintarPanel();
    if (habiaVisor) borrarAlmacenLocal(almacen());
    try {
      const gen = generadorPorId(id);
      const bytes = new Uint8Array(await f.arrayBuffer());
      const html = new TextDecoder('utf-8').decode(bytes);
      // Lo de ESTE generador se lee de nuevo (si se acaba de publicar un programa, se usa el nuevo).
      const publicado = await leerPublicado(gen.id);
      publicados.set(gen.id, Promise.resolve(publicado));
      // Para reconocer un archivo de OTRO generador por su programa (si no, basta su firma).
      const otros = {};
      await Promise.all(GENERADORES.filter((x) => x.id !== gen.id).map(async (x) => {
        try { const p = await publicadoDe(x.id); otros[x.id] = { programa: p.programa, tabla: p.tabla }; } catch (_) { /* se reconoce por firma */ }
      }));
      st.carga = await prepararCarga({ html, nombre: f.name, bytes, idElegido: gen.id, publicado, publicados: otros });
      anunciar('Archivo leído. Revise la vista previa antes de guardar.');
    } catch (e) {
      st.errorCarga = e instanceof ErrorCarga || e instanceof ErrorFacturacion ? e.message : 'No se pudo leer el archivo: ' + String((e && e.message) || 'error desconocido').replace(/[.\s]+$/, '') + '.';
      anunciar('No se pudo cargar el archivo.');
    }
    pintarPanel();
  }

  async function guardar() {
    const c = st.carga;
    if (!c || st.guardando || st.error) return;
    st.guardando = true; st.errorGuardar = ''; pintar();
    try {
      const n = await repo.guardar(c, st.vigentes[c.id] || null);
      st.hecho = `Listo: se guardaron los datos de ${nombreGenerador(c.generador)} como versión ${n}.`;
      st.elegido = null; st.carga = null; st.confirmar = false;
      anunciar(st.hecho);
      st.guardando = false;
      await recargar();
      const b = lista.querySelector(`[data-abrir="${c.id}"]`);
      enfocar(b);
    } catch (e) {
      // La vista previa se CONSERVA; la lista se relee (si otra persona guardó, la versión nueva sale en la vista previa).
      // 99 §240: el repositorio ya distingue si otra persona guardó (la versión avanzó: «conflicto») de otra negativa.
      st.guardando = false; st.confirmar = false;
      st.errorGuardar = e && e.codigo === 'conflicto'
        ? 'Otra persona guardó una versión de este generador al mismo tiempo: la lista ya se actualizó con lo último. Revise la vista previa y, si sigue de acuerdo, pulse «Reintentar guardar».'
        : ((e && e.message) || 'No se pudo guardar. Vuelva a intentarlo.');
      anunciar('No se pudo guardar.');
      await recargar();
    }
  }

  raiz.addEventListener('click', (ev) => {
    const b = ev.target.closest('button, a');
    if (!b || !raiz.contains(b)) return undefined;
    if (b.dataset.reintentar) return recargar();
    if (b.dataset.abrir) {
      if (st.abierto === b.dataset.abrir) { const sec = panel.querySelector('.fac-visor'); return enfocar(panel.querySelector('#facVisorTitulo'), sec); }
      if (!puedeCerrarVisor()) return undefined;
      const habiaVisor = !!st.abierto;
      st.abierto = b.dataset.abrir; st.elegido = null; st.carga = null; st.errorGuardar = ''; st.hecho = ''; st.volverA = b.dataset.abrir;
      pintarPanel();
      if (habiaVisor) borrarAlmacenLocal(almacen());
      return undefined;
    }
    if (b.dataset.cargar) {
      st.volverA = b.dataset.cargar;
      archivo.dataset.para = b.dataset.cargar;
      archivo.value = '';
      return archivo.click();
    }
    if (b.dataset.cerrar) {
      if (b.dataset.cerrar === 'visor' && !puedeCerrarVisor()) return undefined;
      const volver = st.volverA;
      const habiaVisor = !!st.abierto;
      st.abierto = null; st.elegido = null; st.carga = null; st.errorCarga = ''; st.errorGuardar = ''; st.confirmar = false;
      pintarPanel();
      if (habiaVisor) borrarAlmacenLocal(almacen());
      return enfocar(volver && lista.querySelector(`[data-abrir="${volver}"]:not([disabled]), [data-cargar="${volver}"]`));
    }
    if (b.dataset.guardar === 'pedir') { st.confirmar = true; return pintarPanel(); }
    if (b.dataset.guardar === 'no') { st.confirmar = false; return pintarPanel(); }
    if (b.dataset.guardar === 'si') return guardar();
    return undefined;
  });
  archivo.addEventListener('change', () => {
    const f = archivo.files && archivo.files[0];
    if (f && archivo.dataset.para) leerArchivo(archivo.dataset.para, f);
  });

  pintar();
  await recargar();
}
