// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — FACTURACIÓN · pestaña «Actas y pendientes · UT CIDET-CDM» de pages/facturacion.html (99 §244)
// ──────────────────────────────────────────────────────────────────────────────
// Pedido del Ingeniero (99 §244): ver las actas que se generaron y los equipos que hacen falta por facturar de la
// UT CIDET-CDM (contrato 4125000086). Solo ADMINISTRADORES con perfil (la regla de Firestore lo vuelve a exigir): a
// los demás, un aviso y NADA de datos (ni siquiera se consulta la base). La página la monta por import() la PRIMERA vez
// que se abre la pestaña (Firestore se lee solo entonces); la pestaña «Generadores» (ui/facturacion/app.js) no cambia.
//   A. Actas generadas: las registradas en facturacion_actas, por periodo (el más reciente primero) con lo FACTURADO
//      (enviadas o aprobadas) y lo PREPARADO sin enviar de cada mes (sin las anuladas; las mismas cifras del Excel:
//      sumasPorEstado). Por acta: «Ver equipos», «Abrir Word» / «Abrir Excel» (los bytes guardados en Firestore,
//      comprobados con su huella SHA-256: nunca Storage) y «Cambiar estado» (confirmación en la página, en dos pasos;
//      anular dice que el acta deja de contar como facturada). «Registrar actas»: el .zip del generador o los pares
//      Word + Excel → vista previa con avisos (repetida, sin gemelo, otro contrato: no se guardan; equipo en otra acta
//      del mismo tipo con servicio que se cruza: aviso) → «Guardar N actas» → «Sí, guardar» (un lote por acta).
//   B. Equipos pendientes por facturar (99 §244.10: «no mezcles el modulo de ODT con la facturacion»): calculados en vivo
//      (domain/facturacion_pendientes_inventario.js) SOLO con el inventario del generador de Aceite (trafos, TPT y
//      catálogo) y las actas registradas. NO se lee nada del módulo de ODT (ni cortes, ni el informe de Afinia, ni
//      fechas o números de ODT): una prueba estática lo fija. Los equipos del inventario en las zonas de la UT se cruzan
//      con las actas no anuladas: facturado = en un acta CIDET y en un acta CDM, las dos enviadas o aprobadas; a medias
//      (con el valor real de la parte sin enviar); en acta preparada (con su valor real); sin acta (con su valor
//      estimado); y lo que está en actas pero no en ese inventario, aparte, para revisarlo. La pantalla dice de cuándo es
//      cada fuente; si una no se pudo leer, o el inventario no tiene equipos en las zonas de la UT, lo dice y no pinta
//      «sin pendientes». Las zonas, las etiquetas y el lugar salen de domain/facturacion_zonas_ut.js (no de
//      facturacion_pendientes.js, que importa el módulo de ODT): siguiendo los imports de esta pestaña y de su Excel no se
//      llega a ningún archivo de ODT (una prueba lo recorre).
//   «Descargar Excel» (99 §244.8, coherente con 99 §244.10): un libro con lo que la pestaña está mostrando (qué se
//      facturó en cada mes, qué está preparado sin enviar y qué equipos faltan). Se activa cuando las actas se leyeron y
//      los pendientes se calcularon CON ESA MISMA lista; arma el libro con una foto de ese momento. El módulo NUEVO
//      (ui/facturacion/actas_excel_inventario.js) se carga con import() solo al pulsarlo: si no carga, la pestaña sigue
//      igual y lo dice. Es otro archivo (no actas_excel.js) para que, con el caché de 10 minutos, la pestaña nueva nunca
//      use un Excel viejo que armaría en silencio las hojas de las ODT.
// Departamentos y zonas se muestran con la etiqueta del esquema de SGM (mayúscula inicial y tilde); lo guardado no
// cambia. La matrícula no parte línea en las tablas (2.ª revisión de 99 §244).
// Todo va sobre superficies (.fac-seccion): la página real pinta debajo la foto de AQUA y el texto suelto no se leía.
// Todo el texto que viene de la base o de los archivos se pinta con textContent (nunca como HTML). Archivo NUEVO (G-006).
// ══════════════════════════════════════════════════════════════════════════════

import {
  GENERADOR_ACTAS, ETIQUETA_TIPO, ETIQUETA_ESTADO, ESTADOS_ACTA, ESTADOS_AL_REGISTRAR, MIME_ACTA, TOPES_ACTA, ErrorActa,
  prepararRegistro, revisarContraRegistro, sePuedeGuardar, agruparPorPeriodo, textoPeriodo, fechaDMA, formatoCOP,
  subtotalEquipo, inflarConFlujos
} from '../../domain/facturacion_actas.js';
// Las zonas y las etiquetas, del archivo NUEVO sin ODT (99 §244.10, revisión); el cálculo es el nuevo, sin ODT.
import { textoZonasUt, etiquetaDepartamento, etiquetaZona, textoLugar } from '../../domain/facturacion_zonas_ut.js';
import {
  calcularPendientesInventario, sumasPorEstado, ESTADOS_FACTURADO, ETIQUETA_TIPO_EQUIPO, NOTA_VALORES, NOTA_SIN_CATALOGO_INVENTARIO, NOTA_UNIVERSO_VACIO
} from '../../domain/facturacion_pendientes_inventario.js';
import { crearRepositorioActas } from '../../data/facturacion_actas.js';
import { crearRepositorioFacturacion, MSG_SOLO_ADMIN, MSG_SIN_PERFIL } from '../../data/facturacion_generadores.js';
import { huellaSha256 } from '../../domain/facturacion_carga.js';

// ── Ayudas puras ───────────────────────────────────────────────────────────────────────────────────────────────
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
/** Un precio unitario (con decimales si los tiene). */
export function formatoPrecio(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
  if (Number.isInteger(n)) return formatoCOP(n);
  const [e, d] = n.toFixed(2).split('.');
  return formatoCOP(Number(e)) + ',' + d;
}
/** «por <nombre> · <fecha>» de un {uid, nombre} y una hora en ms. */
export function porQuien(p, ms) {
  const nombre = p && typeof p.nombre === 'string' && p.nombre.trim() ? p.nombre.trim() : 'un administrador';
  const cuando = fechaHora(ms);
  return 'por ' + nombre + (cuando ? ' · ' + cuando : '');
}
const plural = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios);
/** «Le falta…» → «le falta…» (tras dos puntos va minúscula); una sigla al comienzo («CIDET…», «TPT…») queda igual. */
const minusculaInicial = (t) => (/^\p{Lu}\p{Ll}/u.test(String(t || '')) ? t.charAt(0).toLowerCase() + t.slice(1) : String(t || ''));
/** «<Departamento> · Zona <Zona>»: el departamento y la zona del acta con su etiqueta del esquema (solo presentación). */
const lugarActa = (departamento, zona) => etiquetaDepartamento(departamento) + (zona ? ' · Zona ' + etiquetaZona(zona) : '');
/** Pesos con el signo pegado a la cifra (espacio que no parte línea): a 320 px el «$» no queda solo al final de una línea. */
const pesos = (n) => formatoCOP(n).replace('$ ', '$\u00a0');

// ── Pantalla ───────────────────────────────────────────────────────────────────────────────────────────────────
function esperarSesion(ms = 30000) {
  if (window.__sgmSession) return Promise.resolve(window.__sgmSession);
  return new Promise((res) => {
    const t = setTimeout(() => res(window.__sgmSession || null), ms);
    window.addEventListener('sgm:session-ready', () => { clearTimeout(t); res(window.__sgmSession || null); }, { once: true });
  });
}

/** Un elemento con clase, texto y atributos (todo texto con textContent). */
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
/** Un botón cuyo nombre para el lector de pantalla dice también de qué acta es (texto oculto a la vista). */
function boton(clase, visible, deQuien, attrs) {
  const b = el('button', clase, visible, { type: 'button', ...attrs });
  if (deQuien) b.appendChild(el('span', 'fac-oculto', ' ' + deQuien));
  return b;
}
/** Una lista de definiciones a partir de [[término, valor], …]. */
function lista(filas) {
  const dl = el('dl', 'fac-dl');
  for (const [dt, dd] of filas) if (dd != null && dd !== '') dl.append(el('dt', null, dt), el('dd', null, dd));
  return dl;
}
/**
 * Una tabla con título, encabezados y filas (cada celda: texto o un nodo). Va en una caja que se desplaza sola.
 * `clases`: {columna → clase} (p. ej. la de la matrícula, que no parte línea: 2.ª revisión de 99 §244).
 */
function tabla(titulo, encabezados, filas, clases = {}) {
  const caja = el('div', 'fac-tabla-caja', null, { role: 'region', 'aria-label': titulo, tabindex: '0' });
  const t = el('table', 'fac-tabla');
  t.appendChild(el('caption', 'fac-oculto', titulo));
  const th = el('thead'); const tr = el('tr');
  for (const h of encabezados) tr.appendChild(el('th', null, h, { scope: 'col' }));
  th.appendChild(tr); t.appendChild(th);
  const tb = el('tbody');
  for (const f of filas) {
    const r = el('tr');
    f.forEach((c, i) => {
      const td = el(i === 0 ? 'th' : 'td', clases[i] || null, null, i === 0 ? { scope: 'row' } : {});
      if (c instanceof Node) td.appendChild(c); else td.textContent = c == null || c === '' ? '—' : String(c);
      r.appendChild(td);
    });
    tb.appendChild(r);
  }
  t.appendChild(tb); caja.appendChild(t);
  return caja;
}
const mensaje = (clase, texto, rol) => el('p', 'fac-mensaje' + (clase ? ' fac-mensaje--' + clase : ''), texto, rol ? { role: rol } : {});

/**
 * Monta la pestaña en `raiz`.
 * @param {HTMLElement} raiz
 * @param {object} [opciones]  repos inyectados (pruebas): {actas, generadores}
 */
export async function montarActasCidet(raiz, opciones = {}) {
  const sesion = await esperarSesion();
  raiz.textContent = '';
  const rol = sesion ? String(sesion.role || (sesion.profile && sesion.profile.rol) || '') : '';
  if (!sesion || rol !== 'admin') {
    raiz.appendChild(el('p', 'fac-mensaje fac-mensaje--bloqueo', MSG_SOLO_ADMIN + ' Si necesita ver las actas o los pendientes, pídaselos a un administrador.', { role: 'status' }));
    return;
  }
  if (sesion.profile && sesion.profile.legacy) {
    raiz.appendChild(el('p', 'fac-mensaje fac-mensaje--bloqueo', MSG_SIN_PERFIL, { role: 'status' }));
    return;
  }

  const repoActas = opciones.actas || crearRepositorioActas();
  const repoGen = opciones.generadores || crearRepositorioFacturacion();

  const st = {
    actas: null, leyendoActas: true, errorActas: '', actasLeidasEn: null,
    fuentes: { leyendo: true, inventario: null, version: null, errorInventario: '' },
    calculo: null, calculoDe: null,
    abiertas: new Set(), cambio: null, trabajando: '', errores: {}, hecho: '',
    carga: null,
    excel: { trabajando: false, mensaje: '', error: false }
  };

  // ── Esqueleto ──
  const vivo = el('p', 'fac-vivo', '', { role: 'status', 'aria-live': 'polite' });
  const secA = el('section', 'fac-seccion', null, { 'aria-labelledby': 'faTituloActas' });
  secA.appendChild(el('h2', 'fac-seccion-titulo', 'Actas generadas · UT CIDET-CDM', { id: 'faTituloActas', tabindex: '-1' }));
  secA.appendChild(el('p', 'fac-nota', 'Las actas que arma el generador de Aceite (contrato 4125000086), registradas en la plataforma con su Word y su Excel. Solo las ven los administradores. Registre el .zip que descarga el generador, o el Word y el Excel de cada acta.'));
  const accA = el('div', 'fac-acciones');
  // «Descargar Excel» (99 §244.8): nace desactivado; pintarExcel() lo activa cuando hay actas y pendientes de esa lista.
  const btnExcel = el('button', 'btn btn--ghost btn--sm', 'Descargar Excel', { type: 'button', 'data-fa': 'excel', disabled: true, 'aria-describedby': 'faExcelNota' });
  accA.append(
    el('button', 'btn btn--primary btn--sm', 'Registrar actas', { type: 'button', 'data-fa': 'registrar' }),
    el('button', 'btn btn--ghost btn--sm', 'Volver a leer', { type: 'button', 'data-fa': 'releer' }),
    btnExcel
  );
  secA.appendChild(accA);
  const excelNota = el('p', 'fac-nota', '', { id: 'faExcelNota' });
  const excelEstado = el('div');
  secA.append(excelNota, excelEstado);
  const entrada = el('input', 'fac-archivo', null, { type: 'file', multiple: true, accept: '.zip,.docx,.xlsx', 'aria-label': 'Archivos de las actas (.zip, .docx o .xlsx)', hidden: true });
  const panelCarga = el('div', 'fac-carga');
  const panelLista = el('div', 'fac-actas-lista');
  secA.append(entrada, panelCarga, panelLista);
  const secB = el('section', 'fac-seccion', null, { 'aria-labelledby': 'faTituloPend' });
  secB.appendChild(el('h2', 'fac-seccion-titulo', 'Equipos pendientes por facturar · UT CIDET-CDM', { id: 'faTituloPend', tabindex: '-1' }));
  const panelPend = el('div', 'fac-pendientes');
  secB.appendChild(panelPend);
  raiz.append(vivo, secA, secB);

  const anunciar = (t) => { vivo.textContent = ''; setTimeout(() => { vivo.textContent = t; }, 30); };
  const enfocar = (nodo, subir) => {
    if (!nodo) return;
    setTimeout(() => {
      try { if (subir) nodo.scrollIntoView({ block: 'start' }); nodo.focus(subir ? { preventScroll: true } : undefined); } catch (_) { /* nada */ }
    }, 0);
  };
  const buscar = (sel) => raiz.querySelector(sel);
  const actaPorId = (id) => (st.actas || []).find((a) => a.id === id) || null;

  // ── A. Lista de actas ──
  function tarjetaActa(a) {
    const anulada = a.estado === 'anulada';
    const art = el('article', 'fac-acta' + (anulada ? ' fac-acta--anulada' : ''), null, { 'aria-labelledby': 'fa-t-' + a.id });
    const cab = el('div', 'fac-acta-cabeza');
    cab.append(el('h4', 'fac-acta-titulo', a.nombre || '(sin nombre)', { id: 'fa-t-' + a.id }), el('span', 'fac-chip fac-chip--' + (ESTADOS_ACTA.includes(a.estado) ? a.estado : 'otro'), ETIQUETA_ESTADO[a.estado] || 'Estado desconocido', { id: 'fa-e-' + a.id }));
    art.appendChild(cab);
    art.appendChild(lista([
      ['Tipo', ETIQUETA_TIPO[a.tipo] || a.tipo],
      ['Departamento', lugarActa(a.departamento, a.zona)],
      ['Servicio', fechaDMA(a.servicioDesde) + ' a ' + fechaDMA(a.servicioHasta)],
      ['Fecha del acta', fechaDMA(a.fechaActa)],
      ['Equipos', String(Array.isArray(a.equipos) ? a.equipos.length : 0)],
      ['Total', formatoCOP(a.total) + (anulada ? ' (anulada: no cuenta)' : '')],
      ['Registrada', porQuien(a.cargadoPor, a.cargadoEnMs)],
      ['Último cambio de estado', a.estadoEnMs && a.estadoEnMs !== a.cargadoEnMs ? porQuien(a.estadoPor, a.estadoEnMs) : '']
    ]));
    const de = 'del acta ' + a.nombre;
    const ocupado = !!st.trabajando || !!(st.carga && st.carga.guardando);
    const abierta = st.abiertas.has(a.id);
    const acc = el('div', 'fac-acciones');
    acc.append(
      boton('btn btn--ghost btn--sm', abierta ? 'Ocultar equipos' : 'Ver equipos', de, { 'data-fa': 'ver', 'data-id': a.id, 'aria-expanded': abierta ? 'true' : 'false', 'aria-controls': 'fa-eq-' + a.id }),
      boton('btn btn--ghost btn--sm', st.trabajando === a.id + ':docx' ? 'Preparando…' : 'Abrir Word', de, { 'data-fa': 'abrir', 'data-id': a.id, 'data-tipo': 'docx', disabled: ocupado }),
      boton('btn btn--ghost btn--sm', st.trabajando === a.id + ':xlsx' ? 'Preparando…' : 'Abrir Excel', de, { 'data-fa': 'abrir', 'data-id': a.id, 'data-tipo': 'xlsx', disabled: ocupado }),
      boton('btn btn--ghost btn--sm', 'Cambiar estado', de, { 'data-fa': 'estado', 'data-id': a.id, disabled: ocupado, 'aria-describedby': 'fa-e-' + a.id })
    );
    art.appendChild(acc);
    if (st.errores[a.id]) art.appendChild(mensaje('error', st.errores[a.id], 'alert'));
    if (st.cambio && st.cambio.id === a.id) art.appendChild(panelCambio(a));
    const eq = el('div', 'fac-acta-equipos', null, { id: 'fa-eq-' + a.id, hidden: !abierta });
    if (abierta) {
      eq.appendChild(tabla('Equipos del acta ' + a.nombre, ['Matrícula', 'OT', 'Ítems (cantidad × precio)', 'Subtotal'], (a.equipos || []).map((e) => {
        const ul = el('ul', 'fac-items');
        for (const i of e.items || []) ul.appendChild(el('li', null, `Ítem ${i.id}: ${i.cantidad} × ${formatoPrecio(i.precio)}`));
        return [e.matricula, e.ot, ul, formatoCOP(subtotalEquipo(e))];
      }), { 0: 'fac-matricula' }));
    }
    art.appendChild(eq);
    return art;
  }

  function panelCambio(a) {
    const c = st.cambio;
    const caja = el('div', 'fac-cambio');
    if (!c.confirmar) {
      const id = 'fa-sel-' + a.id;
      const campo = el('div', 'fac-campo');
      campo.appendChild(el('label', null, 'Nuevo estado', { for: id }));
      const sel = el('select', 'fac-select', null, { id });
      for (const e of ESTADOS_ACTA) if (e !== a.estado) sel.appendChild(el('option', null, ETIQUETA_ESTADO[e], { value: e, selected: e === c.estado }));
      campo.appendChild(sel);
      caja.appendChild(campo);
      const acc = el('div', 'fac-acciones');
      acc.append(
        el('button', 'btn btn--primary btn--sm', 'Cambiar', { type: 'button', 'data-fa': 'estado-pedir', 'data-id': a.id }),
        el('button', 'btn btn--ghost btn--sm', 'Cancelar', { type: 'button', 'data-fa': 'estado-no', 'data-id': a.id })
      );
      caja.appendChild(acc);
      return caja;
    }
    const anular = c.estado === 'anulada';
    // Qué cambia en los pendientes (99 §244.10): solo Enviada y Aprobada cuentan como facturadas.
    const cuenta = ESTADOS_FACTURADO.includes(c.estado);
    const contaba = ESTADOS_FACTURADO.includes(a.estado);
    const texto = `¿Cambiar el estado de «${a.nombre}» de ${ETIQUETA_ESTADO[a.estado] || 'desconocido'} a ${ETIQUETA_ESTADO[c.estado]}? `
      + (anular
        ? 'Al anularla, esta acta DEJA DE CONTAR: cada equipo suyo queda en el estado que le dan las demás actas vigentes (puede seguir facturado si está en otra acta del mismo tipo enviada o aprobada; si no, queda a medias, en acta preparada o sin acta) y su total no suma en el mes. Nada se borra; el estado se puede volver a cambiar.'
        : (a.estado === 'anulada' ? 'El acta vuelve a contar. ' : '')
          + (cuenta && !contaba ? 'Con este estado cuenta como FACTURADA: cada equipo suyo queda facturado si también está en un acta del otro tipo (CIDET o CDM) enviada o aprobada. ' : '')
          + (!cuenta && contaba ? 'Con este estado ya NO cuenta como facturada: sus equipos pueden pasar a «A medias» o a «En acta preparada», salvo los que estén en otra acta del mismo tipo enviada o aprobada (esos siguen como estaban). ' : '')
          + 'Nada se borra.');
    caja.appendChild(el('p', 'fac-confirmar', texto, { id: 'fa-conf-' + a.id, tabindex: '-1' }));
    const acc = el('div', 'fac-acciones');
    acc.append(
      el('button', 'btn btn--primary btn--sm', c.guardando ? 'Guardando…' : (anular ? 'Sí, anularla' : 'Sí, cambiar'), { type: 'button', 'data-fa': 'estado-si', 'data-id': a.id, disabled: c.guardando, 'aria-describedby': 'fa-conf-' + a.id }),
      el('button', 'btn btn--ghost btn--sm', 'No, volver', { type: 'button', 'data-fa': 'estado-no', 'data-id': a.id, disabled: c.guardando })
    );
    caja.appendChild(acc);
    return caja;
  }

  /** «N actas · facturado (enviadas o aprobadas) $ X · preparado sin enviar $ Y»: las cifras del Excel (sumasPorEstado). */
  function textoMes(g) {
    const t = sumasPorEstado(g.actas);
    return `${plural(g.actas.length - g.anuladas, 'acta', 'actas')} · facturado (enviadas o aprobadas) ${pesos(t.facturado)} · preparado sin enviar ${pesos(t.preparado)}`
      + (g.anuladas ? ` · ${g.anuladas === 1 ? '1 anulada (no suma)' : g.anuladas + ' anuladas (no suman)'}` : '');
  }

  function pintarLista() {
    pintarExcel();
    panelLista.textContent = '';
    if (st.hecho) panelLista.appendChild(mensaje('ok', st.hecho, 'status'));
    if (st.leyendoActas) { panelLista.appendChild(mensaje('', 'Leyendo las actas registradas…', 'status')); return; }
    if (st.errorActas) {
      panelLista.appendChild(mensaje('error', st.errorActas + ' Mientras no se lean, no se sabe qué actas hay ni se puede registrar ninguna (para no repetirlas).', 'alert'));
      const acc = el('div', 'fac-acciones');
      acc.appendChild(el('button', 'btn btn--primary btn--sm', 'Reintentar', { type: 'button', 'data-fa': 'releer' }));
      panelLista.appendChild(acc);
      return;
    }
    if (!st.actas.length) {
      panelLista.appendChild(mensaje('', 'Todavía no hay actas registradas. Pulse «Registrar actas» y elija el .zip que descargó el generador de Aceite (o el Word y el Excel de cada acta).', 'status'));
      return;
    }
    for (const g of agruparPorPeriodo(st.actas)) {
      const sec = el('section', 'fac-grupo', null, { 'aria-labelledby': 'fa-g-' + (g.periodo || 'sin') });
      const titulo = g.periodo ? textoPeriodo(g.periodo) : 'Sin periodo';
      const cab = el('div', 'fac-grupo-cabeza');
      cab.append(
        el('h3', 'fac-grupo-titulo', titulo.charAt(0).toUpperCase() + titulo.slice(1), { id: 'fa-g-' + (g.periodo || 'sin') }),
        el('p', 'fac-grupo-total', textoMes(g))
      );
      sec.appendChild(cab);
      const cont = el('div', 'fac-actas');
      for (const a of g.actas) cont.appendChild(tarjetaActa(a));
      sec.appendChild(cont);
      panelLista.appendChild(sec);
    }
  }

  // ── A. Registrar actas (vista previa) ──
  function pintarCarga() {
    pintarExcel();
    panelCarga.textContent = '';
    const c = st.carga;
    if (!c) return;
    const sec = el('section', 'fac-previa', null, { 'aria-labelledby': 'faCargaTitulo' });
    const h = el('h3', 'fac-panel-titulo', 'Registrar actas · vista previa', { id: 'faCargaTitulo', tabindex: '-1' });
    sec.appendChild(h);
    if (c.leyendo) { sec.appendChild(mensaje('', 'Leyendo los archivos…', 'status')); panelCarga.appendChild(sec); return; }
    if (c.error) {
      sec.appendChild(mensaje('error', c.error, 'alert'));
      const acc = el('div', 'fac-acciones');
      acc.append(el('button', 'btn btn--primary btn--sm', 'Elegir otros archivos', { type: 'button', 'data-fa': 'registrar' }), el('button', 'btn btn--ghost btn--sm', 'Cancelar', { type: 'button', 'data-fa': 'carga-cancelar' }));
      sec.appendChild(acc);
      panelCarga.appendChild(sec);
      return;
    }
    const guardables = c.actas.filter(sePuedeGuardar);
    sec.appendChild(el('p', 'fac-nota', `${plural(c.actas.length, 'acta leída', 'actas leídas')}: ${plural(guardables.length, 'se puede guardar', 'se pueden guardar')}. El total de cada una se recalcula (el Excel del generador no lo trae escrito).`));
    if (c.resultado) sec.appendChild(mensaje('error', c.resultado, 'alert'));
    for (const p of c.actas) {
      const art = el('article', 'fac-acta' + (sePuedeGuardar(p) ? '' : ' fac-acta--bloqueada'), null, { 'aria-label': p.nombre });
      art.appendChild(el('h4', 'fac-acta-titulo', p.nombre));
      const d = p.datos;
      if (d) {
        art.appendChild(lista([
          ['Tipo', ETIQUETA_TIPO[d.tipo] || d.tipo],
          ['Departamento', lugarActa(d.departamento, d.zona)],
          ['Periodo', textoPeriodo(d.periodo)],
          ['Servicio', fechaDMA(d.servicioDesde) + ' a ' + fechaDMA(d.servicioHasta)],
          ['Fecha del acta', fechaDMA(d.fechaActa)],
          ['Equipos', String(d.equipos.length)],
          ['Total (recalculado)', formatoCOP(d.total)],
          ['Archivos', [p.docx ? 'Word ' + tamano(p.docx.tamano) : 'sin Word', p.xlsx ? 'Excel ' + tamano(p.xlsx.tamano) : 'sin Excel'].join(' · ')]
        ]));
      }
      // Cada bloqueo dice el porqué; «No se guarda» lo pone solo la pantalla, y tras los dos puntos va minúscula.
      for (const b of p.bloqueos) art.appendChild(mensaje('error', 'No se guarda: ' + minusculaInicial(b)));
      for (const a of p.avisos) art.appendChild(mensaje('aviso', a, 'note'));
      if (p.errorGuardar) art.appendChild(mensaje('error', p.errorGuardar, 'alert'));
      sec.appendChild(art);
    }
    if (c.ignorados.length) {
      sec.appendChild(el('h4', 'fac-subtitulo', 'Archivos que no se tomaron en cuenta'));
      // Los motivos son frases largas: van con su propia clase, que parte línea (no con .fac-resumen-cuanto, que no la
      // parte porque es para tamaños cortos; a 320 px la página se iba de lado. 1.ª revisión de 99 §244).
      const ul = el('ul', 'fac-resumen');
      for (const x of c.ignorados) { const li = el('li'); li.append(el('span', 'fac-resumen-que', x.nombre), el('span', 'fac-motivo', x.motivo)); ul.appendChild(li); }
      sec.appendChild(ul);
    }
    const sinLista = !!st.errorActas || !st.actas;
    if (sinLista) sec.appendChild(mensaje('error', 'No se puede guardar mientras no se lea la lista de actas registradas (para no repetir ninguna): pulse «Volver a leer» arriba.'));
    const campo = el('div', 'fac-campo');
    campo.appendChild(el('label', null, 'Estado con que se registran', { for: 'faEstadoInicial' }));
    const sel = el('select', 'fac-select', null, { id: 'faEstadoInicial', 'data-fa-campo': 'estado-inicial', disabled: c.guardando || c.confirmar });
    for (const e of ESTADOS_AL_REGISTRAR) sel.appendChild(el('option', null, ETIQUETA_ESTADO[e], { value: e, selected: e === c.estado }));
    campo.appendChild(sel);
    sec.appendChild(campo);
    const acc = el('div', 'fac-acciones');
    if (c.confirmar && !sinLista && guardables.length) {
      const p = el('p', 'fac-confirmar', `¿Guardar ${plural(guardables.length, 'acta', 'actas')} con estado «${ETIQUETA_ESTADO[c.estado]}»? ${c.actas.length > guardables.length ? 'Las que dicen «No se guarda» quedan por fuera. ' : ''}Nada se borra.`, { id: 'faCargaConfirmar', tabindex: '-1' });
      sec.appendChild(p);
      acc.append(
        el('button', 'btn btn--primary btn--sm', c.guardando ? (c.progreso || 'Guardando…') : 'Sí, guardar', { type: 'button', 'data-fa': 'carga-si', disabled: c.guardando, 'aria-describedby': 'faCargaConfirmar' }),
        el('button', 'btn btn--ghost btn--sm', 'No, volver', { type: 'button', 'data-fa': 'carga-no', disabled: c.guardando })
      );
    } else {
      acc.append(
        el('button', 'btn btn--primary btn--sm', `Guardar ${plural(guardables.length, 'acta', 'actas')}`, { type: 'button', 'data-fa': 'carga-pedir', disabled: !guardables.length || sinLista || c.guardando }),
        el('button', 'btn btn--ghost btn--sm', 'Cancelar', { type: 'button', 'data-fa': 'carga-cancelar', disabled: c.guardando })
      );
    }
    sec.appendChild(acc);
    panelCarga.appendChild(sec);
  }

  /** La vista previa revisada contra la lista leída (repetidas y cruces). */
  const revisarCarga = () => { if (st.carga && st.carga.base) st.carga.actas = revisarContraRegistro(st.carga.base, st.actas || []); };

  async function leerCarga(archivos) {
    st.hecho = '';
    st.carga = { leyendo: true, base: [], actas: [], ignorados: [], error: '', estado: 'preparada', confirmar: false, guardando: false, progreso: '', resultado: '' };
    pintarCarga(); pintarLista();
    enfocar(buscar('#faCargaTitulo'), true);
    try {
      const leidos = []; const grandes = [];
      for (const f of archivos) {
        if (f.size > TOPES_ACTA.zipBytes) { grandes.push({ nombre: f.name, motivo: 'es demasiado grande' }); continue; }
        leidos.push({ nombre: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
      }
      const r = await prepararRegistro(leidos, { inflar: inflarConFlujos });
      st.carga.base = r.actas;
      st.carga.ignorados = [...grandes, ...r.ignorados];
      revisarCarga();
      if (!r.actas.length) st.carga.error = 'En lo que eligió no hay actas: elija el .zip que descargó el generador de Aceite, o el Word (.docx) y el Excel (.xlsx) de cada acta.';
      anunciar(r.actas.length ? `${r.actas.length === 1 ? 'Se leyó 1 acta' : 'Se leyeron ' + r.actas.length + ' actas'}. Revise la vista previa antes de guardar.` : 'No se encontraron actas en lo que eligió.');
    } catch (e) {
      st.carga.error = e instanceof ErrorActa ? e.message : 'No se pudieron leer los archivos: ' + String((e && e.message) || 'error desconocido').replace(/[.\s]+$/, '') + '.';
      anunciar('No se pudieron leer los archivos.');
    }
    st.carga.leyendo = false;
    pintarCarga();
    enfocar(buscar('#faCargaTitulo'));
  }

  async function guardarCarga() {
    const c = st.carga;
    if (!c || c.guardando || st.errorActas) return;
    const lote = c.actas.filter(sePuedeGuardar);
    c.guardando = true; c.resultado = '';
    const hechas = []; const fallas = [];
    for (let i = 0; i < lote.length; i++) {
      c.progreso = `Guardando ${i + 1} de ${lote.length}…`;
      anunciar(c.progreso);
      pintarCarga();
      const p = lote[i];
      try {
        await repoActas.guardar(p, c.estado);
        hechas.push(p.clave);
      } catch (e) {
        fallas.push(p.clave);
        const base = c.base.find((x) => x.clave === p.clave);
        if (base) base.errorGuardar = (e && e.message) || 'No se pudo guardar.';
      }
    }
    c.guardando = false; c.confirmar = false; c.progreso = '';
    c.base = c.base.filter((x) => !hechas.includes(x.clave));
    limpiarExcel();     // cambiaron las actas: el «Listo: se descargó…» de antes ya no describe lo que se ve
    await recargarActas();
    if (!fallas.length) {
      st.carga = null;
      st.hecho = `Listo: se ${hechas.length === 1 ? 'guardó 1 acta' : 'guardaron ' + hechas.length + ' actas'} con estado «${ETIQUETA_ESTADO[c.estado]}».`;
      anunciar(st.hecho);
      pintarCarga(); pintarLista(); recalcular();
      enfocar(buscar('#faTituloActas'), true);
      return;
    }
    revisarCarga();
    c.resultado = `Se ${hechas.length === 1 ? 'guardó 1' : 'guardaron ' + hechas.length} de ${lote.length}; ${fallas.length === 1 ? '1 no se pudo guardar' : fallas.length + ' no se pudieron guardar'} (abajo dice por qué). Puede volver a intentarlo.`;
    anunciar(c.resultado);
    pintarCarga(); pintarLista(); recalcular();
    enfocar(buscar('#faCargaTitulo'), true);
  }

  // ── A. Abrir un archivo y cambiar el estado ──
  async function entregar(a, tipo) {
    st.trabajando = a.id + ':' + tipo; delete st.errores[a.id];
    pintarLista();
    try {
      const bytes = await repoActas.leerArchivo(a, tipo);
      const url = URL.createObjectURL(new Blob([bytes], { type: MIME_ACTA[tipo] }));
      const enlace = el('a', null, null, { href: url, download: a.nombre + '.' + tipo, hidden: true });
      document.body.appendChild(enlace);
      enlace.click();
      setTimeout(() => { URL.revokeObjectURL(url); enlace.remove(); }, 2000);
      anunciar(`Se descargó «${a.nombre}.${tipo}» (comprobado con su huella).`);
    } catch (e) {
      st.errores[a.id] = 'No se pudo abrir el ' + (tipo === 'docx' ? 'Word' : 'Excel') + ': ' + String((e && e.message) || 'error desconocido');
      anunciar('No se pudo abrir el archivo.');
    }
    st.trabajando = '';
    pintarLista();
    enfocar(buscar(`[data-fa="abrir"][data-id="${a.id}"][data-tipo="${tipo}"]`));
  }

  async function cambiarEstado(a) {
    const c = st.cambio;
    if (!c || c.guardando) return;
    c.guardando = true; delete st.errores[a.id];
    pintarLista();
    try {
      await repoActas.cambiarEstado(a, c.estado);
      st.hecho = `Listo: «${a.nombre}» quedó ${ETIQUETA_ESTADO[c.estado]}.` + (c.estado === 'anulada' ? ' Ya no cuenta en los pendientes ni en lo facturado o preparado del mes.' : '');
      anunciar(st.hecho);
      st.cambio = null;
      await recargarActas();
      recalcular();
    } catch (e) {
      st.errores[a.id] = (e && e.message) || 'No se pudo cambiar el estado.';
      st.cambio = null;
      anunciar('No se pudo cambiar el estado.');
      // La base pudo guardar el cambio aunque la respuesta fallara (corte de red, tiempo agotado): se relee la lista y
      // se recalculan los pendientes con ella; si la relectura falla, el panel de pendientes lo dice (2.ª revisión).
      await recargarActas();
      recalcular();
    }
    limpiarExcel();     // cambió (o pudo cambiar) un acta: el mensaje del Excel de antes ya no aplica
    enfocar(buscar(`[data-fa="estado"][data-id="${a.id}"]`));
  }

  // ── B. Pendientes (99 §244.10: el inventario del generador de Aceite y las actas; nada del módulo de ODT) ──
  function pintarPendientes() {
    pintarExcel();
    panelPend.textContent = '';
    const f = st.fuentes;
    panelPend.appendChild(el('p', 'fac-nota', 'La UT CIDET-CDM se factura solo en ' + textoZonasUt() + '. Aquí se cruzan los equipos del inventario del generador de Aceite que están en esas zonas (trafos y TPT) con las actas registradas que no están anuladas. Cada equipo se cobra en dos actas: la CIDET (análisis) y la CDM (toma de muestras). Un equipo está facturado cuando está en un acta CIDET y en un acta CDM, las dos enviadas o aprobadas; si está en un acta preparada (sin enviar), sale en «En acta preparada». Se calcula al abrir esta pestaña; no se guarda.'));
    if (f.leyendo || st.leyendoActas) { panelPend.appendChild(mensaje('', 'Leyendo el inventario del generador de Aceite y las actas registradas…', 'status')); return; }
    const problemas = [];
    if (st.errorActas) problemas.push('Las actas registradas: ' + st.errorActas);
    if (f.errorInventario) problemas.push('El inventario del generador de Aceite: ' + f.errorInventario);
    if (problemas.length) {
      panelPend.appendChild(mensaje('error', 'No se pueden calcular los pendientes porque no se pudo leer todo lo que hace falta. Mientras tanto no se sabe qué falta por facturar.', 'alert'));
      const ul = el('ul', 'fac-problemas');
      for (const p of problemas) ul.appendChild(el('li', null, p));
      panelPend.appendChild(ul);
      const acc = el('div', 'fac-acciones');
      acc.appendChild(el('button', 'btn btn--primary btn--sm', 'Reintentar', { type: 'button', 'data-fa': 'releer' }));
      panelPend.appendChild(acc);
      return;
    }
    if (!f.inventario) {
      panelPend.appendChild(mensaje('aviso', 'Los datos del generador de Aceite (UT CIDET-CDM) todavía no están cargados en Facturación: cárguelos en la pestaña «Generadores» con el archivo original. Sin su inventario no se sabe qué equipos faltan por facturar.', 'status'));
      return;
    }
    const r = st.calculo;
    if (!r) return;
    panelPend.appendChild(fuentesTexto());
    const s = r.resumen;
    const segun = (n, uno, varios) => (n === 1 ? uno : varios);
    // Sin equipos de la UT en el inventario (p. ej. sin la columna de zona) no se sabe qué falta: nunca un «sin pendientes».
    const sinUniverso = !s.universo.total;
    if (sinUniverso) panelPend.appendChild(mensaje('aviso', NOTA_UNIVERSO_VACIO, 'alert'));
    const cifras = el('ul', 'fac-cifras', null, { 'aria-label': 'Resumen de los equipos de la UT' });
    const cifra = (n, que, extra, clase) => { const li = el('li', 'fac-cifra' + (clase ? ' fac-cifra--' + clase : '')); li.append(el('span', 'fac-cifra-n', String(n)), el('span', 'fac-cifra-que', que)); if (extra) li.appendChild(el('span', 'fac-cifra-extra', extra)); cifras.appendChild(li); };
    const trafosTpt = (c) => `${plural(c.trafos, 'trafo', 'trafos')} · ${plural(c.tpts, 'TPT', 'TPT')}`;
    cifra(s.facturados.total, segun(s.facturados.total, 'facturado (acta CIDET y acta CDM enviadas o aprobadas)', 'facturados (acta CIDET y acta CDM enviadas o aprobadas)'), trafosTpt(s.facturados), 'ok');
    // A medias: el valor real de la parte que falta, si está en un acta sin enviar (el mismo del Excel).
    cifra(s.aMedias.total, segun(s.aMedias.total, 'a medias (le falta un acta enviada)', 'a medias (les falta un acta enviada)'),
      s.aMedias.total ? trafosTpt(s.aMedias) + (s.aMedias.valor ? ' · valor real sin enviar ' + pesos(s.aMedias.valor) : '') : '', s.aMedias.total ? 'aviso' : '');
    cifra(s.preparada.total, 'en acta preparada (sin enviar)', `${trafosTpt(s.preparada)} · valor real ${pesos(s.preparada.valor)}`, s.preparada.total ? 'aviso' : '');
    cifra(s.sinActa.total, 'sin acta', trafosTpt(s.sinActa) + (s.sinActa.valor != null ? ' · valor estimado ' + pesos(s.sinActa.valor) : ''), s.sinActa.total ? 'mal' : '');
    cifra(s.enActasFuera.total, 'en actas, fuera del inventario de la UT (revisar a mano)', s.enActasFuera.total ? 'valor en las actas ' + pesos(s.enActasFuera.valor) : '', s.enActasFuera.total ? 'aviso' : '');
    panelPend.appendChild(cifras);
    const notas = [`${plural(s.universo.total, 'equipo', 'equipos')} de la UT en el inventario (${trafosTpt(s.universo)})`];
    if (s.inventarioFuera.total) notas.push(`${s.inventarioFuera.total} fuera de las zonas de la UT en el inventario (sin zona o en una zona donde la UT no factura): no se ${segun(s.inventarioFuera.total, 'cuenta', 'cuentan')}`);
    if (s.actasAnuladas) notas.push(`${plural(s.actasAnuladas, 'acta anulada', 'actas anuladas')} (no ${segun(s.actasAnuladas, 'cuenta', 'cuentan')})`);
    panelPend.appendChild(el('p', 'fac-nota', notas.join(' · ') + '.'));
    // Un equipo en más de un acta del mismo tipo (también el facturado que está en un acta sin enviar): se cobraría dos veces.
    const repetidos = s.enVariasActasDelMismoTipo;
    if (repetidos) panelPend.appendChild(mensaje('aviso', `${repetidos === 1 ? '1 equipo de la UT está' : repetidos + ' equipos de la UT están'} en más de un acta del mismo tipo (CIDET o CDM): se cobraría dos veces. La nota de cada uno (en «Facturados», «A medias» o «En acta preparada», abajo) dice en cuáles; ${repetidos === 1 ? 'revíselo' : 'revíselos'} antes de enviar.`, 'status'));
    if (s.repetidosInventario) panelPend.appendChild(mensaje('aviso', `El inventario del generador de Aceite repite ${plural(s.repetidosInventario, 'matrícula', 'matrículas')}: cada una cuenta una vez (la primera). Corríjalo en el archivo original y vuelva a cargarlo.`, 'status'));
    if (s.inventarioFuera.tptSinTrafo) panelPend.appendChild(mensaje('aviso', `El inventario del generador de Aceite tiene ${s.inventarioFuera.tptSinTrafo === 1 ? '1 TPT cuyo trafo no está' : s.inventarioFuera.tptSinTrafo + ' TPT cuyo trafo no está'} entre sus trafos: no se sabe su zona y no ${segun(s.inventarioFuera.tptSinTrafo, 'se cuenta', 'se cuentan')}. Corríjalo en el archivo original y vuelva a cargarlo.`, 'status'));
    if (s.actasSinTipo) panelPend.appendChild(mensaje('aviso', `${s.actasSinTipo === 1 ? '1 acta no dice' : s.actasSinTipo + ' actas no dicen'} si es CIDET o CDM: no ${segun(s.actasSinTipo, 'cuenta', 'cuentan')} en los pendientes.`, 'status'));
    if (s.sinCatalogo) panelPend.appendChild(mensaje('aviso', NOTA_SIN_CATALOGO_INVENTARIO, 'status'));
    else panelPend.appendChild(el('p', 'fac-nota', NOTA_VALORES));

    // Sin acta, por departamento y zona, con el valor estimado (el transporte, en la primera fila de cada subestación).
    panelPend.appendChild(el('h3', 'fac-grupo-titulo', `Sin acta (${s.sinActa.total})`));
    if (sinUniverso) panelPend.appendChild(mensaje('', 'No se sabe: el inventario no tiene equipos en las zonas de la UT (vea el aviso de arriba).', 'status'));
    else if (!r.bloquesSinActa.length) panelPend.appendChild(mensaje('ok', 'Todos los equipos de la UT del inventario están en alguna acta registrada.', 'status'));
    if (s.sinActa.transportesYaEnActa && s.sinActa.valorTransportesYaEnActa != null) {
      panelPend.appendChild(el('p', 'fac-nota', `El estimado incluye ${plural(s.sinActa.transportesYaEnActa, 'transporte', 'transportes')} (${pesos(s.sinActa.valorTransportesYaEnActa)}) de ${segun(s.sinActa.transportesYaEnActa, 'una subestación', 'subestaciones')} donde el transporte ya está en otra acta: si ${segun(s.sinActa.transportesYaEnActa, 'va', 'van')} en la misma visita, el estimado baja eso. La nota de la fila dice en cuál.`));
    }
    for (const b of r.bloquesSinActa) {
      const titulo = textoLugar(b.departamento, b.zona);
      panelPend.appendChild(el('h4', 'fac-subtitulo', `${titulo} — ${plural(b.filas.length, 'equipo', 'equipos')}${b.valor != null ? ' · estimado ' + pesos(b.valor) : ''}`));
      panelPend.appendChild(tabla('Sin acta · ' + titulo, ['Matrícula', 'Tipo', 'Subestación', 'OT', 'Valor estimado', 'Nota'],
        b.filas.map((x) => [x.matricula, celdaTipo(x), x.subestacion, x.ot, x.valor != null ? pesos(x.valor) + (x.conTransporte ? ' (con el transporte)' : '') : '', x.nota]), { 0: 'fac-matricula', 5: 'fac-nota-col' }));
    }
    // A medias: en un acta enviada o aprobada de un solo tipo. A la vista, con lo que falta y el valor real de esa parte.
    panelPend.appendChild(el('h3', 'fac-grupo-titulo', `A medias (${s.aMedias.total})`));
    if (!r.aMedias.length) panelPend.appendChild(mensaje('', 'Ningún equipo tiene enviada solo una de sus dos actas (CIDET o CDM).', 'status'));
    else {
      panelPend.appendChild(el('p', 'fac-nota', 'Están en un acta CIDET o en un acta CDM enviada o aprobada, pero no en las dos: la nota dice cuál falta y si está en un acta sin enviar. El valor es el real de esa parte (la del acta sin enviar).'));
      panelPend.appendChild(tabla('A medias', ['Matrícula', 'Tipo', 'Lugar', 'Subestación', 'Valor real sin enviar', 'Nota'],
        r.aMedias.map((x) => [x.matricula, celdaTipo(x), textoLugar(x.departamento, x.zona), x.subestacion, x.valor != null ? pesos(x.valor) : '', x.nota]), { 0: 'fac-matricula', 5: 'fac-nota-col' }));
    }
    // En acta preparada, por departamento y zona, con el valor REAL de cada equipo en sus actas.
    panelPend.appendChild(el('h3', 'fac-grupo-titulo', `En acta preparada, sin enviar (${s.preparada.total})`));
    if (!r.bloquesPreparada.length) panelPend.appendChild(mensaje('', 'Ningún equipo de la UT está solo en actas preparadas (sin enviar).', 'status'));
    for (const b of r.bloquesPreparada) {
      const titulo = textoLugar(b.departamento, b.zona);
      panelPend.appendChild(el('h4', 'fac-subtitulo', `${titulo} — ${plural(b.filas.length, 'equipo', 'equipos')} · valor real ${pesos(b.valor)}`));
      panelPend.appendChild(tabla('En acta preparada · ' + titulo, ['Matrícula', 'Tipo', 'Subestación', 'OT', 'Acta', 'Valor real'],
        b.filas.map((x) => [x.matricula, celdaTipo(x), x.subestacion, x.ot, nombresActas(x) + (x.nota ? '. ' + x.nota : ''), pesos(x.valor)]), { 0: 'fac-matricula', 4: 'fac-nota-col' }));
    }
    // En actas vigentes pero fuera del inventario de la UT: a la vista, para revisarlos a mano.
    panelPend.appendChild(el('h3', 'fac-grupo-titulo', `En actas, fuera del inventario de la UT (${s.enActasFuera.total})`));
    if (!r.enActasFuera.length) panelPend.appendChild(mensaje('', 'Todos los equipos de las actas registradas están en el inventario de la UT.', 'status'));
    else {
      panelPend.appendChild(el('p', 'fac-nota', 'Están en un acta registrada, pero el inventario del generador de Aceite no los tiene en las zonas de la UT (o no los tiene): revíselos a mano.'));
      panelPend.appendChild(tabla('En actas, fuera del inventario de la UT', ['Matrícula', 'Por qué', 'Valor en las actas'],
        r.enActasFuera.map((x) => [x.matricula, x.nota, pesos(x.valor)]), { 0: 'fac-matricula', 1: 'fac-nota-col' }));
    }
    const det = el('details', 'fac-detalles');
    det.appendChild(el('summary', null, `Facturados (${s.facturados.total}), para control`));
    if (r.facturados.length) {
      det.appendChild(tabla('Facturados', ['Matrícula', 'Tipo', 'Lugar', 'Subestación', 'Nota'],
        r.facturados.map((x) => [x.matricula, celdaTipo(x), textoLugar(x.departamento, x.zona), x.subestacion, x.nota.replace(/^Facturado en: /, 'En: ')]), { 0: 'fac-matricula', 4: 'fac-nota-col' }));
    } else det.appendChild(mensaje('', 'Ningún equipo de la UT está todavía en un acta CIDET y en un acta CDM enviadas o aprobadas.'));
    panelPend.appendChild(det);
  }
  /** El tipo del equipo: «Trafo», o «TPT de <su trafo>» (la matrícula del trafo sin partir línea). */
  const celdaTipo = (x) => {
    if (x.tipo !== 'tpt') return ETIQUETA_TIPO_EQUIPO[x.tipo] || '';
    const caja = el('span', null, ETIQUETA_TIPO_EQUIPO.tpt + (x.trafo ? ' de ' : ''));
    if (x.trafo) caja.appendChild(el('span', 'fac-matricula', x.trafo));
    return caja;
  };
  const nombresActas = (x) => [...new Set(x.actas.map((a) => a.nombre))].join(' · ');

  function fuentesTexto() {
    const f = st.fuentes;
    const partes = [];
    if (f.inventario) partes.push(`Inventario del generador de Aceite: versión ${f.version}`);
    if (st.actasLeidasEn) {
      const n = (st.actas || []).length;
      const vigentes = (st.actas || []).filter((a) => a.estado !== 'anulada').length;
      partes.push(`${plural(n, 'acta registrada, leída', 'actas registradas, leídas')} el ${fechaHora(st.actasLeidasEn)} (${plural(vigentes, 'vigente', 'vigentes')})`);
    }
    return el('p', 'fac-fuentes', partes.join(' · ') + '.');
  }

  function recalcular() {
    const f = st.fuentes;
    st.calculo = null; st.calculoDe = null;
    if (!f.leyendo && !st.leyendoActas && !st.errorActas && !f.errorInventario && f.inventario) {
      st.calculo = calcularPendientesInventario({ inventario: f.inventario, actas: st.actas });
      st.calculoDe = st.actas;     // el Excel solo sale si los pendientes son de ESTA lista de actas
    }
    pintarPendientes();
  }

  // ── A. Descargar Excel (99 §244.8, coherente con 99 §244.10) ──
  /** Por qué el botón no está activo ('' si lo está). */
  function motivoExcel() {
    const f = st.fuentes;
    if (st.leyendoActas || f.leyendo) return 'El botón «Descargar Excel» se activa cuando terminen de leerse las actas y el inventario del generador de Aceite.';
    if (st.errorActas || !Array.isArray(st.actas)) return 'No se puede descargar el Excel mientras no se lean las actas registradas (vea el aviso de abajo).';
    if (!st.calculo || st.calculoDe !== st.actas) return 'No se puede descargar el Excel mientras no se calculen los pendientes (vea el aviso en «Equipos pendientes por facturar»).';
    if ((st.carga && st.carga.guardando) || (st.cambio && st.cambio.guardando)) return 'El botón «Descargar Excel» se activa cuando termine de guardarse.';
    return '';
  }
  let excelPintado = '';
  function pintarExcel() {
    const motivo = motivoExcel();
    btnExcel.disabled = !!motivo || st.excel.trabajando;
    btnExcel.textContent = st.excel.trabajando ? 'Preparando el Excel…' : 'Descargar Excel';
    excelNota.textContent = motivo || 'Descargar Excel: qué se facturó en cada mes (actas enviadas o aprobadas), qué está preparado sin enviar y qué equipos faltan por facturar, con los mismos datos de esta pestaña.';
    // El mensaje se vuelve a pintar solo si cambió (un aviso con role=alert repintado se volvería a leer en voz alta).
    const clave = (st.excel.error ? 'e:' : 'o:') + st.excel.mensaje;
    if (clave === excelPintado) return;
    excelPintado = clave;
    excelEstado.textContent = '';
    if (st.excel.mensaje) excelEstado.appendChild(st.excel.error ? mensaje('error', st.excel.mensaje, 'alert') : mensaje('ok', st.excel.mensaje, 'status'));
  }
  /** Las fuentes como las dice la pantalla (fuentesTexto), para la hoja «Resumen» (nada de ODT: 99 §244.10). */
  const fuentesExcel = () => ({ actasLeidasEnMs: st.actasLeidasEn, versionInventario: st.fuentes.version });
  async function descargarExcel() {
    if (st.excel.trabajando || motivoExcel()) return;
    // Una foto de lo que muestra la pestaña AHORA (si alguien pulsa «Volver a leer» mientras tanto, no se mezcla).
    const foto = { actas: st.actas, calculo: st.calculo, fuentes: fuentesExcel() };
    st.excel = { trabajando: true, mensaje: '', error: false };
    pintarExcel();
    anunciar('Preparando el Excel…');
    let modulo = null;
    try {
      // El módulo NUEVO de 99 §244.10 (no actas_excel.js: con el caché de 10 minutos podría ser el viejo, el de las ODT).
      modulo = await import('./actas_excel_inventario.js');
      if (typeof modulo.descargarExcelInventario !== 'function' || typeof modulo.mensajeDeError !== 'function') throw new Error('incompleto');
    } catch (_) {
      modulo = null;
      st.excel = { trabajando: false, mensaje: 'No se pudo cargar lo necesario para armar el Excel y no se descargó nada. Recargue la página y vuelva a intentarlo.', error: true };
    }
    if (modulo) {
      try {
        const r = await modulo.descargarExcelInventario(foto);
        st.excel = { trabajando: false, mensaje: r.mensaje, error: false };
      } catch (e) {
        st.excel = { trabajando: false, mensaje: modulo.mensajeDeError(e), error: true };
      }
    }
    pintarExcel();
    anunciar(st.excel.error ? 'No se pudo descargar el Excel.' : st.excel.mensaje);
    // Si la pestaña está releyendo, el botón quedó desactivado: el foco va al título de la sección (tabindex -1).
    enfocar(btnExcel.disabled ? buscar('#faTituloActas') : btnExcel);
  }
  /** Quita el mensaje del último Excel (cambiaron los datos de la pestaña); no toca una descarga en curso. */
  function limpiarExcel() {
    st.excel = { ...st.excel, mensaje: '', error: false };
    pintarExcel();
  }

  // ── Lecturas ──
  async function recargarActas() {
    st.leyendoActas = true; st.errorActas = '';
    pintarLista();
    try {
      const r = await repoActas.listar();
      st.actas = r.actas.filter((a) => a.generador === GENERADOR_ACTAS); st.actasLeidasEn = r.leidoEnMs;   // 99 §245: solo la UT (defensa)
    } catch (e) {
      st.actas = null; st.errorActas = (e && e.message) || 'No se pudieron leer las actas registradas.';
    }
    st.leyendoActas = false;
    revisarCarga();
    pintarLista(); pintarCarga();
  }

  /** Lee el inventario del generador de Aceite (la única fuente de los pendientes además de las actas: 99 §244.10). */
  async function leerFuentes() {
    const f = { leyendo: true, inventario: null, version: null, errorInventario: '' };
    st.fuentes = f;
    pintarPendientes();
    try {
      const v = await repoGen.leer(GENERADOR_ACTAS);
      if (v) {
        if (await huellaSha256(v.datos) !== v.huella) f.errorInventario = 'los datos guardados no coinciden con su huella: vuelva a cargarlos en la pestaña «Generadores».';
        else {
          const datos = JSON.parse(v.datos);
          delete datos.__extra;
          f.inventario = datos; f.version = v.version;
        }
      }
    } catch (e) { f.errorInventario = (e && e.message) || 'no se pudo leer.'; }
    f.leyendo = false;
  }

  async function recargarTodo() {
    st.hecho = ''; st.errores = {};
    limpiarExcel();
    await Promise.all([recargarActas(), leerFuentes()]);
    recalcular();
  }

  // ── Eventos (un solo escuchador delegado; nombres data-fa propios) ──
  raiz.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b || !raiz.contains(b) || !b.dataset.fa) return undefined;
    const que = b.dataset.fa;
    const a = b.dataset.id ? actaPorId(b.dataset.id) : null;
    if (que === 'registrar') { entrada.value = ''; return entrada.click(); }
    if (que === 'releer') return recargarTodo();
    if (que === 'excel') return descargarExcel();
    if (que === 'ver' && a) {
      if (st.abiertas.has(a.id)) st.abiertas.delete(a.id); else st.abiertas.add(a.id);
      pintarLista();
      return enfocar(buscar(`[data-fa="ver"][data-id="${a.id}"]`));
    }
    if (que === 'abrir' && a) return entregar(a, b.dataset.tipo === 'xlsx' ? 'xlsx' : 'docx');
    if (que === 'estado' && a) {
      st.cambio = { id: a.id, estado: ESTADOS_ACTA.find((e) => e !== a.estado), confirmar: false, guardando: false };
      pintarLista();
      return enfocar(buscar('#fa-sel-' + a.id));
    }
    if (que === 'estado-pedir' && a && st.cambio) {
      const sel = buscar('#fa-sel-' + a.id);
      st.cambio.estado = sel && ESTADOS_ACTA.includes(sel.value) ? sel.value : st.cambio.estado;
      st.cambio.confirmar = true;
      pintarLista();
      return enfocar(buscar('#fa-conf-' + a.id));
    }
    if (que === 'estado-si' && a) return cambiarEstado(a);
    if (que === 'estado-no') {
      const id = st.cambio && st.cambio.id;
      st.cambio = null;
      pintarLista();
      return enfocar(id && buscar(`[data-fa="estado"][data-id="${id}"]`));
    }
    if (que === 'carga-pedir' && st.carga) { st.carga.confirmar = true; pintarCarga(); return enfocar(buscar('#faCargaConfirmar')); }
    if (que === 'carga-no' && st.carga) { st.carga.confirmar = false; pintarCarga(); return enfocar(buscar('[data-fa="carga-pedir"]')); }
    if (que === 'carga-si') return guardarCarga();
    if (que === 'carga-cancelar') { st.carga = null; pintarCarga(); return enfocar(buscar('[data-fa="registrar"]')); }
    return undefined;
  });
  raiz.addEventListener('change', (ev) => {
    const t = ev.target;
    if (t === entrada) { const fs = entrada.files ? [...entrada.files] : []; if (fs.length) leerCarga(fs); return; }
    if (t && t.dataset && t.dataset.faCampo === 'estado-inicial' && st.carga && ESTADOS_AL_REGISTRAR.includes(t.value)) st.carga.estado = t.value;
  });

  pintarLista(); pintarPendientes();
  await recargarTodo();
}

