// Mantenimiento OLTC · pantalla. La página pages/mantenimiento-oltc.html la carga con import() (L-102).
// Se alimenta del Excel «Listado OLTC» que carga un administrador → Firestore `oltc_listado_cargas`: un documento por carga, se
// lee la última y nada se borra ni se pisa. Los datos nunca viven en este repositorio público.
import { collection, query, orderBy, limit, getDocs, addDoc, serverTimestamp }
  from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { getDbSafe } from '../../firebase-init.js';
import { COL_CARGAS_OLTC, leerListadoOltc, resumirOltc, avisosOltc } from '../../domain/mantenimiento_oltc.js';
import { esc } from '../bitacora/graficas.js';
import { pintarOltc, activarFiltros } from './tablero.js';

const anioActual = () => Number(new Date().toLocaleString('en-US', { year: 'numeric', timeZone: 'America/Bogota' }));
const fechaCorta = (ts) => (ts?.toDate ? ts.toDate().toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Bogota' }) : '—');

function esperarSesion(ms = 30000) {
  if (window.__sgmSession) return Promise.resolve(window.__sgmSession);
  return new Promise((res) => {
    const t = setTimeout(() => res(window.__sgmSession || null), ms);
    window.addEventListener('sgm:session-ready', () => { clearTimeout(t); res(window.__sgmSession || null); }, { once: true });
  });
}

const MARCO = `
  <section class="bit-carga" data-oltc="carga" hidden>
    <h2>Cargar el listado de OLTC</h2>
    <p class="bit-ayuda">Archivo <code>Listado OLTC ….xlsx</code>, un renglón por conmutador. Primero se muestra lo que se leyó; se guarda solo al confirmar. La carga anterior no se borra: queda guardada y la nueva pasa a ser la que se ve.</p>
    <input type="file" accept=".xlsx,.xlsm,.xls" data-oltc="archivo" aria-label="Archivo Excel del listado de OLTC">
    <div data-oltc="previa" class="bit-previa" role="status" aria-live="polite"></div>
  </section>
  <p class="bit-origen" data-oltc="origen"></p>
  <div data-oltc="cuerpo"><p class="bit-nota">Cargando…</p></div>`;

export async function montarOltc(raiz) {
  raiz.innerHTML = MARCO;
  const q = (k) => raiz.querySelector(`[data-oltc="${k}"]`);
  const sesion = await esperarSesion();
  const db = getDbSafe();
  if (!sesion || !db) { q('cuerpo').innerHTML = '<p class="bit-nota">Sin sesión.</p>'; return; }
  const esAdmin = sesion.role === 'admin' && sesion.profile?.activo === true;
  q('carga').hidden = !esAdmin;

  const recargar = async () => {
    try {
      const snap = await getDocs(query(collection(db, COL_CARGAS_OLTC), orderBy('cargadoEn', 'desc'), limit(1)));
      if (snap.empty) {
        q('origen').textContent = '';
        q('cuerpo').innerHTML = `<section class="bit-card bit-vacio"><h2>Aún no se ha cargado el listado de OLTC</h2>
          <p>${esAdmin ? 'Cargue el Excel con el recuadro de arriba.' : 'Un administrador debe cargar el Excel.'}</p></section>`;
        return;
      }
      const d = snap.docs[0].data();
      q('origen').innerHTML = `Fuente: <b>${esc(d.archivo)}</b> · cargado el ${esc(fechaCorta(d.cargadoEn))} por ${esc(d.cargadoPor?.nombre || '—')}`;
      q('cuerpo').innerHTML = pintarOltc(d, anioActual());
      activarFiltros(q('cuerpo'));
    } catch (err) {
      console.error('[oltc] lectura:', err);
      q('cuerpo').innerHTML = `<p class="bit-nota">No se pudo leer: ${esc(err.code || err.message)}</p>`;
    }
  };
  await recargar();

  q('archivo').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const previa = q('previa');
    previa.innerHTML = '<p>Leyendo el Excel…</p>';
    let libro;
    try {
      const { leerHojas } = await import('../bitacora/app.js');
      const { hojas, desp } = await leerHojas(await f.arrayBuffer());
      libro = leerListadoOltc(hojas, desp);
      if (!libro.registros.length) throw new Error('la hoja no trae renglones.');
    } catch (err) {
      previa.innerHTML = `<p class="bit-error">${esc(f.name)}: no se pudo leer. ${esc(err.message)} No se guarda nada.</p>`;
      return;
    }
    const s = resumirOltc(libro, anioActual()); const n = libro.registros.length;
    previa.innerHTML = `<p>${esc(f.name)}: <b>${n}</b> conmutadores, <b>${s.enServicio}</b> en servicio, ${s.estados.requiere} requieren mantenimiento · ${avisosOltc(libro).length} avisos de calidad.</p>
      <button type="button" class="btn btn-primary" data-oltc="confirmar">Guardar esta carga</button>`;
    q('confirmar').addEventListener('click', async () => {
      q('confirmar').disabled = true;
      try {
        await addDoc(collection(db, COL_CARGAS_OLTC), {
          ...libro, archivo: f.name.slice(0, 200),
          cargadoPor: { uid: sesion.user.uid, nombre: sesion.profile?.nombre || '' }, cargadoEn: serverTimestamp(),
        });
        previa.innerHTML = `<p class="bit-ok-t">✔ Guardada: ${n} conmutadores.</p>`;
        q('archivo').value = '';
        await recargar();
      } catch (err) {
        console.error('[oltc] guardar:', err);
        previa.innerHTML = `<p class="bit-error">No se guardó: ${esc(err.code || err.message)}</p>`;
      }
    }, { once: true });
  });
}
