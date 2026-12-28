// ══════════════════════════════════════════════════════════════
// PRUEBAS ELÉCTRICAS 2027: plan_pe2027_cargas/{id} (mismo acceso que bitacora_cargas)
//   · la LEE el equipo (perfil activo, no visitante) por id y en listados con limit ≤ 5;
//   · la CREA solo un admin con perfil activo, a su nombre y con la hora del servidor, con la forma prevista;
//   · NADIE la cambia ni la borra, ni el admin.
// Prefijo `pe27_`; nunca clearFirestore() (emulador compartido). Datos INVENTADOS.
// ══════════════════════════════════════════════════════════════
import { readFileSync } from 'node:fs';
import { test, before, after, describe } from 'node:test';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  doc, setDoc, getDoc, getDocs, deleteDoc, updateDoc, collection, query, orderBy, limit, serverTimestamp, Timestamp,
} from 'firebase/firestore';

const REGLAS = readFileSync('firestore.rules', 'utf8');
let testEnv;
const P = {
  pe27_admin: { rol: 'admin' },
  pe27_tecnico: { rol: 'tecnico' },
  pe27_visit: { rol: 'visitante' },
  pe27_inact: { rol: 'tecnico', activo: false },
  pe27_admin_inact: { rol: 'admin', activo: false },
};
const COL = 'plan_pe2027_cargas';
const RES = { base: '$1,0 M', completo: '$2,0 M', pruebas: 3, termografias: 4 };
const carga = (uid, extra = {}) => ({
  version: 1, html: '<p>FICTICIO</p>', resumen: RES, archivo: 'PLAN FICTICIO.html',
  cargadoPor: { uid, nombre: uid }, cargadoEn: serverTimestamp(), ...extra,
});
const db = (uid) => testEnv.authenticatedContext(uid).firestore();
const anon = () => testEnv.unauthenticatedContext().firestore();
const ultima = (d) => getDocs(query(collection(d, COL), orderBy('cargadoEn', 'desc'), limit(1)));

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'demo-sgm-rules',
    firestore: { rules: REGLAS, host: '127.0.0.1', port: 8080 },
  });
  await testEnv.withSecurityRulesDisabled(async (c) => {
    const d = c.firestore();
    for (const [uid, p] of Object.entries(P)) {
      await setDoc(doc(d, 'usuarios', uid), { email: `${uid}@prueba.test`, rol: p.rol, activo: p.activo ?? true, nombre: uid });
    }
    await setDoc(doc(d, COL, 'pe27_existente'), { ...carga('pe27_admin'), cargadoEn: Timestamp.now() });
  });
});
after(async () => { if (testEnv) await testEnv.cleanup(); });

describe('PRUEBAS ELÉCTRICAS 2027 · lectura', () => {
  test('el técnico y el admin SÍ leen (get y la última carga)', async () => {
    await assertSucceeds(getDoc(doc(db('pe27_tecnico'), COL, 'pe27_existente')));
    await assertSucceeds(ultima(db('pe27_tecnico')));
    await assertSucceeds(ultima(db('pe27_admin')));
  });
  test('un listado sin límite NO', async () => {
    await assertFails(getDocs(collection(db('pe27_tecnico'), COL)));
  });
  test('visitante, inactivo, sin perfil y anónimo NO leen', async () => {
    await assertFails(getDoc(doc(db('pe27_visit'), COL, 'pe27_existente')));
    await assertFails(ultima(db('pe27_visit')));
    await assertFails(getDoc(doc(db('pe27_inact'), COL, 'pe27_existente')));
    await assertFails(getDoc(doc(db('pe27_sinperfil'), COL, 'pe27_existente')));
    await assertFails(getDoc(doc(anon(), COL, 'pe27_existente')));
  });
});

describe('PRUEBAS ELÉCTRICAS 2027 · creación', () => {
  test('el admin SÍ crea una carga a su nombre con la hora del servidor', async () => {
    await assertSucceeds(setDoc(doc(db('pe27_admin'), COL, 'pe27_nueva'), carga('pe27_admin')));
  });
  test('técnico, admin inactivo, visitante y anónimo NO crean', async () => {
    await assertFails(setDoc(doc(db('pe27_tecnico'), COL, 'pe27_t'), carga('pe27_tecnico')));
    await assertFails(setDoc(doc(db('pe27_admin_inact'), COL, 'pe27_ai'), carga('pe27_admin_inact')));
    await assertFails(setDoc(doc(db('pe27_visit'), COL, 'pe27_v'), carga('pe27_visit')));
    await assertFails(setDoc(doc(anon(), COL, 'pe27_an'), carga('anon')));
  });
  test('el admin NO crea a nombre de otro, con hora inventada, sin HTML, con HTML enorme, con campos extra ni otra versión', async () => {
    await assertFails(setDoc(doc(db('pe27_admin'), COL, 'pe27_otro'), carga('pe27_tecnico')));
    await assertFails(setDoc(doc(db('pe27_admin'), COL, 'pe27_hora'), carga('pe27_admin', { cargadoEn: Timestamp.fromMillis(0) })));
    await assertFails(setDoc(doc(db('pe27_admin'), COL, 'pe27_vacia'), carga('pe27_admin', { html: '' })));
    await assertFails(setDoc(doc(db('pe27_admin'), COL, 'pe27_enorme'), carga('pe27_admin', { html: 'x'.repeat(950001) })));
    await assertFails(setDoc(doc(db('pe27_admin'), COL, 'pe27_res'), carga('pe27_admin', { resumen: { ...RES, otro: 1 } })));
    await assertFails(setDoc(doc(db('pe27_admin'), COL, 'pe27_extra'), carga('pe27_admin', { rol: 'admin' })));
    await assertFails(setDoc(doc(db('pe27_admin'), COL, 'pe27_v2'), carga('pe27_admin', { version: 2 })));
  });
});

describe('PRUEBAS ELÉCTRICAS 2027 · nada se cambia ni se borra', () => {
  test('ni el admin actualiza ni borra', async () => {
    await assertFails(updateDoc(doc(db('pe27_admin'), COL, 'pe27_existente'), { archivo: 'otro.xlsx' }));
    await assertFails(deleteDoc(doc(db('pe27_admin'), COL, 'pe27_existente')));
  });
  test('el técnico tampoco', async () => {
    await assertFails(updateDoc(doc(db('pe27_tecnico'), COL, 'pe27_existente'), { archivo: 'otro.xlsx' }));
    await assertFails(deleteDoc(doc(db('pe27_tecnico'), COL, 'pe27_existente')));
  });
});
