// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — FACTURACIÓN · repositorio de las ACTAS POR MES de los aliados en FIRESTORE (99 §245)
// ──────────────────────────────────────────────────────────────────────────────
// Pedido del Ingeniero (99 §245): las actas de conciliación de cada aliado, guardadas por mes del servicio. Reglas:
// bloque «Facturación · Actas por mes de los aliados» de firestore.rules (pruebas: tests-rules/facturacion_actas_aliados.
// rules.test.js). Solo un administrador CON PERFIL lee o escribe; la regla lo vuelve a exigir.
//   · porId         el acta v2 con ese id (la huella de sus DATOS), del SERVIDOR: antes de guardar y antes de reintentar
//   · listarMeses   las actas v2 de una ventana de meses del servicio (where periodo ≥ / ≤ + orderBy periodo), en páginas
//                   de limit(200), del SERVIDOR (sin conexión falla; nunca da una lista vacía que no sabe)
//   · cruzables     las del MISMO aliado en P−3…P+3 (con qué cruzar un acta nueva: decidirCaptura)
//   · guardar       UN lote: la meta, las partes del Word y del Excel y, SOLO si él lo eligió (respuesta 11.2: nada se
//                   anula solo), la anulación de la anterior con `reemplazaA`
//   · cambiarEstado lo que cambia de un acta es su estado (nada se borra: anular es un estado)
//   · anularAnterior [Anular «X»] del panel de la captura (respuesta 11.2): en UN lote, la anterior pasa a Anulada y la
//                   nueva queda con «reemplaza a» (una sola vez: la regla lo permite solo de '' a ese id)
//   · leerArchivo   las partes de un archivo, unidas y comprobadas con su huella SHA-256 (nunca Storage)
//   · guardarUt / existeUt  la UT CIDET-CDM sigue en facturacion_actas con la forma v1 de 99 §244 (documentoActa, sin
//                   cambios), pero con el id fijado UNA vez por acta (se reutiliza al reintentar) y, si él lo elige, la
//                   anulación de la anterior en el mismo lote
// El SDK y la base se pueden INYECTAR (las pruebas de reglas usan el SDK de Node contra el emulador). Sin inyección, el
// SDK se carga del CDN 10.14.1 (el mismo del resto del sitio). Archivo NUEVO (G-006): de los archivos ya publicados solo
// importa por nombre lo que ya exportaban.
// ══════════════════════════════════════════════════════════════════════════════

import {
  COL_ACTAS, SUB_PARTES_ACTA, ESTADOS_ACTA, ETIQUETA_ESTADO, GENERADOR_ACTAS, documentoActa, partesDeArchivo, unirPartesArchivo,
  huellaBytes, partesPara, esPeriodo, ErrorActa
} from '../domain/facturacion_actas.js';
import { COL_ACTAS_ALIADOS, TOPES_ALIADO, documentoAliado, esIdAliado, ventanaDe, vistaActa } from '../domain/facturacion_actas_aliados.js';
import { ErrorFacturacion, MSG_SOLO_ADMIN, MSG_SIN_PERFIL } from './facturacion_generadores.js';
import { MSG_ARCHIVO_DANADO } from './facturacion_actas.js';

const CDN_FIRESTORE = 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
/** Páginas de una consulta (200 actas cada una): 25 páginas son 5000 actas. */
const PAGINAS_MAX = 25;

const MSG_YA_GUARDADA = 'Esa acta ya estaba guardada en SGM: no se guardó otra vez.';
const MSG_NO_ACEPTO = 'La base no aceptó el guardado del acta. Revise que su perfil de administrador esté activo y vuelva a intentar.';
/** Una negativa al LEER (1.ª revisión de 99 §245: no decir «el guardado» cuando solo se leía). */
const MSG_NO_DEJO_LEER = 'La base no dejó leer las actas. Revise que su perfil de administrador esté activo y vuelva a intentar.';
const MSG_ANULAR_OTRO_ALIADO = 'Solo se puede anular un acta del mismo aliado.';

/** El error de Firebase en palabras sencillas (como data/facturacion_actas.js); `lectura`: si solo se leía. */
function traducir(e, lectura = false) {
  if (e instanceof ErrorFacturacion) return e;
  if (e instanceof ErrorActa) return new ErrorFacturacion('otro', e.message);
  const code = String((e && e.code) || '');
  if (code.includes('permission-denied')) return new ErrorFacturacion('sin_permiso', lectura ? MSG_NO_DEJO_LEER : MSG_NO_ACEPTO);
  if (code.includes('unavailable') || code.includes('deadline') || code.includes('network')) {
    return new ErrorFacturacion('red', 'Sin conexión con la plataforma. Revise el internet y vuelva a intentarlo.');
  }
  return new ErrorFacturacion('otro', 'No se pudo completar la operación: ' + String((e && e.message) || 'error desconocido').replace(/[.\s]+$/, '') + '.');
}

/**
 * @param {object} [opciones]
 * @param {object} [opciones.sdk]   funciones de Firestore (por defecto, el SDK del CDN 10.14.1)
 * @param {object} [opciones.db]    instancia de Firestore (por defecto, getDbSafe())
 * @param {() => object|null} [opciones.sesion]  por defecto window.__sgmSession (la del guardián)
 */
export function crearRepositorioAliados(opciones = {}) {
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
  async function op(fn, lectura = false) {
    try { return await fn(); } catch (e) { throw traducir(e, lectura); }
  }
  const leyendo = (fn) => op(fn, true);
  const getServidor = (F, ref) => (F.getDocFromServer || F.getDoc)(ref);
  const getsServidor = (F, q) => (F.getDocsFromServer || F.getDocs)(q);
  const vista = (id, d) => vistaActa({ ...(d || {}), id });
  /** Quién (uid y el nombre del perfil de la BASE, tal cual: la regla lo exige igual). */
  async function quien(F, d, s) {
    const perfil = await getServidor(F, F.doc(d, 'usuarios', s.user.uid));
    const dp = perfil.exists() ? perfil.data() : {};
    return { uid: s.user.uid, nombre: dp && Object.prototype.hasOwnProperty.call(dp, 'nombre') ? dp.nombre : '' };
  }
  async function leerUna(F, d, col, id) {
    const snap = await getServidor(F, F.doc(d, col, id));
    return snap.exists() ? vista(id, snap.data()) : null;
  }
  /** Los bytes de un archivo → lo que va en la meta: {huella, bytes, partes}. */
  async function metaDe(bytes) {
    if (!(bytes instanceof Uint8Array) || !bytes.length) return null;
    return { huella: await huellaBytes(bytes), bytes: bytes.length, partes: partesPara(bytes.length) };
  }
  function ponerPartes(F, d, lote, col, id, tipo, bytes) {
    for (const p of partesDeArchivo(tipo, bytes)) {
      lote.set(F.doc(d, col, id, SUB_PARTES_ACTA, p.id), { k: p.k, tipo: p.tipo, datos: F.Bytes.fromUint8Array(p.datos) });
    }
  }
  /**
   * Si la base niega un lote: ¿ya estaba (repetida), la que iba a anular ya quedó Anulada entretanto (otra acta la
   * reemplazó: 1.ª revisión de 99 §245, antes decía «revise su perfil») o no lo aceptó?
   */
  async function porQueNego(F, d, col, id, e, otraVez, anular = null) {
    if (!String((e && e.code) || '').includes('permission-denied')) throw e;
    let ya = null;
    try { ya = await leerUna(F, d, col, id); } catch (_) { ya = null; }
    if (!ya && otraVez) { try { ya = await otraVez(); } catch (_) { ya = null; } }
    if (ya) throw new ErrorFacturacion('repetida', MSG_YA_GUARDADA);
    if (anular) {
      let x = null;
      try { x = await leerUna(F, d, col, anular.id); } catch (_) { x = null; }
      if (x && x.estado === 'anulada') {
        throw new ErrorFacturacion('otro', '«' + (anular.nombre || 'La anterior') + '» ya quedó Anulada entretanto (otra acta la reemplazó): no se guardó. '
          + 'Revise la lista y vuelva a intentarlo sin marcar «Reemplaza a».');
      }
    }
    throw new ErrorFacturacion('sin_permiso', MSG_NO_ACEPTO);
  }
  async function leerArchivoDe(col, acta, tipo) {
    exigirAdmin();
    const meta = acta && acta.archivos && acta.archivos[tipo];
    if (!meta || (tipo !== 'docx' && tipo !== 'xlsx')) throw new ErrorFacturacion('otro', 'El acta no trae ese archivo.');
    return leyendo(async () => {
      const F = await sdk(); const d = await db();
      const partes = [];
      for (let k = 0; k < meta.partes; k++) {
        const snap = await getServidor(F, F.doc(d, col, acta.id, SUB_PARTES_ACTA, tipo + '-' + k));
        if (!snap.exists()) throw new ErrorFacturacion('otro', 'El archivo guardado está incompleto: no se puede abrir.');
        const x = snap.data().datos;
        partes.push({ k, datos: x && typeof x.toUint8Array === 'function' ? x.toUint8Array() : new Uint8Array(0) });
      }
      const bytes = unirPartesArchivo(meta, partes);
      if (await huellaBytes(bytes) !== meta.huella) throw new ErrorFacturacion('danado', MSG_ARCHIVO_DANADO);
      return bytes;
    });
  }
  function revisarCambio(acta, estado) {
    if (!acta || !acta.id) throw new ErrorFacturacion('otro', 'Acta desconocida.');
    if (!ESTADOS_ACTA.includes(estado)) throw new ErrorFacturacion('otro', 'Elija un estado de la lista.');
    if (estado === acta.estado) throw new ErrorFacturacion('otro', 'El acta ya está «' + ETIQUETA_ESTADO[estado] + '».');
  }
  /** La anulación de la anterior, si él la eligió: del mismo aliado y no anulada ya. */
  function revisarAnular(anular, generador) {
    if (!anular) return;
    if (!anular.id || anular.generador !== generador) throw new ErrorFacturacion('otro', MSG_ANULAR_OTRO_ALIADO);
    if (anular.estado === 'anulada') throw new ErrorFacturacion('otro', 'El acta «' + (anular.nombre || anular.id) + '» ya está Anulada.');
  }

  /** Las actas v2 cuyo mes del servicio está entre `desde` y `hasta` ('aaaa-mm'), el más reciente primero. */
  async function listarMeses({ desde, hasta } = {}) {
    exigirAdmin();
    if (!esPeriodo(desde) || !esPeriodo(hasta) || desde > hasta) throw new ErrorFacturacion('otro', 'Elija los meses que quiere ver.');
    return leyendo(async () => {
      const F = await sdk(); const d = await db();
      const actas = [];
      let ultimo = null;
      for (let i = 0; i < PAGINAS_MAX; i++) {
        const q = F.query(F.collection(d, COL_ACTAS_ALIADOS), F.where('periodo', '>=', desde), F.where('periodo', '<=', hasta), F.orderBy('periodo', 'desc'),
          ...(ultimo ? [F.startAfter(ultimo)] : []), F.limit(TOPES_ALIADO.listado));
        const r = await getsServidor(F, q);
        r.docs.forEach((x) => actas.push(vista(x.id, x.data())));
        if (r.docs.length < TOPES_ALIADO.listado) break;
        ultimo = r.docs[r.docs.length - 1];
      }
      return { actas, leidoEnMs: Date.now() };
    });
  }

  return {
    /** El acta v2 con ese id (vista común de domain/facturacion_actas_aliados.js: vistaActa), o null. */
    async porId(id) {
      exigirAdmin();
      if (!esIdAliado(id)) return null;
      return leyendo(async () => { const F = await sdk(); const d = await db(); return leerUna(F, d, COL_ACTAS_ALIADOS, id); });
    },

    /** Las actas v2 cuyo mes del servicio está entre `desde` y `hasta` ('aaaa-mm'), el más reciente primero: {actas, leidoEnMs}. */
    listarMeses,

    /** Las actas del MISMO aliado en la ventana P−3…P+3 (con qué cruzar un acta nueva). */
    async cruzables({ generador, periodo }) {
      const r = await listarMeses(ventanaDe(periodo));
      return r.actas.filter((a) => a.generador === generador);
    },

    /**
     * Guarda un acta v2 en UN lote: la meta, las partes y, si `anular` (un acta de la lista, que él eligió anular), su
     * paso a Anulada con `reemplazaA`. Devuelve el id. Si ya estaba (el mismo id), ErrorFacturacion('repetida').
     * @param {{id: string, datos: object, archivos: {docx: Uint8Array, xlsx?: Uint8Array}, estado: string, origen: 'generar'|'subida', anular?: object|null}} a
     */
    async guardar({ id, datos, archivos, estado, origen, anular = null }) {
      const s = exigirAdmin();
      if (!esIdAliado(id)) throw new ErrorFacturacion('otro', 'El acta no tiene un id válido.');
      revisarAnular(anular, datos && datos.generador);
      return op(async () => {
        const F = await sdk(); const d = await db();
        if (await leerUna(F, d, COL_ACTAS_ALIADOS, id)) throw new ErrorFacturacion('repetida', MSG_YA_GUARDADA);
        const meta = { docx: await metaDe(archivos && archivos.docx) };
        const xlsx = await metaDe(archivos && archivos.xlsx);
        if (xlsx) meta.xlsx = xlsx;
        const yo = await quien(F, d, s);
        const ts = F.serverTimestamp();
        const doc = documentoAliado(datos, { archivos: meta, estado, origen, quien: yo, ts, reemplazaA: anular ? anular.id : '' });
        const lote = F.writeBatch(d);
        lote.set(F.doc(d, COL_ACTAS_ALIADOS, id), doc);
        ponerPartes(F, d, lote, COL_ACTAS_ALIADOS, id, 'docx', archivos.docx);
        if (xlsx) ponerPartes(F, d, lote, COL_ACTAS_ALIADOS, id, 'xlsx', archivos.xlsx);
        if (anular) lote.update(F.doc(d, COL_ACTAS_ALIADOS, anular.id), { estado: 'anulada', estadoEn: ts, estadoPor: yo });
        try { await lote.commit(); } catch (e) { await porQueNego(F, d, COL_ACTAS_ALIADOS, id, e, null, anular); }
        return id;
      });
    },

    /** Cambia el estado de un acta v2 (de la lista leída). Solo estado, estadoEn (hora del servidor) y estadoPor. */
    async cambiarEstado(acta, estado) {
      const s = exigirAdmin();
      revisarCambio(acta, estado);
      if (acta.coleccion === 'ut') throw new ErrorFacturacion('otro', 'El estado de las actas de la UT se cambia en su pestaña.');
      return op(async () => {
        const F = await sdk(); const d = await db();
        await F.updateDoc(F.doc(d, COL_ACTAS_ALIADOS, acta.id), { estado, estadoEn: F.serverTimestamp(), estadoPor: await quien(F, d, s) });
      });
    },

    /**
     * [Anular «X»] del panel de la captura (respuesta 11.2 del Ingeniero: nada se anula solo; `reemplazaA` se llena «desde
     * ese botón»). En UN lote: la anterior (un acta v2 de la lista, del mismo aliado) pasa a Anulada y la nueva (ya
     * guardada) queda con «reemplaza a» = la anterior. Si la nueva ya reemplaza a otra (la regla lo deja llenar UNA vez),
     * solo se anula la anterior. Devuelve {enlazada}: si quedó el «reemplaza a».
     * @param {{nueva: {id: string, generador: string}, anterior: object}} a
     */
    async anularAnterior({ nueva, anterior }) {
      const s = exigirAdmin();
      if (!nueva || !esIdAliado(nueva.id)) throw new ErrorFacturacion('otro', 'El acta nueva no tiene un id válido.');
      revisarCambio(anterior, 'anulada');
      revisarAnular(anterior, nueva.generador);
      if (anterior.id === nueva.id) throw new ErrorFacturacion('otro', 'Un acta no se reemplaza a sí misma.');
      return op(async () => {
        const F = await sdk(); const d = await db();
        const actual = await leerUna(F, d, COL_ACTAS_ALIADOS, nueva.id);
        if (!actual) throw new ErrorFacturacion('otro', 'El acta nueva todavía no está guardada en SGM.');
        const enlazar = !actual.reemplazaA;
        const yo = await quien(F, d, s); const ts = F.serverTimestamp();
        const lote = F.writeBatch(d);
        lote.update(F.doc(d, COL_ACTAS_ALIADOS, anterior.id), { estado: 'anulada', estadoEn: ts, estadoPor: yo });
        if (enlazar) lote.update(F.doc(d, COL_ACTAS_ALIADOS, nueva.id), { reemplazaA: anterior.id });
        await lote.commit();
        return { enlazada: enlazar };
      });
    },

    /** Los bytes de un archivo ('docx' | 'xlsx') de un acta v2 o v1 (según su `coleccion`), comprobados con su huella. */
    async leerArchivo(acta, tipo) {
      return leerArchivoDe(acta && acta.coleccion === 'ut' ? COL_ACTAS : COL_ACTAS_ALIADOS, acta, tipo);
    },

    /** ¿Existe en la colección de la UT un acta con ese id? (antes de reintentar con el MISMO id). */
    async existeUt(id) {
      exigirAdmin();
      return leyendo(async () => { const F = await sdk(); const d = await db(); return !!(await leerUna(F, d, COL_ACTAS, id)); });
    },

    /**
     * Guarda un acta de la UT con la forma v1 de 99 §244 (documentoActa, la regla de §244 sin cambios) en UN lote, con el
     * id que fijó quien llama (idActaNuevo, una vez por acta: el mismo al reintentar) y, si `anular` (un acta v1 de la
     * UT que él eligió anular), su paso a Anulada en el mismo lote. Si ya estaba (ese id o ese Excel), 'repetida'.
     * @param {{id: string, previa: object, estado: string, anular?: object|null}} a  previa: de prepararRegistro (99 §244)
     */
    async guardarUt({ id, previa, estado, anular = null }) {
      const s = exigirAdmin();
      if (!/^[A-Za-z0-9]{20}$/.test(String(id || ''))) throw new ErrorFacturacion('otro', 'El acta no tiene un id válido.');
      revisarAnular(anular, GENERADOR_ACTAS);
      return op(async () => {
        const F = await sdk(); const d = await db();
        const porHuella = async () => {
          const r = await getsServidor(F, F.query(F.collection(d, COL_ACTAS), F.where('huellaXlsx', '==', previa && previa.huellaXlsx), F.limit(1)));
          return r.docs.length ? vista(r.docs[0].id, r.docs[0].data()) : null;
        };
        if ((await leerUna(F, d, COL_ACTAS, id)) || (await porHuella())) throw new ErrorFacturacion('repetida', MSG_YA_GUARDADA);
        const yo = await quien(F, d, s);
        const ts = F.serverTimestamp();
        const doc = documentoActa(previa, { estado, quien: yo, ts });
        const lote = F.writeBatch(d);
        lote.set(F.doc(d, COL_ACTAS, id), doc);
        for (const tipo of ['docx', 'xlsx']) ponerPartes(F, d, lote, COL_ACTAS, id, tipo, previa[tipo].bytes);
        if (anular) lote.update(F.doc(d, COL_ACTAS, anular.id), { estado: 'anulada', estadoEn: ts, estadoPor: yo });
        try { await lote.commit(); } catch (e) { await porQueNego(F, d, COL_ACTAS, id, e, porHuella); }
        return id;
      });
    }
  };
}
