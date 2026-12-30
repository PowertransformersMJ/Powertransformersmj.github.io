// Salud de Activos 2027 · pantalla (`99 §248`). La página pages/salud-activos-2027.html la carga con import() (L-102).
// Espera la sesión del guard (`sgm:session-ready`, lección ADR-054). Lee SOLO su colección propia; el admin carga lotes
// (CSV de su proyecto, datos-privados/extraidos/calificacion_aceite.csv) y nada se borra. Prefijo CSS `.s27-`.
import { collection, getDocs, doc, writeBatch, serverTimestamp }
  from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { getDbSafe } from '../../firebase-init.js';
import { macroactividades } from '../../domain/salud2027_macro.js';
import { htmlDetalle, furSumado } from './detalle.js';
import {
  COL_MUESTRAS, COL_EQUIPOS, TIPOS, FALTAN, leerCSV, normalizarMuestra, idMuestra, enAlcance, banda, enAlerta, ordenPeorPrimero,
  variableLoteEquipos, normalizarEquipo, idEquipo, VARIABLES_FILTRO, OPCIONES_NOTA, pasaFiltroNotas, notaFiltro as notaFiltroSalud, indiceSalud, gasesCombustibles, textoNota, ETIQUETA_CONDICION, PESOS
} from '../../domain/salud2027.js';

function esperarSesion(ms = 30000) {
  if (window.__sgmSession) return Promise.resolve(window.__sgmSession);
  return new Promise((res) => {
    const t = setTimeout(() => res(window.__sgmSession || null), ms);
    window.addEventListener('sgm:session-ready', () => { clearTimeout(t); res(window.__sgmSession || null); }, { once: true });
  });
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** Nota con sus decimales (Ed. 03, ADR-301: reemplaza el «siempre entera» de `99 §248.9`); el color es el del entero más cercano. */
function chip(v) {
  const b = banda(v);
  if (b == null) return '<span class="s27-sin">sin dato</span>';
  return `<span class="s27-nota s27-c${b}">${textoNota(v)}</span>`;
}

/** Peso de cada variable para su encabezado (ADR-304): «26 %». */
const PESO_TXT = Object.fromEntries(Object.entries(PESOS).map(([k, w]) => [k, `${Math.round(w * 100)} %`]));

const MARCO = `
  <div class="s27-carga" data-s27="carga" hidden>
    <h2>Cargar lote de certificados</h2>
    <p class="s27-ayuda">Archivo <code>calificacion_aceite.csv</code> (muestras de aceite) o de un equipo: <code>crg_equipos.csv</code> (CRG desde Cargabilidad SCADA), <code>edad_equipos.csv</code> (EDAD desde la placa) <code>pyt_equipos.csv</code> (PYT del Excel) <code>fur_equipos.csv</code> (FUR: Excel y 2-FAL nuevo) <code>her_equipos.csv</code> (HER, su Excel de hermeticidad) o <code>correcciones_equipos.csv</code> (su corrección de experto) de Salud de Activos 2027. Primero se muestra; se guarda solo al confirmar.</p>
    <input type="file" accept=".csv" data-s27="archivo">
    <div data-s27="previa" class="s27-previa"></div>
  </div>
  <div class="s27-resumen" data-s27="resumen"></div>
  <div class="s27-tarjeta">
    <p class="s27-aviso" data-s27="aviso" role="status" aria-live="polite"></p>
    <div class="s27-filtros">
      <label>Zona <select data-s27="zona"><option value="">Todas</option><option>BOLIVAR</option><option>OCCIDENTE</option></select></label>
      <label>Buscar <input type="search" data-s27="texto" placeholder="Subestación, matrícula o serie"></label>
      <label class="s27-check"><input type="checkbox" data-s27="alerta"> Solo con nota 4 o 5</label>
    </div>
    <div class="s27-fnotas" data-s27="fnotas"></div>
    <p class="s27-cuenta"><span data-s27="cuenta"></span> · <button type="button" class="s27-link" data-s27="limpiar">Quitar filtros</button></p>
    <div class="s27-tabla-env">
      <table class="s27-tabla">
        <thead><tr>
          <th>Subestación</th><th>Equipo</th><th>Tipo</th><th>Serie</th><th>Muestra</th>
          <th title="0,7 × la mayor de TDGC y C2H2 + 0,3 × el promedio de CO y CO2">DGA<small class="s27-peso">peso ${PESO_TXT.DGA}</small></th><th title="0,8 × rigidez + 0,2 × IC">ADFQ<small class="s27-peso">peso ${PESO_TXT.ADFQ}</small></th>
          <th title="Años desde la fabricación hasta el año de corte (placa)">EDAD<small class="s27-peso">peso ${PESO_TXT.EDAD}</small></th>
          <th title="Furanos (2-FAL): el mayor entre el Excel 2026 y el 2-FAL nuevo; solo se suman si el aceite fue tratado">FUR<small class="s27-peso">peso ${PESO_TXT.FUR}</small></th>
          <th title="Cargabilidad SCADA, carga del periodo (cifra firme, o provisional que el Ingeniero aceptó)">CRG<small class="s27-peso">peso ${PESO_TXT.CRG}</small></th>
          <th title="Protecciones y telecontrol: nota «ESTUDIOS PYT» del Excel 2026">PYT<small class="s27-peso">peso ${PESO_TXT.PYT}</small></th>
          <th title="Hermeticidad: nota del Excel de hermeticidad del Ingeniero">HER<small class="s27-peso">peso ${PESO_TXT.HER}</small></th>
          <th>Índice de salud</th><th title="MO.00418 Anexo §4.3: seguimiento de su condición + lo que dispara cada variable">Macroactividades</th><th>Observaciones</th>
        </tr></thead>
        <tbody data-s27="cuerpo"><tr><td colspan="15" class="s27-sin">Cargando…</td></tr></tbody>
      </table>
    </div>
    <p class="s27-ayuda">Índice de salud (MO.00418 Ed. 03, pesos AHP) = 26 % DGA + 26 % FUR + 14 % ADFQ + 14 % CRG + 8 % EDAD + 7 % HER + 5 % PYT;
      la condición es el índice al entero más cercano (menos de 1,5 → 1 … desde 4,5 → 5). Solo se calcula con las 7 variables.
      CO y CO2 se califican contra los límites IEEE C57.104-2019 que trae cada certificado (≤ Tabla 1 → 1 · ≤ Tabla 2 → 2 · ≤ 1,5 × Tabla 2 → 3 · ≤ 2 × Tabla 2 → 4 · más → 5).
      DGA = 0,7 × la mayor nota de TDGC y C2H2 + 0,3 × el promedio de CO y CO2. Solo DGA y ADFQ pueden llevar decimal; el índice de salud se expresa en entero, al más cercano.
      Rigidez a 2 mm según la tensión del equipo (hasta 69 kV, o más). CRG: más de 100 % → 5 · 95–100 → 4 · 85–&lt; 95 → 3 · 70–&lt; 85 → 2 · menos → 1.
      Suben a mínimo 4: CRG en 5, FUR en 4, C2H2 en 5 y gases combustibles (TDGC + CO + C2H2) por encima de 4.630 ppm. Van a 5: FUR en 5 y carga por encima de 110 %.
      EDAD: años desde la fabricación (placa) hasta el año de corte. CRG: carga del periodo de Cargabilidad SCADA (cifras firmes;
      una provisional queda «sin dato», salvo que el Ingeniero la acepte para ese equipo: entonces se dice debajo).</p>
  </div>`;

/** Monta la sección en `raiz`. */
export async function montarSalud2027(raiz) {
  raiz.innerHTML = MARCO;
  const q = (k) => raiz.querySelector(`[data-s27="${k}"]`);
  let muestras = [];
  /** Equipos por matrícula (CRG y EDAD). */
  let equipos = new Map();
  const celdaEDAD = (m) => {
    const e = equipos.get(String(m.xl_matricula || '').trim());
    if (!e || !('EDAD' in e)) return '<span class="s27-sin">sin dato</span>';
    if (e.EDAD == null) return `<span class="s27-sin" title="${esc(e.edad_nota)}">sin dato</span>`;
    return `${chip(e.EDAD)}<span class="s27-sub" title="${esc([e.edad_fuente, e.edad_nota].filter(Boolean).join(' · '))}">${e.edad_anos} años · ${e.ano_fab} → ${e.edad_corte}</span>`;
  };
  const celdaFUR = (m) => {
    const e = equipos.get(String(m.xl_matricula || '').trim());
    if (!e || e.FUR == null) return `<span class="s27-sin" title="${esc(e?.fur_nota || '')}">sin dato</span>`;
    const sub = e.fur_acumulado_ppb != null
      ? `${String(e.fur_acumulado_ppb).replace('.', ',')} ppb · ${furSumado(e) ? `${esc(e.fur_excel_ppb || '0')} + ${esc(e.fur_nuevo_ppb)}` : `mayor de ${esc(e.fur_excel_ppb || '—')} y ${esc(e.fur_nuevo_ppb)}`}`
      : String(e.fur_fuente || '').startsWith('Reporte') ? `${esc(e.fur_excel_ppb)} ppb · su reporte` : 'Excel 2026'; // `§299`
    return `${chip(e.FUR)}<span class="s27-sub" title="${esc([e.fur_fuente, e.fur_reporte, e.fur_nota].filter(Boolean).join(' · '))}">${sub}</span>`;
  };
  const celdaHER = (m) => {
    const e = equipos.get(String(m.xl_matricula || '').trim());
    if (!e || e.HER == null) return `<span class="s27-sin" title="${esc(e?.her_nota || '')}">sin dato</span>`;
    return `${chip(e.HER)}<span class="s27-sub" title="${esc([e.her_fuente, e.her_nota].filter(Boolean).join(' · '))}">su Excel</span>`;
  };
  const celdaIndice = (m) => {
    const r = indiceSalud(notasDe(m), { c2h2: m.n_c2h2, correccion: correccionDe(m), gases: gasesCombustibles(m), crgPct: crgPctDe(m) });
    if (r.condicion == null) return `<span class="s27-sin">incompleto: falta ${esc(r.faltan.join(', '))}</span>`;
    // ADR-304: el índice se ve en ENTERO (criterio: al entero más cercano), luego el estado de salud; sin la fórmula.
    return `<span class="s27-linea">Índice de salud: ${chip(r.porPesos)}</span>` +
      `<span class="s27-linea">Estado de salud: ${chip(r.condicion)} <b>${ETIQUETA_CONDICION[r.condicion]}</b></span>` +
      (r.reclasificacion ? `<span class="s27-sub s27-reclas">${esc(r.reclasificacion)}</span>` : '') +
      r.avisos.map((a) => `<span class="s27-sub s27-aviso27">${esc(a)}</span>`).join('');
  };
  // Macroactividades (`ADR-268`; la nota con decimales dispara por su banda, ADR-301): seguimiento de su condición + lo que dispara cada variable, con el porqué.
  const celdaMacro = (m) => {
    const r = indiceSalud(notasDe(m), { c2h2: m.n_c2h2, correccion: correccionDe(m), gases: gasesCombustibles(m), crgPct: crgPctDe(m) });
    if (r.condicion == null) return '<span class="s27-sin">sin índice</span>';
    const e = equipos.get(String(m.xl_matricula || '').trim()) || {};
    const a = macroactividades(notasDe(m), { condicion: r.condicion, c2h2: m.n_c2h2, crgPct: e.crg_pct, hallazgo: e.her_hallazgo });
    return `<ul class="s27-macro-lista">${a.map((x) => `<li><b>${esc(x.por)}:</b> ${esc(x.que)}</li>`).join('')}</ul>`;
  };
  const celdaPYT = (m) => {
    const e = equipos.get(String(m.xl_matricula || '').trim());
    if (!e || e.PYT == null) return `<span class="s27-sin" title="${esc(e?.pyt_nota || '')}">sin dato</span>`;
    return `${chip(e.PYT)}<span class="s27-sub">Excel 2026</span>`;
  };
  const celdaCRG = (m) => {
    const e = equipos.get(String(m.xl_matricula || '').trim());
    if (!e) return '<span class="s27-sin">sin dato</span>';
    if (e.CRG == null) return `<span class="s27-sin" title="${esc(e.crg_motivo)}">sin dato</span><span class="s27-sub">${esc(e.crg_clase)}</span>`;
    const acep = String(e.crg_clase || '').startsWith('provisional aceptada')
      ? `<span class="s27-sub" title="${esc(e.crg_motivo)}">provisional, aceptada por el Ingeniero</span>` : '';
    return `${chip(e.CRG)}<span class="s27-sub">${String(e.crg_pct).replace('.', ',')} % · ${esc(String(e.crg_periodo || '').replace('_', ' a '))}</span>${acep}`;
  };
  /** Detalle por variable (ADR-298): filas abiertas por id de muestra; un clic en la fila abre o cierra. */
  const abiertos = new Set();
  const detalleDe = (m) => {
    const e = equipos.get(String(m.xl_matricula || '').trim());
    const n = notasDe(m), gases = gasesCombustibles(m);
    return htmlDetalle(m, e, n, indiceSalud(n, { c2h2: m.n_c2h2, correccion: correccionDe(m), gases, crgPct: crgPctDe(m) }), gases);
  };
  /** Recuadro activo: 'todas' | 'equipo' | 'alerta' | 'obs'. Un clic filtra la tabla; otro clic, o «Ver todas», la devuelve. */
  let vista = 'todas';
  const VISTAS = {
    todas: { txt: 'muestras de aceite', ok: () => true },
    equipo: { txt: 'con equipo asignado', ok: (m) => !!m.xl_matricula },
    alerta: { txt: 'con DGA o ADFQ en 4–5, o C2H2 en 5', ok: enAlerta },
    indice: { txt: 'con índice de salud (las 7 variables)', ok: (m) => notasDe(m).Salud != null },
    obs: { txt: 'con observaciones', ok: (m) => !!m.dudas }
  };

  /** Filtros de botones (`99 §258`): tipo de equipo y notas por variable; varias a la vez, se combinan. */
  const filtroTipo = new Set();
  const filtroNotas = Object.fromEntries(VARIABLES_FILTRO.map((k) => [k, new Set()]));
  /** Corrección de experto del Ingeniero para el equipo (`99 §260`), si la hay. */
  const correccionDe = (m) => {
    const e = equipos.get(String(m.xl_matricula || '').trim());
    return e && e.correccion_condicion != null ? { condicion: e.correccion_condicion, justificacion: e.correccion_justificacion } : null;
  };
  /** Carga del periodo (%) del equipo, solo si su CRG está calificada (una provisional no aceptada no reclasifica). */
  const crgPctDe = (m) => {
    const e = equipos.get(String(m.xl_matricula || '').trim());
    return e && e.CRG != null ? e.crg_pct : null;
  };
  const notasDe = (m) => {
    const e = equipos.get(String(m.xl_matricula || '').trim()) || {};
    const n = { DGA: m.DGA, ADFQ: m.ADFQ, EDAD: e.EDAD, FUR: e.FUR, CRG: e.CRG, PYT: e.PYT, HER: e.HER };
    return { ...n, Salud: indiceSalud(n, { c2h2: m.n_c2h2, correccion: correccionDe(m), gases: gasesCombustibles(m), crgPct: crgPctDe(m) }).condicion };
  };
  const boton = (clave, txt, on) =>
    `<button type="button" class="s27-chip${on ? ' s27-on' : ''}" data-s27-filtro="${clave}" aria-pressed="${on}">${txt}</button>`;
  // Estado de salud (condición del índice, con la corrección de experto): fila propia, con nombre y cuántos equipos tiene.
  // Aparece cuando el Ingeniero escoge PRIMERO el tipo (potencia, TPT de servicio o respaldo), y cuenta solo ese tipo
  // (y la zona elegida): `ADR-267`.
  const filaEstado = () => {
    if (!filtroTipo.size) {
      return `<div class="s27-fila s27-fila-estado"><span class="s27-et">Estado de salud</span>
        <span class="s27-sin">Escoja primero el tipo de transformador (Potencia, TPT de servicio o Respaldo).</span></div>`;
    }
    const z = q('zona').value, n = {};
    for (const m of muestras) {
      if (!filtroTipo.has(m.xl_hoja) || (z && m.zona !== z)) continue;
      const k = notaFiltroSalud(notasDe(m).Salud); n[k] = (n[k] || 0) + 1;
    }
    const cual = [...filtroTipo].map((k) => TIPOS[k] || k).join(' + ');
    return `<div class="s27-fila s27-fila-estado"><span class="s27-et" title="${esc(cual)}">Estado de salud</span>${OPCIONES_NOTA.map((o) =>
      boton(`Salud:${o}`, `${o === 'sin' ? 'sin índice' : `${o} · ${ETIQUETA_CONDICION[o]}`} <b>${n[o] || 0}</b>`, filtroNotas.Salud.has(o))).join('')}</div>`;
  };
  const pintarFiltros = () => {
    q('fnotas').innerHTML =
      `<div class="s27-fila"><span class="s27-et">Tipo</span>${Object.entries(TIPOS).map(([k, v]) => boton(`tipo:${k}`, v, filtroTipo.has(k))).join('')}</div>` +
      filaEstado() +
      VARIABLES_FILTRO.filter((v) => v !== 'Salud').map((v) => `<div class="s27-fila"><span class="s27-et">${v}</span>${OPCIONES_NOTA.map((o) =>
        boton(`${v}:${o}`, o === 'sin' ? 'sin dato' : o, filtroNotas[v].has(o))).join('')}</div>`).join('');
  };
  const pintar = () => {
    pintarFiltros();
    const z = q('zona').value, t = q('texto').value.trim().toUpperCase(), a = q('alerta').checked;
    const vis = muestras.filter((m) => VISTAS[vista].ok(m) && (!z || m.zona === z) && (!filtroTipo.size || filtroTipo.has(m.xl_hoja)) &&
      pasaFiltroNotas(notasDe(m), filtroNotas) && (!a || enAlerta(m)) &&
      (!t || [m.xl_subestacion, m.ubicacion, m.xl_matricula, m.serie].join(' ').toUpperCase().includes(t)))
      .sort(ordenPeorPrimero);
    // El detalle ocupa el ancho VISIBLE de la tabla (no el de sus 15 columnas), ADR-298.
    const env = raiz.querySelector('.s27-tabla-env');
    if (env) raiz.style.setProperty('--s27-ancho', `${env.clientWidth}px`);
    q('cuerpo').innerHTML = vis.map((m) => `
      <tr class="s27-fila-eq${abiertos.has(idMuestra(m)) ? ' s27-abierta' : ''}" data-s27-fila="${esc(idMuestra(m))}" title="Clic para ver el detalle de cada variable">
        <td>${esc(m.xl_subestacion || m.ubicacion)}<span class="s27-sub">${esc(m.zona)}</span>
          <span class="s27-sub s27-abre">${abiertos.has(idMuestra(m)) ? '▲ Ocultar detalle' : '▼ Ver detalle'}</span></td>
        <td>${esc(m.xl_matricula) || '<span class="s27-sin">sin equipo</span>'}</td>
        <td>${esc(TIPOS[m.xl_hoja] || m.xl_hoja)}</td>
        <td>${esc(m.serie)}</td>
        <td class="s27-num">${esc(m.fecha_muestra)}<span class="s27-sub">Rep. ${esc(m.reporte)}</span></td>
        <td class="s27-num">${chip(m.DGA)}${m.DGA != null ? `<span class="s27-sub">TDGC ${m.n_tdgc} · CO ${m.n_co} · CO2 ${m.n_co2} · C2H2 ${m.n_c2h2}</span>` : ''}</td>
        <td class="s27-num">${chip(m.ADFQ)}${m.ADFQ != null ? `<span class="s27-sub">RD ${esc(m.RD)} kV · IC ${esc(m.IC)}</span>` : ''}</td>
        <td class="s27-num">${celdaEDAD(m)}</td>
        <td class="s27-num">${celdaFUR(m)}</td>
        <td class="s27-num">${celdaCRG(m)}</td>
        <td class="s27-num">${celdaPYT(m)}</td>
        <td class="s27-num">${celdaHER(m)}</td>
        <td class="s27-indice">${celdaIndice(m)}</td>
        <td class="s27-macro">${celdaMacro(m)}</td>
        <td class="s27-duda">${esc(m.dudas)}</td>
      </tr>${abiertos.has(idMuestra(m)) ? `<tr class="s27-fila-det"><td colspan="15">${detalleDe(m)}</td></tr>` : ''}`).join('') || `<tr><td colspan="15" class="s27-sin">${muestras.length ? 'No hay muestras con este filtro.' : 'Aún no hay muestras cargadas.'}</td></tr>`;
    q('resumen').innerHTML = Object.entries(VISTAS).map(([k, v]) => `
      <button type="button" class="s27-kpi${k === 'alerta' ? ' s27-alerta' : ''}${k === vista ? ' s27-activo' : ''}"
        data-s27-kpi="${k}" aria-pressed="${k === vista}" title="Ver el detalle en la tabla">
        <b>${muestras.filter(v.ok).length}</b><span>${v.txt}</span></button>`).join('');
    q('cuenta').textContent = `${vis.length} de ${muestras.length} muestras`;
    q('aviso').innerHTML = vista === 'todas' ? '' :
      `Mostrando: <b>${VISTAS[vista].txt}</b> (${vis.length}) · <button type="button" class="s27-link" data-s27-kpi="todas">Ver todas</button>`;
  };
  const elegirVista = (k) => {
    vista = (k === vista && k !== 'todas') ? 'todas' : k;
    pintar();
    if (vista !== 'todas') raiz.querySelector('.s27-tabla').scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  raiz.addEventListener('click', (e) => {
    const b = e.target.closest('[data-s27-kpi]');
    if (b && raiz.contains(b)) elegirVista(b.dataset.s27Kpi);
  });
  raiz.addEventListener('click', (e) => {
    const b = e.target.closest('[data-s27-filtro]');
    if (!b || !raiz.contains(b)) return;
    const [k, o] = b.dataset.s27Filtro.split(':');
    const s = k === 'tipo' ? filtroTipo : filtroNotas[k];
    if (s.has(o)) s.delete(o); else s.add(o);
    if (k === 'tipo' && !filtroTipo.size) filtroNotas.Salud.clear(); // sin tipo no hay fila de estado: no queda un filtro oculto
    pintar();
  });
  raiz.addEventListener('click', (e) => {
    const tr = e.target.closest('[data-s27-fila]');
    if (!tr || !raiz.contains(tr) || e.target.closest('a, button, input, select')) return;
    const id = tr.dataset.s27Fila;
    if (abiertos.has(id)) abiertos.delete(id); else abiertos.add(id);
    pintar();
  });
  window.addEventListener('resize', () => {
    const env = raiz.querySelector('.s27-tabla-env');
    if (env) raiz.style.setProperty('--s27-ancho', `${env.clientWidth}px`);
  });
  q('limpiar').addEventListener('click', () => {
    filtroTipo.clear(); VARIABLES_FILTRO.forEach((k) => filtroNotas[k].clear());
    q('zona').value = ''; q('texto').value = ''; q('alerta').checked = false; vista = 'todas';
    pintar();
  });
  ['zona', 'texto', 'alerta'].forEach((k) => q(k).addEventListener('input', pintar));

  const sesion = await esperarSesion();
  const db = getDbSafe();
  if (!sesion || !db) { q('cuerpo').innerHTML = '<tr><td colspan="15" class="s27-sin">Sin sesión.</td></tr>'; return; }
  const esAdmin = sesion.role === 'admin' && sesion.profile?.activo === true;
  q('carga').hidden = !esAdmin;

  const recargar = async () => {
    try {
      const [snap, snapEq] = await Promise.all([getDocs(collection(db, COL_MUESTRAS)), getDocs(collection(db, COL_EQUIPOS))]);
      muestras = snap.docs.map((d) => normalizarMuestra(d.data())).filter(enAlcance);
      equipos = new Map(snapEq.docs.map((d) => normalizarEquipo(d.data())).map((e) => [String(e.matricula).trim(), e]));
      pintar();
    } catch (err) {
      q('cuerpo').innerHTML = `<tr><td colspan="15" class="s27-sin">Sin acceso: ${esc(err.code || err.message)}</td></tr>`;
    }
  };
  await recargar();

  q('archivo').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const crudas = leerCSV(await f.text());
    const variable = variableLoteEquipos(crudas);
    const deEquipos = variable != null;
    const filas = deEquipos ? crudas.map(normalizarEquipo) : crudas.map(normalizarMuestra);
    const lote = deEquipos ? filas.filter((e) => idEquipo(e) && enAlcance(e)) : filas.filter((m) => m.reporte && m.recepcion && enAlcance(m));
    const col = deEquipos ? COL_EQUIPOS : COL_MUESTRAS;
    const idDe = deEquipos ? idEquipo : idMuestra;
    const fuera = filas.length - lote.length;
    const ya = deEquipos ? new Set([...equipos.values()].map(idEquipo)) : new Set(muestras.map(idMuestra));
    const nuevas = lote.filter((m) => !ya.has(idDe(m))).length;
    const que = deEquipos ? `equipos con ${variable} (${lote.filter((e) => e[variable] != null).length} calificados, ${lote.filter((e) => e[variable] == null).length} sin dato)` : 'muestras';
    q('previa').innerHTML = `<p>${esc(f.name)}: <b>${lote.length}</b> ${que} (${nuevas} nuevos, ${lote.length - nuevas} se actualizan)` +
      `${fuera ? ` · ${fuera} fuera de alcance o incompletas no se cargan` : ''}.</p>` +
      `<button type="button" class="btn btn-primary" data-s27="confirmar">Confirmar carga</button>`;
    q('confirmar').addEventListener('click', async () => {
      q('confirmar').disabled = true;
      try {
        for (let i = 0; i < lote.length; i += 400) {
          const b = writeBatch(db);
          for (const m of lote.slice(i, i + 400)) {
            // Equipos con merge: cada archivo trae UNA variable (CRG, EDAD, PYT o FUR) y no debe borrar la otra (`99 §255`).
            const datos = { ...m, cargado_por: sesion.user.uid, cargado_en: serverTimestamp() };
            if (deEquipos) b.set(doc(db, col, idDe(m)), datos, { merge: true }); else b.set(doc(db, col, idDe(m)), datos);
          }
          await b.commit();
        }
        q('previa').innerHTML = `<p class="s27-ok">✔ ${lote.length} ${deEquipos ? 'equipos' : 'muestras'} guardados.</p>`;
        await recargar();
      } catch (err) {
        q('previa').innerHTML = `<p class="s27-error">No se guardó: ${esc(err.code || err.message)}</p>`;
      }
    }, { once: true });
  });
}
