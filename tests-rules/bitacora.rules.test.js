// ══════════════════════════════════════════════════════════════
// Bitácora de transformadores AT: bitacora_cargas/{id}
//   · la LEE el equipo (perfil activo, no visitante) por id y en listados con limit ≤ 5; NO un visitante, un inactivo,
//     alguien sin perfil ni un anónimo; un listado sin límite NO;
//   · la CREA solo un admin con perfil activo, a su nombre y con la hora del servidor, con la forma prevista;
//   · NADIE la cambia ni la borra, ni el admin.
// Cada caso en las DOS direcciones (L-73/L-78). Prefijo `bit_`; nunca clearFirestore() (emulador compartido).
// Datos INVENTADOS: ninguna matrícula, valor ni orden real.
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
  bit_admin: { rol: 'admin' },
  bit_tecnico: { rol: 'tecnico' },
  bit_visit: { rol: 'visitante' },
  bit_inact: { rol: 'tecnico', activo: false },
  bit_admin_inact: { rol: 'admin', activo: false },
};
const COL = 'bitacora_cargas';
const REG = { fila: 2, matricula: 'T9-FICTICIA', actividad: 'LABOR FICTICIA', valor: null, mes: 0 };
const carga = (uid, extra = {}) => ({
  version: 1, hojas: ['Ejecucion_TX'], registros: [REG], predictivo: [], izaje: [], garantias: [],
  cotizaciones: [{ titulo: 'COTIZACION FICTICIA', total: 1000 }], renglones: [{ cotizacion: 0, descripcion: 'x', total: 1000 }],
  archivo: 'BITACORA FICTICIA.xlsx', cargadoPor: { uid, nombre: uid }, cargadoEn: serverTimestamp(), ...extra,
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
    await setDoc(doc(d, COL, 'bit_existente'), { ...carga('bit_admin'), cargadoEn: Timestamp.now() });
  });
});
after(async () => { if (testEnv) await testEnv.cleanup(); });

describe('Bitácora · lectura', () => {
  test('el técnico y el admin SÍ leen (get y la última carga)', async () => {
    await assertSucceeds(getDoc(doc(db('bit_tecnico'), COL, 'bit_existente')));
    await assertSucceeds(ultima(db('bit_tecnico')));
    await assertSucceeds(ultima(db('bit_admin')));
  });
  test('un listado sin límite NO', async () => {
    await assertFails(getDocs(collection(db('bit_tecnico'), COL)));
  });
  test('visitante, inactivo, sin perfil y anónimo NO leen', async () => {
    await assertFails(getDoc(doc(db('bit_visit'), COL, 'bit_existente')));
    await assertFails(ultima(db('bit_visit')));
    await assertFails(getDoc(doc(db('bit_inact'), COL, 'bit_existente')));
    await assertFails(getDoc(doc(db('bit_sinperfil'), COL, 'bit_existente')));
    await assertFails(getDoc(doc(anon(), COL, 'bit_existente')));
  });
});

describe('Bitácora · creación', () => {
  test('el admin SÍ crea una carga a su nombre con la hora del servidor', async () => {
    await assertSucceeds(setDoc(doc(db('bit_admin'), COL, 'bit_nueva'), carga('bit_admin')));
  });
  test('técnico, admin inactivo, visitante y anónimo NO crean', async () => {
    await assertFails(setDoc(doc(db('bit_tecnico'), COL, 'bit_t'), carga('bit_tecnico')));
    await assertFails(setDoc(doc(db('bit_admin_inact'), COL, 'bit_ai'), carga('bit_admin_inact')));
    await assertFails(setDoc(doc(db('bit_visit'), COL, 'bit_v'), carga('bit_visit')));
    await assertFails(setDoc(doc(anon(), COL, 'bit_an'), carga('anon')));
  });
  test('el admin NO crea a nombre de otro, con hora inventada, sin registros, con campos extra ni otra versión', async () => {
    await assertFails(setDoc(doc(db('bit_admin'), COL, 'bit_otro'), carga('bit_tecnico')));
    await assertFails(setDoc(doc(db('bit_admin'), COL, 'bit_hora'), carga('bit_admin', { cargadoEn: Timestamp.fromMillis(0) })));
    await assertFails(setDoc(doc(db('bit_admin'), COL, 'bit_vacia'), carga('bit_admin', { registros: [] })));
    await assertFails(setDoc(doc(db('bit_admin'), COL, 'bit_extra'), carga('bit_admin', { rol: 'admin' })));
    await assertFails(setDoc(doc(db('bit_admin'), COL, 'bit_v2'), carga('bit_admin', { version: 2 })));
  });
});

describe('Bitácora · nada se cambia ni se borra', () => {
  test('ni el admin actualiza ni borra', async () => {
    await assertFails(updateDoc(doc(db('bit_admin'), COL, 'bit_existente'), { archivo: 'otro.xlsx' }));
    await assertFails(deleteDoc(doc(db('bit_admin'), COL, 'bit_existente')));
  });
  test('el técnico tampoco', async () => {
    await assertFails(updateDoc(doc(db('bit_tecnico'), COL, 'bit_existente'), { archivo: 'otro.xlsx' }));
    await assertFails(deleteDoc(doc(db('bit_tecnico'), COL, 'bit_existente')));
  });
});

// ── Pestaña 2 · Mantenimiento predictivo: bitacora_predictivo_cargas (misma forma de acceso) ──
const COLP = 'bitacora_predictivo_cargas';
const cargaP = (uid, extra = {}) => ({
  version: 1, hojaPruebas: 'Pruebas FICTICIAS', hojaTermografia: 'Termografia FICTICIA',
  pruebas: [{ ...REG, resultado: 'Satisfactoria' }], termografias: [REG],
  archivo: 'PREDICTIVO FICTICIO.xlsx', cargadoPor: { uid, nombre: uid }, cargadoEn: serverTimestamp(), ...extra,
});
const ultimaP = (d) => getDocs(query(collection(d, COLP), orderBy('cargadoEn', 'desc'), limit(1)));

describe('Bitácora predictiva · lectura, creación y nada se borra', () => {
  before(async () => {
    await testEnv.withSecurityRulesDisabled(async (c) => {
      await setDoc(doc(c.firestore(), COLP, 'bitp_existente'), { ...cargaP('bit_admin'), cargadoEn: Timestamp.now() });
    });
  });
  test('el técnico SÍ lee la última; sin límite NO; visitante y anónimo NO', async () => {
    await assertSucceeds(ultimaP(db('bit_tecnico')));
    await assertFails(getDocs(collection(db('bit_tecnico'), COLP)));
    await assertFails(ultimaP(db('bit_visit')));
    await assertFails(getDoc(doc(anon(), COLP, 'bitp_existente')));
  });
  test('el admin SÍ crea; el técnico NO; ni a nombre de otro, ni vacía, ni con campos extra', async () => {
    await assertSucceeds(setDoc(doc(db('bit_admin'), COLP, 'bitp_nueva'), cargaP('bit_admin')));
    await assertSucceeds(setDoc(doc(db('bit_admin'), COLP, 'bitp_solo_termo'), cargaP('bit_admin', { pruebas: [] })));
    await assertFails(setDoc(doc(db('bit_tecnico'), COLP, 'bitp_t'), cargaP('bit_tecnico')));
    await assertFails(setDoc(doc(db('bit_admin'), COLP, 'bitp_otro'), cargaP('bit_tecnico')));
    await assertFails(setDoc(doc(db('bit_admin'), COLP, 'bitp_vacia'), cargaP('bit_admin', { pruebas: [], termografias: [] })));
    await assertFails(setDoc(doc(db('bit_admin'), COLP, 'bitp_extra'), cargaP('bit_admin', { registros: [REG] })));
  });
  test('ni el admin actualiza ni borra', async () => {
    await assertFails(updateDoc(doc(db('bit_admin'), COLP, 'bitp_existente'), { archivo: 'otro.xlsx' }));
    await assertFails(deleteDoc(doc(db('bit_admin'), COLP, 'bitp_existente')));
  });
});

// ── Pestaña 3 · Izaje y transporte: bitacora_izaje_cargas (mismo acceso; el listado admite hasta 20) ──
const COLI = 'bitacora_izaje_cargas';
const cargaI = (uid, extra = {}) => ({
  version: 1, registros: [{ odt: '90000001', subestacion: 'FICTICIA' }], odtSinFila: [],
  archivo: 'IZAJE FICTICIO.xlsx', cargadoPor: { uid, nombre: uid }, cargadoEn: serverTimestamp(), ...extra,
});
const listaI = (d, n) => getDocs(query(collection(d, COLI), orderBy('cargadoEn', 'desc'), limit(n)));

describe('Bitácora izaje · lectura, creación y nada se borra', () => {
  before(async () => {
    await testEnv.withSecurityRulesDisabled(async (c) => {
      await setDoc(doc(c.firestore(), COLI, 'biti_existente'), { ...cargaI('bit_admin'), cargadoEn: Timestamp.now() });
    });
  });
  test('el técnico SÍ lista hasta 20; 21 o sin límite NO; visitante, inactivo y anónimo NO', async () => {
    await assertSucceeds(listaI(db('bit_tecnico'), 20));
    await assertFails(listaI(db('bit_tecnico'), 21));
    await assertFails(getDocs(collection(db('bit_tecnico'), COLI)));
    await assertFails(listaI(db('bit_visit'), 1));
    await assertFails(listaI(db('bit_inact'), 1));
    await assertFails(getDoc(doc(anon(), COLI, 'biti_existente')));
  });
  test('el admin SÍ crea; el técnico NO; ni a nombre de otro, ni vacía, ni con campos extra', async () => {
    await assertSucceeds(setDoc(doc(db('bit_admin'), COLI, 'biti_nueva'), cargaI('bit_admin')));
    await assertFails(setDoc(doc(db('bit_tecnico'), COLI, 'biti_t'), cargaI('bit_tecnico')));
    await assertFails(setDoc(doc(db('bit_admin'), COLI, 'biti_otro'), cargaI('bit_tecnico')));
    await assertFails(setDoc(doc(db('bit_admin'), COLI, 'biti_vacia'), cargaI('bit_admin', { registros: [] })));
    await assertFails(setDoc(doc(db('bit_admin'), COLI, 'biti_extra'), cargaI('bit_admin', { correos: ['x'] })));
  });
  test('ni el admin actualiza ni borra', async () => {
    await assertFails(updateDoc(doc(db('bit_admin'), COLI, 'biti_existente'), { archivo: 'otro.xlsx' }));
    await assertFails(deleteDoc(doc(db('bit_admin'), COLI, 'biti_existente')));
  });
});
