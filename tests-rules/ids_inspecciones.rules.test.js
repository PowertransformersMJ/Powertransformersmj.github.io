// IDS: Firestore ids_inspecciones/{huella} (lee el equipo, crea solo un admin a su nombre, nadie cambia ni borra) y
// Storage ids_inspecciones/{huella} (PDF con datos personales: SOLO admin). En las dos direcciones (L-73/L-78). Datos inventados.
import { readFileSync } from 'node:fs';
import { test, before, after, describe } from 'node:test';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, getDocs, updateDoc, deleteDoc, collection, query, limit, serverTimestamp, Timestamp } from 'firebase/firestore';
import { ref, uploadBytes, getBytes, deleteObject, listAll } from 'firebase/storage';

const COL = 'ids_inspecciones'; let env;
const h = (c) => c.repeat(64); const H0 = h('0');
const P = { ids_admin: ['admin', true], ids_tec: ['tecnico', true], ids_vis: ['visitante', true], ids_off: ['admin', false] };
const D = (uid, x = {}) => ({ version: 1, frente: 'CDM_G1', trimestre: 1, anio: 2026, fecha: '2026-02-10', contrato: '', orden: '1', lugar: 'SSEE DEMO', municipio: '',
  personas: 2, horaInicial: '07:00 AM', horaFinal: '05:00 PM', respuestas: 'S'.repeat(85), soportes: 0, archivo: 'demo.pdf',
  cargadoPor: { uid, nombre: uid }, cargadoEn: serverTimestamp(), ...x });
const db = (u) => env.authenticatedContext(u).firestore(); const st = (u) => env.authenticatedContext(u).storage();
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46]); const meta = (x) => ({ contentType: 'application/octet-stream', customMetadata: { huella: x } });

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-sgm-rules',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
    storage: { rules: readFileSync('storage.rules', 'utf8'), host: '127.0.0.1', port: 9199 } });
  await env.withSecurityRulesDisabled(async (c) => {
    for (const [u, [rol, activo]] of Object.entries(P)) await setDoc(doc(c.firestore(), 'usuarios', u), { email: `${u}@prueba.test`, rol, activo, nombre: u });
    await setDoc(doc(c.firestore(), COL, H0), { ...D('ids_admin'), cargadoEn: Timestamp.now() });
    await uploadBytes(ref(c.storage(), `${COL}/${H0}`), PDF, meta(H0));
  });
});
after(async () => { if (env) await env.cleanup(); });

describe('IDS · Firestore', () => {
  test('lee el equipo; el listado exige límite', async () => {
    await assertSucceeds(getDoc(doc(db('ids_tec'), COL, H0))); await assertSucceeds(getDocs(query(collection(db('ids_tec'), COL), limit(400))));
    await assertFails(getDocs(collection(db('ids_tec'), COL)));
  });
  test('visitante, inactivo y anónimo NO leen', async () => {
    for (const u of ['ids_vis', 'ids_off']) await assertFails(getDoc(doc(db(u), COL, H0)));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), COL, H0)));
  });
  test('crea el admin; los demás NO', async () => {
    await assertSucceeds(setDoc(doc(db('ids_admin'), COL, h('1')), D('ids_admin')));
    for (const u of ['ids_tec', 'ids_vis', 'ids_off']) await assertFails(setDoc(doc(db(u), COL, h('2')), D(u)));
  });
  test('forma inválida NO entra', async () => {
    const malos = [{ frente: 'OTRO' }, { trimestre: 5 }, { respuestas: 'S'.repeat(84) }, { respuestas: `X${'S'.repeat(84)}` }, { cedula: '1' }, { version: 2 },
      { cargadoPor: { uid: 'ids_tec', nombre: 'x' } }, { cargadoEn: Timestamp.fromMillis(0) }];
    for (const x of malos) await assertFails(setDoc(doc(db('ids_admin'), COL, h('3')), D('ids_admin', x)));
    await assertFails(setDoc(doc(db('ids_admin'), COL, 'corto'), D('ids_admin')));
  });
  test('nadie cambia ni borra', async () => {
    await assertFails(updateDoc(doc(db('ids_admin'), COL, H0), { trimestre: 2 })); await assertFails(deleteDoc(doc(db('ids_admin'), COL, H0)));
  });
});
describe('IDS · Storage', () => {
  test('el admin sube y baja', async () => {
    await assertSucceeds(uploadBytes(ref(st('ids_admin'), `${COL}/${h('a')}`), PDF, meta(h('a')))); await assertSucceeds(getBytes(ref(st('ids_admin'), `${COL}/${H0}`)));
  });
  test('técnico, visitante, inactivo y anónimo NO bajan ni suben', async () => {
    for (const u of ['ids_tec', 'ids_vis', 'ids_off']) {
      await assertFails(getBytes(ref(st(u), `${COL}/${H0}`))); await assertFails(uploadBytes(ref(st(u), `${COL}/${h('b')}`), PDF, meta(h('b'))));
    }
    await assertFails(getBytes(ref(env.unauthenticatedContext().storage(), `${COL}/${H0}`)));
  });
  test('ni pisar, ni huella falsa, ni otro tipo, ni listar, ni borrar', async () => {
    const s = st('ids_admin');
    await assertFails(uploadBytes(ref(s, `${COL}/${H0}`), PDF, meta(H0))); await assertFails(uploadBytes(ref(s, `${COL}/${h('c')}`), PDF, meta(h('d'))));
    await assertFails(uploadBytes(ref(s, `${COL}/${h('e')}`), PDF, { ...meta(h('e')), contentType: 'application/pdf' }));
    await assertFails(listAll(ref(s, COL))); await assertFails(deleteObject(ref(s, `${COL}/${H0}`)));
  });
});
