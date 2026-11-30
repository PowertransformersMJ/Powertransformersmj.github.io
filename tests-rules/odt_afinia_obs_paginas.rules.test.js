// ══════════════════════════════════════════════════════════════
// Firma de ODT Afinia · «POR SUBSANAR» · LA LISTA POR PÁGINAS (99 §233.13, 2026-11-30), reglas en el emulador.
// La regla de odt_afinia_obs deja listar con limit ≤ 50 (y NO cambia). En producción ya había más de 50 obs y las más viejas no
// se veían: listar() (data/odt_afinia_obs.js) ahora lee por páginas de 50 con startAfter (el último documento de la página
// anterior). Aquí se comprueba que la REGLA acepta esa consulta paginada:
//   · el AZT asignado: where('lectores','array-contains', uid) + orderBy('creadoEn','desc') + startAfter + limit(50);
//   · el admin con perfil: orderBy('creadoEn','desc') + startAfter + limit(50);
//   · el repositorio de la página (listar) sobre el emulador con el SDK real: el AZT ve sus 120 y el admin todas, sin tope;
//   · en las DOS direcciones (L-73/L-78): con startAfter, limit 51, el AZT sin su filtro, otro técnico, un visitante y un
//     anónimo se niegan.
// Las horas de creadoEn se repiten de a tres a propósito: el corte entre páginas cae en medio de un empate y aun así no se
// salta ni se repite ninguna (startAfter con el documento sigue también su nombre).
// Prefijo `op_`; nunca clearFirestore(). Datos INVENTADOS: ningún uid, correo, nombre ni N.º de ODT real.
// ══════════════════════════════════════════════════════════════
import { readFileSync } from 'node:fs';
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import * as SDK from 'firebase/firestore';
import { crearRepositorioObs } from '../assets/js/data/odt_afinia_obs.js';

const { doc, setDoc, getDocs, collection, query, where, orderBy, limit, startAfter, writeBatch, Timestamp } = SDK;
let testEnv;

/* ── personas inventadas ─────────────────────────────────────────────────────── */
const P = {
  op_admin: { rol: 'admin', nombre: 'Admin Paginas Prueba', email: 'admin.paginas@prueba.test' },
  op_azt: { rol: 'tecnico', nombre: 'Azt Paginas Prueba', email: 'azt.paginas@prueba.test' },
  op_azt2: { rol: 'tecnico', nombre: 'Azt Paginas Otro', email: 'azt.paginas.otro@prueba.test' },
  op_otro: { rol: 'tecnico', nombre: 'Tecnico Paginas Prueba', email: 'tecnico.paginas@prueba.test' },
  op_visit: { rol: 'visitante', nombre: 'Visitante Paginas Prueba', email: 'visitante.paginas@prueba.test' }
};
const plano = (uid) => testEnv.authenticatedContext(uid).firestore();
const anon = () => testEnv.unauthenticatedContext().firestore();
async function sembrar(fn) { await testEnv.withSecurityRulesDisabled(async (c) => fn(c.firestore())); }

/* ── obs sembradas (sin reglas): 120 del AZT y 5 de otro AZT ─────────────────── */
const N_AZT = 120;
const N_AZT2 = 5;
const BASE_MS = Date.UTC(2026, 9, 1, 12, 0, 0);
const ID = (pre, i) => pre + String(i).padStart(20 - pre.length, '0');      // 20 alfanuméricos
const idsAzt = Array.from({ length: N_AZT }, (_, i) => ID('oppag', i));
const idsAzt2 = Array.from({ length: N_AZT2 }, (_, i) => ID('oppagdos', i));
function obsDe(i, lector) {
  return {
    nro: '9' + String(i).padStart(7, '0'), subestacion: 'S/E Prueba Paginas', equipo: 'TR-Prueba', fechaPrevista: '15/11/2026',
    azt: { uid: lector, nombre: P[lector].nombre, correo: P[lector].email }, lectores: [lector], estado: 'ABIERTA',
    resumen: { 0: 'PENDIENTE' }, creadoPor: { uid: 'op_admin', nombre: P.op_admin.nombre },
    // De a tres con la MISMA hora: el corte entre páginas (50, 100) cae en medio de un empate.
    creadoEn: Timestamp.fromMillis(BASE_MS + Math.floor(i / 3) * 1000), rev: 0
  };
}

const LIM = 50;
/** Recorre una consulta por páginas como listar(): cada página con assertSucceeds; devuelve los ids y el tamaño de cada una. */
async function recorrer(db, filtros, { tam = LIM } = {}) {
  const col = collection(db, 'odt_afinia_obs');
  const ids = []; const paginas = [];
  let ultimo = null;
  for (let p = 0; p < 40; p++) {
    const q = ultimo ? query(col, ...filtros(), startAfter(ultimo), limit(tam)) : query(col, ...filtros(), limit(tam));
    const r = await assertSucceeds(getDocs(q));
    paginas.push(r.docs.length);
    ids.push(...r.docs.map((x) => x.id));
    if (r.docs.length < tam) break;
    ultimo = r.docs[r.docs.length - 1];
  }
  return { ids, paginas };
}
/** Cuántas obs de la colección tienen creadoEn (las que entran en orderBy('creadoEn')), leído sin reglas. */
async function totalConHora() {
  let n = 0;
  await testEnv.withSecurityRulesDisabled(async (c) => {
    const r = await getDocs(collection(c.firestore(), 'odt_afinia_obs'));
    n = r.docs.filter((x) => x.data().creadoEn instanceof Timestamp).length;
  });
  return n;
}
/** Un cursor válido de la consulta del AZT (la última de su primera página), para las negativas. */
async function cursorDelAzt(db) {
  const r = await getDocs(query(collection(db, 'odt_afinia_obs'), where('lectores', 'array-contains', 'op_azt'), orderBy('creadoEn', 'desc'), limit(LIM)));
  return r.docs[r.docs.length - 1];
}

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'demo-sgm-rules',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 }
  });
  await sembrar(async (d) => {
    for (const [uid, p] of Object.entries(P)) {
      await setDoc(doc(d, 'usuarios', uid), { email: p.email, rol: p.rol, activo: true, nombre: p.nombre });
    }
    const b = writeBatch(d);
    idsAzt.forEach((id, i) => b.set(doc(d, 'odt_afinia_obs', id), obsDe(i, 'op_azt')));
    idsAzt2.forEach((id, i) => b.set(doc(d, 'odt_afinia_obs', id), obsDe(i, 'op_azt2')));
    await b.commit();
  });
});
after(async () => { if (testEnv) await testEnv.cleanup(); });

// ═════════════════════════════════════════════════════════════════════════════
describe('la consulta paginada (startAfter + limit 50) la acepta la regla', () => {
  test('el AZT asignado: 3 páginas (50 + 50 + 20), sus 120 en orden, sin saltar ni repetir en los empates', async () => {
    const az = plano('op_azt');
    const r = await recorrer(az, () => [where('lectores', 'array-contains', 'op_azt'), orderBy('creadoEn', 'desc')]);
    assert.deepEqual(r.paginas, [50, 50, 20]);
    assert.deepEqual(r.ids, [...idsAzt].reverse(), 'de la más nueva a la más vieja; en un empate, por nombre (desc)');
  });
  test('el admin con perfil: todas las obs con hora, por páginas, sin repetir; están las 125 sembradas', async () => {
    const ad = plano('op_admin');
    const r = await recorrer(ad, () => [orderBy('creadoEn', 'desc')]);
    assert.equal(new Set(r.ids).size, r.ids.length, 'ninguna repetida');
    assert.equal(r.ids.length, await totalConHora());
    for (const id of [...idsAzt, ...idsAzt2]) assert.ok(r.ids.includes(id), id);
    assert.ok(r.paginas.length >= 3, 'más de dos páginas: ' + r.paginas.join(' + '));
    assert.ok(r.paginas.slice(0, -1).every((n) => n === LIM) && r.paginas.at(-1) < LIM);
  });
  test('el repositorio de la página (listar) con el SDK real: el AZT ve sus 120 y el admin todas, sin tope', async () => {
    let consultas = 0;
    const sdk = { ...SDK, getDocsFromServer: (q) => { consultas++; return SDK.getDocsFromServer(q); } };
    const repo = (uid, esAdmin) => crearRepositorioObs({ sdk, db: plano(uid), sesion: () => ({ uid, nombre: P[uid].nombre, esAdmin, legacy: false }) });
    const azt = await repo('op_azt', false).listar();
    assert.equal(azt.tope, false);
    assert.equal(consultas, 3, 'tres páginas: 50 + 50 + 20');
    assert.deepEqual(azt.lista.map((o) => o.id), [...idsAzt].reverse());
    assert.ok(azt.lista.every((o) => Number.isFinite(o.creadoEnMs)));
    const adm = await repo('op_admin', true).listar();
    assert.equal(adm.tope, false);
    assert.equal(adm.lista.length, await totalConHora());
    for (const id of [...idsAzt, ...idsAzt2]) assert.ok(adm.lista.some((o) => o.id === id), id);
    // El otro AZT solo ve las suyas.
    assert.deepEqual((await repo('op_azt2', false).listar()).lista.map((o) => o.id), [...idsAzt2].reverse());
  });
});

describe('las negativas siguen negadas con startAfter (cada una con su control arriba)', () => {
  test('limit 51 se niega (al AZT y al admin) aunque vaya con startAfter', async () => {
    const az = plano('op_azt');
    const c = await cursorDelAzt(az);
    await assertFails(getDocs(query(collection(az, 'odt_afinia_obs'), where('lectores', 'array-contains', 'op_azt'), orderBy('creadoEn', 'desc'), startAfter(c), limit(51))));
    await assertSucceeds(getDocs(query(collection(az, 'odt_afinia_obs'), where('lectores', 'array-contains', 'op_azt'), orderBy('creadoEn', 'desc'), startAfter(c), limit(50))));
    const ad = plano('op_admin');
    const t = Timestamp.fromMillis(BASE_MS + 20000);
    await assertFails(getDocs(query(collection(ad, 'odt_afinia_obs'), orderBy('creadoEn', 'desc'), startAfter(t), limit(51))));
    await assertSucceeds(getDocs(query(collection(ad, 'odt_afinia_obs'), orderBy('creadoEn', 'desc'), startAfter(t), limit(50))));
  });
  test('el AZT sin su filtro, otro técnico, un visitante y un anónimo no paginan las obs ajenas', async () => {
    const t = Timestamp.fromMillis(BASE_MS + 20000);
    const az = plano('op_azt');
    await assertFails(getDocs(query(collection(az, 'odt_afinia_obs'), orderBy('creadoEn', 'desc'), startAfter(t), limit(50))));
    for (const d of [plano('op_otro'), plano('op_visit'), anon()]) {
      await assertFails(getDocs(query(collection(d, 'odt_afinia_obs'), where('lectores', 'array-contains', 'op_azt'), orderBy('creadoEn', 'desc'), startAfter(t), limit(50))));
      await assertFails(getDocs(query(collection(d, 'odt_afinia_obs'), orderBy('creadoEn', 'desc'), startAfter(t), limit(50))));
    }
    // Control: otro técnico sí corre SU consulta paginada (no le trae nada: no es lector de ninguna).
    const r = await assertSucceeds(getDocs(query(collection(plano('op_otro'), 'odt_afinia_obs'), where('lectores', 'array-contains', 'op_otro'), orderBy('creadoEn', 'desc'), startAfter(t), limit(50))));
    assert.equal(r.docs.length, 0);
  });
});
