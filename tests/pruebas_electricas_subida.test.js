// Subir un informe a la página REAL, con la capa de datos REAL sobre un Firebase en memoria
// (99 §285). Vigila que cargar un PDF no borre lo que ya estaba guardado.
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { abrirPagina, espera, texto } from './pruebas_electricas_pagina_dobles.js';

const PLACA = { fabricante: 'SIEMENS', ano_fabricacion: 1998, potencia: '2.5 MVA', tensiones: '34.5 / 0.48 kV', grupo_conexion: 'Dyn5', subestacion: 'Ejemplo' };
const TEXTO = 'Informe de pruebas eléctricas del transformador, fecha 19/01/2024, tangente delta y resistencia de devanados, ensayo de campo';
const respuesta = (m, bloques = []) => async () => ({ mediciones: { ejecutante: 'Laboratorio', tand: [], relacion: [], resistencia: [], aislamiento: [], unidad: null, ...m }, bloques, modelUsed: 'modelo', usage: {}, diagnostico: { modelo: 'modelo', usage: {}, resumen: {} } });

let P, N;
before(async () => { P = await abrirPagina({ nube: true }); N = P.nube; console.info = () => {}; });
const ficha = (serie) => N.docs.get('pruebas_electricas/' + serie);
const informes = (serie) => [...N.docs].filter(([r]) => new RegExp(`^pruebas_electricas/${serie}/informes/[^/]+$`).test(r)).map(([, d]) => d);
async function sembrar(serie, unidad, ...infs) {
  N.docs.set('pruebas_electricas/' + serie, { serie, ...unidad });
  infs.forEach((d, i) => N.docs.set(`pruebas_electricas/${serie}/informes/s${i}`, { serie, ...d }));
  N.subs.filter((s) => s.ruta === 'pruebas_electricas').forEach((s) => s.f({ docs: [...N.docs].filter(([r]) => r.split('/').length === 2).map(([r, d]) => ({ id: r.split('/')[1], data: () => structuredClone(d) })) }));
  await espera(40);
}
const abrir = async (serie) => { P.doc.querySelectorAll('.pe-book[data-serie]').find((b) => b.getAttribute('data-serie') === serie).click(); await espera(200); };
const kpi = () => texto(P.$('kpi-estado'));

describe('F1 · ningún PDF guardado se pierde', () => {
  const enero = () => respuesta({ ano: 2024, fecha: '19/01/2024', tand: [{ code: 'CH', valor_pct: 0.32 }] });
  test('volver a subir el mismo archivo y reemplazar conserva el PDF', async () => {
    await sembrar('A1', PLACA); N.ia = enero();
    await P.subir('A1', [{ nombre: 'informe.pdf', texto: TEXTO, marca: 'original' }]);
    await P.subir('A1', [{ nombre: 'informe.pdf', texto: TEXTO, marca: 'resubida' }], { decision: 'reemplazar' });
    const d = informes('A1');
    assert.equal(d.length, 1);
    assert.equal(N.archivos.get(d[0].pdf.storagePath), 'resubida');
  });
  test('dos ensayos distintos cuyo PDF se llama igual guardan cada uno el suyo', async () => {
    await sembrar('A2', PLACA); N.ia = enero();
    await P.subir('A2', [{ nombre: 'Informe final.pdf', texto: TEXTO, marca: 'enero' }]);
    N.ia = respuesta({ ano: 2024, fecha: '10/07/2024', tand: [{ code: 'CH', valor_pct: 0.33 }] });
    await P.subir('A2', [{ nombre: 'Informe final.pdf', texto: TEXTO.replace('19/01', '10/07'), marca: 'julio' }]);
    assert.deepEqual(informes('A2').map((d) => [d.fecha, N.archivos.get(d.pdf.storagePath)]).sort(), [['10/07/2024', 'julio'], ['19/01/2024', 'enero']]);
  });
});

describe('un PDF leído sin IA toma la fecha del nombre del archivo', () => {
  const SIN_IA = () => { throw new Error('sin saldo'); };
  const ESTRELLA = TEXTO.replace(/\d\d\/\d\d\/\d{4}/g, '');
  test('estrella sin IA y delta con IA, el mismo día: cuentan los dos', async () => {
    await sembrar('D1', PLACA); N.ia = respuesta({ ano: 2024, fecha: '19/01/2024', config: 'delta', tand: [{ code: 'CH', valor_pct: 0.3 }] });
    await P.subir('D1', [{ nombre: '240119 delta.pdf', texto: TEXTO, marca: 'delta' }]);
    N.ia = SIN_IA;
    await P.subir('D1', [{ nombre: '240119 estrella.pdf', texto: ESTRELLA, marca: 'estrella' }], { decision: 'nuevo' });
    assert.deepEqual(informes('D1').map((d) => [d.fecha, d.ano]), [['19/01/2024', 2024], ['19/01/2024', 2024]]);
  });
  test('sin fecha en el nombre no se inventa, y volver a subirlo pregunta', async () => {
    await sembrar('D2', PLACA); N.ia = SIN_IA;
    await P.subir('D2', [{ nombre: 'estrella 2024.pdf', texto: ESTRELLA + ' 2024', marca: 'uno' }]);
    assert.deepEqual(informes('D2').map((d) => [d.fecha || '', d.ano]), [['', 2024]]);
    await P.subir('D2', [{ nombre: '240119 estrella.pdf', texto: ESTRELLA, marca: 'dos' }], { decision: 'reemplazar' });
    assert.deepEqual(informes('D2').map((d) => [d.fecha, N.archivos.get(d.pdf.storagePath)]), [['19/01/2024', 'dos']]);
  });
});

describe('reemplazar un informe nunca deja la unidad sin ninguno', () => {
  const m = { ano: 2024, fecha: '19/01/2024', tand: [{ code: 'CH', valor_pct: 0.32 }] };
  const primera = async (s) => { await sembrar(s, PLACA); N.ia = respuesta(m); await P.subir(s, [{ nombre: 'informe.pdf', texto: TEXTO, marca: 'original' }]); };
  const conserva = (s) => { const d = informes(s); assert.deepEqual([d.length, N.archivos.get(d[0].pdf.storagePath)], [1, 'original']); };
  test('si el nuevo no pasa la validación, el anterior sigue ahí con su PDF', async () => {
    await primera('R1');
    N.ia = respuesta({ ...m, tand: [{ code: 'CH', valor_pct: -0.4 }] });
    await P.subir('R1', [{ nombre: 'informe.pdf', texto: TEXTO, marca: 'nuevo' }], { decision: 'reemplazar' });
    conserva('R1');
  });
  test('si falla la red al guardar el nuevo, también', async () => {
    await primera('R2');
    N.falla = (op, ruta) => op === 'escribir' && /informes\//.test(ruta);
    await P.subir('R2', [{ nombre: 'informe.pdf', texto: TEXTO, marca: 'nuevo' }], { decision: 'reemplazar' });
    N.falla = null;
    conserva('R2');
  });
  test('si lo que falla es quitar el anterior, quedan los dos y se avisa', async () => {
    await primera('R3');
    N.falla = (op) => op === 'borrar';
    await P.subir('R3', [{ nombre: 'informe.pdf', texto: TEXTO, marca: 'nuevo' }], { decision: 'reemplazar' });
    N.falla = null;
    assert.deepEqual(informes('R3').map((d) => N.archivos.get(d.pdf.storagePath)).sort(), ['nuevo', 'original']);
    assert.match(texto(P.doc.querySelector('body')), /el anterior \(19\/01\/2024\) no se pudo quitar/);
  });
});

describe('F2 · la placa guardada no se borra con casillas en blanco', () => {
  const aisBT = { ano: 2023, fecha: '10/05/2023', aislamiento: [{ devanado: 'AT', asociado: 'Tierra', gohm: 20 }, { devanado: 'BT', asociado: 'Tierra', gohm: 0.9 }], pdf: { estado: 'extraido_ia', downloadURL: 'u' } };
  const placaDe = (s) => Object.keys(PLACA).map((k) => ficha(s)[k]);
  test('«Continuar» y cerrar sin subir nada', async () => {
    await sembrar('T1', PLACA, aisBT); await abrir('T1');
    assert.equal(kpi(), 'dentro de norma'); // 0.9 GΩ en 0.48 kV cumple el mínimo de su clase
    P.$('serieInput').value = 'T1'; globalThis.openUpload(); P.$('serIn').value = 'T1'; P.$('mNext1').click(); await espera(120); globalThis.closeUpload();
    assert.deepEqual(placaDe('T1'), Object.values(PLACA));
    await abrir('T1');
    assert.equal(kpi(), 'dentro de norma');
  });
  test('un informe donde la IA solo lee el fabricante', async () => {
    await sembrar('T2', PLACA);
    N.ia = respuesta({ ano: 2024, fecha: '19/01/2024', tand: [{ code: 'CH', valor_pct: 0.3 }], unidad: { fabricante: 'SIEMENS', tensiones: null, potencia: '' } });
    await P.subir('T2', [{ nombre: 'a.pdf', texto: TEXTO, marca: 'x' }]);
    assert.equal(informes('T2').length, 1);
    assert.deepEqual(placaDe('T2'), Object.values(PLACA));
  });
});

describe('F5 · el tablero abierto muestra el informe recién subido con todas sus mediciones', () => {
  test('aunque guardar tarde más que leer', async () => {
    const fases = (filas) => ['A', 'B', 'C'].map((f, k) => ({ nombre: 'Fase ' + f, puntos: filas.map((r, i) => ({ x: i + 1, y: r[k] })) }));
    await sembrar('Q1', PLACA, { ano: 2022, fecha: '18/01/2022', tand: [{ code: 'CH', valor_pct: 0.3 }], pdf: { estado: 'extraido_ia', downloadURL: 'u' } });
    Object.assign(N, { leer: 20, escribir: 60 });
    await abrir('Q1');
    assert.equal(kpi(), 'dentro de norma');
    // El desbalance solo está en las tomas de los bloques: 6.972 %.
    N.ia = respuesta({ ano: 2024, fecha: '19/01/2024', tand: [{ code: 'CH', valor_pct: 0.32 }], resistencia: [{ devanado: 'AT', delta_max_pct: 0.6 }] },
      [{ prueba: 'resistencia', titulo: 'Resistencia de devanados AT', unidad: 'mΩ', eje_x: 'TAP', grafica: 'linea', series: fases([[1000, 1003, 1006], [980, 982, 1050]]) }]);
    await P.subir('Q1', [{ nombre: 'q.pdf', texto: TEXTO, marca: 'q' }], { ms: 900 });
    Object.assign(N, { leer: 5, escribir: 5 });
    assert.equal(kpi(), 'fuera de norma');
  });
});
