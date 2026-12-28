// Mantenimiento OLTC · tablero en HTML puro (sin DOM ni Firebase): lo usan app.js y el banco local.
import { resumirOltc, avisosOltc, estadoDe, ANIOS_MANTENIMIENTO, CONDICIONES, ESTADOS } from '../../domain/mantenimiento_oltc.js';
import { normalizarBusqueda, casaBusqueda } from '../../domain/bitacora_predictivo.js';
import { esc, barrasH, dona, COLOR_ZONA } from '../bitacora/graficas.js';

export const ESTADO = {
  requiere: ['Requiere mantenimiento', '#ff9500'], mantenido: ['Con mantenimiento registrado', '#1cc870'],
  reciente: [`Menos de ${ANIOS_MANTENIMIENTO} años`, '#007aff'], 'sin-dato': ['Sin año de fabricación', '#b5c2d8'],
};
const ZONA = { BOLIVAR: 'Bolívar', OCCIDENTE: 'Occidente', ORIENTE: 'Oriente' };
const COND = { 'EN SERVICIO': 'En servicio', RESPALDO: 'Respaldo', MOVIL: 'Móvil', 'FUERA DE LA POSICION': 'Fuera de su posición' };
const COLOR_CONM = { VACUTAP: '#007aff', OILTAP: '#ff9500' };
const NOMBRE_CONM = { VACUTAP: 'En vacío (VACUTAP)', OILTAP: 'En aceite (OILTAP)' };
const pct = (a, b) => (b ? `${Math.round((a * 100) / b)} %` : '—');
const anios = (n) => `${n} ${n === 1 ? 'año' : 'años'}`;

const barraEstados = (e, total) => `<div class="bit-s100-b">${ESTADOS.filter((k) => e[k]).map((k) => `<span style="width:${(e[k] * 100) / total}%;background:${ESTADO[k][1]}" title="${ESTADO[k][0]}: ${e[k]}">${e[k]}</span>`).join('')}</div>`;
const leyenda = (e) => `<div class="bit-leyenda">${ESTADOS.filter((k) => e[k]).map((k) => `<span><i style="background:${ESTADO[k][1]}"></i>${ESTADO[k][0]} (${e[k]})</span>`).join('')}</div>`;

function tarjeta(r, anio) {
  const est = estadoDe(r, anio); const [nombre, color] = ESTADO[est];
  const q = normalizarBusqueda([r.serie || 'sin serie', r.subestacion, r.zona, r.matricula, r.marca, r.tipo, r.conexion, r.conmutacion, r.anio, r.ultimo ? `mantenido ${r.ultimo}` : '',
    r.aliado, r.ingeniero, r.mando ? `mando ${r.mando}` : '', COND[r.condicion], nombre, r.observacion].join(' '));
  return `<div class="bit-equipo" data-q="${esc(q)}" data-zona="${esc(r.zona)}" data-estado="${est}" data-cond="${esc(r.condicion)}">
    <div class="bit-equipo-h"><b>${esc(r.matricula || 'Sin matrícula')}</b> · ${esc(r.subestacion)}
      <span class="bit-chip" style="--c:${COLOR_ZONA[r.zona] || '#8e9bb5'}">${esc(ZONA[r.zona] || r.zona || 'Sin zona')}</span>
      ${r.condicion === 'EN SERVICIO' ? '' : `<span class="bit-chip bit-aviso">${esc(COND[r.condicion])}</span>`}</div>
    <div class="bit-chips"><span class="bit-chip" style="--c:${color}">${nombre}${r.ultimo ? `: ${r.ultimo}` : ''}</span>
      ${r.mando ? `<span class="bit-chip ${r.mando === 'NO OPERATIVO' ? 'bit-mal' : 'bit-ok'}">Mando a motor ${r.mando === 'NO OPERATIVO' ? 'no operativo' : esc(r.mando.toLowerCase())}</span>` : ''}</div>
    <p class="bit-izj-d"><b>${esc(r.marca || '—')} ${esc(r.tipo)}</b> · serie ${r.serie ? `<b>${esc(r.serie)}</b>` : '<span class="bit-mal-t">por confirmar</span>'} · ${esc(NOMBRE_CONM[r.conmutacion] || r.conmutacion || 'conmutación sin dato')}</p>
    <div class="bit-mut bit-sm">${r.anio ? `Fabricado en ${r.anio} (${anios(anio - r.anio)})` : 'Sin año de fabricación'} · ${r.posiciones ?? '—'} posiciones · ${r.ampacidad != null ? `${r.ampacidad.toLocaleString('es-CO')} A` : '— A'} · ${esc((r.conexion || '—').toLowerCase())}${r.operaciones != null ? ` · ${r.operaciones.toLocaleString('es-CO')} operaciones` : ''}</div>
    ${r.ultimo ? `<div class="bit-mut bit-sm">Mantenimiento ${r.ultimo} (hace ${anios(anio - r.ultimo)}) · ${esc(r.aliado || 'sin aliado')}${r.ingeniero ? ` · ${esc(r.ingeniero)}` : ''}</div>` : ''}
    ${r.observacion ? `<div class="bit-sm oltc-obs">${esc(r.observacion)}</div>` : ''}
  </div>`;
}

const opciones = (pares) => pares.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('');

/** Tablero completo. `anio` = año en curso. */
export function pintarOltc(libro, anio) {
  const s = resumirOltc(libro, anio); const e = s.estados; const avisos = avisosOltc(libro);
  const orden = { requiere: 0, 'sin-dato': 1, mantenido: 2, reciente: 3 };
  const regs = [...(libro.registros || [])].sort((a, b) => CONDICIONES.indexOf(a.condicion) - CONDICIONES.indexOf(b.condicion)
    || orden[estadoDe(a, anio)] - orden[estadoDe(b, anio)] || (a.anio || 9999) - (b.anio || 9999));
  return `
  <section class="bit-kpis">
    <div class="bit-kpi"><div class="bit-k-l">OLTC en servicio</div><div class="bit-k-v">${s.enServicio}</div><div class="bit-k-s">${s.porZona.filter((z) => z.total).map((z) => `${esc(ZONA[z.zona] || z.zona || 'Sin zona')} ${z.total}`).join(' · ')}</div></div>
    <div class="bit-kpi bit-ambar"><div class="bit-k-l">Requieren mantenimiento</div><div class="bit-k-v">${e.requiere}</div><div class="bit-k-s">${ANIOS_MANTENIMIENTO} años o más, sin mantenimiento registrado</div></div>
    <div class="bit-kpi bit-teal"><div class="bit-k-l">Con mantenimiento registrado</div><div class="bit-k-v">${e.mantenido}</div><div class="bit-k-s">${pct(e.mantenido, s.enServicio)} de los que están en servicio</div></div>
    <div class="bit-kpi bit-azul"><div class="bit-k-l">Menos de ${ANIOS_MANTENIMIENTO} años</div><div class="bit-k-v">${e.reciente}</div><div class="bit-k-s">${s.proximos.length} cumplen ${ANIOS_MANTENIMIENTO} años en ${anio + 1}${e['sin-dato'] ? ` · ${e['sin-dato']} sin año` : ''}</div></div>
    <div class="bit-kpi"><div class="bit-k-l">Fuera de servicio</div><div class="bit-k-v">${s.total - s.enServicio}</div><div class="bit-k-s">${s.condiciones.RESPALDO} respaldos · ${s.condiciones.MOVIL} móviles · ${s.condiciones['FUERA DE LA POSICION']} por ubicar</div></div>
  </section>

  <section class="bit-card"><h2>Estado por zona <small>solo los que están en servicio</small></h2>
    <div class="bit-zonas">${s.porZona.filter((z) => z.total).map((z) => `<div class="bit-zona" style="--z:${COLOR_ZONA[z.zona] || '#8e9bb5'}"><div class="bit-zona-h">${esc(ZONA[z.zona] || z.zona || 'Sin zona')}</div>
      <div class="bit-zona-g"><div><b>${z.total}</b><span>en servicio</span></div><div><b>${z.estados.requiere}</b><span>requieren mantenimiento</span></div></div>${barraEstados(z.estados, z.total)}</div>`).join('')}</div>${leyenda(e)}</section>

  ${s.mandoMalo.length ? `<section class="bit-card bit-alerta-roja"><h2>Mando a motor no operativo <small>según la columna ESTADO MANDO MOTOR</small></h2><ul class="bit-ul">${s.mandoMalo.map((r) => `<li><b>${esc(r.matricula)}</b> · ${esc(r.subestacion)} · ${esc(r.marca)} ${esc(r.tipo)}${r.condicion === 'EN SERVICIO' ? '' : ` · ${esc(COND[r.condicion].toLowerCase())}`}</li>`).join('')}</ul></section>` : ''}

  <div class="bit-g2">
    <section class="bit-card"><h2>Mantenimientos registrados por año <small>último de cada conmutador</small></h2>${barrasH(s.mantenidosPorAnio.map(([a, n]) => [String(a), n]), { color: '#1cc870', etiqueta: 70, W: 520, fila: 32 })}
      <h3>Quién los hizo</h3>${barrasH(s.aliados, { color: '#5a7297', etiqueta: 160, W: 520 })}</section>
    <section class="bit-card"><h2>Tecnología y marca</h2><div class="bit-flex">${dona(s.conmutacion, COLOR_CONM, s.enServicio, 'OLTC')}
      <div class="bit-dl">${s.conmutacion.map(([k, n]) => `<div><i style="background:${COLOR_CONM[k] || '#8e9bb5'}"></i><b>${esc(NOMBRE_CONM[k] || k)}</b> ${n}</div>`).join('')}</div></div>
      ${barrasH(s.marcas, { color: '#00b8d4', etiqueta: 140, W: 520 })}</section>
  </div>

  <section class="bit-card"><h2>Listado de OLTC <small>primero los que requieren mantenimiento, del más antiguo al más nuevo</small></h2>
    <div class="bit-buscar oltc-filtros">
      <input type="search" data-oltc="texto" placeholder="Buscar: matrícula, subestación, serie, marca, tipo…" aria-label="Buscar en el listado de OLTC">
      <select data-oltc="zona" aria-label="Zona">${opciones([['', 'Todas las zonas'], ...s.porZona.filter((z) => z.zona).map((z) => [z.zona, ZONA[z.zona] || z.zona])])}</select>
      <select data-oltc="estado" aria-label="Estado de mantenimiento">${opciones([['', 'Todos los estados'], ...ESTADOS.map((k) => [k, ESTADO[k][0]])])}</select>
      <select data-oltc="cond" aria-label="Condición">${opciones([['', 'En servicio y fuera'], ...CONDICIONES.map((k) => [k, COND[k]])])}</select>
      <span class="bit-cuenta" data-oltc="cuenta" role="status">${s.total} de ${s.total} · ${s.enServicio} en servicio</span></div>
    <p class="bit-nota" data-oltc="vacio" hidden>Ningún OLTC coincide con la búsqueda.</p>
    <div class="bit-equipos" data-oltc="lista">${regs.map((r) => tarjeta(r, anio)).join('')}</div></section>

  ${avisos.length ? `<section class="bit-card bit-alerta"><h2>Calidad del dato <small>lo que conviene revisar en el Excel</small></h2><ul class="bit-ul">${avisos.map((a) => `<li>${esc(a)}</li>`).join('')}</ul></section>` : ''}
  <p class="bit-pie">Regla del listado: requiere mantenimiento con ${ANIOS_MANTENIMIENTO} años o más desde la fabricación. Los años se cuentan a ${anio}.</p>`;
}

/** Buscador y filtros: se combinan entre sí. Un solo oyente por contenedor, aunque el tablero se repinte. */
export function activarFiltros(raiz) {
  if (!raiz || raiz.__oltcFiltros) return;
  raiz.__oltcFiltros = true;
  const el = (k) => raiz.querySelector(`[data-oltc="${k}"]`);
  raiz.addEventListener('input', (ev) => {
    if (!ev.target.closest('.oltc-filtros')) return;
    const [zona, estado, cond] = ['zona', 'estado', 'cond'].map((k) => el(k).value);
    const tarjetas = [...el('lista').children]; let vistos = 0; let enServicio = 0;
    for (const t of tarjetas) {
      const ok = (!zona || t.dataset.zona === zona) && (!estado || t.dataset.estado === estado) && (!cond || t.dataset.cond === cond)
        && casaBusqueda(t.dataset.q, el('texto').value);
      t.hidden = !ok; if (ok) { vistos += 1; if (t.dataset.cond === 'EN SERVICIO') enServicio += 1; }
    }
    el('cuenta').textContent = `${vistos} de ${tarjetas.length} · ${enServicio} en servicio`;
    el('vacio').hidden = vistos > 0;
  });
}
