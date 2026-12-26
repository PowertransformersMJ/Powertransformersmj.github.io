// Facturación · ANS por contratista y mes (99 §283), reglas en el emulador, con el REPOSITORIO de la página y con sabotajes
// (cada caso en las dos direcciones). Datos INVENTADOS. Proyecto propio; nunca clearFirestore() (el emulador es compartido).
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import * as SDK from 'firebase/firestore';
import { crearRepositorioAns } from '../assets/js/data/facturacion_ans.js';
import { COMBINACIONES_ANS, TOPES_ANS } from '../assets/js/domain/facturacion_ans.js';

const { doc, setDoc, getDoc, getDocs, deleteDoc, updateDoc, collection, query, limit, writeBatch, serverTimestamp, Bytes } = SDK;
const COL = 'facturacion_ans';
const PARTE = 900 * 1024;
const P = {
  ans_admin: { rol: 'admin', nombre: 'Admin Ans Prueba', activo: true }, ans_tecnico: { rol: 'tecnico', nombre: 'Tecnico Ans', activo: true },
  ans_visit: { rol: 'visitante', nombre: 'Visitante Ans', activo: true }, ans_inact: { rol: 'admin', nombre: 'Inactivo Ans', activo: false }
};
const sha = (b) => createHash('sha256').update(b).digest('hex');
const archivo = (n, s = 1) => { const b = new Uint8Array(n); for (let i = 0; i < n; i++) b[i] = (i * 31 + s * 7) & 0xff; b.set([0x50, 0x4b, 3, 4], 0); return b; };
const ans = (bytes, extra = {}) => ({ contrato: '4124000155', periodo: '2031-04', nombre: 'ANS FICTICIA', evaluaciones: [{ aspecto: 'A', evaluacion: '100%' }], trabajos: ['S/E FICTICIA'], avisos: [], bytes, huella: sha(bytes), ...extra });

let env;
const db = (uid) => (uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore());
const repo = (uid) => crearRepositorioAns({ sdk: SDK, db: db(uid), sesion: () => ({ user: { uid }, role: 'admin', profile: { rol: 'admin' } }) });
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-sgm-ans-1', firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 } });
  await env.withSecurityRulesDisabled(async (c) => { for (const [u, p] of Object.entries(P)) await setDoc(doc(c.firestore(), 'usuarios', u), { email: u + '@prueba.test', ...p }); });
});
after(async () => { await env.cleanup(); });

/** El lote a mano, para sabotearlo: `extra` cambia la meta, `parte` la parte 0. */
function lote(uid, bytes, extra = {}, { id = null, parte = {}, sinParte = false, anular = null } = {}) {
  const d = db(uid); const quien = { uid, nombre: P[uid] ? P[uid].nombre : '' };
  const m = { v: 1, aliado: 'tys-g2', contrato: '4124000155', periodo: '2031-06', nombre: 'ANS', evaluaciones: [], trabajos: [], avisos: [], archivos: { docx: { huella: sha(bytes), bytes: bytes.length, partes: 1 } },
    reemplazaA: '', estado: 'vigente', estadoEn: serverTimestamp(), estadoPor: quien, cargadoEn: serverTimestamp(), cargadoPor: quien, ...extra };
  const i = id || sha(m.contrato + '|' + m.periodo + '|' + sha(bytes)); const b = writeBatch(d);
  b.set(doc(d, COL, i), m);
  if (!sinParte) b.set(doc(d, COL, i, 'partes', 'docx-0'), { k: 0, tipo: 'docx', datos: Bytes.fromUint8Array(bytes), ...parte });
  if (anular) b.update(doc(d, COL, anular), { estado: 'anulada', estadoEn: serverTimestamp(), estadoPor: quien });
  return b.commit();
}

describe('facturacion_ans', () => {
  test('el repositorio guarda, lista, lee el Word (1 y 4 partes), rechaza la repetida, reemplaza y cambia el estado', async () => {
    const r = repo('ans_admin');
    assert.deepEqual(await r.listar(), [], 'arranca vacío');
    const uno = ans(archivo(5000)); const id1 = await r.guardar(uno);
    await assert.rejects(r.guardar(uno), (e) => e.codigo === 'repetida' || /ya estaba guardado/.test(e.message));
    const [a1] = await r.listar();
    assert.equal(a1.id, id1); assert.equal(a1.aliado, 'tys-g2'); assert.equal(a1.cargadoPor.nombre, P.ans_admin.nombre); assert.ok(a1.cargadoEnMs > 0);
    assert.deepEqual(await r.leerWord(a1), uno.bytes);
    // El máximo: 4 partes, reemplazando a la anterior en el mismo lote.
    const grande = ans(archivo(PARTE * 3 + 77, 2)); const id2 = await r.guardar(grande, { anular: a1 });
    const L = await r.listar(); const a2 = L.find((x) => x.id === id2);
    assert.equal(L.find((x) => x.id === id1).estado, 'anulada'); assert.equal(a2.reemplazaA, id1);
    assert.deepEqual(await r.leerWord(a2), grande.bytes);
    await r.cambiarEstado(a2, 'anulada'); await r.cambiarEstado({ ...a2, estado: 'anulada' }, 'vigente');
    await assert.rejects(r.guardar(ans(archivo(9000, 3), { periodo: '2031-05' }), { anular: a2 }), /mismo contrato y mes/);
  });
  test('el documento más lleno que arma la página entra', async () => {
    const t = 'X'.repeat(TOPES_ANS.parrafo);
    await repo('ans_admin').guardar(ans(archivo(5000, 9), { periodo: '2031-09', evaluaciones: Array.from({ length: 12 }, () => ({ aspecto: 'A', evaluacion: t })), trabajos: Array(40).fill(t), avisos: Array(12).fill('a') }));
  });
  test('ADMITE cada contrato de la lista; NIEGA uno cruzado', async () => {
    let s = 20;
    for (const c of COMBINACIONES_ANS) { const [aliado, contrato] = c.split('|'); await assertSucceeds(lote('ans_admin', archivo(3000, ++s), { aliado, contrato })); }
    await assertFails(lote('ans_admin', archivo(3000, 90), { aliado: 'tys-g3' }));
  });
  test('NIEGA cada sabotaje de la meta y de las partes', async () => {
    const b = archivo(3000, 5);
    const casos = [[{ v: 2 }], [{ sobra: 1 }], [{ periodo: '2031-13' }], [{ nombre: '' }], [{ estado: 'anulada' }], [{ trabajos: 'x' }], [{ trabajos: Array(41).fill('x') }], [{ cargadoPor: { uid: 'ans_admin', nombre: 'Otro' } }],
      [{ estadoEn: new Date(0) }], [{ reemplazaA: 'a'.repeat(64) }], [{}, { id: 'b'.repeat(64) }], [{}, { sinParte: true }], [{}, { parte: { k: 1 } }], [{}, { parte: { datos: Bytes.fromUint8Array(new Uint8Array(3000)) } }], [{}, { parte: { datos: Bytes.fromUint8Array(archivo(2999, 5)) } }]];
    for (const [extra, op] of casos) await assertFails(lote('ans_admin', b, extra, op));
    await assertSucceeds(lote('ans_admin', b));   // el control: sin sabotaje entra
    const id = sha('4124000155|2031-06|' + sha(b));
    // Reemplazar una de OTRO mes, no.
    await assertFails(lote('ans_admin', archivo(3000, 6), { periodo: '2031-07', reemplazaA: id }, { anular: id }));
    const d = db('ans_admin');
    await assertFails(updateDoc(doc(d, COL, id), { periodo: '2031-08' }));
    await assertFails(updateDoc(doc(d, COL, id, 'partes', 'docx-0'), { k: 0 }));
    await assertFails(deleteDoc(doc(d, COL, id)));
    await assertFails(getDocs(collection(d, COL)));
    await assertFails(getDocs(query(collection(d, COL, id, 'partes'), limit(5))));
  });
  test('NADIE más: técnico, visitante, admin inactivo y anónimo ni leen ni escriben', async () => {
    const b = archivo(3000, 7); await assertSucceeds(lote('ans_admin', b, { periodo: '2031-10' }));
    const id = sha('4124000155|2031-10|' + sha(b));
    for (const u of ['ans_tecnico', 'ans_visit', 'ans_inact', null]) {
      await assertFails(getDoc(doc(db(u), COL, id))); await assertFails(getDoc(doc(db(u), COL, id, 'partes', 'docx-0')));
      await assertFails(getDocs(query(collection(db(u), COL), limit(5))));
      if (u) await assertFails(lote(u, archivo(3000, 8), { periodo: '2031-11' }));
    }
    await assertSucceeds(getDoc(doc(db('ans_admin'), COL, id)));
  });
});
