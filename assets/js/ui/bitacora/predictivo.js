// Bitácora · sección MANTENIMIENTO PREDICTIVO (pruebas eléctricas + termografía). Texto HTML puro (sin DOM ni Firebase):
// la llama app.js y también el banco local. Prefijo CSS `.bit-`.
import { MESES, MESES_CORTOS, pesos, millones } from '../../domain/bitacora.js';
import {
  resumirPredictivo, avisosPredictivo, seguimientoDesfavorables, porZona, equiposPredictivo, zonaDe, normalizarBusqueda, casaBusqueda,
} from '../../domain/bitacora_predictivo.js';
import { esc, barrasH, barrasValorMes, dona, COLOR_ZONA } from './graficas.js';

export const COLOR_RESULTADO = { Satisfactoria: '#1cc870', Desfavorable: '#ff3b30', 'Por revisar': '#ffb800', 'Sin resultado': '#b5c2d8' };
const COLOR_TIPO = { pruebas: '#7e57ff', termografias: '#ff9500' };
const pct = (a, b) => (b ? `${Math.round((a * 100) / b)} %` : '—');
const capital = (s) => s.charAt(0) + s.slice(1).toLowerCase();
const nombreZona = (z) => ({ BOLIVAR: 'Bolívar', OCCIDENTE: 'Occidente', ORIENTE: 'Oriente', 'SIN ZONA': 'Sin zona' }[z] || capital(z));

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

/** Texto de búsqueda de un registro (todo lo que se ve en su fila). */
const qRegistro = (r) => normalizarBusqueda([r.matricula, r.subestacion, r.departamento, zonaDe(r), r.actividad, r.resultado,
  r.observaciones, r.tipo, r.numero, r.fecha, r.mesTexto].join(' '));

function registroPred(r, tipo) {
  const res = tipo === 'pruebas' ? r.resultado : null;
  return `<div class="bit-reg" data-q="${esc(qRegistro(r))}"><div class="bit-reg-d">${r.fecha ? r.fecha.slice(8, 10) : '??'}</div><div class="bit-reg-b">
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

/** Buscador: caja + contador. `id` une la caja con su lista (data-bit-lista). */
export function buscador(id, total, ayuda) {
  return `<div class="bit-buscar"><input type="search" data-bit-buscar="${id}" placeholder="${esc(ayuda)}" aria-label="${esc(ayuda)}">
    <span class="bit-cuenta" data-bit-cuenta="${id}">${total} de ${total}</span></div>
    <p class="bit-nota bit-sin-res" data-bit-vacio="${id}" hidden>Nada coincide con la búsqueda.</p>`;
}

/** Segmento «Pruebas eléctricas» o «Termografía»: registros mes a mes, con su buscador. */
function segmento(libro, tipo) {
  const regs = tipo === 'pruebas' ? (libro.pruebas || []) : (libro.termografias || []);
  const id = tipo === 'pruebas' ? 'pe' : 'te';
  const grupos = [...MESES.map((m, i) => [capital(m), regs.filter((r) => r.mes === i)]), ['Sin mes reconocible', regs.filter((r) => r.mes < 0)]]
    .filter(([, rs]) => rs.length)
    .map(([nombre, rs]) => `<div class="bit-mes"><div class="bit-mes-h">${nombre} <span>${rs.length} ${tipo === 'pruebas' ? 'pruebas' : 'termografías'}</span></div>${
      [...rs].sort((a, b) => ((a.fecha || '9999') < (b.fecha || '9999') ? -1 : 1)).map((r) => registroPred(r, tipo)).join('')}</div>`).join('');
  return `${buscador(id, regs.length, tipo === 'pruebas'
    ? 'Buscar: matrícula, subestación, prueba, resultado…' : 'Buscar: matrícula, subestación, zona, mes…')}
    <div data-bit-lista="${id}">${grupos || '<p class="bit-nota">Sin registros.</p>'}</div>`;
}

/** Tarjetas de indicadores por zona. */
function tarjetasZona(zonas) {
  return `<div class="bit-zonas">${zonas.map((z) => {
    const conRes = z.satisfactorias + z.desfavorables;
    const tramo = (k, n) => (n ? `<span style="flex:${n};background:${COLOR_RESULTADO[k]}${k === 'Sin resultado' ? ';color:#5a7297;text-shadow:none' : ''}" title="${k}: ${n}">${n}</span>` : '');
    return `<div class="bit-zona" style="--z:${COLOR_ZONA[z.zona] || '#8e9bb5'}">
      <div class="bit-zona-h">${esc(nombreZona(z.zona))}</div>
      <div class="bit-zona-g">
        <div><b>${z.pruebas}</b><span>pruebas eléctricas</span></div>
        <div><b>${z.termografias}</b><span>termografías</span></div>
        <div><b>${z.equipos}</b><span>equipos · ${z.subestaciones} S/E</span></div>
        <div><b>${millones(z.valor)}</b><span>valor de pruebas</span></div>
        <div><b>${pct(z.satisfactorias, conRes)}</b><span>satisfactorias (${z.satisfactorias} de ${conRes})</span></div>
        <div class="${z.desfavorables ? 'bit-rojo-t' : ''}"><b>${z.desfavorables}</b><span>desfavorables</span></div>
      </div>
      <div class="bit-s100-b" aria-label="Resultado de las pruebas en ${esc(z.zona)}">${tramo('Satisfactoria', z.satisfactorias)}${tramo('Desfavorable', z.desfavorables)}${tramo('Sin resultado', z.sinResultado)}</div>
      ${z.corregidas ? `<p class="bit-nota">${z.corregidas} registros traían ZONA y DEPARTAMENTO cruzados; se cuentan aquí por la columna DEPARTAMENTO.</p>` : ''}
    </div>`;
  }).join('')}</div>
  <div class="bit-leyenda"><span><i style="background:${COLOR_RESULTADO.Satisfactoria}"></i>Satisfactoria</span><span><i style="background:${COLOR_RESULTADO.Desfavorable}"></i>Desfavorable</span><span><i style="background:${COLOR_RESULTADO['Sin resultado']}"></i>Sin resultado o por revisar</span></div>`;
}

/** Listado de equipos con el detalle de sus pruebas, con buscador. */
function listadoEquipos(equipos) {
  const filas = equipos.map((e) => {
    const q = normalizarBusqueda([e.clave, e.subestacion, e.zona, e.tipos.map((t) => t[0]).join(' '),
      e.pruebas.map((p) => `${p.resultado} ${p.observaciones} ${p.numero} ${p.actividad}`).join(' '), e.termografias.length ? 'termografia' : ''].join(' '));
    const tuvoDesf = e.peorResultado === 'Desfavorable' && e.ultimoResultado !== 'Desfavorable';
    return `<div class="bit-equipo" data-q="${esc(q)}">
      <div class="bit-equipo-h"><b>${esc(e.generico ? e.clave : e.matricula)}</b>${e.generico ? '' : ` · ${esc(e.subestacion)}`}
        <span class="bit-chip" style="--c:${COLOR_ZONA[e.zona] || '#8e9bb5'}">${esc(nombreZona(e.zona))}</span>
        ${e.kva ? `<span class="bit-mut bit-sm">${e.kva.toLocaleString('es-CO')} kVA</span>` : ''}</div>
      <div class="bit-chips">
        <span class="bit-chip" style="--c:${COLOR_TIPO.pruebas}">${e.pruebas.length} ${e.pruebas.length === 1 ? 'prueba' : 'pruebas'}</span>
        <span class="bit-chip" style="--c:${COLOR_TIPO.termografias}">${e.termografias.length} ${e.termografias.length === 1 ? 'termografía' : 'termografías'}</span>
        ${e.ultimoResultado ? `<span class="bit-chip" style="--c:${COLOR_RESULTADO[e.ultimoResultado]}">Último: ${esc(e.ultimoResultado)}</span>` : ''}
        ${tuvoDesf ? `<span class="bit-chip" style="--c:${COLOR_RESULTADO.Desfavorable}">Tuvo desfavorable</span>` : ''}
        ${e.valor ? `<span class="bit-chip bit-plata">${pesos(e.valor)}</span>` : ''}
        ${e.primera ? `<span class="bit-chip bit-gris">${esc(e.primera)}${e.ultimaFecha && e.ultimaFecha !== e.primera ? ` → ${esc(e.ultimaFecha)}` : ''}</span>` : ''}
      </div>
      ${e.tipos.length ? `<div class="bit-tipos">${e.tipos.map(([n, c]) => `<span>${esc(n)}${c > 1 ? ` <b>×${c}</b>` : ''}</span>`).join('')}</div>` : '<div class="bit-mut bit-sm">Sin pruebas eléctricas; solo termografía.</div>'}
      ${e.pruebas.length ? `<ul class="bit-ul bit-sm">${e.pruebas.map((p) => `<li>${esc(p.fecha || '—')} · ${esc(p.actividad)} — <span style="color:${p.resultado === 'Desfavorable' ? '#b3261e' : 'inherit'}">${esc(p.resultado)}</span></li>`).join('')}</ul>` : ''}
      ${e.termografias.length ? `<div class="bit-mut bit-sm">Termografías: ${e.termografias.map((t) => esc(t.fecha || '—')).join(' · ')}</div>` : ''}
    </div>`;
  }).join('');
  return `${buscador('eq', equipos.length, 'Buscar equipo: matrícula, subestación, zona, prueba…')}
    <div data-bit-lista="eq" class="bit-equipos">${filas}</div>`;
}

/** Activa los buscadores de la sección (delegación en `raiz`; se llama una vez después de pintar). */
export function activarBuscadores(raiz) {
  if (!raiz || raiz.__bitBuscar) return;
  raiz.__bitBuscar = true;
  raiz.addEventListener('input', (ev) => {
    const caja = ev.target.closest('[data-bit-buscar]');
    if (!caja) return;
    const id = caja.dataset.bitBuscar;
    const lista = raiz.querySelector(`[data-bit-lista="${id}"]`);
    if (!lista) return;
    let vistos = 0; let total = 0;
    for (const el of lista.querySelectorAll('[data-q]')) {
      total++;
      const ok = casaBusqueda(el.dataset.q, caja.value);
      el.hidden = !ok;
      if (ok) vistos++;
    }
    for (const g of lista.querySelectorAll('.bit-mes')) g.hidden = !g.querySelector('[data-q]:not([hidden])');
    const cuenta = raiz.querySelector(`[data-bit-cuenta="${id}"]`);
    if (cuenta) cuenta.textContent = `${vistos} de ${total}`;
    const vacio = raiz.querySelector(`[data-bit-vacio="${id}"]`);
    if (vacio) vacio.hidden = vistos > 0;
  });
}

/** Tablero predictivo. `libroEsp` (opcional) = la última carga especializada, para el seguimiento de lo desfavorable. */
export function pintarPredictivo(libro, libroEsp) {
  const s = resumirPredictivo(libro);
  const avisos = avisosPredictivo(libro);
  if (!s.total) return `<section class="bit-card"><p class="bit-nota">La carga no trae registros de pruebas ni de termografía.</p>
    <ul class="bit-ul">${avisos.map((a) => `<li>${esc(a)}</li>`).join('')}</ul></section>`;
  const seg = seguimientoDesfavorables(libro, libroEsp);
  const zonas = porZona(libro);
  const equipos = equiposPredictivo(libro);
  const sinMes = [...(libro.pruebas || []).filter((r) => r.mes < 0).map((r) => [r, 'pruebas']), ...(libro.termografias || []).filter((r) => r.mes < 0).map((r) => [r, 'termografias'])];
  return `
  <section class="bit-kpis">
    <div class="bit-kpi"><div class="bit-k-l">Registros predictivos</div><div class="bit-k-v">${s.total}</div><div class="bit-k-s">${s.pruebas} pruebas eléctricas · ${s.termografias} termografías</div></div>
    <div class="bit-kpi"><div class="bit-k-l">Equipos inspeccionados</div><div class="bit-k-v">${s.equipos}</div><div class="bit-k-s">${s.equiposPruebas} con pruebas · ${s.equiposTermografia} con termografía · ${s.subestaciones} subestaciones</div></div>
    <div class="bit-kpi bit-teal"><div class="bit-k-l">Valor de las pruebas</div><div class="bit-k-v">${millones(s.valorTotal)}</div><div class="bit-k-s">${pesos(s.valorTotal)} · en ${s.conValor} de ${s.pruebas} pruebas</div></div>
    <div class="bit-kpi bit-azul"><div class="bit-k-l">Pruebas satisfactorias</div><div class="bit-k-v">${pct(s.satisfactorias, s.conResultado)}</div><div class="bit-k-s">${s.satisfactorias} de ${s.conResultado} con resultado · ${s.pruebas - s.conResultado} sin resultado o por revisar</div></div>
    <div class="bit-kpi ${s.desfavorables ? 'bit-rojo' : ''}"><div class="bit-k-l">Hallazgos desfavorables</div><div class="bit-k-v">${s.desfavorables}</div><div class="bit-k-s">${seg.filter((d) => d.intervenciones.length).length} con intervención posterior en la bitácora especializada</div></div>
  </section>

  <section class="bit-card"><h2>Indicadores por zona</h2>${tarjetasZona(zonas)}</section>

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

  <section class="bit-card"><h2>Equipos y pruebas realizadas <small>${equipos.length} equipos · ordenados por zona y subestación · respaldos y bancadas agrupados por subestación</small></h2>
    ${listadoEquipos(equipos)}</section>

  <section class="bit-card"><h2>Valor de las pruebas por mes <small>millones de pesos · solo pruebas con VALOR</small></h2>${barrasValorMes(s.valorPorMes)}</section>

  <div class="bit-g2">
    <section class="bit-card"><h2>Registros por departamento <small>la zona está arriba, en «Indicadores por zona»</small></h2>
      ${barrasH(s.departamentos, { color: '#5a7297', etiqueta: 120, W: 520, fila: 22 })}</section>
    <section class="bit-card"><h2>Subestaciones con más registros</h2>${barrasH(s.subestacionesTop, { color: '#00b8d4', etiqueta: 200, W: 540, fila: 24 })}</section>
  </div>

  <section class="bit-card"><h2>Termografías repetidas al mismo equipo <small>seguimiento de un punto caliente o inspecciones duplicadas</small></h2>
    ${s.repetidasTermografia.length ? barrasH(s.repetidasTermografia, { color: '#ff9500', etiqueta: 160, W: 1100, fila: 26 }) : '<p class="bit-nota">Ningún equipo tiene más de una termografía.</p>'}</section>

  <section class="bit-card bit-alerta"><h2>Calidad del dato <small>lo que conviene corregir en el Excel</small></h2><ul class="bit-ul">${avisos.map((a) => `<li>${esc(a)}</li>`).join('')}</ul></section>

  <section class="bit-card"><h2>Pruebas eléctricas <small>${s.pruebas} registros, mes a mes</small></h2>${segmento(libro, 'pruebas')}</section>

  <section class="bit-card"><h2>Termografía <small>${s.termografias} registros, mes a mes</small></h2>${segmento(libro, 'termografias')}</section>
  <p class="bit-pie">Las pruebas y el resultado se leen de las palabras del Excel (ACTIVIDAD y OBSERVACIONES); el texto original se conserva en cada registro.</p>`;
}
