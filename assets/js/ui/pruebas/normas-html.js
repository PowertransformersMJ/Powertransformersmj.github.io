// ══════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Pruebas Eléctricas · criterios separados por norma (HTML)
// ──────────────────────────────────────────────────────────────
// Una sola forma de mostrar los criterios en todo el tablero: SEGMENTADOS por
// cuerpo normativo (NETA | IEEE), cada uno con su veredicto, su cláusula y su
// página (99 §285). Aquí solo hay presentación: qué exige cada norma y cómo
// califica sale de `pruebas_electricas_multinorma.js`. Devuelve texto HTML ya
// escapado; no toca el DOM.
// ══════════════════════════════════════════════════════════════

export const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const calificada = (o) => !!(o && o.estado && o.estado.nivel >= 0);

/** Veredicto como punto + etiqueta; «solo compara» si la norma no da un número. */
export function veredictoHtml(estado, sinDato = 'solo compara') {
  return (estado && estado.nivel >= 0)
    ? `<span class="mn-v ${estado.clase}"><span class="dot ${estado.dot}"></span>${esc(estado.etiqueta)}</span>`
    : `<span class="mn-v muted small">${esc(sinDato)}</span>`;
}

/**
 * Por qué una norma no da veredicto: su criterio principal tiene número pero el informe
 * no trae el dato, o la norma solo pide comparar.
 */
export const sinVeredicto = (cuerpo) => (cuerpo && cuerpo.opticas[0] && cuerpo.opticas[0].evaluable ? 'falta el dato' : 'solo compara');

/** Insignia de la norma (NETA / IEEE). */
export const insigniaCuerpo = (id) => `<span class="mn-cuerpo mn-${esc(String(id).toLowerCase())}">${esc(id)}</span>`;

/** Cláusula y página, para poder buscarla en el papel. */
export const citaHtml = (o) => (o.clausula
  ? `<span class="mn-cita">${esc([o.clausula, o.pagina].filter(Boolean).join(' · '))}</span>` : '');

/**
 * Lista de criterios separada por norma.
 * @param {Array} cuerpos  salida de `segmentarPorCuerpo`
 * @param {{conVeredicto?:boolean}} [opts]
 */
export function criteriosPorNormaHtml(cuerpos, { conVeredicto = true } = {}) {
  return (cuerpos || []).map((c) => {
    const items = c.opticas.map((o) => '<li>'
      + `<span class="mn-umbral">${esc(o.umbral)} ${citaHtml(o)}</span>`
      + (conVeredicto ? veredictoHtml(o.estado, o.evaluable ? 'falta el dato' : 'solo compara') : '')
      + (o.nota ? `<span class="mn-nota">${esc(o.nota)}</span>` : '')
      + '</li>').join('');
    return `<div class="pe-mn-cuerpo is-${esc(c.id.toLowerCase())}">`
      + `<div class="pe-mn-ch">${insigniaCuerpo(c.id)}<span class="mn-norma">${esc(c.nombre)}</span>`
      + `<span class="mn-alc">${esc(c.alcance)}</span>${conVeredicto ? veredictoHtml(c.estado, sinVeredicto(c)) : ''}</div>`
      + `<ul class="pe-mn-list">${items}</ul></div>`;
  }).join('');
}

/** Color de cada cuerpo (sello, borde y etiqueta), igual en todo el tablero. */
export const COLOR_CUERPO = Object.freeze({ NETA: '#2c6e72', IEEE: '#1f3a5f' });

/**
 * Texto del sello de una norma: cuántas mediciones cumplen y cuántas no.
 * @param {object} c  un elemento de `conteoPorCuerpo`
 */
export function resumenConteo(c) {
  const resto = [[c.vigilar, 'por verificar'], [c.investigar, 'por investigar'], [c.fuera, 'fuera de norma']]
    .filter(([n]) => n).map(([n, t]) => `${n} ${t}`);
  return {
    clase: c.fuera ? 'bad' : (c.investigar || c.vigilar) ? 'warn' : 'ok',
    html: `<b>${c.cumplen}/${c.total}</b> cumplen${resto.length ? ` · ${esc(resto.join(' · '))}` : ''}`
  };
}

/**
 * Celda compacta de UNA norma para una tabla: veredicto + criterio que lo decide.
 * @param {object} cuerpo  un elemento de `segmentarPorCuerpo`
 * @param {boolean} [conVeredicto]
 */
export function celdaCuerpoHtml(cuerpo, conVeredicto = true) {
  const dichas = cuerpo.opticas.filter(calificada);
  const mostrar = (conVeredicto && dichas.length) ? dichas : cuerpo.opticas.slice(0, cuerpo.opticas[0] && cuerpo.opticas[0].evaluable ? 2 : 1);
  const textos = mostrar.map((o) => `<span class="mn-umbral">${esc(o.umbral)}${o.estado && o.estado.nivel > 0 && o.nota ? ` <i>(${esc(o.nota)})</i>` : ''}</span>`).join('');
  return (conVeredicto ? veredictoHtml(cuerpo.estado, sinVeredicto(cuerpo)) : '') + textos;
}
