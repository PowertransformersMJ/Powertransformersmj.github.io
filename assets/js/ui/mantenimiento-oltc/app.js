// Mantenimiento OLTC · pantalla. La página pages/mantenimiento-oltc.html la carga con import() (L-102).
// Se alimenta del Excel «Listado OLTC» que carga un administrador → Firestore `oltc_listado_cargas`: un documento por carga, se
// lee la última y nada se borra ni se pisa. Los mantenimientos que se registran aquí van a `oltc_mantenimientos` y se suman al
// listado, y las lecturas del contador de operaciones a `oltc_lecturas`: tampoco se borran, se anulan. Los datos nunca viven en este repositorio público.
import { collection, query, orderBy, limit, getDocs, addDoc, updateDoc, writeBatch, doc, serverTimestamp }
  from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { getDbSafe } from '../../firebase-init.js';
import { COL_CARGAS_OLTC, COL_MANTENIMIENTOS_OLTC, TOPE_MANTENIMIENTOS, COL_LECTURAS_OLTC, TOPE_LECTURAS, leerListadoOltc, resumirOltc, avisosOltc, aplicarMantenimientos } from '../../domain/mantenimiento_oltc.js';
import { esc } from '../bitacora/graficas.js';
import { pintarOltc, activarFiltros } from './tablero.js';
import { formularioHtml, formularioLecturaHtml, activarRegistro } from './registro.js';

const hoyBogota = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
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
  <div data-oltc="registro"></div>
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

  const estado = { libro: null, mants: [], lecturas: [] };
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
      let mants = []; let falla = '';
      try {
        const m = await getDocs(query(collection(db, COL_MANTENIMIENTOS_OLTC), orderBy('fecha', 'desc'), limit(TOPE_MANTENIMIENTOS)));
        mants = m.docs.map((x) => ({ ...x.data(), id: x.id }));
        if (mants.length === TOPE_MANTENIMIENTOS) falla = `Se muestran los ${TOPE_MANTENIMIENTOS} mantenimientos más recientes; puede haber más.`;
      } catch (err) {
        console.error('[oltc] mantenimientos:', err);
        falla = `No se pudieron leer los mantenimientos registrados (${err.code || err.message}): lo que se ve es solo lo del Excel.`;
      }
      let lecturas = []; let fallaL = '';
      try {
        const l = await getDocs(query(collection(db, COL_LECTURAS_OLTC), orderBy('fecha', 'desc'), limit(TOPE_LECTURAS)));
        lecturas = l.docs.map((x) => ({ ...x.data(), id: x.id }));
        if (lecturas.length === TOPE_LECTURAS) fallaL = `Se usan las ${TOPE_LECTURAS} lecturas del contador más recientes; puede haber más.`;
      } catch (err) {
        console.error('[oltc] lecturas:', err);
        fallaL = `No se pudieron leer las lecturas del contador (${err.code || err.message}): las operaciones salen como si faltaran.`;
      }
      const libro = aplicarMantenimientos(d, mants, lecturas);
      estado.libro = libro; estado.mants = mants; estado.lecturas = lecturas;
      q('cuerpo').innerHTML = [falla, fallaL].filter(Boolean).map((x) => `<p class="bit-error" role="alert">${esc(x)}</p>`).join('') + pintarOltc(libro, hoyBogota(), { mantenimientos: mants, lecturas, admin: esAdmin });
      activarFiltros(q('cuerpo'));
      if (esAdmin && !q('registro').innerHTML) q('registro').innerHTML = formularioHtml(libro, hoyBogota()) + formularioLecturaHtml(libro, hoyBogota());
    } catch (err) {
      console.error('[oltc] lectura:', err);
      q('cuerpo').innerHTML = `<p class="bit-nota">No se pudo leer: ${esc(err.code || err.message)}</p>`;
    }
  };
  await recargar();

  const autor = () => ({ uid: sesion.user.uid, nombre: sesion.profile?.nombre || '' });
  if (esAdmin) {
    activarRegistro(raiz, estado, {
      hoy: hoyBogota, recargar,
      // El mantenimiento y su lectura del contador se guardan juntos: o los dos o ninguno.
      guardar: (mantenimiento, lectura) => {
        const lote = writeBatch(db); const sello = { creadoPor: autor(), creadoEn: serverTimestamp() };
        if (mantenimiento) lote.set(doc(collection(db, COL_MANTENIMIENTOS_OLTC)), { ...mantenimiento, ...sello });
        if (lectura) lote.set(doc(collection(db, COL_LECTURAS_OLTC)), { ...lectura, ...sello });
        return lote.commit();
      },
      anular: (id, motivo, de) => updateDoc(doc(db, de === 'lectura' ? COL_LECTURAS_OLTC : COL_MANTENIMIENTOS_OLTC, id), { anulado: { ...autor(), motivo, en: serverTimestamp() } }),
    });
  }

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
    const s = resumirOltc(libro, hoyBogota()); const n = libro.registros.length;
    previa.innerHTML = `<p>${esc(f.name)}: <b>${n}</b> conmutadores, <b>${s.enServicio}</b> en servicio, ${s.estados.vencido} vencidos sin contar lo registrado en la página · ${avisosOltc(libro).length} avisos de calidad.</p>
      <button type="button" class="btn btn-primary" data-oltc="confirmar">Guardar esta carga</button>`;
    q('confirmar').addEventListener('click', async () => {
      q('confirmar').disabled = true;
      try {
        await addDoc(collection(db, COL_CARGAS_OLTC), {
          ...libro, archivo: f.name.slice(0, 200),
          cargadoPor: { uid: sesion.user.uid, nombre: sesion.profile?.nombre || '' }, cargadoEn: serverTimestamp(),
        });
        previa.innerHTML = `<p class="bit-ok-t">✔ Guardada: ${n} conmutadores.</p>`;
        q('archivo').value = ''; q('registro').innerHTML = '';
        await recargar();
      } catch (err) {
        console.error('[oltc] guardar:', err);
        previa.innerHTML = `<p class="bit-error">No se guardó: ${esc(err.code || err.message)}</p>`;
      }
    }, { once: true });
  });
}
