// Mantenimiento OLTC · tablero en HTML puro (sin DOM ni Firebase): lo usan app.js y el banco local.
import { resumirOltc, avisosOltc, vencimientoDe, valoresFiltro, cumpleFiltros, contarOpciones, FILTROS_OLTC, SIN_DATO, INTERVALOS, CONDICIONES, ESTADOS }
  from '../../domain/mantenimiento_oltc.js';
import { tablaMantenimientos, tablaLecturas, historialHtml, fechaTxt } from './registro.js';
import { normalizarBusqueda, casaBusqueda } from '../../domain/bitacora_predictivo.js';
import { esc, barrasH, dona, COLOR_ZONA } from '../bitacora/graficas.js';

export const ESTADO = {
  vencido: ['Vencido', '#d9362b'], proximo: ['Le toca pronto', '#ff9500'], 'al-dia': ['Al día', '#1cc870'],
  contador: ['Falta la lectura del contador', '#007aff'], 'sin-dato': ['Sin dato para calcular', '#b5c2d8'],
};
const ZONA = { BOLIVAR: 'Bolívar', OCCIDENTE: 'Occidente', ORIENTE: 'Oriente' };
const COND = { 'EN SERVICIO': 'En servicio', RESPALDO: 'Respaldo', MOVIL: 'Móvil', 'FUERA DE LA POSICION': 'Fuera de su posición' };
const COLOR_CONM = { VACUTAP: '#007aff', OILTAP: '#ff9500' };
const NOMBRE_CONM = { VACUTAP: 'En vacío (VACUTAP)', OILTAP: 'En aceite (OILTAP)' };
const miles = (n) => n.toLocaleString('es-CO');
const O = INTERVALOS.OILTAP; const V = INTERVALOS.VACUTAP;
const anios = (n) => `${n} ${n === 1 ? 'año' : 'años'}`;

const barraEstados = (e, total) => `<div class="bit-s100-b">${ESTADOS.filter((k) => e[k]).map((k) => `<span style="width:${(e[k] * 100) / total}%;background:${ESTADO[k][1]}" title="${ESTADO[k][0]}: ${e[k]}">${e[k]}</span>`).join('')}</div>`;
const leyenda = (e) => `<div class="bit-leyenda">${ESTADOS.filter((k) => e[k]).map((k) => `<span><i style="background:${ESTADO[k][1]}"></i>${ESTADO[k][0]} (${e[k]})</span>`).join('')}</div>`;

/** «Venció en 2019», «Le toca el 26/01/2032»… Con solo el año no se inventa el día. */
function cuandoToca(v) {
  if (v.porOperaciones) return `Vencido: pasó de ${miles(v.limite)} operaciones`;
  if (v.estado === 'contador') return 'Depende del contador de operaciones';
  if (!v.vence) return v.estado === 'sin-dato' ? 'Sin dato para calcular' : `Al día: menos de ${miles(v.limite)} operaciones`;
  const f = v.vence.length === 4 ? `en ${v.vence}` : `el ${fechaTxt(v.vence)}`;
  return v.estado === 'vencido' ? `Venció ${f}` : `Le toca ${f}`;
}
/** Operaciones desde el último mantenimiento frente a su límite. */
function operacionesTxt({ ops, limite }) {
  if (!limite) return '—';
  if (ops.exacta) return `${miles(ops.min)} de ${miles(limite)}`;
  if (ops.min) return `Al menos ${miles(ops.min)} de ${miles(limite)}`;
  if (ops.max != null && ops.max < limite) return `Menos de ${miles(limite)}: el contador marca ${miles(ops.max)}`;
  return 'Falta la lectura';
}

function tarjeta(r, hoy, i, puedeRegistrar) {
  const anio = Number(hoy.slice(0, 4)); const v = vencimientoDe(r, hoy); const [nombre, color] = ESTADO[v.estado];
  const q = normalizarBusqueda([r.serie || 'sin serie', r.subestacion, r.zona, r.matricula, r.marca, r.tipo, r.conexion, r.conmutacion, r.anio, r.ultimo ? `mantenido ${r.ultimo}` : '', r.fechaUltimo ? fechaTxt(r.fechaUltimo) : '',
    ...(r.historial || []).flatMap((h) => [h.aliado, h.ingeniero, h.numero]),
    r.aliado, r.ingeniero, r.mando ? `mando ${r.mando}` : '', COND[r.condicion], nombre, cuandoToca(v), r.observacion].join(' '));
  return `<div class="bit-equipo" data-q="${esc(q)}" data-v="${esc(JSON.stringify(valoresFiltro(r, hoy)))}">
    <div class="bit-equipo-h"><b>${esc(r.matricula || 'Sin matrícula')}</b> · ${esc(r.subestacion)}
      <span class="bit-chip" style="--c:${COLOR_ZONA[r.zona] || '#8e9bb5'}">${esc(ZONA[r.zona] || r.zona || 'Sin zona')}</span>
      ${r.condicion === 'EN SERVICIO' ? '' : `<span class="bit-chip bit-aviso">${esc(COND[r.condicion])}</span>`}</div>
    <div class="bit-chips"><span class="bit-chip" style="--c:${color}">${esc(cuandoToca(v))}</span>
      ${r.mando ? `<span class="bit-chip ${r.mando === 'NO OPERATIVO' ? 'bit-mal' : 'bit-ok'}">Mando a motor ${r.mando === 'NO OPERATIVO' ? 'no operativo' : esc(r.mando.toLowerCase())}</span>` : ''}</div>
    <p class="bit-izj-d"><b>${esc(r.marca || '—')} ${esc(r.tipo)}</b> · serie ${r.serie ? `<b>${esc(r.serie)}</b>` : '<span class="bit-mal-t">por confirmar</span>'} · ${esc(NOMBRE_CONM[r.conmutacion] || r.conmutacion || 'conmutación sin dato')}</p>
    <div class="bit-mut bit-sm">${r.anio ? `Fabricado en ${r.anio} (${anios(anio - r.anio)})` : 'Sin año de fabricación'} · ${r.posiciones ?? '—'} posiciones · ${r.ampacidad != null ? `${r.ampacidad.toLocaleString('es-CO')} A` : '— A'} · ${esc((r.conexion || '—').toLowerCase())}</div>
    <div class="bit-mut bit-sm">Último mantenimiento: ${r.ultimo ? (r.fechaUltimo ? fechaTxt(r.fechaUltimo) : r.ultimo) : 'sin registro'} · Operaciones: ${esc(operacionesTxt(v))}${r.lecturas ? ` · contador ${miles(r.operaciones)} el ${fechaTxt(r.lecturas.at(-1).fecha)}` : ''}</div>
    ${historialHtml(r)}
    ${r.observacion ? `<div class="bit-sm oltc-obs">${esc(r.observacion)}</div>` : ''}
    ${puedeRegistrar ? `<button type="button" class="oltc-reg" data-registrar="${i}">Registrar mantenimiento</button> <button type="button" class="oltc-reg" data-lectura="${i}">Anotar contador</button>` : ''}
  </div>`;
}

// Filtros: [nombre, «todos»]. Los tres primeros van junto al buscador; los demás, por columna del Excel.
const FILTRO = {
  zona: ['Zona', 'Todas las zonas'], estado: ['Estado', 'Todos los estados'], cond: ['Condición', 'En servicio y fuera'],
  vence: ['Le toca en', 'Todos los años'], registro: ['Mantenimiento registrado', 'Con y sin registro'],
  subestacion: ['Subestación', 'Todas'], marca: ['Marca', 'Todas'], tipo: ['Tipo', 'Todos'], conmutacion: ['Conmutación', 'Todas'], conexion: ['Conexión', 'Todas'],
  ampacidad: ['Ampacidad', 'Todas'], posiciones: ['Número de posiciones', 'Todos'], anio: ['Año de fabricación', 'Todos'],
  requiere: ['Requiere mantenimiento (Excel)', 'Todos'], ultimo: ['Último mantenimiento', 'Todos'], aliado: ['Aliado ejecutante', 'Todos'],
  ingeniero: ['Ing. de mantenimiento', 'Todos'], mando: ['Mando a motor', 'Todos'], fotos: ['Fotos', 'Todas'], operaciones: ['Número de operaciones', 'Todos'],
  observacion: ['Observación', 'Todas'],
};
const PRINCIPALES = ['zona', 'estado', 'cond'];
const NUMERICO = ['vence', 'ampacidad', 'posiciones', 'anio', 'ultimo', 'operaciones'];
const ORDEN = { estado: ESTADOS, cond: ['EN SERVICIO', 'FUERA', 'RESPALDO', 'MOVIL', 'FUERA DE LA POSICION'] };

function rotulo(k, v, anio) {
  if (v === SIN_DATO) return 'Sin dato';
  if (k === 'zona') return ZONA[v] || v;
  if (k === 'estado') return v === 'proximo' ? `Le toca en ${anio} o ${anio + 1}` : ESTADO[v][0];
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

const nombreEquipo = (r) => `<b>${esc(r.matricula || 'Sin matrícula')}</b><br><span class="bit-mut bit-sm">${esc(titulo(r.subestacion))} · ${esc(ZONA[r.zona] || r.zona || 'Sin zona')}</span>`;
const titulo = (t) => String(t || '').toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
function tablaVencimientos(lista) {
  return `<div class="oltc-tabla oltc-venc"><table><thead><tr><th>Equipo</th><th>Cambiador</th><th>Último mantenimiento</th><th>Cuándo le toca</th><th>Operaciones</th></tr></thead><tbody>
    ${lista.map(({ r, v }) => `<tr><td>${nombreEquipo(r)}</td><td data-l="Cambiador">${esc(r.marca || '—')} ${esc(r.tipo)}</td>
      <td data-l="Último mantenimiento">${r.ultimo ? (r.fechaUltimo ? fechaTxt(r.fechaUltimo) : r.ultimo) : `Sin registro <span class="bit-mut bit-sm">(fabricado en ${r.anio || '—'})</span>`}</td>
      <td data-l="Cuándo le toca"${v.estado === 'vencido' ? ' class="oltc-vencido"' : ''}>${esc(cuandoToca(v))}</td><td data-l="Operaciones">${esc(operacionesTxt(v))}</td></tr>`).join('')}</tbody></table></div>`;
}

/** Tablero completo. `hoy` = 'AAAA-MM-DD'; `mantenimientos` y `lecturas` = lo registrado desde la página; `admin` = puede registrar y anular. */
export function pintarOltc(libro, hoy, { mantenimientos = [], lecturas = [], admin = false } = {}) {
  const anio = Number(hoy.slice(0, 4)); const s = resumirOltc(libro, hoy); const e = s.estados; const avisos = avisosOltc(libro);
  const venc = new Map((libro.registros || []).map((r) => [r, vencimientoDe(r, hoy)]));
  const regs = [...(libro.registros || [])].sort((a, b) => CONDICIONES.indexOf(a.condicion) - CONDICIONES.indexOf(b.condicion)
    || ESTADOS.indexOf(venc.get(a).estado) - ESTADOS.indexOf(venc.get(b).estado) || (venc.get(a).vence || '9999').localeCompare(venc.get(b).vence || '9999') || (a.anio || 9999) - (b.anio || 9999));
  const indice = new Map((libro.registros || []).map((r, i) => [r, i]));
  const valores = regs.map((r) => valoresFiltro(r, hoy));
  const esteAnio = s.proximos.some((x) => x.v.vence.startsWith(String(anio)));
  // Una columna sin ningún dato en el Excel no ofrece filtro; aparece sola cuando se llene.
  const columnas = FILTROS_OLTC.filter((k) => !PRINCIPALES.includes(k) && valores.some((v) => v[k][0] !== SIN_DATO));
  return `
  <section class="bit-kpis oltc-kpis">
    ${kpi('', 'OLTC en servicio', s.enServicio, SERV, s.porZona.filter((z) => z.total).map((z) => detalle({ ...SERV, zona: z.zona || SIN_DATO }, `${ZONA[z.zona] || z.zona || 'Sin zona'} ${z.total}`)).join(' · '))}
    ${kpi('bit-rojo', 'Vencidos', e.vencido, { ...SERV, estado: 'vencido' }, 'programar primero')}
    ${kpi('bit-ambar', esteAnio ? `Les toca en ${anio} o ${anio + 1}` : `Les toca en ${anio + 1}`, e.proximo, { ...SERV, estado: 'proximo' }, 'por los años')}
    ${kpi('bit-teal', 'Al día', e['al-dia'], { ...SERV, estado: 'al-dia' }, `OILTAP: les toca de ${anio + 2} en adelante · ${detalle({ ...SERV, registro: 'Con mantenimiento registrado' }, `${s.conMantenimiento} con mantenimiento registrado`)}`)}
    ${kpi('bit-azul', 'Dependen del contador', e.contador, { ...SERV, estado: 'contador' }, 'VACUTAP; falta la lectura')}
    ${kpi('', 'Sin dato', e['sin-dato'], { ...SERV, estado: 'sin-dato' }, 'falta el año o la conmutación')}
    ${kpi('', 'Fuera de servicio', s.total - s.enServicio, { cond: 'FUERA' }, [['RESPALDO', 'respaldos'], ['MOVIL', 'móviles'], ['FUERA DE LA POSICION', 'por ubicar']]
    .map(([c, t]) => detalle({ cond: c }, `${s.condiciones[c]} ${t}`)).join(' · '))}
  </section>
  <p class="bit-card oltc-regla"><b>En aceite (OILTAP):</b> ${miles(O.operaciones)} operaciones o ${O.anios} años, lo primero que ocurra. <b>En vacío (VACUTAP):</b> ${miles(V.operaciones)} operaciones, sin plazo en años.</p>

  ${s.vencidos.length ? `<section class="bit-card bit-alerta-roja"><h2>Vencidos <small>${s.vencidos.length} en servicio, del más antiguo al más reciente</small></h2>${tablaVencimientos(s.vencidos)}</section>` : ''}
  ${s.porAnio.length ? `<section class="bit-card"><h2>Cuántos tocan cada año <small>en servicio, por el plazo de ${O.anios} años</small></h2>${barrasH(s.porAnio.map(([a, n]) => [String(a), n]), { color: '#007aff', etiqueta: 70, W: 760, fila: 32 })}</section>` : ''}
  ${s.proximos.length ? `<section class="bit-card"><h2>Los próximos <small>${s.proximos.length} hasta ${anio + 2}</small></h2>${tablaVencimientos(s.proximos)}</section>` : ''}

  ${tablaMantenimientos(mantenimientos, admin)}
  ${tablaLecturas(lecturas, admin)}

  <section class="bit-card"><h2>Estado por zona <small>solo los que están en servicio</small></h2>
    <div class="bit-zonas">${s.porZona.filter((z) => z.total).map((z) => `<div class="bit-zona" style="--z:${COLOR_ZONA[z.zona] || '#8e9bb5'}"><div class="bit-zona-h">${esc(ZONA[z.zona] || z.zona || 'Sin zona')}</div>
      <div class="bit-zona-g"><div><b>${z.total}</b><span>en servicio</span></div><div><b>${z.estados.vencido}</b><span>${z.estados.vencido === 1 ? 'vencido' : 'vencidos'}</span></div></div>${barraEstados(z.estados, z.total)}</div>`).join('')}</div>${leyenda(e)}</section>

  ${s.mandoMalo.length ? `<section class="bit-card bit-alerta-roja"><h2>Mando a motor no operativo <small>según la columna ESTADO MANDO MOTOR</small></h2><ul class="bit-ul">${s.mandoMalo.map((r) => `<li><b>${esc(r.matricula)}</b> · ${esc(r.subestacion)} · ${esc(r.marca)} ${esc(r.tipo)}${r.condicion === 'EN SERVICIO' ? '' : ` · ${esc(COND[r.condicion].toLowerCase())}`}</li>`).join('')}</ul></section>` : ''}

  <div class="bit-g2">
    <section class="bit-card"><h2>Mantenimientos registrados por año <small>último de cada conmutador</small></h2>${barrasH(s.mantenidosPorAnio.map(([a, n]) => [String(a), n]), { color: '#1cc870', etiqueta: 70, W: 520, fila: 32 })}
      <h3>Quién los hizo</h3>${barrasH(s.aliados, { color: '#5a7297', etiqueta: 160, W: 520 })}</section>
    <section class="bit-card"><h2>Tecnología y marca</h2><div class="bit-flex">${dona(s.conmutacion, COLOR_CONM, s.enServicio, 'OLTC')}
      <div class="bit-dl">${s.conmutacion.map(([k, n]) => `<div><i style="background:${COLOR_CONM[k] || '#8e9bb5'}"></i><b>${esc(NOMBRE_CONM[k] || k)}</b> ${n}</div>`).join('')}</div></div>
      ${barrasH(s.marcas, { color: '#00b8d4', etiqueta: 140, W: 520 })}</section>
  </div>

  <section class="bit-card oltc-listado" data-oltc="listado"><h2>Listado de OLTC <small>primero los vencidos, del más antiguo al más nuevo</small></h2>
    <div class="oltc-filtros" data-oltc="filtros" data-anio="${anio}">
      <div class="bit-buscar">
        <input type="search" data-oltc="texto" placeholder="Buscar: matrícula, subestación, serie, marca, tipo…" aria-label="Buscar en el listado de OLTC">
        ${PRINCIPALES.map((k) => selector(k, valores, anio)).join('')}
        <span class="bit-cuenta" data-oltc="cuenta" role="status">${s.total} de ${s.total} · ${s.enServicio} en servicio</span></div>
      <div class="oltc-columnas">${columnas.map((k) => `<label><span>${esc(FILTRO[k][0])}</span>${selector(k, valores, anio)}</label>`).join('')}</div>
      <div class="oltc-puestos" data-oltc="puestos" hidden></div></div>
    <p class="bit-nota" data-oltc="vacio" hidden>Ningún OLTC coincide con la búsqueda.</p>
    <div class="bit-equipos" data-oltc="lista">${regs.map((r) => tarjeta(r, hoy, indice.get(r), admin)).join('')}</div></section>

  ${avisos.length ? `<section class="bit-card bit-alerta"><h2>Calidad del dato <small>lo que conviene revisar en el Excel</small></h2><ul class="bit-ul">${avisos.map((a) => `<li>${esc(a)}</li>`).join('')}</ul></section>` : ''}
  <p class="bit-pie">El plazo se cuenta desde el último mantenimiento y, si no hay ninguno registrado, desde la fabricación. Donde el Excel solo trae el año, vence en ese año. Con secado de aceite en línea un OILTAP puede llegar a 150.000 operaciones; el listado no dice cuáles lo tienen, así que se usa ${miles(O.operaciones)}.</p>`;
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
