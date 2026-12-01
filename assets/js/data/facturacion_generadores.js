// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — FACTURACIÓN · repositorio de los datos de los generadores en FIRESTORE (99 §240)
// ──────────────────────────────────────────────────────────────────────────────
// Reglas: bloque «Facturación» de firestore.rules (pruebas: tests-rules/facturacion.rules.test.js). Solo un
// administrador CON PERFIL lee o escribe; la regla lo vuelve a exigir.
//   · listar   las 7 vigentes (getDocs + limit(10)); cada una con sus datos (el mayor pesa ~260 KB)
//   · leer     la vigente de un generador (o null)
//   · guardar  UN lote: la vigente (versión n+1) y su copia inmutable versiones/{n+1}. Quién guarda (cargadoPor.nombre)
//              sale del perfil leído de Firestore JUSTO antes (la regla lo compara con profile().get('nombre', '')).
//              Si la regla niega el lote, se relee la vigente: si su versión avanzó, otra persona guardó entre medio
//              («conflicto»); si no, la base no aceptó por otra razón (perfil inactivo, sesión…) y se dice eso (99 §240).
// El SDK y la base se pueden INYECTAR (las pruebas de reglas usan el SDK de Node contra el emulador). Sin inyección,
// el SDK se carga del CDN 10.14.1 (el mismo del resto del sitio). Archivo NUEVO (L-102).
// ══════════════════════════════════════════════════════════════════════════════

import { COL_FACTURACION, SUB_VERSIONES, generadorPorId } from '../domain/facturacion_generadores.js';

const CDN_FIRESTORE = 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

export const MSG_SOLO_ADMIN = 'Facturación es solo para administradores.';
export const MSG_SIN_PERFIL = 'Su cuenta de administrador no tiene perfil en la plataforma: créelo en Administración › Usuarios para usar Facturación.';
export const MSG_CONFLICTO = 'Otra persona guardó una versión de este generador al mismo tiempo. Recargue la lista y vuelva a intentarlo.';
export const MSG_NO_ACEPTO = 'La base no aceptó el guardado. Revise que su perfil de administrador esté activo, recargue la página y vuelva a intentar.';

export class ErrorFacturacion extends Error {
  constructor(codigo, mensaje) { super(mensaje); this.name = 'ErrorFacturacion'; this.codigo = codigo; }
}

/** Timestamp de Firestore (o número) → milisegundos, o null. */
const aMs = (t) => {
  if (t == null) return null;
  if (typeof t === 'number') return t;
  if (typeof t.toMillis === 'function') return t.toMillis();
  if (t instanceof Date) return t.getTime();
  return null;
};

/** El error de Firebase en palabras sencillas. */
function traducir(e) {
  if (e instanceof ErrorFacturacion) return e;
  const code = String((e && e.code) || '');
  if (code.includes('permission-denied')) {
    return new ErrorFacturacion('sin_permiso', 'La base no aceptó la operación. Revise que su perfil de administrador esté activo y recargue la página.');
  }
  if (code.includes('unavailable') || code.includes('deadline') || code.includes('network')) {
    return new ErrorFacturacion('red', 'Sin conexión con la plataforma. Revise el internet y vuelva a intentarlo.');
  }
  return new ErrorFacturacion('otro', 'No se pudo completar la operación: ' + ((e && e.message) || 'error desconocido') + '.');
}

/**
 * @param {object} [opciones]
 * @param {object} [opciones.sdk]   funciones de Firestore (por defecto, el SDK del CDN 10.14.1)
 * @param {object} [opciones.db]    instancia de Firestore (por defecto, getDbSafe())
 * @param {() => object|null} [opciones.sesion]  por defecto window.__sgmSession (la del guardián)
 */
export function crearRepositorioFacturacion(opciones = {}) {
  let _sdk = opciones.sdk || null;
  let _db = opciones.db || null;
  const leerSesion = typeof opciones.sesion === 'function'
    ? opciones.sesion
    : () => (typeof window !== 'undefined' ? window.__sgmSession || null : null);

  async function sdk() {
    if (!_sdk) _sdk = await import(CDN_FIRESTORE);
    return _sdk;
  }
  async function db() {
    if (!_db) {
      const fb = await import('../firebase-init.js');
      _db = fb.getDbSafe();
    }
    if (!_db) throw new ErrorFacturacion('red', 'La plataforma no está disponible en este momento (la base no inició).');
    return _db;
  }
  /** La sesión de un administrador con perfil activo (la regla lo exige para leer y para guardar). */
  function exigirAdmin() {
    const s = leerSesion();
    if (!s || !s.user || !s.user.uid) throw new ErrorFacturacion('cuenta', 'La sesión venció. Recargue la página e ingrese de nuevo.');
    const p = s.profile || {};
    if ((s.role || p.rol) !== 'admin') throw new ErrorFacturacion('sin_permiso', MSG_SOLO_ADMIN);
    if (p.legacy) throw new ErrorFacturacion('sin_permiso', MSG_SIN_PERFIL);
    return s;
  }
  async function op(fn) {
    try { return await fn(); } catch (e) { throw traducir(e); }
  }
  const conMs = (d) => (d ? { ...d, cargadoEnMs: aMs(d.cargadoEn) } : null);

  return {
    /** {id: vigente} de los generadores que ya tienen datos. */
    async listar() {
      exigirAdmin();
      return op(async () => {
        const F = await sdk(); const d = await db();
        const r = await F.getDocs(F.query(F.collection(d, COL_FACTURACION), F.limit(10)));
        const out = {};
        r.docs.forEach((x) => { if (generadorPorId(x.id)) out[x.id] = conMs(x.data()); });
        return out;
      });
    },

    /** La vigente de un generador, o null si aún no tiene datos. */
    async leer(id) {
      exigirAdmin();
      if (!generadorPorId(id)) throw new ErrorFacturacion('otro', 'Generador desconocido.');
      return op(async () => {
        const F = await sdk(); const d = await db();
        const s = await F.getDoc(F.doc(d, COL_FACTURACION, id));
        return s.exists() ? conMs(s.data()) : null;
      });
    },

    /**
     * Guarda una carga (de domain/facturacion_carga.js: prepararCarga) como versión n+1, donde n es la versión de
     * `anterior` (la vigente leída, o null si no había). Devuelve el número de la versión guardada.
     */
    async guardar(carga, anterior) {
      const s = exigirAdmin();
      if (!carga || !generadorPorId(carga.id)) throw new ErrorFacturacion('otro', 'Carga sin generador.');
      const antes = anterior && Number.isInteger(anterior.version) ? anterior.version : 0;
      const n = antes + 1;
      return op(async () => {
        const F = await sdk(); const d = await db();
        // El nombre, del perfil de Firestore tal cual (la regla exige cargadoPor == {uid, nombre: profile().get('nombre',
        // '')}): sin campo «nombre», ''; si no es un texto, el mismo valor (la pantalla solo pinta un texto).
        const perfil = await F.getDoc(F.doc(d, 'usuarios', s.user.uid));
        const dp = perfil.exists() ? perfil.data() : {};
        const nombre = dp && Object.prototype.hasOwnProperty.call(dp, 'nombre') ? dp.nombre : '';
        const doc = {
          datos: carga.datosTexto,
          huella: carga.huella,
          bytes: carga.bytes,
          archivo: { nombre: carga.archivo.nombre, bytes: carga.archivo.bytes, sha256: carga.archivo.sha256 },
          programa: { sha256: carga.programa.sha256, igual: carga.programa.igual === true, estilosIguales: carga.programa.estilosIguales === true },
          version: n,
          cargadoPor: { uid: s.user.uid, nombre },
          cargadoEn: F.serverTimestamp()
        };
        const lote = F.writeBatch(d);
        lote.set(F.doc(d, COL_FACTURACION, carga.id), doc);
        lote.set(F.doc(d, COL_FACTURACION, carga.id, SUB_VERSIONES, String(n)), doc);
        try {
          await lote.commit();
        } catch (e) {
          if (!String((e && e.code) || '').includes('permission-denied')) throw e;
          // ¿Otra persona guardó entre medio? Se relee la vigente: si su versión pasó de la que se vio, sí.
          let ahora = null;
          try { const v = await F.getDoc(F.doc(d, COL_FACTURACION, carga.id)); ahora = v.exists() ? v.data().version : 0; } catch (_) { ahora = null; }
          if (Number.isInteger(ahora) && ahora > antes) throw new ErrorFacturacion('conflicto', MSG_CONFLICTO);
          throw new ErrorFacturacion('sin_permiso', MSG_NO_ACEPTO);
        }
        return n;
      });
    }
  };
}
