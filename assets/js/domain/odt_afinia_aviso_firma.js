// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Firma de ODT Afinia · AVISO DE FIRMA PENDIENTE por correo (dominio PURO) · 99 §278
// ──────────────────────────────────────────────────────────────────────────────
// Pedido del Ingeniero (2026-12-22): avisarle a SU correo cuando el AZT firma una ODT y queda pendiente su firma como
// Responsable O.D.T. Decidió «Sí, con recordatorio»:
//   · 'nuevas': las ODT en PENDIENTE_RESPONSABLE que le tocan y no se le han avisado. Si el AZT acaba de firmar otra
//     (hace menos de CALMA_MS) se espera al turno siguiente, para que una tanda llegue en un solo correo (como mucho
//     ESPERA_MAX_MS desde la primera);
//   · 'recordatorio': uno al día, de lunes a viernes, en el primer turno desde las 7:00 a. m. de Colombia, con las que
//     se avisaron un día ANTERIOR y siguen sin su firma. Sin pendientes, nada.
// Lo mueve la llamada del script de Google cada 10 minutos (functions/aviso_firma.mjs): sin función ni programador nuevos.
// Interruptor propio (odt_afinia_config/aviso_firma), aparte del de los avisos de cumplimiento. El correo y el nombre
// viven en esa configuración, nunca en el código (repo público).
// Sin la base, sin DOM, sin red. Archivo NUEVO a propósito (L-102).
// ══════════════════════════════════════════════════════════════════════════════

import { FIRMA, firmaHtml } from './odt_afinia_cumplimiento_avisos.js';
import { RE_CORREO } from './odt_afinia_cumplimiento.js';

export const COL_AVISO_FIRMA = Object.freeze({
  config: Object.freeze({ col: 'odt_afinia_config', doc: 'aviso_firma' }),
  estado: Object.freeze({ col: 'odt_afinia_config', doc: 'aviso_firma_estado' }),
  correos: 'odt_afinia_correos_firma'
});
export const CALMA_MS = 3 * 60 * 1000;
export const ESPERA_MAX_MS = 20 * 60 * 1000;
export const HORA_RECORDATORIO = 7;
/** Después de esta hora ya no sale el recordatorio del día (si la plataforma estuvo caída en la mañana). */
export const HORA_LIMITE_RECORDATORIO = 12;
/** Un correo que no salió en este tiempo ya no dice la verdad: se descarta (el recordatorio trae lo vigente). */
export const VIGENCIA_CORREO_MS = 12 * 60 * 60 * 1000;
export const URL_ODT = 'https://powertransformersmj.github.io/pages/firma-odt-afinia.html#odt=';
const DESFASE_COLOMBIA_MS = 5 * 60 * 60 * 1000;
const RE_ID = /^firma_(nuevas|recordatorio)_[0-9]{8}(_[A-Za-z0-9]{20})?$/;
export const esIdCorreoFirma = (v) => typeof v === 'string' && RE_ID.test(v);

const limpiar = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
const escapar = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dos = (n) => String(n).padStart(2, '0');
const enColombia = (ms) => new Date(ms - DESFASE_COLOMBIA_MS);
/** 'aaaa-mm-dd' en hora de Colombia. */
export const diaColombia = (ms) => enColombia(ms).toISOString().slice(0, 10);
/** 'dd/mm/aaaa hh:mm' en hora de Colombia; '—' si no hay hora. */
export function fechaHoraColombia(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return '—';
  const d = enColombia(ms);
  return dos(d.getUTCDate()) + '/' + dos(d.getUTCMonth() + 1) + '/' + d.getUTCFullYear() + ' ' + dos(d.getUTCHours()) + ':' + dos(d.getUTCMinutes());
}

// ── Configuración: EXACTAMENTE {activo, recordatorio, correo, nombre, uid} (la misma forma que exige la regla) ──
export function normalizarConfigFirma(d) {
  const x = d && typeof d === 'object' ? d : {};
  return { activo: x.activo === true, recordatorio: x.recordatorio === true, correo: limpiar(x.correo).toLowerCase(), nombre: limpiar(x.nombre), uid: typeof x.uid === 'string' ? x.uid : '' };
}
export function errorConfigFirma(c) {
  if (!c || !RE_CORREO.test(c.correo)) return 'Escriba un correo válido para recibir el aviso.';
  if (!c.nombre || c.nombre.length > 80) return 'Escriba el nombre para el saludo (hasta 80 caracteres).';
  if (!c.uid) return 'No se sabe a quién le toca firmar: recargue la página.';
  return null;
}

// ── Qué toca en este turno ───────────────────────────────────────────────────
/**
 * @param {{pendientes:Array<{id:string, firmadaMs:number}>, avisadas?:Record<string,string>, ultimoRecordatorio?:string,
 *   ahoraMs:number, recordatorio:boolean}} p  avisadas: id de la ODT → día ('aaaa-mm-dd') en que se avisó
 * @returns {{nuevas:object[], recordar:object[], avisadas:Record<string,string>, ultimoRecordatorio:string}}
 *   avisadas y ultimoRecordatorio: como quedan si los correos se encolan (lo que ya se firmó sale de la lista)
 */
export function decidirTurno({ pendientes, avisadas = {}, ultimoRecordatorio = '', ahoraMs, recordatorio }) {
  const hoy = diaColombia(ahoraMs);
  const local = enColombia(ahoraMs);
  const quedan = {};
  for (const o of pendientes) if (avisadas[o.id]) quedan[o.id] = avisadas[o.id];
  let nuevas = pendientes.filter((o) => !avisadas[o.id]);
  const horas = nuevas.map((o) => Number(o.firmadaMs) || 0);
  const sigueFirmando = nuevas.length > 0 && ahoraMs - Math.max(...horas) < CALMA_MS && ahoraMs - Math.min(...horas) < ESPERA_MAX_MS;
  if (sigueFirmando) nuevas = [];
  for (const o of nuevas) quedan[o.id] = hoy;
  const laboral = local.getUTCDay() >= 1 && local.getUTCDay() <= 5;
  const enHora = local.getUTCHours() >= HORA_RECORDATORIO && local.getUTCHours() < HORA_LIMITE_RECORDATORIO;
  const recordar = recordatorio && laboral && enHora && ultimoRecordatorio !== hoy
    ? pendientes.filter((o) => avisadas[o.id] && avisadas[o.id] < hoy) : [];
  return { nuevas, recordar, avisadas: quedan, ultimoRecordatorio: recordar.length ? hoy : ultimoRecordatorio };
}
/** Un id que no se repite: el día y, en 'nuevas', la primera ODT de la tanda (una ODT pasa una sola vez por este turno). */
export const idCorreoFirma = (tipo, ahoraMs, odts) => 'firma_' + tipo + '_' + diaColombia(ahoraMs).replace(/-/g, '') + (tipo === 'nuevas' ? '_' + odts[0].id : '');

// ── El correo ────────────────────────────────────────────────────────────────
const COLUMNAS = ['N.º ODT', 'Subestación', 'Equipo', 'Fecha del trabajo', 'Firmó el AZT', 'En SGM'];
const PIE = 'Correo automático de SGM';
/** Cómo se nombra a quien firmó (`azt` ya trae su tratamiento) o, si firmaron varios, «Los AZT». */
function quienFirmo(odts) {
  const xs = [...new Set(odts.map((o) => limpiar(o.azt)).filter(Boolean))];
  return xs.length === 1 ? { nombre: 'El ' + xs[0], verbo: 'firmó' } : { nombre: 'Los AZT', verbo: 'firmaron' };
}
/** @param {{tipo:'nuevas'|'recordatorio', odts:object[], nombre:string}} p  @returns {{asunto:string, texto:string, html:string}} */
export function armarCorreoFirma({ tipo, odts, nombre }) {
  const xs = [...odts].sort((a, b) => (a.firmadaMs || 0) - (b.firmadaMs || 0) || String(a.nro).localeCompare(String(b.nro)));
  const n = xs.length; const q = quienFirmo(xs);
  const asunto = tipo === 'nuevas'
    ? 'SGM · ' + q.nombre + ' ' + q.verbo + ' ' + n + ' ODT: falta su firma'
    : 'SGM · Recordatorio: ' + n + ' ODT ' + (n === 1 ? 'espera' : 'esperan') + ' su firma';
  const intro = tipo === 'nuevas'
    ? q.nombre + ' ' + q.verbo + ' ' + n + ' ODT. Ahora falta su firma como Responsable O.D.T.'
    : (n === 1 ? 'Esta ODT sigue' : 'Estas ' + n + ' ODT siguen') + ' esperando su firma como Responsable O.D.T.';
  const cierre = 'Después de su firma, cada ODT queda lista para descargarla y cerrarla en Afinia.';
  const saludo = 'Buen día, ' + nombre + ':';
  const fila = (o) => [o.nro, limpiar(o.subestacion) || '—', limpiar(o.equipo) || '—', limpiar(o.fechaTrabajo) || '—', fechaHoraColombia(o.firmadaMs)];
  const texto = [saludo, '', intro, '', ...xs.map((o) => '  • ' + fila(o).map((v, i) => COLUMNAS[i] + ': ' + v).join(' · ') + '\n    Abrir y firmar: ' + URL_ODT + o.id),
    '', cierre, '', '-- ', FIRMA.nombre + ' · Equipo Transformadores AT', PIE].join('\n');
  const b = 'padding:6px 8px;border:1px solid #c9d3e3;text-align:left;vertical-align:top';
  const html = '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.45;color:#0d1f38"><p>' + escapar(saludo) + '</p><p>' + escapar(intro) + '</p>'
    + '<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px;margin:0 0 14px"><thead><tr style="background:#eaf2ff">'
    + COLUMNAS.map((c) => '<th scope="col" style="' + b + '">' + escapar(c) + '</th>').join('') + '</tr></thead><tbody>'
    + xs.map((o) => '<tr>' + fila(o).map((v, i) => '<td style="' + b + '">' + (i ? escapar(v) : '<b>' + escapar(v) + '</b>') + '</td>').join('')
      + '<td style="' + b + '"><a href="' + escapar(URL_ODT + o.id) + '">Abrir y firmar</a></td></tr>').join('')
    + '</tbody></table><p>' + escapar(cierre) + '</p>' + firmaHtml().replace(FIRMA.linea1, 'Firma de ODT · SGM · TRANSPOWER').replace(FIRMA.linea2, PIE) + '</div>';
  return { asunto, texto, html };
}
