// Mantenimiento OLTC · tablero en HTML puro (sin DOM ni Firebase): lo usan app.js y el banco local.
import { resumirOltc, avisosOltc, estadoDe, valoresFiltro, cumpleFiltros, contarOpciones, FILTROS_OLTC, SIN_DATO, ANIOS_MANTENIMIENTO, CONDICIONES, ESTADOS }
  from '../../domain/mantenimiento_oltc.js';
import { tablaMantenimientos, historialHtml, fechaTxt } from './registro.js';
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

function tarjeta(r, anio, i, puedeRegistrar) {
  const est = estadoDe(r, anio); const [nombre, color] = ESTADO[est];
  const q = normalizarBusqueda([r.serie || 'sin serie', r.subestacion, r.zona, r.matricula, r.marca, r.tipo, r.conexion, r.conmutacion, r.anio, r.ultimo ? `mantenido ${r.ultimo}` : '', r.fechaUltimo ? fechaTxt(r.fechaUltimo) : '',
    ...(r.historial || []).flatMap((h) => [h.aliado, h.ingeniero, h.numero]),
    r.aliado, r.ingeniero, r.mando ? `mando ${r.mando}` : '', COND[r.condicion], nombre, r.observacion].join(' '));
  return `<div class="bit-equipo" data-q="${esc(q)}" data-v="${esc(JSON.stringify(valoresFiltro(r, anio)))}">
    <div class="bit-equipo-h"><b>${esc(r.matricula || 'Sin matrícula')}</b> · ${esc(r.subestacion)}
      <span class="bit-chip" style="--c:${COLOR_ZONA[r.zona] || '#8e9bb5'}">${esc(ZONA[r.zona] || r.zona || 'Sin zona')}</span>
      ${r.condicion === 'EN SERVICIO' ? '' : `<span class="bit-chip bit-aviso">${esc(COND[r.condicion])}</span>`}</div>
    <div class="bit-chips"><span class="bit-chip" style="--c:${color}">${nombre}${r.ultimo ? `: ${r.fechaUltimo ? fechaTxt(r.fechaUltimo) : r.ultimo}` : ''}</span>
      ${r.mando ? `<span class="bit-chip ${r.mando === 'NO OPERATIVO' ? 'bit-mal' : 'bit-ok'}">Mando a motor ${r.mando === 'NO OPERATIVO' ? 'no operativo' : esc(r.mando.toLowerCase())}</span>` : ''}</div>
    <p class="bit-izj-d"><b>${esc(r.marca || '—')} ${esc(r.tipo)}</b> · serie ${r.serie ? `<b>${esc(r.serie)}</b>` : '<span class="bit-mal-t">por confirmar</span>'} · ${esc(NOMBRE_CONM[r.conmutacion] || r.conmutacion || 'conmutación sin dato')}</p>
    <div class="bit-mut bit-sm">${r.anio ? `Fabricado en ${r.anio} (${anios(anio - r.anio)})` : 'Sin año de fabricación'} · ${r.posiciones ?? '—'} posiciones · ${r.ampacidad != null ? `${r.ampacidad.toLocaleString('es-CO')} A` : '— A'} · ${esc((r.conexion || '—').toLowerCase())}${r.operaciones != null ? ` · ${r.operaciones.toLocaleString('es-CO')} operaciones` : ''}</div>
    ${historialHtml(r)}
    ${r.observacion ? `<div class="bit-sm oltc-obs">${esc(r.observacion)}</div>` : ''}
    ${puedeRegistrar ? `<button type="button" class="oltc-reg" data-registrar="${i}">Registrar mantenimiento</button>` : ''}
  </div>`;
}

// Filtros: [nombre, «todos»]. Los tres primeros van junto al buscador; los demás, por columna del Excel.
const FILTRO = {
  zona: ['Zona', 'Todas las zonas'], estado: ['Estado', 'Todos los estados'], cond: ['Condición', 'En servicio y fuera'],
  subestacion: ['Subestación', 'Todas'], marca: ['Marca', 'Todas'], tipo: ['Tipo', 'Todos'], conmutacion: ['Conmutación', 'Todas'], conexion: ['Conexión', 'Todas'],
  ampacidad: ['Ampacidad', 'Todas'], posiciones: ['Número de posiciones', 'Todos'], anio: ['Año de fabricación', 'Todos'],
  requiere: ['Requiere mantenimiento (Excel)', 'Todos'], ultimo: ['Último mantenimiento', 'Todos'], aliado: ['Aliado ejecutante', 'Todos'],
  ingeniero: ['Ing. de mantenimiento', 'Todos'], mando: ['Mando a motor', 'Todos'], fotos: ['Fotos', 'Todas'], operaciones: ['Número de operaciones', 'Todos'],
  observacion: ['Observación', 'Todas'],
};
const PRINCIPALES = ['zona', 'estado', 'cond'];
const NUMERICO = ['ampacidad', 'posiciones', 'anio', 'ultimo', 'operaciones'];
const ORDEN = { estado: ['requiere', 'mantenido', 'reciente', 'proximo', 'sin-dato'], cond: ['EN SERVICIO', 'FUERA', 'RESPALDO', 'MOVIL', 'FUERA DE LA POSICION'] };

function rotulo(k, v, anio) {
  if (v === SIN_DATO) return 'Sin dato';
  if (k === 'zona') return ZONA[v] || v;
  if (k === 'estado') return v === 'proximo' ? `Cumplen ${ANIOS_MANTENIMIENTO} años en ${anio + 1}` : ESTADO[v][0];
  if (k === 'cond') return v === 'FUERA' ? 'Fuera de servicio (todos)' : COND[v];
  if (k === 'conmutacion') return NOMBRE_CONM[v] || v;
  if (k === 'ampacidad') return `${Number(v).toLocaleString('es-CO')} A`;
  if (k === 'operaciones') return Number(v).toLocaleString('es-CO');
  return v;
}

/** Opciones de un filtro con cuántos quedarían en cada una; la elegida nunca desaparece. */
function opciones(k, lista, filtros, anio) {
  const m = contarOpciones(lista, filtros, k); const elegida = filtros[k] || '';
  if (elegida && !m.has(elegida)) m.set(elegida, 0);
  const pos = (v) => (v === SIN_DATO ? 1e9 : ORDEN[k] ? ORDEN[k].indexOf(v) : NUMERICO.includes(k) ? Number(v) : 0);
  const claves = [...m.keys()].sort((a, b) => pos(a) - pos(b) || a.localeCompare(b, 'es', { numeric: true }));
  return `<option value="">${esc(FILTRO[k][1])}</option>${claves.map((v) => `<option value="${esc(v)}"${v === elegida ? ' selected' : ''}>${esc(rotulo(k, v, anio))} (${m.get(v)})</option>`).join('')}`;
}
const selector = (k, lista, anio) => `<select data-filtro="${k}" aria-label="${esc(FILTRO[k][0])}">${opciones(k, lista, {}, anio)}</select>`;

/** Botón que pone un filtro (tarjetas de arriba y sus detalles). */
const boton = (filtro, html, clase) => `<button type="button" class="${clase}" aria-pressed="false" data-poner="${esc(JSON.stringify(filtro))}">${html}</button>`;
const SERV = { cond: 'EN SERVICIO' };
const kpi = (color, nombre, valor, filtro, detalle) => `<div class="bit-kpi oltc-kpi ${color}">${boton(filtro, `<span class="bit-k-l">${nombre}</span><span class="bit-k-v">${valor}</span>`, 'oltc-kpi-b')}
      <div class="bit-k-s">${detalle}</div></div>`;
const detalle = (filtro, txt) => boton(filtro, esc(txt), 'oltc-det');

/** Tablero completo. `anio` = año en curso; `mantenimientos` = lo registrado desde la página; `admin` = puede registrar y anular. */
export function pintarOltc(libro, anio, { mantenimientos = [], admin = false } = {}) {
  const s = resumirOltc(libro, anio); const e = s.estados; const avisos = avisosOltc(libro);
  const orden = { requiere: 0, 'sin-dato': 1, mantenido: 2, reciente: 3 };
  const regs = [...(libro.registros || [])].sort((a, b) => CONDICIONES.indexOf(a.condicion) - CONDICIONES.indexOf(b.condicion)
    || orden[estadoDe(a, anio)] - orden[estadoDe(b, anio)] || (a.anio || 9999) - (b.anio || 9999));
  const indice = new Map((libro.registros || []).map((r, i) => [r, i]));
  const valores = regs.map((r) => valoresFiltro(r, anio));
  // Una columna sin ningún dato en el Excel no ofrece filtro; aparece sola cuando se llene.
  const columnas = FILTROS_OLTC.filter((k) => !PRINCIPALES.includes(k) && valores.some((v) => v[k][0] !== SIN_DATO));
  return `
  <section class="bit-kpis">
    ${kpi('', 'OLTC en servicio', s.enServicio, SERV, s.porZona.filter((z) => z.total).map((z) => detalle({ ...SERV, zona: z.zona || SIN_DATO }, `${ZONA[z.zona] || z.zona || 'Sin zona'} ${z.total}`)).join(' · '))}
    ${kpi('bit-ambar', 'Requieren mantenimiento', e.requiere, { ...SERV, estado: 'requiere' }, `${ANIOS_MANTENIMIENTO} años o más, sin mantenimiento registrado`)}
    ${kpi('bit-teal', 'Con mantenimiento registrado', e.mantenido, { ...SERV, estado: 'mantenido' }, `${pct(e.mantenido, s.enServicio)} de los que están en servicio`)}
    ${kpi('bit-azul', `Menos de ${ANIOS_MANTENIMIENTO} años`, e.reciente, { ...SERV, estado: 'reciente' }, detalle({ ...SERV, estado: 'proximo' }, `${s.proximos.length} cumplen ${ANIOS_MANTENIMIENTO} años en ${anio + 1}`)
    + (e['sin-dato'] ? ` · ${detalle({ ...SERV, estado: 'sin-dato' }, `${e['sin-dato']} sin año`)}` : ''))}
    ${kpi('', 'Fuera de servicio', s.total - s.enServicio, { cond: 'FUERA' }, [['RESPALDO', 'respaldos'], ['MOVIL', 'móviles'], ['FUERA DE LA POSICION', 'por ubicar']]
    .map(([c, t]) => detalle({ cond: c }, `${s.condiciones[c]} ${t}`)).join(' · '))}
  </section>

  ${tablaMantenimientos(mantenimientos, admin)}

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

  <section class="bit-card oltc-listado" data-oltc="listado"><h2>Listado de OLTC <small>primero los que requieren mantenimiento, del más antiguo al más nuevo</small></h2>
    <div class="oltc-filtros" data-oltc="filtros" data-anio="${anio}">
      <div class="bit-buscar">
        <input type="search" data-oltc="texto" placeholder="Buscar: matrícula, subestación, serie, marca, tipo…" aria-label="Buscar en el listado de OLTC">
        ${PRINCIPALES.map((k) => selector(k, valores, anio)).join('')}
        <span class="bit-cuenta" data-oltc="cuenta" role="status">${s.total} de ${s.total} · ${s.enServicio} en servicio</span></div>
      <div class="oltc-columnas">${columnas.map((k) => `<label><span>${esc(FILTRO[k][0])}</span>${selector(k, valores, anio)}</label>`).join('')}</div>
      <div class="oltc-puestos" data-oltc="puestos" hidden></div></div>
    <p class="bit-nota" data-oltc="vacio" hidden>Ningún OLTC coincide con la búsqueda.</p>
    <div class="bit-equipos" data-oltc="lista">${regs.map((r) => tarjeta(r, anio, indice.get(r), admin)).join('')}</div></section>

  ${avisos.length ? `<section class="bit-card bit-alerta"><h2>Calidad del dato <small>lo que conviene revisar en el Excel</small></h2><ul class="bit-ul">${avisos.map((a) => `<li>${esc(a)}</li>`).join('')}</ul></section>` : ''}
  <p class="bit-pie">Regla del listado: requiere mantenimiento con ${ANIOS_MANTENIMIENTO} años o más desde la fabricación. Los años se cuentan a ${anio}.</p>`;
}

/** Buscador, filtros y tarjetas. Los filtros se combinan entre sí; una tarjeta pone SOLO los suyos, para que el listado muestre
 *  justo su número. Un solo juego de oyentes por contenedor, aunque el tablero se repinte. */
export function activarFiltros(raiz) {
  if (!raiz || raiz.__oltcFiltros) return;
  raiz.__oltcFiltros = true;
  const el = (k) => raiz.querySelector(`[data-oltc="${k}"]`);
  const selectores = () => [...raiz.querySelectorAll('[data-filtro]')];
  const leer = () => Object.fromEntries(selectores().filter((x) => x.value).map((x) => [x.dataset.filtro, x.value]));
  const clave = (o) => FILTROS_OLTC.map((k) => o[k] || '').join('|');

  const aplicar = (filtros) => {
    const anio = Number(el('filtros').dataset.anio); const busca = el('texto').value;
    const tarjetas = [...el('lista').children].map((t) => ({ t, v: JSON.parse(t.dataset.v), casa: casaBusqueda(t.dataset.q, busca) }));
    let vistos = 0; let enServicio = 0;
    for (const { t, v, casa } of tarjetas) {
      const ok = casa && cumpleFiltros(v, filtros);
      t.hidden = !ok; if (ok) { vistos += 1; if (v.cond[0] === 'EN SERVICIO') enServicio += 1; }
    }
    const lista = tarjetas.filter((x) => x.casa).map((x) => x.v);
    for (const x of selectores()) {
      const k = x.dataset.filtro; x.innerHTML = opciones(k, lista, filtros, anio); x.value = filtros[k] || '';
    }
    for (const b of raiz.querySelectorAll('[data-poner]')) b.setAttribute('aria-pressed', String(!busca.trim() && clave(JSON.parse(b.dataset.poner)) === clave(filtros)));
    const puestos = Object.keys(filtros);
    el('puestos').hidden = !puestos.length && !busca.trim();
    el('puestos').innerHTML = `${puestos.map((k) => `<button type="button" class="oltc-chip" data-quitar="${k}" aria-label="Quitar el filtro ${esc(FILTRO[k][0])}">${esc(FILTRO[k][0])}: <b>${esc(rotulo(k, filtros[k], anio))}</b> ✕</button>`).join('')}
      <button type="button" class="oltc-chip oltc-limpiar" data-quitar="">Quitar todos los filtros</button>`;
    el('cuenta').textContent = `${vistos} de ${tarjetas.length} · ${enServicio} en servicio`;
    el('vacio').hidden = vistos > 0;
  };

  raiz.addEventListener('input', (ev) => { if (ev.target.closest('.oltc-filtros')) aplicar(leer()); });
  raiz.addEventListener('click', (ev) => {
    const poner = ev.target.closest('[data-poner]'); const quitar = ev.target.closest('[data-quitar]');
    if (poner) {
      const yaPuesto = poner.getAttribute('aria-pressed') === 'true';
      el('texto').value = ''; aplicar(yaPuesto ? {} : JSON.parse(poner.dataset.poner));
      // En el celular los filtros ocupan toda la pantalla: baja hasta los resultados.
      if (!yaPuesto) el(window.innerWidth <= 700 ? 'puestos' : 'listado').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (quitar) {
      const f = leer(); const k = quitar.dataset.quitar;
      if (!k) el('texto').value = '';
      if (k) delete f[k]; aplicar(k ? f : {});
      (el('puestos').querySelector('button:not(.oltc-limpiar)') || el('texto')).focus({ preventScroll: true });
    }
  });
}
