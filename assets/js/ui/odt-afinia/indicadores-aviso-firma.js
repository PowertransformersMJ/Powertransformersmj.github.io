// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Firma de ODT Afinia · INDICADORES · «Aviso de firma pendiente por correo» (solo admin) · 99 §278
// ──────────────────────────────────────────────────────────────────────────────
// El interruptor del aviso que recibe el Responsable O.D.T. cuando el AZT firma: aparte del de los avisos de
// cumplimiento (apagar uno no toca el otro). Plegada; lee al abrirse. Dice cómo está, deja cambiarlo («Guardar» →
// «Sí, guardar») y muestra los últimos correos. Archivo NUEVO a propósito (L-102).
// ══════════════════════════════════════════════════════════════════════════════
import { h, vaciar, aviso, mensajeDe, fechaHora } from './comun.js';
import { normalizarConfigFirma, errorConfigFirma } from '../../domain/odt_afinia_aviso_firma.js';
import { crearRepositorioAvisoFirma } from '../../data/odt_afinia_aviso_firma.js';

export const TITULO_AVISO_FIRMA = 'Aviso de firma pendiente por correo';
const AYUDA = 'Cuando el AZT firma una ODT y queda pendiente su firma como Responsable O.D.T., SGM le escribe al correo de abajo (en unos 10 a 20 minutos; varias seguidas llegan juntas). El recordatorio sale de lunes a viernes hacia las 7:00 a. m., solo si algo sigue sin su firma. Los envía el mismo script de Google de los avisos de cumplimiento, pero este interruptor es aparte.';
const ESTADOS = { pendiente: 'En cola', en_envio: 'Enviándose', enviado: 'Enviado', error: 'No se pudo enviar', descartado: 'Descartado' };

export function textoAvisoFirma(c) {
  if (!c) return 'Hoy: sin configurar (no se envía nada).';
  return 'Hoy: ' + (c.activo ? 'ACTIVO, ' + (c.recordatorio ? 'con' : 'sin') + ' recordatorio' : 'DESACTIVADO (no se envía nada)') + ' · para ' + c.nombre + ' <' + c.correo + '>.';
}

export function montarSeccionAvisoFirma(contenedor, { sesion, repo = null } = {}) {
  if (!sesion || !sesion.esAdmin || sesion.legacy) return null;
  const R = repo || crearRepositorioAvisoFirma();
  const actual = h('p', { class: 'odt-mini' });
  const activo = h('input', { type: 'checkbox', id: 'odtAvfActivo', class: 'odt-casilla' });
  const recordatorio = h('input', { type: 'checkbox', id: 'odtAvfRecordatorio', class: 'odt-casilla' });
  const correo = h('input', { type: 'email', id: 'odtAvfCorreo', class: 'odt-campo', autocomplete: 'off', maxLength: 254 });
  const nombre = h('input', { type: 'text', id: 'odtAvfNombre', class: 'odt-campo', autocomplete: 'off', maxLength: 80 });
  const campos = [activo, recordatorio, correo, nombre];
  const casilla = (el, t) => h('div', { class: 'odt-campo-fila odt-cum-activo' }, el, h('label', { htmlFor: el.id, text: t }));
  const fila = (el, t) => h('div', { class: 'odt-campo-fila' }, h('label', { htmlFor: el.id, text: t }), el);
  const st = h('div', { class: 'odt-estado', role: 'status', 'aria-live': 'polite' });
  const btnGuardar = h('button', { type: 'button', class: 'odt-btn odt-btn--primario', text: 'Guardar' });
  const btnSi = h('button', { type: 'button', class: 'odt-btn odt-btn--primario', text: 'Sí, guardar' });
  const btnNo = h('button', { type: 'button', class: 'odt-btn', text: 'Cancelar' });
  const linea = h('p', { class: 'odt-parrafo' });
  const caja = h('div', { class: 'odt-confirmar', role: 'group', 'aria-label': 'Confirmar el aviso de firma pendiente', hidden: true }, linea, h('div', { class: 'odt-acciones' }, btnSi, btnNo));
  const correos = h('div', {});
  const pasoGuardar = h('div', { hidden: true }, casilla(activo, 'Avisarme por correo cuando una ODT quede pendiente de mi firma'), casilla(recordatorio, 'Recordatorio diario si sigue pendiente (lunes a viernes)'),
    fila(correo, 'Correo que recibe el aviso'), fila(nombre, 'Nombre para el saludo'), h('div', { class: 'odt-acciones' }, btnGuardar), caja, correos);
  const det = h('details', { class: 'odt-detalles odt-ind-lectores odt-cum-config' }, h('summary', { text: TITULO_AVISO_FIRMA }),
    h('div', { class: 'odt-ind-lectores-cuerpo' }, h('p', { class: 'odt-mini', text: AYUDA }), actual, st, pasoGuardar));
  contenedor.appendChild(det);

  const datos = () => normalizarConfigFirma({ activo: activo.checked === true, recordatorio: recordatorio.checked === true, correo: correo.value, nombre: nombre.value, uid: sesion.uid });
  const poner = (c) => {
    actual.textContent = textoAvisoFirma(c);
    activo.checked = !!(c && c.activo); recordatorio.checked = c ? c.recordatorio : true;
    correo.value = (c && c.correo) || ''; nombre.value = (c && c.nombre) || '';
  };
  async function pintarCorreos() {
    vaciar(correos);
    let xs;
    try { xs = await R.listarCorreos(); } catch (e) { correos.appendChild(aviso('No se pudieron leer los últimos correos: ' + mensajeDe(e), 'aviso')); return; }
    correos.appendChild(h('p', { class: 'odt-mini', text: xs.length ? 'Últimos correos:' : 'Todavía no se ha enviado ninguno.' }));
    if (xs.length) correos.appendChild(h('ul', { class: 'odt-mini' }, xs.map((x) => h('li', { text: (x.tipo === 'recordatorio' ? 'Recordatorio' : 'Firma nueva') + ' · ' + (ESTADOS[x.estado] || x.estado) + ' · ' + fechaHora(x.enviadoEnMs || x.creadoEnMs) + ' · ODT ' + x.nros.join(', ') + (x.error ? ' · ' + x.error : '') }))));
  }
  let listo = false; let ocupado = false;
  async function cargar() {
    if (ocupado) return;
    ocupado = true; vaciar(st); st.appendChild(h('p', { class: 'odt-cargando', text: 'Consultando…' }));
    try { poner(await R.leerConfig()); listo = true; pasoGuardar.hidden = false; vaciar(st); } catch (e) {
      vaciar(st); st.appendChild(aviso(mensajeDe(e), 'error'));
      st.appendChild(h('div', { class: 'odt-acciones' }, h('button', { type: 'button', class: 'odt-btn odt-btn--chico', text: 'Reintentar', onclick: () => cargar() })));
    }
    ocupado = false;
    if (listo) await pintarCorreos();
  }
  det.addEventListener('toggle', () => { if (det.open && !listo) cargar(); });
  // Cambiar algo con la confirmación abierta la cierra: se confirma siempre lo que está escrito.
  for (const el of campos) el.addEventListener(el.type === 'checkbox' ? 'change' : 'input', () => { caja.hidden = true; });
  btnGuardar.addEventListener('click', () => {
    if (ocupado) return;
    vaciar(st); const c = datos(); const e = errorConfigFirma(c);
    if (e) { st.appendChild(aviso(e, 'error')); return; }
    linea.textContent = 'Queda así: ' + textoAvisoFirma(c).replace(/^Hoy: /, ''); caja.hidden = false;
  });
  btnNo.addEventListener('click', () => { if (!ocupado) caja.hidden = true; });
  btnSi.addEventListener('click', async () => {
    if (ocupado || caja.hidden) return;
    ocupado = true; for (const el of [...campos, btnSi, btnNo]) el.disabled = true;
    try { const g = await R.guardarConfig(datos()); poner(g); vaciar(st); st.appendChild(aviso('Guardado. ' + textoAvisoFirma(g), 'ok')); } catch (e) { vaciar(st); st.appendChild(aviso(mensajeDe(e), 'error')); }
    ocupado = false; caja.hidden = true; for (const el of [...campos, btnSi, btnNo]) el.disabled = false;
  });
  return { elemento: det, cargar };
}
