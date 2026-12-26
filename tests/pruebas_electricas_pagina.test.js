// La página REAL de Pruebas eléctricas, montada en Node con datos en memoria (99 §285).
// Cubre los recorridos que ninguna prueba de funciones ve: editar un dato, cambiar de
// unidad, pedir la narrativa y lo que se señala en cada recuadro.
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { abrirPagina, espera, texto } from './pruebas_electricas_pagina_dobles.js';
import { sanitizarBloques } from '../assets/js/domain/pruebas_electricas_bloques.js';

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
const fila = (re) => texto($('matrix')).split('\n').filter((l) => re.test(l)).join('\n');
const mosaicos = () => P.doc.querySelectorAll('.pe-fus-tile').map((t) => texto(t).replace(/\s+/g, ' '));

describe('editar un dato', () => {
  const u = unidad('U1', '34.5 / 13.8 kV', 'Dyn5');
  const guarda = async (campos) => {
    P.doc.querySelector('[data-edit]').click(); await espera();
    for (const e of $('mBody').querySelectorAll('input')) { e.value = e.getAttribute('value') || ''; e.checked = e.hasAttribute('checked'); }
    for (const [id, v] of Object.entries(campos)) $(id).value = v;
    $('ed_save').click(); await espera(50);
    return P.datos.guardados.at(-1)[2];
  };
  test('la corrección manda sobre lo que leyó la IA, y la pantalla lo dice', async () => {
    const doc = informe('i1', 2024, u, { tand: [{ code: 'CH', valor_pct: 3.2 }, { code: 'CHL', valor_pct: 0.3 }, { code: 'CL', valor_pct: 0.35 }], excitacion: { devanado: 'AT', delta_ext_pct: 47.37 } });
    await mostrar(u, [doc], { i1: [tand('Tan δ @ 10 kV', 3.2, 0.3, 0.35), porToma('excitacion', 'Corriente de excitación AT', 'mA', [[10, 7, 19]])] });
    assert.equal(kpi(), 'fuera de norma');
    const parche = await guarda({ ed_tand_CH: '0.32', ed_exc: '5' });
    assert.deepEqual([...parche.editados].sort(), ['excitacion', 'tand']);
    await P.llegan([{ ...doc, ...parche }]);
    assert.equal(kpi(), 'dentro de norma');
    assert.match(fila(/aislamiento del transformador/), /dato corregido a mano/);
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
