// Bitácora · MANTENIMIENTO PREDICTIVO · dominio puro. Datos INVENTADOS (repo público): ninguna matrícula, valor ni orden real.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  leerLibroPredictivo, resumirPredictivo, avisosPredictivo, seguimientoDesfavorables, pruebasDe, resultadoDe, FORMA_MATRICULA,
  zonaDe, porZona, equiposPredictivo, normalizarBusqueda, casaBusqueda,
} from '../assets/js/domain/bitacora_predictivo.js';
import { leerLibro } from '../assets/js/domain/bitacora.js';

const CAB = ['FECHA', 'MES', 'ING DE MANTENIMIENTO', 'MATRICULA', 'POTENCIA (KVA)', 'SUBESTACION', 'DEPARTAMENTO', 'ZONA',
  'ACTIVIDAD', 'ALIADO', 'CON/ODT/EME', 'NUMERO', 'VALOR', 'OBSERVACIONES'];
const f = (o) => CAB.map((c) => o[c] ?? null);
// 46037 = 2026-01-15 · 46068 = 2026-02-15 · 46158 = 2026-05-16
const PRUEBAS = [CAB,
  f({ FECHA: 46037, MES: 'Enero', MATRICULA: 'T9-M/M-AAA', SUBESTACION: 'FICTICIA UNO', DEPARTAMENTO: 'BOLIVAR', ZONA: 'BOLIVAR',
    ACTIVIDAD: 'Pruebas Funcionales, DMR y medición de aislamiento Dc.', ALIADO: 'ALIADO-A', 'CON/ODT/EME': 'CON', NUMERO: '1', VALOR: '$ 1,000,000.00', OBSERVACIONES: 'Resistencia de Devanado Desfavorable' }),
  f({ FECHA: 46068, MES: 'Febrero', MATRICULA: 'T9-M/M-BBB', SUBESTACION: 'FICTICIA DOS', DEPARTAMENTO: 'OCCIDENTE', ZONA: 'CORDOBA',
    ACTIVIDAD: 'SFRA', ALIADO: 'ALIADO-A', 'CON/ODT/EME': 'ODT', VALOR: 500000, OBSERVACIONES: 'Satifactoria, solo en la posicion 3' }),
  f({ FECHA: 46068, MES: 'Febrero', MATRICULA: 'Respaldo', SUBESTACION: 'FICTICIA DOS', DEPARTAMENTO: 'CORDOBA', ZONA: 'OCCIDENTE',
    ACTIVIDAD: 'TTR y Resistencia de devanados', ALIADO: 'ALIADO-A', OBSERVACIONES: 'No favorable TTR' }),
  f({ FECHA: '26/022026', MES: 'Febrero', MATRICULA: 'T9-M/M-CCC', SUBESTACION: 'FICTICIA TRES', DEPARTAMENTO: 'CESAR', ZONA: 'ORIENTE',
    ACTIVIDAD: 'Bushings', OBSERVACIONES: 'Solo se realizo una parte' }),
];
const TERMO = [CAB,
  f({ FECHA: 46037, MES: 'Febrero', MATRICULA: 'T9-M/M-AAA', SUBESTACION: 'FICTICIA UNO', DEPARTAMENTO: 'BOLIVAR', ZONA: 'BOLIVAR', ACTIVIDAD: 'TERMOGRAFIA A TRAFO', ALIADO: 'ALIADO-A' }),
  f({ FECHA: 46037, MES: 'Enero', MATRICULA: 'T9-M/M-AAA', SUBESTACION: 'FICTICIA UNO', DEPARTAMENTO: 'SUCRE', ZONA: 'BOLIVAR', ACTIVIDAD: 'TERMOGRAFIA A TRAFO', ALIADO: 'ALIADO-A' }),
  f({ FECHA: 46068, MES: 'Febrero', MATRICULA: 'T9-A-A/M-DDD', SUBESTACION: 'FICTICIA CUATRO', DEPARTAMENTO: 'SUCRE', ZONA: 'OCCIDENTE', ACTIVIDAD: 'TERMOGRAFIA A TRAFO', ALIADO: 'ALIADO-A' }),
  f({ FECHA: 46068, MES: 'Febrero', MATRICULA: 'T8-M/M-DDE', SUBESTACION: 'FICTICIA CUATRO', DEPARTAMENTO: 'SUCRE', ZONA: 'OCCIDENTE', ACTIVIDAD: 'TERMOGRAFIA A TRAFO', ALIADO: 'ALIADO-A' }),
];
// Nombres con erratas, como en el libro real: se reconocen por palabra clave.
const libro = leerLibroPredictivo({ 'Pruebas Electriacas TR': PRUEBAS, 'Termografia TR': TERMO, Otra: [['x']] });

describe('Predictivo · palabras clave', () => {
  test('una actividad nombra varias pruebas', () => {
    assert.deepEqual(pruebasDe('Pruebas Funcionales, DMR y medición de aislamiento Dc.'), ['Pruebas funcionales', 'Aislamiento en DC', 'DRM']);
    assert.deepEqual(pruebasDe('FP,IC,AIS DC,BUSHINGS'), ['Aislamiento en DC', 'Bushings', 'Factor de potencia / IC']);
    assert.deepEqual(pruebasDe('Algo nuevo'), ['Otra']);
  });
  test('resultado con erratas; vacío = sin resultado; otro texto = por revisar', () => {
    assert.equal(resultadoDe('Satisfacoria'), 'Satisfactoria');
    assert.equal(resultadoDe('Todas Satisfactoria'), 'Satisfactoria');
    assert.equal(resultadoDe('No favorable resitencia de devano'), 'Desfavorable');
    assert.equal(resultadoDe('Posicion 5 Presenta Resultados desfavorables'), 'Desfavorable');
    assert.equal(resultadoDe(''), 'Sin resultado');
    assert.equal(resultadoDe('Solo se realizo Aislamiento'), 'Por revisar');
  });
  test('forma de matrícula', () => {
    for (const m of ['T1-M/M-PRA', 'T1A-A/M-RSI', 'TPT1-BYC13.8', 'KDR-04']) assert.match(m, FORMA_MATRICULA);
    assert.doesNotMatch('T1-A-A/M-TVJ', FORMA_MATRICULA);
  });
});

describe('Predictivo · libro', () => {
  test('lee las dos hojas por palabra clave e ignora las demás', () => {
    assert.equal(libro.hojaPruebas, 'Pruebas Electriacas TR');
    assert.equal(libro.hojaTermografia, 'Termografia TR');
    assert.equal(libro.pruebas.length, 4);
    assert.equal(libro.termografias.length, 4);
  });
  test('sin campos que no aplican y sin arreglos (L-30)', () => {
    for (const r of [...libro.pruebas, ...libro.termografias]) {
      for (const k of ['familia', 'ratio', 'informe', 'ficha', 'condicion', 'grupo']) assert.ok(!(k in r), k);
      for (const v of Object.values(r)) assert.ok(!Array.isArray(v));
    }
  });
  test('libro vacío no revienta y avisa', () => {
    const v = leerLibroPredictivo({});
    assert.equal(resumirPredictivo(v).total, 0);
    assert.match(avisosPredictivo(v).join('\n'), /No se encontró la hoja de pruebas/);
  });
});

describe('Predictivo · resumen', () => {
  const s = resumirPredictivo(libro);
  test('totales, equipos sin genéricos y valor', () => {
    assert.equal(s.total, 8);
    assert.equal(s.pruebas, 4); assert.equal(s.termografias, 4);
    assert.equal(s.equipos, 5); // AAA, BBB, CCC, T9-A-A/M-DDD, T8-M/M-DDE (Respaldo no cuenta)
    assert.equal(s.valorTotal, 1500000); assert.equal(s.conValor, 2);
  });
  test('resultados y porcentaje sobre los que tienen resultado', () => {
    assert.deepEqual(s.resultados, [['Satisfactoria', 1], ['Desfavorable', 2], ['Por revisar', 1], ['Sin resultado', 0]]);
    assert.equal(s.conResultado, 3);
  });
  test('reparto por mes y termografías repetidas', () => {
    assert.deepEqual(s.porMes[0], { pruebas: 1, termografias: 1 });
    assert.deepEqual(s.porMes[1], { pruebas: 3, termografias: 3 });
    assert.deepEqual(s.repetidasTermografia, [['T9-M/M-AAA', 2]]);
  });
});

describe('Predictivo · avisos', () => {
  const av = avisosPredictivo(libro).join('\n');
  test('fecha inválida, mes que no casa, columnas cruzadas y sin aliado', () => {
    assert.match(av, /Pruebas · fila 5 \(T9-M\/M-CCC\): la fecha «26\/022026» no es una fecha válida/);
    assert.match(av, /Termografía · fila 2 \(T9-M\/M-AAA\): la FECHA es 2026-01-15 pero el MES dice FEBRERO/);
    assert.match(av, /DEPARTAMENTO = «OCCIDENTE» y ZONA = «CORDOBA» \(¿columnas cruzadas\?\)/);
    assert.match(av, /Pruebas · fila 5 \(T9-M\/M-CCC\): sin ALIADO/);
  });
  test('repetido, subestación con dos departamentos, matrícula rara y códigos distintos', () => {
    assert.match(av, /Termografía · fila 3 \(T9-M\/M-AAA\): mismo equipo y misma fecha que la fila 2/);
    assert.match(av, /Termografía: la subestación FICTICIA UNO aparece con departamentos distintos \(BOLIVAR y SUCRE\)/);
    assert.match(av, /la matrícula «T9-A-A\/M-DDD» no tiene la forma habitual/);
    assert.match(av, /FICTICIA CUATRO aparece con códigos distintos en la matrícula \(DDD, DDE\)/);
  });
  test('resultado por revisar y termografía sin hallazgos', () => {
    assert.match(av, /el resultado «Solo se realizo una parte» no dice si es satisfactorio o desfavorable/);
    assert.match(av, /Termografía: los 4 registros no traen hallazgo/);
  });
});

describe('Predictivo · seguimiento de lo desfavorable', () => {
  const ESP = [['FECHA', 'MES', 'MATRICULA', 'ACTIVIDAD', 'VALOR', 'GRUPO'],
    [46000, 'DICIEMBRE', 'T9-M/M-AAA', 'LABOR ANTERIOR', 1, 'BT'],
    [46158, 'MAYO', 'T9-M/M-AAA', 'SECADO DEL ACEITE EN LINEA', 2000, 'G1']];
  const esp = leerLibro({ Ejecucion_TX: ESP });
  const seg = seguimientoDesfavorables(libro, esp);
  test('cruza por matrícula solo lo hecho desde la fecha del hallazgo', () => {
    const a = seg.find((d) => d.matricula === 'T9-M/M-AAA');
    assert.deepEqual(a.intervenciones.map((i) => i.fecha), ['2026-05-16']);
    assert.equal(a.intervenciones[0].familia, 'Tratamiento de aceite');
  });
  test('un respaldo sin matrícula propia no se cruza', () => {
    const r = seg.find((d) => d.matricula === 'Respaldo');
    assert.equal(r.generico, true); assert.deepEqual(r.intervenciones, []);
  });
  test('sin bitácora especializada no revienta', () => {
    assert.equal(seguimientoDesfavorables(libro, null).length, 2);
  });
});

describe('Predictivo · indicadores por zona', () => {
  const z = porZona(libro);
  test('zona válida; con columnas cruzadas, la de DEPARTAMENTO; si ninguna, SIN ZONA', () => {
    assert.equal(zonaDe({ zona: 'ORIENTE', departamento: 'CESAR' }), 'ORIENTE');
    assert.equal(zonaDe({ zona: 'CORDOBA', departamento: 'OCCIDENTE' }), 'OCCIDENTE');
    assert.equal(zonaDe({ zona: 'X', departamento: 'Y' }), 'SIN ZONA');
  });
  test('reparte pruebas, termografías, valor y resultados por zona y cuenta lo corregido', () => {
    assert.deepEqual(z.map((x) => x.zona), ['BOLIVAR', 'OCCIDENTE', 'ORIENTE']);
    const bol = z[0]; const occ = z[1]; const ori = z[2];
    assert.equal(bol.pruebas, 1); assert.equal(bol.termografias, 2); assert.equal(bol.desfavorables, 1); assert.equal(bol.valor, 1000000);
    assert.equal(occ.pruebas, 2); assert.equal(occ.satisfactorias, 1); assert.equal(occ.desfavorables, 1); assert.equal(occ.corregidas, 1);
    assert.equal(occ.termografias, 2);
    assert.equal(ori.pruebas, 1); assert.equal(ori.sinResultado, 1);
    const tot = z.reduce((a, x) => a + x.pruebas + x.termografias, 0);
    assert.equal(tot, 8);
  });
});

describe('Predictivo · listado de equipos', () => {
  const eq = equiposPredictivo(libro);
  test('un equipo por matrícula; respaldos agrupados con su subestación; orden por zona', () => {
    // Bolívar · Occidente (FICTICIA CUATRO, luego FICTICIA DOS) · Oriente.
    assert.deepEqual(eq.map((e) => e.clave), ['T9-M/M-AAA', 'T8-M/M-DDE', 'T9-A-A/M-DDD', 'Respaldo · FICTICIA DOS', 'T9-M/M-BBB', 'T9-M/M-CCC']);
    assert.equal(eq[0].zona, 'BOLIVAR');
    assert.ok(eq.find((e) => e.clave === 'Respaldo · FICTICIA DOS').generico);
  });
  test('detalle de las pruebas: tipos con su cantidad, termografías, resultados y fechas', () => {
    const a = eq.find((e) => e.clave === 'T9-M/M-AAA');
    assert.deepEqual(a.tipos, [['Pruebas funcionales', 1], ['Aislamiento en DC', 1], ['DRM', 1]]);
    assert.equal(a.termografias.length, 2);
    assert.equal(a.ultimoResultado, 'Desfavorable'); assert.equal(a.peorResultado, 'Desfavorable');
    assert.equal(a.valor, 1000000); assert.equal(a.primera, '2026-01-15');
    const d = eq.find((e) => e.clave === 'T8-M/M-DDE');
    assert.deepEqual(d.tipos, []); assert.equal(d.ultimoResultado, null);
  });
});

describe('Predictivo · buscador', () => {
  test('sin tildes ni mayúsculas, y todas las palabras deben estar', () => {
    const t = normalizarBusqueda('T2-A/M-BCG BOCAGRANDE Resistencia de devanado Desfavorable MONTERÍA');
    assert.ok(casaBusqueda(t, 'bocagrande desfavorable'));
    assert.ok(casaBusqueda(t, 'MONTERIA'));
    assert.ok(casaBusqueda(t, 'montería'));
    assert.ok(!casaBusqueda(t, 'bocagrande satisfactoria'));
    assert.ok(casaBusqueda(t, '   '));
  });
});

test('buscador: «sin» es palabra entera, no un trozo de otra (SINCELEJO)', () => {
  const con = normalizarBusqueda('Consignación 700001 · SINCELEJO'); const sin = normalizarBusqueda('Montería · sin consignación');
  assert.equal(casaBusqueda(con, 'sin consignación'), false);
  assert.equal(casaBusqueda(sin, 'sin consignación'), true);
  assert.equal(casaBusqueda(con, 'sincel'), true);
});
