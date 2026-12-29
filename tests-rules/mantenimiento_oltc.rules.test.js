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
  doc, setDoc, getDoc, getDocs, deleteDoc, updateDoc, collection, query, orderBy, limit, serverTimestamp, Timestamp, writeBatch,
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

// ── oltc_mantenimientos/{id}: crea y anula solo un admin activo; nadie corrige ni borra; anular es una sola vez. ──
const COLM = 'oltc_mantenimientos';
const mant = (uid, extra = {}) => ({
  version: 1, equipo: { serie: '900001', matricula: 'T9-FICTICIA', subestacion: 'FICTICIA' }, fecha: '2026-01-02', aliado: 'ALIADO FICTICIO',
  ingeniero: 'PERSONA FICTICIA', tipo: 'mayor', numero: '', observacion: '', creadoPor: { uid, nombre: uid }, creadoEn: serverTimestamp(), ...extra,
});
const anula = (uid, extra = {}) => ({ anulado: { uid, nombre: uid, motivo: 'error ficticio', en: serverTimestamp(), ...extra } });
const sembrar = (id, extra = {}) => testEnv.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), COLM, id), { ...mant('oltc_admin'), creadoEn: Timestamp.now(), ...extra }));

describe('OLTC · mantenimientos registrados', () => {
  before(() => sembrar('oltc_m1'));
  test('lee el equipo con límite; visitante, inactivo y anónimo NO', async () => {
    const lista = (d, n) => getDocs(query(collection(d, COLM), orderBy('fecha', 'desc'), limit(n)));
    await assertSucceeds(getDoc(doc(db('oltc_tecnico'), COLM, 'oltc_m1'))); await assertSucceeds(lista(db('oltc_tecnico'), 500));
    await assertFails(lista(db('oltc_tecnico'), 501)); await assertFails(getDocs(collection(db('oltc_admin'), COLM)));
    for (const d of [db('oltc_visit'), db('oltc_inact'), anon()]) { await assertFails(getDoc(doc(d, COLM, 'oltc_m1'))); await assertFails(lista(d, 5)); }
  });
  test('crea solo el admin activo', async () => {
    await assertSucceeds(setDoc(doc(db('oltc_admin'), COLM, 'oltc_ok'), mant('oltc_admin')));
    for (const u of ['oltc_tecnico', 'oltc_visit', 'oltc_admin_inact']) await assertFails(setDoc(doc(db(u), COLM, `oltc_no_${u}`), mant(u)));
    await assertFails(setDoc(doc(anon(), COLM, 'oltc_no_anon'), mant('anon')));
  });
  test('la forma se exige campo por campo', async () => {
    const malos = [{ aliado: '' }, { ingeniero: '' }, { fecha: '02/01/2026' }, { fecha: '' }, { tipo: 'x' }, { version: 2 }, { observacion: 'x'.repeat(601) }, { numero: 5 },
      { equipo: { serie: 'x' } }, { equipo: { serie: '1', matricula: '2', subestacion: '3', otro: 1 } }, { creadoPor: { uid: 'oltc_tecnico', nombre: 'x' } },
      { creadoEn: Timestamp.fromMillis(0) }, { rol: 'admin' }, anula('oltc_admin'),
      { fecha: 'x2026-01-02' }, { fecha: '2026-01-02x' }, { aliado: 5 }, { ingeniero: null }, { creadoPor: { uid: 'oltc_admin' } }, { creadoPor: { uid: 'oltc_admin', nombre: 'x', otro: 1 } }];
    for (const falta of Object.keys(mant('oltc_admin'))) { const d = mant('oltc_admin'); delete d[falta]; await assertFails(setDoc(doc(db('oltc_admin'), COLM, `oltc_falta_${falta}`), d)); await assertFails(setDoc(doc(db('oltc_admin'), COLM, `oltc_cambia_${falta}`), { ...d, otro: 1 })); }
    for (const [i, x] of malos.entries()) await assertFails(setDoc(doc(db('oltc_admin'), COLM, `oltc_mal_${i}`), mant('oltc_admin', x)));
    const sin = mant('oltc_admin'); delete sin.ingeniero; await assertFails(setDoc(doc(db('oltc_admin'), COLM, 'oltc_mal_sin'), sin));
  });
  test('anular: solo el admin, con motivo, a su nombre, sin tocar lo demás y una sola vez', async () => {
    const d = (u) => doc(db(u), COLM, 'oltc_m1');
    await assertFails(updateDoc(d('oltc_tecnico'), anula('oltc_tecnico'))); await assertFails(updateDoc(d('oltc_admin_inact'), anula('oltc_admin_inact')));
    await assertFails(updateDoc(d('oltc_admin'), anula('oltc_admin', { motivo: '' }))); await assertFails(updateDoc(d('oltc_admin'), anula('oltc_tecnico')));
    await assertFails(updateDoc(d('oltc_admin'), { ...anula('oltc_admin'), fecha: '2020-01-01' })); await assertFails(updateDoc(d('oltc_admin'), { ...anula('oltc_admin'), otro: 1 })); await assertFails(updateDoc(d('oltc_admin'), anula('oltc_admin', { otro: 1 }))); await assertFails(updateDoc(d('oltc_admin'), { aliado: 'OTRO' }));
    await assertSucceeds(updateDoc(d('oltc_admin'), anula('oltc_admin'))); await assertFails(updateDoc(d('oltc_admin'), anula('oltc_admin', { motivo: 'otra vez' })));
  });
  test('nadie borra', async () => { for (const u of ['oltc_admin', 'oltc_tecnico']) await assertFails(deleteDoc(doc(db(u), COLM, 'oltc_m1'))); });
});

const COLL = 'oltc_lecturas';
const lect = (uid, extra = {}) => ({
  version: 1, equipo: { serie: '900001', matricula: 'T9-FICTICIA', subestacion: 'FICTICIA' }, fecha: '2026-01-02', operaciones: 1000, contadorNuevo: false,
  creadoPor: { uid, nombre: uid }, creadoEn: serverTimestamp(), ...extra,
});
describe('OLTC · lecturas del contador', () => {
  before(() => testEnv.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), COLL, 'oltc_l1'), { ...lect('oltc_admin'), creadoEn: Timestamp.now() })));
  const lista = (d, n) => getDocs(query(collection(d, COLL), orderBy('fecha', 'desc'), limit(n)));
  test('lee el equipo con límite; visitante, inactivo y anónimo NO', async () => {
    await assertSucceeds(getDoc(doc(db('oltc_tecnico'), COLL, 'oltc_l1'))); await assertSucceeds(lista(db('oltc_tecnico'), 1000));
    await assertFails(lista(db('oltc_tecnico'), 1001)); await assertFails(getDocs(collection(db('oltc_admin'), COLL)));
    for (const d of [db('oltc_visit'), db('oltc_inact'), anon()]) { await assertFails(getDoc(doc(d, COLL, 'oltc_l1'))); await assertFails(lista(d, 5)); }
  });
  test('crea solo el admin activo, también junto con el mantenimiento', async () => {
    await assertSucceeds(setDoc(doc(db('oltc_admin'), COLL, 'oltc_ok'), lect('oltc_admin'))); await assertSucceeds(setDoc(doc(db('oltc_admin'), COLL, 'oltc_cero'), lect('oltc_admin', { operaciones: 0, contadorNuevo: true })));
    for (const u of ['oltc_tecnico', 'oltc_visit', 'oltc_admin_inact']) await assertFails(setDoc(doc(db(u), COLL, `oltc_no_${u}`), lect(u)));
    await assertFails(setDoc(doc(anon(), COLL, 'oltc_no_anon'), lect('anon')));
    const d = db('oltc_admin'); const lote = writeBatch(d);
    lote.set(doc(d, COLM, 'oltc_lote'), mant('oltc_admin')); lote.set(doc(d, COLL, 'oltc_lote'), lect('oltc_admin')); await assertSucceeds(lote.commit());
  });
  test('la forma se exige campo por campo', async () => {
    const malos = [{ operaciones: '1000' }, { operaciones: 10.5 }, { operaciones: -1 }, { operaciones: 5000001 }, { operaciones: null }, { contadorNuevo: 'no' }, { fecha: '02/01/2026' }, { fecha: 5 }, { version: 2 },
      { equipo: { serie: 'x' } }, { equipo: { serie: '1', matricula: '2', subestacion: '3', otro: 1 } }, { equipo: { serie: 1, matricula: '2', subestacion: '3' } },
      { creadoPor: { uid: 'oltc_tecnico', nombre: 'x' } }, { creadoPor: { uid: 'oltc_admin' } }, { creadoEn: Timestamp.fromMillis(0) }, { otro: 1 }, anula('oltc_admin')];
    for (const [i, x] of malos.entries()) await assertFails(setDoc(doc(db('oltc_admin'), COLL, `oltc_mal_${i}`), lect('oltc_admin', x)));
    for (const falta of Object.keys(lect('oltc_admin'))) { const d = lect('oltc_admin'); delete d[falta]; await assertFails(setDoc(doc(db('oltc_admin'), COLL, `oltc_falta_${falta}`), d)); }
  });
  test('anular: solo el admin, con motivo, a su nombre, sin tocar lo demás y una sola vez; nadie borra', async () => {
    const d = (u) => doc(db(u), COLL, 'oltc_l1');
    for (const u of ['oltc_tecnico', 'oltc_admin_inact']) await assertFails(updateDoc(d(u), anula(u)));
    for (const x of [anula('oltc_admin', { motivo: '' }), anula('oltc_tecnico'), anula('oltc_admin', { otro: 1 }), { ...anula('oltc_admin'), operaciones: 5 }, { operaciones: 5 }]) await assertFails(updateDoc(d('oltc_admin'), x));
    await assertSucceeds(updateDoc(d('oltc_admin'), anula('oltc_admin'))); await assertFails(updateDoc(d('oltc_admin'), anula('oltc_admin', { motivo: 'otra vez' })));
    for (const u of ['oltc_admin', 'oltc_tecnico']) await assertFails(deleteDoc(d(u)));
  });
});
