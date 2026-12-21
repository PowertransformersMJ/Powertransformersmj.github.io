// ══════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Informe Brigada · ARCHIVOS GUARDADOS (99 §271) · repositorio NUBE
// ──────────────────────────────────────────────────────────────
// Firestore: informes_brigada_guardados/{gid}  una META por archivo (sin bytes)
// Storage:   informes_brigada_guardados/{gid}/{aid}  los bytes, siempre como
//            application/octet-stream y con su huella SHA-256 en los metadatos.
// Reglas: bloque «Archivos guardados del Informe Brigada» de firestore.rules y
// storage.rules; pruebas: tests-rules/informes_brigada_guardados.rules.test.js
// (la MISMA batería de tests/informe_brigada_guardados_contrato.js que corre
// contra el repositorio local).
//
// Se baja SIEMPRE con getBytes y sesión (nunca getDownloadURL: L-76) y se
// vuelve a comprobar tamaño, huella y tipo antes de entregar el archivo.
// Crear y retirar van por transacción; nadie borra. Toda consulta lleva tope.
// El SDK se carga al usarlo (y se puede inyectar: así las pruebas del emulador
// ejercitan ESTE módulo contra las reglas reales). Se carga con import().
// ══════════════════════════════════════════════════════════════

import { ErrorIBR, errorDesdeFirebase, esSinPermiso, esEditorDe, esIdInforme, esHuella, documentoAInforme, topeConsulta } from '../domain/informe_brigada_rutas.js';
import {
  COL_GUARDADOS, TIPO_SUBIDA, TIPOS, TOPES_GUARDADOS, esIdGuardado, esRutaGuardado, tipoPorBytes, motivoTipoInvalido,
  validarTamano, nombreLimpio, nombreDescarga, validarMeta, planRetiro, documentoAGuardado, ordenarGuardados
} from '../domain/informe_brigada_guardados.js';
import { huellaHex } from '../domain/fichas_adjunto.js';
import { sesionGlobal } from './informes_brigada.js';

const CDN_FIRESTORE = 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
const CDN_STORAGE = 'https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js';
const COL_INFORMES = 'informes_brigada';
/** El gid más largo: 64 + '_v9999_pdf' + '_r9' = 77. */
const RE_RUTA = /^informes_brigada_guardados\/[A-Za-z0-9_-]{1,80}\/a[A-Za-z0-9]{20}$/;

const MSG_EDITOR = 'Solo quienes arman informes cargan o guardan archivos.';
const MSG_DESCARGA = 'Los archivos guardados los descargan solo quienes arman informes y el administrador (llevan firmas y datos personales).';
const MSG_ADMIN = 'Solo un administrador retira archivos guardados.';
const MSG_GENERADO = 'Solo quien emitió esta versión o el administrador guardan su PDF (y el informe no puede estar anulado).';
const NO_EXISTE = 'Ese archivo guardado no existe.';

const ahoraIso = () => new Date().toISOString();

/** Tamaño de lo que se eligió, SIN leerlo (un archivo de 60 MB no se carga en memoria para rechazarlo). */
function tamanoSinLeer(a) {
  if (a instanceof Uint8Array) return a.length;
  if (a instanceof ArrayBuffer) return a.byteLength;
  return a && typeof a.size === 'number' ? a.size : NaN;
}

/**
 * Lo que se sube de un archivo elegido: { bytes, tamano, tipo, huella, nombre }.
 * Orden: tamaño → bytes → tipo por los BYTES → huella → nombre limpio. Lanza ErrorIBR('validacion').
 * @param {File|Blob|Uint8Array} archivo
 */
export async function prepararArchivo(archivo, { nombre } = {}) {
  const e0 = validarTamano(tamanoSinLeer(archivo));
  if (e0.length) throw new ErrorIBR('validacion', e0.join(' '));
  let bytes;
  try {
    if (archivo instanceof Uint8Array) bytes = archivo;
    else if (archivo instanceof ArrayBuffer) bytes = new Uint8Array(archivo);
    else if (archivo && typeof archivo.arrayBuffer === 'function') bytes = new Uint8Array(await archivo.arrayBuffer());
  } catch (_) { bytes = null; }
  if (!bytes) throw new ErrorIBR('validacion', 'No se pudo leer el archivo. Vuelva a elegirlo.');
  const e1 = validarTamano(bytes.length);
  if (e1.length) throw new ErrorIBR('validacion', e1.join(' '));
  const tipo = tipoPorBytes(bytes);
  if (!tipo) throw new ErrorIBR('validacion', motivoTipoInvalido(bytes));
  const huella = await huellaHex(bytes);
  return { bytes, tamano: bytes.length, tipo, huella, nombre: nombreLimpio(nombre != null ? nombre : (archivo && archivo.name), tipo) };
}

/** Huella SHA-256 (hex) de unos bytes. */
export async function huellaDe(bytes) { return huellaHex(bytes); }

/**
 * @param {object} [opciones]
 * @param {object} [opciones.sdk]          funciones de Firestore (por defecto, el SDK del CDN 10.14.1)
 * @param {object} [opciones.sdkStorage]   funciones de Storage (por defecto, el SDK del CDN 10.14.1)
 * @param {object} [opciones.db]           instancia de Firestore (por defecto, getDbSafe())
 * @param {object} [opciones.storage]      instancia de Storage (por defecto, getStorageSafe())
 * @param {() => ({uid, nombre, rol, activo}|null)} [opciones.sesion]
 * @param {() => (object|null)} [opciones.config]   la configuración del informe (editores por uid)
 */
export function crearRepositorioGuardados(opciones = {}) {
  let _F = opciones.sdk || null;
  let _S = opciones.sdkStorage || null;
  let _db = opciones.db || null;
  let _st = opciones.storage || null;
  const leerSesion = typeof opciones.sesion === 'function' ? opciones.sesion : sesionGlobal;
  const leerConfig = typeof opciones.config === 'function' ? opciones.config : () => null;

  async function sdk() { if (!_F) _F = await import(CDN_FIRESTORE); return _F; }
  async function sdkSt() { if (!_S) _S = await import(CDN_STORAGE); return _S; }
  async function db() {
    if (!_db) { const fb = await import('../firebase-init.js'); _db = fb.getDbSafe(); }
    if (!_db) throw new ErrorIBR('red', 'La plataforma no está disponible en este momento (la base no inició).');
    return _db;
  }
  async function st() {
    if (!_st) { const fb = await import('../firebase-init.js'); _st = fb.getStorageSafe(); }
    if (!_st) throw new ErrorIBR('red', 'El almacenamiento no está disponible en este momento.');
    return _st;
  }

  /** { uid, nombre } de quien escribe: lo que la regla compara con su perfil. */
  function autor() {
    const s = leerSesion();
    if (!s || !s.uid) throw new ErrorIBR('sin_permiso', 'La sesión venció. Recargue la página e ingrese de nuevo.');
    return { uid: s.uid, nombre: s.nombre || '' };
  }
  /** Editor activo (la regla, `ibrEditor`, exige además el perfil activo). Sin configuración a mano decide la regla. */
  function esEditor(s) {
    if (!s || !s.uid || s.activo === false) return false;
    const c = leerConfig();
    return c ? esEditorDe(c, s.uid) : true;
  }
  const esAdminActivo = (s) => !!s && s.rol === 'admin' && s.activo !== false;
  function exigirEditor() {
    const a = autor();
    if (!esEditor(leerSesion())) throw new ErrorIBR('sin_permiso', MSG_EDITOR);
    return a;
  }
  function exigirDescarga() {
    autor();
    const s = leerSesion();
    if (!esEditor(s) && !esAdminActivo(s)) throw new ErrorIBR('sin_permiso', MSG_DESCARGA);
  }
  function exigirAdmin() {
    const a = autor();
    if (!esAdminActivo(leerSesion())) throw new ErrorIBR('sin_permiso', MSG_ADMIN);
    return a;
  }

  /** Envuelve una operación: todo error sale como ErrorIBR. */
  async function op(fn) {
    try { return await fn(); } catch (e) { throw errorDesdeFirebase(e); }
  }

  /** Página de una colección ordenada: { filas, cursor, hayMas }. */
  async function pagina(F, q, n, convertir) {
    const snap = await F.getDocs(q);
    const hayMas = snap.docs.length === n;
    return { filas: snap.docs.map((x) => convertir(x.id, x.data())), cursor: hayMas ? snap.docs[snap.docs.length - 1] : null, hayMas };
  }

  /** Crear la meta (subido o generado) en una transacción: si ya existe, «ya estaba». */
  async function crearMeta(plan, origen) {
    const a = exigirEditor();
    const p = plan || {};
    const datos = p.datos || {};
    if (datos.origen !== origen) throw new ErrorIBR('validacion', 'El plan no es de un archivo ' + origen + '.');
    const errores = validarMeta(datos, { gid: p.gid });
    if (errores.length) throw new ErrorIBR('validacion', errores.join(' '));
    try {
      const F = await sdk();
      const d = await db();
      const ref = F.doc(d, COL_GUARDADOS, p.gid);
      return await F.runTransaction(d, async (tx) => {
        const s = await tx.get(ref);
        if (s.exists()) {
          const meta = documentoAGuardado(p.gid, s.data());
          // Un generado NO compara la huella: dos computadores pueden dar bytes distintos de la misma versión y
          // manda el primero que se guardó (R1-9). Un subido con otra huella no debería pasar (gid aleatorio).
          if (origen === 'subido' && meta.huella !== datos.huella) throw new ErrorIBR('validacion', 'Ya hay otro archivo guardado con ese identificador.');
          return { meta, yaEstaba: true };
        }
        tx.set(ref, { ...datos, subidoPor: a, en: F.serverTimestamp() });
        return { meta: documentoAGuardado(p.gid, { ...datos, subidoPor: a, en: ahoraIso() }), yaEstaba: false };
      });
    } catch (e) {
      if (origen === 'generado' && esSinPermiso(e)) throw new ErrorIBR('sin_permiso', MSG_GENERADO, e);
      throw errorDesdeFirebase(e);
    }
  }

  return {
    modo: 'nube',
    persistente: true,

    async obtener(gid) {
      if (!esIdGuardado(gid)) return null;
      return op(async () => {
        const F = await sdk();
        const d = await db();
        const s = await F.getDoc(F.doc(d, COL_GUARDADOS, gid));
        return s.exists() ? documentoAGuardado(gid, s.data()) : null;
      });
    },

    async listarDeEquipo(matricula, { limite = TOPES_GUARDADOS.deEquipo } = {}) {
      const m = String(matricula || '').trim();
      if (!m) return [];
      return op(async () => {
        const F = await sdk();
        const d = await db();
        // Igualdad sola: índice automático (no se toca firestore.indexes.json). Sin orderBy, Firestore entrega por ID de
        // documento (al azar para estos gid): se piden hasta 200 (lo que deja la regla), se ordenan aquí y se devuelven
        // los `limite` MÁS NUEVOS, como el repositorio local (DAT-3). Un equipo con 50 o menos cuesta lo mismo que antes.
        const q = F.query(F.collection(d, COL_GUARDADOS), F.where('equipo_ref.matricula', '==', m), F.limit(TOPES_GUARDADOS.lista));
        const snap = await F.getDocs(q);
        return ordenarGuardados(snap.docs.map((x) => documentoAGuardado(x.id, x.data())))
          .slice(0, topeConsulta(limite, TOPES_GUARDADOS.deEquipo, TOPES_GUARDADOS.lista));
      });
    },

    async listarDeInforme(informeId, { limite = TOPES_GUARDADOS.deInforme } = {}) {
      if (!esIdInforme(informeId)) return [];
      return op(async () => {
        const F = await sdk();
        const d = await db();
        const q = F.query(F.collection(d, COL_GUARDADOS), F.where('informeId', '==', informeId),
          F.limit(topeConsulta(limite, TOPES_GUARDADOS.deInforme, TOPES_GUARDADOS.lista)));
        const snap = await F.getDocs(q);
        return snap.docs.map((x) => documentoAGuardado(x.id, x.data()))
          .sort((a, b) => (b.version - a.version) || (b.reemplazo - a.reemplazo));
      });
    },

    /** Los VIGENTES de esa matrícula con esa huella (A3: la consulta trae hasta 10 de cualquier equipo). */
    async buscarPorHuella(huella, { matricula } = {}) {
      if (!esHuella(huella)) return [];
      const m = String(matricula || '').trim();
      return op(async () => {
        const F = await sdk();
        const d = await db();
        const q = F.query(F.collection(d, COL_GUARDADOS), F.where('huella', '==', huella), F.limit(TOPES_GUARDADOS.porHuella));
        const snap = await F.getDocs(q);
        return ordenarGuardados(snap.docs.map((x) => documentoAGuardado(x.id, x.data()))
          .filter((g) => g.estado === 'vigente' && g.equipo_ref.matricula === m));
      });
    },

    async paginaGuardados({ limite = TOPES_GUARDADOS.lista, cursor = null } = {}) {
      return op(async () => {
        const F = await sdk();
        const d = await db();
        const n = topeConsulta(limite, TOPES_GUARDADOS.lista, TOPES_GUARDADOS.lista);
        const q = F.query(F.collection(d, COL_GUARDADOS), F.orderBy('en', 'desc'), F.limit(n), ...(cursor ? [F.startAfter(cursor)] : []));
        return pagina(F, q, n, documentoAGuardado);
      });
    },

    /**
     * Informes completos (con su contenido) de a 50 (A14), los CREADOS más recientemente primero. Se pagina por
     * `creadoEn`, que no cambia (la regla lo exige igual en cada guardado): con `actualizadoEn` un informe guardado
     * entre una página y la siguiente saltaba por encima del cursor y no aparecía (DAT-4). El orden que se ve lo pone
     * la tabla. Índice automático de un campo (solo `contenido` está exento en firestore.indexes.json).
     */
    async paginaInformes({ limite = TOPES_GUARDADOS.informesPagina, cursor = null } = {}) {
      return op(async () => {
        const F = await sdk();
        const d = await db();
        const n = topeConsulta(limite, TOPES_GUARDADOS.informesPagina, TOPES_GUARDADOS.lista);
        const q = F.query(F.collection(d, COL_INFORMES), F.orderBy('creadoEn', 'desc'), F.limit(n), ...(cursor ? [F.startAfter(cursor)] : []));
        return pagina(F, q, n, documentoAInforme);
      });
    },

    /** Sube los bytes (solo editor). Si la respuesta se perdió pero el archivo llegó entero: { yaEstaba: true }. */
    async subirBytes({ ruta, bytes, huella, alProgreso } = {}) {
      exigirEditor();
      if (typeof ruta !== 'string' || !RE_RUTA.test(ruta)) throw new ErrorIBR('validacion', 'Ruta de archivo guardado inválida.');
      if (!(bytes instanceof Uint8Array)) throw new ErrorIBR('validacion', 'No hay bytes que subir.');
      const et = validarTamano(bytes.length);
      if (et.length) throw new ErrorIBR('validacion', et.join(' '));
      if (!esHuella(huella)) throw new ErrorIBR('validacion', 'Falta la huella del archivo.');
      const avisar = (f) => { if (typeof alProgreso === 'function') { try { alProgreso(f); } catch (_) { /* la barra no tumba la subida */ } } };
      const S = await op(sdkSt);
      const r = S.ref(await op(st), ruta);
      try {
        if (typeof S.uploadBytesResumable === 'function') {
          await new Promise((ok, mal) => {
            const t = S.uploadBytesResumable(r, bytes, { contentType: TIPO_SUBIDA, customMetadata: { huella } });
            t.on('state_changed', (sn) => avisar(sn && sn.totalBytes ? sn.bytesTransferred / sn.totalBytes : 0), mal, ok);
          });
        } else {
          await S.uploadBytes(r, bytes, { contentType: TIPO_SUBIDA, customMetadata: { huella } });
        }
      } catch (e) {
        let m = null;
        try { m = await S.getMetadata(r); } catch (_) { m = null; }
        if (m && Number(m.size) === bytes.length && m.customMetadata && m.customMetadata.huella === huella) {
          avisar(1);
          return { ruta, yaEstaba: true };
        }
        throw errorDesdeFirebase(e);
      }
      avisar(1);
      return { ruta, yaEstaba: false };
    },

    async crearSubido(plan) { return crearMeta(plan, 'subido'); },

    /** El PDF de una versión: lo guarda quien la emitió o un admin editor (lo exige la regla, A15). */
    async crearGenerado(plan) { return crearMeta(plan, 'generado'); },

    /** Retirar (solo admin, con motivo de 10 a 500): queda «retirado» con su motivo; no se borra. */
    async retirar(gid, motivo) {
      const a = exigirAdmin();
      if (!esIdGuardado(gid)) throw new ErrorIBR('no_existe', NO_EXISTE);
      return op(async () => {
        const F = await sdk();
        const d = await db();
        const ref = F.doc(d, COL_GUARDADOS, gid);
        return F.runTransaction(d, async (tx) => {
          const s = await tx.get(ref);
          if (!s.exists()) throw new ErrorIBR('no_existe', NO_EXISTE);
          const meta = documentoAGuardado(gid, s.data());
          const p = planRetiro(meta, motivo);
          tx.update(ref, { estado: 'retirado', retiro: { motivo: p.motivo, por: a, en: F.serverTimestamp() } });
          return { ...meta, estado: 'retirado', retiro: { motivo: p.motivo, por: a, en: ahoraIso() } };
        });
      });
    },

    /** Baja con sesión (getBytes, A1) y comprueba tamaño, huella y tipo antes de entregar. */
    async descargar(meta) {
      exigirDescarga();
      if (!meta || !esIdGuardado(meta.id) || !esRutaGuardado(meta.ruta, meta.id)) throw new ErrorIBR('validacion', 'La ruta del archivo guardado no corresponde: no se descarga.');
      if (!esHuella(meta.huella)) throw new ErrorIBR('validacion', 'El archivo guardado no tiene huella: no se descarga.');
      if (!Object.prototype.hasOwnProperty.call(TIPOS, meta.tipo)) throw new ErrorIBR('validacion', 'El archivo guardado no tiene un tipo conocido: no se descarga.');
      const bytes = await op(async () => {
        const S = await sdkSt();
        const buf = await S.getBytes(S.ref(await st(), meta.ruta), TOPES_GUARDADOS.archivo);
        return new Uint8Array(buf);
      });
      if (bytes.length !== meta.tamano) throw new ErrorIBR('validacion', 'El archivo guardado no tiene el tamaño registrado: no se entrega. Avise al administrador.');
      if ((await huellaHex(bytes)) !== meta.huella) throw new ErrorIBR('validacion', 'El archivo guardado no coincide con su huella: no se entrega. Avise al administrador.');
      if (tipoPorBytes(bytes) !== meta.tipo) throw new ErrorIBR('validacion', 'El archivo guardado no es del tipo registrado: no se entrega. Avise al administrador.');
      const mime = TIPOS[meta.tipo].mime;
      return { blob: new Blob([bytes], { type: mime }), bytes, mime, nombre: nombreDescarga(meta) };
    }
  };
}
