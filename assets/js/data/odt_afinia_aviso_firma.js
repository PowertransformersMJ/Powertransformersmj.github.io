// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Firma de ODT Afinia · AVISO DE FIRMA PENDIENTE: repositorio de la página · 99 §278
// ──────────────────────────────────────────────────────────────────────────────
// Solo un administrador con perfil y solo para SU firma (reglas: odt_afinia_config/aviso_firma): leer y guardar el
// interruptor (se relee del servidor para confirmar) y los últimos correos (odt_afinia_correos_firma, que escribe solo
// el servidor). SDK, base y sesión se pueden INYECTAR. Archivo NUEVO a propósito (L-102).
// ══════════════════════════════════════════════════════════════════════════════
import { ErrorOdt, errorDesdeFirebase, sesionGlobal } from './odt_afinia_lotes.js';
import { COL_AVISO_FIRMA, normalizarConfigFirma, errorConfigFirma } from '../domain/odt_afinia_aviso_firma.js';

const CDN_FIRESTORE = 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
const aMs = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : (typeof t === 'number' ? t : null));

export function crearRepositorioAvisoFirma(opciones = {}) {
  let _sdk = opciones.sdk || null; let _db = opciones.db || null;
  const leerSesion = typeof opciones.sesion === 'function' ? opciones.sesion : sesionGlobal;
  async function base() {
    if (!_sdk) _sdk = await import(CDN_FIRESTORE);
    if (!_db) { const fb = await import('../firebase-init.js'); _db = fb.getDbSafe(); }
    if (!_db) throw new ErrorOdt('red', 'La plataforma no está disponible en este momento (la base no inició).');
    return { F: _sdk, d: _db };
  }
  function exigirAdmin() {
    const s = leerSesion();
    if (!s || !s.uid) throw new ErrorOdt('cuenta', 'La sesión venció. Recargue la página e ingrese de nuevo.');
    if (!s.esAdmin || s.legacy) throw new ErrorOdt('sin_permiso', 'Solo un administrador con perfil configura el aviso de firma pendiente.');
    return s;
  }
  const refDe = (F, d) => F.doc(d, COL_AVISO_FIRMA.config.col, COL_AVISO_FIRMA.config.doc);
  async function leerDoc() {
    const { F, d } = await base();
    const s = await (F.getDocFromServer || F.getDoc)(refDe(F, d));
    return s.exists() ? normalizarConfigFirma(s.data()) : null;
  }
  return {
    async leerConfig() {
      exigirAdmin();
      try { return await leerDoc(); } catch (e) { throw errorDesdeFirebase(e); }
    },
    async guardarConfig(datos) {
      const s = exigirAdmin();
      const c = normalizarConfigFirma({ ...datos, uid: s.uid });
      const e = errorConfigFirma(c);
      if (e) throw new ErrorOdt('validacion', e);
      try {
        const { F, d } = await base();
        await F.setDoc(refDe(F, d), c);
        const g = await leerDoc();
        if (!g || Object.keys(c).some((k) => g[k] !== c[k])) throw new ErrorOdt('no_entro', 'La configuración no quedó como se pidió. Recargue la página para ver la que está guardada.');
        return g;
      } catch (x) { throw errorDesdeFirebase(x); }
    },
    /** Los últimos 10 correos, el más reciente primero. */
    async listarCorreos() {
      exigirAdmin();
      try {
        const { F, d } = await base();
        const r = await (F.getDocsFromServer || F.getDocs)(F.query(F.collection(d, COL_AVISO_FIRMA.correos), F.orderBy('creadoEn', 'desc'), F.limit(10)));
        return r.docs.map((x) => { const v = x.data() || {}; return { id: x.id, tipo: v.tipo, nros: v.nros || [], estado: v.estado, error: v.error || '', creadoEnMs: aMs(v.creadoEn), enviadoEnMs: aMs(v.enviadoEn) }; });
      } catch (e) { throw errorDesdeFirebase(e); }
    }
  };
}
