// Bitácora de transformadores AT · dominio puro. Datos INVENTADOS (repo público): ninguna matrícula, valor ni orden real.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  leerLibro, leerEjecucion, leerAhorro, avisosDe, resumir, familiaDe, fechaDe, numeroDinero, siNo, registrosDelMes,
  HOJA_TX, HOJA_PRED, HOJA_AHORRO, FAMILIA_OTRAS, esGenerico, pesos, millones,
} from '../assets/js/domain/bitacora.js';

const CAB = ['FECHA', 'MES', 'ING DE MANTENIMIENTO', 'MATRICULA', 'CONDICION', 'POTENCIA (KVA)', 'SUBESTACION', 'DEPARTAMENTO',
  'ZONA', 'ACTIVIDAD', 'ALIADO', 'GRUPO', 'CON/ODT/EME', 'NUMERO', ' VALOR ', 'BACKLOG', 'RATIO', 'REEMPLAZO', 'INFORME', 'FICHA TECNICA'];
// 46037 = 2026-01-15 en número de serie de Excel.
const fila = (o) => CAB.map((c) => o[c.trim()] ?? null);
const TX = [
  CAB,
  fila({ FECHA: 46037, MES: 'ENERO', MATRICULA: 'T9-X/Y-AAA', CONDICION: '3', 'POTENCIA (KVA)': 10000, SUBESTACION: 'FICTICIA UNO',
    DEPARTAMENTO: 'BOLIVAR', ZONA: 'BOLIVAR', ACTIVIDAD: 'ACTUALIZACIÓN Y/O REPOTENCIACIÓN DE SISTEMA DE REFRIGERACION', ALIADO: 'ALIADO-A',
    GRUPO: 'BT', 'CON/ODT/EME': 'CON', NUMERO: '1', VALOR: ' $ 1,000,000.00 ', RATIO: 'SI', INFORME: 'SI', 'FICHA TECNICA': 'SI' }),
  fila({ FECHA: '31/02/2026', MES: 'FEBRERO', MATRICULA: 'T9-X/Y- BBB', CONDICION: '5', SUBESTACION: 'FICTICIA DOS', DEPARTAMENTO: 'CESAR',
    ZONA: 'ORIENTE', ACTIVIDAD: 'SECADO DEL ACEITE EN LINEA', ALIADO: 'ALIADO-B', GRUPO: 'G2', 'CON/ODT/EME': 'CON', VALOR: 2500000,
    INFORME: 'NO', 'FICHA TECNICA': 'SI', RATIO: 'NO' }),
  fila({ FECHA: 46217, MES: 'JUNIO', MATRICULA: 'ZONA ORIENTE', CONDICION: 'N/A', SUBESTACION: 'ZONA ORIENTE', DEPARTAMENTO: 'ORIENTE',
    ZONA: 'ORIENTE', ACTIVIDAD: 'MUESTREO DE ACEITE A TRANSFORMADORES', ALIADO: 'BT', GRUPO: 'G1', VALOR: 300000 }),
  [null, null, null],
  fila({ MES: 'JULIO', MATRICULA: 'T9-X/Y-BBB', CONDICION: '2', SUBESTACION: 'FICTICIA DOS', DEPARTAMENTO: 'CESAR', ZONA: 'ORIENTE',
    ACTIVIDAD: 'MANTENIEMIENTO MAYOR A OLTC', ALIADO: 'ALIADO-B', GRUPO: 'G3', REEMPLAZO: 'RELE BUCHOLZ' }),
];
const AHORRO = [
  ['MANTENIMIENTO MENOR TR-1 SSEE FICTICIA (G3)'], [],
  ['DESCRIPCION', 'PRECIO UNITARIO', 'CANTIDAD', 'PRECIO TOTAL'],
  ['Descontaminación', '$ 600,000.00', '1', '$ 600,000.00'],
  ['Drenaje por litro', '$ 1,000.00', '400', '$ 400,000.00'],
  ['$ 1,000,000.00'],
];
const PRED = [[...CAB.slice(0, 2), 'ING DE MANTENIMIENTO', 'MATRICULA', 'ACTIVIDAD', 'ALIADO'],
  [45658, 'ENERO', 'PERSONA FICTICIA', 'T9-X/Y-CCC', 'PRUEBAS ELECTRICAS', 'ALIADO-A']];

describe('Bitácora · celdas', () => {
  test('fechas: número de serie, dd/mm/aaaa válido e inválido, vacío', () => {
    assert.equal(fechaDe(46037).iso, '2026-01-15');
    assert.equal(fechaDe('31/01/2026').iso, '2026-01-31');
    assert.deepEqual(fechaDe('31/02/2026'), { iso: null, texto: '31/02/2026' });
    assert.deepEqual(fechaDe(null), { iso: null, texto: '' });
  });
  test('dinero en sus formas; texto → null (sin dato, nunca 0)', () => {
    assert.equal(numeroDinero(' $ 58,670,000.00 '), 58670000);
    assert.equal(numeroDinero('$58.670.000'), 58670000);
    assert.equal(numeroDinero('$ 1.234,50'), 1234.5);
    assert.equal(numeroDinero(139267169.2), 139267169.2);
    assert.equal(numeroDinero(' N/A '), null);
    assert.equal(numeroDinero(''), null);
  });
  test('SI/NO/N/A con espacios; lo demás vacío', () => {
    assert.equal(siNo(' SI'), 'SI'); assert.equal(siNo('n/a'), 'N/A'); assert.equal(siNo(null), ''); assert.equal(siNo('tal vez'), '');
  });
  test('familias por palabra clave, con prioridad y variantes de escritura', () => {
    assert.equal(familiaDe('NORMALIZACION DE GRUPO  DE CONEXIÓNES'), 'Normalización grupo de conexiones');
    assert.equal(familiaDe('MANTENIEMIENTO MAYOR A OLTC'), 'Cambiador de tomas (OLTC/NLTC)');
    assert.equal(familiaDe('CORRECCION DE FUGAS Y ACTUALIZACION DE SISTEMA DE REFRIGERACION'), 'Sistema de refrigeración');
    assert.equal(familiaDe('REEMPLAZO DE RELE BUACHHOLZ'), 'Bujes y accesorios');
    assert.equal(familiaDe('ALGO NUEVO'), FAMILIA_OTRAS);
    assert.equal(familiaDe(''), FAMILIA_OTRAS);
  });
});

describe('Bitácora · hojas', () => {
  const libro = leerLibro({ [HOJA_TX]: TX, [HOJA_PRED]: PRED, [HOJA_AHORRO]: AHORRO });
  test('salta filas vacías, numera como Excel y limpia la matrícula', () => {
    assert.equal(libro.registros.length, 4);
    assert.deepEqual(libro.registros.map((r) => r.fila), [2, 3, 4, 6]);
    assert.equal(libro.registros[1].matricula, 'T9-X/Y-BBB');
    assert.equal(libro.registros[0].valor, 1000000);
    assert.equal(libro.registros[0].mes, 0);
  });
  test('sin fila de encabezados → nada (no inventa)', () => {
    assert.deepEqual(leerEjecucion([['A', 'B'], [1, 2]]), []);
    assert.deepEqual(leerEjecucion(undefined), []);
  });
  test('cotizaciones y renglones sin arreglos anidados', () => {
    const a = leerAhorro(AHORRO);
    assert.deepEqual(a.cotizaciones, [{ titulo: 'MANTENIMIENTO MENOR TR-1 SSEE FICTICIA (G3)', total: 1000000 }]);
    assert.equal(a.renglones.length, 2);
    assert.equal(a.renglones[1].cantidad, 400);
    for (const r of a.renglones) for (const v of Object.values(r)) assert.ok(!Array.isArray(v));
  });
  test('ningún registro guarda arreglos (Firestore, L-30)', () => {
    for (const r of libro.registros) for (const v of Object.values(r)) assert.ok(!Array.isArray(v));
  });
});

describe('Bitácora · avisos de calidad del dato', () => {
  const libro = leerLibro({ [HOJA_TX]: TX, [HOJA_PRED]: PRED, [HOJA_AHORRO]: AHORRO });
  const av = avisosDe(libro).join('\n');
  test('fecha imposible, sin fecha, mes que no casa, departamento y aliado mal puestos', () => {
    assert.match(av, /Fila 3 \(T9-X\/Y-BBB\): la fecha «31\/02\/2026» no existe/);
    assert.match(av, /Fila 6 \(T9-X\/Y-BBB\): sin fecha \(el MES dice JULIO\)/);
    assert.match(av, /Fila 4 \(ZONA ORIENTE\): la FECHA es 2026-07-14 pero el MES dice JUNIO/);
    assert.match(av, /DEPARTAMENTO = «ORIENTE»/);
    assert.match(av, /ALIADO = «BT»/);
  });
  test('valor de brigada igual al total de una cotización', () => {
    assert.match(av, /Fila 2 \(T9-X\/Y-AAA, brigada BT\): trae VALOR \$ 1\.000\.000, idéntico al total de la cotización/);
  });
  test('predictivo de otro año', () => { assert.match(av, /Ejecucion_Predictivo: sus 1 registros tienen fecha de 2025, no de 2026/); });
  test('libro vacío avisa y no revienta', () => {
    assert.equal(avisosDe(leerLibro({})).length, 1);
    assert.equal(resumir(leerLibro({})).total, 0);
  });
});

describe('Bitácora · resumen', () => {
  const s = resumir(leerLibro({ [HOJA_TX]: TX, [HOJA_PRED]: PRED, [HOJA_AHORRO]: AHORRO }));
  test('totales, equipos sin los genéricos y valor', () => {
    assert.equal(s.total, 4);
    assert.equal(s.equipos, 2);
    assert.ok(esGenerico('ZONA OCCIDENTE'));
    assert.equal(s.valorTotal, 3800000);
    assert.equal(s.conValor, 3);
  });
  test('reparto por mes y grupo suma el total con mes', () => {
    const n = s.porMesGrupo.reduce((a, o) => a + o.BT + o.G1 + o.G2 + o.G3 + o.otros, 0);
    assert.equal(n, 4);
    assert.equal(s.porMesGrupo[0].BT, 1);
    assert.equal(s.valorPorMes[5], 300000);
  });
  test('documentación cuenta también lo vacío', () => {
    assert.deepEqual(s.informe, { SI: 1, NO: 1, 'N/A': 0, '': 2 });
    assert.equal(s.sinCierre, 2);
  });
  test('condición, equipos más intervenidos y reemplazos', () => {
    assert.deepEqual(s.condicion.find((c) => c[0] === '5'), ['5', 1]);
    assert.equal(s.condicionCritica, 1);
    assert.equal(s.equiposTop[0].matricula, 'T9-X/Y-BBB');
    assert.equal(s.equiposTop[0].n, 2);
    assert.deepEqual(s.reemplazos, [['RELE BUCHOLZ', 1]]);
    assert.equal(s.ahorroTotal, 1000000);
    assert.equal(s.cotizaciones[0].renglones.length, 2);
  });
  test('último registro y meses ordenados', () => {
    assert.deepEqual(s.ultimo, { fecha: '2026-07-14', matricula: 'ZONA ORIENTE' });
    assert.equal(registrosDelMes(leerLibro({ [HOJA_TX]: TX }), 6).length, 1);
  });
  test('formato de pesos colombianos', () => {
    assert.equal(pesos(4513021118), '$ 4.513.021.118');
    assert.equal(millones(4513021118), '$ 4.513 M');
  });
});
