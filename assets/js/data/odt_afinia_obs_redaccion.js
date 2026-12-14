// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Firma de ODT Afinia · POR SUBSANAR · CORREGIR LA REDACCIÓN · armado del lote (PURO)
// ──────────────────────────────────────────────────────────────────────────────
// Lo que la capa de datos ESCRIBE al corregir la redacción de un punto (decisión del Ingeniero del 2026-12-14),
// armado sin red: UN update del punto con rutas de campo {texto, rev, 'rastro.<rev>'} — la entrada del rastro con sus
// 6 campos {de, a, nota, por, en, antes}, exactamente lo que pide odtObsRedaccion en firestore.rules. La obs no se
// toca (el estado del punto no cambia).
// Se decide con el punto LEÍDO DEL SERVIDOR y se compara con lo que la persona VIO (`antes` y `revVista`): si otra
// persona lo corrigió o lo marcó entretanto, no se escribe nada y se pide recargar (la regla también lo niega:
// `antes` debe ser el texto vigente).
// La marca de hora del servidor (`serverTimestamp()`) llega INYECTADA (`ts`).
// Sin Firebase, sin DOM. Archivo NUEVO a propósito (L-102): a sus vecinos de antes solo les pide nombres que ya
// existían (ErrorOdt y esIdOdt de odt_afinia_lotes.js; COL_OBS, esIdPunto y limpiarTexto de odt_afinia_obs.js).
// ══════════════════════════════════════════════════════════════════════════════

import { ErrorOdt, esIdOdt } from './odt_afinia_lotes.js';
import { COL_OBS, esIdPunto, limpiarTexto } from '../domain/odt_afinia_obs.js';
import { MSG_PUNTO_CAMBIO, motivoNoCorregir, errorCorreccion, entradaCorreccion } from '../domain/odt_afinia_obs_redaccion.js';

const exige = (cond, mensaje) => { if (!cond) throw new ErrorOdt('validacion', mensaje); };
const texto = (v) => (typeof v === 'string' ? v : '');
/** {uid, nombre} tal cual la regla lo compara con odtQuien() (el nombre del perfil, también vacío). */
const porDe = (q) => ({ uid: q.uid, nombre: texto(q.nombre) });

/**
 * Lote de una corrección de redacción.
 * @param {{obs:object, punto:object, antes:string, revVista?:number, texto:string, nota:string,
 *          sesion:{uid:string, nombre:string, esAdmin:boolean, legacy?:boolean}, ts:any}} p
 *   obs y punto leídos DEL SERVIDOR (con id); antes = el texto que se vio; revVista = el rev que se vio (opcional).
 * @returns {{rev:number, texto:string, entrada:object, operaciones:Array}}
 */
export function planCorreccionPunto({ obs, punto, antes, revVista, texto: t, nota, sesion = {}, ts } = {}) {
  exige(obs && esIdOdt(obs.id), 'ODT por subsanar sin identificador.');
  exige(punto && esIdPunto(String(punto.id)), 'Punto sin identificador.');
  // Primero, si el punto ya no es el que se vio (otra persona lo corrigió o lo marcó): se pide recargar. Si no, el motivo
  // de abajo diría, por ejemplo, «solo un punto Pendiente» mientras la pantalla todavía lo muestra Pendiente.
  const revActual = Number.isInteger(punto.rev) ? punto.rev : 0;
  if (typeof antes !== 'string' || antes !== punto.texto || (revVista != null && revVista !== revActual)) {
    throw new ErrorOdt('estado', MSG_PUNTO_CAMBIO);
  }
  const no = motivoNoCorregir(obs, punto, sesion);
  if (no) throw new ErrorOdt('estado', no);
  const err = errorCorreccion(punto.texto, t, nota);
  if (err) throw new ErrorOdt('validacion', err);
  exige(sesion && sesion.uid, 'Falta quién corrige.');
  const nuevo = limpiarTexto(t);
  const rev = revActual + 1;
  const entrada = { ...entradaCorreccion(antes, nota), por: porDe(sesion), en: ts };
  return {
    rev,
    texto: nuevo,
    entrada,
    operaciones: [
      { tipo: 'update', ruta: [COL_OBS.obs, obs.id, COL_OBS.puntos, String(punto.id)], datos: { texto: nuevo, rev, ['rastro.' + rev]: entrada } }
    ]
  };
}
