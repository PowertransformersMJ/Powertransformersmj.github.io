// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — FACTURACIÓN · repositorio de las ACTAS registradas de la UT CIDET-CDM en FIRESTORE (99 §244)
// ──────────────────────────────────────────────────────────────────────────────
// Reglas: bloque «Facturación · Actas» de firestore.rules (pruebas: tests-rules/facturacion_actas.rules.test.js). Solo
// un administrador CON PERFIL lee o escribe; la regla lo vuelve a exigir.
//   · listar        todas las actas, del SERVIDOR (sin conexión NO devuelve una lista vacía: falla, y la pantalla no
//                   pinta «sin actas» cuando no lo sabe; §240.10): páginas de limit(200) ordenadas por cargadoEn
//   · porHuella     el acta de ESE Excel exacto (where huellaXlsx == + limit(1)): antes de guardar, por si otra persona
//                   la registró entre medio
//   · guardar       UN lote por acta: la meta (facturacion_actas/{id}, id aleatorio de 20) y las partes del Word y del
//                   Excel (partes/{docx-k | xlsx-k}, bytes de ≤ 900 KB). Quién guarda sale del perfil leído de
//                   Firestore JUSTO antes (la regla lo compara con profile().get('nombre', '')).
//   · cambiarEstado lo único que cambia de un acta: estado, estadoEn y estadoPor (nada se borra; anular es un estado)
//   · leerArchivo   las partes de un archivo, unidas y comprobadas con su huella SHA-256 (nunca Storage ni
//                   getDownloadURL: un enlace así sirve sin sesión, L-76; y Storage no entrega descargas al navegador
//                   en producción, 99 §100 / L-29)
// El SDK y la base se pueden INYECTAR (las pruebas de reglas usan el SDK de Node contra el emulador). Sin inyección, el
// SDK se carga del CDN 10.14.1 (el mismo del resto del sitio). Archivo NUEVO (G-006 / L-102).
// ══════════════════════════════════════════════════════════════════════════════

import { COL_ACTAS, SUB_PARTES_ACTA, TOPES_ACTA, ESTADOS_ACTA, ETIQUETA_ESTADO, documentoActa, partesDeArchivo, unirPartesArchivo, huellaBytes, ErrorActa } from '../domain/facturacion_actas.js';
import { ErrorFacturacion, MSG_SOLO_ADMIN, MSG_SIN_PERFIL } from './facturacion_generadores.js';

const CDN_FIRESTORE = 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
/** Páginas de la lista (200 actas cada una): 25 páginas son 5000 actas, años de registro. */
const PAGINAS_MAX = 25;

export const MSG_ACTA_REPETIDA = 'Esa acta ya estaba registrada (el mismo Excel): no se guardó otra vez.';
export const MSG_ACTA_NO_ACEPTO = 'La base no aceptó el guardado del acta. Revise que su perfil de administrador esté activo, recargue la página y vuelva a intentar.';
export const MSG_ARCHIVO_DANADO = 'El archivo guardado no coincide con su huella (puede estar dañado): no se entrega. Avísele a Claude.';

/** Timestamp de Firestore (o número) → milisegundos, o null. */
const aMs = (t) => {
  if (t == null) return null;
  if (typeof t === 'number') return t;
  if (typeof t.toMillis === 'function') return t.toMillis();
  if (t instanceof Date) return t.getTime();
  return null;
};

/** El error de Firebase en palabras sencillas (como data/facturacion_generadores.js). */
function traducir(e) {
  if (e instanceof ErrorFacturacion) return e;
  if (e instanceof ErrorActa) return new ErrorFacturacion('otro', e.message);
  const code = String((e && e.code) || '');
  if (code.includes('permission-denied')) {
    return new ErrorFacturacion('sin_permiso', 'La base no aceptó la operación. Revise que su perfil de administrador esté activo y recargue la página.');
  }
  if (code.includes('unavailable') || code.includes('deadline') || code.includes('network')) {
    return new ErrorFacturacion('red', 'Sin conexión con la plataforma. Revise el internet y vuelva a intentarlo.');
  }
  return new ErrorFacturacion('otro', 'No se pudo completar la operación: ' + String((e && e.message) || 'error desconocido').replace(/[.\s]+$/, '') + '.');
}

const LETRAS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
/** Un id aleatorio de 20 letras y cifras (como los de Firestore). */
export function idActaNuevo() {
  const b = new Uint8Array(20);
  globalThis.crypto.getRandomValues(b);
  return Array.from(b, (x) => LETRAS[x % LETRAS.length]).join('');
}

/**
 * @param {object} [opciones]
 * @param {object} [opciones.sdk]   funciones de Firestore (por defecto, el SDK del CDN 10.14.1)
 * @param {object} [opciones.db]    instancia de Firestore (por defecto, getDbSafe())
 * @param {() => object|null} [opciones.sesion]  por defecto window.__sgmSession (la del guardián)
 */
export function crearRepositorioActas(opciones = {}) {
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
  /** La sesión de un administrador con perfil (la regla lo exige para leer y para escribir). */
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
  const getServidor = (F, ref) => (F.getDocFromServer || F.getDoc)(ref);
  const getsServidor = (F, q) => (F.getDocsFromServer || F.getDocs)(q);
  const desdeDoc = (id, d) => ({ ...(d || {}), id, cargadoEnMs: aMs(d && d.cargadoEn), estadoEnMs: aMs(d && d.estadoEn) });
  /** Quién (uid y el nombre del perfil de la BASE, tal cual: la regla lo exige igual). */
  async function quien(F, d, s) {
    const perfil = await getServidor(F, F.doc(d, 'usuarios', s.user.uid));
    const dp = perfil.exists() ? perfil.data() : {};
    return { uid: s.user.uid, nombre: dp && Object.prototype.hasOwnProperty.call(dp, 'nombre') ? dp.nombre : '' };
  }
  async function buscarHuella(F, d, huella) {
    const r = await getsServidor(F, F.query(F.collection(d, COL_ACTAS), F.where('huellaXlsx', '==', huella), F.limit(1)));
    return r.docs.length ? desdeDoc(r.docs[0].id, r.docs[0].data()) : null;
  }

  return {
    /** Todas las actas registradas, más reciente primero: {actas, leidoEnMs}. */
    async listar() {
      exigirAdmin();
      return op(async () => {
        const F = await sdk(); const d = await db();
        const actas = [];
        let ultimo = null;
        for (let i = 0; i < PAGINAS_MAX; i++) {
          const q = F.query(F.collection(d, COL_ACTAS), F.orderBy('cargadoEn', 'desc'), ...(ultimo ? [F.startAfter(ultimo)] : []), F.limit(TOPES_ACTA.listado));
          const r = await getsServidor(F, q);
          r.docs.forEach((x) => actas.push(desdeDoc(x.id, x.data())));
          if (r.docs.length < TOPES_ACTA.listado) break;
          ultimo = r.docs[r.docs.length - 1];
        }
        return { actas, leidoEnMs: Date.now() };
      });
    },

    /** El acta registrada con ese Excel exacto, o null. */
    async porHuella(huella) {
      exigirAdmin();
      return op(async () => { const F = await sdk(); const d = await db(); return buscarHuella(F, d, huella); });
    },

    /**
     * Guarda un acta de la vista previa (domain/facturacion_actas.js: prepararRegistro + revisarContraRegistro) con su
     * estado inicial. Devuelve el id. Si la base la niega y ya hay un acta con ese Excel, ErrorFacturacion('repetida').
     */
    async guardar(previa, estado) {
      const s = exigirAdmin();
      return op(async () => {
        const F = await sdk(); const d = await db();
        const ya = await buscarHuella(F, d, previa && previa.huellaXlsx);
        if (ya) throw new ErrorFacturacion('repetida', MSG_ACTA_REPETIDA);
        const id = idActaNuevo();
        const doc = documentoActa(previa, { estado, quien: await quien(F, d, s), ts: F.serverTimestamp() });
        const lote = F.writeBatch(d);
        lote.set(F.doc(d, COL_ACTAS, id), doc);
        for (const tipo of ['docx', 'xlsx']) {
          for (const p of partesDeArchivo(tipo, previa[tipo].bytes)) {
            lote.set(F.doc(d, COL_ACTAS, id, SUB_PARTES_ACTA, p.id), { k: p.k, tipo: p.tipo, datos: F.Bytes.fromUint8Array(p.datos) });
          }
        }
        try {
          await lote.commit();
        } catch (e) {
          if (!String((e && e.code) || '').includes('permission-denied')) throw e;
          let otra = null;
          try { otra = await buscarHuella(F, d, previa.huellaXlsx); } catch (_) { otra = null; }
          if (otra) throw new ErrorFacturacion('repetida', MSG_ACTA_REPETIDA);
          throw new ErrorFacturacion('sin_permiso', MSG_ACTA_NO_ACEPTO);
        }
        return id;
      });
    },

    /** Cambia el estado de un acta (de la lista leída). Solo estado, estadoEn (hora del servidor) y estadoPor. */
    async cambiarEstado(acta, estado) {
      const s = exigirAdmin();
      if (!acta || !acta.id) throw new ErrorFacturacion('otro', 'Acta desconocida.');
      if (!ESTADOS_ACTA.includes(estado)) throw new ErrorFacturacion('otro', 'Elija un estado de la lista.');
      if (estado === acta.estado) throw new ErrorFacturacion('otro', 'El acta ya está «' + ETIQUETA_ESTADO[estado] + '».');
      return op(async () => {
        const F = await sdk(); const d = await db();
        await F.updateDoc(F.doc(d, COL_ACTAS, acta.id), { estado, estadoEn: F.serverTimestamp(), estadoPor: await quien(F, d, s) });
      });
    },

    /** Los bytes de un archivo del acta ('docx' | 'xlsx'), del servidor y comprobados con su huella. */
    async leerArchivo(acta, tipo) {
      exigirAdmin();
      const meta = acta && acta.archivos && acta.archivos[tipo];
      if (!meta || (tipo !== 'docx' && tipo !== 'xlsx')) throw new ErrorFacturacion('otro', 'El acta no trae ese archivo.');
      return op(async () => {
        const F = await sdk(); const d = await db();
        const partes = [];
        for (let k = 0; k < meta.partes; k++) {
          const snap = await getServidor(F, F.doc(d, COL_ACTAS, acta.id, SUB_PARTES_ACTA, tipo + '-' + k));
          if (!snap.exists()) throw new ErrorFacturacion('otro', 'El archivo guardado está incompleto: no se puede abrir.');
          const x = snap.data().datos;
          partes.push({ k, datos: x && typeof x.toUint8Array === 'function' ? x.toUint8Array() : new Uint8Array(0) });
        }
        const bytes = unirPartesArchivo(meta, partes);
        if (await huellaBytes(bytes) !== meta.huella) throw new ErrorFacturacion('danado', MSG_ARCHIVO_DANADO);
        return bytes;
      });
    }
  };
}
