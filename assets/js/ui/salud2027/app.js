// Salud de Activos 2027 · pantalla (`99 §248`). La página pages/salud-activos-2027.html la carga con import() (L-102).
// Espera la sesión del guard (`sgm:session-ready`, lección ADR-054). Lee SOLO su colección propia; el admin carga lotes
// (CSV de su proyecto, datos-privados/extraidos/calificacion_aceite.csv) y nada se borra. Prefijo CSS `.s27-`.
import { collection, getDocs, doc, writeBatch, serverTimestamp }
  from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { getDbSafe } from '../../firebase-init.js';
import {
  COL_MUESTRAS, TIPOS, FALTAN, leerCSV, normalizarMuestra, idMuestra, enAlcance, banda, enAlerta, ordenPeorPrimero
} from '../../domain/salud2027.js';

function esperarSesion(ms = 30000) {
  if (window.__sgmSession) return Promise.resolve(window.__sgmSession);
  return new Promise((res) => {
    const t = setTimeout(() => res(window.__sgmSession || null), ms);
    window.addEventListener('sgm:session-ready', () => { clearTimeout(t); res(window.__sgmSession || null); }, { once: true });
  });
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** Calificación ENTERA, sin decimales (orden del Ingeniero, `99 §248.9`): siempre hacia arriba, como el índice. */
function chip(v) {
  const b = banda(v);
  if (b == null) return '<span class="s27-sin">sin dato</span>';
  return `<span class="s27-nota s27-c${b}">${b}</span>`;
}

const MARCO = `
  <div class="s27-carga" data-s27="carga" hidden>
    <h2>Cargar lote de certificados</h2>
    <p class="s27-ayuda">Archivo <code>calificacion_aceite.csv</code> de Salud de Activos 2027. Primero se muestra; se guarda solo al confirmar.</p>
    <input type="file" accept=".csv" data-s27="archivo">
    <div data-s27="previa" class="s27-previa"></div>
  </div>
  <div class="s27-resumen" data-s27="resumen"></div>
  <div class="s27-tarjeta">
    <p class="s27-aviso" data-s27="aviso" role="status" aria-live="polite"></p>
    <div class="s27-filtros">
      <label>Zona <select data-s27="zona"><option value="">Todas</option><option>BOLIVAR</option><option>OCCIDENTE</option></select></label>
      <label>Tipo <select data-s27="hoja"><option value="">Todos</option><option value="TX_Potencia">Potencia</option>
        <option value="TPT_Servicio">TPT de servicio</option><option value="TX_Respaldo">Respaldo</option></select></label>
      <label>Buscar <input type="search" data-s27="texto" placeholder="Subestación, matrícula o serie"></label>
      <label class="s27-check"><input type="checkbox" data-s27="alerta"> Solo con nota 4 o 5</label>
    </div>
    <div class="s27-tabla-env">
      <table class="s27-tabla">
        <thead><tr>
          <th>Subestación</th><th>Equipo</th><th>Tipo</th><th>Serie</th><th>Muestra</th>
          <th title="Promedio de TDGC, CO, CO2 y C2H2">DGA</th><th title="0,8 × rigidez + 0,2 × IC">ADFQ</th>
          <th>Índice de salud</th><th>Observaciones</th>
        </tr></thead>
        <tbody data-s27="cuerpo"><tr><td colspan="9" class="s27-sin">Cargando…</td></tr></tbody>
      </table>
    </div>
    <p class="s27-ayuda">El índice de salud se calcula cuando estén las 7 variables. Hoy hay DGA y ADFQ; faltan ${FALTAN}.</p>
  </div>`;

/** Monta la sección en `raiz`. */
export async function montarSalud2027(raiz) {
  raiz.innerHTML = MARCO;
  const q = (k) => raiz.querySelector(`[data-s27="${k}"]`);
  let muestras = [];
  /** Recuadro activo: 'todas' | 'equipo' | 'alerta' | 'obs'. Un clic filtra la tabla; otro clic, o «Ver todas», la devuelve. */
  let vista = 'todas';
  const VISTAS = {
    todas: { txt: 'muestras de aceite', ok: () => true },
    equipo: { txt: 'con equipo asignado', ok: (m) => !!m.xl_matricula },
    alerta: { txt: 'con DGA o ADFQ en 4–5, o C2H2 en 5', ok: enAlerta },
    obs: { txt: 'con observaciones', ok: (m) => !!m.dudas }
  };

  const pintar = () => {
    const z = q('zona').value, h = q('hoja').value, t = q('texto').value.trim().toUpperCase(), a = q('alerta').checked;
    const vis = muestras.filter((m) => VISTAS[vista].ok(m) && (!z || m.zona === z) && (!h || m.xl_hoja === h) && (!a || enAlerta(m)) &&
      (!t || [m.xl_subestacion, m.ubicacion, m.xl_matricula, m.serie].join(' ').toUpperCase().includes(t)))
      .sort(ordenPeorPrimero);
    q('cuerpo').innerHTML = vis.map((m) => `
      <tr>
        <td>${esc(m.xl_subestacion || m.ubicacion)}<span class="s27-sub">${esc(m.zona)}</span></td>
        <td>${esc(m.xl_matricula) || '<span class="s27-sin">sin equipo</span>'}</td>
        <td>${esc(TIPOS[m.xl_hoja] || m.xl_hoja)}</td>
        <td>${esc(m.serie)}</td>
        <td class="s27-num">${esc(m.fecha_muestra)}<span class="s27-sub">Rep. ${esc(m.reporte)}</span></td>
        <td class="s27-num">${chip(m.DGA)}${m.DGA != null ? `<span class="s27-sub">TDGC ${m.n_tdgc} · CO ${m.n_co} · CO2 ${m.n_co2} · C2H2 ${m.n_c2h2}</span>` : ''}</td>
        <td class="s27-num">${chip(m.ADFQ)}${m.ADFQ != null ? `<span class="s27-sub">RD ${esc(m.RD)} kV · IC ${esc(m.IC)}</span>` : ''}</td>
        <td><span class="s27-sin">incompleto: faltan ${FALTAN}</span></td>
        <td class="s27-duda">${esc(m.dudas)}</td>
      </tr>`).join('') || `<tr><td colspan="9" class="s27-sin">${muestras.length ? 'No hay muestras con este filtro.' : 'Aún no hay muestras cargadas.'}</td></tr>`;
    q('resumen').innerHTML = Object.entries(VISTAS).map(([k, v]) => `
      <button type="button" class="s27-kpi${k === 'alerta' ? ' s27-alerta' : ''}${k === vista ? ' s27-activo' : ''}"
        data-s27-kpi="${k}" aria-pressed="${k === vista}" title="Ver el detalle en la tabla">
        <b>${muestras.filter(v.ok).length}</b><span>${v.txt}</span></button>`).join('');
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
  ['zona', 'hoja', 'texto', 'alerta'].forEach((k) => q(k).addEventListener('input', pintar));

  const sesion = await esperarSesion();
  const db = getDbSafe();
  if (!sesion || !db) { q('cuerpo').innerHTML = '<tr><td colspan="9" class="s27-sin">Sin sesión.</td></tr>'; return; }
  const esAdmin = sesion.role === 'admin' && sesion.profile?.activo === true;
  q('carga').hidden = !esAdmin;

  const recargar = async () => {
    try {
      const snap = await getDocs(collection(db, COL_MUESTRAS));
      muestras = snap.docs.map((d) => normalizarMuestra(d.data())).filter(enAlcance);
      pintar();
    } catch (err) {
      q('cuerpo').innerHTML = `<tr><td colspan="9" class="s27-sin">Sin acceso: ${esc(err.code || err.message)}</td></tr>`;
    }
  };
  await recargar();

  q('archivo').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const filas = leerCSV(await f.text()).map(normalizarMuestra);
    const lote = filas.filter((m) => m.reporte && m.recepcion && enAlcance(m));
    const fuera = filas.length - lote.length;
    const ya = new Set(muestras.map(idMuestra));
    const nuevas = lote.filter((m) => !ya.has(idMuestra(m))).length;
    q('previa').innerHTML = `<p>${esc(f.name)}: <b>${lote.length}</b> muestras (${nuevas} nuevas, ${lote.length - nuevas} se actualizan)` +
      `${fuera ? ` · ${fuera} fuera de alcance o incompletas no se cargan` : ''}.</p>` +
      `<button type="button" class="btn btn-primary" data-s27="confirmar">Confirmar carga</button>`;
    q('confirmar').addEventListener('click', async () => {
      q('confirmar').disabled = true;
      try {
        for (let i = 0; i < lote.length; i += 400) {
          const b = writeBatch(db);
          for (const m of lote.slice(i, i + 400)) {
            b.set(doc(db, COL_MUESTRAS, idMuestra(m)), { ...m, cargado_por: sesion.user.uid, cargado_en: serverTimestamp() });
          }
          await b.commit();
        }
        q('previa').innerHTML = `<p class="s27-ok">✔ ${lote.length} muestras guardadas.</p>`;
        await recargar();
      } catch (err) {
        q('previa').innerHTML = `<p class="s27-error">No se guardó: ${esc(err.code || err.message)}</p>`;
      }
    }, { once: true });
  });
}
