// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — FACTURACIÓN · pestaña «Actas por mes» de pages/facturacion.html (99 §245)
// ──────────────────────────────────────────────────────────────────────────────
// Pedido del Ingeniero (99 §245): «necesito que las actas de conciliación que se generen en cada aliado estratégico se
// almacenen por mes en el módulo de producción». Esta pestaña las muestra por MES DEL SERVICIO (decisión suya), el más
// reciente primero, con todos los aliados: APPLUS, CDM G1, TYS G2, TYS G3, Mototransportamos, PLS-RCO, COMULSA (de
// facturacion_actas_aliados, forma v2) y la UT CIDET-CDM (de facturacion_actas, forma v1 de 99 §244: aquí SOLO se
// consulta; se registra y se le cambia el estado en su pestaña, para no dejar dos vistas con datos distintos).
//   · Cada mes: una fila por aliado con lo FACTURADO (Enviadas y Aprobadas), lo PREPARADO sin enviar, cuántas anuladas
//     (no suman) y los «posibles duplicados». Los pesos con centavos solo si los hay (PLS-RCO).
//   · Cada acta: aliado, tipo o detalle, nombre, servicio, total, estado, de dónde vino (Generada en SGM, Subida a mano o
//     Registrada (UT)), «reemplaza a / reemplazada por» y la marca «posible duplicado». Botones: «Ver equipos» (con el
//     subtotal de la regla de cada aliado), «Abrir Word» y «Abrir Excel» (las partes unidas y comprobadas con su huella
//     SHA-256), «Cambiar estado» (en dos pasos) y «Reemplazar por otra versión» (p. ej. la firmada).
//   · Arriba: «Subir actas» (las hechas fuera de SGM y las de COMULSA, que no tiene generador; el módulo NUEVO
//     ui/facturacion/actas_subida.js se carga con import() al pulsarlo), «Actualizar» y «Meses anteriores».
//   · Lee una ventana de meses (los últimos 6, de a 200 por página); «Meses anteriores» la amplía. Si una lectura falla,
//     lo dice y NO pinta «no hay actas» (no lo sabe).
// Solo ADMINISTRADORES con perfil (la regla de Firestore lo vuelve a exigir): a los demás, un aviso y NADA de datos (ni
// siquiera se consulta la base). La página la monta por import() la PRIMERA vez que se abre la pestaña y, las
// siguientes, vuelve a leer (refrescar). Todo el texto de la base o de los archivos se pinta con textContent (nunca como
// HTML). Archivo NUEVO (G-006): de los ya publicados solo importa por nombre lo que ya exportaban.
// ══════════════════════════════════════════════════════════════════════════════

import { GENERADOR_ACTAS, ESTADOS_ACTA, ETIQUETA_ESTADO, MIME_ACTA, fechaDMA } from '../../domain/facturacion_actas.js';
import {
  ALIADOS_ACTAS, ETIQUETA_ORIGEN, ESTADOS_FACTURADOS, agruparPorMes, vistaActa, formatoPesos, textoMes, sumarMeses, subtotalCentavosEquipo,
  textoServicio, etiquetaAliado
} from '../../domain/facturacion_actas_aliados.js';
import { etiquetaDepartamento } from '../../domain/facturacion_zonas_ut.js';
import { crearRepositorioAliados } from '../../data/facturacion_actas_aliados.js';
import { crearRepositorioActas } from '../../data/facturacion_actas.js';
import { MSG_SOLO_ADMIN, MSG_SIN_PERFIL } from '../../data/facturacion_generadores.js';
import { MODO_CAPTURA } from './captura_actas.js';

/** Cuántos meses se ven al abrir (el actual y los 5 anteriores, más el siguiente) y cuántos suma «Meses anteriores». */
export const MESES_VENTANA = 6;

// ── Ayudas puras ───────────────────────────────────────────────────────────────────────────────────────────────
const FECHA = typeof Intl !== 'undefined'
  ? new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
  : null;
const DIA = typeof Intl !== 'undefined' ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }) : null;
/** Hoy en Colombia, 'aaaa-mm-dd'. */
const hoyIso = (ms = Date.now()) => (DIA ? DIA.format(new Date(ms)) : new Date(ms).toISOString().slice(0, 10));
/** «dd/mm/aaaa, hh:mm» (hora de Colombia), o '' sin fecha. */
const fechaHora = (ms) => (typeof ms === 'number' && Number.isFinite(ms) && FECHA ? FECHA.format(new Date(ms)) : '');
/** La ventana de meses del servicio que se ve al abrir: {desde, hasta} ('aaaa-mm'). */
export function ventanaInicial(hoy) {
  const p = String(hoy || '').slice(0, 7);
  return { desde: sumarMeses(p, -(MESES_VENTANA - 1)), hasta: sumarMeses(p, 1) };
}
/** Pesos con el signo pegado a la cifra (espacio que no parte línea). */
const pesos = (c) => formatoPesos(c).replace('$ ', '$\u00a0');
const plural = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios);
const TIPO_TEXTO = { BRIGADA: 'Brigada', PRUEBAS: 'Pruebas', CIDET: 'CIDET', CDM: 'CDM', ACTA: '' };
/** «Brigada · Ingeniero suministrado», «CIDET · análisis de aceite»… (lo que distingue el acta dentro del aliado). */
const textoTipo = (a) => {
  if (!a) return '';
  if (a.coleccion === 'ut') return a.detalle || a.tipo;
  return [TIPO_TEXTO[a.tipo] ?? a.tipo, a.detalle].filter(Boolean).join(' · ');
};
/** «por <nombre> · <fecha>» de un {uid, nombre} y una hora en ms. */
function porQuien(p, ms) {
  const nombre = p && typeof p.nombre === 'string' && p.nombre.trim() ? p.nombre.trim() : 'un administrador';
  const cuando = fechaHora(ms);
  return 'por ' + nombre + (cuando ? ' · ' + cuando : '');
}
/** Una fila de la cabecera del mes: «facturado $ X · preparado sin enviar $ Y · n anuladas · k posibles duplicados». */
export function textoSumas(g) {
  return 'facturado ' + pesos(g.facturado) + ' · preparado sin enviar ' + pesos(g.preparado)
    + (g.anuladas ? ' · ' + (g.anuladas === 1 ? '1 anulada (no suma)' : g.anuladas + ' anuladas (no suman)') : '')
    + (g.posiblesDuplicados ? ' · ' + plural(g.posiblesDuplicados, 'posible duplicado', 'posibles duplicados') : '');
}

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
function lista(filas) {
  const dl = el('dl', 'fac-dl');
  for (const [dt, dd] of filas) if (dd != null && dd !== '') dl.append(el('dt', null, dt), el('dd', null, dd));
  return dl;
}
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
 * Monta la pestaña en `raiz`. Devuelve {refrescar} (vuelve a leer; la página lo llama cada vez que se muestra).
 * @param {HTMLElement} raiz
 * @param {object} [opciones]  para las pruebas: {aliados, ut} (repositorios) y hoy ('aaaa-mm-dd')
 */
export async function montarActasPorMes(raiz, opciones = {}) {
  const sesion = await esperarSesion();
  raiz.textContent = '';
  const rol = sesion ? String(sesion.role || (sesion.profile && sesion.profile.rol) || '') : '';
  if (!sesion || rol !== 'admin') {
    raiz.appendChild(el('p', 'fac-mensaje fac-mensaje--bloqueo', MSG_SOLO_ADMIN + ' Si necesita ver las actas, pídaselas a un administrador.', { role: 'status' }));
    return { refrescar() {} };
  }
  if (sesion.profile && sesion.profile.legacy) {
    raiz.appendChild(el('p', 'fac-mensaje fac-mensaje--bloqueo', MSG_SIN_PERFIL, { role: 'status' }));
    return { refrescar() {} };
  }

  const repoAli = opciones.aliados || crearRepositorioAliados();
  const repoUt = opciones.ut || crearRepositorioActas();
  const hoy = opciones.hoy || hoyIso();
  const st = {
    ...ventanaInicial(hoy), filtro: 'todos',
    aliados: null, ut: null, errorAliados: '', errorUt: '', leyendo: false, leidoEn: null,
    abiertas: new Set(), cambio: null, trabajando: '', errores: {}, hecho: ''
  };

  // ── Esqueleto ──
  const vivo = el('p', 'fac-vivo', '', { role: 'status', 'aria-live': 'polite' });
  const sec = el('section', 'fac-seccion', null, { 'aria-labelledby': 'amTitulo' });
  sec.appendChild(el('h2', 'fac-seccion-titulo', 'Actas por mes · todos los aliados', { id: 'amTitulo', tabindex: '-1' }));
  // Lo que dice depende del modo de la captura (1.ª revisión de 99 §245): en SIMULACRO no se guarda nada solo.
  const comoLlegan = MODO_CAPTURA === 'guardar'
    ? 'Las de APPLUS, CDM G1, TYS G2, TYS G3, Mototransportamos y PLS-RCO se guardan solas al pulsar «Generar» en su generador (el recuadro de '
      + 'abajo a la derecha del generador dice si se están guardando) o a mano con «Subir actas», como las de COMULSA. Las de la UT CIDET-CDM '
      + 'que se generen en SGM también se guardan solas, en su pestaña.'
    : 'Por ahora, al pulsar «Generar» en un generador las actas NO se guardan solas: está en SIMULACRO (el recuadro de abajo a la derecha del '
      + 'generador muestra qué guardaría). Súbalas con «Subir actas», como las de COMULSA.';
  sec.appendChild(el('p', 'fac-nota', 'Las actas de conciliación de cada aliado, en el MES DEL SERVICIO. ' + comoLlegan + ' Las de la UT CIDET-CDM se ven '
    + 'aquí; se registran y se les cambia el estado en su pestaña. Nada se borra: anular es un estado. Solo las ven los administradores.'));
  const acc = el('div', 'fac-acciones');
  const btnSubir = el('button', 'btn btn--primary btn--sm', 'Subir actas', { type: 'button', 'data-am': 'subir' });
  acc.append(
    btnSubir,
    el('button', 'btn btn--ghost btn--sm', 'Actualizar', { type: 'button', 'data-am': 'releer' }),
    el('button', 'btn btn--ghost btn--sm', 'Meses anteriores', { type: 'button', 'data-am': 'anteriores' })
  );
  sec.appendChild(acc);
  const campo = el('div', 'fac-campo');
  campo.appendChild(el('label', null, 'Aliado', { for: 'amFiltro' }));
  const filtro = el('select', 'fac-select', null, { id: 'amFiltro', 'data-am-campo': 'filtro' });
  filtro.appendChild(el('option', null, 'Todos', { value: 'todos' }));
  for (const a of ALIADOS_ACTAS) filtro.appendChild(el('option', null, a.etiqueta, { value: a.id }));
  campo.appendChild(filtro);
  sec.appendChild(campo);
  const panelSubida = el('div', 'fac-carga');
  const panelLista = el('div', 'fac-actas-lista');
  sec.append(panelSubida, panelLista);
  raiz.append(vivo, sec);

  const anunciar = (t) => { vivo.textContent = ''; setTimeout(() => { vivo.textContent = t; }, 30); };
  const enfocar = (nodo, subir) => {
    if (!nodo) return;
    setTimeout(() => {
      try { if (subir) nodo.scrollIntoView({ block: 'start' }); nodo.focus(subir ? { preventScroll: true } : undefined); } catch (_) { /* nada */ }
    }, 0);
  };
  const buscar = (sel) => raiz.querySelector(sel);
  const todas = () => [...(st.aliados || []), ...(st.ut || [])];
  const actaPorId = (id) => todas().find((a) => a.id === id) || null;
  const enVentana = (a) => a.periodo >= st.desde && a.periodo <= st.hasta;

  // ── Una acta ──
  function tarjeta(a, dup) {
    const anulada = a.estado === 'anulada';
    const art = el('article', 'fac-acta' + (anulada ? ' fac-acta--anulada' : ''), null, { 'aria-labelledby': 'am-t-' + a.id });
    const cab = el('div', 'fac-acta-cabeza');
    cab.append(el('h4', 'fac-acta-titulo', a.nombre || '(sin nombre)', { id: 'am-t-' + a.id }),
      el('span', 'fac-chip fac-chip--' + (ESTADOS_ACTA.includes(a.estado) ? a.estado : 'otro'), ETIQUETA_ESTADO[a.estado] || 'Estado desconocido', { id: 'am-e-' + a.id }));
    art.appendChild(cab);
    const reemplazada = (st.aliados || []).find((x) => x.reemplazaA && x.reemplazaA === a.id);
    const anterior = a.reemplazaA ? actaPorId(a.reemplazaA) : null;
    const nEq = Array.isArray(a.equipos) ? a.equipos.length : 0;
    art.appendChild(lista([
      ['Aliado', etiquetaAliado(a.generador) + (textoTipo(a) ? ' · ' + textoTipo(a) : '')],
      ['Departamento', a.coleccion === 'ut' && a.departamento ? etiquetaDepartamento(a.departamento) : ''],
      ['Servicio', textoServicio(a)],
      ['Fecha del acta', fechaDMA(a.fechaActa)],
      ['Equipos', nEq ? String(nEq) : 'sin lista de equipos'],
      ['Total', pesos(a.totalCentavos) + (anulada ? ' (anulada: no cuenta)' : '')],
      ['Origen', ETIQUETA_ORIGEN[a.origen] || a.origen],
      ['Reemplaza a', a.reemplazaA ? (anterior ? '«' + anterior.nombre + '»' : 'otra acta (de un mes que no se está viendo)') : ''],
      ['Reemplazada por', reemplazada ? '«' + reemplazada.nombre + '»' : ''],
      ['Guardada', porQuien(a.cargadoPor, a.cargadoEnMs)],
      ['Último cambio de estado', a.estadoEnMs && a.estadoEnMs !== a.cargadoEnMs ? porQuien(a.estadoPor, a.estadoEnMs) : '']
    ]));
    if (dup && !anulada) art.appendChild(mensaje('aviso', 'Posible duplicado: hay otra acta vigente de ' + etiquetaAliado(a.generador) + ' con equipos y servicio que se cruzan (o del mismo mes y el mismo total, sin lista de equipos). Revíselas: si una sobra, anúlela.', 'note'));
    if (a.soloConsulta) art.appendChild(el('p', 'fac-nota', 'Es de la UT CIDET-CDM: su estado se cambia en la pestaña «Actas y pendientes · UT CIDET-CDM».'));
    const de = 'del acta ' + a.nombre;
    const ocupado = !!st.trabajando || !!(st.cambio && st.cambio.guardando);
    const abierta = st.abiertas.has(a.id);
    const botones = el('div', 'fac-acciones');
    botones.append(
      boton('btn btn--ghost btn--sm', abierta ? 'Ocultar equipos' : 'Ver equipos', de, { 'data-am': 'ver', 'data-id': a.id, 'aria-expanded': abierta ? 'true' : 'false', 'aria-controls': 'am-eq-' + a.id }),
      boton('btn btn--ghost btn--sm', st.trabajando === a.id + ':docx' ? 'Preparando…' : 'Abrir Word', de, { 'data-am': 'abrir', 'data-id': a.id, 'data-tipo': 'docx', disabled: ocupado })
    );
    if (a.archivos && a.archivos.xlsx) botones.appendChild(boton('btn btn--ghost btn--sm', st.trabajando === a.id + ':xlsx' ? 'Preparando…' : 'Abrir Excel', de, { 'data-am': 'abrir', 'data-id': a.id, 'data-tipo': 'xlsx', disabled: ocupado }));
    if (!a.soloConsulta) {
      botones.appendChild(boton('btn btn--ghost btn--sm', 'Cambiar estado', de, { 'data-am': 'estado', 'data-id': a.id, disabled: ocupado, 'aria-describedby': 'am-e-' + a.id }));
      if (!anulada) botones.appendChild(boton('btn btn--ghost btn--sm', 'Reemplazar por otra versión', de, { 'data-am': 'reemplazar', 'data-id': a.id, disabled: ocupado }));
    }
    art.appendChild(botones);
    if (st.errores[a.id]) art.appendChild(mensaje('error', st.errores[a.id], 'alert'));
    if (st.cambio && st.cambio.id === a.id) art.appendChild(panelCambio(a));
    const eq = el('div', 'fac-acta-equipos', null, { id: 'am-eq-' + a.id, hidden: !abierta });
    if (abierta) {
      if (!nEq) eq.appendChild(mensaje('', 'Esta acta se subió sin lista de equipos.'));
      else {
        eq.appendChild(tabla('Equipos del acta ' + a.nombre, ['Matrícula', 'OT', 'Ítems (cantidad × precio)', 'Subtotal'], a.equipos.map((e) => {
          const items = Array.isArray(e.items) ? e.items : [];
          if (!items.length) return [e.matricula, e.ot, 'sin ítems (subida a mano)', ''];
          const ul = el('ul', 'fac-items');
          for (const i of items) ul.appendChild(el('li', null, `Ítem ${i.id}: ${String(i.cantidad).replace('.', ',')} × ${formatoPesos(Math.round(Number(i.precio) * 100))}`));
          const sub = subtotalCentavosEquipo(a.generador, e);
          return [e.matricula, e.ot, ul, sub == null ? '' : pesos(sub)];
        }), { 0: 'fac-matricula' }));
      }
    }
    art.appendChild(eq);
    return art;
  }

  function panelCambio(a) {
    const c = st.cambio;
    const caja = el('div', 'fac-cambio');
    if (!c.confirmar) {
      const id = 'am-sel-' + a.id;
      const fila = el('div', 'fac-campo');
      fila.appendChild(el('label', null, 'Nuevo estado', { for: id }));
      const sel = el('select', 'fac-select', null, { id });
      for (const e of ESTADOS_ACTA) if (e !== a.estado) sel.appendChild(el('option', null, ETIQUETA_ESTADO[e], { value: e, selected: e === c.estado }));
      fila.appendChild(sel);
      caja.appendChild(fila);
      const b = el('div', 'fac-acciones');
      b.append(
        el('button', 'btn btn--primary btn--sm', 'Cambiar', { type: 'button', 'data-am': 'estado-pedir', 'data-id': a.id }),
        el('button', 'btn btn--ghost btn--sm', 'Cancelar', { type: 'button', 'data-am': 'estado-no', 'data-id': a.id })
      );
      caja.appendChild(b);
      return caja;
    }
    const anular = c.estado === 'anulada';
    const cuenta = ESTADOS_FACTURADOS.includes(c.estado);
    const contaba = ESTADOS_FACTURADOS.includes(a.estado);
    const texto = `¿Cambiar el estado de «${a.nombre}» de ${ETIQUETA_ESTADO[a.estado] || 'desconocido'} a ${ETIQUETA_ESTADO[c.estado]}? `
      + (anular
        ? 'Al anularla, esta acta DEJA DE CONTAR en lo facturado o preparado de su mes. Nada se borra; el estado se puede volver a cambiar.'
        : (a.estado === 'anulada' ? 'El acta vuelve a contar en su mes. ' : '')
          + (cuenta && !contaba ? 'Con este estado cuenta como FACTURADA en su mes. ' : '')
          + (!cuenta && contaba ? 'Con este estado ya NO cuenta como facturada: pasa a lo preparado sin enviar. ' : '')
          + 'Nada se borra.');
    caja.appendChild(el('p', 'fac-confirmar', texto, { id: 'am-conf-' + a.id, tabindex: '-1' }));
    const b = el('div', 'fac-acciones');
    b.append(
      el('button', 'btn btn--primary btn--sm', c.guardando ? 'Guardando…' : (anular ? 'Sí, anularla' : 'Sí, cambiar'), { type: 'button', 'data-am': 'estado-si', 'data-id': a.id, disabled: c.guardando, 'aria-describedby': 'am-conf-' + a.id }),
      el('button', 'btn btn--ghost btn--sm', 'No, volver', { type: 'button', 'data-am': 'estado-no', 'data-id': a.id, disabled: c.guardando })
    );
    caja.appendChild(b);
    return caja;
  }

  // ── La lista, por mes ──
  function pintarLista() {
    panelLista.textContent = '';
    if (st.hecho) panelLista.appendChild(mensaje('ok', st.hecho, 'status'));
    const ventana = 'Meses del servicio: de ' + textoMes(st.desde) + ' a ' + textoMes(st.hasta) + '.';
    if (st.leyendo && !st.aliados && !st.ut) { panelLista.appendChild(mensaje('', 'Leyendo las actas…', 'status')); return; }
    if (st.errorAliados) {
      panelLista.appendChild(mensaje('error', 'No se pudieron leer las actas de los aliados: ' + st.errorAliados + ' Mientras no se lean, no se sabe qué actas hay.', 'alert'));
    }
    if (st.errorUt) panelLista.appendChild(mensaje('error', 'No se pudieron leer las actas de la UT CIDET-CDM: ' + st.errorUt, 'alert'));
    if (st.errorAliados || st.errorUt) {
      const b = el('div', 'fac-acciones');
      b.appendChild(el('button', 'btn btn--primary btn--sm', 'Reintentar', { type: 'button', 'data-am': 'releer' }));
      panelLista.appendChild(b);
    }
    if (!st.aliados && !st.ut) return;
    panelLista.appendChild(el('p', 'fac-fuentes', ventana + (st.leidoEn ? ' Leídas el ' + fechaHora(st.leidoEn) + '.' : '') + (st.leyendo ? ' Actualizando…' : '')));
    const vistas = todas().filter(enVentana).filter((a) => st.filtro === 'todos' || a.generador === st.filtro);
    if (!vistas.length) {
      const parcial = st.errorAliados || st.errorUt;
      panelLista.appendChild(mensaje('', parcial
        ? 'En lo que sí se pudo leer no hay actas de estos meses.'
        : 'No hay actas ' + (st.filtro === 'todos' ? '' : 'de ' + etiquetaAliado(st.filtro) + ' ') + 'en estos meses. Pulse «Meses anteriores» para ver más atrás, o «Subir actas».', 'status'));
      return;
    }
    for (const m of agruparPorMes(vistas)) {
      const idm = 'am-g-' + (m.periodo || 'sin');
      const grupo = el('section', 'fac-grupo', null, { 'aria-labelledby': idm });
      const cab = el('div', 'fac-grupo-cabeza');
      cab.append(el('h3', 'fac-grupo-titulo', m.mes, { id: idm }),
        el('p', 'fac-grupo-total', `${plural(m.actas.length - m.anuladas, 'acta', 'actas')} · ` + textoSumas({ ...m, posiblesDuplicados: m.posiblesDuplicados.length })));
      grupo.appendChild(cab);
      const ul = el('ul', 'fac-resumen', null, { 'aria-label': 'Por aliado · ' + m.mes });
      for (const g of m.aliados) {
        const li = el('li');
        li.append(el('span', 'fac-resumen-que', g.etiqueta), el('span', 'fac-motivo', textoSumas(g)));
        ul.appendChild(li);
      }
      grupo.appendChild(ul);
      const dup = new Set(m.posiblesDuplicados);
      const cont = el('div', 'fac-actas');
      for (const g of m.aliados) for (const a of g.actas) cont.appendChild(tarjeta(a, dup.has(a.id)));
      grupo.appendChild(cont);
      panelLista.appendChild(grupo);
    }
  }

  // ── Lecturas ── (si ya se está leyendo, se vuelve a leer al terminar: lo recién guardado no se queda afuera)
  let otraVez = false;
  async function recargar() {
    if (st.leyendo) { otraVez = true; return; }
    st.leyendo = true; st.errorAliados = ''; st.errorUt = '';
    pintarLista();
    const [ra, ru] = await Promise.allSettled([repoAli.listarMeses({ desde: st.desde, hasta: st.hasta }), repoUt.listar()]);
    if (ra.status === 'fulfilled') st.aliados = ra.value.actas;
    else { st.aliados = null; st.errorAliados = (ra.reason && ra.reason.message) || 'error desconocido.'; }
    if (ru.status === 'fulfilled') st.ut = ru.value.actas.filter((a) => a && a.generador === GENERADOR_ACTAS).map((a) => vistaActa(a)).filter(Boolean);
    else { st.ut = null; st.errorUt = (ru.reason && ru.reason.message) || 'error desconocido.'; }
    st.leidoEn = Date.now();
    st.leyendo = false;
    pintarLista();
    if (otraVez) { otraVez = false; await recargar(); }
  }

  // ── Abrir un archivo y cambiar el estado ──
  async function entregar(a, tipo) {
    st.trabajando = a.id + ':' + tipo; delete st.errores[a.id];
    pintarLista();
    try {
      const bytes = await repoAli.leerArchivo(a, tipo);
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
    enfocar(buscar(`[data-am="abrir"][data-id="${a.id}"][data-tipo="${tipo}"]`));
  }
  async function cambiarEstado(a) {
    const c = st.cambio;
    if (!c || c.guardando) return;
    c.guardando = true; delete st.errores[a.id];
    pintarLista();
    try {
      await repoAli.cambiarEstado(a, c.estado);
      st.hecho = `Listo: «${a.nombre}» quedó ${ETIQUETA_ESTADO[c.estado]}.` + (c.estado === 'anulada' ? ' Ya no cuenta en lo facturado ni en lo preparado de su mes.' : '');
      anunciar(st.hecho);
    } catch (e) {
      st.errores[a.id] = (e && e.message) || 'No se pudo cambiar el estado.';
      anunciar('No se pudo cambiar el estado.');
    }
    // La base pudo guardar el cambio aunque la respuesta fallara: se relee siempre.
    st.cambio = null;
    await recargar();
    enfocar(buscar(`[data-am="estado"][data-id="${a.id}"]`));
  }

  // ── Subir actas / reemplazar por otra versión (módulo NUEVO, por import() al pulsar) ──
  async function abrirSubida(reemplazar) {
    st.hecho = '';
    pintarLista();
    panelSubida.textContent = '';
    panelSubida.appendChild(mensaje('', 'Abriendo la subida de actas…', 'status'));
    let modulo = null;
    try {
      modulo = await import('./actas_subida.js');
      if (typeof modulo.abrirSubida !== 'function') throw new Error('incompleto');
    } catch (_) {
      // Sin «recargue»: recargar Facturación cierra el generador abierto (1.ª revisión de 99 §245).
      panelSubida.replaceChildren(mensaje('error', 'No se pudo cargar la subida de actas y no se subió nada. Vuelva a pulsar «Subir actas» en un momento; '
        + 'si sigue igual, cierre el generador que tenga abierto (lo que ya descargó queda en su carpeta) y vuelva a entrar a Facturación.', 'alert'));
      return;
    }
    panelSubida.textContent = '';
    modulo.abrirSubida(panelSubida, {
      repo: repoAli, reemplazar, hoy,
      alCerrar: () => { panelSubida.textContent = ''; enfocar(btnSubir); },
      alGuardar: async (texto) => { st.hecho = texto; anunciar(texto); await recargar(); enfocar(buscar('#amTitulo'), true); }
    });
  }

  // ── Eventos (un solo escuchador delegado; nombres data-am propios) ──
  raiz.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b || !raiz.contains(b) || !b.dataset.am) return undefined;
    const que = b.dataset.am;
    const a = b.dataset.id ? actaPorId(b.dataset.id) : null;
    if (que === 'subir') return abrirSubida(null);
    if (que === 'releer') { st.hecho = ''; st.errores = {}; return recargar(); }
    if (que === 'anteriores') { st.desde = sumarMeses(st.desde, -MESES_VENTANA); st.hecho = ''; return recargar(); }
    if (que === 'ver' && a) {
      if (st.abiertas.has(a.id)) st.abiertas.delete(a.id); else st.abiertas.add(a.id);
      pintarLista();
      return enfocar(buscar(`[data-am="ver"][data-id="${a.id}"]`));
    }
    if (que === 'abrir' && a) return entregar(a, b.dataset.tipo === 'xlsx' ? 'xlsx' : 'docx');
    if (que === 'reemplazar' && a && !a.soloConsulta) return abrirSubida(a);
    if (que === 'estado' && a && !a.soloConsulta) {
      st.cambio = { id: a.id, estado: ESTADOS_ACTA.find((e) => e !== a.estado), confirmar: false, guardando: false };
      pintarLista();
      return enfocar(buscar('#am-sel-' + a.id));
    }
    if (que === 'estado-pedir' && a && st.cambio) {
      const sel = buscar('#am-sel-' + a.id);
      st.cambio.estado = sel && ESTADOS_ACTA.includes(sel.value) ? sel.value : st.cambio.estado;
      st.cambio.confirmar = true;
      pintarLista();
      return enfocar(buscar('#am-conf-' + a.id));
    }
    if (que === 'estado-si' && a) return cambiarEstado(a);
    if (que === 'estado-no') {
      const id = st.cambio && st.cambio.id;
      st.cambio = null;
      pintarLista();
      return enfocar(id && buscar(`[data-am="estado"][data-id="${id}"]`));
    }
    return undefined;
  });
  raiz.addEventListener('change', (ev) => {
    const t = ev.target;
    if (t && t.dataset && t.dataset.amCampo === 'filtro') { st.filtro = t.value; pintarLista(); }
  });

  pintarLista();
  await recargar();
  return { refrescar: () => recargar() };
}
