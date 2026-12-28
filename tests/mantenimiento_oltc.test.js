// Mantenimiento OLTC (dominio y tablero puros). Datos INVENTADOS (repo público): ninguna serie, matrícula ni persona real.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { leerListadoOltc, estadoDe, condicionDe, resumirOltc, avisosOltc } from '../assets/js/domain/mantenimiento_oltc.js';
import { pintarOltc } from '../assets/js/ui/mantenimiento-oltc/tablero.js';

const CAB = ['SERIE', 'SUBESTACION', 'ZONA', 'MATRICULA', 'MARCA', 'TIPO', 'CONEXIÓN', 'AMPACIDAD (A)', 'NUMERO DE POSICIONES', 'CONMUTACION', 'AÑO DE FABRICACION',
  'TIEMPO EN SERVICIO', 'REQUIERE MANTENIMIENTO', 'ULTIMO MANTENIMIENTO', 'ALIADO EJECUTANTE', 'ESTADO MANDO MOTOR', 'FOTOS', 'ING DE MANTENIMIENTO', 'NUMERO DE OPERACIONES', 'CONDICION', 'OBSERVACION'];
const f = (o) => CAB.map((c) => o[c] ?? null);
const filas = () => [CAB,
  f({ SERIE: 900001, SUBESTACION: 'FICTICIA UNO', ZONA: 'BOLIVAR', MATRICULA: 'T1-A/M-FIC', MARCA: 'MR', CONMUTACION: 'VACUTAP', 'AÑO DE FABRICACION': 2020, 'REQUIERE MANTENIMIENTO': 'NO', CONDICION: 'EN SERVICIO' }),
  f({ SERIE: 'F900002', SUBESTACION: 'FICTICIA UNO', ZONA: 'BOLIVAR', MATRICULA: 'T2-A/M-FIC', MARCA: 'ABB', CONMUTACION: 'OILTAP', 'AÑO DE FABRICACION': 1990, 'REQUIERE MANTENIMIENTO': 'SI', CONDICION: 'EN SERVICIO' }),
  f({ SERIE: 'POR CONFIRMAR', SUBESTACION: 'FICTICIA DOS', ZONA: 'ORIENTE', MATRICULA: 'T1-M/M-FID', MARCA: 'MR', CONMUTACION: 'OILTAP', 'AÑO DE FABRICACION': 1985, 'REQUIERE MANTENIMIENTO': 'SI', 'ULTIMO MANTENIMIENTO': 2023, 'ALIADO EJECUTANTE': 'ALIADO <b>', 'ESTADO MANDO MOTOR': 'NO OPERATIVO', CONDICION: 'EN SERVICIO' }),
  f({ SERIE: 900004, SUBESTACION: 'FICTICIA DOS', ZONA: 'OCCIDENTE', MATRICULA: 'T3-A/M-FID', CONDICION: 'EN SERVICIO' }),
  f({ SERIE: 900005, SUBESTACION: 'FICTICIA DOS', ZONA: 'ORIENTE', MATRICULA: 'BACK UP', 'AÑO DE FABRICACION': 1980, 'REQUIERE MANTENIMIENTO': 'SI' }),
  CAB.map(() => null)];
const libro = () => leerListadoOltc({ Otra: [['nada']], Hoja1: filas() });

describe('Mantenimiento OLTC · lectura', () => {
  test('encuentra la hoja por sus encabezados y salta las filas vacías', () => {
    const l = libro();
    assert.equal(l.hoja, 'Hoja1'); assert.equal(l.registros.length, 5);
    assert.equal(l.registros[0].serie, '900001'); assert.equal(l.registros[0].fila, 2); assert.equal(l.registros[0].anio, 2020);
    assert.equal(l.registros[2].serie, '', '«POR CONFIRMAR» es serie que falta');
  });
  test('un Excel que no es el listado se rechaza', () => assert.throws(() => leerListadoOltc({ H: [['SERIE', 'ZONA']] }), /No se encontró/));
  test('sin undefined (Firestore los rechaza)', () => {
    for (const r of libro().registros) for (const [k, v] of Object.entries(r)) assert.notEqual(v, undefined, k);
  });
  test('sin columna CONDICION la condición sale de la matrícula', () => {
    assert.equal(condicionDe('', 'BACK UP'), 'RESPALDO'); assert.equal(condicionDe('', 'MOVIL X'), 'MOVIL');
    assert.equal(condicionDe('', 'T1-A/M-FIC'), 'EN SERVICIO'); assert.equal(condicionDe('FUERA DE LA POSICION', 'POR CONFIRMAR'), 'FUERA DE LA POSICION');
    assert.equal(condicionDe('Móvil', 'T1'), 'MOVIL');
  });
});

describe('Mantenimiento OLTC · indicadores', () => {
  test('regla de 7 años con el año en curso; lo mantenido y lo que no tiene año van aparte', () => {
    assert.equal(estadoDe({ anio: 2020 }, 2026), 'reciente'); assert.equal(estadoDe({ anio: 2020 }, 2027), 'requiere');
    assert.equal(estadoDe({ anio: 1980, ultimo: 2021 }, 2026), 'mantenido'); assert.equal(estadoDe({ anio: null }, 2026), 'sin-dato');
  });
  test('el resumen cuenta solo lo que está en servicio y los estados suman el total', () => {
    const s = resumirOltc(libro(), 2026);
    assert.equal(s.total, 5); assert.equal(s.enServicio, 4); assert.equal(s.condiciones.RESPALDO, 1);
    assert.deepEqual(s.estados, { requiere: 1, mantenido: 1, reciente: 1, 'sin-dato': 1 });
    assert.equal(Object.values(s.estados).reduce((a, b) => a + b, 0), s.enServicio);
    assert.equal(s.porZona.reduce((a, z) => a + z.total, 0), s.enServicio);
    assert.equal(s.proximos.length, 1); assert.equal(s.mandoMalo.length, 1);
  });
  test('avisos: serie que falta, sin año, y mantenido que el Excel aún marca SI', () => {
    const a = avisosOltc(libro()).join('\n');
    assert.match(a, /1 en servicio sin serie del OLTC: T1-M\/M-FID/); assert.match(a, /sin año de fabricación: T3-A\/M-FID/); assert.match(a, /aún dice que lo requiere: T1-M\/M-FID/);
  });
  test('avisa la matrícula repetida entre los que están en servicio, no los «BACK UP»', () => {
    const l = libro(); l.registros.push({ ...l.registros[0], serie: '900009' }, { ...l.registros[4], serie: '900010' });
    const a = avisosOltc(l).join('\n'); assert.match(a, /T1-A\/M-FIC está en 2 renglones/); assert.doesNotMatch(a, /BACK UP está/);
  });
});

describe('Mantenimiento OLTC · tablero', () => {
  test('una tarjeta por renglón y el texto del Excel sale escapado', () => {
    const h = pintarOltc(libro(), 2026);
    assert.equal((h.match(/data-q="/g) || []).length, 5); assert.ok(!h.includes('ALIADO <b>')); assert.ok(!/undefined|NaN/.test(h));
  });
});
