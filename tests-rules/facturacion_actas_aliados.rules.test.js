// ══════════════════════════════════════════════════════════════
// Facturación · Actas por mes de los aliados (99 §245, pedido del Ingeniero), reglas en el emulador.
//   · facturacion_actas_aliados/{id}: solo un ADMINISTRADOR CON PERFIL activo la crea y la lee (técnico, AZT —técnico en
//     la lista blanca de firmantes de ODT y lector de indicadores—, visitante, admin inactivo, admin de arranque sin
//     perfil y anónimo, fuera); id = 64 hex (la huella de los datos); forma exacta (20 campos); una de las combinaciones
//     generador|contrato|tipo (COMULSA con su contrato fijo, respuesta 11.1); origen «generar» (Word y Excel, equipos con
//     ítems, solo Preparada, nunca COMULSA) o «subida» (Excel opcional, equipos sin ítems o sin equipos, también Enviada o
//     Aprobada); el mes es el del inicio o el del fin del servicio; nace en el MISMO lote que sus partes.
//   · reemplazaA: '' o el id de un acta del MISMO aliado que pasa a Anulada en el MISMO lote (una que ya estaba anulada
//     no sirve), solo cuando él lo elige (respuesta 11.2): al crear, o UNA vez después ([Anular «X»] del panel).
//   · Nada se reescribe ni se borra: solo cambia el estado (y ese único «reemplaza a»).
//   · La UT por el camino nuevo (data/facturacion_actas_aliados.js: guardarUt) entra con la regla de §244 SIN cambios.
//   · el LOTE MÁXIMO (meta + 4 partes del Word + 4 del Excel + la anulación) entra bajo el tope de 20 lecturas por lote,
//     con su control (con lecturas de más, el emulador lo niega).
//   · PRESUPUESTO: un acta de forma real (150 equipos, Word de 2 partes, Excel y reemplazaA) entra dejando ≥ 30 % del
//     tope de 1000 expresiones en la meta y en cada parte (relleno calibrado), y se MIDE cuánto deja libre.
//   · el INTERRUPTOR de emergencia (preparado, no publicado): con él, «generar» se niega y «subida» entra.
//   · el REPOSITORIO de la página contra el emulador: guardar, anular en el mismo lote, anularAnterior (el botón del
//     panel), leerArchivo con su huella, porId, listarMeses, cruzables y la repetida (mismo id).
// Cada caso en las DOS direcciones (L-73/L-78). Datos INVENTADOS: ningún acta, matrícula, OT, valor ni persona real.
// Proyectos `demo-sgm-aliados-N` propios y uids con prefijo `fal_` (nunca clearFirestore(): el emulador es compartido).
// ══════════════════════════════════════════════════════════════
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import * as SDK from 'firebase/firestore';
import { crearRepositorioAliados } from '../assets/js/data/facturacion_actas_aliados.js';
import { idActaNuevo } from '../assets/js/data/facturacion_actas.js';
import { COMBINACIONES_ACTA, ALIADOS_ACTAS, TOPES_ALIADO, idActaAliado } from '../assets/js/domain/facturacion_actas_aliados.js';

const { doc, setDoc, getDoc, getDocs, deleteDoc, updateDoc, collection, query, limit, writeBatch, serverTimestamp, Timestamp, Bytes } = SDK;
const REGLAS = readFileSync('firestore.rules', 'utf8');
const COL = 'facturacion_actas_aliados';
const PARTE = TOPES_ALIADO.parte;

/* ── personas inventadas ─────────────────────────────────────────────────────── */
const P = {
  fal_admin: { rol: 'admin', nombre: 'Admin Aliados Prueba', email: 'admin.aliados@prueba.test' },
  fal_admin2: { rol: 'admin', nombre: 'Otra Admin Aliados', email: 'admin2.aliados@prueba.test' },
  fal_tecnico: { rol: 'tecnico', nombre: 'Tecnico Aliados Prueba', email: 'tecnico.aliados@prueba.test' },
  fal_azt: { rol: 'tecnico', nombre: 'Azt Aliados Prueba', email: 'azt.aliados@prueba.test' },
  fal_visit: { rol: 'visitante', nombre: 'Visitante Aliados', email: 'visitante.aliados@prueba.test' },
  fal_inact: { rol: 'admin', nombre: 'Admin Inactivo Aliados', email: 'inactivo.aliados@prueba.test', activo: false }
};

const entornos = [];
let nProyecto = 0;
async function entorno(reglas = REGLAS, prefijo = 'demo-sgm-aliados-') {
  const env = await initializeTestEnvironment({ projectId: prefijo + (++nProyecto), firestore: { rules: reglas, host: '127.0.0.1', port: 8080 } });
  await env.withSecurityRulesDisabled(async (c) => {
    const d = c.firestore();
    for (const [uid, p] of Object.entries(P)) await setDoc(doc(d, 'usuarios', uid), { email: p.email, rol: p.rol, activo: p.activo ?? true, nombre: p.nombre });
    await setDoc(doc(d, 'admins', 'fal_arranque'), { email: 'arranque.aliados@prueba.test' });
    await setDoc(doc(d, 'odt_afinia_config', 'firmantes'), { azt: ['fal_azt'], responsable: [] });
    await setDoc(doc(d, 'odt_afinia_config', 'indicadores'), { lectores: ['fal_azt'] });
  });
  entornos.push(env);
  const db = (uid) => (uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore());
  const leer = async (ruta) => { let v; await env.withSecurityRulesDisabled(async (c) => { const s = await getDoc(doc(c.firestore(), ruta)); v = s.exists() ? s.data() : undefined; }); return v; };
  const sembrar = async (ruta, datos) => env.withSecurityRulesDisabled(async (c) => { await setDoc(doc(c.firestore(), ruta), datos); });
  return { env, db, leer, sembrar };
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
const ID = () => sha('fal-acta-' + (++nId));
const arch = (b) => ({ huella: sha(b), bytes: b.length, partes: partesDe(b).length });
const EQUIPOS = [{ matricula: 'MAT-FICTICIA-1', ot: '9', items: [{ id: 1, cantidad: 1, precio: 100 }, { id: 2, cantidad: 1.46, precio: 50.5 }] }, { matricula: 'MAT-FICTICIA-2', ot: 'PENDIENTE', items: [{ id: 1, cantidad: 2, precio: 100 }] }];
/** La meta como la escribe la página (con `extra` se sabotea un campo). xlsx null: sin Excel. */
function meta(uid, docx, xlsx, extra = {}) {
  const quien = { uid, nombre: P[uid] ? P[uid].nombre : '' };
  return {
    v: 2, generador: 'cdm-g1', contrato: '4124000154', tipo: 'ACTA', detalle: 'DETALLE FICTICIO', periodo: '2031-04',
    servicioDesde: '2031-04-01', servicioHasta: '2031-05-15', fechaActa: '2031-05-20', nombre: 'ACTA FICTICIA DE PRUEBA',
    equipos: EQUIPOS, totalCentavos: 35100,
    archivos: xlsx ? { docx: arch(docx), xlsx: arch(xlsx) } : { docx: arch(docx) },
    origen: 'generar', reemplazaA: '', estado: 'preparada', estadoEn: serverTimestamp(), estadoPor: quien, cargadoEn: serverTimestamp(), cargadoPor: quien,
    ...extra
  };
}
/** El lote de la página: la meta, todas las partes y, si `anular`, el paso a Anulada de esa acta. */
function lote(d, id, m, docx, xlsx, { sinMeta = false, quitar = [], cambiar = {}, anular = null, uid = 'fal_admin', extraPartes = [] } = {}) {
  const b = writeBatch(d);
  if (!sinMeta) b.set(doc(d, COL, id), m);
  for (const [tipo, bytes] of [['docx', docx], ['xlsx', xlsx]]) {
    if (!bytes) continue;
    partesDe(bytes).forEach((x, k) => {
      const pid = tipo + '-' + k;
      if (quitar.includes(pid)) return;
      b.set(doc(d, COL, id, 'partes', pid), { k, tipo, datos: Bytes.fromUint8Array(x), ...(cambiar[pid] || {}) });
    });
  }
  for (const [pid, datos] of extraPartes) b.set(doc(d, COL, id, 'partes', pid), datos);
  if (anular) b.update(doc(d, COL, anular), { estado: 'anulada', estadoEn: serverTimestamp(), estadoPor: { uid, nombre: P[uid] ? P[uid].nombre : '' } });
  return b.commit();
}
const DOCX = archivo(PARTE + 1234, 1);      // 2 partes
const XLSX = archivo(5000, 2);              // 1 parte
const negada = (e) => /permission-denied|PERMISSION_DENIED/.test(String((e && (e.code || e.message)) || e));
/** Prueba varios sabotajes: devuelve los que la regla dejó pasar (debe ser []). */
async function pasaron(d, casos, armar) {
  const out = [];
  for (const c of casos) {
    try { await armar(c); out.push(JSON.stringify(c).slice(0, 100)); } catch (e) { assert.ok(negada(e), String(e && e.message)); }
  }
  return out;
}

describe('facturacion_actas_aliados · crear y leer (admin con perfil)', () => {
  let E;
  before(async () => { E = await entorno(); });

  test('crea la meta con todas sus partes en UN lote y la lee (get, list ≤ 200, cada parte por get); NIEGA listar sin limit o con 201', async () => {
    const d = E.db('fal_admin');
    const id = ID();
    await assertSucceeds(lote(d, id, meta('fal_admin', DOCX, XLSX), DOCX, XLSX));
    const m = await E.leer(COL + '/' + id);
    assert.equal(m.estado, 'preparada');
    assert.ok(m.cargadoEn instanceof Timestamp);
    await assertSucceeds(getDoc(doc(d, COL, id)));
    await assertSucceeds(getDocs(query(collection(d, COL), limit(200))));
    for (const p of ['docx-0', 'docx-1', 'xlsx-0']) await assertSucceeds(getDoc(doc(d, COL, id, 'partes', p)));
    await assertFails(getDocs(collection(d, COL)));
    await assertFails(getDocs(query(collection(d, COL), limit(201))));
    await assertFails(getDocs(query(collection(d, COL, id, 'partes'), limit(5))));
  });

  test('ADMITE las 8 combinaciones con origen «subida» y las 7 sin COMULSA con origen «generar»', async () => {
    const d = E.db('fal_admin');
    assert.equal(COMBINACIONES_ACTA.length, 8);
    for (const c of COMBINACIONES_ACTA) {
      const [generador, contrato, tipo] = c.split('|');
      await assertSucceeds(lote(d, ID(), meta('fal_admin', DOCX, XLSX, { generador, contrato, tipo, origen: 'subida' }), DOCX, XLSX));
      if (generador !== 'comulsa') await assertSucceeds(lote(d, ID(), meta('fal_admin', DOCX, XLSX, { generador, contrato, tipo }), DOCX, XLSX));
      else await assertFails(lote(d, ID(), meta('fal_admin', DOCX, XLSX, { generador, contrato, tipo }), DOCX, XLSX));
    }
  });

  test('ADMITE una subida solo con el Word y sin equipos, como Aprobada; un equipo sin ítems en una subida; Enviada en una subida', async () => {
    const d = E.db('fal_admin');
    await assertSucceeds(lote(d, ID(), meta('fal_admin', DOCX, null, { generador: 'comulsa', contrato: '4126000107', origen: 'subida', equipos: [], estado: 'aprobada' }), DOCX, null));
    await assertSucceeds(lote(d, ID(), meta('fal_admin', DOCX, null, { generador: 'applus', contrato: '4124000150', tipo: 'BRIGADA', detalle: 'Ingeniero suministrado', origen: 'subida', equipos: [] }), DOCX, null));
    await assertSucceeds(lote(d, ID(), meta('fal_admin', DOCX, XLSX, { origen: 'subida', equipos: [{ matricula: 'MAT-FICTICIA-9', ot: '', items: [] }], estado: 'enviada' }), DOCX, XLSX));
    // El mes del FIN del servicio también vale (APPLUS Brigada).
    await assertSucceeds(lote(d, ID(), meta('fal_admin', DOCX, XLSX, { generador: 'applus', contrato: '4124000150', tipo: 'BRIGADA', periodo: '2031-05' }), DOCX, XLSX));
  });

  test('NIEGA la meta con otra forma (id, aliado, contrato, tipo, combinación fabricada, origen, mes, fechas, total, textos, quién, cuándo)', async () => {
    const d = E.db('fal_admin');
    const malos = [
      { extra: 1 }, { v: 1 }, { generador: 'aceite-cidet-cdm', contrato: '4125000086', tipo: 'CIDET' }, { generador: 'otro' },
      { generador: 'pls-rco', contrato: '4124000154' }, { tipo: 'PRUEBAS' }, { contrato: 4124000154 },
      { generador: 'applus|4124000150', contrato: 'BRIGADA', tipo: '' }, { generador: 'applus', contrato: '4124000150|BRIGADA', tipo: '' },
      { generador: 'comulsa', contrato: '4126000107' }, { origen: 'otro' },
      { estado: 'enviada' }, { estado: 'aprobada' }, { estado: 'anulada' }, { origen: 'subida', estado: 'anulada' },
      { equipos: [] }, { equipos: [{ matricula: 'MAT-FICTICIA-1', ot: '9', items: [] }] },
      { periodo: '1999-02' }, { periodo: '2031-06' }, { periodo: '2031-4' }, { servicioDesde: '2031-05-16' }, { fechaActa: '20/05/2031' },
      { totalCentavos: 1.5 }, { totalCentavos: -1 }, { totalCentavos: '100' },
      { nombre: '' }, { nombre: 'dos\nlíneas' }, { nombre: 'x'.repeat(201) }, { detalle: 'x'.repeat(121) }, { detalle: 9 },
      { equipos: [{ matricula: '', ot: '9', items: [{ id: 1, cantidad: 1, precio: 1 }] }] },
      { equipos: [{ matricula: 'M', ot: '9', items: [{ id: '1', cantidad: 1, precio: 1 }] }] },
      { equipos: [{ matricula: 'M', ot: '9', items: [{ id: 1.5, cantidad: 1, precio: 1 }] }] },
      { equipos: [{ matricula: 'M', ot: 'x'.repeat(41), items: [{ id: 1, cantidad: 1, precio: 1 }] }] },
      { equipos: [{ matricula: 'M', ot: '9', items: Array.from({ length: 41 }, () => ({ id: 1, cantidad: 1, precio: 1 })) }] },
      { equipos: Array.from({ length: 151 }, (_, i) => ({ matricula: 'M' + i, ot: '9', items: [{ id: 1, cantidad: 1, precio: 1 }] })) },
      { reemplazaA: 'no-es-un-id' }, { reemplazaA: sha('no-existe') },
      { cargadoPor: { uid: 'fal_admin', nombre: 'Otro Nombre' } }, { estadoPor: { uid: 'fal_admin2', nombre: P.fal_admin2.nombre } },
      { cargadoEn: Timestamp.fromMillis(Date.UTC(2031, 0, 1)) }
    ];
    assert.deepEqual(await pasaron(d, malos, (c) => lote(d, ID(), meta('fal_admin', DOCX, XLSX, c), DOCX, XLSX)), [], 'la regla dejó pasar estas formas');
    // Ids que no son 64 hex en minúsculas.
    const idsMalos = ['faActa0001xxxxxxxxxx', ID().toUpperCase(), ID().slice(0, 63), ID() + 'a'];
    assert.deepEqual(await pasaron(d, idsMalos, (id) => lote(d, id, meta('fal_admin', DOCX, XLSX), DOCX, XLSX)), []);
    // «generar» sin Excel.
    await assertFails(lote(d, ID(), meta('fal_admin', DOCX, null), DOCX, null));
    // Control: 150 equipos (el tope) y 40 ítems sí entran.
    await assertSucceeds(lote(d, ID(), meta('fal_admin', DOCX, XLSX, { equipos: Array.from({ length: 150 }, (_, i) => ({ matricula: 'M' + i, ot: '9', items: Array.from({ length: 40 }, () => ({ id: 1, cantidad: 1, precio: 1 })) })) }), DOCX, XLSX));
  });

  test('NIEGA partes sin su meta, una meta sin todas sus partes, la parte xlsx-0 si la meta no trae Excel, y partes de otra forma', async () => {
    const d = E.db('fal_admin');
    await assertFails(lote(d, ID(), null, DOCX, XLSX, { sinMeta: true }));
    for (const q of ['docx-1', 'xlsx-0', 'docx-0']) await assertFails(lote(d, ID(), meta('fal_admin', DOCX, XLSX), DOCX, XLSX, { quitar: [q] }));
    // Sin Excel en la meta (subida): una parte xlsx-0 de más se niega; sin ella entra.
    const sub = { origen: 'subida' };
    await assertFails(lote(d, ID(), meta('fal_admin', DOCX, null, sub), DOCX, null, { extraPartes: [['xlsx-0', { k: 0, tipo: 'xlsx', datos: Bytes.fromUint8Array(XLSX) }]] }));
    await assertSucceeds(lote(d, ID(), meta('fal_admin', DOCX, null, sub), DOCX, null));
    // Una parte de más (docx-2) que la meta no anuncia.
    await assertFails(lote(d, ID(), meta('fal_admin', DOCX, XLSX), DOCX, XLSX, { extraPartes: [['docx-2', { k: 2, tipo: 'docx', datos: Bytes.fromUint8Array(XLSX) }]] }));
    const sinFirma = archivo(5000, 3); sinFirma[0] = 0x25;
    await assertFails(lote(d, ID(), meta('fal_admin', DOCX, sinFirma), DOCX, sinFirma));
    await assertFails(lote(d, ID(), meta('fal_admin', DOCX, XLSX), DOCX, XLSX, { cambiar: { 'docx-0': { datos: Bytes.fromUint8Array(DOCX.subarray(0, PARTE - 1)) } } }));
    await assertFails(lote(d, ID(), meta('fal_admin', DOCX, XLSX), DOCX, XLSX, { cambiar: { 'xlsx-0': { tipo: 'docx' } } }));
    await assertFails(lote(d, ID(), meta('fal_admin', DOCX, XLSX), DOCX, XLSX, { cambiar: { 'docx-1': { k: 0 } } }));
    await assertFails(lote(d, ID(), meta('fal_admin', DOCX, XLSX), DOCX, XLSX, { cambiar: { 'xlsx-0': { extra: true } } }));
  });

  test('el mismo id dos veces: la base NIEGA la copia (aunque los datos sean iguales)', async () => {
    const d = E.db('fal_admin');
    const id = ID();
    await assertSucceeds(lote(d, id, meta('fal_admin', DOCX, XLSX), DOCX, XLSX));
    await assertFails(lote(d, id, meta('fal_admin', DOCX, XLSX), DOCX, XLSX));
    await assertFails(setDoc(doc(d, COL, id), meta('fal_admin', DOCX, XLSX)));
  });
});

describe('facturacion_actas_aliados · reemplazar (solo si él lo elige) y cambiar el estado', () => {
  let E;
  before(async () => { E = await entorno(); });
  const cambio = (uid, estado, extra = {}) => ({ estado, estadoEn: serverTimestamp(), estadoPor: { uid, nombre: P[uid].nombre }, ...extra });

  test('ADMITE el lote «crear + anular la reemplazada» con reemplazaA; NIEGA reemplazaA si la otra no queda anulada en el lote', async () => {
    const d = E.db('fal_admin');
    const vieja = ID(); const nueva = ID(); const otra = ID();
    await assertSucceeds(lote(d, vieja, meta('fal_admin', DOCX, XLSX), DOCX, XLSX));
    // Sin anularla en el mismo lote: se niega.
    await assertFails(lote(d, otra, meta('fal_admin', DOCX, XLSX, { reemplazaA: vieja }), DOCX, XLSX));
    // Anulando OTRA (no la que dice reemplazaA): se niega.
    const tercera = ID();
    await assertSucceeds(lote(d, tercera, meta('fal_admin', DOCX, XLSX), DOCX, XLSX));
    await assertFails(lote(d, otra, meta('fal_admin', DOCX, XLSX, { reemplazaA: vieja }), DOCX, XLSX, { anular: tercera }));
    // Con la anulación en el mismo lote: entra.
    await assertSucceeds(lote(d, nueva, meta('fal_admin', DOCX, XLSX, { reemplazaA: vieja }), DOCX, XLSX, { anular: vieja }));
    assert.equal((await E.leer(COL + '/' + vieja)).estado, 'anulada');
    assert.equal((await E.leer(COL + '/' + nueva)).reemplazaA, vieja);
    // Volver atrás: 2 cambios de estado en un lote (la vieja vuelve a Preparada, la nueva pasa a Anulada).
    const b = writeBatch(d);
    b.update(doc(d, COL, vieja), cambio('fal_admin', 'preparada'));
    b.update(doc(d, COL, nueva), cambio('fal_admin', 'anulada'));
    await assertSucceeds(b.commit());
    assert.deepEqual([(await E.leer(COL + '/' + vieja)).estado, (await E.leer(COL + '/' + nueva)).estado], ['preparada', 'anulada']);
  });

  test('1.ª revisión: NIEGA reemplazaA a una que YA estaba Anulada (sin anularla en el lote) y a una de OTRO aliado; equipos e items deben ser LISTAS', async () => {
    const d = E.db('fal_admin');
    const yaAnulada = ID();
    await assertSucceeds(lote(d, yaAnulada, meta('fal_admin', DOCX, XLSX), DOCX, XLSX));
    await assertSucceeds(updateDoc(doc(d, COL, yaAnulada), cambio('fal_admin', 'anulada')));
    await assertFails(lote(d, ID(), meta('fal_admin', DOCX, XLSX, { reemplazaA: yaAnulada }), DOCX, XLSX));
    // De OTRO aliado (Moto), aunque se anule en el mismo lote: se niega. Control: del mismo aliado, entra.
    const deMoto = ID(); const mia = ID();
    await assertSucceeds(lote(d, deMoto, meta('fal_admin', DOCX, XLSX, { generador: 'moto', contrato: '4125000067' }), DOCX, XLSX));
    await assertSucceeds(lote(d, mia, meta('fal_admin', DOCX, XLSX), DOCX, XLSX));
    await assertFails(lote(d, ID(), meta('fal_admin', DOCX, XLSX, { reemplazaA: deMoto }), DOCX, XLSX, { anular: deMoto }));
    await assertSucceeds(lote(d, ID(), meta('fal_admin', DOCX, XLSX, { reemplazaA: mia }), DOCX, XLSX, { anular: mia }));
    // Formas falsas: un mapa o un texto en lugar de la lista de equipos o de ítems.
    const sub = { origen: 'subida' };
    const malos = [{ ...sub, equipos: {} }, { ...sub, equipos: '' }, { ...sub, equipos: [{ matricula: 'MAT-FICTICIA-1', ot: '', items: '' }] },
      { ...sub, equipos: [{ matricula: 'MAT-FICTICIA-1', ot: '', items: {} }] }];
    assert.deepEqual(await pasaron(d, malos, (c) => lote(d, ID(), meta('fal_admin', DOCX, XLSX, c), DOCX, XLSX)), []);
  });

  test('[Anular «X»] del panel (respuesta 11.2): ADMITE, UNA vez, «reemplaza a» de \'\' a X en el lote que anula X; NIEGA el resto', async () => {
    const d = E.db('fal_admin');
    const crear = async (extra = {}) => { const id = ID(); await assertSucceeds(lote(d, id, meta('fal_admin', DOCX, XLSX, extra), DOCX, XLSX)); return id; };
    const enlace = (nueva, anterior, { anular = anterior, extraNueva = {}, uid = 'fal_admin' } = {}) => {
      const f = uid === 'fal_admin' ? d : E.db(uid);
      const b = writeBatch(f);
      if (anular) b.update(doc(f, COL, anular), cambio(uid, 'anulada'));
      b.update(doc(f, COL, nueva), { reemplazaA: anterior, ...extraNueva });
      return b.commit();
    };
    const nueva = await crear(); const x = await crear(); const y = await crear();
    // Sin anular X en el mismo lote: no. Apuntando a sí misma: no. Junto con otro cambio: no. Un técnico: no.
    await assertFails(enlace(nueva, x, { anular: null }));
    await assertFails(enlace(nueva, nueva, { anular: null }));
    await assertFails(enlace(nueva, x, { extraNueva: { totalCentavos: 1 } }));
    await assertFails(enlace(nueva, x, { uid: 'fal_tecnico' }));
    // Anulando OTRA (Y) y apuntando a X: no.
    await assertFails(enlace(nueva, x, { anular: y }));
    // De OTRO aliado: no.
    const deMoto = await crear({ generador: 'moto', contrato: '4125000067' });
    await assertFails(enlace(nueva, deMoto));
    // Control: X se anula y la nueva queda con «reemplaza a» = X, en UN lote.
    await assertSucceeds(enlace(nueva, x));
    assert.equal((await E.leer(COL + '/' + x)).estado, 'anulada');
    assert.equal((await E.leer(COL + '/' + nueva)).reemplazaA, x);
    // UNA sola vez: ni cambiarlo a Y (anulándola en el lote) ni volverlo a ''.
    await assertFails(enlace(nueva, y));
    await assertFails(updateDoc(doc(d, COL, nueva), { reemplazaA: '' }));
    assert.equal((await E.leer(COL + '/' + y)).estado, 'preparada');
    // Una que ya estaba anulada antes (sin anularla en este lote): no.
    const otra = await crear(); const vieja = await crear();
    await assertSucceeds(updateDoc(doc(d, COL, vieja), cambio('fal_admin', 'anulada')));
    await assertFails(enlace(otra, vieja, { anular: null }));
  });

  test('cambia el estado (otro admin) y vuelve; NIEGA el mismo estado, uno fuera de la lista, otra clave, la hora o quién falsos, borrar', async () => {
    const id = ID();
    await assertSucceeds(lote(E.db('fal_admin'), id, meta('fal_admin', DOCX, XLSX), DOCX, XLSX));
    await assertSucceeds(updateDoc(doc(E.db('fal_admin2'), COL, id), cambio('fal_admin2', 'enviada')));
    const d = E.db('fal_admin');
    await assertFails(updateDoc(doc(d, COL, id), cambio('fal_admin', 'enviada')));
    await assertFails(updateDoc(doc(d, COL, id), cambio('fal_admin', 'pagada')));
    await assertFails(updateDoc(doc(d, COL, id), { totalCentavos: 1 }));
    await assertFails(updateDoc(doc(d, COL, id), cambio('fal_admin', 'preparada', { totalCentavos: 1 })));
    await assertFails(updateDoc(doc(d, COL, id), cambio('fal_admin', 'preparada', { reemplazaA: ID() })));
    await assertFails(updateDoc(doc(d, COL, id), cambio('fal_admin', 'preparada', { estadoEn: Timestamp.fromMillis(Date.UTC(2031, 0, 1)) })));
    await assertFails(updateDoc(doc(d, COL, id), cambio('fal_admin', 'preparada', { estadoPor: { uid: 'fal_admin', nombre: 'Otro' } })));
    await assertFails(deleteDoc(doc(d, COL, id)));
    await assertFails(deleteDoc(doc(d, COL, id, 'partes', 'docx-0')));
    await assertFails(setDoc(doc(d, COL, id, 'partes', 'xlsx-0'), { k: 0, tipo: 'xlsx', datos: Bytes.fromUint8Array(XLSX) }));
    await assertFails(updateDoc(doc(d, COL, id, 'partes', 'xlsx-0'), { k: 0 }));
    await assertSucceeds(updateDoc(doc(d, COL, id), cambio('fal_admin', 'anulada')));
    await assertSucceeds(updateDoc(doc(d, COL, id), cambio('fal_admin', 'aprobada')));
    assert.ok(await E.leer(COL + '/' + id + '/partes/docx-0'));
  });
});

describe('facturacion_actas_aliados · quién puede', () => {
  let E; let id;
  before(async () => {
    E = await entorno();
    id = ID();
    await assertSucceeds(lote(E.db('fal_admin'), id, meta('fal_admin', DOCX, XLSX), DOCX, XLSX));
  });
  for (const uid of ['fal_tecnico', 'fal_azt', 'fal_visit', 'fal_inact', 'fal_arranque', null]) {
    test(`NIEGA leer, listar, crear, cambiar el estado, borrar y las partes a ${uid || 'anónimo'}`, async () => {
      const d = E.db(uid);
      await assertFails(getDoc(doc(d, COL, id)));
      await assertFails(getDocs(query(collection(d, COL), limit(10))));
      await assertFails(getDoc(doc(d, COL, id, 'partes', 'docx-0')));
      await assertFails(lote(d, ID(), meta(uid || 'x', DOCX, XLSX), DOCX, XLSX));
      await assertFails(lote(d, ID(), meta(uid || 'x', DOCX, XLSX, { origen: 'subida' }), DOCX, XLSX));
      await assertFails(updateDoc(doc(d, COL, id), { estado: 'anulada', estadoEn: serverTimestamp(), estadoPor: { uid: uid || 'x', nombre: P[uid] ? P[uid].nombre : '' } }));
      await assertFails(deleteDoc(doc(d, COL, id)));
    });
  }
  test('control: el admin con perfil sí', async () => {
    await assertSucceeds(getDoc(doc(E.db('fal_admin'), COL, id)));
    await assertSucceeds(getDoc(doc(E.db('fal_admin2'), COL, id, 'partes', 'xlsx-0')));
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// EL INTERRUPTOR DE EMERGENCIA (99 §245, preparado y probado, NO publicado): una línea en `allow create` corta la captura
// de los aliados al instante (`firebase deploy --only firestore:rules`), aunque haya generadores abiertos con el código
// viejo; la subida a mano sigue.
// ═════════════════════════════════════════════════════════════════════════════
describe('el interruptor de emergencia (la regla con el parche)', () => {
  test('con el parche, «generar» se niega y «subida» entra; sin él, los dos entran', async () => {
    const ancla = '      allow create: if facAdmin() && facAliMeta(id);';
    assert.equal(REGLAS.split(ancla).length, 2, 'el ancla del interruptor cambió: ajuste esta prueba');
    const parche = REGLAS.replace(ancla, ancla.slice(0, -1) + " && request.resource.data.origen != 'generar';");
    const E = await entorno(parche, 'demo-sgm-aliados-interruptor-');
    const d = E.db('fal_admin');
    await assertFails(lote(d, ID(), meta('fal_admin', DOCX, XLSX), DOCX, XLSX));
    await assertSucceeds(lote(d, ID(), meta('fal_admin', DOCX, XLSX, { origen: 'subida' }), DOCX, XLSX));
    const S = await entorno();
    await assertSucceeds(lote(S.db('fal_admin'), ID(), meta('fal_admin', DOCX, XLSX), DOCX, XLSX));
  });
});

describe('facturacion_actas_aliados · el repositorio de la página contra el emulador', () => {
  let E;
  before(async () => { E = await entorno(); });
  const sesionDe = (uid, extra = {}) => () => ({ user: { uid }, role: P[uid].rol, profile: { nombre: P[uid].nombre, rol: P[uid].rol, activo: true, ...extra } });
  const repoDe = (uid, extra) => crearRepositorioAliados({ sdk: SDK, db: E.db(uid), sesion: sesionDe(uid, extra) });
  const datos = (extra = {}) => ({
    generador: 'tys-g2', tipo: 'ACTA', detalle: 'DETALLE FICTICIO', periodo: '2031-07', servicioDesde: '2031-07-01', servicioHasta: '2031-07-09',
    fechaActa: '2031-07-10', nombre: 'Acta_FICTICIA_2031-07', equipos: EQUIPOS, totalCentavos: 35100, ...extra
  });

  test('guardar (generar), porId, listarMeses, cruzables, leerArchivo (unido y comprobado) y la repetida (mismo id)', async () => {
    const r = repoDe('fal_admin');
    const docx = archivo(2 * PARTE + 77, 5); const xlsx = archivo(321, 6);
    const dd = datos();
    const id = await idActaAliado(dd);
    assert.equal(await r.guardar({ id, datos: dd, archivos: { docx, xlsx }, estado: 'preparada', origen: 'generar' }), id);
    const a = await r.porId(id);
    assert.equal(a.id, id);
    assert.equal(a.archivos.docx.partes, 3);
    assert.equal(a.origen, 'generar');
    assert.equal(a.etiqueta, 'TYS G2');
    assert.equal(typeof a.cargadoEnMs, 'number');
    assert.deepEqual(a.cargadoPor, { uid: 'fal_admin', nombre: P.fal_admin.nombre });
    assert.deepEqual(await r.leerArchivo(a, 'docx'), docx);
    assert.deepEqual(await r.leerArchivo(a, 'xlsx'), xlsx);
    assert.equal(await r.porId(sha('otra')), null);
    assert.deepEqual((await r.listarMeses({ desde: '2031-07', hasta: '2031-07' })).actas.map((x) => x.id), [id]);
    assert.deepEqual((await r.listarMeses({ desde: '2031-08', hasta: '2031-12' })).actas, []);
    assert.deepEqual((await r.cruzables({ generador: 'tys-g2', periodo: '2031-09' })).map((x) => x.id), [id], 'P−3…P+3');
    assert.deepEqual(await r.cruzables({ generador: 'tys-g3', periodo: '2031-07' }), [], 'solo el mismo aliado');
    // Volver a generar sin cambios: el MISMO id → «ya estaba guardada», nada nuevo.
    await assert.rejects(r.guardar({ id: await idActaAliado(datos()), datos: datos(), archivos: { docx: archivo(900, 7), xlsx }, estado: 'preparada', origen: 'generar' }), (e) => e.codigo === 'repetida');
    assert.equal((await r.listarMeses({ desde: '2031-07', hasta: '2031-07' })).actas.length, 1);
  });

  test('guardar anulando la anterior EN EL MISMO LOTE (él lo eligió) y anularAnterior (el botón del panel, respuesta 11.2)', async () => {
    const r = repoDe('fal_admin');
    const xlsx = archivo(400, 8);
    const d1 = datos({ periodo: '2031-10', servicioDesde: '2031-10-01', servicioHasta: '2031-10-05' });
    const id1 = await idActaAliado(d1);
    await r.guardar({ id: id1, datos: d1, archivos: { docx: archivo(900, 9), xlsx }, estado: 'preparada', origen: 'generar' });
    const vieja = await r.porId(id1);
    const d2 = { ...d1, totalCentavos: 35200 };
    const id2 = await idActaAliado(d2);
    assert.notEqual(id1, id2);
    await r.guardar({ id: id2, datos: d2, archivos: { docx: archivo(901, 10), xlsx }, estado: 'preparada', origen: 'generar', anular: vieja });
    assert.equal((await r.porId(id1)).estado, 'anulada');
    const nueva = await r.porId(id2);
    assert.equal(nueva.reemplazaA, id1);
    await r.cambiarEstado(await r.porId(id1), 'preparada');
    await r.cambiarEstado(nueva, 'anulada');
    assert.deepEqual([(await r.porId(id1)).estado, (await r.porId(id2)).estado], ['preparada', 'anulada']);
    // [Anular «X»] del panel: una nueva guardada SIN anular nada; después, X a Anulada y la nueva con «reemplaza a» = X.
    const d4 = { ...d1, totalCentavos: 35400 }; const id4 = await idActaAliado(d4);
    await r.guardar({ id: id4, datos: d4, archivos: { docx: archivo(903, 16), xlsx }, estado: 'preparada', origen: 'generar' });
    assert.deepEqual(await r.anularAnterior({ nueva: { id: id4, generador: 'tys-g2' }, anterior: await r.porId(id1) }), { enlazada: true });
    assert.equal((await r.porId(id1)).estado, 'anulada');
    assert.equal((await r.porId(id4)).reemplazaA, id1);
    // Una segunda anterior (caso D): solo se anula; el «reemplaza a» ya quedó (la regla lo deja llenar UNA vez).
    const d5 = { ...d1, totalCentavos: 35500 }; const id5 = await idActaAliado(d5);
    await r.guardar({ id: id5, datos: d5, archivos: { docx: archivo(904, 17), xlsx }, estado: 'preparada', origen: 'generar' });
    assert.deepEqual(await r.anularAnterior({ nueva: { id: id4, generador: 'tys-g2' }, anterior: await r.porId(id5) }), { enlazada: false });
    assert.equal((await r.porId(id5)).estado, 'anulada');
    assert.equal((await r.porId(id4)).reemplazaA, id1);
    await r.cambiarEstado(await r.porId(id1), 'preparada');
    await assert.rejects(r.anularAnterior({ nueva: { id: id4, generador: 'moto' }, anterior: await r.porId(id1) }), /mismo aliado/);
    await assert.rejects(r.anularAnterior({ nueva: { id: id4, generador: 'tys-g2' }, anterior: await r.porId(id5) }), /ya está/);
    // No se anula un acta de OTRO aliado, ni una ya anulada (antes de ir a la base).
    const d3 = { ...d1, totalCentavos: 35300 };
    await assert.rejects(r.guardar({ id: await idActaAliado(d3), datos: d3, archivos: { docx: archivo(902, 11), xlsx }, estado: 'preparada', origen: 'generar', anular: { ...vieja, generador: 'moto' } }), /mismo aliado/);
    await assert.rejects(r.guardar({ id: await idActaAliado(d3), datos: d3, archivos: { docx: archivo(902, 11), xlsx }, estado: 'preparada', origen: 'generar', anular: await r.porId(id2) }), /ya está Anulada/);
    await r.cambiarEstado(await r.porId(id1), 'enviada');
    assert.equal((await r.porId(id1)).estado, 'enviada');
  });

  test('subida a mano solo con el Word (COMULSA, sin equipos, Aprobada): el id lleva la huella del Word; la misma subida otra vez es «repetida»', async () => {
    const r = repoDe('fal_admin2');
    const docx = archivo(700, 12);
    const dd = { generador: 'comulsa', tipo: 'ACTA', detalle: '', periodo: '2031-08', servicioDesde: '2031-08-01', servicioHasta: '2031-08-31', fechaActa: '2031-09-02', nombre: 'ACTA FICTICIA COMULSA', equipos: [], totalCentavos: 123400 };
    const id = await idActaAliado(dd, sha(docx));
    assert.notEqual(id, await idActaAliado(dd));
    await r.guardar({ id, datos: dd, archivos: { docx }, estado: 'aprobada', origen: 'subida' });
    const a = await r.porId(id);
    assert.equal(a.archivos.xlsx, undefined);
    assert.equal(a.contrato, '4126000107');
    await assert.rejects(r.leerArchivo(a, 'xlsx'), /no trae ese archivo/);
    await assert.rejects(r.guardar({ id, datos: dd, archivos: { docx }, estado: 'aprobada', origen: 'subida' }), (e) => e.codigo === 'repetida');
    // COMULSA no se «genera».
    await assert.rejects(r.guardar({ id: await idActaAliado(dd, 'x'), datos: dd, archivos: { docx, xlsx: archivo(300, 13) }, estado: 'preparada', origen: 'generar' }), /solo se suben a mano|no se puede guardar/);
  });

  test('un técnico o un admin sin perfil no pasan (antes de ir a la base); una negativa de la base se dice como tal', async () => {
    await assert.rejects(repoDe('fal_tecnico').porId(sha('x')), (e) => e.codigo === 'sin_permiso');
    await assert.rejects(repoDe('fal_admin', { legacy: true }).listarMeses({ desde: '2031-01', hasta: '2031-12' }), (e) => e.codigo === 'sin_permiso' && /perfil/.test(e.message));
    const r = crearRepositorioAliados({ sdk: SDK, db: E.db('fal_inact'), sesion: () => ({ user: { uid: 'fal_inact' }, role: 'admin', profile: { nombre: P.fal_inact.nombre, rol: 'admin', activo: true } }) });
    const dd = datos({ totalCentavos: 1 });
    await assert.rejects(r.guardar({ id: await idActaAliado(dd), datos: dd, archivos: { docx: archivo(900, 14), xlsx: archivo(400, 15) }, estado: 'preparada', origen: 'generar' }), (e) => e.codigo === 'sin_permiso');
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// LA UT POR EL CAMINO NUEVO (99 §245, 2.1): la captura guarda la UT en facturacion_actas con la forma v1 de §244
// (documentoActa), el id fijado una vez por acta y, si él lo elige, la anulación de la anterior en el MISMO lote. La
// regla de §244 NO cambia: este lote debe entrar tal cual, también el más grande (4 + 4 partes + la anulación).
// ═════════════════════════════════════════════════════════════════════════════
describe('la UT por el camino nuevo (guardarUt) entra con la regla de §244 sin cambios', () => {
  test('el lote v1 MÁXIMO más la anulación de la anterior entra; el mismo id o el mismo Excel otra vez es «repetida»', async () => {
    const E = await entorno(REGLAS, 'demo-sgm-aliados-ut-');
    const r = crearRepositorioAliados({ sdk: SDK, db: E.db('fal_admin'), sesion: () => ({ user: { uid: 'fal_admin' }, role: 'admin', profile: { nombre: P.fal_admin.nombre, rol: 'admin', activo: true } }) });
    const N = TOPES_ALIADO.partesPorArchivo;
    const previa = (docx, xlsx) => ({
      clave: 'X', nombre: 'ACTA FICTICIA UT', avisos: [], bloqueos: [], huellaXlsx: sha(xlsx),
      docx: { nombre: 'a.docx', bytes: docx, tamano: docx.length, huella: sha(docx), partes: partesDe(docx).length },
      xlsx: { nombre: 'a.xlsx', bytes: xlsx, tamano: xlsx.length, huella: sha(xlsx), partes: partesDe(xlsx).length },
      datos: { nombre: 'ACTA FICTICIA UT', tipo: 'CDM', departamento: 'DEPTO FICTICIO', zona: '', periodo: '2031-05', servicioDesde: '2031-05-01', servicioHasta: '2031-05-09', fechaActa: '2031-05-10', equipos: EQUIPOS.map((e) => ({ ...e, items: e.items.map((i) => ({ ...i, cantidad: Math.round(i.cantidad) })) })), total: 351 }
    });
    const id1 = idActaNuevo();
    await r.guardarUt({ id: id1, previa: previa(archivo(900, 31), archivo(400, 32)), estado: 'preparada' });
    const vieja = { ...(await E.leer('facturacion_actas/' + id1)), id: id1, generador: 'aceite-cidet-cdm', coleccion: 'ut' };
    assert.equal(vieja.estado, 'preparada');
    const DMAX = archivo((N - 1) * PARTE + 4321, 33); const XMAX = archivo((N - 1) * PARTE + 123, 34);
    const id2 = idActaNuevo();
    assert.equal(await r.guardarUt({ id: id2, previa: previa(DMAX, XMAX), estado: 'preparada', anular: vieja }), id2);
    assert.equal((await E.leer('facturacion_actas/' + id1)).estado, 'anulada');
    assert.equal((await E.leer('facturacion_actas/' + id2)).archivos.docx.partes, N);
    assert.equal(await r.existeUt(id2), true);
    assert.equal(await r.existeUt(idActaNuevo()), false);
    const a = { ...(await E.leer('facturacion_actas/' + id2)), id: id2, coleccion: 'ut' };
    assert.equal(sha(await r.leerArchivo(a, 'docx')), sha(DMAX));
    // Reintentar con el MISMO id, o el mismo Excel con otro id: no se guarda dos veces.
    await assert.rejects(r.guardarUt({ id: id2, previa: previa(DMAX, XMAX), estado: 'preparada' }), (e) => e.codigo === 'repetida');
    await assert.rejects(r.guardarUt({ id: idActaNuevo(), previa: previa(archivo(800, 35), XMAX), estado: 'preparada' }), (e) => e.codigo === 'repetida');
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// EL LOTE MÁXIMO (99 §245): la meta + 4 partes del Word + 4 del Excel + el paso a Anulada de la que reemplaza, contra el
// tope de 20 lecturas de documentos por lote (la cuenta estática por texto, 16, está en
// tests/facturacion_actas_aliados_estatico.test.js). Controles con reglas MUTADAS (lecturas de documentos que no existen,
// así la condición sigue verdadera y solo cuenta el tope), como en §244: con UNA lectura más por parte (8 documentos más)
// sigue entrando; con TRES (24 más) el emulador lo NIEGA. El acierto no es porque el tope no se aplique.
// ═════════════════════════════════════════════════════════════════════════════
describe('el lote MÁXIMO que arma la página: la meta + 4 partes del Word + 4 del Excel + la anulación', () => {
  const N = TOPES_ALIADO.partesPorArchivo;
  const DOCX_MAX = archivo((N - 1) * PARTE + 4321, 21);
  const XLSX_MAX = archivo((N - 1) * PARTE + 123, 22);
  const ancla = "&& (k == 0 || existsAfter(facAliParteRuta(id, tipo + '-' + string(k - 1))));";
  const sombra = (n) => Array.from({ length: n }, (_, i) => ` && !exists(/databases/$(database)/documents/fal_sombra_${i}/$(p))`).join('');
  const conLecturas = (n) => {
    assert.equal(REGLAS.split(ancla).length, 2, 'el ancla de la parte cambió: ajuste esta prueba');
    return REGLAS.replace(ancla, ancla.slice(0, -1) + sombra(n) + ';');
  };
  const intento = async (reglas, prefijo) => {
    const E = await entorno(reglas, prefijo);
    const vieja = ID(); const id = ID();
    await E.sembrar(COL + '/' + vieja, { ...meta('fal_admin', DOCX, XLSX), estadoEn: Timestamp.now(), cargadoEn: Timestamp.now() });
    try {
      await lote(E.db('fal_admin'), id, meta('fal_admin', DOCX_MAX, XLSX_MAX, { reemplazaA: vieja }), DOCX_MAX, XLSX_MAX, { anular: vieja });
    } catch (e) { return { entra: false, error: String(e.code || e.message) }; }
    return { entra: true, E, id };
  };

  test(`entra con las reglas del repo y se leen las ${2 * N} partes, unidas iguales a los archivos`, async () => {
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
    const una = await intento(conLecturas(1), 'demo-sgm-aliados-lote1-');
    assert.ok(una.entra, 'con 8 lecturas más ya no entra: el lote real está más cerca del tope de lo que dice esta prueba (' + una.error + ')');
    const tres = await intento(conLecturas(3), 'demo-sgm-aliados-lote3-');
    assert.equal(tres.entra, false, 'con 24 lecturas más el lote debía negarse por el tope de 20');
    assert.match(tres.error, /permission-denied|PERMISSION_DENIED/);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// PRESUPUESTO: Firestore evalúa ≤ 1000 expresiones por documento escrito. Se mide con RELLENO (n términos `1 == 1`),
// como en tests-rules/facturacion_actas.rules.test.js: 1) cuántos caben solos en una regla vacía (cap); 2) con las
// reglas del repo + 30 % de ese relleno al final de facAliMeta y de facAliParte, un acta de forma real en el PEOR caso
// (150 equipos con 6 ítems, Word de 2 partes, Excel y reemplazaA con su anulación) DEBE entrar; 3) control: con el
// relleno entero, no entra. Además se MIDE (búsqueda binaria) cuánto relleno cabe de verdad en la meta y en una parte.
// ═════════════════════════════════════════════════════════════════════════════
describe('presupuesto — un acta de forma real entra dejando ≥ 30 % del tope de 1000 expresiones', () => {
  const U = '1 == 1 && 1 == 1 && 1 == 1 && 1 == 1 && 1 == 1 && 1 == 1 && 1 == 1 && 1 == 1 && 1 == 1 && 1 == 1';
  const FUNCIONES = '    function falPadU() { return ' + U + '; }\n    function falPadV() { return ' + Array(10).fill('falPadU()').join(' && ') + '; }\n';
  const relleno = (n) => [...Array(Math.floor(n / 100)).fill('falPadV()'), ...Array(Math.floor((n % 100) / 10)).fill('falPadU()'), ...Array(n % 10).fill('1 == 1')].join(' && ') || 'true';
  const EQ150 = Array.from({ length: 150 }, (_, i) => ({ matricula: 'MAT-FICTICIA-' + i, ot: String(i), items: Array.from({ length: 6 }, (_, j) => ({ id: j + 1, cantidad: 1, precio: 100 + j })) }));
  /** Los dos peores casos: generada (Preparada) y subida como Aprobada (la última de su lista de 3 estados). */
  const CASOS = { generar: {}, subida: { origen: 'subida', estado: 'aprobada' } };
  async function intento(reglas, { crear, caso = 'generar' } = {}) {
    const E = await entorno(reglas, 'demo-sgm-aliados-presupuesto-');
    try {
      const d = E.db('fal_admin');
      if (crear) { const b = writeBatch(d); b.set(doc(d, 'cal', 'x'), { a: 1 }); await b.commit(); return 'entra'; }
      const vieja = ID();
      await E.sembrar(COL + '/' + vieja, { ...meta('fal_admin', DOCX, XLSX), estadoEn: Timestamp.now(), cargadoEn: Timestamp.now() });
      await lote(d, ID(), meta('fal_admin', DOCX, XLSX, { equipos: EQ150, reemplazaA: vieja, ...CASOS[caso] }), DOCX, XLSX, { anular: vieja });
      return 'entra';
    } catch (e) {
      return /1000 expressions/.test(String(e && e.message)) ? 'tope' : 'niega: ' + String(e && e.message).slice(0, 200);
    }
  }
  const vacia = (n) => "rules_version = '2';\nservice cloud.firestore { match /databases/{database}/documents {\n" + FUNCIONES
    + '    function falPad() { return ' + relleno(n) + '; }\n    match /cal/{id} { allow create: if falPad(); }\n} }';
  const finMeta = '&& facAliAnuladaAqui(getAfter(facAliRuta(d.reemplazaA)).data, d.generador)));';
  const finParte = "&& (k == 0 || existsAfter(facAliParteRuta(id, tipo + '-' + string(k - 1))));";
  const anclaFn = '    function facAliRuta(id)';
  function conRelleno(nMeta, nParte) {
    for (const a of [finMeta, finParte, anclaFn]) assert.equal(REGLAS.split(a).length, 2, 'el ancla «' + a + '» cambió: ajuste esta prueba');
    return REGLAS.replace(finMeta, finMeta.slice(0, -1) + ' && ' + relleno(nMeta) + ';')
      .replace(finParte, finParte.slice(0, -1) + ' && ' + relleno(nParte) + ';')
      .replace(anclaFn, FUNCIONES + anclaFn);
  }
  /** El mayor n con el que `prueba(n)` da 'entra' (búsqueda binaria entre lo y hi). */
  async function mayor(prueba, lo, hi) {
    assert.equal(await prueba(lo), 'entra');
    assert.equal(await prueba(hi), 'tope');
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (await prueba(m) === 'entra') lo = m; else hi = m; }
    return lo;
  }

  test('calibrado y MEDIDO: con ≥ 30 % de relleno en la meta y en cada parte, el lote real entra; con el relleno entero, no', async (t) => {
    const cap = await mayor((n) => intento(vacia(n), { crear: true }), 50, 400);
    const margen = Math.ceil(cap * 0.3);
    const pct = (n) => Math.round((1000 * n) / cap) / 10;
    for (const caso of Object.keys(CASOS)) {
      const de = { caso };
      assert.equal(await intento(conRelleno(0, 0), de), 'entra', caso);
      assert.equal(await intento(conRelleno(margen, 0), de), 'entra', caso + ': la meta ya no deja 30 % libre (caben ' + cap + ' términos solos)');
      assert.equal(await intento(conRelleno(0, margen), de), 'entra', caso + ': cada parte ya no deja 30 % libre (caben ' + cap + ' términos solos)');
      assert.equal(await intento(conRelleno(margen, margen), de), 'entra', caso + ': la regla ya no deja 30 % libre (caben ' + cap + ' términos solos)');
      assert.equal(await intento(conRelleno(cap, 0), de), 'tope', caso + ': control: el relleno entero en la meta pasa el tope');
      assert.equal(await intento(conRelleno(0, cap), de), 'tope', caso + ': control: el relleno entero en la parte pasa el tope');
      // Medición: cuánto relleno cabe de verdad (lo que queda libre) en la meta y en una parte, en ese peor caso.
      const libreMeta = await mayor((n) => intento(conRelleno(n, 0), de), margen, cap);
      const libreParte = await mayor((n) => intento(conRelleno(0, n), de), margen, cap);
      t.diagnostic(`presupuesto medido (${caso}): caben ${cap} términos en una regla vacía; libres en la meta ${libreMeta} (${pct(libreMeta)} %), en una parte ${libreParte} (${pct(libreParte)} %); exigido ≥ ${margen} (30 %)`);
      assert.ok(libreMeta >= margen && libreParte >= margen, caso);
    }
  });
});

// La lista de la regla y la del dominio son la misma (también la amarra tests/facturacion_actas_aliados.test.js sin emulador).
test('los aliados v2 del dominio son los de la regla', () => {
  assert.deepEqual(ALIADOS_ACTAS.filter((a) => a.coleccion === 'aliados').map((a) => a.id).sort(), [...new Set(COMBINACIONES_ACTA.map((c) => c.split('|')[0]))].sort());
});
