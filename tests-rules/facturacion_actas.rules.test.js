// ══════════════════════════════════════════════════════════════
// Facturación · Actas registradas de la UT CIDET-CDM (99 §244, pedido del Ingeniero del 2026-12-02), reglas en el emulador.
//   · facturacion_actas/{id}: solo un ADMINISTRADOR CON PERFIL activo la crea y la lee (técnico, AZT —técnico en la lista
//     blanca de firmantes de ODT y lector de indicadores—, visitante, admin inactivo, admin de arranque sin perfil y
//     anónimo, fuera); forma exacta (20 campos), quién = su perfil, hora del servidor; nace en el MISMO lote que sus
//     partes; listar solo con limit ≤ 200.
//   · Nada se reescribe ni se borra: solo cambia el estado (uno de los 4, distinto del actual, con hora y quién).
//   · partes/{docx-k | xlsx-k}: solo en el lote que crea la meta, llenas salvo la última (que cierra el tamaño), la
//     primera con la firma ZIP; nunca cambian ni se borran; nadie las lista.
//   · el REPOSITORIO de la página (data/facturacion_actas.js) contra el emulador: guardar, listar, abrir un archivo
//     (unido y comprobado con su huella), cambiar el estado y la repetida (mismo Excel).
//   · el LOTE MÁXIMO (meta + 4 partes del Word + 4 del Excel) entra bajo el tope de 20 lecturas por lote, con su control
//     (con lecturas de más, el emulador lo niega) (1.ª revisión de 99 §244);
//   · PRESUPUESTO: un acta de forma real entra dejando ≥ 30 % del tope de 1000 expresiones (relleno calibrado).
// Cada caso en las DOS direcciones (L-73/L-78). Datos INVENTADOS: ningún acta, matrícula, OT, valor ni persona real.
// Proyectos `demo-sgm-actas-N` propios y uids con prefijo `fa_` (nunca clearFirestore(): el emulador es compartido).
// ══════════════════════════════════════════════════════════════
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import * as SDK from 'firebase/firestore';
import { crearRepositorioActas } from '../assets/js/data/facturacion_actas.js';
import { TOPES_ACTA } from '../assets/js/domain/facturacion_actas.js';

const { doc, setDoc, getDoc, getDocs, deleteDoc, updateDoc, collection, query, limit, writeBatch, serverTimestamp, Timestamp, Bytes } = SDK;
const REGLAS = readFileSync('firestore.rules', 'utf8');
const COL = 'facturacion_actas';
const PARTE = TOPES_ACTA.parte;

/* ── personas inventadas ─────────────────────────────────────────────────────── */
const P = {
  fa_admin: { rol: 'admin', nombre: 'Admin Actas Prueba', email: 'admin.actas@prueba.test' },
  fa_admin2: { rol: 'admin', nombre: 'Otra Admin Actas', email: 'admin2.actas@prueba.test' },
  fa_tecnico: { rol: 'tecnico', nombre: 'Tecnico Actas Prueba', email: 'tecnico.actas@prueba.test' },
  fa_azt: { rol: 'tecnico', nombre: 'Azt Actas Prueba', email: 'azt.actas@prueba.test' },
  fa_visit: { rol: 'visitante', nombre: 'Visitante Actas', email: 'visitante.actas@prueba.test' },
  fa_inact: { rol: 'admin', nombre: 'Admin Inactivo Actas', email: 'inactivo.actas@prueba.test', activo: false }
};

const entornos = [];
let nProyecto = 0;
async function entorno(reglas = REGLAS, prefijo = 'demo-sgm-actas-') {
  const env = await initializeTestEnvironment({ projectId: prefijo + (++nProyecto), firestore: { rules: reglas, host: '127.0.0.1', port: 8080 } });
  await env.withSecurityRulesDisabled(async (c) => {
    const d = c.firestore();
    for (const [uid, p] of Object.entries(P)) await setDoc(doc(d, 'usuarios', uid), { email: p.email, rol: p.rol, activo: p.activo ?? true, nombre: p.nombre });
    await setDoc(doc(d, 'admins', 'fa_arranque'), { email: 'arranque.actas@prueba.test' });
    await setDoc(doc(d, 'odt_afinia_config', 'firmantes'), { azt: ['fa_azt'], responsable: [] });
    await setDoc(doc(d, 'odt_afinia_config', 'indicadores'), { lectores: ['fa_azt'] });
  });
  entornos.push(env);
  const db = (uid) => (uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore());
  const leer = async (ruta) => { let v; await env.withSecurityRulesDisabled(async (c) => { const s = await getDoc(doc(c.firestore(), ruta)); v = s.exists() ? s.data() : undefined; }); return v; };
  return { env, db, leer };
}
after(async () => { for (const e of entornos) await e.cleanup(); });

/* ── datos inventados con la forma real ──────────────────────────────────────── */
const sha = (b) => createHash('sha256').update(b).digest('hex');
/** Un «archivo» de n bytes que empieza con la firma ZIP (no hace falta que sea un Word de verdad para la regla). */
function archivo(n, semilla = 1) {
  const b = new Uint8Array(n);
  for (let i = 0; i < n; i++) b[i] = (i * 31 + semilla * 7) & 0xff;
  b.set([0x50, 0x4b, 0x03, 0x04], 0);
  return b;
}
const partesDe = (b) => { const out = []; for (let k = 0; k * PARTE < b.length; k++) out.push(b.subarray(k * PARTE, Math.min(b.length, (k + 1) * PARTE))); return out; };
let nId = 0;
const ID = () => ('faActa' + String(++nId).padStart(4, '0') + 'xxxxxxxxxx').slice(0, 20);
const EQUIPOS = [{ matricula: 'MAT-FICTICIA-1', ot: '9', items: [{ id: 1, cantidad: 1, precio: 100 }, { id: 2, cantidad: 1, precio: 50.5 }] }, { matricula: 'MAT-FICTICIA-2', ot: '9', items: [{ id: 1, cantidad: 2, precio: 100 }] }];
/** La meta como la escribe la página (con `extra` se sabotea un campo). */
function meta(uid, docx, xlsx, extra = {}) {
  const quien = { uid, nombre: P[uid] ? P[uid].nombre : '' };
  return {
    v: 1, generador: 'aceite-cidet-cdm', contrato: '4125000086', tipo: 'CIDET', departamento: 'DEPTO FICTICIO', zona: 'ZONA FICTICIA',
    periodo: '2031-04', servicioDesde: '2031-04-01', servicioHasta: '2031-04-15', fechaActa: '2031-04-20', nombre: 'ACTA FICTICIA DE PRUEBA',
    total: 351, equipos: EQUIPOS,
    archivos: { docx: { huella: sha(docx), bytes: docx.length, partes: partesDe(docx).length }, xlsx: { huella: sha(xlsx), bytes: xlsx.length, partes: partesDe(xlsx).length } },
    huellaXlsx: sha(xlsx), estado: 'preparada', estadoEn: serverTimestamp(), estadoPor: quien, cargadoEn: serverTimestamp(), cargadoPor: quien,
    ...extra
  };
}
/** El lote de la página: la meta y todas las partes (con opciones para sabotear). */
function lote(d, id, m, docx, xlsx, { sinMeta = false, quitar = [], cambiar = {} } = {}) {
  const b = writeBatch(d);
  if (!sinMeta) b.set(doc(d, COL, id), m);
  for (const [tipo, bytes] of [['docx', docx], ['xlsx', xlsx]]) {
    partesDe(bytes).forEach((x, k) => {
      const pid = tipo + '-' + k;
      if (quitar.includes(pid)) return;
      b.set(doc(d, COL, id, 'partes', pid), { k, tipo, datos: Bytes.fromUint8Array(x), ...(cambiar[pid] || {}) });
    });
  }
  return b.commit();
}
const DOCX = archivo(PARTE + 1234, 1);      // 2 partes
const XLSX = archivo(5000, 2);              // 1 parte

describe('facturacion_actas · crear y leer (admin con perfil)', () => {
  let E;
  before(async () => { E = await entorno(); });

  test('crea la meta con todas sus partes en UN lote, y la lee (get, list ≤ 200, cada parte por get)', async () => {
    const d = E.db('fa_admin');
    const id = ID();
    await assertSucceeds(lote(d, id, meta('fa_admin', DOCX, XLSX), DOCX, XLSX));
    const m = await E.leer(COL + '/' + id);
    assert.equal(m.estado, 'preparada');
    assert.ok(m.cargadoEn instanceof Timestamp);
    await assertSucceeds(getDoc(doc(d, COL, id)));
    await assertSucceeds(getDocs(query(collection(d, COL), limit(200))));
    await assertSucceeds(getDoc(doc(d, COL, id, 'partes', 'docx-0')));
    await assertSucceeds(getDoc(doc(d, COL, id, 'partes', 'docx-1')));
    await assertSucceeds(getDoc(doc(d, COL, id, 'partes', 'xlsx-0')));
  });

  test('NIEGA listar sin limit o con limit > 200; nadie lista las partes (ni el admin)', async () => {
    const d = E.db('fa_admin');
    await assertFails(getDocs(collection(d, COL)));
    await assertFails(getDocs(query(collection(d, COL), limit(201))));
    await assertSucceeds(getDocs(query(collection(d, COL), limit(200))));
    const id = ID();
    await assertSucceeds(lote(d, id, meta('fa_admin', DOCX, XLSX), DOCX, XLSX));
    await assertFails(getDocs(query(collection(d, COL, id, 'partes'), limit(5))));
  });

  test('NIEGA crear con estado «anulada» u otro fuera de la lista; control: «enviada» y «aprobada» sí', async () => {
    const d = E.db('fa_admin');
    await assertFails(lote(d, ID(), meta('fa_admin', DOCX, XLSX, { estado: 'anulada' }), DOCX, XLSX));
    await assertFails(lote(d, ID(), meta('fa_admin', DOCX, XLSX, { estado: 'pagada' }), DOCX, XLSX));
    await assertSucceeds(lote(d, ID(), meta('fa_admin', DOCX, XLSX, { estado: 'enviada' }), DOCX, XLSX));
    await assertSucceeds(lote(d, ID(), meta('fa_admin', DOCX, XLSX, { estado: 'aprobada' }), DOCX, XLSX));
  });

  test('NIEGA la meta con otra forma: campo de más, otro contrato u otro generador, v 2, huella del Excel cruzada, fechas al revés, quién o cuándo falsos, sin equipos', async () => {
    const d = E.db('fa_admin');
    const casos = [
      { extra: 1 }, { contrato: '4125000143' }, { generador: 'moto' }, { v: 2 }, { huellaXlsx: sha(DOCX) }, { tipo: 'OTRO' },
      { servicioDesde: '2031-04-16' }, { fechaActa: '20/04/2031' }, { periodo: '2031-13' }, { total: -1 }, { total: 1.5 }, { zona: 9 },
      { departamento: '' }, { nombre: 'dos\nlíneas' },
      { cargadoPor: { uid: 'fa_admin', nombre: 'Otro Nombre' } }, { estadoPor: { uid: 'fa_admin2', nombre: P.fa_admin2.nombre } },
      { cargadoEn: Timestamp.fromMillis(Date.UTC(2031, 0, 1)) }, { equipos: [] },
      { equipos: [{ matricula: '', ot: '9', items: [{ id: 1, cantidad: 1, precio: 1 }] }] },
      { equipos: [{ matricula: 'M', ot: '9', items: [{ id: '1', cantidad: 1, precio: 1 }] }] },
      { equipos: Array.from({ length: 151 }, (_, i) => ({ matricula: 'M' + i, ot: '9', items: [{ id: 1, cantidad: 1, precio: 1 }] })) },
      { nombre: 'x'.repeat(201) }
    ];
    const pasaron = [];
    for (const c of casos) { try { await lote(d, ID(), meta('fa_admin', DOCX, XLSX, c), DOCX, XLSX); pasaron.push(JSON.stringify(c).slice(0, 80)); } catch (e) { assert.match(String(e.code || e.message), /permission-denied|PERMISSION_DENIED/); } }
    assert.deepEqual(pasaron, [], 'la regla dejó pasar estas formas');
    // Control: 150 equipos (el tope) sí entra.
    await assertSucceeds(lote(d, ID(), meta('fa_admin', DOCX, XLSX, { equipos: Array.from({ length: 150 }, (_, i) => ({ matricula: 'M' + i, ot: '9', items: [{ id: 1, cantidad: 1, precio: 1 }] })) }), DOCX, XLSX));
  });

  test('NIEGA partes sin su meta en el lote, o una meta sin todas sus partes', async () => {
    const d = E.db('fa_admin');
    await assertFails(lote(d, ID(), null, DOCX, XLSX, { sinMeta: true }));
    await assertFails(lote(d, ID(), meta('fa_admin', DOCX, XLSX), DOCX, XLSX, { quitar: ['docx-1'] }));
    await assertFails(lote(d, ID(), meta('fa_admin', DOCX, XLSX), DOCX, XLSX, { quitar: ['xlsx-0'] }));
    await assertFails(lote(d, ID(), meta('fa_admin', DOCX, XLSX), DOCX, XLSX, { quitar: ['docx-0'] }));
  });

  test('NIEGA partes de otra forma: sin la firma ZIP, de otro tamaño, de otro tipo, con otro k o campo de más', async () => {
    const d = E.db('fa_admin');
    const sinFirma = archivo(5000, 3); sinFirma[0] = 0x25;
    await assertFails(lote(d, ID(), meta('fa_admin', DOCX, sinFirma), DOCX, sinFirma));
    await assertFails(lote(d, ID(), meta('fa_admin', DOCX, XLSX, { archivos: { docx: { huella: sha(DOCX), bytes: DOCX.length + 1, partes: 2 }, xlsx: { huella: sha(XLSX), bytes: XLSX.length, partes: 1 } } }), DOCX, XLSX));
    await assertFails(lote(d, ID(), meta('fa_admin', DOCX, XLSX), DOCX, XLSX, { cambiar: { 'docx-0': { datos: Bytes.fromUint8Array(DOCX.subarray(0, PARTE - 1)) } } }));
    await assertFails(lote(d, ID(), meta('fa_admin', DOCX, XLSX), DOCX, XLSX, { cambiar: { 'xlsx-0': { tipo: 'docx' } } }));
    await assertFails(lote(d, ID(), meta('fa_admin', DOCX, XLSX), DOCX, XLSX, { cambiar: { 'docx-1': { k: 0 } } }));
    await assertFails(lote(d, ID(), meta('fa_admin', DOCX, XLSX), DOCX, XLSX, { cambiar: { 'xlsx-0': { extra: true } } }));
    // Una parte de más (docx-2) que la meta no anuncia.
    const b = writeBatch(d); const id = ID();
    b.set(doc(d, COL, id), meta('fa_admin', DOCX, XLSX));
    partesDe(DOCX).forEach((x, k) => b.set(doc(d, COL, id, 'partes', 'docx-' + k), { k, tipo: 'docx', datos: Bytes.fromUint8Array(x) }));
    b.set(doc(d, COL, id, 'partes', 'xlsx-0'), { k: 0, tipo: 'xlsx', datos: Bytes.fromUint8Array(XLSX) });
    b.set(doc(d, COL, id, 'partes', 'docx-2'), { k: 2, tipo: 'docx', datos: Bytes.fromUint8Array(XLSX) });
    await assertFails(b.commit());
  });
});

describe('facturacion_actas · nada se reescribe ni se borra; solo cambia el estado', () => {
  let E; let id;
  before(async () => {
    E = await entorno();
    id = ID();
    await assertSucceeds(lote(E.db('fa_admin'), id, meta('fa_admin', DOCX, XLSX), DOCX, XLSX));
  });
  const cambio = (uid, estado, extra = {}) => ({ estado, estadoEn: serverTimestamp(), estadoPor: { uid, nombre: P[uid].nombre }, ...extra });

  test('cambia el estado (otro admin) y vuelve; NIEGA el mismo estado o uno fuera de la lista', async () => {
    await assertSucceeds(updateDoc(doc(E.db('fa_admin2'), COL, id), cambio('fa_admin2', 'enviada')));
    assert.equal((await E.leer(COL + '/' + id)).estadoPor.uid, 'fa_admin2');
    await assertFails(updateDoc(doc(E.db('fa_admin'), COL, id), cambio('fa_admin', 'enviada')));
    await assertFails(updateDoc(doc(E.db('fa_admin'), COL, id), cambio('fa_admin', 'pagada')));
    await assertSucceeds(updateDoc(doc(E.db('fa_admin'), COL, id), cambio('fa_admin', 'anulada')));
    await assertSucceeds(updateDoc(doc(E.db('fa_admin'), COL, id), cambio('fa_admin', 'aprobada')));
  });

  test('NIEGA cambiar otro campo (con o sin el estado), la hora o quién falsos', async () => {
    const d = E.db('fa_admin');
    await assertFails(updateDoc(doc(d, COL, id), { total: 1 }));
    await assertFails(updateDoc(doc(d, COL, id), cambio('fa_admin', 'preparada', { total: 1 })));
    await assertFails(updateDoc(doc(d, COL, id), cambio('fa_admin', 'preparada', { equipos: EQUIPOS.slice(0, 1) })));
    await assertFails(updateDoc(doc(d, COL, id), cambio('fa_admin', 'preparada', { estadoEn: Timestamp.fromMillis(Date.UTC(2031, 0, 1)) })));
    await assertFails(updateDoc(doc(d, COL, id), cambio('fa_admin', 'preparada', { estadoPor: { uid: 'fa_admin', nombre: 'Otro' } })));
    await assertFails(updateDoc(doc(d, COL, id), cambio('fa_admin', 'preparada', { estadoPor: { uid: 'fa_admin2', nombre: P.fa_admin2.nombre } })));
    await assertSucceeds(updateDoc(doc(d, COL, id), cambio('fa_admin', 'preparada')));
  });

  test('NIEGA reescribir la meta (set encima), borrarla, o tocar sus partes (ni el admin)', async () => {
    const d = E.db('fa_admin');
    await assertFails(lote(d, id, meta('fa_admin', DOCX, XLSX), DOCX, XLSX));
    await assertFails(setDoc(doc(d, COL, id), meta('fa_admin', DOCX, XLSX)));
    await assertFails(deleteDoc(doc(d, COL, id)));
    await assertFails(deleteDoc(doc(d, COL, id, 'partes', 'docx-0')));
    await assertFails(setDoc(doc(d, COL, id, 'partes', 'xlsx-0'), { k: 0, tipo: 'xlsx', datos: Bytes.fromUint8Array(XLSX) }));
    await assertFails(updateDoc(doc(d, COL, id, 'partes', 'xlsx-0'), { k: 0 }));
    // Agregar una parte después (aunque la meta la anunciara) tampoco: solo en el lote que crea la meta.
    await assertFails(setDoc(doc(d, COL, id, 'partes', 'docx-3'), { k: 3, tipo: 'docx', datos: Bytes.fromUint8Array(XLSX) }));
    assert.ok(await E.leer(COL + '/' + id));
    assert.ok(await E.leer(COL + '/' + id + '/partes/docx-0'));
  });
});

describe('facturacion_actas · quién puede', () => {
  let E; let id;
  before(async () => {
    E = await entorno();
    id = ID();
    await assertSucceeds(lote(E.db('fa_admin'), id, meta('fa_admin', DOCX, XLSX), DOCX, XLSX));
  });
  for (const uid of ['fa_tecnico', 'fa_azt', 'fa_visit', 'fa_inact', 'fa_arranque', null]) {
    test(`NIEGA leer, listar, crear y cambiar el estado a ${uid || 'anónimo'}`, async () => {
      const d = E.db(uid);
      await assertFails(getDoc(doc(d, COL, id)));
      await assertFails(getDocs(query(collection(d, COL), limit(10))));
      await assertFails(getDoc(doc(d, COL, id, 'partes', 'docx-0')));
      await assertFails(lote(d, ID(), meta(uid || 'x', DOCX, XLSX), DOCX, XLSX));
      await assertFails(updateDoc(doc(d, COL, id), { estado: 'anulada', estadoEn: serverTimestamp(), estadoPor: { uid: uid || 'x', nombre: P[uid] ? P[uid].nombre : '' } }));
    });
  }
  test('control: el admin con perfil sí', async () => {
    await assertSucceeds(getDoc(doc(E.db('fa_admin'), COL, id)));
    await assertSucceeds(getDoc(doc(E.db('fa_admin2'), COL, id, 'partes', 'xlsx-0')));
  });
});

describe('facturacion_actas · el repositorio de la página contra el emulador', () => {
  let E;
  before(async () => { E = await entorno(); });
  const sesionDe = (uid, extra = {}) => () => ({ user: { uid }, role: P[uid].rol, profile: { nombre: P[uid].nombre, rol: P[uid].rol, activo: true, ...extra } });
  const repoDe = (uid, extra) => crearRepositorioActas({ sdk: SDK, db: E.db(uid), sesion: sesionDe(uid, extra) });
  /** Una vista previa como la arma domain/facturacion_actas.js (prepararRegistro), con datos inventados. */
  const previa = (docx, xlsx) => ({
    clave: 'X', nombre: 'ACTA FICTICIA', avisos: [], bloqueos: [], huellaXlsx: sha(xlsx),
    docx: { nombre: 'a.docx', bytes: docx, tamano: docx.length, huella: sha(docx), partes: partesDe(docx).length },
    xlsx: { nombre: 'a.xlsx', bytes: xlsx, tamano: xlsx.length, huella: sha(xlsx), partes: partesDe(xlsx).length },
    datos: { nombre: 'ACTA FICTICIA', tipo: 'CDM', departamento: 'DEPTO FICTICIO', zona: '', periodo: '2031-05', servicioDesde: '2031-05-01', servicioHasta: '2031-05-09', fechaActa: '2031-05-10', equipos: EQUIPOS, total: 351 }
  });

  test('guardar, listar, abrir el Word y el Excel (unidos y comprobados) y cambiar el estado', async () => {
    const r = repoDe('fa_admin');
    const docx = archivo(2 * PARTE + 77, 5); const xlsx = archivo(321, 6);
    const id = await r.guardar(previa(docx, xlsx), 'preparada');
    assert.match(id, /^[A-Za-z0-9]{20}$/);
    const { actas } = await r.listar();
    assert.equal(actas.length, 1);
    const a = actas[0];
    assert.equal(a.id, id);
    assert.equal(a.archivos.docx.partes, 3);
    assert.equal(typeof a.cargadoEnMs, 'number');
    assert.deepEqual(a.cargadoPor, { uid: 'fa_admin', nombre: P.fa_admin.nombre });
    assert.deepEqual(await r.leerArchivo(a, 'docx'), docx);
    assert.deepEqual(await r.leerArchivo(a, 'xlsx'), xlsx);
    assert.equal((await r.porHuella(sha(xlsx))).id, id);
    assert.equal(await r.porHuella(sha(docx)), null);
    await r.cambiarEstado(a, 'anulada');
    const b = (await r.listar()).actas[0];
    assert.equal(b.estado, 'anulada');
    assert.equal(typeof b.estadoEnMs, 'number');
    await assert.rejects(r.cambiarEstado(b, 'anulada'), (e) => /ya está/.test(e.message));
  });

  test('el mismo Excel otra vez: «repetida» (no se guarda dos veces)', async () => {
    const r = repoDe('fa_admin2');
    const docx = archivo(900, 7); const xlsx = archivo(400, 8);
    await r.guardar(previa(docx, xlsx), 'enviada');
    await assert.rejects(r.guardar(previa(archivo(901, 9), xlsx), 'preparada'), (e) => e.codigo === 'repetida');
  });

  test('la vista previa con bloqueos no se guarda; un técnico o un admin sin perfil no pasan (antes de ir a la base)', async () => {
    const p = previa(archivo(900, 10), archivo(400, 11));
    await assert.rejects(repoDe('fa_admin').guardar({ ...p, bloqueos: ['x'] }, 'preparada'), (e) => /no se puede guardar/i.test(e.message));
    await assert.rejects(repoDe('fa_tecnico').listar(), (e) => e.codigo === 'sin_permiso');
    await assert.rejects(repoDe('fa_admin', { legacy: true }).listar(), (e) => e.codigo === 'sin_permiso' && /perfil/.test(e.message));
  });

  test('una negativa de la base (perfil inactivo, aunque la sesión diga admin) se dice como tal', async () => {
    const r = crearRepositorioActas({ sdk: SDK, db: E.db('fa_inact'), sesion: () => ({ user: { uid: 'fa_inact' }, role: 'admin', profile: { nombre: P.fa_inact.nombre, rol: 'admin', activo: true } }) });
    await assert.rejects(r.guardar(previa(archivo(900, 12), archivo(400, 13)), 'preparada'), (e) => e.codigo === 'sin_permiso');
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// EL LOTE MÁXIMO (99 §244, 1.ª revisión): el lote más grande que la página puede escribir —la meta + 4 partes del Word
// + 4 del Excel (TOPES_ACTA.partesPorArchivo)— contra el tope de 20 lecturas de documentos por lote. Hoy lee unos 10
// documentos distintos como mucho (el perfil, la meta y las 8 partes; la cuenta estática por texto, 15, está en
// tests/facturacion_actas_reglas_estatico.test.js). Controles con reglas MUTADAS (lecturas de documentos que no existen,
// así la condición sigue siendo verdadera y solo cuenta el tope): con UNA lectura más por parte (8 documentos más) el
// lote sigue entrando; con TRES (24 más: pasa de 20 se cuente como se cuente lo demás) el emulador lo NIEGA. El acierto
// no es porque el tope no se aplique. (Medido: con DOS más por parte, 16, también entra; el emulador no parece contar
// las lecturas getAfter/existsAfter de documentos del mismo lote. Por eso el control usa tres.)
// ═════════════════════════════════════════════════════════════════════════════
describe('el lote MÁXIMO que arma la página: la meta + 4 partes del Word + 4 del Excel', () => {
  const N = TOPES_ACTA.partesPorArchivo;
  const DOCX_MAX = archivo((N - 1) * PARTE + 4321, 21);
  const XLSX_MAX = archivo((N - 1) * PARTE + 123, 22);
  const ancla = "&& (k == 0 || existsAfter(facActaParteRuta(id, tipo + '-' + string(k - 1))));";
  const sombra = (n) => Array.from({ length: n }, (_, i) => ` && !exists(/databases/$(database)/documents/fa_sombra_${i}/$(p))`).join('');
  const conLecturas = (n) => {
    assert.equal(REGLAS.split(ancla).length, 2, 'el ancla de la parte cambió: ajuste esta prueba');
    return REGLAS.replace(ancla, ancla.slice(0, -1) + sombra(n) + ';');
  };
  const intento = async (reglas, prefijo) => {
    const E = await entorno(reglas, prefijo);
    const id = ID();
    try { await lote(E.db('fa_admin'), id, meta('fa_admin', DOCX_MAX, XLSX_MAX), DOCX_MAX, XLSX_MAX); } catch (e) { return { entra: false, error: String(e.code || e.message) }; }
    return { entra: true, E, id };
  };

  test(`entra con las reglas del repo y se leen las ${2 * N} partes, unidas iguales a los archivos`, async () => {
    assert.equal(N, 4);
    assert.deepEqual([partesDe(DOCX_MAX).length, partesDe(XLSX_MAX).length], [N, N], 'el lote es el máximo');
    const r = await intento(REGLAS);
    assert.ok(r.entra, 'el lote máximo no entró: ' + r.error);
    for (const [t, bytes] of [['docx', DOCX_MAX], ['xlsx', XLSX_MAX]]) {
      const partes = [];
      for (let k = 0; k < N; k++) partes.push((await r.E.leer(`${COL}/${r.id}/partes/${t}-${k}`)).datos.toUint8Array());
      const unidas = new Uint8Array(partes.reduce((n, x) => n + x.length, 0));
      let o = 0; for (const x of partes) { unidas.set(x, o); o += x.length; }
      assert.equal(sha(unidas), sha(bytes), t + ': las partes unidas no son el archivo');
    }
  });
  test('control: con UNA lectura más por parte (8 documentos más) sigue entrando; con TRES (24 más > 20) el emulador lo NIEGA', async () => {
    const una = await intento(conLecturas(1), 'demo-sgm-actas-lote1-');
    assert.ok(una.entra, 'con 8 lecturas más ya no entra: el lote real está más cerca del tope de lo que dice esta prueba (' + una.error + ')');
    const tres = await intento(conLecturas(3), 'demo-sgm-actas-lote3-');
    assert.equal(tres.entra, false, 'con 24 lecturas más el lote debía negarse por el tope de 20');
    assert.match(tres.error, /permission-denied|PERMISSION_DENIED/);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// PRESUPUESTO: Firestore evalúa ≤ 1000 expresiones por documento escrito. Se mide con RELLENO (n términos `1 == 1`),
// como en tests-rules/odt_afinia_cortes.rules.test.js: 1) cuántos caben solos en una regla vacía; 2) con las reglas del
// repo + 30 % de ese relleno al final de facActaMeta y de facActaParte, un acta de forma real (150 equipos, Word de 2
// partes) DEBE entrar; 3) control: con el relleno entero, no entra.
// ═════════════════════════════════════════════════════════════════════════════
describe('presupuesto — un acta de forma real entra dejando ≥ 30 % del tope de 1000 expresiones', () => {
  const U = '1 == 1 && 1 == 1 && 1 == 1 && 1 == 1 && 1 == 1 && 1 == 1 && 1 == 1 && 1 == 1 && 1 == 1 && 1 == 1';
  const FUNCIONES = '    function faPadU() { return ' + U + '; }\n    function faPadV() { return ' + Array(10).fill('faPadU()').join(' && ') + '; }\n';
  const relleno = (n) => [...Array(Math.floor(n / 100)).fill('faPadV()'), ...Array(Math.floor((n % 100) / 10)).fill('faPadU()'), ...Array(n % 10).fill('1 == 1')].join(' && ') || 'true';
  const EQ150 = Array.from({ length: 150 }, (_, i) => ({ matricula: 'MAT-FICTICIA-' + i, ot: String(i), items: Array.from({ length: 6 }, (_, j) => ({ id: j + 1, cantidad: 1, precio: 100 + j })) }));
  async function intento(reglas, { crear } = {}) {
    const E = await entorno(reglas, 'demo-sgm-actas-presupuesto-');
    try {
      const d = E.db('fa_admin');
      if (crear) { const b = writeBatch(d); b.set(doc(d, 'cal', 'x'), { a: 1 }); await b.commit(); return 'entra'; }
      await lote(d, ID(), meta('fa_admin', DOCX, XLSX, { equipos: EQ150 }), DOCX, XLSX);
      return 'entra';
    } catch (e) {
      return /1000 expressions/.test(String(e && e.message)) ? 'tope' : 'niega: ' + String(e && e.message).slice(0, 200);
    }
  }
  const vacia = (n) => "rules_version = '2';\nservice cloud.firestore { match /databases/{database}/documents {\n" + FUNCIONES
    + '    function faPad() { return ' + relleno(n) + '; }\n    match /cal/{id} { allow create: if faPad(); }\n} }';
  function conRelleno(nMeta, nParte) {
    const finMeta = "&& existsAfter(facActaParteRuta(id, 'xlsx-' + string(d.archivos.xlsx.partes - 1)));";
    const finParte = "&& (k == 0 || existsAfter(facActaParteRuta(id, tipo + '-' + string(k - 1))));";
    const ancla = '    function facActaRuta(id)';
    for (const a of [finMeta, finParte, ancla]) assert.equal(REGLAS.split(a).length, 2, 'el ancla «' + a + '» cambió: ajuste esta prueba');
    return REGLAS.replace(finMeta, finMeta.slice(0, -1) + ' && ' + relleno(nMeta) + ';')
      .replace(finParte, finParte.slice(0, -1) + ' && ' + relleno(nParte) + ';')
      .replace(ancla, FUNCIONES + ancla);
  }
  test('calibrado: con ≥ 30 % de relleno en la meta y en cada parte, el lote real entra; con el relleno entero, no', async () => {
    let lo = 50; let hi = 400;
    assert.equal(await intento(vacia(lo), { crear: true }), 'entra');
    assert.equal(await intento(vacia(hi), { crear: true }), 'tope');
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (await intento(vacia(m), { crear: true }) === 'entra') lo = m; else hi = m; }
    const cap = lo;
    const margen = Math.ceil(cap * 0.3);
    assert.equal(await intento(conRelleno(0, 0)), 'entra');
    assert.equal(await intento(conRelleno(margen, 0)), 'entra', 'la meta ya no deja 30 % libre (caben ' + cap + ' términos solos)');
    assert.equal(await intento(conRelleno(0, margen)), 'entra', 'cada parte ya no deja 30 % libre (caben ' + cap + ' términos solos)');
    assert.equal(await intento(conRelleno(margen, margen)), 'entra', 'la regla ya no deja 30 % libre (caben ' + cap + ' términos solos)');
    assert.equal(await intento(conRelleno(cap, 0)), 'tope', 'control: el relleno entero en la meta pasa el tope');
    assert.equal(await intento(conRelleno(0, cap)), 'tope', 'control: el relleno entero en la parte pasa el tope');
  });
});
