// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — FACTURACIÓN · pestaña «Actas y pendientes · UT CIDET-CDM» de pages/facturacion.html (99 §244)
// ──────────────────────────────────────────────────────────────────────────────
// Pedido del Ingeniero (99 §244): ver las actas que se generaron y los equipos que hacen falta por facturar de la
// UT CIDET-CDM (contrato 4125000086). Solo ADMINISTRADORES con perfil (la regla de Firestore lo vuelve a exigir): a
// los demás, un aviso y NADA de datos (ni siquiera se consulta la base). La página la monta por import() la PRIMERA vez
// que se abre la pestaña (Firestore se lee solo entonces); la pestaña «Generadores» (ui/facturacion/app.js) no cambia.
//   A. Actas generadas: las registradas en facturacion_actas, por periodo (el más reciente primero) con el total del
//      mes (sin las anuladas). Por acta: «Ver equipos», «Abrir Word» / «Abrir Excel» (los bytes guardados en Firestore,
//      comprobados con su huella SHA-256: nunca Storage) y «Cambiar estado» (confirmación en la página, en dos pasos;
//      anular dice que el acta deja de contar como facturada). «Registrar actas»: el .zip del generador o los pares
//      Word + Excel → vista previa con avisos (repetida, sin gemelo, otro contrato: no se guardan; equipo en otra acta
//      del mismo tipo con servicio que se cruza: aviso) → «Guardar N actas» → «Sí, guardar» (un lote por acta).
//   B. Equipos pendientes por facturar: calculados en vivo (domain/facturacion_pendientes.js) con el ÚLTIMO corte de ODT
//      que tenga ODT de la UT (versión 3, completo), el inventario y el catálogo del generador de Aceite y las actas no
//      anuladas. La pantalla dice de cuándo es cada fuente; si una no se pudo leer, lo dice y no pinta «sin pendientes».
//      Facturada = un acta CIDET y un acta CDM; con una sola, «Facturadas a medias» (a la vista, con lo que falta); las
//      facturadas por su fecha prevista también van a la vista (1.ª revisión de 99 §244). Los TPT sin facturar de trafos
//      ya facturados van en su propio grupo, a la vista (2.ª revisión).
//   «Descargar Excel» (99 §244.8): un libro con lo que la pestaña está mostrando (qué se facturó en cada mes y qué está
//      pendiente). Se activa cuando las actas se leyeron y los pendientes se calcularon CON ESA MISMA lista; arma el libro
//      con una foto de ese momento. El módulo nuevo (ui/facturacion/actas_excel.js) se carga con import() solo al
//      pulsarlo: si no carga, la pestaña sigue igual y lo dice.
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
import { calcularPendientes, elegirCorteUt, revisarCorte, textoZonasUt, etiquetaDepartamento, etiquetaZona } from '../../domain/facturacion_pendientes.js';
import { crearRepositorioActas } from '../../data/facturacion_actas.js';
import { crearRepositorioFacturacion, MSG_SOLO_ADMIN, MSG_SIN_PERFIL } from '../../data/facturacion_generadores.js';
import { huellaSha256 } from '../../domain/facturacion_carga.js';
import { crearRepositorioCortes } from '../../data/odt_afinia_cortes.js';
import { textoFechaDatos } from '../../domain/odt_afinia_indicadores.js';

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
/**
 * Las ODT que salen porque el inventario del generador de Aceite tiene su equipo en una zona sin UT (99 §244.9), en una
 * frase que dice que son PARTE de «en otras zonas». La misma función, copiada, en la pantalla y en el Excel (G-006).
 */
const textoFueraPorInventario = (xs, enOtras) => {
  const uno = xs.length === 1;
  const n = Math.max(Number(enOtras) || 0, xs.length);
  const inicio = n === xs.length ? (uno ? 'La ODT en otras zonas sale' : `Las ${n} ODT en otras zonas salen`)
    : `De las ${n} ODT en otras zonas, ${uno ? '1 sale' : xs.length + ' salen'}`;
  return inicio + ' por el inventario del generador de Aceite: ' +
    xs.map((x) => `ODT ${x.nro} · ${x.subestacion || 'sin subestación'} · ${x.matricula} (informe: Zona ${etiquetaZona(x.zonaOdt)}; inventario: Zona ${etiquetaZona(x.zonaInventario)})`).join('; ') +
    `. El informe de Afinia ${uno ? 'la pone' : 'las pone'} en una zona de la UT, pero el inventario tiene ${uno ? 'su equipo' : 'sus equipos'} en otra zona, donde la UT no factura; por eso no ${uno ? 'cuenta como pendiente' : 'cuentan como pendientes'}.`;
};
/** «<Departamento> · Zona <Zona>»: el departamento y la zona del acta con su etiqueta del esquema (solo presentación). */
const lugarActa = (departamento, zona) => etiquetaDepartamento(departamento) + (zona ? ' · Zona ' + etiquetaZona(zona) : '');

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
 * @param {object} [opciones]  repos inyectados (pruebas): {actas, generadores, cortes}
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
  const repoCortes = opciones.cortes || crearRepositorioCortes();

  const st = {
    actas: null, leyendoActas: true, errorActas: '', actasLeidasEn: null,
    fuentes: { leyendo: true, inventario: null, version: null, errorInventario: '', corte: null, leido: null, sinCorte: false, motivoCorte: '', errorCorte: '' },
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
    const texto = `¿Cambiar el estado de «${a.nombre}» de ${ETIQUETA_ESTADO[a.estado] || 'desconocido'} a ${ETIQUETA_ESTADO[c.estado]}? `
      + (anular
        ? 'Al anularla, esta acta DEJA DE CONTAR COMO FACTURADA: sus equipos vuelven a salir como pendientes (o como «facturadas a medias», si su otra acta del mismo servicio, CIDET o CDM, sigue vigente) y su total no suma en el mes. Nada se borra; el estado se puede volver a cambiar.'
        : (a.estado === 'anulada' ? 'El acta vuelve a contar como facturada. ' : '') + 'Nada se borra.');
    caja.appendChild(el('p', 'fac-confirmar', texto, { id: 'fa-conf-' + a.id, tabindex: '-1' }));
    const acc = el('div', 'fac-acciones');
    acc.append(
      el('button', 'btn btn--primary btn--sm', c.guardando ? 'Guardando…' : (anular ? 'Sí, anularla' : 'Sí, cambiar'), { type: 'button', 'data-fa': 'estado-si', 'data-id': a.id, disabled: c.guardando, 'aria-describedby': 'fa-conf-' + a.id }),
      el('button', 'btn btn--ghost btn--sm', 'No, volver', { type: 'button', 'data-fa': 'estado-no', 'data-id': a.id, disabled: c.guardando })
    );
    caja.appendChild(acc);
    return caja;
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
        el('p', 'fac-grupo-total', `${plural(g.actas.length - g.anuladas, 'acta', 'actas')} · total del mes ${formatoCOP(g.total)}` + (g.anuladas ? ` · ${g.anuladas === 1 ? '1 anulada (no suma)' : g.anuladas + ' anuladas (no suman)'}` : ''))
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
      st.hecho = `Listo: «${a.nombre}» quedó ${ETIQUETA_ESTADO[c.estado]}.` + (c.estado === 'anulada' ? ' Ya no cuenta como facturada.' : '');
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

  // ── B. Pendientes ──
  function pintarPendientes() {
    pintarExcel();
    panelPend.textContent = '';
    const f = st.fuentes;
    panelPend.appendChild(el('p', 'fac-nota', 'La UT CIDET-CDM se factura solo en ' + textoZonasUt() + '. Cada servicio se cobra en dos actas: la CIDET (análisis) y la CDM (toma de muestras). Una ODT cuenta como facturada si su equipo está en un acta CIDET y en un acta CDM registradas, no anuladas, cuyo servicio contiene la fecha de la ODT (la de ejecución; si no la trae, la prevista); si está en una sola de las dos, sale en «Facturadas a medias». Se calcula al abrir esta pestaña; no se guarda.'));
    if (f.leyendo || st.leyendoActas) { panelPend.appendChild(mensaje('', 'Leyendo el último corte de ODT, el inventario del generador de Aceite y las actas registradas…', 'status')); return; }
    const problemas = [];
    if (st.errorActas) problemas.push('Las actas registradas: ' + st.errorActas);
    if (f.errorInventario) problemas.push('El inventario del generador de Aceite: ' + f.errorInventario);
    if (f.errorCorte) problemas.push('El corte de ODT: ' + f.errorCorte);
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
      panelPend.appendChild(mensaje('aviso', 'Los datos del generador de Aceite (UT CIDET-CDM) todavía no están cargados en Facturación: cárguelos en la pestaña «Generadores» con el archivo original. Sin su inventario no se sabe qué equipo es cada ODT.', 'status'));
      return;
    }
    if (f.sinCorte) {
      panelPend.appendChild(mensaje('aviso', 'Todavía no hay un corte de ODT con ODT de la UT CIDET-CDM: guárdelo en Firma de ODT › Indicadores con el informe de Afinia y vuelva a esta pestaña.', 'status'));
      return;
    }
    if (f.motivoCorte) {
      panelPend.appendChild(fuentesTexto());
      panelPend.appendChild(mensaje('aviso', f.motivoCorte, 'status'));
      return;
    }
    const r = st.calculo;
    if (!r) return;
    panelPend.appendChild(fuentesTexto());
    const s = r.resumen;
    const cifras = el('ul', 'fac-cifras', null, { 'aria-label': 'Resumen de los pendientes' });
    const cifra = (n, que, extra, clase) => { const li = el('li', 'fac-cifra' + (clase ? ' fac-cifra--' + clase : '')); li.append(el('span', 'fac-cifra-n', String(n)), el('span', 'fac-cifra-que', que)); if (extra) li.appendChild(el('span', 'fac-cifra-extra', extra)); cifras.appendChild(li); };
    const segun = (n, uno, varios) => (n === 1 ? uno : varios);
    cifra(s.ejecutadasSinFacturar, segun(s.ejecutadasSinFacturar, 'ejecutada sin facturar', 'ejecutadas sin facturar'), s.valorEjecutadas != null ? 'valor estimado ' + formatoCOP(s.valorEjecutadas) : '', 'mal');
    cifra(s.aMedias, segun(s.aMedias, 'facturada a medias (le falta un acta)', 'facturadas a medias (les falta un acta)'), '', s.aMedias ? 'aviso' : '');
    cifra(s.sinEjecutar, 'sin ejecutar (GENERADA)', s.valorSinEjecutar != null && s.sinEjecutar ? 'valor estimado ' + formatoCOP(s.valorSinEjecutar) : '', 'aviso');
    cifra(s.sinReconocer, 'sin reconocer (revisar a mano)', '', s.sinReconocer ? 'aviso' : '');
    cifra(s.facturadas, segun(s.facturadas, 'facturada', 'facturadas'), '', 'ok');
    panelPend.appendChild(cifras);
    const notas = [`${plural(s.enZonas, 'ODT', 'ODT')} de la UT en esas zonas en el corte`];
    if (s.fueraDeZona) notas.push(`${s.fueraDeZona} en otras zonas (${segun(s.fueraDeZona, 'no se factura', 'no se facturan')} con la UT)`);
    for (const o of s.otrosEstados) notas.push(`${o.n} en estado ${o.estado} (${segun(o.n, 'no se factura', 'no se facturan')})`);
    if (s.tptsSinFacturar) notas.push(`${plural(s.tptsSinFacturar, 'TPT asociado', 'TPT asociados')} sin facturar en las ejecutadas`);
    if (s.tptsDeFacturadas) notas.push(`${plural(s.tptsDeFacturadas, 'TPT sin facturar', 'TPT sin facturar')} de trafos ya facturados (abajo)`);
    panelPend.appendChild(el('p', 'fac-nota', notas.join(' · ') + '.'));
    const porInventario = Array.isArray(s.fueraPorInventario) ? s.fueraPorInventario : [];
    if (porInventario.length) panelPend.appendChild(el('p', 'fac-nota', textoFueraPorInventario(porInventario, s.fueraDeZona)));
    if (s.sinCatalogo) panelPend.appendChild(mensaje('aviso', 'El catálogo del generador no trae todos los ítems del valor estimado (1, 2, 9, 10, 11 y 13): no se muestra el valor.', 'status'));
    else panelPend.appendChild(el('p', 'fac-nota', 'Valor ESTIMADO con el catálogo del contrato: por equipo, los ítems 1 y 2 (laboratorio), el 13 y dos veces el 9 y el 10 (por muestra), y el 11 una vez por subestación, departamento y mes. El valor real es el del acta.'));

    // Ejecutadas sin facturar, por departamento y mes del servicio.
    panelPend.appendChild(el('h3', 'fac-grupo-titulo', `Ejecutadas sin facturar (${s.ejecutadasSinFacturar})`));
    if (!r.bloques.length) panelPend.appendChild(mensaje('ok', 'No hay ODT ejecutadas sin facturar en el corte.', 'status'));
    for (const b of r.bloques) {
      const titulo = `${etiquetaDepartamento(b.departamento) || 'Sin departamento'} · ${b.mes ? textoPeriodo(b.mes) : 'sin fecha'}`;
      panelPend.appendChild(el('h4', 'fac-subtitulo', `${titulo} — ${plural(b.filas.length, 'ODT', 'ODT')}${b.valor != null ? ' · estimado ' + formatoCOP(b.valor) : ''}`));
      panelPend.appendChild(tabla('Ejecutadas sin facturar · ' + titulo, ['ODT', 'Fecha', 'Subestación', 'Matrícula', 'OT', 'TPT sin facturar', 'Nota'], b.filas.map(filaPendiente), COL_MATRICULA));
    }
    // A medias (1.ª revisión de 99 §244): ejecutadas que solo tienen una de sus dos actas (CIDET o CDM). A la vista.
    panelPend.appendChild(el('h3', 'fac-grupo-titulo', `Facturadas a medias (${s.aMedias})`));
    if (!r.aMedias.length) panelPend.appendChild(mensaje('', 'Ninguna ODT tiene solo una de sus dos actas (CIDET o CDM).', 'status'));
    else {
      panelPend.appendChild(el('p', 'fac-nota', 'Están en un acta CIDET o en un acta CDM, pero no en las dos: falta la otra (la nota dice cuál).'));
      panelPend.appendChild(tabla('Facturadas a medias', ['ODT', 'Fecha', 'Subestación', 'Matrícula', 'OT', 'TPT sin facturar', 'Nota'], r.aMedias.map(filaPendiente), COL_MATRICULA));
    }
    // TPT de trafos YA facturados que no están en las actas de ese servicio (2.ª revisión de 99 §244): a la vista, para
    // que un TPT quitado del acta por error no se pierda. No cuentan en las cifras de arriba (son ODT).
    panelPend.appendChild(el('h3', 'fac-grupo-titulo', `TPT sin facturar de trafos ya facturados (${s.tptsDeFacturadas})`));
    if (!r.tptsDeFacturadas.length) panelPend.appendChild(mensaje('', 'Todos los TPT de los trafos facturados están en el acta CIDET y en el acta CDM de su servicio.', 'status'));
    else {
      panelPend.appendChild(el('p', 'fac-nota', 'Su trafo está en un acta CIDET y en un acta CDM de su servicio, pero el TPT no está en las dos: revise si se quitó del acta por error.'));
      panelPend.appendChild(tabla('TPT sin facturar de trafos ya facturados', ['ODT del trafo', 'Fecha', 'Subestación', 'Trafo', 'TPT', 'OT', 'Nota'],
        r.tptsDeFacturadas.map((x) => [x.nro, fechaFila(x), x.subestacion, x.trafo, x.matricula, x.ot, x.nota]), { 3: 'fac-matricula', 4: 'fac-matricula', 6: 'fac-nota-col' }));
    }
    panelPend.appendChild(el('h3', 'fac-grupo-titulo', `Sin ejecutar (${s.sinEjecutar})`));
    if (!r.sinEjecutar.length) panelPend.appendChild(mensaje('', 'No hay ODT de la UT sin ejecutar en el corte.', 'status'));
    else panelPend.appendChild(tabla('Sin ejecutar', ['ODT', 'Fecha', 'Subestación', 'Matrícula', 'OT', 'TPT sin facturar', 'Nota'], r.sinEjecutar.map(filaPendiente), COL_MATRICULA));
    panelPend.appendChild(el('h3', 'fac-grupo-titulo', `Sin reconocer (${s.sinReconocer})`));
    if (!r.sinReconocer.length) panelPend.appendChild(mensaje('', 'Todas las ODT se reconocieron con el inventario del generador.', 'status'));
    else panelPend.appendChild(tabla('Sin reconocer', ['ODT', 'Fecha', 'Estado', 'Zona', 'Subestación (ODT)', 'Equipo (texto de la ODT)', 'Nota'], r.sinReconocer.map((x) => [x.nro, fechaFila(x), x.estado, etiquetaZona(x.zona), x.subestacionOdt, x.equipoOdt, x.nota]), { 6: 'fac-nota-col' }));
    // Las facturadas por su fecha PREVISTA (la ejecución es anterior al servicio del acta) van A LA VISTA, con su nota.
    const porPrevista = r.facturadas.filter((x) => x.porPrevista);
    if (porPrevista.length) {
      panelPend.appendChild(el('h3', 'fac-grupo-titulo', `Facturadas por su fecha prevista: revíselas (${porPrevista.length})`));
      panelPend.appendChild(tabla('Facturadas por su fecha prevista', ['ODT', 'Fecha', 'Departamento', 'Matrícula', 'Nota'], porPrevista.map((x) => [x.nro, fechaFila(x), etiquetaDepartamento(x.departamento), x.matricula, x.nota]), COL_MATRICULA));
    }
    const det = el('details', 'fac-detalles');
    det.appendChild(el('summary', null, `Facturadas (${s.facturadas}), para control`));
    if (r.facturadas.length) det.appendChild(tabla('Facturadas', ['ODT', 'Fecha', 'Departamento', 'Matrícula', 'Facturada en'], r.facturadas.map((x) => [x.nro, fechaFila(x), etiquetaDepartamento(x.departamento), x.matricula, x.nota.replace(/^Facturada en: /, '')]), COL_MATRICULA));
    else det.appendChild(mensaje('', 'Ninguna ODT del corte está en un acta CIDET y en un acta CDM registradas.'));
    panelPend.appendChild(det);
  }
  const fechaFila = (x) => (x.fecha ? fechaDMA(x.fecha) + (x.deEjecucion ? '' : ' (prevista)') : 'sin fecha');
  /** La columna de la matrícula (la 4.ª) no parte línea: partida en el guion se leía como dos datos (2.ª revisión). */
  const COL_MATRICULA = { 3: 'fac-matricula', 6: 'fac-nota-col' };   // la Nota con ancho mínimo: a 320 px no queda en 108 px
  /**
   * Los TPT sin facturar de una fila (cada matrícula sin partir línea); el que tiene una sola de sus actas dice cuál le
   * falta. Sin TPT: '' (la tabla escribe «—»).
   */
  const celdaTpts = (x) => {
    if (!x.tpts.length) return '';
    const caja = el('span');
    x.tpts.forEach((m, i) => {
      if (i) caja.append(', ');
      caja.appendChild(el('span', 'fac-matricula', m));
      const am = (x.tptsAMedias || []).find((t) => t.matricula === m);
      if (am) caja.append(` (falta el acta ${am.falta.join(' y el acta ')})`);
    });
    return caja;
  };
  const filaPendiente = (x) => [x.nro, fechaFila(x), x.subestacion, x.matricula + (x.tipoEquipo === 'tpt' ? ' (TPT)' : ''), x.ot, celdaTpts(x), x.nota];

  function fuentesTexto() {
    const f = st.fuentes;
    const c = f.corte || {};
    const partes = [];
    if (f.corte) partes.push(`Datos de ODT del ${textoFechaDatos(c)} (corte guardado ${porQuien(c.creadoPor, c.creadoEnMs)})`);
    if (st.actasLeidasEn) partes.push(`actas registradas leídas el ${fechaHora(st.actasLeidasEn)} (${plural((st.actas || []).filter((a) => a.estado !== 'anulada').length, 'vigente', 'vigentes')})`);
    if (f.inventario) partes.push(`inventario del generador de Aceite: versión ${f.version}`);
    return el('p', 'fac-fuentes', partes.join(' · ') + '.');
  }

  function recalcular() {
    const f = st.fuentes;
    st.calculo = null; st.calculoDe = null;
    if (!f.leyendo && !st.leyendoActas && !st.errorActas && !f.errorInventario && !f.errorCorte && f.inventario && f.leido && !f.motivoCorte) {
      st.calculo = calcularPendientes({ odts: f.leido.odts, inventario: f.inventario, actas: st.actas });
      st.calculoDe = st.actas;     // el Excel solo sale si los pendientes son de ESTA lista de actas
    }
    pintarPendientes();
  }

  // ── A. Descargar Excel (99 §244.8) ──
  /** Por qué el botón no está activo ('' si lo está). */
  function motivoExcel() {
    const f = st.fuentes;
    if (st.leyendoActas || f.leyendo) return 'El botón «Descargar Excel» se activa cuando terminen de leerse las actas y los datos de los pendientes.';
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
    excelNota.textContent = motivo || 'Descargar Excel: qué se facturó en cada mes (actas y equipos) y qué está pendiente por facturar, con los mismos datos de esta pestaña.';
    // El mensaje se vuelve a pintar solo si cambió (un aviso con role=alert repintado se volvería a leer en voz alta).
    const clave = (st.excel.error ? 'e:' : 'o:') + st.excel.mensaje;
    if (clave === excelPintado) return;
    excelPintado = clave;
    excelEstado.textContent = '';
    if (st.excel.mensaje) excelEstado.appendChild(st.excel.error ? mensaje('error', st.excel.mensaje, 'alert') : mensaje('ok', st.excel.mensaje, 'status'));
  }
  /** Las fuentes como las dice la pantalla (fuentesTexto), para la hoja «Resumen». */
  const fuentesExcel = () => {
    const f = st.fuentes;
    const c = f.corte || null;
    return {
      datosOdt: c ? textoFechaDatos(c) : '', corteGuardadoEnMs: c ? c.creadoEnMs : null, corteGuardadoPor: c && c.creadoPor ? c.creadoPor.nombre : '',
      actasLeidasEnMs: st.actasLeidasEn, versionInventario: f.version
    };
  };
  async function descargarExcel() {
    if (st.excel.trabajando || motivoExcel()) return;
    // Una foto de lo que muestra la pestaña AHORA (si alguien pulsa «Volver a leer» mientras tanto, no se mezcla).
    const foto = { actas: st.actas, calculo: st.calculo, inventario: st.fuentes.inventario, fuentes: fuentesExcel() };
    st.excel = { trabajando: true, mensaje: '', error: false };
    pintarExcel();
    anunciar('Preparando el Excel…');
    let modulo = null;
    try {
      modulo = await import('./actas_excel.js');
      if (typeof modulo.descargarExcelActas !== 'function') throw new Error('incompleto');
    } catch (_) {
      modulo = null;
      st.excel = { trabajando: false, mensaje: 'No se pudo cargar lo necesario para armar el Excel y no se descargó nada. Recargue la página y vuelva a intentarlo.', error: true };
    }
    if (modulo) {
      try {
        const r = await modulo.descargarExcelActas(foto);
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
      st.actas = r.actas; st.actasLeidasEn = r.leidoEnMs;
    } catch (e) {
      st.actas = null; st.errorActas = (e && e.message) || 'No se pudieron leer las actas registradas.';
    }
    st.leyendoActas = false;
    revisarCarga();
    pintarLista(); pintarCarga();
  }

  async function leerFuentes() {
    const f = { leyendo: true, inventario: null, version: null, errorInventario: '', corte: null, leido: null, sinCorte: false, motivoCorte: '', errorCorte: '' };
    st.fuentes = f;
    pintarPendientes();
    const inventario = (async () => {
      try {
        const v = await repoGen.leer(GENERADOR_ACTAS);
        if (!v) return;
        if (await huellaSha256(v.datos) !== v.huella) { f.errorInventario = 'los datos guardados no coinciden con su huella: vuelva a cargarlos en la pestaña «Generadores».'; return; }
        const datos = JSON.parse(v.datos);
        delete datos.__extra;
        f.inventario = datos; f.version = v.version;
      } catch (e) { f.errorInventario = (e && e.message) || 'no se pudo leer.'; }
    })();
    const corte = (async () => {
      try {
        const { cortes } = await repoCortes.listar();
        const c = elegirCorteUt(cortes);
        if (!c) { f.sinCorte = true; return; }
        const leido = await repoCortes.leer(c.id);
        f.corte = leido.corte;
        const rev = revisarCorte(leido);
        if (!rev.ok) { f.motivoCorte = rev.motivo; return; }
        f.leido = leido;
      } catch (e) { f.errorCorte = (e && e.message) || 'no se pudo leer.'; }
    })();
    await Promise.all([inventario, corte]);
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

