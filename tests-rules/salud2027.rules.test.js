// ══════════════════════════════════════════════════════════════
// Salud de Activos 2027 (proyecto APARTE; `99 §247`): salud2027_muestras_aceite/{id}
//   · lo LEE el equipo (perfil activo, no visitante); NO un visitante, un inactivo, alguien sin perfil ni un anónimo;
//   · lo ESCRIBE (crea y cambia) solo un admin con perfil activo; un técnico NO; un admin inactivo NO;
//   · NADIE lo borra, ni el admin.
// Cada caso en las DOS direcciones (L-73/L-78). Prefijo `s27_`; nunca clearFirestore() (emulador compartido).
// Datos INVENTADOS: ninguna persona, serie ni resultado real.
// ══════════════════════════════════════════════════════════════
import { readFileSync } from 'node:fs';
import { test, before, after, describe } from 'node:test';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, getDocs, deleteDoc, updateDoc, collection } from 'firebase/firestore';

const REGLAS = readFileSync('firestore.rules', 'utf8');
let testEnv;
const P = {
  s27_admin: { rol: 'admin' },
  s27_tecnico: { rol: 'tecnico' },
  s27_visit: { rol: 'visitante' },
  s27_inact: { rol: 'tecnico', activo: false },
  s27_admin_inact: { rol: 'admin', activo: false }
};
const COL = 'salud2027_muestras_aceite';
const COL_EQ = 'salud2027_equipos'; // `99 §252`
const MUESTRA = { reporte: '900001', serie: 'SERIE-FICTICIA', DGA: 2.5, ADFQ: 1.0 };
const db = (uid) => testEnv.authenticatedContext(uid).firestore();
const anon = () => testEnv.unauthenticatedContext().firestore();

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'demo-sgm-rules',
    firestore: { rules: REGLAS, host: '127.0.0.1', port: 8080 }
  });
  await testEnv.withSecurityRulesDisabled(async (c) => {
    const d = c.firestore();
    for (const [uid, p] of Object.entries(P)) {
      await setDoc(doc(d, 'usuarios', uid), { email: `${uid}@prueba.test`, rol: p.rol, activo: p.activo ?? true, nombre: uid });
    }
    await setDoc(doc(d, COL, 's27_existente'), MUESTRA);
    await setDoc(doc(d, COL_EQ, 's27_eq'), { matricula: 'T1-FICTICIA', CRG: 3 });
  });
});
after(async () => { if (testEnv) await testEnv.cleanup(); });

describe('Salud 2027 · lectura', () => {
  test('el técnico del equipo SÍ lee (get y list)', async () => {
    await assertSucceeds(getDoc(doc(db('s27_tecnico'), COL, 's27_existente')));
    await assertSucceeds(getDocs(collection(db('s27_tecnico'), COL)));
  });
  test('el admin SÍ lee', async () => { await assertSucceeds(getDoc(doc(db('s27_admin'), COL, 's27_existente'))); });
  test('visitante, inactivo, sin perfil y anónimo NO leen', async () => {
    await assertFails(getDoc(doc(db('s27_visit'), COL, 's27_existente')));
    await assertFails(getDoc(doc(db('s27_inact'), COL, 's27_existente')));
    await assertFails(getDoc(doc(db('s27_sinperfil'), COL, 's27_existente')));
    await assertFails(getDoc(doc(anon(), COL, 's27_existente')));
  });
});

describe('Salud 2027 · escritura', () => {
  test('el admin SÍ crea y SÍ actualiza', async () => {
    await assertSucceeds(setDoc(doc(db('s27_admin'), COL, 's27_nueva'), MUESTRA));
    await assertSucceeds(updateDoc(doc(db('s27_admin'), COL, 's27_nueva'), { DGA: 3 }));
  });
  test('técnico, admin inactivo, visitante y anónimo NO escriben', async () => {
    await assertFails(setDoc(doc(db('s27_tecnico'), COL, 's27_t'), MUESTRA));
    await assertFails(updateDoc(doc(db('s27_tecnico'), COL, 's27_existente'), { DGA: 5 }));
    await assertFails(setDoc(doc(db('s27_admin_inact'), COL, 's27_ai'), MUESTRA));
    await assertFails(setDoc(doc(db('s27_visit'), COL, 's27_v'), MUESTRA));
    await assertFails(setDoc(doc(anon(), COL, 's27_an'), MUESTRA));
  });
  test('NADIE borra, ni el admin', async () => {
    await assertFails(deleteDoc(doc(db('s27_admin'), COL, 's27_existente')));
    await assertFails(deleteDoc(doc(db('s27_tecnico'), COL, 's27_existente')));
  });
});

describe('Salud 2027 · equipos (`99 §252`): misma forma que las muestras', () => {
  test('el equipo SÍ lee; visitante, sin perfil y anónimo NO', async () => {
    await assertSucceeds(getDoc(doc(db('s27_tecnico'), COL_EQ, 's27_eq')));
    await assertSucceeds(getDocs(collection(db('s27_tecnico'), COL_EQ)));
    await assertFails(getDoc(doc(db('s27_visit'), COL_EQ, 's27_eq')));
    await assertFails(getDoc(doc(db('s27_sinperfil'), COL_EQ, 's27_eq')));
    await assertFails(getDoc(doc(anon(), COL_EQ, 's27_eq')));
  });
  test('el admin SÍ escribe; el técnico NO; nadie borra', async () => {
    await assertSucceeds(setDoc(doc(db('s27_admin'), COL_EQ, 's27_eq2'), { matricula: 'T2-FICTICIA', CRG: 5 }));
    await assertSucceeds(updateDoc(doc(db('s27_admin'), COL_EQ, 's27_eq2'), { CRG: 4 }));
    await assertFails(setDoc(doc(db('s27_tecnico'), COL_EQ, 's27_eq3'), { CRG: 1 }));
    await assertFails(deleteDoc(doc(db('s27_admin'), COL_EQ, 's27_eq')));
  });
});
