// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — FACTURACIÓN · repositorio de las ANS en FIRESTORE (99 §283)
// ──────────────────────────────────────────────────────────────────────────────
// facturacion_ans/{id} (+ partes, el Word en trozos de ≤ 900 KB; nunca Storage). Solo un administrador CON PERFIL lee o
// escribe; la regla lo vuelve a exigir («Facturación · ANS» de firestore.rules). Nada se borra: anular es un estado, y
// una ANS nueva del mismo contrato y mes reemplaza a la anterior (la anula en el MISMO lote) solo si él lo marca.
// ══════════════════════════════════════════════════════════════════════════════

import { SUB_PARTES_ACTA, partesDeArchivo, unirPartesArchivo, partesPara, huellaBytes, ErrorActa } from '../domain/facturacion_actas.js';
import { COL_ANS, ESTADOS_ANS, TOPES_ANS, documentoAns, idAns } from '../domain/facturacion_ans.js';
import { ErrorFacturacion, MSG_SOLO_ADMIN, MSG_SIN_PERFIL } from './facturacion_generadores.js';
import { MSG_ARCHIVO_DANADO } from './facturacion_actas.js';

const CDN_FIRESTORE = 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
const PAGINAS_MAX = 25;

function traducir(e) {
  if (e instanceof ErrorFacturacion) return e;
  if (e instanceof ErrorActa) return new ErrorFacturacion('otro', e.message);
  const code = String((e && e.code) || '');
  if (code.includes('permission-denied')) return new ErrorFacturacion('sin_permiso', 'La base no aceptó la operación. Revise que su perfil de administrador esté activo y vuelva a intentar.');
  if (code.includes('unavailable') || code.includes('deadline') || code.includes('network')) return new ErrorFacturacion('red', 'Sin conexión con la plataforma. Revise el internet y vuelva a intentarlo.');
  return new ErrorFacturacion('otro', 'No se pudo completar la operación: ' + String((e && e.message) || 'error desconocido').replace(/[.\s]+$/, '') + '.');
}
const ms = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : null);
const vista = (id, d) => ({ ...d, id, cargadoEnMs: ms(d.cargadoEn), estadoEnMs: ms(d.estadoEn) });

/** @param {{sdk?: object, db?: object, sesion?: () => object|null}} [opciones]  para las pruebas */
export function crearRepositorioAns(opciones = {}) {
  let _sdk = opciones.sdk || null;
  let _db = opciones.db || null;
  const leerSesion = opciones.sesion || (() => (typeof window !== 'undefined' ? window.__sgmSession || null : null));
  async function base() {
    if (!_sdk) _sdk = await import(CDN_FIRESTORE);
    if (!_db) _db = (await import('../firebase-init.js')).getDbSafe();
    if (!_db) throw new ErrorFacturacion('red', 'La plataforma no está disponible en este momento (la base no inició).');
    return { F: _sdk, d: _db };
  }
  function exigirAdmin() {
    const s = leerSesion();
    if (!s || !s.user || !s.user.uid) throw new ErrorFacturacion('cuenta', 'La sesión venció. Recargue la página e ingrese de nuevo.');
    const p = s.profile || {};
    if ((s.role || p.rol) !== 'admin') throw new ErrorFacturacion('sin_permiso', MSG_SOLO_ADMIN);
    if (p.legacy) throw new ErrorFacturacion('sin_permiso', MSG_SIN_PERFIL);
    return s;
  }
  const op = async (fn) => { try { return await fn(await base()); } catch (e) { throw traducir(e); } };
  const leerDoc = (F, ref) => (F.getDocFromServer || F.getDoc)(ref);
  /** Quién: el uid y el nombre del perfil de la BASE, tal cual (la regla lo exige igual). */
  async function quien(F, d, s) {
    const p = await leerDoc(F, F.doc(d, 'usuarios', s.user.uid));
    return { uid: s.user.uid, nombre: (p.exists() && p.data().nombre) || '' };
  }

  return {
    /** Todas las ANS, la más reciente primero, del servidor (sin conexión falla: nunca una lista vacía que no sabe). */
    async listar() {
      exigirAdmin();
      return op(async ({ F, d }) => {
        const out = []; let ultimo = null;
        for (let i = 0; i < PAGINAS_MAX; i++) {
          const q = F.query(F.collection(d, COL_ANS), F.orderBy('periodo', 'desc'), ...(ultimo ? [F.startAfter(ultimo)] : []), F.limit(TOPES_ANS.listado));
          const r = await (F.getDocsFromServer || F.getDocs)(q);
          r.docs.forEach((x) => out.push(vista(x.id, x.data())));
          if (r.docs.length < TOPES_ANS.listado) break;
          ultimo = r.docs[r.docs.length - 1];
        }
        return out;
      });
    },

    /** Guarda una ANS leída (leerAns, con su contrato y mes confirmados) en UN lote. `anular`: la vigente que reemplaza. */
    async guardar(a, { anular = null } = {}) {
      const s = exigirAdmin();
      if (anular && (anular.contrato !== a.contrato || anular.periodo !== a.periodo)) throw new ErrorFacturacion('otro', 'Solo se reemplaza una ANS del mismo contrato y mes.');
      return op(async ({ F, d }) => {
        const id = await idAns(a);
        if ((await leerDoc(F, F.doc(d, COL_ANS, id))).exists()) throw new ErrorFacturacion('repetida', 'Ese Word ya estaba guardado en ese mes: no se guardó otra vez.');
        const yo = await quien(F, d, s); const ts = F.serverTimestamp();
        const archivo = { huella: a.huella, bytes: a.bytes.length, partes: partesPara(a.bytes.length) };
        const lote = F.writeBatch(d);
        lote.set(F.doc(d, COL_ANS, id), documentoAns(a, { archivo, quien: yo, ts, reemplazaA: anular ? anular.id : '' }));
        for (const p of partesDeArchivo('docx', a.bytes)) lote.set(F.doc(d, COL_ANS, id, SUB_PARTES_ACTA, p.id), { k: p.k, tipo: p.tipo, datos: F.Bytes.fromUint8Array(p.datos) });
        if (anular) lote.update(F.doc(d, COL_ANS, anular.id), { estado: 'anulada', estadoEn: ts, estadoPor: yo });
        await lote.commit();
        return id;
      });
    },

    async cambiarEstado(ans, estado) {
      const s = exigirAdmin();
      if (!ans || !ESTADOS_ANS.includes(estado) || estado === ans.estado) throw new ErrorFacturacion('otro', 'Esa ANS ya está en ese estado.');
      return op(async ({ F, d }) => F.updateDoc(F.doc(d, COL_ANS, ans.id), { estado, estadoEn: F.serverTimestamp(), estadoPor: await quien(F, d, s) }));
    },

    /** Los bytes del Word, comprobados con su huella. */
    async leerWord(ans) {
      exigirAdmin();
      return op(async ({ F, d }) => {
        const meta = ans.archivos.docx; const partes = [];
        for (let k = 0; k < meta.partes; k++) {
          const p = await leerDoc(F, F.doc(d, COL_ANS, ans.id, SUB_PARTES_ACTA, 'docx-' + k));
          if (p.exists()) partes.push({ k, datos: p.data().datos.toUint8Array() });
        }
        const bytes = unirPartesArchivo(meta, partes);
        if (await huellaBytes(bytes) !== meta.huella) throw new ErrorFacturacion('danado', MSG_ARCHIVO_DANADO);
        return bytes;
      });
    }
  };
}
