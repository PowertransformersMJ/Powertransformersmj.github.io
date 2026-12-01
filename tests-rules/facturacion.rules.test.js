// ══════════════════════════════════════════════════════════════
// Facturación · datos de los generadores de actas (99 §240, pedido del Ingeniero del 2026-11-30), reglas en el emulador.
//   · facturacion_generadores/{id}: solo un ADMINISTRADOR CON PERFIL activo la lee o la escribe (técnico, AZT —técnico en
//     la lista blanca de firmantes de ODT y lector de indicadores—, visitante, admin inactivo, admin de arranque sin
//     perfil y anónimo, fuera; la consulta de grupo de «versiones» se niega a todos, también al admin); id ∈ los 7; forma exacta (8 campos), huella
//     SHA-256 de `datos` comprobada por la regla (también con tildes, «–» y emojis), quién = su perfil, hora del servidor.
//   · VERSIONES: la vigente nace con versión 1 y sube de a 1, siempre en el MISMO lote que versiones/{n}, que es igual a
//     la vigente y nunca cambia; nada se borra (ni la vigente ni sus versiones, ni por un admin).
//   · el REPOSITORIO de la página (data/facturacion_generadores.js) contra el emulador: guardar, leer, listar y el
//     choque de dos administradores que guardan a la vez (el segundo se niega: «conflicto», porque la versión avanzó);
//     una negativa SIN choque (perfil inactivo en la base) se dice como tal, no como «otra persona guardó» (99 §240);
//     el nombre de quién guarda sale del perfil de la base justo antes (también vacío o no texto, como lo exige la regla).
// Cada caso en las DOS direcciones (L-73/L-78): lo que se niega tiene su control que pasa. Datos INVENTADOS: ninguna
// persona, precio, OT, plantilla ni cédula real. Proyectos `demo-sgm-fac-N` propios (la colección empieza vacía en
// cada escenario; nunca clearFirestore(): el emulador se comparte con las demás pruebas de reglas).
// ══════════════════════════════════════════════════════════════
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import * as SDK from 'firebase/firestore';
import { crearRepositorioFacturacion } from '../assets/js/data/facturacion_generadores.js';

const { doc, setDoc, getDoc, getDocs, deleteDoc, updateDoc, collection, collectionGroup, query, limit, writeBatch, serverTimestamp, Timestamp } = SDK;
const REGLAS = readFileSync('firestore.rules', 'utf8');
const COL = 'facturacion_generadores';

/* ── personas inventadas ─────────────────────────────────────────────────────── */
const P = {
  fac_admin: { rol: 'admin', nombre: 'Admin Facturacion Prueba', email: 'admin.fac@prueba.test' },
  fac_admin2: { rol: 'admin', nombre: 'Otra Admin Facturacion', email: 'admin2.fac@prueba.test' },
  fac_tecnico: { rol: 'tecnico', nombre: 'Tecnico Facturacion Prueba', email: 'tecnico.fac@prueba.test' },
  // AZT inventado: técnico que está en odt_afinia_config/firmantes.azt y es lector de odt_afinia_config/indicadores.
  fac_azt: { rol: 'tecnico', nombre: 'Azt Facturacion Prueba', email: 'azt.fac@prueba.test' },
  fac_visit: { rol: 'visitante', nombre: 'Visitante Facturacion', email: 'visitante.fac@prueba.test' },
  fac_inact: { rol: 'admin', nombre: 'Admin Inactivo Facturacion', email: 'inactivo.fac@prueba.test', activo: false }
};

const entornos = [];
let nProyecto = 0;
/** Un emulador con su propio proyecto (colección vacía) y las personas sembradas. */
async function entorno() {
  const env = await initializeTestEnvironment({ projectId: 'demo-sgm-fac-' + (++nProyecto), firestore: { rules: REGLAS, host: '127.0.0.1', port: 8080 } });
  await env.withSecurityRulesDisabled(async (c) => {
    const d = c.firestore();
    for (const [uid, p] of Object.entries(P)) await setDoc(doc(d, 'usuarios', uid), { email: p.email, rol: p.rol, activo: p.activo ?? true, nombre: p.nombre });
    await setDoc(doc(d, 'admins', 'fac_arranque'), { email: 'arranque.fac@prueba.test' });   // admin de arranque SIN perfil
    await setDoc(doc(d, 'odt_afinia_config', 'firmantes'), { azt: ['fac_azt'], responsable: [] });
    await setDoc(doc(d, 'odt_afinia_config', 'indicadores'), { lectores: ['fac_azt'] });
  });
  entornos.push(env);
  const db = (uid) => (uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore());
  const leer = async (ruta) => { let v; await env.withSecurityRulesDisabled(async (c) => { const s = await getDoc(doc(c.firestore(), ruta)); v = s.exists() ? s.data() : undefined; }); return v; };
  const sembrar = (fn) => env.withSecurityRulesDisabled(async (c) => fn(c.firestore()));
  return { env, db, leer, sembrar };
}
after(async () => { for (const e of entornos) await e.cleanup(); });

/* ── datos inventados con la forma real ──────────────────────────────────────── */
const sha = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
const HEX = 'cd'.repeat(32);
function datosDe(n = 0, relleno = 0) {
  return JSON.stringify({
    catalogo: [{ id: 1, desc: 'Servicio ficticio de prueba – ítem ÑANDÚ ' + n, unidad: 'UND', precio: 1000.5 }],
    ots: [{ matricula: 'TX-PRUEBA-' + n, ot: 'OT-FICTICIA', sn: 'SN-0' }],
    templateB64: 'QUJD'.repeat(relleno),
    __extra: { '01': 'Nombre Ficticio ' + n, '02': '0.000.000' }
  });
}
/** La carga como la escribe la página (sin cargadoEn). */
function carga(uid, version, extra = {}) {
  const datos = extra.datos ?? datosDe(version);
  return {
    datos,
    huella: extra.huella ?? sha(datos),
    bytes: extra.bytes ?? Buffer.byteLength(datos, 'utf8'),
    archivo: extra.archivo ?? { nombre: 'Generador_Ficticio.html', bytes: 4096, sha256: HEX },
    programa: extra.programa ?? { sha256: HEX, igual: true, estilosIguales: true },
    version,
    cargadoPor: extra.cargadoPor ?? { uid, nombre: P[uid] ? P[uid].nombre : '' },
    cargadoEn: extra.cargadoEn ?? serverTimestamp()
  };
}
/** El lote de la página: la vigente y su versión (con `cambios` para sabotear una de las dos). */
function lote(d, id, c, { vigente = c, version = c, n = c.version, sinVersion = false, sinVigente = false } = {}) {
  const b = writeBatch(d);
  if (!sinVigente) b.set(doc(d, COL, id), vigente);
  if (!sinVersion) b.set(doc(d, COL, id, 'versiones', String(n)), version);
  return b.commit();
}

describe('facturacion_generadores · crear y subir versiones (admin con perfil)', () => {
  let E;
  before(async () => { E = await entorno(); });

  test('crea la versión 1 en un lote con versiones/1, y la lee y la lista', async () => {
    const d = E.db('fac_admin');
    await assertSucceeds(lote(d, 'applus', carga('fac_admin', 1)));
    const v = await E.leer(COL + '/applus');
    const v1 = await E.leer(COL + '/applus/versiones/1');
    assert.equal(v.version, 1);
    assert.deepEqual(v1, v, 'la versión es igual a la vigente');
    await assertSucceeds(getDoc(doc(d, COL, 'applus')));
    await assertSucceeds(getDocs(query(collection(d, COL), limit(10))));
    await assertSucceeds(getDoc(doc(d, COL, 'applus', 'versiones', '1')));
    await assertSucceeds(getDocs(query(collection(d, COL, 'applus', 'versiones'), limit(50))));
  });

  test('sube a la versión 2 (otro admin) y la 1 queda igual', async () => {
    const antes = await E.leer(COL + '/applus/versiones/1');
    await assertSucceeds(lote(E.db('fac_admin2'), 'applus', carga('fac_admin2', 2)));
    assert.equal((await E.leer(COL + '/applus')).version, 2);
    assert.equal((await E.leer(COL + '/applus')).cargadoPor.uid, 'fac_admin2');
    assert.deepEqual(await E.leer(COL + '/applus/versiones/1'), antes);
  });

  test('NIEGA: saltar de versión, repetirla o bajarla', async () => {
    const d = E.db('fac_admin');
    await assertFails(lote(d, 'applus', carga('fac_admin', 4)));
    await assertFails(lote(d, 'applus', carga('fac_admin', 2)));
    await assertFails(lote(d, 'applus', carga('fac_admin', 1)));
    await assertSucceeds(lote(d, 'applus', carga('fac_admin', 3)));     // control: la siguiente sí
  });

  test('NIEGA: crear la vigente con una versión distinta de 1', async () => {
    const d = E.db('fac_admin');
    await assertFails(lote(d, 'moto', carga('fac_admin', 2)));
    await assertSucceeds(lote(d, 'moto', carga('fac_admin', 1)));
  });

  test('NIEGA: la vigente sin su versión, o la versión sin la vigente', async () => {
    const d = E.db('fac_admin');
    await assertFails(lote(d, 'cdm-g1', carga('fac_admin', 1), { sinVersion: true }));
    await assertFails(lote(d, 'cdm-g1', carga('fac_admin', 1), { sinVigente: true }));
    await assertFails(setDoc(doc(d, COL, 'cdm-g1', 'versiones', '1'), carga('fac_admin', 1)));
    await assertSucceeds(lote(d, 'cdm-g1', carga('fac_admin', 1)));
  });

  test('NIEGA: una versión distinta de la vigente, o con otro número', async () => {
    const d = E.db('fac_admin');
    const c = carga('fac_admin', 1);
    await assertFails(lote(d, 'tys-g2', c, { version: carga('fac_admin', 1, { datos: datosDe(99) }) }));
    await assertFails(lote(d, 'tys-g2', c, { n: 2 }));
    await assertFails(lote(d, 'tys-g2', c, { n: '01' }));
    await assertSucceeds(lote(d, 'tys-g2', c));
  });

  test('NIEGA: un id que no es de los 7', async () => {
    const d = E.db('fac_admin');
    await assertFails(lote(d, 'otro-generador', carga('fac_admin', 1)));
    await assertFails(getDoc(doc(d, COL, 'otro-generador')));
  });

  test('NADA SE BORRA ni se edita a mano: ni la vigente ni sus versiones', async () => {
    const d = E.db('fac_admin');
    await assertFails(deleteDoc(doc(d, COL, 'applus')));
    await assertFails(deleteDoc(doc(d, COL, 'applus', 'versiones', '1')));
    await assertFails(updateDoc(doc(d, COL, 'applus', 'versiones', '1'), { version: 1 }));
    await assertFails(setDoc(doc(d, COL, 'applus', 'versiones', '1'), carga('fac_admin', 1)));
    await assertFails(updateDoc(doc(d, COL, 'applus'), { programa: { sha256: HEX, igual: false, estilosIguales: false } }));
    assert.ok(await E.leer(COL + '/applus/versiones/1'));
  });

  test('NIEGA: listar sin tope o con tope mayor que 10 (y versiones con más de 50)', async () => {
    const d = E.db('fac_admin');
    await assertFails(getDocs(collection(d, COL)));
    await assertFails(getDocs(query(collection(d, COL), limit(11))));
    await assertFails(getDocs(query(collection(d, COL, 'applus', 'versiones'), limit(51))));
    await assertSucceeds(getDocs(query(collection(d, COL), limit(10))));
  });
});

describe('facturacion_generadores · forma exacta de la carga', () => {
  let E;
  let k = 0;
  before(async () => { E = await entorno(); });
  // Cada sabotaje en un generador «limpio» (versión 1) y su control en otro proyecto no hace falta: el control
  // es la carga sin cambios (la última prueba).
  const ids = ['applus', 'cdm-g1', 'tys-g2', 'tys-g3', 'moto', 'pls-rco', 'aceite-cidet-cdm'];
  const intento = (cambios) => lote(E.db('fac_admin'), ids[(k++) % ids.length], { ...carga('fac_admin', 1), ...cambios });

  test('NIEGA: huella que no es la SHA-256 de los datos (o en mayúsculas, o corta)', async () => {
    await assertFails(intento({ huella: sha('otro texto') }));
    await assertFails(intento({ huella: sha(datosDe(1)).toUpperCase() }));
    await assertFails(intento({ huella: sha(datosDe(1)).slice(0, 63) }));
  });
  test('NIEGA: campos de más o de menos, y tipos cambiados', async () => {
    await assertFails(intento({ extra: 1 }));
    const { programa, ...sinPrograma } = carga('fac_admin', 1);
    await assertFails(lote(E.db('fac_admin'), 'applus', sinPrograma));
    await assertFails(intento({ version: '1' }));
    await assertFails(intento({ datos: 12 }));
    await assertFails(intento({ bytes: 3 }));
    await assertFails(intento({ bytes: 1000001 }));
  });
  test('NIEGA: el archivo de origen y la comparación del programa con otra forma', async () => {
    await assertFails(intento({ archivo: { nombre: 'carpeta/Generador.html', bytes: 10, sha256: HEX } }));
    await assertFails(intento({ archivo: { nombre: '', bytes: 10, sha256: HEX } }));
    await assertFails(intento({ archivo: { nombre: 'G.html', bytes: 0, sha256: HEX } }));
    await assertFails(intento({ archivo: { nombre: 'G.html', bytes: 10, sha256: 'xyz' } }));
    await assertFails(intento({ archivo: { nombre: 'G.html', bytes: 10, sha256: HEX, extra: true } }));
    await assertFails(intento({ programa: { sha256: HEX, igual: 'si', estilosIguales: true } }));
    await assertFails(intento({ programa: { sha256: HEX, igual: true } }));
  });
  test('NIEGA: firmar como otra persona o con la hora del navegador', async () => {
    await assertFails(intento({ cargadoPor: { uid: 'fac_admin2', nombre: P.fac_admin2.nombre } }));
    await assertFails(intento({ cargadoPor: { uid: 'fac_admin', nombre: 'Otro Nombre' } }));
    await assertFails(intento({ cargadoEn: Timestamp.now() }));
  });
  test('control: la misma carga sin sabotaje entra', async () => {
    await assertSucceeds(lote(E.db('fac_admin'), 'aceite-cidet-cdm', carga('fac_admin', 1)));
  });
});

describe('facturacion_generadores · huella con tildes y tamaño real', () => {
  let E;
  before(async () => { E = await entorno(); });
  test('la huella de la regla es la SHA-256 del texto en UTF-8 (tildes, «–», «“”», emojis)', async () => {
    const datos = JSON.stringify({ a: 'Mantenimiento – ÑAÑO “prueba” ° µ 😀 文字', b: [1, 2.5, null, true] });
    await assertSucceeds(lote(E.db('fac_admin'), 'applus', carga('fac_admin', 1, { datos })));
    // Una huella calculada con otra codificación (latin1) no pasa.
    const malo = createHash('sha256').update(Buffer.from(datos, 'latin1')).digest('hex');
    await assertFails(lote(E.db('fac_admin'), 'moto', carga('fac_admin', 1, { datos, huella: malo })));
  });
  test('una carga del tamaño del mayor generador (~300 KB) entra', async () => {
    const datos = datosDe(7, 75000);
    assert.ok(datos.length > 300000);
    await assertSucceeds(lote(E.db('fac_admin'), 'pls-rco', carga('fac_admin', 1, { datos })));
  });
});

describe('facturacion_generadores · quién puede', () => {
  let E;
  before(async () => {
    E = await entorno();
    await assertSucceeds(lote(E.db('fac_admin'), 'applus', carga('fac_admin', 1)));
  });
  for (const uid of ['fac_tecnico', 'fac_azt', 'fac_visit', 'fac_inact', 'fac_arranque', null]) {
    test(`NIEGA leer, listar y escribir a ${uid || 'anónimo'}`, async () => {
      const d = E.db(uid);
      await assertFails(getDoc(doc(d, COL, 'applus')));
      await assertFails(getDocs(query(collection(d, COL), limit(10))));
      await assertFails(getDoc(doc(d, COL, 'applus', 'versiones', '1')));
      await assertFails(getDocs(query(collection(d, COL, 'applus', 'versiones'), limit(10))));
      await assertFails(getDocs(query(collectionGroup(d, 'versiones'), limit(10))));
      await assertFails(lote(d, 'moto', carga(uid || 'x', 1)));
      await assertFails(lote(d, 'applus', carga(uid || 'x', 2)));
    });
  }
  test('control: el admin con perfil sí', async () => {
    await assertSucceeds(getDoc(doc(E.db('fac_admin'), COL, 'applus')));
    await assertSucceeds(getDocs(query(collection(E.db('fac_admin'), COL, 'applus', 'versiones'), limit(10))));
  });
  test('la consulta de GRUPO de «versiones» (todas las de todos los generadores) se niega también al admin', async () => {
    await assertFails(getDocs(query(collectionGroup(E.db('fac_admin'), 'versiones'), limit(10))));
  });
});

describe('facturacion_generadores · el repositorio de la página contra el emulador', () => {
  let E;
  before(async () => { E = await entorno(); });
  const sesionDe = (uid, extra = {}) => () => ({ user: { uid }, role: P[uid].rol, profile: { nombre: P[uid].nombre, rol: P[uid].rol, activo: true, ...extra } });
  const repoDe = (uid, extra) => crearRepositorioFacturacion({ sdk: SDK, db: E.db(uid), sesion: sesionDe(uid, extra) });
  const cargaPagina = (id, n) => {
    const datosTexto = datosDe(n);
    return { id, datosTexto, huella: sha(datosTexto), bytes: Buffer.byteLength(datosTexto), archivo: { nombre: 'G.html', bytes: 9, sha256: HEX }, programa: { sha256: HEX, igual: n % 2 === 0, estilosIguales: true } };
  };

  test('guardar (versión 1 y 2), leer y listar', async () => {
    const r = repoDe('fac_admin');
    assert.equal(await r.leer('tys-g3'), null);
    assert.equal(await r.guardar(cargaPagina('tys-g3', 1), null), 1);
    const v1 = await r.leer('tys-g3');
    assert.equal(v1.version, 1);
    assert.equal(typeof v1.cargadoEnMs, 'number');
    assert.equal(await r.guardar(cargaPagina('tys-g3', 2), v1), 2);
    const lista = await r.listar();
    assert.deepEqual(Object.keys(lista), ['tys-g3']);
    assert.equal(lista['tys-g3'].version, 2);
    assert.equal(lista['tys-g3'].programa.igual, true);
    assert.equal(JSON.parse(lista['tys-g3'].datos).__extra['01'], 'Nombre Ficticio 2');
  });

  test('dos administradores guardan a la vez: el segundo se niega como «conflicto» (la versión avanzó) y se le pide recargar', async () => {
    const a = repoDe('fac_admin');
    const b = repoDe('fac_admin2');
    const visto = await a.leer('tys-g3');
    const vistoB = await b.leer('tys-g3');
    assert.equal(await a.guardar(cargaPagina('tys-g3', 3), visto), 3);
    await assert.rejects(b.guardar(cargaPagina('tys-g3', 4), vistoB), (e) => e.codigo === 'conflicto' && /otra persona/i.test(e.message) && /recargue/i.test(e.message));
    assert.equal((await E.leer(COL + '/tys-g3')).version, 3);
  });

  test('una negativa SIN choque (perfil inactivo en la base, aunque la sesión diga admin) NO se explica como «otra persona guardó»', async () => {
    const r = crearRepositorioFacturacion({ sdk: SDK, db: E.db('fac_inact'), sesion: () => ({ user: { uid: 'fac_inact' }, role: 'admin', profile: { nombre: P.fac_inact.nombre, rol: 'admin', activo: true } }) });
    await assert.rejects(r.guardar(cargaPagina('moto', 1), null), (e) => e.codigo === 'sin_permiso' && /no aceptó el guardado/.test(e.message) && /perfil de administrador esté activo/.test(e.message) && !/otra persona/i.test(e.message));
    assert.equal(await E.leer(COL + '/moto'), undefined);
  });

  test('quién guarda: el nombre del perfil de la BASE leído justo antes (no el de la sesión); vacío o no texto, como la regla', async () => {
    // La sesión trae un nombre viejo; la base, el actual: se guarda el de la base (la regla lo compara con profile()).
    const viejo = repoDe('fac_admin', { nombre: 'Nombre Viejo De Sesion' });
    assert.equal(await viejo.guardar(cargaPagina('pls-rco', 1), null), 1);
    assert.deepEqual((await E.leer(COL + '/pls-rco')).cargadoPor, { uid: 'fac_admin', nombre: P.fac_admin.nombre });
    // Perfil sin «nombre»: '' (profile().get('nombre', '')).
    await E.sembrar((d) => setDoc(doc(d, 'usuarios', 'fac_sinnombre'), { email: 'sinnombre.fac@prueba.test', rol: 'admin', activo: true }));
    const sinNombre = crearRepositorioFacturacion({ sdk: SDK, db: E.db('fac_sinnombre'), sesion: () => ({ user: { uid: 'fac_sinnombre' }, role: 'admin', profile: { rol: 'admin', activo: true, nombre: 'Otro' } }) });
    const v1 = await sinNombre.leer('pls-rco');
    assert.equal(await sinNombre.guardar(cargaPagina('pls-rco', 2), v1), 2);
    assert.deepEqual((await E.leer(COL + '/pls-rco')).cargadoPor, { uid: 'fac_sinnombre', nombre: '' });
    // «nombre» que no es texto: el mismo valor (la regla lo exige igual); la pantalla no lo pinta.
    await E.sembrar((d) => setDoc(doc(d, 'usuarios', 'fac_numero'), { email: 'numero.fac@prueba.test', rol: 'admin', activo: true, nombre: 12345 }));
    const numero = crearRepositorioFacturacion({ sdk: SDK, db: E.db('fac_numero'), sesion: () => ({ user: { uid: 'fac_numero' }, role: 'admin', profile: { rol: 'admin', activo: true } }) });
    const v2 = await numero.leer('pls-rco');
    assert.equal(await numero.guardar(cargaPagina('pls-rco', 3), v2), 3);
    assert.deepEqual((await E.leer(COL + '/pls-rco')).cargadoPor, { uid: 'fac_numero', nombre: 12345 });
  });

  test('el repositorio no deja pasar a un técnico ni a un admin sin perfil (antes de ir a la base)', async () => {
    await assert.rejects(repoDe('fac_tecnico').listar(), (e) => e.codigo === 'sin_permiso');
    await assert.rejects(repoDe('fac_admin', { legacy: true }).listar(), (e) => e.codigo === 'sin_permiso' && /perfil/.test(e.message));
  });
});
