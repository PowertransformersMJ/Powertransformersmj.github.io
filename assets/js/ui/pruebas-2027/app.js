// PRUEBAS ELÉCTRICAS 2027 · pantalla. La página pages/pruebas-electricas-2027.html la carga con import() (L-102).
// Muestra el tablero del plan que carga un administrador → Firestore `plan_pe2027_cargas`: un documento por carga, se lee la
// última y nada se borra ni se pisa. El plan nunca vive en este repositorio público.
// El tablero va en un iframe `sandbox="allow-scripts"` (sin allow-same-origin): sus filtros funcionan, pero no puede leer la
// sesión, el almacenamiento ni la página que lo contiene.
import { collection, query, orderBy, limit, getDocs, addDoc, serverTimestamp }
  from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { getDbSafe } from '../../firebase-init.js';
import { COL_PLAN_PE2027, leerPlan, prepararParaMostrar, altoPedido } from '../../domain/plan_pruebas_2027.js';
import { esc } from '../bitacora/graficas.js';

const fechaCorta = (ts) => (ts?.toDate ? ts.toDate().toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Bogota' }) : '—');
const cifras = (r) => `<b>${esc(r.pruebas)}</b> pruebas eléctricas y <b>${esc(r.termografias)}</b> termografías · plan base ${esc(r.base)} · plan completo ${esc(r.completo)}`;

function esperarSesion(ms = 30000) {
  if (window.__sgmSession) return Promise.resolve(window.__sgmSession);
  return new Promise((res) => {
    const t = setTimeout(() => res(window.__sgmSession || null), ms);
    window.addEventListener('sgm:session-ready', () => { clearTimeout(t); res(window.__sgmSession || null); }, { once: true });
  });
}

const MARCO = `
  <details class="bit-carga" data-pe27="carga" hidden>
    <summary>Cargar una versión nueva del plan</summary>
    <p class="bit-ayuda">Archivo <code>Tablero Plan Predictivo 2027 ….html</code>. Primero se muestra lo que se leyó; se guarda solo al confirmar. La versión anterior no se borra: queda guardada y la nueva pasa a ser la que se ve.</p>
    <input type="file" accept=".html,.htm" data-pe27="archivo" aria-label="Archivo HTML del plan de pruebas eléctricas 2027">
    <div data-pe27="previa" class="bit-previa" role="status" aria-live="polite"></div>
  </details>
  <p class="bit-origen" data-pe27="origen"></p>
  <div data-pe27="cuerpo"><p class="bit-nota">Cargando…</p></div>`;

/** Pinta el tablero aislado dentro de `caja`. */
export function mostrarPlan(caja, html) {
  const marco = document.createElement('iframe');
  marco.className = 'pe27-marco';
  marco.title = 'Tablero del plan de pruebas eléctricas 2027';
  marco.setAttribute('sandbox', 'allow-scripts');
  marco.setAttribute('referrerpolicy', 'no-referrer');
  marco.srcdoc = prepararParaMostrar(html);
  const oir = (e) => {
    if (!marco.isConnected) { window.removeEventListener('message', oir); return; }
    if (e.source !== marco.contentWindow) return;
    const h = altoPedido(e.data);
    if (h) marco.style.height = `${h}px`;
  };
  window.addEventListener('message', oir);
  caja.replaceChildren(marco);
}

export async function montarPruebas2027(raiz) {
  raiz.innerHTML = MARCO;
  const q = (k) => raiz.querySelector(`[data-pe27="${k}"]`);
  const sesion = await esperarSesion();
  const db = getDbSafe();
  if (!sesion || !db) { q('cuerpo').innerHTML = '<p class="bit-nota">Sin sesión.</p>'; return; }
  const esAdmin = sesion.role === 'admin' && sesion.profile?.activo === true;
  q('carga').hidden = !esAdmin;

  const recargar = async () => {
    try {
      const snap = await getDocs(query(collection(db, COL_PLAN_PE2027), orderBy('cargadoEn', 'desc'), limit(1)));
      if (snap.empty) {
        q('origen').textContent = '';
        q('carga').open = esAdmin;
        q('cuerpo').innerHTML = `<section class="bit-card bit-vacio"><h2>Aún no se ha cargado el plan de pruebas eléctricas 2027</h2>
          <p>${esAdmin ? 'Cargue el tablero con el recuadro de arriba.' : 'Un administrador debe cargar el plan.'}</p></section>`;
        return;
      }
      const d = snap.docs[0].data();
      q('origen').innerHTML = `Versión del ${esc(fechaCorta(d.cargadoEn))} · ${cifras(d.resumen || {})}`;
      mostrarPlan(q('cuerpo'), d.html);
    } catch (err) {
      console.error('[pruebas2027] lectura:', err);
      q('cuerpo').innerHTML = `<p class="bit-nota">No se pudo leer: ${esc(err.code || err.message)}</p>`;
    }
  };
  await recargar();

  q('archivo').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const previa = q('previa');
    let plan;
    try {
      plan = leerPlan(await f.text());
    } catch (err) {
      previa.innerHTML = `<p class="bit-error">${esc(f.name)}: ${esc(err.message)} No se guarda nada.</p>`;
      return;
    }
    previa.innerHTML = `<p>${esc(f.name)}: ${cifras(plan.resumen)}.</p>
      <button type="button" class="btn btn-primary" data-pe27="confirmar">Guardar esta versión</button>`;
    q('confirmar').addEventListener('click', async () => {
      q('confirmar').disabled = true;
      try {
        await addDoc(collection(db, COL_PLAN_PE2027), {
          ...plan, archivo: f.name.slice(0, 200),
          cargadoPor: { uid: sesion.user.uid, nombre: sesion.profile?.nombre || '' }, cargadoEn: serverTimestamp(),
        });
        previa.innerHTML = '<p class="bit-ok-t">✔ Guardada: ya es la versión que se ve.</p>';
        q('archivo').value = '';
        await recargar();
      } catch (err) {
        console.error('[pruebas2027] guardar:', err);
        previa.innerHTML = `<p class="bit-error">No se guardó: ${esc(err.code || err.message)}</p>`;
      }
    }, { once: true });
  });
}
