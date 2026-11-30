// Firma de ODT Afinia · «POR SUBSANAR» · LA LISTA SIN EL TOPE DE 50 (99 §233.13, 2026-11-30). La regla deja pedir hasta
// 50 obs por consulta y en producción ya había más de 50: las más viejas no se veían en la lista, ni en el contador de la
// pestaña, ni en «Descargar Excel». Ahora listar() lee por PÁGINAS de 50 con startAfter (el último documento de la página
// anterior) hasta una incompleta, con un tope de seguridad de PAGINAS_LISTADO_OBS páginas (2.000 obs). Aquí, sobre el doble
// de Firestore (sin red), con un startAfter como el del SDK:
//   · 65, exactamente 50 y exactamente 100 obs, del AZT y del admin: todas, sin repetir, en orden, con la MISMA primera
//     consulta de antes (where/orderBy/limit 50) y el cursor (startAfter) desde la segunda;
//   · el tope de seguridad: con 1.999 no se llega; con 2.000 y con 2.001 se leen 2.000 y queda tope: true;
//   · un SDK SIN startAfter (el doble tal cual): no se rompe, lee UNA página como antes (50 y tope: true);
//   · un error en la 2.ª página (sin permiso, sin red): el mismo ErrorOdt que en la 1.ª y ninguna lista a medias; al
//     admin, si una de sus dos consultas falla, la otra deja de pedir páginas;
//   · el contador de la pestaña y la pantalla cuentan las 65; con el tope, la pantalla dice la cifra que se ve («2.000»,
//     no «50»), ANTES de la lista y sin llamarlas «las más recientes».
// Lo que el doble NO hace (evaluar reglas) lo prueban en el emulador tests-rules/odt_afinia_obs.rules.test.js y
// tests-rules/odt_afinia_obs_paginas.rules.test.js.
// Datos INVENTADOS (repo público): N.º que empiezan por 9, personas de prueba.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { crearDomFalso, crearFirestoreFalso, TS } from './odt_afinia_ui_dobles.js';
import { crearRepositorioObs, PAGINAS_LISTADO_OBS } from '../assets/js/data/odt_afinia_obs.js';
import { ErrorOdt } from '../assets/js/data/odt_afinia_lotes.js';
import { TOPES_OBS } from '../assets/js/domain/odt_afinia_obs.js';

// Lección §234.6: la preparación de raíz va ANTES de todo describe y de todo await de nivel superior (Node 20, el del CI).
let guardado;
before(() => { guardado = globalThis.document; globalThis.document = crearDomFalso(); });
after(() => { if (guardado === undefined) delete globalThis.document; else globalThis.document = guardado; });

const { montarListaObs, contarDeMiLado } = await import('../assets/js/ui/odt-afinia/por-subsanar.js');

const ADMIN = { uid: 'uid-admin-pag-prueba', nombre: 'Admin Pagina Prueba', rol: 'admin', esAdmin: true, legacy: false };
const AZT = { uid: 'uid-azt-pag-prueba', nombre: 'Azt Pagina Prueba', rol: 'tecnico', esAdmin: false, legacy: false };
const AZT2 = { uid: 'uid-azt2-pag-prueba', nombre: 'Otro Azt Pagina', rol: 'tecnico', esAdmin: false, legacy: false };

const idObs = (pre, i) => pre + String(i).padStart(20 - pre.length, '0');
/** `n` obs ABIERTAS del lector, cada una con UN punto PENDIENTE; creadoEn crece con `i` (la más nueva es la última). */
function sembrar(fs, n, lector, pre = 'ObsPag') {
  const ids = [];
  for (let i = 0; i < n; i++) {
    const id = idObs(pre, i);
    fs.poner('odt_afinia_obs/' + id, {
      nro: '9' + String(i).padStart(7, '0'), subestacion: 'S/E Prueba Pagina', equipo: 'TR-Prueba', fechaPrevista: '15/11/2026',
      azt: { uid: lector, nombre: 'Lector De Prueba', correo: 'lector@prueba.test' }, lectores: [lector], estado: 'ABIERTA',
      resumen: { 0: 'PENDIENTE' }, creadoPor: { uid: ADMIN.uid, nombre: ADMIN.nombre }, creadoEn: TS, rev: 0
    });
    ids.push(id);
  }
  return ids;
}

/**
 * El doble con startAfter, como el SDK: startAfter(snapshot) sigue al documento de ESE snapshot en el orden de la consulta
 * (el doble ordena igual en cada consulta). Anota cada consulta tal como se pidió.
 * `falla` {en, codigo, de}: la consulta número `en` (contando solo las de `de`: 'suyas' = con where, 'todas' = sin where,
 * o cualquiera si falta) lanza un error de Firebase con ese `code`. `esperaMs`: cada respuesta tarda eso (las dos
 * consultas del admin se intercalan, como en la red).
 */
function conStartAfter(fs, { falla = null, esperaMs = 0 } = {}) {
  const consultas = [];
  const ejecutar = async (q) => {
    consultas.push(q);
    if (falla) {
      const tipo = (x) => (x.filtros[0].t === 'where' ? 'suyas' : 'todas');
      const n = consultas.filter((x) => !falla.de || tipo(x) === falla.de).length;
      if ((!falla.de || tipo(q) === falla.de) && n === falla.en) throw Object.assign(new Error('falla de prueba'), { code: falla.codigo });
    }
    if (esperaMs) await new Promise((r) => setTimeout(r, esperaMs));
    let docs = fs.F._ejecutar({ col: q.col, filtros: q.filtros.filter((f) => f.t !== 'startAfter' && f.t !== 'limit') }).docs;
    const cursor = q.filtros.find((f) => f.t === 'startAfter');
    if (cursor) {
      const i = docs.findIndex((x) => x.id === cursor.id);
      assert.ok(i >= 0, 'el cursor es un documento de la consulta');
      docs = docs.slice(i + 1);
    }
    const lim = q.filtros.find((f) => f.t === 'limit');
    if (lim) docs = docs.slice(0, lim.n);
    return { docs, size: docs.length, empty: !docs.length };
  };
  const F = {
    ...fs.F,
    startAfter: (snap) => ({ t: 'startAfter', id: snap.id }),
    getDocs: async (q) => ejecutar(q),
    getDocsFromServer: async (q) => ejecutar(q)
  };
  return { F, consultas };
}

const repoCon = (fs, F, s) => crearRepositorioObs({ sdk: F, db: fs.db, sesion: () => s, tiempoLoteMs: 30 });
const DEL_AZT = (uid) => [{ t: 'where', campo: 'lectores', opr: 'array-contains', valor: uid }, { t: 'orderBy', campo: 'creadoEn', dir: 'desc' }];
const DE_TODAS = [{ t: 'orderBy', campo: 'creadoEn', dir: 'desc' }];
const LIMITE = { t: 'limit', n: 50 };
const tras = (id) => ({ t: 'startAfter', id });
const alReves = (ids) => [...ids].reverse();

describe('las constantes: páginas de 50 (lo que deja la regla) y tope de seguridad de 2.000', () => {
  test('TOPES_OBS.listado sigue en 50 y PAGINAS_LISTADO_OBS es 40', () => {
    assert.equal(TOPES_OBS.listado, 50);
    assert.equal(PAGINAS_LISTADO_OBS, 40);
    assert.equal(TOPES_OBS.listado * PAGINAS_LISTADO_OBS, 2000);
  });
});

describe('AZT: todas sus ODT, por páginas de 50', () => {
  test('65 obs (más de una página): 2 páginas (50 + 15), todas en orden, sin repetir, sin tope', async () => {
    const fs = crearFirestoreFalso();
    const ids = sembrar(fs, 65, AZT.uid);
    const { F, consultas } = conStartAfter(fs);
    const r = await repoCon(fs, F, AZT).listar();
    assert.equal(r.tope, false);
    assert.deepEqual(r.lista.map((o) => o.id), alReves(ids), 'las 65, de la más nueva a la más vieja');
    assert.equal(new Set(r.lista.map((o) => o.id)).size, 65);
    assert.deepEqual(consultas.map((q) => q.filtros), [
      [...DEL_AZT(AZT.uid), LIMITE],                       // la primera, IGUAL a la de antes
      [...DEL_AZT(AZT.uid), tras(ids[15]), LIMITE]          // la segunda sigue a la última de la primera
    ]);
    assert.ok(consultas.every((q) => q.col === 'odt_afinia_obs'));
  });
  test('exactamente 50: la segunda página viene vacía y NO hay tope (antes decía «las 50 más recientes»)', async () => {
    const fs = crearFirestoreFalso();
    const ids = sembrar(fs, 50, AZT.uid);
    const { F, consultas } = conStartAfter(fs);
    const r = await repoCon(fs, F, AZT).listar();
    assert.deepEqual([r.lista.length, r.tope, consultas.length], [50, false, 2]);
    assert.deepEqual(r.lista.map((o) => o.id), alReves(ids));
    assert.deepEqual(consultas[1].filtros, [...DEL_AZT(AZT.uid), tras(ids[0]), LIMITE]);
  });
  test('exactamente 100: 3 páginas (50 + 50 + 0), las 100 en orden, sin tope', async () => {
    const fs = crearFirestoreFalso();
    const ids = sembrar(fs, 100, AZT.uid);
    const { F, consultas } = conStartAfter(fs);
    const r = await repoCon(fs, F, AZT).listar();
    assert.deepEqual([r.lista.length, r.tope, consultas.length], [100, false, 3]);
    assert.deepEqual(r.lista.map((o) => o.id), alReves(ids));
    assert.deepEqual(consultas.map((q) => q.filtros.find((f) => f.t === 'startAfter') || null), [null, tras(ids[50]), tras(ids[0])]);
  });
  test('solo las suyas: las de otro AZT no entran (y a él tampoco le llegan las de este)', async () => {
    const fs = crearFirestoreFalso();
    const suyas = sembrar(fs, 60, AZT.uid);
    const ajenas = sembrar(fs, 7, AZT2.uid, 'ObsAjena');
    const { F } = conStartAfter(fs);
    assert.deepEqual((await repoCon(fs, F, AZT).listar()).lista.map((o) => o.id), alReves(suyas));
    assert.deepEqual((await repoCon(fs, F, AZT2).listar()).lista.map((o) => o.id), alReves(ajenas));
  });
});

describe('admin: además TODAS, por páginas de 50; sin repetir las que también son suyas', () => {
  test('65 de dos AZT + 3 donde el admin es el lector: 68, sin repetir; sus consultas siguen la misma forma', async () => {
    const fs = crearFirestoreFalso();
    const a = sembrar(fs, 40, AZT.uid, 'ObsUno');
    const b = sembrar(fs, 25, AZT2.uid, 'ObsDos');
    const c = sembrar(fs, 3, ADMIN.uid, 'ObsTres');
    const { F, consultas } = conStartAfter(fs);
    const r = await repoCon(fs, F, ADMIN).listar();
    assert.equal(r.tope, false);
    assert.equal(r.lista.length, 68);
    assert.deepEqual(new Set(r.lista.map((o) => o.id)), new Set([...a, ...b, ...c]));
    // La suya (1 página: 3 obs) y la de todas (2 páginas: 50 + 18), corriendo a la vez.
    const suyas = consultas.filter((q) => q.filtros[0].t === 'where');
    const todas = consultas.filter((q) => q.filtros[0].t === 'orderBy');
    assert.deepEqual(suyas.map((q) => q.filtros), [[...DEL_AZT(ADMIN.uid), LIMITE]]);
    assert.equal(todas.length, 2);
    assert.deepEqual(todas[0].filtros, [...DE_TODAS, LIMITE], 'la primera, IGUAL a la de antes');
    assert.deepEqual(todas[1].filtros.map((f) => f.t), ['orderBy', 'startAfter', 'limit']);
  });
  test('exactamente 50 y exactamente 100 en total: todas, sin tope', async () => {
    for (const n of [50, 100]) {
      const fs = crearFirestoreFalso();
      const ids = sembrar(fs, n, AZT.uid);
      const { F, consultas } = conStartAfter(fs);
      const r = await repoCon(fs, F, ADMIN).listar();
      assert.deepEqual([r.lista.length, r.tope], [n, false], n + ' obs');
      assert.deepEqual(r.lista.map((o) => o.id), alReves(ids));
      assert.equal(consultas.filter((q) => q.filtros[0].t === 'orderBy').length, n / 50 + 1, n + ': la última página viene vacía');
    }
  });
});

describe('tope de seguridad: PAGINAS_LISTADO_OBS páginas (2.000 obs)', () => {
  test('1.999: 40 páginas, la última incompleta: todas y sin tope', async () => {
    const fs = crearFirestoreFalso();
    sembrar(fs, 1999, AZT.uid);
    const { F, consultas } = conStartAfter(fs);
    const r = await repoCon(fs, F, AZT).listar();
    assert.deepEqual([r.lista.length, r.tope, consultas.length], [1999, false, 40]);
  });
  test('2.000 y 2.001: se leen 2.000 (las más nuevas) en 40 páginas y queda tope: true (puede haber más)', async () => {
    for (const n of [2000, 2001]) {
      const fs = crearFirestoreFalso();
      const ids = sembrar(fs, n, AZT.uid);
      const { F, consultas } = conStartAfter(fs);
      const r = await repoCon(fs, F, AZT).listar();
      assert.deepEqual([r.lista.length, r.tope, consultas.length], [2000, true, 40], n + ' obs');
      assert.deepEqual(r.lista.map((o) => o.id), alReves(ids).slice(0, 2000));
    }
  });
});

describe('un SDK SIN startAfter (el doble tal cual): no se rompe; UNA página, como antes', () => {
  test('el AZT con 65, 50 y 100: 50 y tope: true, con una sola consulta (la de antes)', async () => {
    for (const n of [65, 50, 100]) {
      const fs = crearFirestoreFalso();
      assert.equal(typeof fs.F.startAfter, 'undefined', 'el doble no lo trae');
      const ids = sembrar(fs, n, AZT.uid);
      const r = await repoCon(fs, fs.F, AZT).listar();
      assert.deepEqual([r.lista.length, r.tope, fs.consultas.length], [50, true, 1], n + ' obs');
      assert.deepEqual(r.lista.map((o) => o.id), alReves(ids).slice(0, 50));
      assert.deepEqual(fs.consultas[0].filtros, [...DEL_AZT(AZT.uid), LIMITE]);
    }
  });
  test('menos de 50: todas y sin tope; el admin, dos consultas (una cada una)', async () => {
    const fs = crearFirestoreFalso();
    sembrar(fs, 12, AZT.uid);
    const r = await repoCon(fs, fs.F, ADMIN).listar();
    assert.deepEqual([r.lista.length, r.tope, fs.consultas.length], [12, false, 2]);
  });
});

// 99 §233.13 (revisión): un error a mitad de la paginación se trata igual que en la primera página: listar() rechaza con
// el MISMO ErrorOdt (op → errorDesdeFirebase) y no devuelve una lista a medias.
describe('un error en la 2.ª página: el mismo error que en la 1.ª, sin lista a medias', () => {
  const casos = [['permission-denied', 'sin_permiso'], ['unavailable', 'red']];
  for (const [codigo, esperado] of casos) {
    test('AZT con 120 obs, «' + codigo + '» en la 1.ª y en la 2.ª: ErrorOdt «' + esperado + '», igual en las dos', async () => {
      const errores = [];
      for (const en of [1, 2]) {
        const fs = crearFirestoreFalso();
        sembrar(fs, 120, AZT.uid);
        const { F, consultas } = conStartAfter(fs, { falla: { en, codigo } });
        let devolvio = null;
        await assert.rejects(async () => { devolvio = await repoCon(fs, F, AZT).listar(); }, (e) => { errores.push(e); return true; });
        assert.equal(devolvio, null, 'ninguna lista a medias (página ' + en + ')');
        assert.equal(consultas.length, en, 'no pide más páginas después del error (página ' + en + ')');
      }
      for (const e of errores) assert.ok(e instanceof ErrorOdt, 'es un ErrorOdt');
      assert.deepEqual(errores.map((e) => e.codigo), [esperado, esperado]);
      assert.equal(errores[0].message, errores[1].message, 'el mismo mensaje en llano');
    });
  }
  test('admin: «unavailable» en la 2.ª página de «todas»: ErrorOdt «red», y su otra consulta deja de pedir páginas', async () => {
    const fs = crearFirestoreFalso();
    sembrar(fs, 300, AZT.uid);
    sembrar(fs, 120, ADMIN.uid, 'ObsAdm');            // la suya: 3 páginas (50 + 50 + 20) si nadie la para
    const { F, consultas } = conStartAfter(fs, { falla: { en: 2, codigo: 'unavailable', de: 'todas' }, esperaMs: 2 });
    let devolvio = null;
    await assert.rejects(async () => { devolvio = await repoCon(fs, F, ADMIN).listar(); }, (e) => e instanceof ErrorOdt && e.codigo === 'red');
    assert.equal(devolvio, null);
    const alRechazar = consultas.length;
    await new Promise((r) => setTimeout(r, 40));     // lo que la otra consulta alcanzara a pedir, ya lo pidió
    assert.equal(consultas.length, alRechazar, 'ninguna página más después del error (antes seguía hasta 40)');
    assert.deepEqual(consultas.map((q) => (q.filtros[0].t === 'where' ? 'suyas' : 'todas')).sort(), ['suyas', 'suyas', 'todas', 'todas']);
  });
});

describe('la pestaña y la lista cuentan TODAS; con el tope, la pantalla dice la cifra', () => {
  const caja = () => document.createElement('div');
  const avisos = (el) => el.querySelectorAll('.odt-aviso').map((x) => x.textContent);
  test('65 obs: el contador dice 65 (sin «+») y la lista pinta 65 filas, sin aviso de tope', async () => {
    const fs = crearFirestoreFalso();
    sembrar(fs, 65, AZT.uid);
    const { F } = conStartAfter(fs);
    const repoObs = repoCon(fs, F, AZT);
    const d = await contarDeMiLado({ repoObs, sesion: AZT });
    assert.equal(d.contador.texto, '65 ODT · 65 puntos');
    assert.equal(d.contador.tope, false);
    const el = caja(); const cuentas = [];
    const r = await montarListaObs(el, { repoObs, sesion: AZT, alIr: () => {}, alContar: (x) => cuentas.push(x.contador.texto) });
    assert.equal(r.lista.length, 65);
    assert.equal(el.querySelectorAll('.odt-fila').length, 65);
    assert.deepEqual(cuentas, ['65 ODT · 65 puntos']);
    assert.ok(!avisos(el).some((t) => /^Se muestran|más antiguas|más recientes/.test(t)), 'sin aviso de tope');
  });
  // 99 §233.13 (revisión): el aviso va ANTES de la lista (con 2.000 filas, al final no se ve).
  const antesDeLaLista = (el) => {
    const hijos = el.childNodes;
    const iAviso = hijos.findIndex((n) => /^Se muestran/.test(n.textContent));
    const iLista = hijos.findIndex((n) => String(n.className).split(/\s+/).includes('odt-filas'));
    return iAviso >= 0 && iLista >= 0 && iAviso < iLista;
  };
  test('en el tope de seguridad (2.001): la lista avisa «Se muestran 2.000 ODT…» ANTES de las filas y el contador, «2.000+»', async () => {
    const fs = crearFirestoreFalso();
    sembrar(fs, 2001, AZT.uid);
    const { F } = conStartAfter(fs);
    const el = caja(); const cuentas = [];
    await montarListaObs(el, { repoObs: repoCon(fs, F, AZT), sesion: AZT, alIr: () => {}, alContar: (x) => cuentas.push(x.contador.texto) });
    assert.equal(el.querySelectorAll('.odt-fila').length, 2000);
    assert.ok(avisos(el).includes('Se muestran 2.000 ODT; puede haber otras más antiguas que no aparecen en esta lista.'), avisos(el).join(' | '));
    assert.ok(antesDeLaLista(el), 'el aviso va antes de la lista');
    assert.deepEqual(cuentas, ['2.000+ ODT · 2.000+ puntos']);
  });
  test('admin en el tope con sus 3 ODT como las más viejas: «Se muestran 2.003 ODT…», sin llamarlas «las más recientes»', async () => {
    const fs = crearFirestoreFalso();
    sembrar(fs, 3, ADMIN.uid, 'ObsAdmVieja');          // en el doble, lo sembrado primero es lo más viejo
    sembrar(fs, 2001, AZT.uid);
    const { F } = conStartAfter(fs);
    const el = caja();
    await montarListaObs(el, { repoObs: repoCon(fs, F, ADMIN), sesion: ADMIN, alIr: () => {} });
    assert.equal(el.querySelectorAll('.odt-fila').length, 2003, 'las 2.000 más nuevas de todas + sus 3 (más viejas)');
    assert.ok(avisos(el).includes('Se muestran 2.003 ODT; puede haber otras más antiguas que no aparecen en esta lista.'), avisos(el).join(' | '));
    assert.ok(!avisos(el).some((t) => /más recientes/.test(t)), 'no afirma «las más recientes»: sus 3 son más viejas que una que no se ve');
    assert.ok(antesDeLaLista(el));
  });
  test('con un SDK sin startAfter, la pantalla dice lo que de verdad se ve (50), no 2.000', async () => {
    const fs = crearFirestoreFalso();
    sembrar(fs, 65, AZT.uid);
    const el = caja();
    await montarListaObs(el, { repoObs: repoCon(fs, fs.F, AZT), sesion: AZT, alIr: () => {} });
    assert.equal(el.querySelectorAll('.odt-fila').length, 50);
    assert.ok(avisos(el).includes('Se muestran 50 ODT; puede haber otras más antiguas que no aparecen en esta lista.'), avisos(el).join(' | '));
    assert.ok(antesDeLaLista(el));
  });
});
