// Bitácora de transformadores AT · pantalla. La página pages/bitacora.html la carga con import() (L-102).
// Tres pestañas: las dos primeras (orden del Ingeniero, 2026-12-21): «Mantenimiento especializado» (libro BITACORA TRAFOS AT, solo su
// hoja Ejecucion_TX → `bitacora_cargas`) y «Mantenimiento predictivo» (libro BITACORA DE PREDICTIVO: pruebas eléctricas
// y termografía → `bitacora_predictivo_cargas`). Arriba, el AÑO (2026-12-28): de cada colección se muestra la última carga de
// ese año, que sale de las fechas de sus registros (domain/bitacora_anios.js); nada se borra ni se pisa.
// Solo un administrador con perfil activo ve los paneles «Cargar Excel». Los datos viven en Firestore, nunca en este
// repositorio público. Las pestañas son radios + CSS: se ven y cambian aunque falle el JavaScript de la página.
import { collection, query, orderBy, limit, startAfter, getDocs, addDoc, serverTimestamp }
  from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { getDbSafe } from '../../firebase-init.js';
import {
  COL_CARGAS, MESES, leerLibro, avisosDe, resumir, registrosDelMes, pesos, millones, equiposEspecializado, resumenOrdenes,
  NOMBRE_ORDEN, pendienteDe,
} from '../../domain/bitacora.js';
import {
  COL_CARGAS_PRED, leerLibroPredictivo, resumirPredictivo, avisosPredictivo,
} from '../../domain/bitacora_predictivo.js';
import {
  esc, barrasMesGrupo, barrasValorMes, barrasH, dona, barra100, COLOR_GRUPO, COLOR_CONDICION, COLOR_ZONA,
} from './graficas.js';
import { pintarPredictivo, activarBuscadores, buscador } from './predictivo.js';
import { normalizarBusqueda } from '../../domain/bitacora_predictivo.js';
import {
  COL_CARGAS_IZAJE, MAX_CARGAS_IZAJE, leerLibroIzaje, unirCargasIzaje, resumirIzaje, avisosIzaje,
} from '../../domain/bitacora_izaje.js';
import { pintarIzaje } from './izaje.js';
import { anioDe, cuentaPorAnio, ultimaPorAnio, unirPorAnio, aniosDe, anioInicial } from '../../domain/bitacora_anios.js';

const SHEETJS_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
let _sheetjs = null;
function cargarSheetJS() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  if (_sheetjs) return _sheetjs;
  _sheetjs = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = SHEETJS_CDN; s.async = true;
    s.onload = () => (window.XLSX ? res(window.XLSX) : rej(new Error('El lector de Excel no quedó disponible.')));
    s.onerror = () => { _sheetjs = null; rej(new Error('No se pudo descargar el lector de Excel (¿sin internet?).')); };
    document.head.appendChild(s);
  });
  return _sheetjs;
}

function esperarSesion(ms = 30000) {
  if (window.__sgmSession) return Promise.resolve(window.__sgmSession);
  return new Promise((res) => {
    const t = setTimeout(() => res(window.__sgmSession || null), ms);
    window.addEventListener('sgm:session-ready', () => { clearTimeout(t); res(window.__sgmSession || null); }, { once: true });
  });
}

const pct = (a, b) => (b ? `${Math.round((a * 100) / b)} %` : '—');
const fechaCorta = (ts) => {
  const d = ts?.toDate ? ts.toDate() : null;
  return d ? d.toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Bogota' }) : '—';
};
const capital = (s) => s.charAt(0) + s.slice(1).toLowerCase();

/** Las secciones. `id` = prefijo de sus data-bit; `col` = colección; `leer` = hojas → libro; `unir` = varias cargas → una. */
const SECCIONES = [
  {
    id: 'esp', titulo: 'Mantenimiento especializado', col: COL_CARGAS,
    ayuda: 'Archivo <code>BITACORA TRAFOS AT ….xlsx</code>. Se lee solo la hoja <code>Ejecucion_TX</code>; las demás hojas del libro no se tienen en cuenta.',
    leer: leerLibro,
    resumenCarga: (l) => { const s = resumir(l); return { n: s.total, texto: `<b>${s.total}</b> registros, ${s.equipos} equipos, ${millones(s.valorTotal)} registrados · ${avisosDe(l).length} avisos de calidad` }; },
  },
  {
    id: 'pred', titulo: 'Mantenimiento predictivo', col: COL_CARGAS_PRED,
    ayuda: 'Archivo <code>BITACORA DE PREDICTIVO … - TRANSFORMADORES.xlsx</code> con la hoja de pruebas eléctricas (su nombre dice «Pruebas») y la de termografía (dice «Termografia»).',
    leer: leerLibroPredictivo,
    resumenCarga: (l) => { const s = resumirPredictivo(l); return { n: s.total, texto: `<b>${s.pruebas}</b> pruebas eléctricas y <b>${s.termografias}</b> termografías, ${s.equipos} equipos, ${millones(s.valorTotal)} en pruebas · ${s.desfavorables} desfavorables · ${avisosPredictivo(l).length} avisos de calidad` }; },
  },
  {
    // Cada archivo trae un periodo (un trimestre), no el año: se leen varias cargas y se unen (ADR-281).
    id: 'izaje', titulo: 'Izaje y transporte', col: COL_CARGAS_IZAJE, cuantas: MAX_CARGAS_IZAJE, unir: unirCargasIzaje,
    ayuda: 'Plantilla de ODT del contratista de izaje. Se leen solo la hoja de datos y la de verificación (de ahí sale el número de ODT); las listas de personas y correos de la plantilla no se leen ni se guardan. Un archivo de otro periodo se suma a lo ya cargado; el mismo periodo cargado de nuevo lo reemplaza.',
    leer: leerLibroIzaje,
    resumenCarga: (l) => { const s = resumirIzaje(l); return { n: s.total, texto: `<b>${s.total}</b> operaciones del ${esc(s.primera || '—')} al ${esc(s.ultima || '—')}, ${s.subestaciones} subestaciones · ${avisosIzaje(l).length} avisos de calidad` }; },
  },
];

/** Botones de año. El que está puesto manda en las tres pestañas. */
export function pintarAnios(anios, actual) {
  return anios.map((a) => `<input type="radio" name="bit-anio" id="bit-a-${a}" class="bit-radio" value="${a}"${a === actual ? ' checked' : ''}>
    <label for="bit-a-${a}" class="bit-pestana bit-anio">${a}</label>`).join('');
}

export function marco() {
  const pestanas = SECCIONES.map((s, i) => `<input type="radio" name="bit-pestana" id="bit-p-${s.id}" class="bit-radio"${i === 0 ? ' checked' : ''}>
    <label for="bit-p-${s.id}" class="bit-pestana">${s.titulo}</label>`).join('');
  const paneles = SECCIONES.map((s) => `<div class="bit-panel" data-panel="${s.id}">
    <section class="bit-carga" data-bit="${s.id}-carga" hidden>
      <h2>Cargar el Excel · ${s.titulo}</h2>
      <p class="bit-ayuda">${s.ayuda} Primero se muestra lo que se leyó; se guarda solo al confirmar. El año sale de las fechas del archivo: cargar un año no cambia los demás. La carga anterior no se borra${s.unir ? '' : ': queda guardada y la nueva pasa a ser la que se ve en su año'}.</p>
      <input type="file" accept=".xlsx,.xlsm,.xls,.xlsb" data-bit="${s.id}-archivo" aria-label="Archivo Excel · ${s.titulo}">
      <div data-bit="${s.id}-previa" class="bit-previa" role="status" aria-live="polite"></div>
    </section>
    <p class="bit-origen" data-bit="${s.id}-origen"></p>
    <div data-bit="${s.id}-cuerpo"><p class="bit-nota">Cargando…</p></div>
  </div>`).join('');
  return `<div class="bit-pestanas bit-anios" role="group" aria-label="Año de la bitácora" data-bit="anios" hidden></div>
  <div class="bit-pestanas" role="group" aria-label="Sección de la bitácora">${pestanas}</div>${paneles}`;
}

/** Tablero ESPECIALIZADO a partir del libro (lo que devolvió `leerLibro` o lo guardado en Firestore). */
export function pintarTablero(libro) {
  const s = resumir(libro);
  const avisos = avisosDe(libro);
  if (!s.total) return `<section class="bit-card"><p class="bit-nota">La carga no trae registros en la hoja Ejecucion_TX.</p>
    <ul class="bit-ul">${avisos.map((a) => `<li>${esc(a)}</li>`).join('')}</ul></section>`;
  const bt = s.porGrupo.BT || 0;
  const regsConValor = (g) => s.valorPorGrupo.find((x) => x[0] === g)?.[2] ?? 0;
  const listado = MESES.map((m, i) => {
    const rs = registrosDelMes(libro, i);
    if (!rs.length) return '';
    const v = rs.reduce((a, r) => a + (r.valor || 0), 0);
    return `<div class="bit-mes"><div class="bit-mes-h">${capital(m)} <span>${rs.length} registros${v ? ` · ${millones(v)}` : ''}</span></div>${rs.map(registro).join('')}</div>`;
  }).join('');
  const sinMes = (libro.registros || []).filter((r) => r.mes < 0);
  return `
  <section class="bit-kpis">
    <div class="bit-kpi"><div class="bit-k-l">Registros de ejecución</div><div class="bit-k-v">${s.total}</div><div class="bit-k-s">hoja Ejecucion_TX${s.ultimo ? ` · último ${esc(s.ultimo.fecha)}` : ''}</div></div>
    <div class="bit-kpi"><div class="bit-k-l">Equipos intervenidos</div><div class="bit-k-v">${s.equipos}</div><div class="bit-k-s">matrículas distintas · ${s.subestaciones} subestaciones</div></div>
    <div class="bit-kpi bit-teal"><div class="bit-k-l">Valor registrado</div><div class="bit-k-v">${millones(s.valorTotal)}</div><div class="bit-k-s">${pesos(s.valorTotal)} · en ${s.conValor} de ${s.total} registros</div></div>
    <div class="bit-kpi bit-azul"><div class="bit-k-l">Ejecutado por brigada (BT)</div><div class="bit-k-v">${pct(bt, s.total)}</div><div class="bit-k-s">${bt} registros · el resto por contratistas G1·G2·G3</div></div>
    <div class="bit-kpi ${s.conInforme / s.total < 0.8 ? 'bit-ambar' : ''}"><div class="bit-k-l">Con informe</div><div class="bit-k-v">${pct(s.conInforme, s.total)}</div><div class="bit-k-s">${s.conInforme} de ${s.total} · ficha técnica ${s.conFicha} de ${s.total}</div></div>
  </section>

  <section class="bit-card"><h2>Ritmo del año <small>registros por mes, por grupo ejecutor</small></h2>${barrasMesGrupo(s.porMesGrupo, s.porGrupo)}
    ${sinMes.length ? `<p class="bit-nota">${sinMes.length} registros sin un MES reconocible no aparecen en esta gráfica.</p>` : ''}</section>

  <div class="bit-g2">
    <section class="bit-card"><h2>Qué se hizo <small>familias de labor (agrupadas por palabras clave de ACTIVIDAD)</small></h2>${barrasH(s.familias)}</section>
    <section class="bit-card"><h2>Estado del equipo intervenido <small>CONDICION 1–5 (MO.00418: 5 = crítica)</small></h2>
      ${barrasH(s.condicion.map(([k, v]) => [`Condición ${k}`, v]), { colorDe: (k) => COLOR_CONDICION[k.replace('Condición ', '')], etiqueta: 120, W: 520 })}
      <p class="bit-nota">${s.condicionCritica} registros sobre equipos en condición 4 o 5.</p></section>
  </div>

  <section class="bit-card"><h2>Dinero ejecutado por mes <small>millones de pesos · solo registros con VALOR</small></h2>${barrasValorMes(s.valorPorMes)}
    ${s.valorPorMes.some((v, i) => !v && Object.values(s.porMesGrupo[i]).some(Boolean))
      ? `<p class="bit-nota">Meses con trabajos pero sin VALOR en el Excel: ${s.valorPorMes.map((v, i) => (!v && Object.values(s.porMesGrupo[i]).some(Boolean) ? capital(MESES[i]) : null)).filter(Boolean).join(', ')}.</p>` : ''}</section>

  <div class="bit-g2">
    <section class="bit-card"><h2>Valor por grupo ejecutor</h2><div class="bit-flex">${dona(s.valorPorGrupo.map(([g, v]) => [g, v]), COLOR_GRUPO, millones(s.valorTotal), 'total')}
      <div class="bit-dl">${s.valorPorGrupo.map(([g, v]) => `<div><i style="background:${COLOR_GRUPO[g] || '#8e9bb5'}"></i><b>${esc(g)}</b> ${pesos(v)} <span class="bit-mut">(${pct(v, s.valorTotal)} · ${regsConValor(g)} reg.)</span></div>`).join('')}
      <div class="bit-mut bit-mt">Aliados: ${s.aliados.map(([a, n]) => `${esc(a)} ${n}`).join(' · ')}</div></div></div></section>
    <section class="bit-card"><h2>Valor por familia de labor</h2>${barrasH(s.valorPorFamilia, { color: '#30d1b0', fmt: (v) => `${Math.round(v / 1e6).toLocaleString('es-CO')} M`, etiqueta: 250, W: 600 })}</section>
  </div>

  <div class="bit-g2">
    <section class="bit-card"><h2>Dónde <small>registros por zona y departamento</small></h2>
      <div class="bit-flex">${dona(s.zonas, COLOR_ZONA, s.total, 'registros')}<div class="bit-dl">${s.zonas.map(([z, n]) => `<div><i style="background:${COLOR_ZONA[z] || '#8e9bb5'}"></i><b>${esc(z)}</b> ${n}</div>`).join('')}</div></div>
      ${barrasH(s.departamentos, { color: '#5a7297', etiqueta: 120, W: 520, fila: 22 })}</section>
    <section class="bit-card"><h2>Subestaciones con más registros</h2>${barrasH(s.subestacionesTop, { color: '#00b8d4', etiqueta: 200, W: 540, fila: 24 })}</section>
  </div>

  <section class="bit-card"><h2>Equipos más intervenidos <small>los 10 con más registros</small></h2>
    <div class="bit-eqs">${s.equiposTop.map((e) => `<div class="bit-eq"><div class="bit-eq-n">${e.n}</div><div><b>${esc(e.matricula)}</b>
      <div class="bit-mut">${esc(e.subestacion)}${e.valor ? ` · ${millones(e.valor)}` : ''}</div><div class="bit-mut bit-sm">${e.familias.map(esc).join(' · ')}</div></div></div>`).join('')}</div>
    <p class="bit-nota">Varios registros del mismo equipo pueden ser cortes mensuales de una misma labor (por ejemplo, un secado en línea facturado mes a mes).</p></section>

  ${listadoIntervenidos(libro)}

  <div class="bit-g2">
    <section class="bit-card"><h2>Cierre documental <small>columnas INFORME · FICHA TECNICA · RATIO</small></h2>
      ${barra100('Informe', s.informe)}${barra100('Ficha técnica', s.ficha)}${barra100('Ratio', s.ratio)}
      <div class="bit-leyenda"><span><i style="background:#1cc870"></i>SI</span><span><i style="background:#ff3b30"></i>NO</span><span><i style="background:#b5c2d8"></i>N/A</span><span><i style="background:#e3e9f3"></i>sin dato</span></div>
      <p class="bit-nota"><b>${s.pendientesDoc}</b> registros con informe o ficha en «NO»; <b>${s.sinCierre}</b> sin ningún dato de cierre.</p></section>
    <section class="bit-card"><h2>Tipo de orden y reemplazos</h2>
      <div class="bit-mini">${s.tipos.map(([k, v]) => `<div class="bit-mk"><div class="bit-k-v">${v}</div><div class="bit-k-l2">${k === 'CON' ? 'Consignación (CON)' : k === 'ODT' ? 'Orden de trabajo (ODT)' : k === 'EME' ? 'Emergencia (EME)' : esc(k)}</div></div>`).join('')}</div>
      <h3>${s.nReemplazos} reemplazos de componentes</h3>
      <ul class="bit-ul">${s.reemplazos.map(([k, v]) => `<li>${esc(k)} <b>×${v}</b></li>`).join('') || '<li>Ninguno.</li>'}</ul></section>
  </div>

  <section class="bit-card bit-alerta"><h2>Calidad del dato <small>lo que conviene corregir en el Excel</small></h2><ul class="bit-ul">${avisos.map((a) => `<li>${esc(a)}</li>`).join('')}</ul></section>

  <section class="bit-card"><h2>Bitácora completa <small>${s.total} registros, mes a mes</small></h2>${listado}
    ${sinMes.length ? `<div class="bit-mes"><div class="bit-mes-h">Sin mes reconocible <span>${sinMes.length} registros</span></div>${sinMes.map(registro).join('')}</div>` : ''}</section>
  <p class="bit-pie">Las familias de labor son una agrupación automática por palabras clave del texto de ACTIVIDAD; el texto original se conserva en cada registro.</p>`;
}

const ordenTxt = (tipo, numero) => `${NOMBRE_ORDEN[tipo] || tipo || 'Orden'} ${numero}`;
const COLOR_ORDEN = { CON: '#00b8d4', ODT: '#7e57ff', EME: '#ff3b30' };

/** Listado de equipos intervenidos: cuántas veces y con qué consignación u ODT (2026-12-21). Buscador `ee`. */
function listadoIntervenidos(libro) {
  const eq = equiposEspecializado(libro);
  const t = resumenOrdenes(libro);
  const tarjetas = eq.map((e) => {
    const q = normalizarBusqueda([e.clave, e.subestacion, e.departamento, e.zona, e.familias.join(' '),
      e.intervenciones.map((x) => `${x.actividad} ${x.tipo} ${NOMBRE_ORDEN[x.tipo] || ''} ${x.numero} ${x.aliado} ${x.grupo}`).join(' '),
      e.sinNumero ? 'sin numero de orden' : ''].join(' '));
    return `<div class="bit-equipo" data-q="${esc(q)}">
      <div class="bit-equipo-h"><span class="bit-veces">${e.veces}</span><b>${esc(e.generico ? e.clave : e.matricula)}</b>${e.generico ? '' : ` · ${esc(e.subestacion)}`}
        ${e.zona ? `<span class="bit-chip" style="--c:${COLOR_ZONA[e.zona] || '#8e9bb5'}">${esc(e.zona === 'BOLIVAR' ? 'Bolívar' : capital(e.zona))}</span>` : ''}
        ${e.kva ? `<span class="bit-mut bit-sm">${e.kva.toLocaleString('es-CO')} kVA</span>` : ''}</div>
      <div class="bit-chips">
        <span class="bit-chip bit-gris">${e.veces} ${e.veces === 1 ? 'intervención' : 'intervenciones'}</span>
        ${e.ordenes.map((o) => `<span class="bit-chip" style="--c:${COLOR_ORDEN[o.tipo] || '#8e9bb5'}">${esc(ordenTxt(o.tipo, o.numero))}${o.veces > 1 ? ` <b>×${o.veces}</b>` : ''}</span>`).join('')}
        ${e.sinNumero ? `<span class="bit-chip bit-aviso">${e.sinNumero} sin número de orden</span>` : ''}
        ${e.valor ? `<span class="bit-chip bit-plata">${pesos(e.valor)}</span>` : ''}
        ${e.primera ? `<span class="bit-chip bit-gris">${esc(e.primera)}${e.ultimaFecha !== e.primera ? ` → ${esc(e.ultimaFecha)}` : ''}</span>` : ''}
      </div>
      <ul class="bit-ul bit-sm">${e.intervenciones.map((x) => `<li>${esc(x.fecha || '—')} · ${esc(x.actividad)} — <b>${x.numero ? esc(ordenTxt(x.tipo, x.numero)) : `<span class="bit-mal-t">${esc(x.tipo && x.tipo !== 'N/A' ? NOMBRE_ORDEN[x.tipo] || x.tipo : 'Orden')} sin número</span>`}</b>${x.aliado ? ` <span class="bit-mut">· ${esc(x.aliado)}</span>` : ''}</li>`).join('')}</ul>
    </div>`;
  }).join('');
  return `<section class="bit-card"><h2>Equipos intervenidos y sus órdenes <small>cuántas veces se intervino cada equipo y con qué consignación u ODT · columnas CON/ODT/EME y NUMERO</small></h2>
    <div class="bit-mini">
      <div class="bit-mk"><div class="bit-k-v">${t.equipos}</div><div class="bit-k-l2">equipos intervenidos</div></div>
      <div class="bit-mk"><div class="bit-k-v">${t.repetidos}</div><div class="bit-k-l2">intervenidos más de una vez</div></div>
      <div class="bit-mk"><div class="bit-k-v">${t.consignaciones}</div><div class="bit-k-l2">consignaciones distintas</div></div>
      <div class="bit-mk"><div class="bit-k-v">${t.odt}</div><div class="bit-k-l2">ODT distintas</div></div>
      <div class="bit-mk"><div class="bit-k-v">${t.sinNumero}</div><div class="bit-k-l2">intervenciones sin número de orden</div></div>
    </div>
    ${buscador('ee', eq.length, 'Buscar: matrícula, subestación, consignación, ODT, «sin número»…')}
    <div data-bit-lista="ee" class="bit-equipos">${tarjetas}</div></section>`;
}

function registro(r) {
  const doc = (k, v) => `<span class="bit-chip bit-doc ${v === 'SI' ? 'bit-ok' : v === 'NO' ? 'bit-mal' : ''}">${k} ${v || '—'}</span>`;
  return `<div class="bit-reg"><div class="bit-reg-d">${r.fecha ? r.fecha.slice(8, 10) : '??'}</div><div class="bit-reg-b">
    <div class="bit-reg-t"><b>${esc(r.matricula)}</b> · ${esc(r.subestacion)} <span class="bit-mut">(${esc(r.departamento)}${r.kva ? ` · ${r.kva.toLocaleString('es-CO')} kVA` : ''})</span></div>
    <div class="bit-reg-a">${esc(r.actividad)}</div>
    <div class="bit-chips">
      <span class="bit-chip" style="--c:${COLOR_GRUPO[r.grupo] || '#8e9bb5'}">${esc(r.grupo || 'sin grupo')} · ${esc(r.aliado || '—')}</span>
      ${r.condicion ? `<span class="bit-chip" style="--c:${COLOR_CONDICION[r.condicion] || '#8e9bb5'}">Cond. ${esc(r.condicion)}</span>` : ''}
      <span class="bit-chip bit-gris">${esc(r.familia)}</span>
      ${r.tipo ? `<span class="bit-chip bit-gris">${esc(r.tipo)} ${esc(r.numero)}</span>` : ''}
      ${r.valor != null ? `<span class="bit-chip bit-plata">${pesos(r.valor)}</span>` : ''}
      ${doc('Informe', r.informe)}${doc('Ficha', r.ficha)}
      ${r.reemplazo ? `<span class="bit-chip bit-aviso">Reemplazo: ${esc(r.reemplazo)}</span>` : ''}
      ${pendienteDe(r) ? `<span class="bit-chip bit-aviso">Pendiente: ${esc(pendienteDe(r))}</span>` : ''}
    </div></div></div>`;
}

/** Excel (ArrayBuffer) → { hojas, desplazamientos } con el lector SheetJS del navegador. */
export async function leerHojas(buffer) {
  const XLSX = await cargarSheetJS();
  const wb = XLSX.read(buffer, { type: 'array' });
  const hojas = {}; const desp = {};
  for (const n of wb.SheetNames) {
    const ws = wb.Sheets[n];
    hojas[n] = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: true });
    desp[n] = ws['!ref'] ? XLSX.utils.decode_range(ws['!ref']).s.r + 1 : 1;
  }
  return { hojas, desp };
}
/** Compatibilidad con el banco local: Excel especializado → libro. */
export async function leerArchivo(buffer) {
  const { hojas, desp } = await leerHojas(buffer);
  return leerLibro(hojas, desp);
}

/** Monta la Bitácora en `raiz`. */
export async function montarBitacora(raiz) {
  raiz.innerHTML = marco();
  const q = (k) => raiz.querySelector(`[data-bit="${k}"]`);
  const sesion = await esperarSesion();
  const db = getDbSafe();
  if (!sesion || !db) { SECCIONES.forEach((s) => { q(`${s.id}-cuerpo`).innerHTML = '<p class="bit-nota">Sin sesión.</p>'; }); return; }
  const esAdmin = sesion.role === 'admin' && sesion.profile?.activo === true;
  SECCIONES.forEach((s) => { q(`${s.id}-carga`).hidden = !esAdmin; });

  const datos = { esp: {}, pred: {}, izaje: {} };   // { sección: { año: libro } }
  let anio = null;
  // Libros de un año entero: se recorren las cargas, de la más nueva hacia atrás, hasta tener la última de cada año con botón.
  // De a 5 porque es el tope que permiten las reglas por consulta; con una sola página, varias cargas de 2026 taparían 2025.
  const TANDA = 5;
  const leerCargas = async (s) => {
    const base = [orderBy('cargadoEn', 'desc')];
    if (s.unir) {
      const snap = await getDocs(query(collection(db, s.col), ...base, limit(s.cuantas)));
      return unirPorAnio(snap.docs.map((d) => d.data()), s.unir);
    }
    let porAnio = {}; let ultimoDoc = null;
    for (;;) {
      const snap = await getDocs(query(collection(db, s.col), ...base, ...(ultimoDoc ? [startAfter(ultimoDoc)] : []), limit(TANDA)));
      porAnio = ultimaPorAnio(snap.docs.map((d) => d.data()), porAnio);
      if (snap.docs.length < TANDA || aniosDe([porAnio]).every((a) => porAnio[a])) return porAnio;
      ultimoDoc = snap.docs[snap.docs.length - 1];
    }
  };
  /** Especializado de todos los años: un hallazgo de diciembre puede haberse atendido en enero del siguiente. */
  const espTodos = () => ({ registros: Object.values(datos.esp).flatMap((l) => l.registros || []) });
  const pintar = (s) => {
    const d = datos[s.id][anio];
    if (!d) {
      q(`${s.id}-origen`).textContent = '';
      q(`${s.id}-cuerpo`).innerHTML = `<section class="bit-card bit-vacio"><h2>Aún no se ha cargado la bitácora de ${s.titulo.toLowerCase()} de ${anio}</h2>
        <p>${esAdmin ? 'Cargue el Excel con el recuadro de arriba.' : 'Un administrador debe cargar el Excel.'}</p></section>`;
      return;
    }
    q(`${s.id}-origen`).innerHTML = (d.usadas || [d]).map((c) => `Fuente: <b>${esc(c.archivo)}</b> · cargado el ${esc(fechaCorta(c.cargadoEn))} por ${esc(c.cargadoPor?.nombre || '—')}`).join('<br>');
    q(`${s.id}-cuerpo`).innerHTML = s.id === 'esp' ? pintarTablero(d) : s.id === 'pred' ? pintarPredictivo(d, espTodos()) : pintarIzaje(d);
    activarBuscadores(q(`${s.id}-cuerpo`));
  };
  const pintarTodo = () => {
    q('anios').innerHTML = pintarAnios(aniosDe(Object.values(datos)), anio);
    q('anios').hidden = false;
    SECCIONES.forEach((s) => { if (!s.error) pintar(s); });
  };
  q('anios').addEventListener('change', (e) => {
    anio = Number(e.target.value);
    SECCIONES.forEach((s) => { if (!s.error) pintar(s); });
  });
  const recargar = async (verAnio) => {
    await Promise.all(SECCIONES.map(async (s) => {
      try { datos[s.id] = await leerCargas(s); } catch (err) {
        console.error(`[bitacora] lectura ${s.id}:`, err);
        datos[s.id] = {};
        q(`${s.id}-cuerpo`).innerHTML = `<p class="bit-nota">No se pudo leer: ${esc(err.code || err.message)}</p>`;
        s.error = true; return;
      }
      s.error = false;
    }));
    anio = verAnio || anio || anioInicial(Object.values(datos));
    pintarTodo();
  };
  await recargar();

  for (const s of SECCIONES) {
    q(`${s.id}-archivo`).addEventListener('change', async (e) => {
      const f = e.target.files[0]; if (!f) return;
      const previa = q(`${s.id}-previa`);
      previa.innerHTML = '<p>Leyendo el Excel…</p>';
      let libro;
      try {
        const { hojas, desp } = await leerHojas(await f.arrayBuffer());
        libro = s.leer(hojas, desp);
      } catch (err) {
        previa.innerHTML = `<p class="bit-error">No se pudo leer: ${esc(err.message)}</p>`;
        return;
      }
      const r = s.resumenCarga(libro);
      if (!r.n) {
        previa.innerHTML = `<p class="bit-error">${esc(f.name)}: no se encontraron registros para ${s.titulo.toLowerCase()}. No se guarda nada.</p>`;
        return;
      }
      const suAnio = anioDe(libro);
      if (!suAnio) {
        previa.innerHTML = `<p class="bit-error">${esc(f.name)}: ningún registro trae una fecha válida, así que no se sabe de qué año es. No se guarda nada.</p>`;
        return;
      }
      const otros = Object.entries(cuentaPorAnio(libro)).filter(([a]) => Number(a) !== suAnio);
      const avisoAnio = `<p><b>Año ${suAnio}</b>, según las fechas del archivo${datos[s.id][suAnio] && !s.unir ? `: pasa a ser lo que se ve en ${suAnio}` : ''}. Los demás años no cambian.</p>${otros.length
        ? `<p class="${s.unir ? '' : 'bit-error'}">${s.unir ? 'También trae' : 'Revise antes de guardar: hay'} ${otros.map(([a, n]) => `${n} registros con fecha de ${esc(a)}`).join(' y ')}${s.unir ? ', que se verán en su año' : `; se verían dentro de ${suAnio}`}.</p>` : ''}`;
      previa.innerHTML = `<p>${esc(f.name)}: ${r.texto}.</p>${avisoAnio}<button type="button" class="btn btn-primary" data-bit="${s.id}-confirmar">Guardar esta carga</button>`;
      q(`${s.id}-confirmar`).addEventListener('click', async () => {
        q(`${s.id}-confirmar`).disabled = true;
        try {
          await addDoc(collection(db, s.col), {
            ...libro,
            archivo: f.name.slice(0, 200),
            cargadoPor: { uid: sesion.user.uid, nombre: sesion.profile?.nombre || '' },
            cargadoEn: serverTimestamp(),
          });
          previa.innerHTML = `<p class="bit-ok-t">✔ Guardada en ${suAnio}: ${r.n} registros.</p>`;
          q(`${s.id}-archivo`).value = '';
          await recargar(suAnio);
        } catch (err) {
          console.error(`[bitacora] guardar ${s.id}:`, err);
          previa.innerHTML = `<p class="bit-error">No se guardó: ${esc(err.code || err.message)}</p>`;
        }
      }, { once: true });
    });
  }
}
