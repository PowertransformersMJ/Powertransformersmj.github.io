// Facturación · pendientes de la UT CIDET-CDM con el INVENTARIO y las ACTAS, sin ODT (99 §244.10): el universo (los equipos
// del inventario en las zonas de la UT, con sus TPT), los estados de cada equipo según el estado de cada acta (facturado
// solo con CIDET + CDM enviadas o aprobadas; a medias; en acta preparada con su valor real; sin acta con el estimado y el
// transporte una vez por subestación), la anulada, el TPT, la zona sin UT y sin zona, la matrícula escrita distinto, lo
// que está en actas fuera del universo, las cifras y los bloques; los bordes de la revisión de 99 §244.10 (las notas
// dicen «vigente» y nombran la anulada; el TPT sin su trafo; un equipo en más de un acta del mismo tipo; el transporte
// que ya está en otra acta; el inventario sin equipos de la UT; el valor de «a medias» es solo el del tipo que falta); y
// la revisión ESTÁTICA: siguiendo los imports de la pestaña y de su Excel no se llega a NINGÚN archivo de ODT.
// Datos INVENTADOS (repo público): años 2031, matrículas y lugares de prueba.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join, posix } from 'node:path';
import * as N from '../assets/js/domain/facturacion_pendientes_inventario.js';
// La regla publicada del valor de un bloque (99 §244), para fijar que el cálculo nuevo da lo mismo (solo en la prueba).
import { valorDeBloque } from '../assets/js/domain/facturacion_pendientes.js';
import { preciosDe, ZONAS_UT } from '../assets/js/domain/facturacion_zonas_ut.js';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const leer = (...p) => readFileSync(join(RAIZ, ...p), 'utf8');
/** El código sin comentarios (las cabeceras explican lo que NO se usa). */
const sinComentarios = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

// ── Datos inventados ───────────────────────────────────────────────────────────────────────────────────────────────
// Por equipo: 100 + 50 + 20 + 2×10 + 2×5 = 200; transporte (ítem 11) = 1000.
const CATALOGO = [{ id: 1, precio: 100 }, { id: 2, precio: 50 }, { id: 9, precio: 10 }, { id: 10, precio: 5 }, { id: 11, precio: 1000 }, { id: 13, precio: 20 }, { id: 3, precio: 7 }];
const INV = {
  catalogo: CATALOGO,
  ots: [
    { matricula: 'T1-Q/Q-ZZA', subestacion: 'ALFA', departamento: 'SUCRE', zona: 'OCCIDENTE', ot: 9001 },
    { matricula: 'T2-Q/Q-ZZA', subestacion: 'ALFA', departamento: 'SUCRE', zona: 'OCCIDENTE', ot: 9002 },
    { matricula: 'T3-Q/Q-ZZA', subestacion: 'ALFA', departamento: 'SUCRE', zona: 'OCCIDENTE', ot: 9003 },
    { matricula: 'T1-Q/Q-ZZB', subestacion: 'BETA', departamento: 'SUCRE', zona: 'OCCIDENTE', ot: 9004 },
    { matricula: 'T1-Q/Q-ZZC', subestacion: 'GAMA', departamento: 'CORDOBA', zona: 'OCCIDENTE', ot: 9005 },
    { matricula: 'T-ZZD01', subestacion: 'DELTA', departamento: 'BOLIVAR', zona: 'BOLIVAR', ot: 9006 },
    { matricula: 'T-ZZD02', subestacion: 'DELTA', departamento: 'BOLIVAR', zona: 'BOLIVAR', ot: '9007' },
    { matricula: 'T1-Q/Q-ZZE', subestacion: 'EPSILON', departamento: 'CESAR', zona: 'ORIENTE', ot: 9008 },      // zona sin UT
    { matricula: 'RESPALDO', subestacion: null, departamento: null, zona: null, ot: 9009 },                    // sin zona
    { matricula: 'T9-Q/Q-ZZF', subestacion: 'ZETA', departamento: 'DEP RARO', zona: 'BOLIVAR', ot: 9010 }      // un departamento que el esquema no conoce
  ],
  tpts: [
    { matricula: 'TPTZ1-ZZA', trafo: 'T1-Q/Q-ZZA', serie: 'SNTPT1', kva: 50 },
    { matricula: 'TPTZ2-ZZA', trafo: 't2 q/q zza', serie: 'SNTPT2', kva: 50 },                               // su trafo escrito distinto
    { matricula: 'TPTZ3-ZZE', trafo: 'T1-Q/Q-ZZE', serie: 'SNTPT3', kva: 50 },                               // de un trafo de zona sin UT
    { matricula: 'TPTZ4-ZZX', trafo: 'NO EXISTE', serie: 'SNTPT4', kva: 50 }                                 // sin trafo: sin zona
  ]
};
const cidet = [{ id: 1, cantidad: 1, precio: 100 }, { id: 2, cantidad: 1, precio: 50.5 }];              // 100 + 51 = 151 (Math.round)
const cdm = [{ id: 13, cantidad: 1, precio: 20 }, { id: 9, cantidad: 2, precio: 10 }, { id: 10, cantidad: 2, precio: 5 }];   // 50
const cdmConTransporte = [...cdm, { id: 11, cantidad: 1, precio: 1000 }];                               // 1050
const eq = (matricula, items) => ({ matricula, ot: '1', items });
const acta = (id, tipo, estado, equipos, x = {}) => ({ id, nombre: `ACTA FICTICIA ${tipo} ${id.toUpperCase()}`, tipo, estado, periodo: '2031-04', departamento: 'SUCRE', zona: 'OCCIDENTE',
  servicioDesde: '2031-04-01', servicioHasta: '2031-04-30', fechaActa: '2031-05-02', equipos, total: 0, ...x });
const calc = (actas, inventario = INV) => N.calcularPendientesInventario({ inventario, actas });
const grupoDe = (r, matricula) => {
  for (const [k, xs] of Object.entries({ facturados: r.facturados, aMedias: r.aMedias, preparada: r.preparada, sinActa: r.sinActa, enActasFuera: r.enActasFuera })) {
    const f = xs.find((x) => x.matricula === matricula);
    if (f) return [k, f];
  }
  return [null, null];
};

describe('el universo: los equipos del inventario en las zonas de la UT (99 §244.10)', () => {
  test('trafos y TPT de las zonas de la UT; el TPT toma zona, departamento, subestación y OT de su trafo (por su código)', () => {
    const r = calc([]);
    const todos = [...r.sinActa].map((f) => [f.matricula, f.tipo, f.zona, f.departamento, f.subestacion, f.ot, f.trafo]);
    assert.deepEqual(todos.find((x) => x[0] === 'TPTZ1-ZZA'), ['TPTZ1-ZZA', 'tpt', 'OCCIDENTE', 'SUCRE', 'ALFA', '9001', 'T1-Q/Q-ZZA']);
    assert.deepEqual(todos.find((x) => x[0] === 'TPTZ2-ZZA'), ['TPTZ2-ZZA', 'tpt', 'OCCIDENTE', 'SUCRE', 'ALFA', '9002', 'T2-Q/Q-ZZA'], 'su trafo escrito distinto se encuentra por su código');
    assert.deepEqual(todos.find((x) => x[0] === 'T-ZZD02').slice(5, 6), ['9007'], 'la OT como texto');
    assert.deepEqual(r.resumen.universo, { total: 10, trafos: 8, tpts: 2 });
  });
  test('zona sin UT y sin zona no entran: se cuentan aparte, sin listarlos (también el TPT de un trafo de zona sin UT o sin trafo)', () => {
    const r = calc([]);
    const todas = [...r.facturados, ...r.aMedias, ...r.preparada, ...r.sinActa, ...r.enActasFuera].map((f) => f.matricula);
    for (const m of ['T1-Q/Q-ZZE', 'RESPALDO', 'TPTZ3-ZZE', 'TPTZ4-ZZX']) assert.ok(!todas.includes(m), m);
    assert.deepEqual(r.resumen.inventarioFuera, { total: 4, sinZona: 2, tptSinTrafo: 1 }, 'el TPT de un trafo que no está: sin zona y contado aparte');
  });
  test('cada matrícula cuenta UNA vez (por su código): si el inventario la repite, vale la primera y se cuenta el repetido', () => {
    const inv = { ...INV, ots: [...INV.ots, { matricula: 't1 q/q zza', subestacion: 'OTRA', departamento: 'BOLIVAR', zona: 'BOLIVAR', ot: 1 }] };
    const r = calc([], inv);
    assert.equal(r.sinActa.filter((f) => f.clave === 'T1QQZZA').length, 1);
    assert.equal(r.sinActa.find((f) => f.clave === 'T1QQZZA').subestacion, 'ALFA', 'la primera');
    assert.equal(r.resumen.repetidosInventario, 1);
    assert.deepEqual(r.resumen.universo, { total: 10, trafos: 8, tpts: 2 });
  });
  test('sin inventario: universo vacío y nada falla', () => {
    const r = N.calcularPendientesInventario({ inventario: null, actas: null });
    assert.deepEqual([r.resumen.universo.total, r.sinActa.length, r.enActasFuera.length, r.resumen.sinCatalogo], [0, 0, 0, true]);
  });
});

describe('el estado de cada equipo lo manda el estado de cada acta (99 §244.10)', () => {
  test('FACTURADO solo con un acta CIDET y un acta CDM, las dos enviadas o aprobadas', () => {
    for (const [ec, ed] of [['enviada', 'enviada'], ['aprobada', 'enviada'], ['enviada', 'aprobada'], ['aprobada', 'aprobada']]) {
      const r = calc([acta('a', 'CIDET', ec, [eq('T1-Q/Q-ZZA', cidet)]), acta('b', 'CDM', ed, [eq('T1-Q/Q-ZZA', cdm)])]);
      const [g, f] = grupoDe(r, 'T1-Q/Q-ZZA');
      assert.equal(g, 'facturados', `${ec} + ${ed}`);
      assert.equal(f.grupo, N.GRUPOS_INVENTARIO.facturado);
      assert.equal(f.nota, 'Facturado en: ACTA FICTICIA CIDET A · ACTA FICTICIA CDM B.');
    }
    // Una de las dos preparada (sin enviar): ya no es facturado.
    for (const [ec, ed] of [['preparada', 'enviada'], ['enviada', 'preparada'], ['preparada', 'preparada']]) {
      const r = calc([acta('a', 'CIDET', ec, [eq('T1-Q/Q-ZZA', cidet)]), acta('b', 'CDM', ed, [eq('T1-Q/Q-ZZA', cdm)])]);
      assert.notEqual(grupoDe(r, 'T1-Q/Q-ZZA')[0], 'facturados', `${ec} + ${ed}`);
    }
    // Dos del mismo tipo enviadas no bastan.
    const dos = calc([acta('a', 'CIDET', 'enviada', [eq('T1-Q/Q-ZZA', cidet)]), acta('c', 'CIDET', 'aprobada', [eq('T1-Q/Q-ZZA', cidet)])]);
    assert.equal(grupoDe(dos, 'T1-Q/Q-ZZA')[0], 'aMedias');
  });
  test('A MEDIAS: un acta enviada de un solo tipo; dice cuál falta y si el otro tipo está en un acta preparada (con su valor real)', () => {
    const r = calc([
      acta('a', 'CIDET', 'enviada', [eq('T1-Q/Q-ZZA', cidet), eq('T2-Q/Q-ZZA', cidet)]),
      acta('b', 'CDM', 'preparada', [eq('T1-Q/Q-ZZA', cdmConTransporte)]),
      acta('c', 'CDM', 'aprobada', [eq('T3-Q/Q-ZZA', cdm)])
    ]);
    const [g1, f1] = grupoDe(r, 'T1-Q/Q-ZZA');
    assert.equal(g1, 'aMedias');
    assert.deepEqual(f1.falta, ['CDM']);
    assert.equal(f1.nota, 'Su acta CIDET está enviada o aprobada (ACTA FICTICIA CIDET A, Enviada); le falta el acta CDM, que está en el acta ACTA FICTICIA CDM B, sin enviar: falta enviarla.');
    assert.deepEqual([f1.valor, f1.tipoValor], [1050, 'real'], 'el valor real de lo que está en el acta sin enviar');
    const [g2, f2] = grupoDe(r, 'T2-Q/Q-ZZA');
    assert.equal(g2, 'aMedias');
    assert.equal(f2.nota, 'Su acta CIDET está enviada o aprobada (ACTA FICTICIA CIDET A, Enviada); le falta el acta CDM: no está en ningún acta CDM vigente.');
    assert.deepEqual([f2.valor, f2.tipoValor], [null, '']);
    const [g3, f3] = grupoDe(r, 'T3-Q/Q-ZZA');
    assert.deepEqual([g3, f3.falta], ['aMedias', ['CIDET']]);
    assert.match(f3.nota, /^Su acta CDM está enviada o aprobada \(ACTA FICTICIA CDM C, Aprobada\); le falta el acta CIDET: /);
    assert.deepEqual([r.resumen.aMedias.total, r.resumen.aMedias.valor], [3, 1050]);
  });
  test('EN ACTA PREPARADA: con el VALOR REAL del equipo (la suma de sus ítems en esas actas, el transporte incluido) y en cuáles está', () => {
    const r = calc([
      acta('a', 'CIDET', 'preparada', [eq('T1-Q/Q-ZZA', cidet), eq('T1-Q/Q-ZZB', cidet)]),
      acta('b', 'CDM', 'preparada', [eq('T1-Q/Q-ZZA', cdmConTransporte)])
    ]);
    const [g, f] = grupoDe(r, 'T1-Q/Q-ZZA');
    assert.equal(g, 'preparada');
    assert.deepEqual([f.valor, f.tipoValor, f.falta, f.nota], [151 + 1050, 'real', [], '']);
    assert.deepEqual(f.actas.map((x) => [x.nombre, x.tipo, x.estado, x.valor]), [['ACTA FICTICIA CIDET A', 'CIDET', 'preparada', 151], ['ACTA FICTICIA CDM B', 'CDM', 'preparada', 1050]]);
    const [, fb] = grupoDe(r, 'T1-Q/Q-ZZB');
    assert.deepEqual([fb.valor, fb.falta, fb.nota], [151, ['CDM'], 'Solo está en el acta CIDET; le falta el acta CDM.']);
    assert.deepEqual(r.resumen.preparada, { total: 2, trafos: 2, tpts: 0, valor: 1352 });
    assert.equal(r.resumen.preparada.valor, 151 * 2 + 1050, 'la suma del grupo es la de las actas preparadas');
  });
  test('un estado que no es ninguno de los conocidos cuenta como sin enviar (nunca como facturado)', () => {
    const r = calc([acta('a', 'CIDET', 'rara', [eq('T1-Q/Q-ZZA', cidet)]), acta('b', 'CDM', 'enviada', [eq('T1-Q/Q-ZZA', cdm)])]);
    assert.equal(grupoDe(r, 'T1-Q/Q-ZZA')[0], 'aMedias');
    assert.match(grupoDe(r, 'T1-Q/Q-ZZA')[1].nota, /le falta el acta CIDET, que está en el acta ACTA FICTICIA CIDET A, sin enviar/);
  });
  test('un facturado que además está en un acta sin enviar lo dice (se cobraría dos veces) y el resumen lo cuenta', () => {
    const r = calc([acta('a', 'CIDET', 'enviada', [eq('T1-Q/Q-ZZA', cidet)]), acta('b', 'CDM', 'enviada', [eq('T1-Q/Q-ZZA', cdm)]),
      acta('c', 'CIDET', 'preparada', [eq('T1-Q/Q-ZZA', cidet)])]);
    const [g, f] = grupoDe(r, 'T1-Q/Q-ZZA');
    assert.equal(g, 'facturados');
    assert.equal(f.nota, 'Facturado en: ACTA FICTICIA CIDET A · ACTA FICTICIA CDM B. También está en el acta ACTA FICTICIA CIDET C, sin enviar: revísela antes de enviarla (se cobraría dos veces).');
    assert.equal(r.resumen.facturadosConActaSinEnviar, 1);
  });
  test('ANULADA: no cuenta; anularla devuelve sus equipos al estado que les dan las demás actas', () => {
    const base = [acta('a', 'CIDET', 'enviada', [eq('T1-Q/Q-ZZA', cidet), eq('T2-Q/Q-ZZA', cidet)]), acta('b', 'CDM', 'enviada', [eq('T1-Q/Q-ZZA', cdm), eq('T2-Q/Q-ZZA', cdm)]),
      acta('c', 'CDM', 'preparada', [eq('T2-Q/Q-ZZA', cdm)])];
    const r0 = calc(base);
    assert.deepEqual([grupoDe(r0, 'T1-Q/Q-ZZA')[0], grupoDe(r0, 'T2-Q/Q-ZZA')[0]], ['facturados', 'facturados']);
    const anular = (id) => base.map((a) => (a.id === id ? { ...a, estado: 'anulada' } : a));
    const r1 = calc(anular('b'));
    assert.deepEqual([grupoDe(r1, 'T1-Q/Q-ZZA')[0], grupoDe(r1, 'T2-Q/Q-ZZA')[0]], ['aMedias', 'aMedias'], 'anulada la CDM: a medias');
    assert.match(grupoDe(r1, 'T2-Q/Q-ZZA')[1].nota, /que está en el acta ACTA FICTICIA CDM C, sin enviar/, 'y la otra CDM, preparada, lo dice');
    // Revisión de 99 §244.10: la nota dice «vigente» (no «registrada») y nombra la anulada, que no cuenta.
    assert.equal(grupoDe(r1, 'T1-Q/Q-ZZA')[1].nota,
      'Su acta CIDET está enviada o aprobada (ACTA FICTICIA CIDET A, Enviada); le falta el acta CDM: no está en ningún acta CDM vigente (el acta ACTA FICTICIA CDM B está anulada: no cuenta).');
    const r2 = calc(anular('a').map((a) => (a.id === 'b' ? { ...a, estado: 'anulada' } : a)));
    assert.deepEqual([grupoDe(r2, 'T1-Q/Q-ZZA')[0], grupoDe(r2, 'T2-Q/Q-ZZA')[0]], ['sinActa', 'preparada'], 'anuladas las dos enviadas: sin acta, o en la preparada');
    assert.match(grupoDe(r2, 'T1-Q/Q-ZZA')[1].nota, /^Estaba en las actas ACTA FICTICIA CIDET A · ACTA FICTICIA CDM B, que están anuladas: no cuentan\./);
    assert.equal(grupoDe(r2, 'T2-Q/Q-ZZA')[1].nota, 'Solo está en el acta CDM; le falta el acta CIDET (el acta ACTA FICTICIA CIDET A está anulada: no cuenta).');
    assert.deepEqual([r2.resumen.actasVigentes, r2.resumen.actasAnuladas, r2.resumen.actasRegistradas], [1, 2, 3]);
    // Volver a ponerla vigente la devuelve.
    assert.equal(grupoDe(calc(base), 'T1-Q/Q-ZZA')[0], 'facturados');
  });
  test('un acta sin tipo conocido no cuenta y el resumen lo dice', () => {
    const r = calc([acta('a', 'OTRO', 'enviada', [eq('T1-Q/Q-ZZA', cidet)])]);
    assert.equal(grupoDe(r, 'T1-Q/Q-ZZA')[0], 'sinActa');
    assert.equal(r.resumen.actasSinTipo, 1);
  });
});

describe('el TPT, la matrícula escrita distinto y lo que está en actas fuera del universo', () => {
  test('el TPT va en su propia fila y cuenta una vez; se factura con sus propias actas, no con las de su trafo', () => {
    const r = calc([acta('a', 'CIDET', 'enviada', [eq('T1-Q/Q-ZZA', cidet), eq('TPTZ1-ZZA', cidet)]), acta('b', 'CDM', 'enviada', [eq('T1-Q/Q-ZZA', cdm)])]);
    const [gt, ft] = grupoDe(r, 'TPTZ1-ZZA');
    assert.deepEqual([gt, ft.tipo, ft.trafo, ft.falta], ['aMedias', 'tpt', 'T1-Q/Q-ZZA', ['CDM']]);
    assert.equal(grupoDe(r, 'T1-Q/Q-ZZA')[0], 'facturados');
    assert.deepEqual(r.resumen.facturados, { total: 1, trafos: 1, tpts: 0 });
    assert.deepEqual(r.resumen.aMedias, { total: 1, trafos: 0, tpts: 1, valor: 0 });
    const todas = [...r.facturados, ...r.aMedias, ...r.preparada, ...r.sinActa].map((f) => f.clave);
    assert.equal(todas.length, new Set(todas).size, 'ninguna matrícula dos veces');
    assert.equal(todas.length, r.resumen.universo.total, 'cada equipo del universo en un grupo');
  });
  test('la matrícula del acta escrita distinto (minúsculas, espacios, sin guiones) se empareja por su código', () => {
    const r = calc([acta('a', 'CIDET', 'enviada', [eq('t1 q/q zza', cidet)]), acta('b', 'CDM', 'aprobada', [eq('T1QQZZA', cdm)])]);
    const [g, f] = grupoDe(r, 'T1-Q/Q-ZZA');
    assert.equal(g, 'facturados');
    assert.equal(f.matricula, 'T1-Q/Q-ZZA', 'se muestra la del inventario');
    assert.equal(r.enActasFuera.length, 0);
  });
  test('EN ACTAS, FUERA DEL UNIVERSO: matrícula que el inventario no tiene, de zona sin UT o sin zona; con sus actas, su estado y su valor', () => {
    const r = calc([
      acta('a', 'CIDET', 'enviada', [eq('T7-X/X-NOEX', cidet), eq('T1-Q/Q-ZZE', cidet), eq('RESPALDO', cidet)]),
      acta('b', 'CDM', 'preparada', [eq('t7 x/x noex', cdm)]),
      acta('z', 'CDM', 'anulada', [eq('T8-X/X-ANUL', cdm)])
    ]);
    assert.deepEqual(r.enActasFuera.map((f) => f.matricula), ['RESPALDO', 'T1-Q/Q-ZZE', 'T7-X/X-NOEX'], 'por matrícula; la de la anulada no');
    const [noex, oriente, sinZona] = [r.enActasFuera[2], r.enActasFuera[1], r.enActasFuera[0]];
    assert.equal(noex.nota, 'No está en el inventario del generador de Aceite: revise cómo está escrita la matrícula en el acta. Está en las actas ACTA FICTICIA CIDET A (Enviada) · ACTA FICTICIA CDM B (Preparada).');
    assert.deepEqual([noex.valor, noex.tipoValor, noex.enInventario, noex.grupo], [201, 'real', false, N.GRUPOS_INVENTARIO.fuera]);
    assert.equal(oriente.nota, 'El inventario del generador de Aceite lo tiene en la Zona Oriente, donde la UT no factura. Está en el acta ACTA FICTICIA CIDET A (Enviada).');
    assert.deepEqual([oriente.zona, oriente.departamento, oriente.subestacion, oriente.ot, oriente.enInventario], ['ORIENTE', 'CESAR', 'EPSILON', '9008', true]);
    assert.match(sinZona.nota, /^El inventario del generador de Aceite lo tiene sin zona: no entra en los equipos de la UT\./);
    assert.deepEqual(r.resumen.enActasFuera, { total: 3, valor: 201 + 151 + 151 });
  });
});

describe('los bordes de la revisión de 99 §244.10: las notas dicen la verdad y el valor de «a medias» es el del tipo que falta', () => {
  test('A MEDIAS con un acta preparada del MISMO tipo que la enviada: el valor es SOLO el del tipo que falta, y avisa el cobro doble', () => {
    // CIDET enviada + CIDET preparada (repetida) + CDM preparada (la que falta): a medias; valor = solo la CDM preparada.
    const r = calc([acta('a', 'CIDET', 'enviada', [eq('T1-Q/Q-ZZA', cidet)]), acta('c', 'CIDET', 'preparada', [eq('T1-Q/Q-ZZA', cidet)]),
      acta('b', 'CDM', 'preparada', [eq('T1-Q/Q-ZZA', cdmConTransporte)])]);
    const [g, f] = grupoDe(r, 'T1-Q/Q-ZZA');
    assert.equal(g, 'aMedias');
    assert.deepEqual([f.valor, f.tipoValor, f.falta, f.repetidos], [1050, 'real', ['CDM'], ['CIDET']], 'no suma la CIDET preparada (151)');
    assert.equal(f.nota, 'Su acta CIDET está enviada o aprobada (ACTA FICTICIA CIDET A, Enviada); le falta el acta CDM, que está en el acta ACTA FICTICIA CDM B, sin enviar: falta enviarla.'
      + ' Está en 2 actas CIDET (ACTA FICTICIA CIDET A · ACTA FICTICIA CIDET C): revise que no se cobre dos veces.');
    assert.deepEqual([r.resumen.aMedias.valor, r.resumen.enVariasActasDelMismoTipo], [1050, 1]);
  });
  test('un equipo en DOS actas preparadas del mismo tipo: su valor real suma las dos (lo que se cobraría) y la nota avisa el cobro doble', () => {
    const r = calc([acta('a', 'CDM', 'preparada', [eq('T1-Q/Q-ZZA', cdm)]), acta('b', 'CDM', 'preparada', [eq('T1-Q/Q-ZZA', cdm)]),
      acta('c', 'CIDET', 'preparada', [eq('T1-Q/Q-ZZA', cidet)])]);
    const [g, f] = grupoDe(r, 'T1-Q/Q-ZZA');
    assert.deepEqual([g, f.valor, f.repetidos], ['preparada', 50 + 50 + 151, ['CDM']]);
    assert.equal(f.nota, 'Está en 2 actas CDM (ACTA FICTICIA CDM A · ACTA FICTICIA CDM B): revise que no se cobre dos veces.');
    assert.equal(r.resumen.enVariasActasDelMismoTipo, 1);
    // Sin el otro tipo, la nota dice también lo que falta.
    const r2 = calc([acta('a', 'CDM', 'preparada', [eq('T1-Q/Q-ZZA', cdm)]), acta('b', 'CDM', 'preparada', [eq('T1-Q/Q-ZZA', cdm)])]);
    assert.equal(grupoDe(r2, 'T1-Q/Q-ZZA')[1].nota, 'Solo está en el acta CDM; le falta el acta CIDET. Está en 2 actas CDM (ACTA FICTICIA CDM A · ACTA FICTICIA CDM B): revise que no se cobre dos veces.');
  });
  test('FACTURADO en dos actas enviadas del mismo tipo: la nota lo avisa; el que además está en una sin enviar dice «revísela»', () => {
    const r = calc([acta('a', 'CIDET', 'enviada', [eq('T1-Q/Q-ZZA', cidet)]), acta('c', 'CIDET', 'aprobada', [eq('T1-Q/Q-ZZA', cidet)]),
      acta('b', 'CDM', 'enviada', [eq('T1-Q/Q-ZZA', cdm)])]);
    const [g, f] = grupoDe(r, 'T1-Q/Q-ZZA');
    assert.equal(g, 'facturados');
    assert.equal(f.nota, 'Facturado en: ACTA FICTICIA CIDET A · ACTA FICTICIA CIDET C · ACTA FICTICIA CDM B. Está en 2 actas CIDET (ACTA FICTICIA CIDET A · ACTA FICTICIA CIDET C): revise que no se cobre dos veces.');
    assert.deepEqual([r.resumen.enVariasActasDelMismoTipo, r.resumen.facturadosConActaSinEnviar], [1, 0]);
    // Dos sin enviar: plural.
    const r2 = calc([acta('a', 'CIDET', 'enviada', [eq('T1-Q/Q-ZZA', cidet)]), acta('b', 'CDM', 'enviada', [eq('T1-Q/Q-ZZA', cdm)]),
      acta('c', 'CIDET', 'preparada', [eq('T1-Q/Q-ZZA', cidet)]), acta('d', 'CDM', 'preparada', [eq('T1-Q/Q-ZZA', cdm)])]);
    assert.match(grupoDe(r2, 'T1-Q/Q-ZZA')[1].nota, /También está en las actas ACTA FICTICIA CIDET C · ACTA FICTICIA CDM D, sin enviar: revíselas antes de enviarlas \(se cobraría dos veces\)\.$/);
    assert.deepEqual([r2.resumen.enVariasActasDelMismoTipo, r2.resumen.facturadosConActaSinEnviar], [1, 1]);
  });
  test('el mismo equipo dos veces en UNA sola acta no es «más de un acta»', () => {
    const r = calc([acta('a', 'CDM', 'preparada', [eq('T1-Q/Q-ZZA', cdm), eq('t1 q/q zza', cdm)])]);
    assert.deepEqual(grupoDe(r, 'T1-Q/Q-ZZA')[1].repetidos, []);
    assert.equal(r.resumen.enVariasActasDelMismoTipo, 0);
  });
  test('un TPT cuyo trafo NO está entre los trafos del inventario, en un acta: el motivo lo dice (no «sin zona»)', () => {
    const r = calc([acta('a', 'CIDET', 'enviada', [eq('TPTZ4-ZZX', cidet)])]);
    const f = r.enActasFuera.find((x) => x.matricula === 'TPTZ4-ZZX');
    assert.deepEqual([f.tipo, f.sinTrafo, f.enInventario], ['tpt', true, true]);
    assert.equal(f.nota, 'El inventario del generador de Aceite lo tiene como TPT de NO EXISTE, y ese trafo no está entre sus trafos: no se sabe su zona. Está en el acta ACTA FICTICIA CIDET A (Enviada).');
    // Un TPT sin el dato del trafo.
    const inv = { ...INV, tpts: [...INV.tpts, { matricula: 'TPTZ5-ZZY', trafo: '', serie: 'S5', kva: 50 }] };
    const r2 = calc([acta('a', 'CIDET', 'enviada', [eq('TPTZ5-ZZY', cidet)])], inv);
    assert.match(r2.enActasFuera.find((x) => x.matricula === 'TPTZ5-ZZY').nota, /^El inventario del generador de Aceite lo tiene como TPT sin su trafo: no se sabe su zona\./);
    assert.deepEqual(r2.resumen.inventarioFuera, { total: 5, sinZona: 3, tptSinTrafo: 2 });
  });
  test('el inventario SIN equipos en las zonas de la UT (p. ej. sin la columna de zona): universo vacío, y los equipos de las actas, fuera', () => {
    const inv = { catalogo: CATALOGO, ots: INV.ots.map((o) => ({ ...o, zona: '' })), tpts: INV.tpts };
    const r = calc([acta('a', 'CIDET', 'enviada', [eq('T1-Q/Q-ZZA', cidet)])], inv);
    assert.deepEqual([r.resumen.universo.total, r.sinActa.length, r.bloquesSinActa.length, r.enActasFuera.length], [0, 0, 0, 1]);
    assert.match(r.enActasFuera[0].nota, /lo tiene sin zona/);
    assert.match(N.NOTA_UNIVERSO_VACIO, /^El inventario del generador de Aceite no tiene ningún equipo en la Zona Bolívar y la Zona Occidente \(Córdoba y Sucre\): revise la columna de zona/);
  });
  test('sumasPorEstado: lo FACTURADO (enviadas y aprobadas) y lo PREPARADO sin enviar; las anuladas no suman (la cabecera del mes y el Excel)', () => {
    const t = (estado, total, tipo = 'CIDET') => ({ ...acta('x', tipo, estado, []), total });
    assert.deepEqual(N.sumasPorEstado([t('enviada', 100), t('aprobada', 20, 'CDM'), t('preparada', 7), t('rara', 3), t('anulada', 1000), null]),
      { facturado: 120, preparado: 10, actasFacturadas: 2, actasSinEnviar: 2, anuladas: 1 });
    assert.deepEqual(N.sumasPorEstado(null), { facturado: 0, preparado: 0, actasFacturadas: 0, actasSinEnviar: 0, anuladas: 0 });
  });
});

describe('el valor ESTIMADO de «Sin acta» y los bloques por zona y departamento', () => {
  const precios = preciosDe(CATALOGO);
  test('por equipo 1 + 2 + 13 + 2×9 + 2×10 = 200; el transporte (1000) UNA vez por subestación y departamento, en su primera fila', () => {
    const r = calc([]);
    const sucre = r.bloquesSinActa.find((b) => b.departamento === 'SUCRE');
    assert.deepEqual(sucre.filas.map((f) => [f.matricula, f.valor, f.conTransporte, f.tipoValor]), [
      ['T1-Q/Q-ZZA', 1200, true, 'estimado'], ['TPTZ1-ZZA', 200, false, 'estimado'], ['T2-Q/Q-ZZA', 200, false, 'estimado'], ['TPTZ2-ZZA', 200, false, 'estimado'],
      ['T3-Q/Q-ZZA', 200, false, 'estimado'], ['T1-Q/Q-ZZB', 1200, true, 'estimado']
    ], 'ALFA (el trafo con su TPT detrás) y BETA: dos transportes');
    assert.equal(sucre.valor, 6 * 200 + 2 * 1000);
    for (const b of r.bloquesSinActa) assert.equal(b.filas.reduce((s, f) => s + f.valor, 0), valorDeBloque(b.filas, precios), `${b.zona}/${b.departamento}: la suma es valorDeBloque`);
    assert.equal(r.resumen.sinActa.valor, r.bloquesSinActa.reduce((s, b) => s + b.valor, 0));
  });
  test('la misma subestación en dos departamentos lleva dos transportes; y en «Sin acta» solo cuenta lo que está sin acta', () => {
    const inv = { ...INV, ots: [...INV.ots, { matricula: 'T5-Q/Q-ZZA', subestacion: 'ALFA', departamento: 'CORDOBA', zona: 'OCCIDENTE', ot: 1 }] };
    const r = calc([acta('a', 'CIDET', 'preparada', [eq('T1-Q/Q-ZZA', cidet)])], inv);
    const cordoba = r.bloquesSinActa.find((b) => b.departamento === 'CORDOBA');
    assert.deepEqual(cordoba.filas.map((f) => [f.matricula, f.conTransporte]), [['T5-Q/Q-ZZA', true], ['T1-Q/Q-ZZC', true]]);
    const sucre = r.bloquesSinActa.find((b) => b.departamento === 'SUCRE');
    assert.deepEqual(sucre.filas.map((f) => [f.matricula, f.conTransporte]), [['TPTZ1-ZZA', true], ['T2-Q/Q-ZZA', false], ['TPTZ2-ZZA', false], ['T3-Q/Q-ZZA', false], ['T1-Q/Q-ZZB', true]],
      'sin el T1 (en un acta), el transporte de ALFA va en la primera fila que queda');
  });
  test('el transporte de una subestación que ya está en un acta vigente: la fila lo dice (el estimado no cambia) y el resumen lo cuenta', () => {
    // El T1 de ALFA está en un acta CDM con el transporte (ítem 11): la primera fila de ALFA que queda sin acta lo dice.
    const r = calc([acta('a', 'CDM', 'preparada', [eq('T1-Q/Q-ZZA', cdmConTransporte)]), acta('z', 'CDM', 'anulada', [eq('T1-Q/Q-ZZB', cdmConTransporte)])]);
    const alfa = r.sinActa.filter((f) => f.subestacion === 'ALFA');
    assert.deepEqual(alfa.map((f) => [f.matricula, f.conTransporte, f.valor, f.transporteEnActas]),
      [['TPTZ1-ZZA', true, 1200, ['ACTA FICTICIA CDM A']], ['T2-Q/Q-ZZA', false, 200, []], ['TPTZ2-ZZA', false, 200, []], ['T3-Q/Q-ZZA', false, 200, []]]);
    assert.equal(alfa[0].nota, 'En esta subestación el transporte (ítem 11) ya está en el acta ACTA FICTICIA CDM A: si este equipo va en la misma visita, el estimado baja $ 1.000.');
    // La de una anulada no cuenta: BETA lleva su transporte sin nota de transporte (solo la de la anulada).
    const beta = r.sinActa.find((f) => f.subestacion === 'BETA');
    assert.deepEqual([beta.conTransporte, beta.transporteEnActas], [true, []]);
    assert.equal(beta.nota, 'Estaba en el acta ACTA FICTICIA CDM Z, que está anulada: no cuenta.');
    assert.deepEqual([r.resumen.sinActa.transportesYaEnActa, r.resumen.sinActa.valorTransportesYaEnActa], [1, 1000]);
    // Sin catálogo completo: no hay transporte estimado, ni nota, ni valor.
    const sin = calc([acta('a', 'CDM', 'preparada', [eq('T1-Q/Q-ZZA', cdmConTransporte)])], { ...INV, catalogo: CATALOGO.filter((i) => i.id !== 11) });
    assert.ok(sin.sinActa.every((f) => !f.transporteEnActas.length));
    assert.deepEqual([sin.resumen.sinActa.transportesYaEnActa, sin.resumen.sinActa.valorTransportesYaEnActa], [0, null]);
  });
  test('bloques en el orden del esquema: Zona Bolívar antes que Occidente; Córdoba antes que Sucre; un departamento desconocido al final de su zona', () => {
    const r = calc([]);
    assert.deepEqual(ZONAS_UT.map((z) => z.value), ['BOLIVAR', 'OCCIDENTE'], 'control del esquema');
    assert.deepEqual(r.bloquesSinActa.map((b) => [b.zona, b.departamento, b.filas.length]), [['BOLIVAR', 'BOLIVAR', 2], ['BOLIVAR', 'DEP RARO', 1], ['OCCIDENTE', 'CORDOBA', 1], ['OCCIDENTE', 'SUCRE', 6]]);
    const rp = calc([acta('a', 'CDM', 'preparada', [eq('T1-Q/Q-ZZC', cdm), eq('T-ZZD02', cdm), eq('T-ZZD01', cdm)])]);
    assert.deepEqual(rp.bloquesPreparada.map((b) => [b.zona, b.departamento, b.filas.map((f) => f.matricula), b.valor]),
      [['BOLIVAR', 'BOLIVAR', ['T-ZZD01', 'T-ZZD02'], 100], ['OCCIDENTE', 'CORDOBA', ['T1-Q/Q-ZZC'], 50]]);
  });
  test('sin todos los ítems en el catálogo: «Sin acta» sin valor (null), y lo dice; el valor real de las preparadas sigue', () => {
    const inv = { ...INV, catalogo: CATALOGO.filter((i) => i.id !== 11) };
    const r = calc([acta('a', 'CIDET', 'preparada', [eq('T1-Q/Q-ZZA', cidet)])], inv);
    assert.equal(r.resumen.sinCatalogo, true);
    assert.ok(r.sinActa.every((f) => f.valor === null && f.tipoValor === '' && f.conTransporte === false));
    assert.ok(r.bloquesSinActa.every((b) => b.valor === null));
    assert.equal(r.resumen.sinActa.valor, null);
    assert.equal(r.resumen.preparada.valor, 151);
  });
});

describe('las cifras (99 §244.10)', () => {
  test('resumen completo con un caso de cada grupo', () => {
    const r = calc([
      acta('a', 'CIDET', 'enviada', [eq('T1-Q/Q-ZZA', cidet), eq('TPTZ1-ZZA', cidet), eq('T2-Q/Q-ZZA', cidet)]),
      acta('b', 'CDM', 'aprobada', [eq('T1-Q/Q-ZZA', cdm), eq('TPTZ1-ZZA', cdm)]),
      acta('c', 'CDM', 'preparada', [eq('T3-Q/Q-ZZA', cdmConTransporte), eq('T-ZZD01', cdm)], { departamento: 'BOLIVAR', zona: 'BOLIVAR' }),
      acta('d', 'CIDET', 'preparada', [eq('T3-Q/Q-ZZA', cidet), eq('T7-X/X-NOEX', cidet)]),
      acta('z', 'CIDET', 'anulada', [eq('T1-Q/Q-ZZB', cidet)])
    ]);
    assert.equal(r.marca, N.MARCA_PENDIENTES_INVENTARIO);
    assert.deepEqual(r.resumen, {
      universo: { total: 10, trafos: 8, tpts: 2 },
      inventarioFuera: { total: 4, sinZona: 2, tptSinTrafo: 1 },
      repetidosInventario: 0,
      actasRegistradas: 5, actasVigentes: 4, actasAnuladas: 1, actasSinTipo: 0,
      facturados: { total: 2, trafos: 1, tpts: 1 },
      aMedias: { total: 1, trafos: 1, tpts: 0, valor: 0 },
      preparada: { total: 2, trafos: 2, tpts: 0, valor: 1050 + 151 + 50 },
      // Cinco subestaciones distintas: cinco transportes; el de ALFA ya está en el acta C (lo dice la fila de TPTZ2-ZZA).
      sinActa: { total: 5, trafos: 4, tpts: 1, valor: 5 * 200 + 5 * 1000, transportesYaEnActa: 1, valorTransportesYaEnActa: 1000 },
      enActasFuera: { total: 1, valor: 151 },
      facturadosConActaSinEnviar: 0,
      enVariasActasDelMismoTipo: 0,
      sinCatalogo: false
    });
    const n = r.resumen;
    assert.equal(n.facturados.total + n.aMedias.total + n.preparada.total + n.sinActa.total, n.universo.total, 'cada equipo del universo está en un solo grupo');
  });
});

// ── Revisión estática ──────────────────────────────────────────────────────────────────────────────────────────────
const IMPORTS = /(?:import|export)\s*(?:[\w$*\s{},]*?\s*from\s*)?(['"])([^'"]+)\1|import\(\s*(['"])([^'"]+)\3\s*\)/g;
/** Las rutas que importa (estático, re-exporta o import()) un archivo, normalizadas desde la raíz. */
const importsDe = (f) => [...sinComentarios(leer(f)).matchAll(IMPORTS)].map((m) => m[2] || m[4]).filter((r) => r.startsWith('.')).map((r) => posix.normalize(posix.join(posix.dirname(f), r)));
/** Los nombres que un archivo importa por nombre de otro. */
const nombresDe = (f, destino) => [...leer(f).matchAll(/import\s*\{([^}]*)\}\s*from\s*(['"])([^'"]+)\2/g)]
  .filter((m) => posix.normalize(posix.join(posix.dirname(f), m[3])) === destino)
  .flatMap((m) => m[1].split(',').map((x) => x.trim().split(/\s+as\s+/)[0]).filter(Boolean));

describe('revisión estática (99 §244.10): la pestaña y su Excel no usan nada del módulo de ODT', () => {
  const PESTANA = 'assets/js/ui/facturacion/actas_cidet.js';
  const NUEVOS = ['assets/js/domain/facturacion_pendientes_inventario.js', 'assets/js/domain/facturacion_actas_excel_inventario.js',
    'assets/js/ui/facturacion/actas_excel_inventario.js', 'assets/js/domain/facturacion_zonas_ut.js'];
  // Lo que importa el módulo de ODT (o lo arma con ODT): ni la pestaña ni su Excel deben llegar a ninguno.
  const CON_ODT = ['assets/js/domain/facturacion_pendientes.js', 'assets/js/domain/facturacion_actas_excel.js', 'assets/js/ui/facturacion/actas_excel.js'];
  test('ni la pestaña ni los archivos nuevos importan odt_afinia_* (domain ni data) ni usan el cálculo, los cortes o las fechas de ODT', () => {
    for (const f of [PESTANA, ...NUEVOS]) {
      for (const r of importsDe(f)) assert.doesNotMatch(r, /odt_afinia/, `${f} importa ${r}`);
      const c = sinComentarios(leer(f));
      assert.doesNotMatch(c, /odt_afinia|calcularPendientes\b|elegirCorteUt|revisarCorte|corteTieneUt|crearRepositorioCortes|textoFechaDatos|repoCortes|EMPRESA_UT|esEmpresaUt/, f);
      assert.doesNotMatch(c, /\.ejecucion\b|\.prevista\b|\.nro\b/, `${f}: fechas o números de ODT`);
    }
  });
  test('ni la pestaña ni los archivos nuevos importan facturacion_pendientes.js ni el Excel de 99 §244.8 (los dos llevan al módulo de ODT)', () => {
    for (const f of [PESTANA, ...NUEVOS]) for (const r of importsDe(f)) assert.ok(!CON_ODT.includes(r), `${f} importa ${r}`);
    // Lo que sí: las zonas y el catálogo, de facturacion_zonas_ut.js (que solo importa el esquema y las actas).
    assert.deepEqual(importsDe('assets/js/domain/facturacion_zonas_ut.js').sort(), ['assets/js/domain/facturacion_actas.js', 'assets/js/domain/schema.js']);
    assert.deepEqual(nombresDe(PESTANA, 'assets/js/domain/facturacion_zonas_ut.js').sort(), ['etiquetaDepartamento', 'etiquetaZona', 'textoLugar', 'textoZonasUt']);
  });
  test('siguiendo TODOS los imports desde la pestaña (también el import() del Excel), no se llega a NINGÚN archivo de ODT (revisión de 99 §244.10)', () => {
    // Antes el recorrido paraba en facturacion_pendientes.js, que importa tres archivos de ODT: el navegador los
    // descargaba al abrir Facturación y, si uno fallaba, la pestaña no abría. Ahora no se para en ninguno.
    const vistos = new Set(); const pila = [PESTANA];
    while (pila.length) {
      const f = pila.pop();
      if (vistos.has(f)) continue;
      vistos.add(f);
      for (const r of importsDe(f)) if (r.startsWith('assets/')) pila.push(r);
    }
    for (const f of NUEVOS) assert.ok(vistos.has(f), 'recorrió ' + f);
    assert.ok(vistos.has('assets/js/data/facturacion_actas.js') && vistos.has('assets/js/domain/schema.js'), 'recorrió los datos y el esquema');
    assert.deepEqual([...vistos].filter((f) => /odt_afinia|\/odt_|cortes/.test(f)), [], 'ningún archivo de ODT');
    assert.deepEqual([...vistos].filter((f) => CON_ODT.includes(f)), [], 'ni los que llevan a ODT');
  });
  test('la pestaña carga el Excel NUEVO por import() al pulsar (nunca actas_excel.js, que arma las hojas de ODT) y comprueba que esté completo', () => {
    const c = sinComentarios(leer(PESTANA));
    assert.match(c, /modulo = await import\('\.\/actas_excel_inventario\.js'\);/);
    assert.match(c, /typeof modulo\.descargarExcelInventario !== 'function' \|\| typeof modulo\.mensajeDeError !== 'function'/);
    assert.match(c, /modulo\.descargarExcelInventario\(foto\)/);
    assert.doesNotMatch(c, /actas_excel\.js|descargarExcelActas/);
    assert.doesNotMatch(c, /from '\.\/actas_excel_inventario\.js'/, 'sin import estático: si no carga, la pestaña sigue igual');
  });
  test('archivos NUEVOS a propósito (G-006); los dominios son PUROS (sin DOM, sin red, sin SheetJS, sin Firebase)', () => {
    for (const f of NUEVOS) assert.match(leer(f), /Archivo NUEVO a propósito \(L-102 \/ G-006\)/, f);
    for (const f of NUEVOS.filter((x) => x.includes('/domain/'))) assert.doesNotMatch(sinComentarios(leer(f)), /\b(document|window|fetch|XLSX|firebase|localStorage)\b|import\(/, f);
    for (const f of [PESTANA, ...NUEVOS]) assert.doesNotMatch(sinComentarios(leer(f)), /innerHTML|insertAdjacentHTML|outerHTML/, f);
  });
  test('la pestaña: las cifras de 99 §244.10 y las fuentes sin ODT', () => {
    const t = leer(PESTANA);
    assert.match(t, /calcularPendientesInventario\(\{ inventario: f\.inventario, actas: st\.actas \}\)/);
    assert.match(t, /'La UT CIDET-CDM se factura solo en ' \+ textoZonasUt\(\)/, 'la frase de las zonas se mantiene');
    for (const x of ['facturados (acta CIDET y acta CDM enviadas o aprobadas)', 'a medias (les falta un acta enviada)', 'en acta preparada (sin enviar)', "'sin acta'",
      'en actas, fuera del inventario de la UT (revisar a mano)', 'fuera de las zonas de la UT en el inventario', 'Inventario del generador de Aceite: versión ',
      "'acta registrada, leída', 'actas registradas, leídas'"]) assert.ok(t.includes(x), x);
    assert.match(t, /valor real \$\{pesos\(s\.preparada\.valor\)\}/);
    assert.match(t, /' · valor estimado ' \+ pesos\(s\.sinActa\.valor\)/);
    // Revisión: el valor de «a medias» en la cifra y en su tabla (como el Excel).
    assert.match(t, /' · valor real sin enviar ' \+ pesos\(s\.aMedias\.valor\)/);
    assert.match(t, /\['Matrícula', 'Tipo', 'Lugar', 'Subestación', 'Valor real sin enviar', 'Nota'\]/);
    // Las tablas marcan la matrícula (no parte línea) y la nota (ancho mínimo a 320 px).
    assert.ok((t.match(/\{ 0: 'fac-matricula'/g) || []).length >= 6, 'las 5 tablas de equipos y la de equipos del acta');
  });
  test('la pestaña (revisión): sin equipos de la UT en el inventario avisa y NO pinta «sin pendientes» en verde; el lugar y los pesos', () => {
    const t = sinComentarios(leer(PESTANA));
    const i = t.indexOf('const sinUniverso = !s.universo.total;');
    assert.ok(i > 0 && t.indexOf("mensaje('aviso', NOTA_UNIVERSO_VACIO, 'alert')", i) > i);
    assert.match(t, /if \(sinUniverso\) panelPend\.appendChild\(mensaje\('', 'No se sabe: [^']+', 'status'\)\);\s*else if \(!r\.bloquesSinActa\.length\) panelPend\.appendChild\(mensaje\('ok', 'Todos los equipos de la UT del inventario están en alguna acta registrada\.', 'status'\)\);/);
    // El lugar de bloques y filas, con textoLugar (el mismo orden del Excel: departamento y luego zona).
    assert.equal((t.match(/textoLugar\(b\.departamento, b\.zona\)/g) || []).length, 2);
    assert.doesNotMatch(t, /lugarActa\(b\.|lugarActa\(x\./, 'los pendientes no usan el lugar del acta');
    // El «$» pegado a la cifra (no parte línea a 320 px).
    assert.match(t, /const pesos = \(n\) => formatoCOP\(n\)\.replace\('\$ ', '\$\\u00a0'\);/);
    // La cabecera del mes: facturado y preparado por separado (sumasPorEstado), no un «total del mes» que los mezcla.
    assert.match(t, /facturado \(enviadas o aprobadas\) \$\{pesos\(t\.facturado\)\} · preparado sin enviar \$\{pesos\(t\.preparado\)\}/);
    assert.doesNotMatch(t, /total del mes/);
    // Cambiar estado: el texto no promete lo que no pasa (otra acta del mismo tipo enviada lo deja como estaba).
    assert.match(t, /sus equipos pueden pasar a «A medias» o a «En acta preparada», salvo los que estén en otra acta del mismo tipo enviada o aprobada/);
    assert.match(t, /puede seguir facturado si está en otra acta del mismo tipo enviada o aprobada/);
  });
});
