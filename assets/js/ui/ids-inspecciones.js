// IDS · pantalla (pages/ids.html la carga con import(), L-102). Los datos viven en Firestore `ids_inspecciones/{huella}` y
// los PDF en Storage `ids_inspecciones/{huella}` (traen cédulas y celulares: solo un administrador los sube y los baja,
// siempre con sesión, nunca con enlace público). Nada se borra ni se pisa: una IDS corregida se sube y queda encima.
import { collection, doc, query, limit, getDocs, getDoc, setDoc, serverTimestamp }
  from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { ref, uploadBytes, getBytes, getMetadata } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js';
import { getDbSafe, getStorageSafe } from '../firebase-init.js';
import { cargarPdfJs, PDFJS_CMAP_URL, PDFJS_FONTS_URL, PDFJS_OPCIONES_SEGURAS } from '../pdfjs-loader.js';
import {
  COL_IDS, FRENTES, TOTAL_PREGUNTAS, leerIds, vigentes, indicadores, avisos, respondidas, contar, pct, nombreFrente,
} from '../domain/ids_inspecciones.js';

const TOPE = 400; const MAX_PDF = 10 * 1024 * 1024;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hoyCo = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());

function esperarSesion(ms = 30000) {
  if (window.__sgmSession) return Promise.resolve(window.__sgmSession);
  return new Promise((res) => {
    const t = setTimeout(() => res(window.__sgmSession || null), ms);
    const ya = () => { clearTimeout(t); res(window.__sgmSession || null); };
    window.addEventListener('sgm:session-ready', ya, { once: true });
    document.addEventListener('sgm:session-ready', ya, { once: true });
  });
}

/** Texto posicionado de un PDF, para el dominio. */
export async function textosDePdf(lib, bytes) {
  const tarea = lib.getDocument({ data: bytes, cMapUrl: PDFJS_CMAP_URL, cMapPacked: true, standardFontDataUrl: PDFJS_FONTS_URL, ...PDFJS_OPCIONES_SEGURAS });
  try {
    const d = await tarea.promise; const out = [];
    if (d.numPages > 40) throw new Error('El PDF tiene demasiadas páginas para ser una IDS.');
    for (let p = 1; p <= d.numPages; p += 1) {
      const c = await (await d.getPage(p)).getTextContent();
      for (const i of c.items) if (i.str?.trim()) out.push({ p, x: i.transform[4], y: i.transform[5], w: i.width, s: i.str });
    }
    return out;
  } finally { await tarea.destroy(); }
}
async function huellaDe(buf) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const PARTES = [['S', 'si', 'Sí cumple'], ['N', 'no', 'No cumple'], ['A', 'na', 'No aplica'], ['_', 'bl', 'En blanco']];
const barra = (g) => `<div class="ids-barra" role="img" aria-label="${esc(PARTES.map(([k, , n]) => `${n}: ${g[k]}`).join(', '))}">${
  PARTES.map(([k, cl, n]) => (g[k] ? `<i class="${cl}" style="flex:${g[k]}" title="${n}: ${g[k]} de ${g.total}"></i>` : '')).join('')}</div>`;

function pintarTablero(lista, { anio, trimestre, esAdmin }) {
  const hoy = hoyCo(); const k = indicadores(lista, { anio, trimestre, hoy }); const V = vigentes(lista).filter((r) => r.anio === anio);
  const kp = [
    ['Cobertura', pct(k.cubiertas, k.programadas), `${k.cubiertas} de ${k.programadas} inspecciones cargadas`],
    ['Diligenciamiento', pct(k.respondidas, k.preguntas), `${k.preguntas - k.respondidas} preguntas en blanco · IDS completas: ${k.completas}`],
    ['Conformidad', pct(k.si, k.si + k.no), `${k.si} «Sí» y ${k.no} «No»; no cuenta «No aplica»`],
    ['Respuestas con soporte', String(k.soportes), 'con condición, observación o soporte escrito'],
  ];
  const celda = (f, q) => {
    const r = V.find((x) => x.frente === f.id && x.trimestre === q);
    if (!r) return '<td class="falta"><b>Falta</b><span>no está cargada</span></td>';
    const d = respondidas(r); const no = contar(r.respuestas).N;
    const cl = d === TOTAL_PREGUNTAS ? 'ok' : d >= TOTAL_PREGUNTAS - 8 ? 'medio' : 'bajo';
    return `<td class="${cl}"><b>${d}/${TOTAL_PREGUNTAS}${no ? ` · ${no} No` : ''}</b><span>${r.fecha.slice(8)}/${r.fecha.slice(5, 7)} · ${esc(r.lugar.replace(/^SSEE\s+/i, '').slice(0, 40))}</span>${
      esAdmin ? `<button type="button" class="ids-pdf" data-pdf="${esc(r.id)}">Descargar PDF</button>` : ''}</td>`;
  };
  const av = avisos(lista, { anio, hoy });
  return `<div class="ids-kpis">${kp.map(([a, b, c]) => `<div class="ids-card"><b>${a}</b><strong>${b}</strong><span>${c}</span></div>`).join('')}</div>
  <section class="ids-card"><h2>Qué se respondió en cada grupo del formato</h2><p>A la derecha, el porcentaje de preguntas respondidas.</p>
    <div class="ids-leyenda">${PARTES.map(([, cl, n]) => `<span><i class="${cl}"></i>${n}</span>`).join('')}</div>
    ${k.grupos.map((g) => `<div class="ids-fila"><span>${g.nombre}</span>${barra(g)}<em>${pct(g.total - g._, g.total)}</em></div>`).join('')}</section>
  <section class="ids-card"><h2>Preguntas respondidas por contratista y trimestre</h2>
    <p>Azul: completa. Amarillo claro: 1 a 8 en blanco. Amarillo fuerte: más de 8 en blanco.</p>
    <div class="ids-scroll"><table class="ids-tabla"><thead><tr><th scope="col">Contratista</th>${[1, 2, 3, 4].map((q) => `<th scope="col">Trimestre ${q}</th>`).join('')}</tr></thead>
    <tbody>${FRENTES.map((f) => `<tr><th scope="row">${f.nombre}</th>${[1, 2, 3, 4].map((q) => celda(f, q)).join('')}</tr>`).join('')}</tbody></table></div>
    <p class="ids-estado" data-ids="descarga" role="status" aria-live="polite"></p></section>
  <section class="ids-card"><h2>Por revisar en los documentos (${av.length})</h2>${
    av.length ? `<ul>${av.map((a) => `<li><b>${esc(a.titulo)}:</b> ${esc(a.texto)}</li>`).join('')}</ul>` : '<p>Nada por revisar.</p>'}</section>`;
}

export async function montarIds(raiz) {
  const sesion = await esperarSesion(); const db = getDbSafe();
  if (!sesion || !db) { raiz.innerHTML = '<p class="ids-nota">Sin sesión.</p>'; return; }
  const esAdmin = sesion.role === 'admin' && sesion.profile?.activo === true;
  let lista = []; let anio = 0; let trimestre = 0; let listas = [];

  raiz.innerHTML = `${esAdmin ? `<details class="ids-card" data-ids="panel"><summary>Cargar IDS (PDF)</summary>
      <p>Elija uno o varios PDF del formato NT.00034.RH-SST-FO.02. Se guardan en el almacenamiento privado; solo un administrador puede descargarlos.</p>
      <label class="ids-archivo">Archivos PDF <input type="file" accept="application/pdf,.pdf" multiple data-ids="archivos"></label>
      <div data-ids="previa" role="status" aria-live="polite"></div></details>` : ''}
    <div class="ids-filtros"><label>Año <select data-ids="anio"></select></label>
      <div role="group" aria-label="Periodo">${['Todo el año', 'Trimestre 1', 'Trimestre 2', 'Trimestre 3', 'Trimestre 4'].map((t, i) => `<button type="button" data-q="${i}" aria-pressed="${i === 0}">${t}</button>`).join('')}</div></div>
    <div data-ids="cuerpo"><p class="ids-nota">Cargando las inspecciones…</p></div>`;
  const q = (k) => raiz.querySelector(`[data-ids="${k}"]`);

  const pintar = () => {
    raiz.querySelectorAll('[data-q]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.q) === trimestre)));
    q('cuerpo').innerHTML = lista.length ? pintarTablero(lista, { anio, trimestre, esAdmin })
      : `<section class="ids-card"><h2>Aún no hay inspecciones cargadas</h2><p>${esAdmin ? 'Cárguelas con el recuadro de arriba.' : 'Un administrador debe cargarlas.'}</p></section>`;
  };
  const recargar = async () => {
    try {
      const s = await getDocs(query(collection(db, COL_IDS), limit(TOPE)));
      lista = s.docs.map((d) => ({ id: d.id, ...d.data() }));
    } catch (err) {
      console.error('[ids] lectura:', err);
      q('cuerpo').innerHTML = `<p class="ids-nota">No se pudieron leer las inspecciones: ${esc(err.code || err.message)}</p>`; return;
    }
    const anios = [...new Set(lista.map((r) => r.anio))].sort((a, b) => b - a);
    if (!anios.length) anios.push(Number(hoyCo().slice(0, 4)));
    if (!anios.includes(anio)) [anio] = anios;
    q('anio').innerHTML = anios.map((a) => `<option value="${a}"${a === anio ? ' selected' : ''}>${a}</option>`).join('');
    pintar();
    if (lista.length >= TOPE) q('cuerpo').insertAdjacentHTML('afterbegin', `<p class="ids-nota">Se alcanzó el tope de ${TOPE} inspecciones leídas: puede faltar alguna.</p>`);
  };

  raiz.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.q != null) { trimestre = Number(b.dataset.q); pintar(); return; }
    if (b.dataset.pdf) {
      const r = lista.find((x) => x.id === b.dataset.pdf); b.disabled = true; q('descarga').textContent = 'Descargando…';
      try {
        const buf = await getBytes(ref(getStorageSafe(), `${COL_IDS}/${r.id}`));
        if (await huellaDe(buf) !== r.id) throw new Error('el archivo no coincide con su huella');
        const u = URL.createObjectURL(new Blob([buf], { type: 'application/pdf' })); const a = document.createElement('a');
        a.href = u; a.download = `IDS ${r.anio} T${r.trimestre} ${nombreFrente(r.frente)}.pdf`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 60000);
        q('descarga').textContent = `Descargado: ${a.download}`;
      } catch (err) { console.error('[ids] descarga:', err); q('descarga').textContent = `No se pudo descargar: ${err.code || err.message}`; }
      b.disabled = false; return;
    }
    if (b.dataset.ids === 'guardar') await guardar(b);
  });
  q('anio').addEventListener('change', (e) => { anio = Number(e.target.value); pintar(); });

  const opciones = (ops, v) => ops.map(([id, n]) => `<option value="${id}"${id === v ? ' selected' : ''}>${n}</option>`).join('');
  async function leerArchivos(archivos) {
    listas = []; const malos = []; const previa = q('previa'); let lib;
    try { lib = await cargarPdfJs(); } catch (err) { previa.innerHTML = '<p class="ids-error">No se pudo descargar el lector de PDF (¿sin internet?).</p>'; return; }
    for (const [i, f] of archivos.entries()) {
      previa.innerHTML = `<p>Leyendo ${i + 1} de ${archivos.length}…</p>`;
      try {
        if (f.size > MAX_PDF) throw new Error('pesa más de 10 MB');
        const buf = await f.arrayBuffer(); const huella = await huellaDe(buf);
        const datos = leerIds(await textosDePdf(lib, new Uint8Array(buf.slice(0))), `${f.webkitRelativePath || ''} ${f.name}`);
        if (lista.some((r) => r.id === huella)) { malos.push(`${f.name}: ya estaba cargada.`); continue; }
        if (listas.some((r) => r.huella === huella)) { malos.push(`${f.name}: está repetida en esta selección.`); continue; }
        listas.push({ buf, huella, datos, archivo: f.name.slice(0, 200) });
      } catch (err) { malos.push(`${f.name}: ${err.message}`); }
    }
    previa.innerHTML = `${malos.length ? `<ul class="ids-error">${malos.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>` : ''}${listas.length ? `
      <p><b>${listas.length}</b> listas para guardar. Revise contratista y trimestre:</p><div class="ids-scroll"><table class="ids-previa"><thead><tr><th scope="col">Archivo</th><th scope="col">Fecha</th><th scope="col">Contratista</th><th scope="col">Trimestre</th><th scope="col">Respondidas</th></tr></thead><tbody>${
      listas.map((r, i) => `<tr><td>${esc(r.archivo)}</td><td>${r.datos.fecha}</td>
        <td><select data-frente="${i}" aria-label="Contratista de ${esc(r.archivo)}">${opciones([['', 'Elija…'], ...FRENTES.map((f) => [f.id, f.nombre])], r.datos.frente)}</select></td>
        <td><select data-trim="${i}" aria-label="Trimestre de ${esc(r.archivo)}">${opciones([1, 2, 3, 4].map((n) => [n, n]), r.datos.trimestre)}</select></td><td>${respondidas(r.datos)}/${TOTAL_PREGUNTAS}</td></tr>`).join('')
    }</tbody></table></div><button type="button" class="btn btn-primary" data-ids="guardar">Guardar ${listas.length} IDS</button>` : ''}`;
  }
  async function guardar(boton) {
    listas.forEach((r, i) => { r.datos.frente = raiz.querySelector(`[data-frente="${i}"]`).value; r.datos.trimestre = Number(raiz.querySelector(`[data-trim="${i}"]`).value); });
    raiz.querySelector('.ids-aviso')?.remove();
    const avisar = (m) => boton.insertAdjacentHTML('afterend', `<p class="ids-error ids-aviso">${esc(m)}</p>`);
    if (listas.some((r) => !r.datos.frente)) { avisar('Elija el contratista de cada archivo.'); return; }
    const claves = listas.map((r) => `${r.datos.anio}|${r.datos.trimestre}|${r.datos.frente}`);
    if (new Set(claves).size < claves.length) { avisar('Hay dos archivos para el mismo contratista y trimestre. Corrija el trimestre o quite uno.'); return; }
    boton.disabled = true; let ok = 0; const fallas = [];
    for (const r of listas) {
      boton.textContent = `Guardando ${ok + fallas.length + 1} de ${listas.length}…`;
      try {
        const s = ref(getStorageSafe(), `${COL_IDS}/${r.huella}`);
        try { await uploadBytes(s, r.buf, { contentType: 'application/octet-stream', customMetadata: { huella: r.huella } }); } catch (err) {
          // Un intento anterior pudo subir el PDF y fallar después: si ya está completo, se sigue con el registro.
          const m = await getMetadata(s).catch(() => null); if (!m || m.size !== r.buf.byteLength) throw err;
        }
        const d = doc(db, COL_IDS, r.huella);
        await setDoc(d, { version: 1, ...r.datos, archivo: r.archivo, cargadoPor: { uid: sesion.user.uid, nombre: sesion.profile?.nombre || '' }, cargadoEn: serverTimestamp() });
        if (!(await getDoc(d)).exists()) throw new Error('no quedó guardada');
        ok += 1;
      } catch (err) { console.error('[ids] guardar:', err); fallas.push(`${r.archivo}: ${err.code || err.message}`); }
    }
    const total = listas.length; listas = []; q('archivos').value = '';
    q('previa').innerHTML = `<p><b>Guardadas: ${ok} de ${total}.</b></p>${fallas.length ? `<ul class="ids-error">${fallas.map((m) => `<li>${esc(m)}</li>`).join('')}</ul><p>Vuelva a elegir las que fallaron.</p>` : ''}`;
    await recargar();
  }
  q('archivos')?.addEventListener('change', (e) => { const fs = [...e.target.files]; if (fs.length) leerArchivos(fs); });
  await recargar();
}
