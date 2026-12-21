// ══════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Informe Brigada · ARCHIVOS GUARDADOS (99 §271) · repositorio LOCAL
// ──────────────────────────────────────────────────────────────
// Mismo contrato que data/informes_brigada_guardados.js (nube), TODO en memoria
// de esta página: las metas y los bytes se pierden al recargar (un PDF no cabe
// en localStorage, y la vista previa no escribe nada en la plataforma).
// Archivo NUEVO y aparte de informes_brigada_local.js (decisión A6): ese repo
// tiene sus importaciones fijadas por una prueba y persiste en localStorage.
//
// Cero Firebase (una prueba lo revisa). Las comprobaciones que en la nube hace
// la regla (quién emitió la versión, su huella, el equipo, la actividad, que el
// informe no esté anulado y que el PDF anterior esté retirado) aquí las hace el
// propio repositorio con el repositorio local de informes (`repoInformes`).
// La MISMA batería de pruebas corre contra los dos
// (tests/informe_brigada_guardados_contrato.js).
// ══════════════════════════════════════════════════════════════

import { ErrorIBR, esEditorDe, esIdInforme, esHuella, topeConsulta } from '../domain/informe_brigada_rutas.js';
import {
  TIPOS, TOPES_GUARDADOS, esIdGuardado, esRutaGuardado, idGenerado, tipoPorBytes, motivoTipoInvalido, validarTamano,
  nombreLimpio, nombreDescarga, validarMeta, planRetiro, documentoAGuardado, ordenarGuardados
} from '../domain/informe_brigada_guardados.js';
import { huellaHex } from '../domain/fichas_adjunto.js';

/** El gid más largo: 64 + '_v9999_pdf' + '_r9' = 77. */
const RE_RUTA = /^informes_brigada_guardados\/[A-Za-z0-9_-]{1,80}\/a[A-Za-z0-9]{20}$/;
const MSG_EDITOR = 'Solo quienes arman informes cargan o guardan archivos.';
const MSG_DESCARGA = 'Los archivos guardados los descargan solo quienes arman informes y el administrador (llevan firmas y datos personales).';
const MSG_ADMIN = 'Solo un administrador retira archivos guardados.';
const MSG_GENERADO = 'Solo quien emitió esta versión o el administrador guardan su PDF (y el informe no puede estar anulado).';
const NO_EXISTE = 'Ese archivo guardado no existe.';
const PERDIDOS = 'Los archivos del modo local se pierden al recargar la página.';

/** Sesión publicada por el guard (copia de la de data/informes_brigada.js: aquí no se puede importar Firebase). */
function sesionGlobal() {
  const s = globalThis.__sgmSession;
  if (!s || !s.user || !s.user.uid) return null;
  const p = s.profile || {};
  return { uid: s.user.uid, nombre: p.nombre || '', rol: s.role || p.rol || '', activo: p.activo !== false };
}

/** Reloj que nunca repite: dos metas guardadas en el mismo milisegundo quedan en el orden en que se guardaron. */
function relojMonotono() {
  let ultimo = 0;
  return () => { ultimo = Math.max(Date.now(), ultimo + 1); return new Date(ultimo).toISOString(); };
}

const copia = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
/** ¿Mismo mapa? (como `==` de las reglas: sin importar el orden de las claves). */
const ordenado = (v) => (v && typeof v === 'object' && !Array.isArray(v)
  ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, ordenado(v[k])])) : v);
const mismoMapa = (a, b) => JSON.stringify(ordenado(a)) === JSON.stringify(ordenado(b));

function tamanoSinLeer(a) {
  if (a instanceof Uint8Array) return a.length;
  if (a instanceof ArrayBuffer) return a.byteLength;
  return a && typeof a.size === 'number' ? a.size : NaN;
}

/**
 * Lo que se sube de un archivo elegido: { bytes, tamano, tipo, huella, nombre } (la misma lógica que la nube,
 * armada aquí con las mismas funciones del dominio: este módulo no puede traer el de la nube).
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

/**
 * @param {object} [opciones]
 * @param {object} [opciones.repoInformes]   el repositorio LOCAL de informes (ctx.repo): obtener, obtenerVersion, listarRecientes
 * @param {() => ({uid, nombre, rol, activo}|null)} [opciones.sesion]
 * @param {() => string} [opciones.ahora]   ISO; por defecto un reloj que nunca repite
 * @param {() => (object|null)} [opciones.config]
 */
export function crearRepositorioGuardadosLocal({ repoInformes, sesion, ahora, config } = {}) {
  const leerSesion = typeof sesion === 'function' ? sesion : sesionGlobal;
  const leerConfig = typeof config === 'function' ? config : () => null;
  const reloj = typeof ahora === 'function' ? ahora : relojMonotono();
  /** gid → documento (como lo guardaría Firestore, con `en` ISO). */
  const metas = new Map();
  /** ruta → bytes. */
  const archivos = new Map();

  function autor() {
    const s = leerSesion();
    if (!s || !s.uid) throw new ErrorIBR('sin_permiso', 'No hay sesión. Recargue la página e ingrese de nuevo.');
    return { uid: s.uid, nombre: s.nombre || '' };
  }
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

  const guardado = (gid) => (metas.has(gid) ? documentoAGuardado(gid, metas.get(gid)) : null);
  const todas = () => [...metas.keys()].map(guardado);

  /** Lo que en la nube exige la regla del generado (ibgDeVersion), con el repositorio local de informes. */
  async function puedeGenerado(datos, a, s) {
    if (!repoInformes || typeof repoInformes.obtener !== 'function') return false;
    const inf = await repoInformes.obtener(datos.informeId);
    if (!inf || inf.estado === 'anulado') return false;
    const v = await repoInformes.obtenerVersion(datos.informeId, datos.version);
    if (!v || v.huella !== datos.huellaVersion) return false;
    const emisor = v.emitidoPor && v.emitidoPor.uid;
    if (emisor !== a.uid && !esAdminActivo(s)) return false;
    if (!mismoMapa(datos.equipo_ref, inf.equipo_ref) || datos.titulo !== inf.actividad) return false;
    if (datos.reemplazo >= 1) {
      const anterior = guardado(idGenerado(datos.informeId, datos.version, datos.reemplazo - 1));
      if (!anterior || anterior.estado !== 'retirado') return false;
    }
    return true;
  }

  async function crearMeta(plan, origen) {
    const s = leerSesion();   // la de ESTA llamada (la sesión se lee una vez, antes de cualquier espera)
    const a = exigirEditor();
    const p = plan || {};
    const datos = p.datos || {};
    if (datos.origen !== origen) throw new ErrorIBR('validacion', 'El plan no es de un archivo ' + origen + '.');
    const errores = validarMeta(datos, { gid: p.gid, almacen: 'local' });
    if (errores.length) throw new ErrorIBR('validacion', errores.join(' '));
    const ya = guardado(p.gid);
    if (ya) {
      if (origen === 'subido' && ya.huella !== datos.huella) throw new ErrorIBR('validacion', 'Ya hay otro archivo guardado con ese identificador.');
      return { meta: copia(ya), yaEstaba: true };
    }
    if (origen === 'generado' && !(await puedeGenerado(datos, a, s))) throw new ErrorIBR('sin_permiso', MSG_GENERADO);
    // Otra llamada pudo guardarlo mientras se leía el informe (en la nube lo resuelve la transacción): manda el primero.
    if (metas.has(p.gid)) return { meta: copia(guardado(p.gid)), yaEstaba: true };
    metas.set(p.gid, { ...copia(datos), subidoPor: a, en: reloj() });
    return { meta: copia(guardado(p.gid)), yaEstaba: false };
  }

  return {
    modo: 'local',
    persistente: false,

    async obtener(gid) {
      if (!esIdGuardado(gid)) return null;
      return copia(guardado(gid));
    },

    async listarDeEquipo(matricula, { limite = TOPES_GUARDADOS.deEquipo } = {}) {
      const m = String(matricula || '').trim();
      if (!m) return [];
      return copia(ordenarGuardados(todas().filter((g) => g.equipo_ref.matricula === m))
        .slice(0, topeConsulta(limite, TOPES_GUARDADOS.deEquipo, TOPES_GUARDADOS.lista)));
    },

    async listarDeInforme(informeId, { limite = TOPES_GUARDADOS.deInforme } = {}) {
      if (!esIdInforme(informeId)) return [];
      return copia(todas().filter((g) => g.informeId === informeId)
        .slice(0, topeConsulta(limite, TOPES_GUARDADOS.deInforme, TOPES_GUARDADOS.lista))
        .sort((x, y) => (y.version - x.version) || (y.reemplazo - x.reemplazo)));
    },

    async buscarPorHuella(huella, { matricula } = {}) {
      if (!esHuella(huella)) return [];
      const m = String(matricula || '').trim();
      return copia(ordenarGuardados(todas().filter((g) => g.huella === huella).slice(0, TOPES_GUARDADOS.porHuella)
        .filter((g) => g.estado === 'vigente' && g.equipo_ref.matricula === m)));
    },

    /** Cursor = índice numérico en la lista ordenada (más reciente primero). */
    async paginaGuardados({ limite = TOPES_GUARDADOS.lista, cursor = null } = {}) {
      const n = topeConsulta(limite, TOPES_GUARDADOS.lista, TOPES_GUARDADOS.lista);
      const lista = ordenarGuardados(todas());
      const desde = Number.isInteger(cursor) && cursor > 0 ? cursor : 0;
      const filas = lista.slice(desde, desde + n);
      const hayMas = desde + n < lista.length;
      return { filas: copia(filas), cursor: hayMas ? desde + n : null, hayMas };
    },

    /**
     * Los informes del repositorio local (hasta 200: lo que guarda listarRecientes), de a `limite`, los CREADOS más
     * recientemente primero (como la nube, DAT-4): guardar uno entre páginas no corre los demás de lugar.
     */
    async paginaInformes({ limite = TOPES_GUARDADOS.informesPagina, cursor = null } = {}) {
      const n = topeConsulta(limite, TOPES_GUARDADOS.informesPagina, TOPES_GUARDADOS.lista);
      const recientes = repoInformes && typeof repoInformes.listarRecientes === 'function'
        ? await repoInformes.listarRecientes({ limite: TOPES_GUARDADOS.lista }) : [];
      const lista = [...(recientes || [])].sort((a, b) => String((b && b.creadoEn) || '').localeCompare(String((a && a.creadoEn) || ''))
        || String((a && a.id) || '').localeCompare(String((b && b.id) || '')));
      const desde = Number.isInteger(cursor) && cursor > 0 ? cursor : 0;
      const filas = (lista || []).slice(desde, desde + n);
      const hayMas = desde + n < (lista || []).length;
      return { filas: copia(filas), cursor: hayMas ? desde + n : null, hayMas };
    },

    async subirBytes({ ruta, bytes, huella, alProgreso } = {}) {
      exigirEditor();
      if (typeof ruta !== 'string' || !RE_RUTA.test(ruta)) throw new ErrorIBR('validacion', 'Ruta de archivo guardado inválida.');
      if (!(bytes instanceof Uint8Array)) throw new ErrorIBR('validacion', 'No hay bytes que subir.');
      const et = validarTamano(bytes.length);
      if (et.length) throw new ErrorIBR('validacion', et.join(' '));
      if (!esHuella(huella)) throw new ErrorIBR('validacion', 'Falta la huella del archivo.');
      const avisar = (f) => { if (typeof alProgreso === 'function') { try { alProgreso(f); } catch (_) { /* la barra no tumba la subida */ } } };
      const ya = archivos.get(ruta);
      if (ya) {
        // Como la regla de Storage: nunca encima de algo. Si es el MISMO archivo, ya estaba.
        if (ya.bytes.length === bytes.length && ya.huella === huella) { avisar(1); return { ruta, yaEstaba: true }; }
        throw new ErrorIBR('sin_permiso', 'Ya hay otro archivo en esa ruta.');
      }
      avisar(0);
      archivos.set(ruta, { bytes: bytes.slice(), huella });
      avisar(1);
      return { ruta, yaEstaba: false };
    },

    async crearSubido(plan) { return crearMeta(plan, 'subido'); },

    async crearGenerado(plan) { return crearMeta(plan, 'generado'); },

    async retirar(gid, motivo) {
      const a = exigirAdmin();
      const meta = esIdGuardado(gid) ? guardado(gid) : null;
      if (!meta) throw new ErrorIBR('no_existe', NO_EXISTE);
      const p = planRetiro(meta, motivo);
      Object.assign(metas.get(gid), { estado: 'retirado', retiro: { motivo: p.motivo, por: a, en: reloj() } });
      return copia(guardado(gid));
    },

    async descargar(meta) {
      exigirDescarga();
      if (!meta || !esIdGuardado(meta.id) || !esRutaGuardado(meta.ruta, meta.id)) throw new ErrorIBR('validacion', 'La ruta del archivo guardado no corresponde: no se descarga.');
      if (!esHuella(meta.huella)) throw new ErrorIBR('validacion', 'El archivo guardado no tiene huella: no se descarga.');
      if (!Object.prototype.hasOwnProperty.call(TIPOS, meta.tipo)) throw new ErrorIBR('validacion', 'El archivo guardado no tiene un tipo conocido: no se descarga.');
      const guardadoAqui = archivos.get(meta.ruta);
      if (!guardadoAqui) throw new ErrorIBR('no_existe', PERDIDOS);
      const bytes = guardadoAqui.bytes.slice();
      if (bytes.length !== meta.tamano) throw new ErrorIBR('validacion', 'El archivo guardado no tiene el tamaño registrado: no se entrega. Avise al administrador.');
      if ((await huellaHex(bytes)) !== meta.huella) throw new ErrorIBR('validacion', 'El archivo guardado no coincide con su huella: no se entrega. Avise al administrador.');
      if (tipoPorBytes(bytes) !== meta.tipo) throw new ErrorIBR('validacion', 'El archivo guardado no es del tipo registrado: no se entrega. Avise al administrador.');
      const mime = TIPOS[meta.tipo].mime;
      return { blob: new Blob([bytes], { type: mime }), bytes, mime, nombre: nombreDescarga(meta) };
    }
  };
}
