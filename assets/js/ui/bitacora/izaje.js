// Bitácora · sección IZAJE Y TRANSPORTE (ADR-281). Texto HTML puro (sin DOM ni Firebase): la llama app.js y el banco local.
import { MESES_CORTOS, MESES } from '../../domain/bitacora.js';
import { normalizarBusqueda } from '../../domain/bitacora_predictivo.js';
import { resumirIzaje, avisosIzaje, esEnTension, esEmergencia } from '../../domain/bitacora_izaje.js';
import { esc, barrasH, COLOR_ZONA } from './graficas.js';
import { buscador } from './predictivo.js';

export const COLOR_LABOR = {
  'Traslado de equipos y materiales': '#007aff', 'Movimiento de transformador móvil': '#ff9500', 'Gateo de transformador': '#7e57ff',
  'Ensamble e izaje de transformador': '#30d1b0', 'Apoyo a mantenimiento': '#5a7297', 'Otra labor': '#b5c2d8',
};
const ZONA = { BOLIVAR: 'Bolívar', OCCIDENTE: 'Occidente', ORIENTE: 'Oriente', 'SIN ZONA': 'Sin zona' };
const capital = (s) => s.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
const num = (n) => n.toLocaleString('es-CO');
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

function barrasMes(porMes, labores) {
  const n = Math.max(porMes.length, 1);
  const W = 560, H = 230, pl = 30, pb = 28, pt = 18, cw = (W - pl - 10) / n, w = Math.min(cw * 0.6, 70);
  const tot = porMes.map((o) => Object.values(o.labores).reduce((a, b) => a + b, 0));
  const max = Math.max(...tot, 1); const p = Math.max(1, Math.ceil(max / 5)); const top = Math.ceil(max / p) * p;
  const y = (v) => H - pb - (v / top) * (H - pb - pt);
  let s = `<svg viewBox="0 0 ${W} ${H}" class="bit-svg" role="img" aria-label="Operaciones por mes y tipo de labor">`;
  for (let v = 0; v <= top; v += p) s += `<line x1="${pl}" x2="${W - 6}" y1="${y(v)}" y2="${y(v)}" class="bit-rej"/><text x="${pl - 6}" y="${y(v) + 4}" class="bit-eje" text-anchor="end">${v}</text>`;
  porMes.forEach((o, i) => {
    const x = pl + i * cw + (cw - w) / 2; let acc = 0; const [a, m] = o.mes.split('-'); const rot = `${MESES_CORTOS[+m - 1]} ${a}`;
    for (const [l] of labores) {
      const c = o.labores[l]; if (!c) continue;
      s += `<rect x="${x}" y="${y(acc + c)}" width="${w}" height="${y(acc) - y(acc + c)}" fill="${COLOR_LABOR[l]}" stroke="#fff" rx="2"><title>${rot} · ${esc(l)}: ${c}</title></rect>`;
      acc += c;
    }
    if (acc) s += `<text x="${x + w / 2}" y="${y(acc) - 5}" class="bit-val" text-anchor="middle">${acc}</text>`;
    s += `<text x="${x + w / 2}" y="${H - 9}" class="bit-eje" text-anchor="middle">${n > 7 ? MESES_CORTOS[+m - 1] : rot}</text>`;
  });
  return `${s}</svg><div class="bit-leyenda">${labores.map(([l, c]) => `<span><i style="background:${COLOR_LABOR[l]}"></i>${esc(l)} (${c})</span>`).join('')}</div>`;
}

function operacion(r) {
  const q = normalizarBusqueda([r.odt, 'odt', r.consignacion ? `consignacion ${r.consignacion}` : 'sin consignacion', r.labor, r.descripcion, r.subestacion, r.municipio,
    r.departamento, r.zona, r.equipo, r.matricula, r.elemento, r.tipoTrabajo, r.tipoMantenimiento, r.categoria, r.condicion, r.empresa, r.azt, r.jefe, r.fecha,
    r.fecha ? MESES[+r.fecha.slice(5, 7) - 1] : '', esEmergencia(r) ? 'emergencia urgente' : ''].join(' '));
  return `<div class="bit-equipo" data-q="${esc(q)}">
    <div class="bit-equipo-h"><b>${r.odt ? `ODT ${esc(r.odt)}` : 'Sin número de ODT'}</b> · ${esc(r.subestacion)}
      <span class="bit-chip" style="--c:${COLOR_ZONA[r.zona] || '#8e9bb5'}">${esc(ZONA[r.zona] || r.zona || 'Sin zona')}</span></div>
    <div class="bit-chips">
      <span class="bit-chip" style="--c:${COLOR_LABOR[r.labor]}">${esc(r.labor)}</span>
      <span class="bit-chip bit-gris">${esc(r.fecha || 'sin fecha')}${r.horaInicio ? ` · ${esc(r.horaInicio)}${r.horaFin ? ` a ${esc(r.horaFin)}` : ''}` : ''}</span>
      <span class="bit-chip bit-gris">${r.consignacion ? `Consignación ${esc(r.consignacion)}` : 'Sin número de consignación'}</span>
      ${esEmergencia(r) ? '<span class="bit-chip bit-mal">Emergencia</span>' : ''}
      ${esEnTension(r) ? '<span class="bit-chip bit-aviso">En tensión o en caliente</span>' : ''}
    </div>
    <p class="bit-izj-d">${esc(r.descripcion)}</p>
    <div class="bit-mut bit-sm">${r.matricula ? `<b>${esc(r.matricula)}</b> · ` : ''}${esc(r.equipo || '—')}${r.elemento ? ` · ${esc(r.elemento)}` : ''}</div>
    <div class="bit-mut bit-sm">${esc(r.empresa || '—')} · AZT en sitio: ${esc(r.azt || '—')} · Jefe de trabajo: ${esc(r.jefe || '—')}</div>
  </div>`;
}

/** Tablero de izaje y transporte a partir de `{ registros, odtSinFila }`. */
export function pintarIzaje(libro) {
  const s = resumirIzaje(libro); const avisos = avisosIzaje(libro);
  return `
  <section class="bit-kpis">
    <div class="bit-kpi"><div class="bit-k-l">Operaciones</div><div class="bit-k-v">${s.total}</div><div class="bit-k-s">del ${esc(s.primera || '—')} al ${esc(s.ultima || '—')}</div></div>
    <div class="bit-kpi"><div class="bit-k-l">Subestaciones atendidas</div><div class="bit-k-v">${s.subestaciones}</div><div class="bit-k-s">${esc(s.empresas.map(([e]) => e).join(' · '))}</div></div>
    <div class="bit-kpi bit-azul"><div class="bit-k-l">Horas programadas</div><div class="bit-k-v">${num(s.horas)}</div><div class="bit-k-s">según inicio y fin previstos de cada ODT</div></div>
    <div class="bit-kpi ${s.emergencias ? 'bit-ambar' : ''}"><div class="bit-k-l">De emergencia</div><div class="bit-k-v">${s.emergencias}</div><div class="bit-k-s">de ${s.total} operaciones</div></div>
    <div class="bit-kpi"><div class="bit-k-l">Con número de consignación</div><div class="bit-k-v">${s.conConsignacion}</div><div class="bit-k-s">de ${s.total} · en tensión o en caliente: ${s.enTension}</div></div>
  </section>

  <section class="bit-card"><h2>Indicadores por zona</h2><div class="bit-zonas">${s.porZona.map((z) => `<div class="bit-zona" style="border-top-color:${COLOR_ZONA[z.zona] || '#8e9bb5'}">
      <h3>${esc(ZONA[z.zona])}</h3>
      <div><b class="bit-izj-n">${z.total}</b> ${z.total === 1 ? 'operación' : 'operaciones'}${z.total ? ` · ${num(z.horas)} horas programadas` : ''}</div>
      <div class="bit-mut bit-sm">${z.subestaciones.map(([n, c]) => `${esc(capital(n))}${c > 1 ? ` ×${c}` : ''}`).join(' · ') || 'Sin operaciones en el periodo cargado.'}</div></div>`).join('')}</div></section>

  <div class="bit-g2">
    <section class="bit-card"><h2>Operaciones por mes <small>por tipo de labor</small></h2>${barrasMes(s.porMes, s.labores)}</section>
    <section class="bit-card"><h2>Cómo se programaron <small>columna Tipo de Mantenimiento</small></h2>${barrasH(s.planeacion, { etiqueta: 230, W: 560, fila: 34 })}
      <p class="bit-nota">El tipo de labor es una agrupación automática por palabras de la descripción; el texto original se conserva en cada operación.</p></section>
  </div>

  <section class="bit-card"><h2>Operaciones de izaje y transporte <small>${plural(s.total, 'ODT', 'ODT')} con su equipo, consignación y personal en sitio</small></h2>
    ${buscador('iz', s.total, 'Buscar: ODT, subestación, matrícula, labor, consignación…')}
    <div data-bit-lista="iz" class="bit-equipos">${(libro.registros || []).map(operacion).join('')}</div></section>

  ${avisos.length ? `<section class="bit-card bit-alerta"><h2>Calidad del dato <small>lo que conviene revisar en el Excel</small></h2><ul class="bit-ul">${avisos.map((a) => `<li>${esc(a)}</li>`).join('')}</ul></section>` : ''}`;
}
