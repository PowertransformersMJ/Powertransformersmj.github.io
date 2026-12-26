// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — FACTURACIÓN · pestaña «ANS» de pages/facturacion.html (99 §283)
// ──────────────────────────────────────────────────────────────────────────────
// Las actas de acuerdos de nivel de servicio, asociadas a cada contratista y a cada mes: arriba, el cuadro contratista ×
// mes (se toca un mes y baja a su acta); abajo, cada acta con su evaluación y sus trabajos a la vista y «Abrir Word».
// «Subir ANS» recibe la carpeta entera o varios Word: propone contratista y mes leyendo cada Word, él los confirma o
// corrige y guarda en dos pasos. Solo ADMINISTRADORES con perfil. Todo texto se pinta con textContent.
// ══════════════════════════════════════════════════════════════════════════════

import { MIME_ACTA, esPeriodo } from '../../domain/facturacion_actas.js';
import { textoMes } from '../../domain/facturacion_actas_aliados.js';
import {
  CONTRATOS_ANS, TOPES_ANS, leerAns, idAns, vigentesDe, cuadroDelAnio, mesesSinAns, aniosDe, agruparAns, etiquetaContrato
} from '../../domain/facturacion_ans.js';
import { crearRepositorioAns } from '../../data/facturacion_ans.js';
import { MSG_SOLO_ADMIN, MSG_SIN_PERFIL } from '../../data/facturacion_generadores.js';

const CORTOS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const plural = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios);
const fecha = (t) => (t ? new Date(t).toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'short', timeStyle: 'short' }) : '');

function esperarSesion(ms = 30000) {
  if (window.__sgmSession) return Promise.resolve(window.__sgmSession);
  return new Promise((res) => {
    const t = setTimeout(() => res(window.__sgmSession || null), ms);
    window.addEventListener('sgm:session-ready', () => { clearTimeout(t); res(window.__sgmSession || null); }, { once: true });
  });
}
function el(tag, clase, texto, attrs = {}) {
  const e = document.createElement(tag);
  if (clase) e.className = clase;
  if (texto != null) e.textContent = texto;
  for (const [k, v] of Object.entries(attrs)) if (v !== false && v != null) e.setAttribute(k, v === true ? '' : String(v));
  return e;
}
const con = (nodo, ...hijos) => { nodo.append(...hijos.filter(Boolean)); return nodo; };
const mensaje = (clase, texto, rol) => el('p', 'fac-mensaje' + (clase ? ' fac-mensaje--' + clase : ''), texto, { role: rol });
/** Un botón; `de` es texto oculto a la vista que dice al lector de pantalla de qué acta es. */
const boton = (clase, texto, accion, attrs = {}, de = '') => con(el('button', 'btn btn--sm ' + clase, texto, { type: 'button', 'data-ans': accion, ...attrs }), de && el('span', 'fac-oculto', ' ' + de));
function opciones(sel, pares, valor) { for (const [v, t] of pares) sel.appendChild(el('option', null, t, { value: v, selected: v === valor })); return sel; }

/**
 * Monta la pestaña en `raiz`. Devuelve {refrescar}.
 * @param {{repo?: object}} [op]  para las pruebas
 */
export async function montarAns(raiz, op = {}) {
  const sesion = await esperarSesion();
  raiz.textContent = '';
  const rol = sesion ? String(sesion.role || (sesion.profile && sesion.profile.rol) || '') : '';
  const bloqueo = !sesion || rol !== 'admin' ? MSG_SOLO_ADMIN : sesion.profile && sesion.profile.legacy ? MSG_SIN_PERFIL : '';
  if (bloqueo) { raiz.appendChild(mensaje('bloqueo', bloqueo, 'status')); return { refrescar() {} }; }

  const repo = op.repo || crearRepositorioAns();
  const st = { lista: null, error: '', leyendo: false, anio: '', contrato: 'todos', hecho: '', errores: {}, anular: '', ocupado: '', subida: null };

  const vivo = el('p', 'fac-vivo', '', { role: 'status', 'aria-live': 'polite' });
  const entrada = el('input', null, null, { type: 'file', multiple: true, accept: '.docx', hidden: true, 'aria-label': 'Word de las ANS' });
  const carpeta = el('input', null, null, { type: 'file', multiple: true, webkitdirectory: true, hidden: true, 'aria-label': 'Carpeta de las ANS' });
  const panelSubida = el('div', 'fac-carga');
  const panelLista = el('div');
  const sec = con(el('section', 'fac-seccion', null, { 'aria-labelledby': 'ansTitulo' }),
    el('h2', 'fac-seccion-titulo', 'ANS · acuerdos de nivel de servicio', { id: 'ansTitulo', tabindex: '-1' }),
    el('p', 'fac-nota', 'El acta de ANS de cada contratista en cada mes, con su evaluación. Nada se borra: anular es un estado. Solo las ven los administradores.'),
    con(el('div', 'fac-acciones'), boton('btn--primary', 'Subir la carpeta ANS', 'carpeta'), boton('btn--ghost', 'Subir archivos sueltos', 'archivos'), boton('btn--ghost', 'Actualizar', 'releer')),
    panelSubida, panelLista, entrada, carpeta);
  raiz.append(vivo, sec);
  const anunciar = (t) => { vivo.textContent = ''; setTimeout(() => { vivo.textContent = t; }, 30); };
  const enfocar = (sel, subir) => setTimeout(() => { const n = raiz.querySelector(sel); if (n) { if (subir) n.scrollIntoView({ block: 'start' }); n.focus({ preventScroll: !!subir }); } }, 0);

  // ── El cuadro contratista × mes ──
  function cuadro(filas) {
    const t = el('table', 'fac-tabla fac-ans-cuadro');
    t.append(el('caption', 'fac-oculto', 'ANS de ' + st.anio + ' por contratista y mes'),
      con(el('thead'), con(el('tr'), el('th', null, 'Contratista', { scope: 'col' }), ...CORTOS.map((m) => el('th', null, m, { scope: 'col' })))));
    const tb = el('tbody');
    for (const f of filas) {
      const tr = con(el('tr'), con(el('th', null, f.etiqueta, { scope: 'row' }), el('span', 'fac-ans-contrato', f.contrato)));
      for (const m of f.meses) {
        const td = el('td');
        const que = f.etiqueta + ', ' + textoMes(m.periodo);
        if (m.ans) td.appendChild(el('button', 'fac-ans-mes', '✓', { type: 'button', 'data-ans': 'ir', 'data-id': m.ans.id, 'aria-label': 'Ver la ANS de ' + que, title: que }));
        else td.append(el('span', m.falta ? 'fac-ans-falta' : 'fac-ans-nada', m.falta ? 'Falta' : '—', { title: m.falta ? 'No hay ANS de ' + que : null }));
        tr.appendChild(td);
      }
      tb.appendChild(tr);
    }
    t.appendChild(tb);
    return con(el('div', 'fac-tabla-caja', null, { role: 'region', 'aria-label': 'ANS por contratista y mes', tabindex: '0' }), t);
  }

  function tarjeta(a) {
    const vigente = a.estado === 'vigente';
    const de = 'de ' + etiquetaContrato(a.contrato) + ', ' + textoMes(a.periodo);
    const art = con(el('article', 'fac-acta' + (vigente ? '' : ' fac-acta--anulada'), null, { id: 'ans-' + a.id, tabindex: '-1', 'aria-labelledby': 'ans-t-' + a.id }),
      con(el('div', 'fac-acta-cabeza'), el('h4', 'fac-acta-titulo', etiquetaContrato(a.contrato), { id: 'ans-t-' + a.id }),
        el('span', 'fac-chip fac-chip--' + (vigente ? 'aprobada' : 'anulada'), vigente ? 'Vigente' : 'Anulada')));
    if (a.evaluaciones.length) {
      const ul = el('ul', 'fac-items');
      for (const e of a.evaluaciones) ul.appendChild(con(el('li'), el('strong', null, e.aspecto + ': '), e.evaluacion));
      art.append(el('h5', 'fac-subtitulo', 'Evaluación'), ul);
    }
    if (a.trabajos.length) {
      const ul = el('ul', 'fac-items');
      for (const t of a.trabajos) ul.appendChild(el('li', null, t));
      art.append(el('h5', 'fac-subtitulo', 'Trabajos del mes'), ul);
    }
    if (a.avisos.length) art.appendChild(mensaje('aviso', 'Revise el Word: ' + a.avisos.join(' ')));
    art.appendChild(el('p', 'fac-nota', a.nombre + '.docx · guardada por ' + ((a.cargadoPor && a.cargadoPor.nombre) || 'un administrador') + (a.cargadoEnMs ? ' · ' + fecha(a.cargadoEnMs) : '')));
    const ocupado = !!st.ocupado;
    art.appendChild(con(el('div', 'fac-acciones'),
      boton('btn--ghost', st.ocupado === a.id ? 'Preparando…' : 'Abrir Word', 'abrir', { 'data-id': a.id, disabled: ocupado }, de),
      boton('btn--ghost', vigente ? 'Anular' : 'Volver a dejar vigente', 'estado', { 'data-id': a.id, disabled: ocupado }, de)));
    if (st.anular === a.id) {
      const choca = !vigente && vigentesDe(st.lista, a).length;
      art.appendChild(con(el('div', 'fac-cambio'),
        el('p', 'fac-confirmar', vigente ? '¿Anular esta ANS? El mes queda sin ANS vigente. Nada se borra y se puede deshacer.'
          : choca ? 'Ese mes ya tiene otra ANS vigente: anúlela primero.' : '¿Dejarla vigente otra vez?', { id: 'ans-conf', tabindex: '-1' }),
        con(el('div', 'fac-acciones'), !choca && boton('btn--primary', vigente ? 'Sí, anularla' : 'Sí', 'estado-si', { 'data-id': a.id, disabled: ocupado }), boton('btn--ghost', 'No, volver', 'estado-no', { 'data-id': a.id }))));
    }
    if (st.errores[a.id]) art.appendChild(mensaje('error', st.errores[a.id], 'alert'));
    return art;
  }

  function pintar() {
    panelLista.textContent = '';
    if (st.hecho) panelLista.appendChild(mensaje('ok', st.hecho, 'status'));
    if (st.error) { panelLista.append(mensaje('error', 'No se pudieron leer las ANS: ' + st.error, 'alert'), con(el('div', 'fac-acciones'), boton('btn--primary', 'Reintentar', 'releer'))); return; }
    if (!st.lista) { panelLista.appendChild(mensaje('', 'Leyendo las ANS…', 'status')); return; }
    if (!st.lista.length) { panelLista.appendChild(mensaje('', 'Todavía no hay ANS guardadas. Pulse «Subir la carpeta ANS».', 'status')); return; }
    const anios = aniosDe(st.lista);
    if (!anios.includes(st.anio)) st.anio = anios[0];
    const conAns = new Set(st.lista.map((x) => x.contrato));
    if (!conAns.has(st.contrato)) st.contrato = 'todos';
    const fContrato = opciones(el('select', 'fac-select', null, { id: 'ansContrato', 'data-ans-campo': 'contrato' }), [['todos', 'Todos'], ...CONTRATOS_ANS.filter((c) => conAns.has(c.contrato)).map((c) => [c.contrato, etiquetaContrato(c.contrato)])], st.contrato);
    const fAnio = opciones(el('select', 'fac-select', null, { id: 'ansAnio', 'data-ans-campo': 'anio' }), anios.map((a) => [a, a]), st.anio);
    panelLista.appendChild(con(el('div', 'fac-campo'), el('label', null, 'Año', { for: 'ansAnio' }), fAnio, el('label', null, 'Contratista', { for: 'ansContrato' }), fContrato));

    const suyas = st.lista.filter((x) => st.contrato === 'todos' || x.contrato === st.contrato);
    const vig = suyas.filter((x) => x.estado === 'vigente');
    panelLista.appendChild(cuadro(cuadroDelAnio(suyas, st.anio)));
    const faltan = mesesSinAns(suyas);
    panelLista.appendChild(el('p', 'fac-fuentes', plural(vig.length, 'ANS vigente', 'ANS vigentes') + ' en total, ' + vig.filter((x) => x.periodo.startsWith(st.anio)).length + ' de ' + st.anio + '. '
      + (faltan.length ? 'Meses sin ANS entre la primera y la última de cada contrato: ' + faltan.map((f) => f.etiqueta + ' (' + f.periodos.map(textoMes).join(', ') + ')').join('; ') + '.' : 'Ningún contrato tiene meses saltados.')));
    for (const g of agruparAns(suyas.filter((x) => x.periodo.startsWith(st.anio)))) {
      panelLista.appendChild(con(el('section', 'fac-grupo', null, { 'aria-label': g.mes }), con(el('div', 'fac-grupo-cabeza'), el('h3', 'fac-grupo-titulo', g.mes), el('p', 'fac-grupo-total', plural(g.ans.filter((x) => x.estado === 'vigente').length, 'contratista', 'contratistas'))),
        con(el('div', 'fac-actas'), ...g.ans.map(tarjeta))));
    }
  }

  async function recargar() {
    if (st.leyendo) return;
    st.leyendo = true; st.error = '';
    if (!st.lista) pintar();
    try { st.lista = await repo.listar(); } catch (e) { st.lista = null; st.error = (e && e.message) || 'error desconocido.'; }
    st.leyendo = false;
    pintar();
    if (st.subida && !st.subida.guardando) { await revisar(); pintarSubida(); }
  }

  // ── Subir: leer, revisar y guardar ──
  async function leer(files) {
    // «~$…» es el archivo temporal que deja Word abierto.
    const words = [...files].filter((f) => /\.docx$/i.test(f.name) && !f.name.startsWith('~$'));
    entrada.value = ''; carpeta.value = '';
    st.hecho = '';
    st.subida = { filas: [], leyendo: true, confirmar: false, guardando: false, error: '' };
    pintarSubida();
    if (!words.length) st.subida.error = 'Ahí no hay archivos Word (.docx).';
    else if (words.length > TOPES_ANS.archivos) st.subida.error = 'Son ' + words.length + ' archivos: suba como mucho ' + TOPES_ANS.archivos + ' a la vez.';
    else {
      for (const f of words) {
        try { st.subida.filas.push({ ans: await leerAns({ nombre: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }), incluir: true, reemplazar: false, nota: '' }); }
        catch (e) { st.subida.filas.push({ nombre: f.name, error: (e && e.message) || 'No se pudo leer.' }); }
      }
      st.subida.filas.sort((a, b) => (a.ans ? a.ans.contrato + a.ans.periodo : '') < (b.ans ? b.ans.contrato + b.ans.periodo : '') ? -1 : 1);
    }
    st.subida.leyendo = false;
    await revisar();
    pintarSubida();
    enfocar('#ansSubidaTitulo', true);
  }
  /** Qué pasa con cada fila: ya guardada, falta un dato, choca con otra de la misma subida o hay una vigente que reemplazar. */
  async function revisar() {
    const vistas = new Map();
    for (const f of st.subida.filas) {
      if (!f.ans || f.guardada) continue;
      f.bloqueo = ''; f.vigente = null; f.ya = false;
      const { contrato, periodo } = f.ans;
      if (!contrato || !esPeriodo(periodo)) { f.bloqueo = 'Elija el contratista y el mes.'; continue; }
      if (!st.lista) { f.bloqueo = 'No se han podido leer las ANS guardadas: pulse «Actualizar».'; continue; }
      const id = await idAns(f.ans);
      const igual = st.lista.find((x) => x.id === id);
      if (igual) { f.ya = true; f.bloqueo = 'Ya está guardada en ese mes' + (igual.estado === 'anulada' ? ' (Anulada: puede volver a dejarla vigente abajo).' : '.'); continue; }
      const clave = contrato + periodo;
      if (f.incluir && vistas.has(clave)) { f.bloqueo = 'Otro archivo de esta subida («' + vistas.get(clave) + '») es del mismo contratista y mes: deje solo uno.'; continue; }
      if (f.incluir) vistas.set(clave, f.ans.nombre);
      f.vigente = vigentesDe(st.lista, f.ans)[0] || null;
      if (f.vigente && !f.reemplazar) f.bloqueo = 'Ese mes ya tiene una ANS vigente. Marque «Reemplazarla» si esta es la buena.';
    }
  }
  const listas = () => st.subida.filas.filter((f) => f.ans && f.incluir && !f.bloqueo && !f.guardada);

  function pintarSubida() {
    panelSubida.textContent = '';
    const s = st.subida;
    if (!s) return;
    const caja = con(el('section', 'fac-previa', null, { 'aria-labelledby': 'ansSubidaTitulo' }), el('h3', 'fac-panel-titulo', 'Revise antes de guardar', { id: 'ansSubidaTitulo', tabindex: '-1' }));
    panelSubida.appendChild(caja);
    if (s.leyendo) { caja.appendChild(mensaje('', 'Leyendo los archivos…', 'status')); return; }
    if (s.error) caja.appendChild(mensaje('error', s.error, 'alert'));
    if (s.filas.length) {
      caja.appendChild(el('p', 'fac-nota', 'El contratista y el mes salen de lo que dice cada Word. Corríjalos aquí si hace falta.'));
      const tb = el('tbody');
      s.filas.forEach((f, k) => {
        const tr = el('tr'); tb.appendChild(tr);
        if (!f.ans) { tr.append(el('td'), el('th', null, f.nombre, { scope: 'row' }), el('td', 'fac-problemas', 'No se guarda: ' + f.error, { colspan: '2' })); return; }
        const fijo = s.guardando || f.guardada;
        const inc = el('input', null, null, { type: 'checkbox', 'data-ans-fila': k, 'data-ans-campo': 'incluir', 'aria-label': 'Guardar ' + f.ans.nombre, disabled: fijo }); inc.checked = f.incluir;
        const sel = opciones(el('select', 'fac-select', null, { 'data-ans-fila': k, 'data-ans-campo': 'fila-contrato', 'aria-label': 'Contratista de ' + f.ans.nombre, disabled: fijo }), [['', 'Elija…'], ...CONTRATOS_ANS.map((c) => [c.contrato, etiquetaContrato(c.contrato)])], f.ans.contrato);
        const mes = el('input', 'fac-select', null, { type: 'month', 'data-ans-fila': k, 'data-ans-campo': 'fila-periodo', 'aria-label': 'Mes de ' + f.ans.nombre, disabled: fijo }); mes.value = f.ans.periodo;
        const estado = el('td', 'fac-nota-col');
        if (f.guardada) estado.appendChild(el('p', 'fac-estado fac-estado--ok', 'Guardada'));
        else if (f.error) estado.appendChild(el('p', 'fac-estado fac-estado--desconocido', f.error));
        else if (!f.incluir) estado.appendChild(el('p', 'fac-estado fac-estado--vacio', 'No se guarda'));
        else estado.appendChild(el('p', 'fac-estado fac-estado--' + (f.ya ? 'vacio' : f.bloqueo ? 'aviso' : 'ok'), f.bloqueo || (f.vigente ? 'Lista: reemplaza a la vigente' : 'Lista')));
        if (f.vigente && !f.guardada && f.incluir) {
          const r = el('input', null, null, { type: 'checkbox', id: 'ans-r-' + k, 'data-ans-fila': k, 'data-ans-campo': 'reemplazar', disabled: fijo }); r.checked = f.reemplazar;
          estado.appendChild(con(el('div', 'fac-campo'), r, el('label', null, 'Reemplazarla (la anterior queda Anulada)', { for: 'ans-r-' + k })));
        }
        for (const v of f.ans.avisos) estado.appendChild(el('p', 'fac-nota', '⚠ ' + v));
        tr.append(con(el('td'), inc), el('th', 'fac-ans-archivo', f.ans.nombre, { scope: 'row' }), con(el('td', 'fac-ans-datos'), sel, mes), estado);
      });
      caja.appendChild(con(el('div', 'fac-tabla-caja', null, { role: 'region', 'aria-label': 'Archivos por guardar', tabindex: '0' }),
        con(el('table', 'fac-tabla'), con(el('thead'), con(el('tr'), ...['Guardar', 'Archivo', 'Contratista y mes', 'Estado'].map((h) => el('th', null, h, { scope: 'col' })))), tb)));
    }
    const n = listas().length;
    const acc = el('div', 'fac-acciones');
    if (s.confirmar && n) {
      const rr = listas().filter((f) => f.vigente).length;
      caja.appendChild(el('p', 'fac-confirmar', '¿Guardar ' + plural(n, 'ANS', 'ANS') + ' en SGM?' + (rr ? ' ' + plural(rr, 'reemplaza', 'reemplazan') + ' a la vigente de su mes, que queda Anulada.' : ''), { id: 'ansConfirmar', tabindex: '-1' }));
      acc.append(boton('btn--primary', s.guardando ? s.guardando : 'Sí, guardar', 'guardar-si', { disabled: !!s.guardando }), boton('btn--ghost', 'No, volver', 'guardar-no', { disabled: !!s.guardando }));
    } else {
      if (n) acc.appendChild(boton('btn--primary', 'Guardar ' + n + ' ANS', 'guardar'));
      acc.appendChild(boton('btn--ghost', 'Cerrar', 'cerrar'));
    }
    caja.appendChild(acc);
  }

  async function guardar() {
    const s = st.subida; const cola = listas(); let bien = 0; let mal = 0;
    for (const f of cola) {
      s.guardando = 'Guardando ' + (bien + mal + 1) + ' de ' + cola.length + '…'; pintarSubida();
      try { await repo.guardar(f.ans, { anular: f.reemplazar ? f.vigente : null }); f.guardada = true; f.error = ''; bien++; } catch (e) { f.error = 'No se guardó: ' + ((e && e.message) || 'error desconocido.'); mal++; }
    }
    s.guardando = false; s.confirmar = false;
    const t = 'Se ' + (bien === 1 ? 'guardó 1 ANS' : 'guardaron ' + bien + ' ANS') + (mal ? ' y ' + plural(mal, 'no se pudo guardar (abajo dice', 'no se pudieron guardar (abajo dice') + ' por qué).' : '.');
    if (!mal) st.subida = null; else for (const f of s.filas) if (f.error && f.ans) f.reemplazar = false;
    st.hecho = t; anunciar(t);
    pintarSubida();
    await recargar();
    enfocar('#ansTitulo', true);
  }

  async function abrir(a) {
    st.ocupado = a.id; delete st.errores[a.id]; pintar();
    try {
      const url = URL.createObjectURL(new Blob([await repo.leerWord(a)], { type: MIME_ACTA.docx }));
      const enlace = el('a', null, null, { href: url, download: a.nombre + '.docx', hidden: true });
      document.body.appendChild(enlace); enlace.click();
      setTimeout(() => { URL.revokeObjectURL(url); enlace.remove(); }, 2000);
      anunciar('Se descargó el Word.');
    } catch (e) { st.errores[a.id] = 'No se pudo abrir el Word: ' + ((e && e.message) || 'error desconocido.'); }
    st.ocupado = ''; pintar();
    enfocar(`[data-ans="abrir"][data-id="${a.id}"]`);
  }
  async function cambiar(a) {
    st.ocupado = a.id; delete st.errores[a.id]; pintar();
    const estado = a.estado === 'vigente' ? 'anulada' : 'vigente';
    try { await repo.cambiarEstado(a, estado); st.hecho = 'Listo: la ANS de ' + etiquetaContrato(a.contrato) + ', ' + textoMes(a.periodo) + ', quedó ' + (estado === 'vigente' ? 'Vigente' : 'Anulada') + '.'; anunciar(st.hecho); } catch (e) { st.errores[a.id] = (e && e.message) || 'No se pudo cambiar.'; }
    st.ocupado = ''; st.anular = '';
    await recargar();
    enfocar(`[data-ans="estado"][data-id="${a.id}"]`);
  }

  raiz.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-ans]');
    if (!b) return undefined;
    const que = b.dataset.ans; const a = b.dataset.id && (st.lista || []).find((x) => x.id === b.dataset.id);
    if ((que === 'carpeta' || que === 'archivos') && !(st.subida && st.subida.guardando)) return (que === 'carpeta' ? carpeta : entrada).click();
    if (que === 'releer') { st.hecho = ''; st.errores = {}; return recargar(); }
    if (que === 'cerrar') { st.subida = null; return pintarSubida(); }
    if (que === 'guardar') { st.subida.confirmar = true; pintarSubida(); return enfocar('#ansConfirmar'); }
    if (que === 'guardar-no') { st.subida.confirmar = false; return pintarSubida(); }
    if (que === 'guardar-si') return guardar();
    if (!a) return undefined;
    if (que === 'ir') return enfocar('#ans-' + a.id, true);
    if (que === 'abrir') return abrir(a);
    if (que === 'estado') { st.anular = a.id; st.hecho = ''; pintar(); return enfocar('#ans-conf'); }
    if (que === 'estado-no') { st.anular = ''; pintar(); return enfocar(`[data-ans="estado"][data-id="${a.id}"]`); }
    if (que === 'estado-si') return cambiar(a);
    return undefined;
  });
  raiz.addEventListener('change', async (ev) => {
    const t = ev.target;
    if (t === entrada || t === carpeta) { if (t.files.length) await leer([...t.files]); return; }
    const campo = t.dataset.ansCampo;
    if (campo === 'anio' || campo === 'contrato') { st[campo] = t.value; pintar(); enfocar('#' + t.id); return; }
    const f = t.dataset.ansFila != null && st.subida && st.subida.filas[Number(t.dataset.ansFila)];
    if (!f) return;
    if (campo === 'incluir') f.incluir = t.checked;
    if (campo === 'reemplazar') f.reemplazar = t.checked;
    // Cambió el mes o el contratista: lo que había marcado para reemplazar ya no es esa acta.
    if (campo === 'fila-contrato') { f.ans.contrato = t.value; f.reemplazar = false; }
    if (campo === 'fila-periodo') { f.ans.periodo = t.value; f.reemplazar = false; }
    f.error = ''; st.subida.confirmar = false;
    await revisar(); pintarSubida();
    enfocar(`[data-ans-fila="${t.dataset.ansFila}"][data-ans-campo="${campo}"]`);
  });

  await recargar();
  return { refrescar: () => recargar() };
}
