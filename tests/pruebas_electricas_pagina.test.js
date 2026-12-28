// La página REAL de Pruebas eléctricas, montada en Node con datos en memoria (99 §285).
// Cubre los recorridos que ninguna prueba de funciones ve: editar un dato, cambiar de
// unidad, pedir la narrativa y lo que se señala en cada recuadro.
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { abrirPagina, espera, texto } from './pruebas_electricas_pagina_dobles.js';
import { sanitizarBloques } from '../assets/js/domain/pruebas_electricas_bloques.js';
import { sanitizarInforme } from '../assets/js/domain/pruebas_electricas_schema.js';

const unidad = (id, tensiones = '110 / 34.5 / 13.8 kV', grupo_conexion = 'YNyn0yn0') => ({ id, serie: id, tensiones, grupo_conexion, identidad: { tensiones, grupo_conexion } });
const informe = (id, ano, u, mas = {}) => ({ id, ano, fecha: '01/02/' + ano, serie: u.serie, identidad: u.identidad, ejecutante: 'Laboratorio', equipo: 'Equipo', tipo_prueba: 'mixto', pdf: { estado: 'extraido_ia', downloadURL: 'http://ejemplo.test/a.pdf' }, ...mas });
const bloque = (prueba, titulo, un, eje_x, grafica, series) => ({ prueba, titulo, unidad: un, eje_x, grafica, calif: 'S', series: series.map(([nombre, p]) => ({ nombre, puntos: p.map(([x, y, extra]) => ({ x, y, ...(extra ? { extra } : {}) })) })) });
const tand = (nombre, ch, chl, cl) => bloque('tand', 'Tan δ de devanados', '%', 'Sección', 'barra', [[nombre, [['CH', ch], ['CHL', chl], ['CL', cl]]]]);
const porToma = (prueba, titulo, un, filas, extra) => bloque(prueba, titulo, un, 'TAP', 'linea', ['A', 'B', 'C'].map((f, k) => ['Fase ' + f, filas.map((r, i) => [i + 1, r[k], extra && extra(i, k)])]));

let P, $;
before(async () => { P = await abrirPagina(); $ = P.$; });
const conBloques = (mapa) => { P.datos.bloques = async (_, id) => (mapa[id] ? { ...sanitizarBloques(mapa[id]), mediciones_raw: null } : null); };
async function mostrar(u, informes, mapa) { conBloques(mapa); P.datos.unidades([u]); await espera(); await P.abrirUnidad(0); await P.llegan(informes); }
const kpi = () => texto($('kpi-estado'));
const color = () => ['is-g', 'is-a', 'is-o', 'is-r'].filter((c) => $('kpi-estado').closest('.kpi').classList.contains(c)).join();
const avisos = (id) => P.doc.querySelectorAll(`#${id} .pe-aviso-mano`).map(texto);
// Abre «Editar datos», escribe y guarda; devuelve lo que se mandó a guardar.
const guarda = async (campos = {}) => {
  P.doc.querySelector('[data-edit]').click(); await espera();
  for (const e of $('mBody').querySelectorAll('input')) { e.value = e.getAttribute('value') || ''; e.checked = e.hasAttribute('checked'); }
  for (const [id, v] of Object.entries(campos)) $(id)[typeof v === 'boolean' ? 'checked' : 'value'] = v;
  $('ed_save').click(); await espera(50);
  return P.datos.guardados.at(-1)[2];
};
const fila = (re) => texto($('matrix')).split('\n').filter((l) => re.test(l)).join('\n');
const mosaicos = () => P.doc.querySelectorAll('.pe-fus-tile').map((t) => texto(t).replace(/\s+/g, ' '));

describe('editar un dato', () => {
  const u = unidad('U1', '34.5 / 13.8 kV', 'Dyn5');
  test('la corrección manda sobre lo que leyó la IA, y la pantalla lo dice', async () => {
    const doc = informe('i1', 2024, u, { tand: [{ code: 'CH', valor_pct: 3.2 }, { code: 'CHL', valor_pct: 0.3 }, { code: 'CL', valor_pct: 0.35 }], excitacion: { devanado: 'AT', delta_ext_pct: 47.37 } });
    await mostrar(u, [doc], { i1: [tand('Tan δ @ 10 kV', 3.2, 0.3, 0.35), porToma('excitacion', 'Corriente de excitación AT', 'mA', [[10, 7, 19]])] });
    assert.equal(kpi(), 'fuera de norma');
    const parche = await guarda({ ed_tand_CH: '0.32', ed_exc: '5' });
    assert.deepEqual([...parche.editados].sort(), ['excitacion', 'tand:CH']);
    await P.llegan([{ ...doc, ...parche }]);
    assert.equal(kpi(), 'dentro de norma');
    assert.match(fila(/aislamiento del transformador/), /CH corregido a mano/);
    assert.match(fila(/excitación/), /dato corregido a mano/);
    // T1: junto a lo que se leyó del PDF se dice que ese valor ya se corrigió.
    const todos = avisos('pe-consolidado');
    assert.ok(todos.length >= 4, `avisos: ${todos.length}`);
    assert.ok(todos.some((t) => /01\/02\/2024 \(CH\): aquí se ve lo que se leyó del PDF/.test(t)), todos.join(' / '));
    assert.match(texto($('tendencia-cont')), /Tangente δ máxima dentro de norma/);
  });
  test('corregir hacia arriba también se ve', async () => {
    const doc = informe('i2', 2024, u, { tand: [{ code: 'CH', valor_pct: 0.3 }] });
    await mostrar(u, [doc], { i2: [tand('Tan δ @ 10 kV', 0.3, 0.3, 0.3)] });
    assert.equal(kpi(), 'dentro de norma');
    await P.llegan([{ ...doc, ...await guarda({ ed_tand_CH: '1.4' }) }]);
    assert.equal(kpi(), 'fuera de norma');
    assert.match(fila(/aislamiento del transformador/), /1\.4%/);
  });
});

describe('cambiar de unidad', () => {
  test('no queda nada del transformador anterior, y la nomenclatura no se pierde', async () => {
    const us = ['U1', 'U2', 'U3'].map((i) => unidad(i));
    conBloques({ a: [tand('Tan δ @ 10 kV', 1.35, 0.3, 0.35)] });
    P.datos.unidades(us); await espera();
    const hay = () => /1\.35/.test(texto($('pe-consolidado')));
    for (const vuelta of [1, 2]) {
      await P.abrirUnidad(0); await P.llegan([informe('a', 2023, us[0], { tand: [{ code: 'CH', valor_pct: 1.35 }] })]);
      assert.equal(hay(), true, 'U1 muestra lo suyo, vuelta ' + vuelta);
      await P.abrirUnidad(1);
      assert.equal(hay(), false, 'U2 abierta, antes de que lleguen sus informes');
      await P.llegan([]);
      assert.equal(hay(), false, 'U2 sin informes');
      assert.equal(kpi(), '—');
      assert.ok($('nomencl'), 'la nomenclatura sigue en la página');
    }
    await P.abrirUnidad(0); await P.llegan([informe('a', 2023, us[0])]);
    await P.llegan([]);
    assert.equal(hay(), false, 'tras eliminar todos los informes');
    await P.abrirUnidad(2); await P.llegan([informe('sin', 2024, us[2], { tand: [{ code: 'CH', valor_pct: 0.3 }] })]);
    assert.equal(hay(), false, 'U3 con un informe sin análisis');
    assert.equal(kpi(), 'dentro de norma');
  });
});

describe('narrativa de la IA', () => {
  const us = ['U1', 'U2'].map((i) => unidad(i));
  const serie = (u, n) => [2022, 2023, 2024].slice(0, n).map((y, i) => informe(u.id + y, y, u, { tand: [{ code: 'CH', valor_pct: 0.3 + i * 0.05 }] }));
  const recuadro = () => texto($('narrativa-cont')), boton = () => $('btn-narrar');
  let llamadas;
  const narrar = () => { llamadas = 0; P.datos.narrar = async (p) => { const k = ++llamadas; await espera(120); return { narrativa: `LECTURA ${k} de ${p.serie}` }; }; };

  test('espera a las mediciones: no se paga una lectura que luego se pierde', async () => {
    narrar();
    const pendientes = [];
    P.datos.bloques = () => new Promise((r) => pendientes.push(() => r({ ...sanitizarBloques([tand('Tan δ @ 10 kV', 0.4, 0.3, 0.35)]), mediciones_raw: null })));
    P.datos.unidades(us); await espera(); await P.abrirUnidad(0); await P.llegan(serie(us[0], 3), 60);
    assert.equal(boton().disabled, true, 'desactivado mientras cargan');
    boton().click(); await espera();
    assert.equal(llamadas, 0);
    while (pendientes.length) { pendientes.splice(0).forEach((f) => f()); await espera(60); }
    assert.ok(!boton().disabled);
    boton().click(); await espera(20);
    assert.match(recuadro(), /Generando narrativa/);
    await espera(200);
    assert.deepEqual([llamadas, recuadro()], [1, 'LECTURA 1 de U1']);
  });
  test('cada unidad recibe la suya, aunque se cambie a mitad de camino', async () => {
    narrar(); conBloques({});
    P.datos.unidades(us.map((u) => ({ ...u, id: u.id + 'x', serie: u.serie + 'x' }))); await espera();
    const [a, b] = us.map((u) => unidad(u.id + 'x'));
    await P.abrirUnidad(0); await P.llegan(serie(a, 3), 60); boton().click(); await espera(20);
    await P.abrirUnidad(1); await P.llegan(serie(b, 2), 60);
    assert.ok(!boton().disabled, 'la otra unidad puede pedir la suya');
    boton().click(); await espera(250);
    assert.equal(recuadro(), 'LECTURA 2 de U2x');
    await P.abrirUnidad(0); await P.llegan(serie(a, 3), 60);
    assert.equal(recuadro(), 'LECTURA 1 de U1x');
    assert.equal(llamadas, 2);
  });
});

describe('cada recuadro señala el número que se calificó', () => {
  const u = unidad('U1', '110 / 34.5 kV', 'YNyn0');
  test('la tarjeta y el recuadro de estado califican el mismo informe vigente', async () => {
    const viejo = informe('v', 2023, u, { tand: [{ code: 'CH', valor_pct: 0.32 }] }), aMano = informe('n', 2025, u, { tand: [{ code: 'CH', valor_pct: 1.35 }] });
    await mostrar(u, [viejo, aMano], { v: [tand('Tan δ @ 10 kV', 0.32, 0.3, 0.35)] });
    assert.equal(kpi(), 'fuera de norma');
    assert.match(fila(/aislamiento del transformador/), /fuera de norma · 1\.35%/);
  });
  test('lo malo que nadie repitió quita el verde y se dice de cuándo es', async () => {
    const viejo = informe('v', 2023, u, { relacion: [{ desviacion_pct: 1.26 }], collar: { max_mw: 30 } }), nuevo = informe('n', 2024, u, { tand: [{ code: 'CH', valor_pct: 0.3 }] });
    await mostrar(u, [viejo, nuevo], {});
    assert.equal(kpi(), 'vigilar / verificar');
    assert.equal(color(), 'is-a');
    assert.match(fila(/Relación/), /vigilar \/ verificar · No realizada · sin repetición confirmada tras el informe 01\/02\/2023: «fuera de norma» · 1\.26%/);
    assert.match(fila(/Collar/), /No realizada$/); // lo que salió bien no se arrastra
    assert.match(texto($('matrix')), /quedan en «vigilar» hasta que se repitan \(criterio del tablero, no de norma\)/);
    await P.llegan([viejo, { ...nuevo, relacion: [{ desviacion_pct: 0.1 }] }]);
    assert.equal(kpi(), 'dentro de norma');
    assert.match(fila(/Relación/), /dentro de norma$/);
    assert.doesNotMatch(texto($('matrix')), /sin repetición|criterio del tablero/);
  });
  test('lo malo sin repetir: si está en duda se dice, y siempre queda el año', async () => {
    const nuevo = informe('n', 2024, u, { tand: [{ code: 'CH', valor_pct: 0.3 }] });
    await mostrar(u, [nuevo, informe('v', 2023, u, { resistencia: [{ devanado: 'AT', delta_max_pct: 9, verificar: true }] })], {});
    assert.match(fila(/Resistencia de devanados/), /sin repetición confirmada tras el informe 01\/02\/2023: «fuera de norma» \(por confirmar\) · 9% · dato por verificar/);
    await mostrar(u, [nuevo, { ...informe('v', 2019, u, { relacion: [{ desviacion_pct: 1.26 }] }), fecha: 'N/A' }], {});
    assert.match(fila(/Relación/), /tras el informe N\/A \(2019\): «fuera de norma» · 1\.26%/);
    // La relación se midió hoy, pero sin la calculada: no dice si el 1.26 % sigue.
    const fases = ['A', 'B', 'C'].map((fase) => ({ fase, valor: 3.25 }));
    await mostrar(u, [{ ...nuevo, relacion: [{ devanados: 'AT/BT', fases }] }, informe('v', 2023, u, { relacion: [{ desviacion_pct: 1.26 }] })], {});
    assert.equal(kpi(), 'vigilar / verificar');
    assert.match(fila(/Relación/), /vigilar \/ verificar · se midió sin dato con qué compararlo · sin repetición confirmada tras el informe 01\/02\/2023: «fuera de norma»/);
  });
  test('estrella y delta del mismo día: titular, tabla y tendencia dicen lo mismo', async () => {
    const del = (id, mas) => ({ ...informe(id, 2024, u, mas), fecha: '19/01/2024' });
    const delta = del('d', { config: 'delta', relacion: [{ desviacion_pct: 0.1 }], resistencia: [{ devanado: 'AT', delta_max_pct: 0.4 }], aislamiento: [{ gohm: 8.98 }] });
    const estrella = del('y', { config: 'estrella', tand: [{ code: 'CL', valor_pct: 0.5128 }], relacion: [{ desviacion_pct: 0.1 }] });
    const sfra = del('s', { config: 'SFRA delta' });
    for (const l of [[delta, estrella, sfra], [sfra, estrella, delta]]) {
      await mostrar(u, l, {});
      assert.equal(kpi(), 'investigar');
      assert.match(fila(/aislamiento del transformador/), /investigar · 0\.513% · estrella/);
      assert.doesNotMatch(fila(/aislamiento del transformador/), /No realizada/);
      assert.match(fila(/Resistencia de devanados/), /dentro de norma.*delta/);
      assert.match(fila(/Relación/), /dentro de norma.*(delta y estrella|estrella y delta)/);
      assert.match(fila(/SFRA/), /Realizada · .*huella de referencia/);
      assert.match(fila(/Collar/), /No realizada/);
      assert.match(texto($('matrix')), /Informes del mismo día/);
    }
    // Con un solo informe la tabla se lee como antes, sin decir de cuál sale.
    await mostrar(u, [delta], {});
    assert.equal(kpi(), 'dentro de norma');
    assert.match(texto($('matrix')), /Informe 2024 · cada valor medido/);
    assert.doesNotMatch(fila(/Resistencia de devanados/), /delta/);
  });
  test('dos informes del mismo día: lo que falta leer y lo corregido a mano se dicen', async () => {
    const del = (id, mas) => ({ ...informe(id, 2024, u, mas), fecha: '19/01/2024' });
    const delta = del('d', { config: 'delta', tand: [{ code: 'CH', valor_pct: 0.3 }] });
    P.datos.bloques = async (_, id) => { if (id === 'y') throw new Error('sin red'); return null; };
    P.datos.unidades([u]); await espera(); await P.abrirUnidad(0); await P.llegan([delta, del('y', { config: 'estrella' })]);
    assert.equal(kpi(), 'vigilar / verificar');
    assert.match(fila(/aislamiento del transformador/), /vigilar \/ verificar · delta · falta leer el detalle del informe · estrella/);
    await P.llegan([delta, { ...del('y', { config: 'estrella' }), fecha: '20/06/2024' }]);
    assert.match(fila(/aislamiento del transformador/), /vigilar \/ verificar · 19\/01\/2024 · falta leer el detalle del informe · 20\/06\/2024/);
    assert.match(texto($('matrix')), /Informes que cuentan \(19\/01\/2024, 20\/06\/2024\)/);
    // La corrección manda, pero la lectura peor del PDF se avisa aunque mande el otro informe.
    const y = del('y2', { config: 'estrella', tand: [{ code: 'CH', valor_pct: 0.3 }], editados: ['tand:CH'] });
    await mostrar(u, [{ ...delta, id: 'd2', tand: [{ code: 'CH', valor_pct: 0.6 }] }, y], { y2: [tand('Tan δ @ 10 kV', 3.2, 0.3, 0.3)] });
    assert.match(fila(/aislamiento del transformador/), /investigar · 0\.6% · delta · CH corregido a mano \(del PDF se leyó 3\.2%: fuera de norma\) · estrella/);
    assert.doesNotMatch(texto($('matrix')), /· ·/);
  });
  test('dos informes con igual fecha y conexión se distinguen, y sin día no se afirma «mismo día»', async () => {
    const con = (id, fecha, pct) => ({ ...informe(id, 2024, u, { tand: [{ code: 'CH', valor_pct: pct }] }), fecha });
    await mostrar(u, [con('a', '19/01/2024', 0.3), con('b', '19/01/2024', 0.6)], {});
    assert.match(fila(/aislamiento del transformador/), /investigar · 0\.6% · 19\/01\/2024 · estrella \(2\)/);
    assert.match(texto($('matrix')), /Informes del mismo día \(19\/01\/2024 · estrella \(2\), 19\/01\/2024 · estrella\)|Informes del mismo día \(19\/01\/2024 · estrella, 19\/01\/2024 · estrella \(2\)\)/);
    // El «(2)» nombra al mismo informe en la tabla, los botones y la tendencia, sea cual sea el peor.
    for (const [a, b, c] of [[0.2, 0.7, 0.3], [0.7, 0.2, 0.3], [0.2, 0.3, 0.7]]) {
      const l = [con('a', '19/01/2024', a), con('b', '19/01/2024', b), con('c', '19/01/2024', c)];
      await mostrar(u, l, { b: [tand('Tan δ @ 10 kV', b, b, b)], c: [tand('Tan δ @ 10 kV', c, c, c)] });
      const n = ['', ' (2)', ' (3)'][[a, b, c].indexOf(0.7)], quien = `19/01/2024 · estrella${n}`;
      assert.ok(fila(/aislamiento del transformador/).includes(`0.7% · ${quien}`), quien);
      assert.ok(texto($('tendencia-cont')).includes(`informe ${quien} · resultado: investigar`), quien);
      assert.match(texto($('bloques-cont')), /estrella \(3\).*estrella \(2\)|estrella \(2\).*estrella \(3\)/);
    }
    await mostrar(u, [con('a', '19/01/2024', 0.3), con('b', 'Enero de 2024', 0.6)], {});
    assert.match(texto($('matrix')), /El informe Enero de 2024 no se cuenta aquí \(por sí solo da «investigar»\): su fecha no dice el día/);
    await mostrar(u, [con('a', '19/01/2024', 0.3), con('b', '19/01/2004', 1.3)], {});
    assert.match(texto($('matrix')), /El informe 19\/01\/2004 está guardado con año 2024, y la fecha es la que decide/);
    await mostrar(u, [con('a', '', 0.3), con('b', '', 0.6)], {});
    assert.match(texto($('matrix')), /Informes sin el día en la fecha/);
  });
  test('cada informe del día se lee con su placa, en la tabla y en la tendencia', async () => {
    const del = (id, tensiones, ch) => ({ ...informe(id, 2024, u, { tand: [{ code: 'CH', valor_pct: ch }] }), fecha: '19/01/2024', identidad: { tensiones } });
    // La ficha es de 230 kV: el informe sin placa se mira contra 0.4 %, aunque el otro traiga 110 kV.
    await mostrar(unidad('P1', '230 / 110 kV'), [{ ...del('a', '110 / 34.5 kV', 0.3), relacion: [{ desviacion_pct: 0.1 }] }, del('b', '', 0.45)], {});
    assert.equal(kpi(), 'investigar');
    assert.match(fila(/aislamiento del transformador/), /investigar · 0\.45%/);
    assert.match(texto($('tendencia-cont')), /Tangente δ máxima investigar/);
    assert.match(texto($('tendencia-bloques')), /resultado: investigar/);
  });
  test('si la lista de informes cambia mientras se lee el detalle, manda la última', async () => {
    const con = (id, ch) => ({ ...informe(id, 2024, u, { tand: [{ code: 'CH', valor_pct: ch }] }), fecha: '19/01/2024' });
    P.datos.bloques = async (_, id) => { if (id === 'lento') await espera(60); return null; };
    P.datos.unidades([u]); await espera(); await P.abrirUnidad(0);
    const primera = P.llegan([con('q', 0.3), con('lento', 0.6)]);
    await P.llegan([con('q', 0.3)]);
    await primera; await espera(120);
    assert.equal(kpi(), 'dentro de norma');
    assert.match(fila(/aislamiento del transformador/), /dentro de norma/);
    assert.doesNotMatch(texto($('matrix')), /0\.6%|\(, |, \)/);
  });
  test('dos bloques de tan δ: el panel los cuenta todos', async () => {
    await mostrar(u, [informe('d', 2024, u)], { d: [tand('Tan δ @ 10 kV', 0.32, 0.3, 0.35), tand('Tan δ @ 2 kV', 0.72, 0.3, 1.35)] });
    assert.match(texto($('pe-consolidado')), /4\/6 cumplen · 1 por investigar · 1 fuera del límite de servicio/);
  });
  test('relación: tres fases a ±0.3 % de la calculada reprueban por 0.6 % entre ellas', async () => {
    const D = [0.3, 0, -0.3];
    await mostrar(u, [informe('r', 2024, u)], { r: [porToma('relacion', 'Relación de transformación AT/MT', '', [D.map((d) => 3 * (1 + d / 100))], (_, k) => ({ 'Relación teórica': 3, '%DIF': D[k] }))] });
    assert.match(fila(/Relación de transformación/), /fuera de norma · 0\.6\d*% entre fases/);
    assert.ok(mosaicos().some((t) => /^0\.6\d* % Δ entre fases/.test(t)), mosaicos().join(' / '));
  });
  test('bujes: el máximo y la cuenta son del factor de potencia, no de la placa ni de la capacitancia', async () => {
    const s = (n, v) => [n, ['H1', 'H2', 'H3'].map((h, i) => [h, v[i]])];
    await mostrar(u, [informe('b', 2024, u)], { b: [bloque('bushing', 'FP de bujes AT (C1)', '%', 'Buje', 'barra', [s('Tan δ medida (%)', [0.31, 0.3, 0.33]), s('Tan δ placa (%)', [0.3, 0.3, 0.4]), s('Cap. medida (pF)', [402, 405, 410]), s('Cap. placa (pF)', [400, 404, 408])])] });
    assert.deepEqual(mosaicos(), ['0.33 % Máximo', '1 Informes', '3 Mediciones']);
  });
  test('aislamiento: se señala la lectura que reprueba, no la menor', async () => {
    const v = unidad('U9', '34.5 / 0.48 kV', 'Dyn5');
    await mostrar(v, [informe('i', 2024, v)], { i: [bloque('aislamiento', 'Resistencia de aislamiento', 'GΩ', 'Configuración', 'barra', [['Aislamiento (GΩ)', [['AT-T', 3], ['BT-T', 0.9], ['AT-BT', 12]]]])] });
    assert.deepEqual(mosaicos(), ['3 GΩ Lectura más comprometida', '0.9 GΩ Mínimo', '12 GΩ Máximo', '1 Informes']);
    assert.match(fila(/aislamiento \(CC\)/), /investigar · 3GΩ/);
  });
});

describe('guardar «Editar datos» no pierde ni tapa nada', () => {
  const u = unidad('U1', '110 / 34.5 kV', 'YNyn0');
  const f = (...v) => ['A', 'B', 'C'].map((q, i) => ({ fase: q, valor: v[i], term: `H${i + 1}-H0`, verificar: false }));
  const completo = (mas = {}) => ({ ...sanitizarInforme({ ...informe('g', 2024, u), tand: [{ code: 'CH', valor_pct: 0.32 }],
    excitacion: { devanado: 'AT', tap: '9', fases: f(20, 7, 15) }, relacion: [{ devanado: 'AT', asociado: 'MT', tap: '9', fases: f(3.19, 3.19, 3.24) }],
    resistencia: [{ devanado: 'AT', unidad: 'Ω', fases: f(1, 1.003, 1.08) }, { devanado: 'TERCIARIO', delta_max_pct: 1.1 }],
    collar: { max_mw: 40, bujes: [{ buje: 'H1', mw: 40, i_ua: 80 }] }, drm: { conmutador: { fabricante: 'MR' }, transiciones: [] }, ...mas }), id: 'g' });
  const CAMPOS = ['tand', 'excitacion', 'relacion', 'resistencia', 'aislamiento', 'collar', 'drm'];
  const solo = (o) => JSON.stringify(CAMPOS.map((k) => o[k]));

  test('F3 · guardar sin tocar las pruebas deja las lecturas y el resultado como estaban', async () => {
    const doc = completo();
    await mostrar(u, [doc], {});
    assert.equal(kpi(), 'fuera de norma');
    const parche = await guarda({ ed_ejec: 'Otro laboratorio' });
    assert.equal(parche.ejecutante, 'Otro laboratorio');
    const guardado = sanitizarInforme({ ...doc, ...parche });
    assert.equal(solo(guardado), solo(sanitizarInforme(doc)));
    assert.deepEqual(parche.editados, []);
    await P.llegan([{ ...doc, ...parche }]);
    assert.equal(kpi(), 'fuera de norma');
  });
  test('F3 · la fila corregida guarda lo escrito, sin las fases que leyó la IA', async () => {
    const doc = completo();
    await mostrar(u, [doc], {});
    const parche = await guarda({ ed_res_d_0: '0.6', ed_exc: '4' });
    const at = parche.resistencia.find((r) => r.devanado === 'AT');
    assert.deepEqual([at.delta_max_pct, (at.fases || []).length], [0.6, 0]);
    assert.ok(parche.resistencia.some((r) => r.devanado === 'TERCIARIO'), 'se conserva el devanado que el formulario no muestra');
    assert.equal(parche.relacion[0].fases.length, 3);
    assert.deepEqual([...parche.editados].sort(), ['excitacion', 'resistencia:AT']);
    await P.llegan([{ ...doc, ...parche }]);
    assert.match(fila(/Resistencia de devanados/), /AT corregido a mano/);
    assert.match(fila(/excitación/), /dentro de norma.*dato corregido a mano/);
    assert.equal(kpi(), 'fuera de norma'); // por la relación, que nadie tocó
  });
  test('F4 · corregir un devanado no tapa la falla de otro', async () => {
    const doc = { ...completo({ relacion: [], excitacion: null, resistencia: [{ devanado: 'AT', delta_max_pct: 6 }] }) };
    await mostrar(u, [doc], { g: [porToma('resistencia', 'Resistencia de devanados AT', 'mΩ', [[1000, 1003, 1006]]), porToma('resistencia', 'Resistencia de devanados MT', 'mΩ', [[40, 40.1, 40.2], [39, 39.1, 39.2], [38, 38.1, 40.7]])] });
    await P.llegan([{ ...doc, ...await guarda({ ed_res_d_0: '0.60' }) }]);
    assert.match(fila(/Resistencia de devanados/), /fuera de norma · 6\.935%/);
    assert.equal(kpi(), 'fuera de norma');
  });
  test('un informe corregido antes de la marca ofrece confirmar lo escrito', async () => {
    const doc = { ...informe('g', 2024, u, { tand: [{ code: 'CH', valor_pct: 0.3 }] }), pdf: { estado: 'procesado', downloadURL: 'http://ejemplo.test/a.pdf' } };
    await mostrar(u, [doc], { g: [tand('Tan δ @ 10 kV', 1.35, 0.3, 0.3)] });
    assert.equal(kpi(), 'fuera de norma');
    P.doc.querySelector('[data-edit]').click(); await espera();
    assert.match(texto($('mBody')), /Del PDF dejaría de contar: tan δ 1\.35% \(aquí dice 0\.3%\)/);
    const parche = await guarda({ ed_confirmar: true });
    assert.deepEqual(parche.editados, ['tand']);
    await P.llegan([{ ...doc, ...parche }]);
    assert.equal(kpi(), 'dentro de norma');
    P.doc.querySelector('[data-edit]').click(); await espera();
    assert.equal($('ed_confirmar'), null, 'ya no hace falta preguntarlo');
  });
  test('confirmar un informe viejo no descarta a ciegas la falla que el formulario no enseña', async () => {
    const doc = { ...informe('g', 2024, u, { tand: [{ code: 'CH', valor_pct: 0.3 }] }), pdf: { estado: 'procesado', downloadURL: 'http://ejemplo.test/a.pdf' } };
    await mostrar(u, [doc], { g: [porToma('resistencia', 'Resistencia de devanados AT', 'mΩ', [[1000, 1003, 1080]])] });
    assert.equal(kpi(), 'fuera de norma');
    P.doc.querySelector('[data-edit]').click(); await espera();
    assert.match(texto($('mBody')), /Del PDF dejaría de contar: resistencia de devanados 7\.785% \(aquí está en blanco\)/);
    assert.deepEqual((await guarda({ ed_ejec: 'Otro' })).editados.filter((e) => e !== 'previo'), [], 'sin marcar la casilla no se descarta nada');
  });
  test('F6 · lo leído sin IA se ve por verificar y deja de estarlo cuando la persona lo confirma', async () => {
    const doc = { ...informe('g', 2024, u, { tand: [{ code: 'CH', valor_pct: 0.3 }], sin_confirmar: { resistencia: 0.9, collar: 310 } }), pdf: { estado: 'extraido', downloadURL: 'http://ejemplo.test/a.pdf' } };
    await mostrar(u, [doc], {});
    assert.match(fila(/Resistencia de devanados/), /vigilar \/ verificar · se leyó 0\.9% sin IA/);
    assert.match(fila(/aislamiento del transformador/), /vigilar \/ verificar · se leyó 0\.3% sin IA/);
    assert.equal(kpi(), 'vigilar / verificar');
    assert.match(texto($('tendencia-cont')), /leído sin IA, sin confirmar/);
    P.doc.querySelector('[data-edit]').click(); await espera();
    assert.match(texto($('mBody')), /Leído sin IA y sin confirmar: tan δ 0\.3% · collar caliente 310 mW · resistencia de devanados 0\.9%/);
    // Escribir los sueltos en su fila los confirma a ellos, no a la tan δ.
    const parche = await guarda({ ed_res_d_0: '0.9', ed_collar: '31' });
    assert.deepEqual([parche.sin_confirmar, parche.pdf.estado], [{}, 'extraido']);
    await P.llegan([{ ...doc, ...parche }]);
    assert.equal(kpi(), 'vigilar / verificar');
    assert.match(fila(/aislamiento del transformador/), /se leyó 0\.3% sin IA/);
    // La casilla lo confirma todo.
    const fin = await guarda({ ed_revisado: true });
    assert.equal(fin.pdf.estado, 'procesado');
    await P.llegan([{ ...doc, ...parche, ...fin }]);
    assert.equal(kpi(), 'dentro de norma');
    P.doc.querySelector('[data-edit]').click(); await espera();
    assert.equal($('ed_revisado'), null, 'ya no hace falta preguntarlo');
  });
  test('una casilla que no se entiende detiene el guardado y dice cuál es', async () => {
    const doc = informe('g', 2024, u, { tand: [{ code: 'CH', valor_pct: 1.4 }], aislamiento: [{ devanado: 'AT', asociado: 'Tierra', gohm: 0.45 }] });
    await mostrar(u, [doc], {});
    for (const [campos, dice] of [[{ ed_tand_CH: '1.4 %' }, /«1\.4 %» en tan δ CH: escribe solo el número/], [{ ed_ais_g_0: '450 MΩ' }, /«450 MΩ» en el aislamiento AT–Tierra/], [{ ed_exc: 'n/d' }, /«n\/d» en la excitación/], [{ ed_ais_dev_0: '' }, /Falta decir de qué devanado es el aislamiento de 0\.45 GΩ/]]) {
      const antes = P.datos.guardados.length;
      await guarda(campos);
      assert.equal(P.datos.guardados.length, antes, JSON.stringify(campos) + ' no se guarda');
      assert.match(texto(P.doc.querySelector('body')), dice);
    }
    globalThis.closeUpload?.();
  });
  test('la peor lectura de una sección se enseña, y las filas que no caben en las casillas también', async () => {
    const doc = informe('g', 2024, u, { tand: [{ code: 'CH', valor_pct: 0.3 }, { code: 'CH', valor_pct: 1.6 }, { code: 'CH+CHL', valor_pct: 1.2 }], resistencia: [{ devanado: 'AT', delta_max_pct: 0.4 }, { devanado: 'AT', delta_max_pct: 6 }, { devanado: 'MT y BT', delta_max_pct: 7 }] });
    await mostrar(u, [doc], {});
    P.doc.querySelector('[data-edit]').click(); await espera();
    assert.deepEqual(['ed_tand_CH', 'ed_tand_CH+CHL', 'ed_res_d_0', 'ed_res_d_3'].map((id) => $('mBody').querySelectorAll('input').find((e) => e.id === id)?.getAttribute('value')), ['1.6', '1.2', '6', '7']);
    assert.match(texto($('mBody')), /MT y BT/);
    const parche = await guarda({ ed_res_d_3: '0.7' });
    assert.deepEqual(parche.resistencia.map((r) => [r.devanado, r.delta_max_pct]).sort(), [['AT', 0.4], ['AT', 6], ['MT y BT', 0.7]].sort());
    assert.deepEqual(parche.editados, ['resistencia:MT/BT']);
    assert.equal(parche.tand.length, 3);
  });
  const VIEJO = { pdf: { estado: 'procesado', downloadURL: 'http://ejemplo.test/a.pdf' } };
  const abre = async () => { P.doc.querySelector('[data-edit]').click(); await espera(); return (id) => $('mBody').querySelectorAll('input').find((e) => e.id === id); };
  test('no se puede confirmar un informe viejo antes de saber qué se leyó del PDF', async () => {
    const doc = { ...informe('g', 2024, u, { tand: [{ code: 'CH', valor_pct: 0.3 }] }), ...VIEJO };
    const leidas = sanitizarBloques([porToma('resistencia', 'Resistencia de devanados AT', 'mΩ', [[1000, 1003, 1080]])]);
    let llegan; P.datos.unidades([u]); await espera(); await P.abrirUnidad(0);
    P.datos.bloques = () => new Promise((ok) => { llegan = () => ok({ ...leidas, mediciones_raw: null }); });
    const cargando = P.llegan([doc]);
    await espera(30); await abre();
    assert.match(texto($('mBody')), /Cargando lo que se leyó del PDF/);
    assert.equal($('ed_confirmar'), null);
    llegan(); await cargando; await espera(50);
    assert.match(texto($('mBody')), /Estos valores son los correctos\..*Del PDF dejaría de contar: resistencia de devanados 7\.785%/s);
    globalThis.closeUpload?.();
  });
  test('el aviso de lo que dejaría de contar incluye el núcleo y la relación entre fases', async () => {
    const casos = [
      [{ relacion: [{ devanado: 'AT', asociado: 'MT', desviacion_pct: 0.3 }] }, porToma('relacion', 'Relación de transformación AT/MT', '', [[3.1976, 3.188, 3.1784]], (i, k) => ({ 'Relación teórica': 3.188, '%DIF': [0.3, 0, -0.3][k] })), /relación 0\.6\d*% entre fases \(aquí dice 0\.3%\)/],
      [{ aislamiento: [{ devanado: 'Núcleo', asociado: 'Tierra', gohm: 0.65 }] }, bloque('aislamiento', 'Aislamiento del núcleo a 500 V CC', 'MΩ', 'Conexión', 'barra', [['1 min', [['Núcleo-Tierra', 4]]]]), /aislamiento del núcleo 4 MΩ \(aquí dice 650 MΩ\)/]];
    for (const [mas, b, dice] of casos) {
      await mostrar(u, [{ ...informe('g', 2024, u, mas), ...VIEJO }], { g: [b] });
      await abre();
      assert.match(texto($('mBody')), dice);
      globalThis.closeUpload?.();
    }
  });
  test('con varias tomas del mismo devanado, la casilla enseña la que manda y corregirla sirve', async () => {
    const tomas = [{ devanado: 'AT', ano_tap: '1', fases: f(1000, 1002, 1003) }, { devanado: 'AT', ano_tap: '9', fases: f(980, 982, 1080) }];
    const doc = { ...sanitizarInforme(informe('g', 2024, u, { resistencia: tomas })), id: 'g' };
    await mostrar(u, [doc], {});
    assert.match(fila(/Resistencia de devanados/), /fuera de norma · 9\.862%/);
    const casilla = await abre();
    assert.equal(casilla('ed_res_d_0').getAttribute('value'), '9.862');
    await P.llegan([{ ...doc, ...await guarda({ ed_res_d_0: '0.6' }) }]);
    assert.match(fila(/Resistencia de devanados/), /dentro de norma · AT corregido a mano/);
    // «No medido» vale para todo el devanado, no solo para la fila que se ve.
    const dos = informe('g', 2024, u, { resistencia: [{ devanado: 'AT', delta_max_pct: 6 }, { devanado: 'AT', delta_max_pct: 5.8 }] });
    await mostrar(u, [dos], {});
    await P.llegan([{ ...dos, ...await guarda({ ed_res_n_0: true }) }]);
    assert.doesNotMatch(fila(/Resistencia de devanados/), /5\.8|fuera de norma/);
  });
  test('la marca «verificar» de cualquiera de las tomas se ve y se puede quitar', async () => {
    const doc = informe('g', 2024, u, { resistencia: [{ devanado: 'AT', ano_tap: '1', delta_max_pct: 0.4, verificar: true }, { devanado: 'AT', ano_tap: '9', delta_max_pct: 0.9 }] });
    await mostrar(u, [doc], {});
    assert.equal(kpi(), 'vigilar / verificar');
    const casilla = await abre();
    assert.equal(casilla('ed_res_v_0').hasAttribute('checked'), true);
    await P.llegan([{ ...doc, ...await guarda({ ed_res_v_0: false }) }]);
    assert.equal(kpi(), 'dentro de norma');
  });
  test('un valor escrito junto a la marca «no medido» no se descarta en silencio', async () => {
    const doc = informe('g', 2024, u, { resistencia: [{ devanado: 'AT', delta_max_pct: 0.4 }, { devanado: 'BT', no_medido: true }] });
    await mostrar(u, [doc], {});
    const antes = P.datos.guardados.length;
    await guarda({ ed_res_d_2: '6.9' });
    assert.equal(P.datos.guardados.length, antes, 'no se guarda');
    assert.match(texto(P.doc.querySelector('body')), /resistencia BT tiene 6\.9% y también la marca «no medido»/);
    globalThis.closeUpload?.();
    await P.llegan([{ ...doc, ...await guarda({ ed_res_d_2: '6.9', ed_res_n_2: false }) }]);
    assert.equal(kpi(), 'fuera de norma');
  });
  test('la relación leída sin IA se confirma aunque se escriba con su signo', async () => {
    const doc = { ...informe('g', 2024, u, { relacion: [{ devanado: 'AT', asociado: 'MT' }], sin_confirmar: { relacion: 0.32 } }), pdf: { estado: 'extraido', downloadURL: 'http://ejemplo.test/a.pdf' } };
    await mostrar(u, [doc], {});
    assert.deepEqual((await guarda({ ed_rel_d_0: '-0.32' })).sin_confirmar, {});
    assert.deepEqual((await guarda({ ed_rel_d_0: '0.1' })).sin_confirmar, { relacion: 0.32 });
  });
});

describe('lo que dice la pantalla', () => {
  const u = unidad('U1', '110 / 13.8 kV', 'YNd1');
  test('T5 · «Estado vigente» toma el color de su resultado', async () => {
    for (const [ch, etiqueta, clase] of [[1.35, 'fuera de norma', 'is-r'], [0.7, 'investigar', 'is-o'], [0.3, 'dentro de norma', 'is-g']]) {
      await mostrar(u, [informe('k', 2024, u, { tand: [{ code: 'CH', valor_pct: ch }] })], {});
      assert.deepEqual([kpi(), color()], [etiqueta, clase]);
    }
    await P.llegan([]);
    assert.deepEqual([kpi(), color()], ['—', '']);
  });
  test('N2 · una reactancia sin placa se califica por su cambio, y todos los recuadros dicen lo mismo', async () => {
    const z = (y) => [bloque('reactancia', 'Impedancia de cortocircuito', '%', 'Conexión', 'barra', [['Impedancia (%)', [['AT-BT', y]]]])];
    await mostrar(u, [informe('a', 2021, u), informe('b', 2024, u)], { a: z(5), b: z(5.4) });
    assert.match(texto($('tendencia-cont')), /\+8%.*significativo/s);
    assert.doesNotMatch(texto($('tendencia-cont')), /Sin bloques|una línea por ensayo/);
    assert.match(fila(/eactancia/), /investigar · cambió \+8% desde el ensayo anterior/);
    assert.deepEqual([kpi(), color()], ['investigar', 'is-o']);
    await mostrar(u, [informe('a', 2021, u), informe('b', 2024, u)], { a: z(5), b: z(5.05) });
    assert.equal(kpi(), 'dentro de norma');
  });
  test('la corrección a mano manda, pero la tarjeta no calla lo peor que se leyó del PDF', async () => {
    const doc = informe('p', 2024, u, { tand: [{ code: 'CH', valor_pct: 0.3 }], editados: ['tand:CH'] });
    await mostrar(u, [doc], { p: [tand('Tan δ @ 10 kV', 3.1, 0.3, 0.3)] });
    assert.match(fila(/aislamiento del transformador/), /dentro de norma · CH corregido a mano \(del PDF se leyó 3\.1%: fuera de norma\)/);
    // Si lo del PDF no era peor, no se dice nada.
    await mostrar(u, [doc], { p: [tand('Tan δ @ 10 kV', 0.25, 0.3, 0.3)] });
    assert.match(fila(/aislamiento del transformador/), /CH corregido a mano(?! \()/);
  });
  test('si no se pudo leer el detalle, el informe no sale sano: se dice y se vuelve a intentar', async () => {
    const doc = informe('d', 2024, u, { resistencia: [{ devanado: 'AT', delta_max_pct: 0.4 }] });
    P.datos.unidades([u]); await espera(); await P.abrirUnidad(0);
    P.datos.bloques = async () => { throw new Error('sin red'); };
    await P.llegan([doc]);
    assert.equal(kpi(), 'vigilar / verificar');
    assert.match(fila(/Resistencia de devanados/), /falta leer el detalle del informe/);
    assert.match(fila(/núcleo/), /Falta leer el detalle del informe/);
    assert.match(texto($('bloques-cont')), /No se pudo leer el detalle de 01\/02\/2024/);
    // Vuelve la red: con la siguiente actualización se lee solo.
    conBloques({ d: [porToma('resistencia', 'Resistencia de devanados AT', 'mΩ', [[980, 982, 1050]])] });
    await P.llegan([doc]);
    assert.equal(kpi(), 'fuera de norma');
    assert.doesNotMatch(texto($('bloques-cont')), /No se pudo leer/);
    // Un informe sin detalle de verdad (hecho a mano) no queda en duda.
    await mostrar(u, [informe('m', 2024, u, { resistencia: [{ devanado: 'AT', delta_max_pct: 0.4 }] })], {});
    assert.equal(kpi(), 'dentro de norma');
  });
  test('la pantalla nombra las columnas que no tomó como medida de hoy', async () => {
    const b = { prueba: 'tand', titulo: 'Tan δ por sección', unidad: '%', series: [['FP medido (%)', 0.3], ['FP 2015 (%)', 1.4]].map(([nombre, y]) => ({ nombre, puntos: [{ x: 'CH', y }] })) };
    await mostrar(u, [informe('r', 2024, u, { tand: [{ code: 'CH', valor_pct: 0.3 }] })], { r: [b] });
    assert.equal(kpi(), 'dentro de norma');
    for (const id of ['matrix', 'bloques-cont']) assert.match(texto($(id)), /No se tomaron como medida de hoy.*Tan δ por sección: «FP 2015 \(%\)»/, id);
    await mostrar(u, [informe('r', 2024, u, { tand: [{ code: 'CH', valor_pct: 0.3 }] })], { r: [{ ...b, series: b.series.slice(0, 1) }] });
    assert.doesNotMatch(texto($('matrix')), /No se tomaron/);
  });
  test('un informe leído sin IA no afirma que una prueba no se hizo', async () => {
    for (const [estado, dice] of [['extraido', /Collar.*No realizada, o no se pudo leer del PDF: compruébalo/], ['extraido_ia', /Collar.*No realizada(?!,)/]]) {
      await mostrar(u, [{ ...informe('q', 2024, u, { tand: [{ code: 'CH', valor_pct: 0.3 }] }), pdf: { estado, downloadURL: 'http://ejemplo.test/a.pdf' } }], {});
      assert.match(fila(/Collar/), dice);
    }
  });
  test('N4 y T6 · bajo cada gráfica, solo la cláusula que respalda el número', async () => {
    await mostrar(u, [informe('c', 2024, u)], { c: [porToma('excitacion', 'Corriente de excitación AT', 'mA', [[10, 7, 10.2]]), porToma('resistencia', 'Resistencia de devanados AT', 'mΩ', [[100, 100.3, 100.6]])] });
    const t = texto($('tablero-scope'));
    // §7.12.3.D.3 pide 1 % (cambiador bajo carga), no el 2 % de los devanados.
    assert.doesNotMatch(t, /2\s?%[^\n]{0,60}7\.12\.3/);
    assert.match(t, /1% entre devanados adyacentes §7\.12\.3\.D\.3/);
    assert.doesNotMatch(t, /NETA[^·|\n]{0,50}(≤|<|±)\s?10\s?%/);
    assert.match(t, /IEEE[^\n]{0,80}10\s?%/);
  });
  test('un dato corregido invalida la lectura de la IA que hablaba del valor viejo', async () => {
    let n = 0; P.datos.narrar = async () => ({ narrativa: `LECTURA ${++n}` });
    const v = unidad('N1'), doc = (y, ch) => informe('n' + y, y, v, { tand: [{ code: 'CH', valor_pct: ch }] });
    await mostrar(v, [doc(2022, 0.3), doc(2024, 0.9)], {});
    $('btn-narrar').click(); await espera(60);
    assert.equal(texto($('narrativa-cont')), 'LECTURA 1');
    await P.llegan([doc(2022, 0.3), { ...doc(2024, 0.4), editados: ['tand:CH'] }]);
    assert.doesNotMatch(texto($('narrativa-cont')), /LECTURA 1/);
  });
});
