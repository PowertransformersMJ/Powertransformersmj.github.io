// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Firma de ODT Afinia · «POR SUBSANAR» · SEGUIMIENTO (pantalla)
// ──────────────────────────────────────────────────────────────────────────────
// Pedido del Ingeniero (2026-12-21), maqueta aprobada («Sí, constrúyela así»):
//   · bloqueIndicadores: los recuadros (ODT por subsanar, puntos pendientes, por verificar, ODT resueltas y la mediana
//     de días hasta resolver) y la tabla por contratista. Cada ODT cuenta UNA vez; los puntos van aparte. El
//     contratista llega después, del último corte de Indicadores (`cargarEmpresas`); si no se puede leer, se dice.
//   · tablaResueltas: la trazabilidad de las ODT resueltas (registrada, resuelta, días, cómo, por quién y la nota);
//     el N.º abre la ODT, como hacía su tarjeta.
//   · lineaPunto: los pasos de un punto, a la vista (sin clic): registro, cada cambio del rastro y, si la ODT se
//     resolvió sin verificarlo, ese cierre; y cuántos días lleva pendiente.
// Lo calcula domain/odt_afinia_obs_seguimiento.js (puro). Archivo NUEVO a propósito (L-102): entra con import() desde
// por-subsanar.js y subsanar-detalle.js, que preguntan si trae lo que usan; si no carga, la pantalla sigue como antes.
// ══════════════════════════════════════════════════════════════════════════════

import { h, fechaHora } from './comun.js';
import {
  indicadoresObs, porContratista, resueltasOrdenadas, lineaDeTiempo, textoSeguimiento, textoPasoResuelta, SIN_CONTRATISTA
} from '../../domain/odt_afinia_obs_seguimiento.js';

export { textoSeguimiento };

const num = (n) => Number(n || 0).toLocaleString('es-CO');
const dias = (d) => (d === null || d === undefined ? '—' : num(d) + (d === 1 ? ' día' : ' días'));
const fecha = (ms) => fechaHora(ms);

export const TITULO_INDICADORES = 'Indicadores de «Por subsanar»';
export const NOTA_INDICADORES = 'Cada ODT cuenta una vez, tenga los puntos que tenga. Los puntos se cuentan aparte.';
export const MSG_SIN_CONTRATISTA = 'No se pudo repartir por contratista: hace falta leer el último corte de «Indicadores».';

function recuadro(mod, valor, texto) {
  return h('div', { class: 'odt-obs-kpi odt-obs-kpi--' + mod }, h('b', { text: valor }), h('span', { text: texto }));
}

/**
 * Los indicadores de la lista que ve la sesión.
 * @param {object[]} lista
 * @param {{cargarEmpresas?: () => Promise<Map<string,string>|null>}} [op]
 */
export function bloqueIndicadores(lista, { cargarEmpresas } = {}) {
  const k = indicadoresObs(lista);
  const caja = h('section', { class: 'odt-obs-indicadores', 'aria-label': TITULO_INDICADORES },
    h('h3', { class: 'odt-subtitulo', text: TITULO_INDICADORES }),
    h('p', { class: 'odt-mini', text: NOTA_INDICADORES }),
    h('div', { class: 'odt-obs-kpis' },
      recuadro('odt', num(k.odtsAbiertas), k.odtsAbiertas === 1 ? 'ODT por subsanar (abierta)' : 'ODT por subsanar (abiertas)'),
      recuadro('pend', num(k.puntosPendientes), 'Puntos pendientes en esas ODT'),
      recuadro('verif', num(k.puntosPorVerificar), 'Puntos subsanados por verificar'),
      recuadro('ok', num(k.odtsResueltas), 'ODT resueltas (de ' + num(k.odtsRegistradas) + ' registradas)'),
      recuadro('tiempo', dias(k.medianaDiasResolucion), 'Mediana: de registrada a resuelta')),
    h('p', { class: 'odt-mini', text: 'Desde que existe la lista: ' + num(k.odtsRegistradas) + ' ODT y ' + num(k.puntosRegistrados)
      + ' puntos registrados. De las ' + num(k.odtsResueltas) + ' ODT resueltas, ' + num(k.puntosResueltosSinVerificar)
      + ' puntos se cerraron con la ODT sin quedar verificados.' }));
  const zona = h('div', { class: 'odt-obs-contratistas' }, h('p', { class: 'odt-cargando', text: 'Repartiendo por contratista…' }));
  caja.appendChild(zona);
  const pintar = (empresas) => {
    while (zona.firstChild) zona.removeChild(zona.firstChild);
    if (!empresas) { zona.appendChild(h('p', { class: 'odt-mini', text: MSG_SIN_CONTRATISTA })); return; }
    const filas = porContratista(lista, (nro) => empresas.get(String(nro)) || '');
    if (!filas.length) return;
    const tot = filas.reduce((t, f) => ({ a: t.a + f.odtsAbiertas, p: t.p + f.puntosPendientes, r: t.r + f.odtsResueltas, pr: t.pr + f.puntosResueltas }), { a: 0, p: 0, r: 0, pr: 0 });
    zona.appendChild(h('h4', { class: 'odt-obs-h4', text: 'Por contratista' }));
    zona.appendChild(h('div', { class: 'odt-tabla-caja' }, h('table', { class: 'odt-tabla' },
      h('thead', {}, h('tr', {}, ...['Contratista', 'ODT por subsanar', 'Puntos pendientes', 'ODT resueltas', 'Puntos de las resueltas'].map((t) => h('th', { scope: 'col', text: t })))),
      h('tbody', {}, ...filas.map((f) => h('tr', {}, h('td', { text: f.contratista }), h('td', { text: num(f.odtsAbiertas) }),
        h('td', { text: num(f.puntosPendientes) }), h('td', { text: num(f.odtsResueltas) }), h('td', { text: num(f.puntosResueltas) })))),
      h('tfoot', {}, h('tr', {}, h('th', { scope: 'row', text: 'Total' }), h('th', { text: num(tot.a) }), h('th', { text: num(tot.p) }),
        h('th', { text: num(tot.r) }), h('th', { text: num(tot.pr) }))))));
    if (filas.some((f) => f.contratista === SIN_CONTRATISTA)) {
      zona.appendChild(h('p', { class: 'odt-mini', text: '«' + SIN_CONTRATISTA + '»: ODT que no aparecen en el último corte de «Indicadores».' }));
    }
  };
  if (typeof cargarEmpresas === 'function') {
    Promise.resolve().then(() => cargarEmpresas()).then((m) => pintar(m instanceof Map ? m : null), () => pintar(null));
  } else pintar(null);
  return caja;
}

/** La trazabilidad de las ODT resueltas (null si no hay ninguna). `alIr(ancla)` abre una ODT. */
export function tablaResueltas(lista, alIr) {
  const filas = resueltasOrdenadas(lista);
  if (!filas.length) return null;
  return h('section', { class: 'odt-obs-resueltas', 'aria-label': 'ODT resueltas' },
    h('h3', { class: 'odt-subtitulo', text: 'Trazabilidad: ODT resueltas (' + num(filas.length) + ')' }),
    h('p', { class: 'odt-mini', text: 'Cuándo salió cada ODT de la lista, cómo, quién la dio por resuelta y cuánto tardó. El N.º abre la ODT con sus puntos.' }),
    h('div', { class: 'odt-tabla-caja' }, h('table', { class: 'odt-tabla' },
      h('thead', {}, h('tr', {}, ...['N.º ODT', 'Subestación', 'Puntos', 'Registrada', 'Resuelta', 'Días', 'Cómo', 'Por', 'Nota'].map((t) => h('th', { scope: 'col', text: t })))),
      h('tbody', {}, ...filas.map((f) => h('tr', { class: 'odt-obs-resuelta', dataset: { obs: String(f.id || '') } },
        h('td', {}, h('button', { type: 'button', class: 'odt-enlace odt-obs-abrir', text: f.nro, onclick: () => { if (typeof alIr === 'function') alIr('subsanar=' + f.id); } })),
        h('td', { text: f.subestacion || '—' }),
        h('td', { text: num(f.puntos) + (f.verificados ? ' (' + num(f.verificados) + ' verif.)' : '') }),
        h('td', { text: f.registradaMs !== null ? fecha(f.registradaMs) : '—' }),
        h('td', { text: f.resueltaMs !== null ? fecha(f.resueltaMs) : '—' }),
        h('td', { text: f.dias === null ? '—' : num(f.dias) }),
        h('td', {}, h('span', { class: 'odt-chip odt-chip--resuelta', text: f.como })),
        h('td', { text: f.por || '—' }),
        h('td', { class: 'odt-obs-nota', text: f.nota || '—' })))))));
}

/**
 * Los pasos de un punto, a la vista. `textoCambio(entrada)` es el texto de siempre de un cambio del rastro.
 * Conserva las frases de antes: «Rastro (N cambios)» o «Sin cambios todavía.».
 */
export function lineaPunto(pt, obs, textoCambio, ahoraMs = Date.now()) {
  const { pasos, diasPendiente } = lineaDeTiempo(pt, obs, ahoraMs);
  const cambios = pasos.filter((p) => p.tipo === 'cambio').length;
  const items = pasos.map((p) => {
    const cuando = p.enMs !== null && p.enMs !== undefined ? fecha(p.enMs) : '—';
    if (p.tipo === 'registro') return h('li', { class: 'odt-obs-paso odt-obs-paso--registro' }, h('b', { text: 'Registrado' }), ' · ' + cuando + (p.por ? ' · ' + p.por : ''));
    if (p.tipo === 'resuelta') return h('li', { class: 'odt-obs-paso odt-obs-paso--resuelta' }, h('b', { text: textoPasoResuelta(p) }), ' · ' + cuando + (p.por ? ' · ' + p.por : ''));
    return h('li', { class: 'odt-obs-paso' }, cuando + ' · ' + (p.por || '—') + ' · ' + (typeof textoCambio === 'function' ? textoCambio(p.entrada) : ''));
  });
  return h('div', { class: 'odt-obs-tiempo' },
    h('p', { class: 'odt-mini', text: (cambios ? 'Rastro (' + cambios + (cambios === 1 ? ' cambio)' : ' cambios)') : 'Sin cambios todavía.')
      + (diasPendiente !== null ? ' Lleva ' + dias(diasPendiente) + ' pendiente.' : '') }),
    h('ol', { class: 'odt-obs-pasos' }, ...items));
}
