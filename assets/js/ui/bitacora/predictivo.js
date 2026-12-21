// Bitácora · sección MANTENIMIENTO PREDICTIVO (pruebas eléctricas + termografía). Texto HTML puro (sin DOM ni Firebase):
// la llama app.js y también el banco local. Prefijo CSS `.bit-`.
import { MESES, MESES_CORTOS, pesos, millones } from '../../domain/bitacora.js';
import { resumirPredictivo, avisosPredictivo, seguimientoDesfavorables } from '../../domain/bitacora_predictivo.js';
import { esc, barrasH, barrasValorMes, dona, COLOR_ZONA } from './graficas.js';

export const COLOR_RESULTADO = { Satisfactoria: '#1cc870', Desfavorable: '#ff3b30', 'Por revisar': '#ffb800', 'Sin resultado': '#b5c2d8' };
const COLOR_TIPO = { pruebas: '#7e57ff', termografias: '#ff9500' };
const pct = (a, b) => (b ? `${Math.round((a * 100) / b)} %` : '—');
const capital = (s) => s.charAt(0) + s.slice(1).toLowerCase();

/** Barras apiladas por mes: pruebas eléctricas y termografías. */
function barrasMesPred(porMes) {
  const W = 760, H = 250, pl = 34, pb = 28, pt = 16, cw = (W - pl - 10) / 12;
  const tot = porMes.map((o) => o.pruebas + o.termografias);
  const max = Math.max(...tot, 1); const p = max > 20 ? 10 : 5; const top = Math.ceil(max / p) * p;
  const y = (v) => H - pb - (v / top) * (H - pb - pt);
  let s = `<svg viewBox="0 0 ${W} ${H}" class="bit-svg" role="img" aria-label="Pruebas y termografías por mes">`;
  for (let v = 0; v <= top; v += p) s += `<line x1="${pl}" x2="${W - 6}" y1="${y(v)}" y2="${y(v)}" class="bit-rej"/><text x="${pl - 6}" y="${y(v) + 4}" class="bit-eje" text-anchor="end">${v}</text>`;
  porMes.forEach((o, m) => {
    const x = pl + m * cw + cw * 0.18, w = cw * 0.64; let acc = 0;
    for (const k of ['pruebas', 'termografias']) {
      if (!o[k]) continue;
      const y0 = y(acc), y1 = y(acc + o[k]);
      s += `<rect x="${x}" y="${y1}" width="${w}" height="${y0 - y1}" fill="${COLOR_TIPO[k]}" rx="2"><title>${MESES_CORTOS[m]} · ${k === 'pruebas' ? 'pruebas eléctricas' : 'termografías'}: ${o[k]}</title></rect>`;
      acc += o[k];
    }
    if (acc) s += `<text x="${x + w / 2}" y="${y(acc) - 5}" class="bit-val" text-anchor="middle">${acc}</text>`;
    s += `<text x="${x + w / 2}" y="${H - 9}" class="bit-eje" text-anchor="middle">${MESES_CORTOS[m]}</text>`;
  });
  return s + '</svg>';
}

function registroPred(r, tipo) {
  const res = tipo === 'pruebas' ? r.resultado : null;
  return `<div class="bit-reg"><div class="bit-reg-d">${r.fecha ? r.fecha.slice(8, 10) : '??'}</div><div class="bit-reg-b">
    <div class="bit-reg-t"><b>${esc(r.matricula)}</b> · ${esc(r.subestacion)} <span class="bit-mut">(${esc(r.departamento)}${r.kva ? ` · ${r.kva.toLocaleString('es-CO')} kVA` : ''})</span></div>
    <div class="bit-reg-a">${esc(r.actividad)}</div>
    <div class="bit-chips">
      <span class="bit-chip" style="--c:${COLOR_TIPO[tipo]}">${tipo === 'pruebas' ? 'Pruebas eléctricas' : 'Termografía'}</span>
      ${res ? `<span class="bit-chip" style="--c:${COLOR_RESULTADO[res]}">${esc(res)}</span>` : ''}
      ${r.tipo ? `<span class="bit-chip bit-gris">${esc(r.tipo)} ${esc(r.numero)}</span>` : ''}
      ${r.valor != null ? `<span class="bit-chip bit-plata">${pesos(r.valor)}</span>` : ''}
      ${r.observaciones && res !== 'Satisfactoria' ? `<span class="bit-chip bit-aviso">${esc(r.observaciones)}</span>` : ''}
    </div></div></div>`;
}

/** Tablero predictivo. `libroEsp` (opcional) = la última carga especializada, para el seguimiento de lo desfavorable. */
export function pintarPredictivo(libro, libroEsp) {
  const s = resumirPredictivo(libro);
  const avisos = avisosPredictivo(libro);
  if (!s.total) return `<section class="bit-card"><p class="bit-nota">La carga no trae registros de pruebas ni de termografía.</p>
    <ul class="bit-ul">${avisos.map((a) => `<li>${esc(a)}</li>`).join('')}</ul></section>`;
  const seg = seguimientoDesfavorables(libro, libroEsp);
  const listado = MESES.map((m, i) => {
    const rs = [...(libro.pruebas || []).filter((r) => r.mes === i).map((r) => [r, 'pruebas']),
      ...(libro.termografias || []).filter((r) => r.mes === i).map((r) => [r, 'termografias'])]
      .sort((a, b) => ((a[0].fecha || '9999') < (b[0].fecha || '9999') ? -1 : 1));
    if (!rs.length) return '';
    const np = rs.filter((x) => x[1] === 'pruebas').length;
    return `<div class="bit-mes"><div class="bit-mes-h">${capital(m)} <span>${np} pruebas · ${rs.length - np} termografías</span></div>${rs.map(([r, t]) => registroPred(r, t)).join('')}</div>`;
  }).join('');
  const sinMes = [...(libro.pruebas || []).filter((r) => r.mes < 0).map((r) => [r, 'pruebas']), ...(libro.termografias || []).filter((r) => r.mes < 0).map((r) => [r, 'termografias'])];
  return `
  <section class="bit-kpis">
    <div class="bit-kpi"><div class="bit-k-l">Registros predictivos</div><div class="bit-k-v">${s.total}</div><div class="bit-k-s">${s.pruebas} pruebas eléctricas · ${s.termografias} termografías</div></div>
    <div class="bit-kpi"><div class="bit-k-l">Equipos inspeccionados</div><div class="bit-k-v">${s.equipos}</div><div class="bit-k-s">${s.equiposPruebas} con pruebas · ${s.equiposTermografia} con termografía · ${s.subestaciones} subestaciones</div></div>
    <div class="bit-kpi bit-teal"><div class="bit-k-l">Valor de las pruebas</div><div class="bit-k-v">${millones(s.valorTotal)}</div><div class="bit-k-s">${pesos(s.valorTotal)} · en ${s.conValor} de ${s.pruebas} pruebas</div></div>
    <div class="bit-kpi bit-azul"><div class="bit-k-l">Pruebas satisfactorias</div><div class="bit-k-v">${pct(s.satisfactorias, s.conResultado)}</div><div class="bit-k-s">${s.satisfactorias} de ${s.conResultado} con resultado · ${s.pruebas - s.conResultado} sin resultado o por revisar</div></div>
    <div class="bit-kpi ${s.desfavorables ? 'bit-rojo' : ''}"><div class="bit-k-l">Hallazgos desfavorables</div><div class="bit-k-v">${s.desfavorables}</div><div class="bit-k-s">${seg.filter((d) => d.intervenciones.length).length} con intervención posterior en la bitácora especializada</div></div>
  </section>

  <section class="bit-card"><h2>Ritmo del año <small>registros por mes</small></h2>${barrasMesPred(s.porMes)}
    <div class="bit-leyenda"><span><i style="background:${COLOR_TIPO.pruebas}"></i>Pruebas eléctricas (${s.pruebas})</span><span><i style="background:${COLOR_TIPO.termografias}"></i>Termografía (${s.termografias})</span></div>
    ${sinMes.length ? `<p class="bit-nota">${sinMes.length} registros sin un MES reconocible no aparecen en esta gráfica.</p>` : ''}</section>

  <div class="bit-g2">
    <section class="bit-card"><h2>Pruebas eléctricas realizadas <small>un registro puede incluir varias pruebas</small></h2>${barrasH(s.tiposPrueba, { color: '#7e57ff' })}</section>
    <section class="bit-card"><h2>Resultado de las pruebas <small>columna OBSERVACIONES</small></h2>
      <div class="bit-flex">${dona(s.resultados, COLOR_RESULTADO, pct(s.satisfactorias, s.conResultado), 'satisfactorias')}
      <div class="bit-dl">${s.resultados.map(([k, v]) => `<div><i style="background:${COLOR_RESULTADO[k]}"></i><b>${k}</b> ${v}</div>`).join('')}</div></div>
      <p class="bit-nota">El porcentaje se calcula sobre las pruebas que dicen «satisfactoria» o «desfavorable».</p></section>
  </div>

  <section class="bit-card bit-alerta-roja"><h2>Hallazgos desfavorables y qué se hizo después <small>cruce por matrícula con la bitácora de mantenimiento especializado</small></h2>
    ${seg.length ? `<div class="bit-segs">${seg.map((d) => `<div class="bit-seg">
      <div class="bit-seg-h"><b>${esc(d.matricula)}</b> · ${esc(d.subestacion)} <span class="bit-mut">${esc(d.fecha || '—')}</span></div>
      <div class="bit-reg-a">${esc(d.actividad)} — <span class="bit-rojo-t">${esc(d.observaciones)}</span></div>
      ${d.generico ? '<div class="bit-mut bit-sm">Equipo sin matrícula propia (respaldo o bancada): no se puede cruzar.</div>'
        : d.intervenciones.length ? `<ul class="bit-ul">${d.intervenciones.map((i) => `<li>${esc(i.fecha)} · ${esc(i.actividad)}${i.valor != null ? ` <span class="bit-mut">(${pesos(i.valor)})</span>` : ''}</li>`).join('')}</ul>`
          : `<div class="bit-seg-no">${libroEsp ? 'Sin intervención registrada después en la bitácora especializada.' : 'No hay bitácora especializada cargada para cruzar.'}</div>`}
    </div>`).join('')}</div>` : '<p class="bit-nota">Ninguna prueba dice «desfavorable».</p>'}</section>

  <section class="bit-card"><h2>Valor de las pruebas por mes <small>millones de pesos · solo pruebas con VALOR</small></h2>${barrasValorMes(s.valorPorMes)}</section>

  <div class="bit-g2">
    <section class="bit-card"><h2>Dónde <small>registros por zona y departamento</small></h2>
      <div class="bit-flex">${dona(s.zonas, COLOR_ZONA, s.total, 'registros')}<div class="bit-dl">${s.zonas.map(([z, n]) => `<div><i style="background:${COLOR_ZONA[z] || '#8e9bb5'}"></i><b>${esc(z)}</b> ${n}</div>`).join('')}</div></div>
      ${barrasH(s.departamentos, { color: '#5a7297', etiqueta: 120, W: 520, fila: 22 })}</section>
    <section class="bit-card"><h2>Subestaciones con más registros</h2>${barrasH(s.subestacionesTop, { color: '#00b8d4', etiqueta: 200, W: 540, fila: 24 })}</section>
  </div>

  <section class="bit-card"><h2>Termografías repetidas al mismo equipo <small>seguimiento de un punto caliente o inspecciones duplicadas</small></h2>
    ${s.repetidasTermografia.length ? barrasH(s.repetidasTermografia, { color: '#ff9500', etiqueta: 160, W: 1100, fila: 26 }) : '<p class="bit-nota">Ningún equipo tiene más de una termografía.</p>'}</section>

  <section class="bit-card bit-alerta"><h2>Calidad del dato <small>lo que conviene corregir en el Excel</small></h2><ul class="bit-ul">${avisos.map((a) => `<li>${esc(a)}</li>`).join('')}</ul></section>

  <section class="bit-card"><h2>Bitácora predictiva completa <small>${s.total} registros, mes a mes</small></h2>${listado}
    ${sinMes.length ? `<div class="bit-mes"><div class="bit-mes-h">Sin mes reconocible <span>${sinMes.length} registros</span></div>${sinMes.map(([r, t]) => registroPred(r, t)).join('')}</div>` : ''}</section>
  <p class="bit-pie">Las pruebas y el resultado se leen de las palabras del Excel (ACTIVIDAD y OBSERVACIONES); el texto original se conserva en cada registro.</p>`;
}
