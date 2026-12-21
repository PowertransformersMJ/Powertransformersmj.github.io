// ══════════════════════════════════════════════════════════════
// Informe Brigada · ARCHIVOS GUARDADOS (99 §272) · reglas en el emulador
// ──────────────────────────────────────────────────────────────
// Firestore: informes_brigada_guardados/{gid} (la meta: subido o generado; retirar).
// Storage:   informes_brigada_guardados/{gid}/{aid} (los bytes).
// Cada caso en las DOS direcciones (L-73). Identidades con prefijo `ibg_`;
// nunca clearFirestore() (los archivos de tests-rules comparten emulador).
// Primero, la CAPA DE DATOS real (data/informes_brigada_guardados.js) con la
// batería COMÚN del contrato (la misma que corre contra el repositorio local),
// con el SDK de npm inyectado. Datos INVENTADOS.
// NOTA: que «admin baja» pase aquí NO dice nada del tope de 2 documentos de
// Storage (el emulador no lo aplica, L-144): eso lo cubren la prueba estática
// (tests/informe_brigada_guardados_estatico.test.js) y la de producción (§7.5).
// ══════════════════════════════════════════════════════════════

import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test, before, after, describe } from 'node:test';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import * as FS from 'firebase/firestore';
import * as ST from 'firebase/storage';
import { crearRepositorioGuardados } from '../assets/js/data/informes_brigada_guardados.js';
import { crearRepositorio } from '../assets/js/data/informes_brigada.js';
import { ErrorIBR, idAleatorio, nuevoIdArchivo } from '../assets/js/domain/informe_brigada_rutas.js';
import { nuevoIdGuardado, hoyColombia, planSubido } from '../assets/js/domain/informe_brigada_guardados.js';
import { huellaHex } from '../assets/js/domain/fichas_adjunto.js';
import { contratoRepoGuardados, H_VERSION, pdfDe } from '../tests/informe_brigada_guardados_contrato.js';

const { doc, setDoc, getDoc, getDocs, updateDoc, deleteDoc, collection, query, limit, where, serverTimestamp, Timestamp } = FS;
const { ref, uploadBytes, getBytes, deleteObject, listAll, updateMetadata } = ST;

const ACT = 'Actualización y repotenciación del sistema de refrigeración.';
const H = 'ab'.repeat(32);
const H2 = 'cd'.repeat(32);
const MIB50 = 50 * 1024 * 1024;
const NOMBRES = {
  ibg_admin: 'Admin Ensayo', ibg_editor: 'Editor Ensayo', ibg_editor2: 'Editor Dos Ensayo', ibg_tecnico: 'Tecnico Ensayo',
  ibg_inactivo: 'Inactivo Ensayo', ibg_admin_fuera: 'Admin Fuera Ensayo', ibg_admin_inactivo: 'Admin Inactivo Ensayo',
  ibg_visitante: 'Visitante Ensayo'
};
const ROLES = {
  ibg_admin: 'admin', ibg_editor: 'tecnico', ibg_editor2: 'tecnico', ibg_tecnico: 'tecnico', ibg_inactivo: 'tecnico',
  ibg_admin_fuera: 'admin', ibg_admin_inactivo: 'admin', ibg_visitante: 'visitante'
};
const INACTIVOS = new Set(['ibg_inactivo', 'ibg_admin_inactivo']);
const EDITORES = ['ibg_editor', 'ibg_editor2', 'ibg_admin', 'ibg_inactivo', 'ibg_visitante', 'ibg_admin_inactivo'];
const autor = (uid) => ({ uid, nombre: NOMBRES[uid] });
const EQUIPO = { transformador_id: 'tx-ensayo-1', matricula: 'T9-Z/Z-PRU', subestacion: 'Ensayo Norte', serie: 'SERIE-ENSAYO-001' };
const CONTENIDO = { esquema: 'ibr@1', equipo: { matricula: EQUIPO.matricula }, odt: ['ODT-ENSAYO-1'], firmas: {} };
const CONFIG = () => ({
  editores: EDITORES, contrato_defecto: '', almacen: 'storage', firmantes: [], marca: {},
  actualizadoPor: autor('ibg_admin'), actualizadoEn: serverTimestamp()
});
const ID64 = 'ibg_' + 'x'.repeat(60);
const ID65 = 'ibg_' + 'x'.repeat(61);

/* ── fechas de Bogotá al empezar (UTC-5, como la regla) ─────────────────────── */
const HOY = hoyColombia();
const masDias = (f, n) => new Date(Date.parse(f + 'T12:00:00Z') + n * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
const MANANA = masDias(HOY, 1);
const PASADO = masDias(HOY, 2);

let testEnv;
const db = (uid) => testEnv.authenticatedContext(uid).firestore();
const st = (uid) => testEnv.authenticatedContext(uid).storage();
const anon = () => testEnv.unauthenticatedContext();
async function sinReglas(fn) { await testEnv.withSecurityRulesDisabled(async (ctx) => fn(ctx)); }
const sembrarConfig = () => sinReglas((ctx) => setDoc(doc(ctx.firestore(), 'informes_brigada_config/general'), CONFIG()));

/** Un informe con su versión 1 congelada (sembrado sin reglas). */
async function sembrarInforme(id, { estado = 'emitido', version = 1, emisor = 'ibg_editor', huella = H, equipo = EQUIPO, actividad = ACT } = {}) {
  await sinReglas(async (ctx) => {
    const d = ctx.firestore();
    await setDoc(doc(d, 'informes_brigada', id), {
      esquema: 'ibr@1', modelo: 'F60-REFRIG@1', actividad, equipo_ref: equipo, estado, version, rev: 3, contenido: CONTENIDO,
      anulacion: estado === 'anulado' ? { motivo: 'Anulado en la prueba de ensayo', por: autor('ibg_admin'), en: serverTimestamp() } : null,
      creadoPor: autor(emisor), creadoEn: serverTimestamp(), actualizadoPor: autor(emisor), actualizadoEn: serverTimestamp(),
      emitidoPor: autor(emisor), emitidoEn: serverTimestamp()
    });
    for (let n = 1; n <= version; n++) {
      await setDoc(doc(d, 'informes_brigada', id, 'versiones', String(n)), {
        version: n, contenido: CONTENIDO, huella, motivo: n > 1 ? 'Motivo de la versión de ensayo' : '', firmas: [], marca: {},
        emitidoPor: autor(emisor), en: serverTimestamp()
      });
    }
  });
}

const AID = nuevoIdArchivo();
const rutaDe = (gid, aid = AID) => `informes_brigada_guardados/${gid}/${aid}`;
/** Meta de un informe hecho por fuera, con la forma EXACTA que exige la regla. */
function metaSubida(uid, gid, extra = {}) {
  return {
    esquema: 'ibg@1', origen: 'subido', tipo: 'pdf', nombre: 'Informe ensayo.pdf', tamano: 1000, huella: H, almacen: 'storage',
    ruta: rutaDe(gid), equipo_ref: EQUIPO, titulo: 'Mantenimiento de ensayo', fecha: HOY, nota: '',
    informeId: '', version: 0, reemplazo: 0, huellaVersion: '', estado: 'vigente', retiro: null,
    subidoPor: autor(uid), en: serverTimestamp(), ...extra
  };
}
const gidGen = (id, n = 1, k = 0) => `${id}_v${n}_pdf` + (k ? `_r${k}` : '');
/** Meta del PDF generado de la versión `version` del informe `id`. */
function metaGenerada(uid, id, { version = 1, reemplazo = 0, gid = gidGen(id, version, reemplazo), ...extra } = {}) {
  return {
    esquema: 'ibg@1', origen: 'generado', tipo: 'pdf', nombre: 'INFORME T9-Z_Z-PRU v' + version + '.pdf', tamano: 2000, huella: H2,
    almacen: 'storage', ruta: rutaDe(gid), equipo_ref: EQUIPO, titulo: ACT, fecha: HOY, nota: '',
    informeId: id, version, reemplazo, huellaVersion: H, estado: 'vigente', retiro: null,
    subidoPor: autor(uid), en: serverTimestamp(), ...extra
  };
}
const crearMeta = (uid, gid, datos) => setDoc(doc(db(uid), 'informes_brigada_guardados', gid), datos);
const subido = (uid, extra) => { const g = nuevoIdGuardado(); return crearMeta(uid, g, metaSubida(uid, g, extra)); };
const sinClave = (o, k) => { const x = { ...o }; delete x[k]; return x; };
const generado = (uid, id, o = {}) => { const gid = o.gid || gidGen(id, o.version || 1, o.reemplazo || 0); return crearMeta(uid, gid, metaGenerada(uid, id, { ...o, gid })); };
const retirar = (uid, gid, { motivo = 'Archivo cargado por error', por = autor(uid), en = serverTimestamp(), extra = {}, retiroExtra = {} } = {}) =>
  updateDoc(doc(db(uid), 'informes_brigada_guardados', gid), { estado: 'retirado', retiro: { motivo, por, en, ...retiroExtra }, ...extra });

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'demo-sgm-rules',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
    storage: { rules: readFileSync('storage.rules', 'utf8'), host: '127.0.0.1', port: 9199 }
  });
  await sinReglas(async (ctx) => {
    const d = ctx.firestore();
    for (const uid of Object.keys(NOMBRES)) {
      await setDoc(doc(d, 'usuarios', uid), { rol: ROLES[uid], activo: !INACTIVOS.has(uid), nombre: NOMBRES[uid] });
    }
    await setDoc(doc(d, 'admins', 'ibg_admin_arranque'), { nota: 'admin de arranque SIN perfil (prueba)' });
  });
  await sembrarConfig();
  await sembrarInforme('ibg_inf_emitido');
  await sembrarInforme('ibg_inf_emitido_b');
  await sembrarInforme('ibg_inf_libre');
  await sembrarInforme('ibg_inf_correccion', { estado: 'borrador' });
  await sembrarInforme('ibg_inf_anulado', { estado: 'anulado' });
  await sembrarInforme('ibg_inf_reemp');
  await sembrarInforme('ibg_inf_reemp2');
  await sembrarInforme(ID64);
  await sembrarInforme(ID65);
});
after(async () => { if (testEnv) await testEnv.cleanup(); });

// ══════════════════════════════════════════════════════════════
// LA CAPA DE DATOS REAL contra estas reglas (SDK de npm inyectado): la batería común
// ══════════════════════════════════════════════════════════════
const QUIEN = { editor: 'ibg_editor', editor2: 'ibg_editor2', admin: 'ibg_admin', adminFuera: 'ibg_admin_fuera', adminInactivo: 'ibg_admin_inactivo', tecnico: 'ibg_tecnico' };
const sesionDe = (uid) => () => ({ uid, nombre: NOMBRES[uid], rol: ROLES[uid], activo: !INACTIVOS.has(uid) });
const limites = [];
const FS_ESPIA = { ...FS, limit: (n) => { limites.push(n); return FS.limit(n); } };
const repoDe = (uid) => crearRepositorioGuardados({ sdk: FS_ESPIA, sdkStorage: ST, db: db(uid), storage: st(uid), sesion: sesionDe(uid), config: () => ({ editores: EDITORES }) });
const EQ_CONTRATO = { transformador_id: 'tx-contrato-1', matricula: 'T9-CON/Z-PRU', subestacion: 'Contrato Norte', serie: 'SERIE-CONTRATO-001' };

contratoRepoGuardados({
  nombre: 'NUBE (emulador, reglas reales)',
  crear: async () => {
    const repos = new Map();
    return {
      repo: (quien) => { if (!repos.has(quien)) repos.set(quien, repoDe(QUIEN[quien])); return repos.get(quien); },
      informes: (quien) => crearRepositorio({ sdk: FS, db: db(QUIEN[quien]), sesion: sesionDe(QUIEN[quien]) }),
      equipo: EQ_CONTRATO,
      limites: () => limites.slice(),
      async emitido({ emisor = 'editor' } = {}) {
        const id = 'ibg_c_' + idAleatorio(12);
        await sembrarInforme(id, { emisor: QUIEN[emisor], huella: H_VERSION, equipo: EQ_CONTRATO });
        return id;
      },
      async anular(id) {
        await sinReglas((ctx) => updateDoc(doc(ctx.firestore(), 'informes_brigada', id), {
          estado: 'anulado', rev: 4, anulacion: { motivo: 'Anulado en la prueba de ensayo', por: autor('ibg_admin'), en: serverTimestamp() }
        }));
      }
    };
  }
});

describe('capa de datos: una huella alterada (sembrada sin reglas) no se entrega', () => {
  test('bytes B con una meta que dice H2 → descargar rechaza con «validacion»; el tamaño también se mira', async () => {
    const gid = nuevoIdGuardado();
    const aid = nuevoIdArchivo();
    const bytes = pdfDe('alterado');
    const plan = planSubido({ gid, aid, equipo: EQ_CONTRATO, tipo: 'pdf', nombre: 'alterado.pdf', tamano: bytes.length, huella: H2,
      titulo: 'Huella que no corresponde', fecha: HOY });
    await sinReglas(async (ctx) => {
      await uploadBytes(ref(ctx.storage(), plan.ruta), bytes, { contentType: 'application/octet-stream', customMetadata: { huella: H2 } });
      await setDoc(doc(ctx.firestore(), 'informes_brigada_guardados', gid), { ...plan.datos, subidoPor: autor('ibg_editor'), en: serverTimestamp() });
    });
    const r = repoDe('ibg_editor');
    const meta = await r.obtener(gid);
    assert.equal(meta.huella, H2);
    assert.notEqual(await huellaHex(bytes), H2);
    await assert.rejects(r.descargar(meta), (e) => e instanceof ErrorIBR && e.codigo === 'validacion' && /huella/.test(e.message));
    await assert.rejects(r.descargar({ ...meta, tamano: meta.tamano + 1 }), (e) => e instanceof ErrorIBR && e.codigo === 'validacion' && /tamaño/.test(e.message));
  });
});

// ══════════════════════════════════════════════════════════════
// FIRESTORE
// ══════════════════════════════════════════════════════════════
describe('F1 · crear un subido: solo un editor activo (y con la configuración)', () => {
  test('editor sí; técnico, inactivo, visitante en la lista, admin fuera de la lista o anónimo no', async () => {
    await assertSucceeds(subido('ibg_editor'));
    await assertSucceeds(subido('ibg_admin'));
    for (const uid of ['ibg_tecnico', 'ibg_inactivo', 'ibg_visitante', 'ibg_admin_fuera', 'ibg_admin_inactivo']) await assertFails(subido(uid));
    const g = nuevoIdGuardado();
    await assertFails(setDoc(doc(anon().firestore(), 'informes_brigada_guardados', g), metaSubida('ibg_editor', g)));
  });
  test('sin el documento de configuración nadie crea', async () => {
    await sinReglas((ctx) => deleteDoc(doc(ctx.firestore(), 'informes_brigada_config/general')));
    try {
      await assertFails(subido('ibg_editor'));
    } finally {
      await sembrarConfig();
    }
    await assertSucceeds(subido('ibg_editor'));
  });
});

describe('F2 · la forma exacta de la meta', () => {
  const E = 'ibg_editor';
  test('claves de menos o de más, esquema y tipo', async () => {
    const g1 = nuevoIdGuardado();
    await assertFails(crearMeta(E, g1, sinClave(metaSubida(E, g1), 'nota')));
    await assertFails(subido(E, { otra: 1 }));
    await assertFails(subido(E, { esquema: 'ibg@2' }));
    await assertFails(subido(E, { tipo: 'xls' }));
    await assertSucceeds(subido(E, { tipo: 'docx', nombre: 'Informe.docx' }));
    await assertSucceeds(subido(E, { tipo: 'doc', nombre: 'Informe.doc' }));
  });
  test('nombre: 180 sí; 181, vacío, U+202E, salto de línea, o dos saltos y U+202E al final no (fija el (?s))', async () => {
    await assertSucceeds(subido(E, { nombre: 'x'.repeat(176) + '.pdf' }));
    await assertFails(subido(E, { nombre: 'x'.repeat(177) + '.pdf' }));
    await assertFails(subido(E, { nombre: '' }));
    await assertFails(subido(E, { nombre: 'Informe‮fdp.apk' }));
    await assertFails(subido(E, { nombre: 'Informe\n.pdf' }));
    await assertFails(subido(E, { nombre: 'a\n\nInforme‮' }));
    await assertFails(subido(E, { nombre: 'Informe​.pdf' }));
    await assertFails(subido(E, { nombre: 'Informe﻿.pdf' }));
    await assertFails(subido(E, { nombre: 'Informe⁠.pdf' }));
    await assertSucceeds(subido(E, { nombre: 'Informe final (v2) Ñandú.pdf' }));
  });
  test('tamaño: 0 no, 1 sí, 50 MiB sí, 50 MiB + 1 no, 1.5 no', async () => {
    await assertFails(subido(E, { tamano: 0 }));
    await assertSucceeds(subido(E, { tamano: 1 }));
    await assertSucceeds(subido(E, { tamano: MIB50 }));
    await assertFails(subido(E, { tamano: MIB50 + 1 }));
    await assertFails(subido(E, { tamano: 1.5 }));
  });
  test('huella, almacén, ruta y equipo', async () => {
    await assertFails(subido(E, { huella: 'AB'.repeat(32) }));
    await assertFails(subido(E, { huella: 'ab' }));
    await assertFails(subido(E, { almacen: 'firestore' }));
    await assertFails(subido(E, { ruta: rutaDe(nuevoIdGuardado()) }));
    const g = nuevoIdGuardado();
    await assertFails(crearMeta(E, g, metaSubida(E, g, { ruta: rutaDe(g, 'foto.pdf') })));
    await assertFails(crearMeta(E, g, metaSubida(E, g, { ruta: rutaDe(g, 'a' + 'b'.repeat(19)) })));
    await assertFails(subido(E, { equipo_ref: { transformador_id: 'tx', subestacion: 'x', serie: 'y' } }));
    await assertFails(subido(E, { equipo_ref: { ...EQUIPO, matricula: '' } }));
    await assertFails(subido(E, { equipo_ref: { ...EQUIPO, zona: 'X' } }));
  });
  test('SEG-1: subestación hasta 120 y serie hasta 80, como texto; sin ellas también; la serie de 900 KB o un mapa no', async () => {
    await assertSucceeds(subido(E, { equipo_ref: { ...EQUIPO, subestacion: 's'.repeat(120), serie: 'x'.repeat(80) } }));
    await assertFails(subido(E, { equipo_ref: { ...EQUIPO, subestacion: 's'.repeat(121) } }));
    await assertFails(subido(E, { equipo_ref: { ...EQUIPO, serie: 'x'.repeat(81) } }));
    await assertFails(subido(E, { equipo_ref: { ...EQUIPO, serie: 'x'.repeat(900 * 1024) } }));
    await assertFails(subido(E, { equipo_ref: { ...EQUIPO, subestacion: { a: [1, 2, 3] } } }));
    await assertFails(subido(E, { equipo_ref: { ...EQUIPO, serie: 7 } }));
    await assertSucceeds(subido(E, { equipo_ref: { transformador_id: 'tx-ensayo-1', matricula: 'T9-Z/Z-PRU' } }), 'sin subestación ni serie');
  });
  test('título: 2 no; 3 y 200 sí; 201 o con salto de línea no', async () => {
    await assertFails(subido(E, { titulo: 'ab' }));
    await assertSucceeds(subido(E, { titulo: 'abc' }));
    await assertSucceeds(subido(E, { titulo: 'x'.repeat(200) }));
    await assertFails(subido(E, { titulo: 'x'.repeat(201) }));
    await assertFails(subido(E, { titulo: 'Primera línea\nSegunda línea' }));
    await assertFails(subido(E, { titulo: 'Con  dos espacios' }));
  });
  test('fecha: días que no existen no; 29/02 de cualquier año sí (lo frena la página); mañana no; hoy sí', async () => {
    await assertFails(subido(E, { fecha: '2026-02-30' }));
    await assertFails(subido(E, { fecha: '2026-04-31' }));
    await assertSucceeds(subido(E, { fecha: '2024-02-29' }));
    await assertSucceeds(subido(E, { fecha: '2026-02-29' }));
    await assertFails(subido(E, { fecha: MANANA }));
    await assertFails(subido(E, { fecha: PASADO }));
    await assertSucceeds(subido(E, { fecha: HOY }));
    await assertFails(subido(E, { fecha: '2026-1-05' }));
    await assertFails(subido(E, { fecha: '1999-12-31' }));
    await assertFails(subido(E, { fecha: '18/12/2026' }));
  });
  test('nota, estado, retiro, autor y hora', async () => {
    await assertSucceeds(subido(E, { nota: 'n'.repeat(500) }));
    await assertFails(subido(E, { nota: 'n'.repeat(501) }));
    await assertFails(subido(E, { estado: 'retirado' }));
    await assertFails(subido(E, { retiro: { motivo: 'Motivo de ensayo', por: autor(E), en: serverTimestamp() } }));
    await assertFails(subido(E, { subidoPor: autor('ibg_editor2') }));
    await assertFails(subido(E, { subidoPor: { uid: E, nombre: 'Otro Nombre' } }));
    await assertFails(subido(E, { en: Timestamp.now() }));
  });
});

describe('F3 · un subido no va atado a un informe de SGM', () => {
  const E = 'ibg_editor';
  test('informeId, versión, reemplazo o huella de versión puestos no; gid de generado con origen subido no', async () => {
    await assertFails(subido(E, { informeId: 'ibg_inf_emitido' }));
    await assertFails(subido(E, { version: 1 }));
    await assertFails(subido(E, { reemplazo: 1 }));
    await assertFails(subido(E, { huellaVersion: H }));
    const g = gidGen('ibg_inf_libre');
    await assertFails(crearMeta(E, g, metaSubida(E, g)));
  });
});

describe('F4 · crear el PDF generado de una versión emitida', () => {
  test('lo guarda quien emitió; otro editor no; un admin editor sí; un admin no editor no; el mismo dos veces no', async () => {
    await assertFails(generado('ibg_editor2', 'ibg_inf_emitido'));
    await assertSucceeds(generado('ibg_editor', 'ibg_inf_emitido'));
    await assertSucceeds(generado('ibg_admin', 'ibg_inf_emitido_b'));
    await assertFails(generado('ibg_admin_fuera', 'ibg_inf_correccion'));
    await assertFails(generado('ibg_tecnico', 'ibg_inf_correccion'));
    await assertFails(generado('ibg_editor', 'ibg_inf_emitido'), 'ya existe');
  });
  test('informe inexistente, versión 2 inexistente, otra huella, otro equipo, otro título o informe anulado: no', async () => {
    await assertFails(generado('ibg_editor', 'ibg_inf_nada'));
    await assertFails(generado('ibg_editor', 'ibg_inf_libre', { version: 2 }));
    await assertFails(generado('ibg_editor', 'ibg_inf_libre', { huellaVersion: H2 }));
    await assertFails(generado('ibg_editor', 'ibg_inf_libre', { equipo_ref: { ...EQUIPO, serie: 'OTRA-SERIE' } }));
    await assertFails(generado('ibg_editor', 'ibg_inf_libre', { titulo: 'Otra actividad distinta' }));
    await assertFails(generado('ibg_editor', 'ibg_inf_anulado'));
    await assertFails(generado('ibg_admin', 'ibg_inf_anulado'), 'tampoco el admin');
  });
  test('la forma: gid que no corresponde, gid de subido, tipo docx', async () => {
    await assertFails(generado('ibg_editor', 'ibg_inf_libre', { gid: gidGen('ibg_inf_libre', 2) }), '…_v2_pdf con versión 1');
    const g = nuevoIdGuardado();
    await assertFails(generado('ibg_editor', 'ibg_inf_libre', { gid: g }));
    await assertFails(generado('ibg_editor', 'ibg_inf_libre', { tipo: 'docx' }));
    await assertFails(generado('ibg_editor', 'ibg_inf_libre', { huellaVersion: '' }));
    // Control: con la forma buena, el mismo informe sí entra.
    await assertSucceeds(generado('ibg_editor', 'ibg_inf_libre'));
  });
  test('informe en corrección (borrador con versión 1) sí; informeId de 64 sí y de 65 no', async () => {
    await assertSucceeds(generado('ibg_editor', 'ibg_inf_correccion'));
    await assertSucceeds(generado('ibg_editor', ID64));
    await assertFails(generado('ibg_editor', ID65));
  });
  test('reemplazos: _r1 con la base vigente no; retirada la base, _r1 sí; _r2 con _r1 vigente no; _r2 sin _r1 no; formas raras no', async () => {
    const I = 'ibg_inf_reemp';
    await assertSucceeds(generado('ibg_editor', I));
    await assertFails(generado('ibg_editor', I, { reemplazo: 1 }), 'base vigente');
    await assertSucceeds(retirar('ibg_admin', gidGen(I)));
    await assertSucceeds(generado('ibg_editor', I, { reemplazo: 1 }));
    await assertFails(generado('ibg_editor', I, { reemplazo: 2 }), '_r1 vigente');
    await assertFails(generado('ibg_editor', I, { gid: gidGen(I, 1, 1), reemplazo: 2 }), '_r1 con reemplazo 2');
    await assertFails(generado('ibg_editor', I, { gid: `${I}_v1_pdf_r10`, reemplazo: 10 }));
    await assertFails(generado('ibg_editor', I, { gid: `${I}_v1_pdf_r0`, reemplazo: 0 }));
    const J = 'ibg_inf_reemp2';
    await assertSucceeds(generado('ibg_editor', J));
    await assertSucceeds(retirar('ibg_admin', gidGen(J)));
    await assertFails(generado('ibg_editor', J, { reemplazo: 2 }), '_r2 sin _r1');
    await assertSucceeds(generado('ibg_editor', J, { reemplazo: 1 }), 'control: _r1 sí');
  });
});

describe('F5 · leer: el equipo, con tope', () => {
  test('get: equipo sí; inactivo, visitante o anónimo no', async () => {
    const g = gidGen('ibg_inf_emitido');
    await assertSucceeds(getDoc(doc(db('ibg_tecnico'), 'informes_brigada_guardados', g)));
    await assertSucceeds(getDoc(doc(db('ibg_editor'), 'informes_brigada_guardados', g)));
    for (const uid of ['ibg_inactivo', 'ibg_visitante']) await assertFails(getDoc(doc(db(uid), 'informes_brigada_guardados', g)));
    await assertFails(getDoc(doc(anon().firestore(), 'informes_brigada_guardados', g)));
  });
  test('list: limit 200 sí, 201 o sin limit no; las tres consultas de la página sí', async () => {
    const col = collection(db('ibg_tecnico'), 'informes_brigada_guardados');
    await assertSucceeds(getDocs(query(col, limit(200))));
    await assertFails(getDocs(query(col, limit(201))));
    await assertFails(getDocs(col));
    await assertSucceeds(getDocs(query(col, where('equipo_ref.matricula', '==', EQUIPO.matricula), limit(50))));
    await assertSucceeds(getDocs(query(col, where('huella', '==', H), limit(10))));
    await assertSucceeds(getDocs(query(col, where('informeId', '==', 'ibg_inf_emitido'), limit(50))));
    await assertFails(getDocs(query(collection(db('ibg_visitante'), 'informes_brigada_guardados'), limit(10))));
  });
});

describe('F6 · retirar: solo un admin con perfil y motivo; nada más cambia', () => {
  /** Un subido nuevo del editor y su gid. */
  async function uno() {
    const g = nuevoIdGuardado();
    await assertSucceeds(crearMeta('ibg_editor', g, metaSubida('ibg_editor', g)));
    return g;
  }
  test('admin con motivo de 10 y de 500 sí; 9 y 501 no', async () => {
    await assertSucceeds(retirar('ibg_admin', await uno(), { motivo: 'Motivo ok.' }));
    await assertSucceeds(retirar('ibg_admin', await uno(), { motivo: 'm'.repeat(500) }));
    const g = await uno();
    await assertFails(retirar('ibg_admin', g, { motivo: 'Motivo 9.' }));
    await assertFails(retirar('ibg_admin', g, { motivo: 'm'.repeat(501) }));
    await assertSucceeds(retirar('ibg_admin_fuera', g), 'retirar es de administrador (no hace falta ser editor)');
  });
  test('editor, admin de arranque sin perfil o admin inactivo no', async () => {
    const g = await uno();
    for (const uid of ['ibg_editor', 'ibg_tecnico', 'ibg_admin_inactivo']) await assertFails(retirar(uid, g));
    await assertFails(updateDoc(doc(db('ibg_admin_arranque'), 'informes_brigada_guardados', g), {
      estado: 'retirado', retiro: { motivo: 'Archivo cargado por error', por: { uid: 'ibg_admin_arranque', nombre: '' }, en: serverTimestamp() }
    }));
    await assertSucceeds(retirar('ibg_admin', g), 'control');
  });
  test('cambiar otra clave, una clave de más en el retiro, otro autor u hora del cliente: no', async () => {
    const g = await uno();
    await assertFails(retirar('ibg_admin', g, { extra: { titulo: 'Título cambiado al retirar' } }));
    await assertFails(retirar('ibg_admin', g, { retiroExtra: { otra: 1 } }));
    await assertFails(retirar('ibg_admin', g, { por: autor('ibg_admin_fuera') }));
    await assertFails(retirar('ibg_admin', g, { por: { uid: 'ibg_admin', nombre: 'Otro Nombre' } }));
    await assertFails(retirar('ibg_admin', g, { en: Timestamp.now() }));
    await assertFails(updateDoc(doc(db('ibg_admin'), 'informes_brigada_guardados', g), { estado: 'retirado' }), 'sin retiro');
    await assertSucceeds(retirar('ibg_admin', g), 'control');
  });
  test('retirar un retirado no; volver a vigente no', async () => {
    const g = await uno();
    await assertSucceeds(retirar('ibg_admin', g));
    await assertFails(retirar('ibg_admin', g, { motivo: 'Otra vez el mismo archivo' }));
    await assertFails(updateDoc(doc(db('ibg_admin'), 'informes_brigada_guardados', g), { estado: 'vigente', retiro: null }));
  });
});

describe('F7-F8 · nadie borra; no regresión', () => {
  test('borrar: admin no, editor no', async () => {
    const g = gidGen('ibg_inf_emitido');
    await assertFails(deleteDoc(doc(db('ibg_admin'), 'informes_brigada_guardados', g)));
    await assertFails(deleteDoc(doc(db('ibg_editor'), 'informes_brigada_guardados', g)));
  });
  test('una subcolección no declarada queda cerrada; informes_brigada se sigue creando como siempre (control)', async () => {
    await assertFails(setDoc(doc(db('ibg_admin'), 'informes_brigada_guardados', 'x', 'partes', '0'), { a: 1 }));
    await assertSucceeds(setDoc(doc(db('ibg_editor'), 'informes_brigada', 'ibg_control_' + idAleatorio(8)), {
      esquema: 'ibr@1', modelo: 'F60-REFRIG@1', actividad: ACT, equipo_ref: EQUIPO, estado: 'borrador', version: 0, rev: 1,
      contenido: CONTENIDO, anulacion: null, creadoPor: autor('ibg_editor'), creadoEn: serverTimestamp(),
      actualizadoPor: autor('ibg_editor'), actualizadoEn: serverTimestamp()
    }));
  });
});

// ══════════════════════════════════════════════════════════════
// STORAGE
// ══════════════════════════════════════════════════════════════
const BYTES = pdfDe('storage');
const META_OK = { contentType: 'application/octet-stream', customMetadata: { huella: H } };
const subir = (uid, gid, aid = nuevoIdArchivo(), bytes = BYTES, meta = META_OK) => uploadBytes(ref(st(uid), rutaDe(gid, aid)), bytes, meta);

describe('S1 · subir los bytes: editor, octet-stream, 1 B a 50 MB, con huella, nunca encima', () => {
  test('editor 1 B sí; 0 B no; otro contentType, sin huella o huella mala no', async () => {
    await assertSucceeds(subir('ibg_editor', nuevoIdGuardado(), undefined, new Uint8Array([0x25])));
    await assertFails(subir('ibg_editor', nuevoIdGuardado(), undefined, new Uint8Array(0)));
    await assertFails(subir('ibg_editor', nuevoIdGuardado(), undefined, BYTES, { contentType: 'application/pdf', customMetadata: { huella: H } }));
    await assertFails(subir('ibg_editor', nuevoIdGuardado(), undefined, BYTES, { contentType: 'application/octet-stream' }));
    await assertFails(subir('ibg_editor', nuevoIdGuardado(), undefined, BYTES, { contentType: 'application/octet-stream', customMetadata: { huella: 'ab' } }));
    await assertFails(subir('ibg_editor', nuevoIdGuardado(), undefined, BYTES, { contentType: 'application/octet-stream', customMetadata: { huella: 'AB'.repeat(32) } }));
  });
  test('SEG-4: metadatos propios, SOLO la huella (nada de nombres ni datos personales en claves inventadas)', async () => {
    await assertSucceeds(subir('ibg_editor', nuevoIdGuardado(), undefined, BYTES, { contentType: 'application/octet-stream', customMetadata: { huella: H } }));
    await assertFails(subir('ibg_editor', nuevoIdGuardado(), undefined, BYTES,
      { contentType: 'application/octet-stream', customMetadata: { huella: H, titular: 'Persona Inventada Ensayo' } }));
    await assertFails(subir('ibg_editor', nuevoIdGuardado(), undefined, BYTES,
      { contentType: 'application/octet-stream', customMetadata: { huella: H, nombre: 'Informe de ensayo.pdf' } }));
  });
  test('50 MiB sí y 50 MiB + 1 no', { timeout: 180000 }, async () => {
    await assertSucceeds(subir('ibg_editor', nuevoIdGuardado(), undefined, new Uint8Array(MIB50)));
    await assertFails(subir('ibg_editor', nuevoIdGuardado(), undefined, new Uint8Array(MIB50 + 1)));
  });
  test('gid: subido o generado (con _r1..._r9; informeId hasta 64) sí; lo demás no', async () => {
    await assertFails(subir('ibg_editor', 'x'));
    await assertSucceeds(subir('ibg_editor', gidGen('ibg_inf_st')));
    await assertSucceeds(subir('ibg_editor', gidGen('ibg_inf_st', 1, 1)));
    await assertFails(subir('ibg_editor', 'ibg_inf_st_v1_pdf_r0'));
    await assertFails(subir('ibg_editor', 'ibg_inf_st_v1_pdf_r10'));
    await assertFails(subir('ibg_editor', 'ibg_inf_st_v0_pdf'));
    await assertSucceeds(subir('ibg_editor', gidGen(ID64)));
    await assertFails(subir('ibg_editor', gidGen(ID65)));
  });
  test('aid: «a» + 20 sí; foto.pdf, 19 o 21 no', async () => {
    await assertFails(subir('ibg_editor', nuevoIdGuardado(), 'foto.pdf'));
    await assertFails(subir('ibg_editor', nuevoIdGuardado(), 'a' + 'b'.repeat(19)));
    await assertFails(subir('ibg_editor', nuevoIdGuardado(), 'a' + 'b'.repeat(21)));
    await assertSucceeds(subir('ibg_editor', nuevoIdGuardado(), 'a' + 'b'.repeat(20)));
  });
  test('técnico, inactivo, visitante o anónimo no; la misma ruta dos veces no', async () => {
    for (const uid of ['ibg_tecnico', 'ibg_inactivo', 'ibg_visitante', 'ibg_admin_fuera', 'ibg_admin_inactivo']) await assertFails(subir(uid, nuevoIdGuardado()));
    await assertFails(uploadBytes(ref(anon().storage(), rutaDe(nuevoIdGuardado())), BYTES, META_OK));
    const g = nuevoIdGuardado();
    const a = nuevoIdArchivo();
    await assertSucceeds(subir('ibg_editor', g, a));
    await assertFails(subir('ibg_editor', g, a), 'nunca encima de algo');
    await assertFails(subir('ibg_admin', g, a));
  });
});

describe('S2-S4 · bajar, listar, cambiar, borrar y rutas vecinas', () => {
  const G = nuevoIdGuardado();
  const A = nuevoIdArchivo();
  const bajar = (ctx) => getBytes(ref(ctx.storage(), rutaDe(G, A)));
  test('bajar: editor y admin no editor sí; admin de arranque, admin inactivo, técnico, inactivo, visitante o anónimo no', async () => {
    await assertSucceeds(subir('ibg_editor', G, A));
    await assertSucceeds(bajar(testEnv.authenticatedContext('ibg_editor')));
    // Que esto pase en el emulador NO prueba el tope de 2 documentos en producción (L-144).
    await assertSucceeds(bajar(testEnv.authenticatedContext('ibg_admin_fuera')));
    for (const uid of ['ibg_admin_arranque', 'ibg_admin_inactivo', 'ibg_tecnico', 'ibg_inactivo', 'ibg_visitante']) {
      await assertFails(bajar(testEnv.authenticatedContext(uid)));
    }
    await assertFails(bajar(anon()));
  });
  test('listar, cambiar metadatos y borrar: nadie', async () => {
    await assertFails(listAll(ref(st('ibg_admin'), 'informes_brigada_guardados/' + G)));
    await assertFails(listAll(ref(st('ibg_admin'), 'informes_brigada_guardados')));
    await assertFails(updateMetadata(ref(st('ibg_editor'), rutaDe(G, A)), { customMetadata: { huella: H2 } }));
    await assertFails(deleteObject(ref(st('ibg_admin'), rutaDe(G, A))));
    await assertFails(deleteObject(ref(st('ibg_editor'), rutaDe(G, A))));
  });
  test('rutas vecinas cerradas: sin aid, o con un tramo de más', async () => {
    await assertFails(uploadBytes(ref(st('ibg_editor'), 'informes_brigada_guardados/' + nuevoIdGuardado()), BYTES, META_OK));
    await assertFails(uploadBytes(ref(st('ibg_editor'), rutaDe(nuevoIdGuardado()) + '/extra'), BYTES, META_OK));
  });
});
