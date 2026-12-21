// Bitácora · gráficas en SVG (texto puro; sin Chart.js ni JavaScript al mirarlas). Prefijo CSS `.bit-`.
// Mismas gráficas de la maqueta que el Ingeniero aprobó el 2026-12-21.
import { MESES_CORTOS, GRUPOS, pesos } from '../../domain/bitacora.js';

export const COLOR_GRUPO = { BT: '#007aff', G1: '#30d1b0', G2: '#ff9500', G3: '#7e57ff', otros: '#8e9bb5' };
export const COLOR_CONDICION = { 1: '#1cc870', 2: '#7ccf3a', 3: '#ffb800', 4: '#ff9500', 5: '#ff3b30', 'N/A': '#b5c2d8' };
export const COLOR_ZONA = { OCCIDENTE: '#007aff', BOLIVAR: '#30d1b0', ORIENTE: '#ff9500' };

export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const paso = (max, n = 5) => {
  if (max <= 0) return 1;
  const bruto = max / n; const p = 10 ** Math.floor(Math.log10(bruto));
  return [1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k >= bruto);
};

/** Barras apiladas por mes y grupo ejecutor. */
export function barrasMesGrupo(porMesGrupo, porGrupo) {
  const W = 760, H = 260, pl = 34, pb = 28, pt = 16, cw = (W - pl - 10) / 12;
  const series = [...GRUPOS, 'otros'];
  const totales = porMesGrupo.map((o) => series.reduce((a, g) => a + (o[g] || 0), 0));
  const p = paso(Math.max(...totales, 1)); const top = Math.ceil(Math.max(...totales, 1) / p) * p;
  const y = (v) => H - pb - (v / top) * (H - pb - pt);
  let s = `<svg viewBox="0 0 ${W} ${H}" class="bit-svg" role="img" aria-label="Registros por mes y grupo ejecutor">`;
  for (let v = 0; v <= top; v += p) s += `<line x1="${pl}" x2="${W - 6}" y1="${y(v)}" y2="${y(v)}" class="bit-rej"/><text x="${pl - 6}" y="${y(v) + 4}" class="bit-eje" text-anchor="end">${v}</text>`;
  porMesGrupo.forEach((o, m) => {
    let acc = 0; const x = pl + m * cw + cw * 0.18, w = cw * 0.64;
    for (const g of series) {
      if (!o[g]) continue;
      const y0 = y(acc), y1 = y(acc + o[g]);
      s += `<rect x="${x}" y="${y1}" width="${w}" height="${y0 - y1}" fill="${COLOR_GRUPO[g]}" rx="2"><title>${MESES_CORTOS[m]} · ${g === 'otros' ? 'sin grupo' : g}: ${o[g]}</title></rect>`;
      acc += o[g];
    }
    if (acc) s += `<text x="${x + w / 2}" y="${y(acc) - 5}" class="bit-val" text-anchor="middle">${acc}</text>`;
    s += `<text x="${x + w / 2}" y="${H - 9}" class="bit-eje" text-anchor="middle">${MESES_CORTOS[m]}</text>`;
  });
  s += '</svg>';
  const leyenda = series.filter((g) => g !== 'otros' || porMesGrupo.some((o) => o.otros))
    .map((g) => `<span><i style="background:${COLOR_GRUPO[g]}"></i>${g === 'BT' ? 'BT · brigada' : g === 'otros' ? 'sin grupo' : g} (${g === 'otros' ? porMesGrupo.reduce((a, o) => a + o.otros, 0) : (porGrupo[g] || 0)})</span>`).join('');
  return s + `<div class="bit-leyenda">${leyenda}</div>`;
}

/** Barras del valor registrado por mes (millones). Cada gráfica lleva su PROPIO degradado: con un id repetido, la
 *  pestaña visible tomaba el de la oculta (display:none) y sus barras no se pintaban (maqueta del 2026-12-21). */
let _gradiente = 0;
export function barrasValorMes(valorPorMes) {
  const gid = `bitGT${++_gradiente}`;
  const W = 760, H = 230, pl = 58, pb = 28, pt = 26, cw = (W - pl - 10) / 12;
  const max = Math.max(...valorPorMes, 0);
  if (!max) return '<p class="bit-nota">El Excel no trae valores en ningún mes.</p>';
  const p = paso(max, 5); const top = Math.ceil(max / p) * p;
  const y = (v) => H - pb - (v / top) * (H - pb - pt);
  let s = `<svg viewBox="0 0 ${W} ${H}" class="bit-svg" role="img" aria-label="Valor registrado por mes">`;
  s += `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6fe6c8"/><stop offset="1" stop-color="#16886d"/></linearGradient></defs>`;
  for (let v = 0; v <= top; v += p) s += `<line x1="${pl}" x2="${W - 6}" y1="${y(v)}" y2="${y(v)}" class="bit-rej"/><text x="${pl - 6}" y="${y(v) + 4}" class="bit-eje" text-anchor="end">${Math.round(v / 1e6).toLocaleString('es-CO')} M</text>`;
  valorPorMes.forEach((v, m) => {
    const x = pl + m * cw + cw * 0.18, w = cw * 0.64;
    if (v) s += `<rect x="${x}" y="${y(v)}" width="${w}" height="${H - pb - y(v)}" fill="url(#${gid})" rx="3"><title>${MESES_CORTOS[m]}: ${pesos(v)}</title></rect><text x="${x + w / 2}" y="${y(v) - 5}" class="bit-val" text-anchor="middle">${Math.round(v / 1e6).toLocaleString('es-CO')}</text>`;
    s += `<text x="${x + w / 2}" y="${H - 9}" class="bit-eje" text-anchor="middle">${MESES_CORTOS[m]}</text>`;
  });
  return s + '</svg>';
}

/** Barras horizontales [[etiqueta, valor], …]. */
export function barrasH(entradas, { color = '#007aff', fmt = (v) => v.toLocaleString('es-CO'), W = 560, fila = 26, etiqueta = 210, colorDe } = {}) {
  if (!entradas.length) return '<p class="bit-nota">Sin datos.</p>';
  const max = Math.max(...entradas.map((e) => e[1]), 1); const H = entradas.length * fila + 6;
  let s = `<svg viewBox="0 0 ${W} ${H}" class="bit-svg" role="img">`;
  entradas.forEach(([k, v], i) => {
    const y = i * fila + 4, w = (W - etiqueta - 70) * v / max;
    s += `<text x="${etiqueta - 8}" y="${y + fila / 2 + 1}" class="bit-eje2" text-anchor="end">${esc(k)}</text>`
      + `<rect x="${etiqueta}" y="${y + 4}" width="${Math.max(w, 2)}" height="${fila - 10}" rx="4" fill="${colorDe ? colorDe(k) : color}"><title>${esc(k)}: ${esc(fmt(v))}</title></rect>`
      + `<text x="${etiqueta + w + 6}" y="${y + fila / 2 + 1}" class="bit-val">${esc(fmt(v))}</text>`;
  });
  return s + '</svg>';
}

/** Dona [[clave, valor], …] con un texto al centro. */
export function dona(entradas, colores, centro, sub) {
  const tot = entradas.reduce((a, e) => a + e[1], 0);
  const R = 70, r = 44, cx = 90, cy = 90; let a0 = -Math.PI / 2;
  let s = '<svg viewBox="0 0 180 180" class="bit-dona" role="img">';
  const pt = (a, rad) => `${(cx + rad * Math.cos(a)).toFixed(2)},${(cy + rad * Math.sin(a)).toFixed(2)}`;
  for (const [k, v] of entradas) {
    if (!v || !tot) continue;
    // Una sola porción (100 %): dos medias vueltas, porque un arco de 360° no se dibuja.
    const frac = v / tot;
    const a1 = a0 + 2 * Math.PI * Math.min(frac, 0.9999);
    const lg = a1 - a0 > Math.PI ? 1 : 0;
    s += `<path d="M${pt(a0, R)} A${R},${R} 0 ${lg} 1 ${pt(a1, R)} L${pt(a1, r)} A${r},${r} 0 ${lg} 0 ${pt(a0, r)} Z" fill="${colores[k] || '#8e9bb5'}"><title>${esc(k)}: ${v}</title></path>`;
    a0 = a0 + 2 * Math.PI * frac;
  }
  return s + `<text x="90" y="88" text-anchor="middle" class="bit-dn">${esc(centro)}</text><text x="90" y="106" text-anchor="middle" class="bit-eje">${esc(sub)}</text></svg>`;
}

/** Barra 100 % de SI / NO / N/A / sin dato. */
export function barra100(etiqueta, conteo) {
  const orden = [['SI', '#1cc870'], ['NO', '#ff3b30'], ['N/A', '#b5c2d8'], ['', '#e3e9f3']];
  const tramos = orden.filter(([k]) => conteo[k]).map(([k, c]) => `<span style="flex:${conteo[k]};background:${c}${k === '' ? ';color:#5a7297;text-shadow:none' : ''}" title="${k || 'sin dato'}: ${conteo[k]}">${conteo[k]}</span>`).join('');
  return `<div class="bit-s100"><div class="bit-s100-l">${esc(etiqueta)}</div><div class="bit-s100-b">${tramos}</div></div>`;
}
