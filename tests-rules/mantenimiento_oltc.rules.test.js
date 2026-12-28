// ══════════════════════════════════════════════════════════════
// Mantenimiento OLTC: oltc_listado_cargas/{id} (mismo acceso que bitacora_cargas)
//   · la LEE el equipo (perfil activo, no visitante) por id y en listados con limit ≤ 5;
//   · la CREA solo un admin con perfil activo, a su nombre y con la hora del servidor, con la forma prevista;
//   · NADIE la cambia ni la borra, ni el admin.
// Prefijo `oltc_`; nunca clearFirestore() (emulador compartido). Datos INVENTADOS.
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
  oltc_admin: { rol: 'admin' },
  oltc_tecnico: { rol: 'tecnico' },
  oltc_visit: { rol: 'visitante' },
  oltc_inact: { rol: 'tecnico', activo: false },
  oltc_admin_inact: { rol: 'admin', activo: false },
};
const COL = 'oltc_listado_cargas';
const REG = { fila: 2, serie: '900001', matricula: 'T9-FICTICIA', subestacion: 'FICTICIA', anio: 1990, ultimo: null };
const carga = (uid, extra = {}) => ({
  version: 1, hoja: 'Hoja1', registros: [REG], archivo: 'LISTADO FICTICIO.xlsx',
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
    await setDoc(doc(d, COL, 'oltc_existente'), { ...carga('oltc_admin'), cargadoEn: Timestamp.now() });
  });
});
after(async () => { if (testEnv) await testEnv.cleanup(); });

describe('Mantenimiento OLTC · lectura', () => {
  test('el técnico y el admin SÍ leen (get y la última carga)', async () => {
    await assertSucceeds(getDoc(doc(db('oltc_tecnico'), COL, 'oltc_existente')));
    await assertSucceeds(ultima(db('oltc_tecnico')));
    await assertSucceeds(ultima(db('oltc_admin')));
  });
  test('un listado sin límite NO', async () => {
    await assertFails(getDocs(collection(db('oltc_tecnico'), COL)));
  });
  test('visitante, inactivo, sin perfil y anónimo NO leen', async () => {
    await assertFails(getDoc(doc(db('oltc_visit'), COL, 'oltc_existente')));
    await assertFails(ultima(db('oltc_visit')));
    await assertFails(getDoc(doc(db('oltc_inact'), COL, 'oltc_existente')));
    await assertFails(getDoc(doc(db('oltc_sinperfil'), COL, 'oltc_existente')));
    await assertFails(getDoc(doc(anon(), COL, 'oltc_existente')));
  });
});

describe('Mantenimiento OLTC · creación', () => {
  test('el admin SÍ crea una carga a su nombre con la hora del servidor', async () => {
    await assertSucceeds(setDoc(doc(db('oltc_admin'), COL, 'oltc_nueva'), carga('oltc_admin')));
  });
  test('técnico, admin inactivo, visitante y anónimo NO crean', async () => {
    await assertFails(setDoc(doc(db('oltc_tecnico'), COL, 'oltc_t'), carga('oltc_tecnico')));
    await assertFails(setDoc(doc(db('oltc_admin_inact'), COL, 'oltc_ai'), carga('oltc_admin_inact')));
    await assertFails(setDoc(doc(db('oltc_visit'), COL, 'oltc_v'), carga('oltc_visit')));
    await assertFails(setDoc(doc(anon(), COL, 'oltc_an'), carga('anon')));
  });
  test('el admin NO crea a nombre de otro, con hora inventada, sin registros, con campos extra ni otra versión', async () => {
    await assertFails(setDoc(doc(db('oltc_admin'), COL, 'oltc_otro'), carga('oltc_tecnico')));
    await assertFails(setDoc(doc(db('oltc_admin'), COL, 'oltc_hora'), carga('oltc_admin', { cargadoEn: Timestamp.fromMillis(0) })));
    await assertFails(setDoc(doc(db('oltc_admin'), COL, 'oltc_vacia'), carga('oltc_admin', { registros: [] })));
    await assertFails(setDoc(doc(db('oltc_admin'), COL, 'oltc_extra'), carga('oltc_admin', { rol: 'admin' })));
    await assertFails(setDoc(doc(db('oltc_admin'), COL, 'oltc_v2'), carga('oltc_admin', { version: 2 })));
  });
});

describe('Mantenimiento OLTC · nada se cambia ni se borra', () => {
  test('ni el admin actualiza ni borra', async () => {
    await assertFails(updateDoc(doc(db('oltc_admin'), COL, 'oltc_existente'), { archivo: 'otro.xlsx' }));
    await assertFails(deleteDoc(doc(db('oltc_admin'), COL, 'oltc_existente')));
  });
  test('el técnico tampoco', async () => {
    await assertFails(updateDoc(doc(db('oltc_tecnico'), COL, 'oltc_existente'), { archivo: 'otro.xlsx' }));
    await assertFails(deleteDoc(doc(db('oltc_tecnico'), COL, 'oltc_existente')));
  });
});
